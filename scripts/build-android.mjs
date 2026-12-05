#!/usr/bin/env node
// Writes android.json: the Android APK of every port (ports-catalogue.json, entries with assets.android)
// and the multi-game apps (multi-apps.json). The requirements come from the APK itself, read with HTTP
// Range requests (scripts/lib/apk.mjs); the screenshots come from the port's own repo. Each title is first
// identified in Wikidata (scripts/lib/identify.mjs): its year, or sameName when several games share the name.
// The cover and gameplay art come from libretro-thumbnails, and from Steam only through the identified game.
// A port of "other" gets its platform inferred (lib/platform.mjs) and a stand-in box is marked with coverFrom.
// cover-overrides.json holds the hand-made exceptions; they win over the computed cover.
// Usage: GITHUB_TOKEN=... node scripts/build-android.mjs
//
// Reuse: a port whose release tag and APK URL are unchanged keeps its entry and its APK is not read again.
// Identity and art are resolved again when missing or older than IDENTITY_TTL_MS (identifiedAt).
// A failed port keeps its previous entry. A GitHub rate limit stops every later GitHub fetch; Wikidata and
// Steam have their own limits. The file is still written. updatedAt changes only when the content does.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readApkInfo } from "./lib/apk.mjs";
import { makeLibretro, makeSteam } from "./lib/art-sources.mjs";
import { LIBRETRO_BASE, LIBRETRO_REPOS, libretroArt, libretroUrl, steamAllowed } from "./lib/art.mjs";
import { parseBananaReadme, parsePeanutsGames, parseSwap2Readme } from "./lib/games.mjs";
import { exactBoxName, identify } from "./lib/identify.mjs";
import { HANDHELD, coverPlatformOrder, isHandheldBox, pcSourceIn, platformDetail, standInOf } from "./lib/platform.mjs";
import { pickRelease } from "./lib/releases.mjs";
import { withFolder } from "./lib/folders.mjs";
import { MAX_REPO_SCREENSHOTS, keepsImage, readmeImages, treeImages } from "./lib/screenshots.mjs";
import { makeWikidata } from "./lib/wikidata.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_PATH = resolve(ROOT, "android.json");
const CATALOGUE_PATH = resolve(ROOT, "ports-catalogue.json");
const APPS_PATH = resolve(ROOT, "multi-apps.json");
const OVERRIDES_PATH = resolve(ROOT, "cover-overrides.json");
const FOLDERS_PATH = resolve(ROOT, "game-folders.json");
const CACHE_DIR = resolve(ROOT, ".cache");
const LISTING_CACHE_PATH = resolve(CACHE_DIR, "libretro-listings.json");
const WIKIDATA_CACHE_PATH = resolve(CACHE_DIR, "wikidata.json");
const REPORT_PATH = resolve(CACHE_DIR, "identity-report.json");
const CONCURRENCY = 6;
const SCHEMA = 1;
const IDENTITY_TTL_MS = 90 * 24 * 3600 * 1000;
const token = process.env.GITHUB_TOKEN;

const API_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "ports-catalogue",
  "X-GitHub-Api-Version": "2022-11-28",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

/** Parsers of the game lists, by the name used in multi-apps.json. */
const GAME_PARSERS = {
  "peanuts-json": parsePeanutsGames,
  "swap2-readme": parseSwap2Readme,
  "banana-readme": parseBananaReadme,
};

class RateLimited extends Error {}

/** One GitHub API call. 404 and 409 (empty repo) come back as a status; other errors throw. */
async function github(path) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: API_HEADERS,
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 429 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")))) {
    await res.body?.cancel();
    throw new RateLimited(`HTTP ${res.status}`);
  }
  if (res.status === 404 || res.status === 409) {
    await res.body?.cancel();
    return { status: res.status, body: null };
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`GitHub HTTP ${res.status} for ${path}`);
  }
  return { status: res.status, body: await res.json() };
}

const libretro = makeLibretro({ github, cachePath: LISTING_CACHE_PATH });
const steam = makeSteam();
const wikidata = makeWikidata({ cachePath: WIKIDATA_CACHE_PATH });

/** The release that gives the APK, as the app picks it (see lib/releases.mjs), or null. */
async function findRelease(repo, { pattern, channel }) {
  const list = await github(`/repos/${repo}/releases?per_page=10`);
  if (list.status === 404) return null;
  const picked = pickRelease(list.body ?? [], { pattern, channel });
  if (!picked) return null;
  const { release, asset } = picked;
  return {
    tag: release.tag_name,
    publishedAt: release.published_at ?? null,
    url: asset.browser_download_url,
    size: asset.size,
  };
}

/** The README call of a repo, made once per run: the screenshots and the platform both read it. */
const readmeCache = new Map();
function readmeOf(repo) {
  if (!readmeCache.has(repo)) {
    readmeCache.set(repo, github(`/repos/${repo}/readme`).catch((err) => {
      readmeCache.delete(repo);
      throw err;
    }));
  }
  return readmeCache.get(repo);
}

/** The README text of a repo, or null when it has none. A failed read other than a rate limit is null too. */
async function readmeTextOf(repo) {
  try {
    const readme = await readmeOf(repo);
    if (readme.status !== 200) return null;
    return Buffer.from(readme.body.content ?? "", "base64").toString("utf8");
  } catch (err) {
    if (err instanceof RateLimited) throw err;
    console.error(`${repo}: README not read (${err.message})`);
    return null;
  }
}

/**
 * Screenshots of a repo: README images first, then the image folders of the tree, up to 5.
 * The tree is read only when the README gave fewer than 5.
 */
async function screenshotsOf(repo) {
  const urls = [];
  const readme = await readmeOf(repo);
  if (readme.status === 200) {
    const text = Buffer.from(readme.body.content ?? "", "base64").toString("utf8");
    const base = readme.body.download_url ?? `https://raw.githubusercontent.com/${repo}/HEAD/README.md`;
    urls.push(...readmeImages(text, base));
  }
  if (urls.length < MAX_REPO_SCREENSHOTS) {
    const tree = await github(`/repos/${repo}/git/trees/HEAD?recursive=1`);
    if (tree.status === 200) {
      const paths = (tree.body.tree ?? []).filter((n) => n.type === "blob").map((n) => n.path);
      for (const url of treeImages(repo, paths)) if (!urls.includes(url)) urls.push(url);
    }
  }
  return urls.slice(0, MAX_REPO_SCREENSHOTS);
}

const sameRelease = (a, b) => Boolean(a && b && a.tag === b.tag && a.url === b.url);
const isoNow = (now) => new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Shared state of one run. A GitHub rate limit stops every later GitHub fetch; wikidataDown stops Wikidata. */
function makeState() {
  return { stopped: false, reason: null, wikidataDown: false };
}

function onRateLimit(state, err) {
  state.stopped = true;
  state.reason = err.message;
}

/**
 * Version of the cover rule (the stand-in order, the handheld rule, the platform of "other" ports). An entry
 * without it that shows a libretro box, or no cover, on a pc or "other" port is recomputed once.
 */
const ART_RULE = 3;

/** A pc or "other" port whose entry predates ART_RULE and shows a libretro box or no cover: its art is not trusted. */
function staleStandIn(prev, catalogPlatform) {
  if (prev.artRule >= ART_RULE) return false;
  const effective = prev.platform ?? catalogPlatform;
  // a handheld's box on a port that is not a handheld: the rule of ART_RULE never allowed it
  if (isHandheldBox(prev.cover) && !HANDHELD.has(effective)) return true;
  if (effective !== "pc" && effective !== "other") return false;
  return !prev.cover || String(prev.cover).startsWith(LIBRETRO_BASE);
}

/** Identity is fresh when it has its year and cover keys, was checked less than IDENTITY_TTL_MS ago, and its art follows ART_RULE. */
function identityFresh(prev, now, catalogPlatform) {
  return Boolean(
    prev && "year" in prev && "cover" in prev && prev.identifiedAt
    && now - Date.parse(prev.identifiedAt) < IDENTITY_TTL_MS
    && !staleStandIn(prev, catalogPlatform),
  );
}

/** The keys that the identity writes, taken from a previous entry (none when it had none). */
function identityKeys(src, { games = false } = {}) {
  if (!src || !("year" in src)) return {};
  return {
    year: src.year,
    ...(src.sameName ? { sameName: src.sameName } : {}),
    cover: src.cover ?? null,
    ...(src.coverFrom ? { coverFrom: src.coverFrom } : {}),
    ...(games ? {} : { gameplay: src.gameplay ?? [] }),
    ...(!games && src.platform ? { platform: src.platform } : {}),
    ...(src.identifiedAt ? { identifiedAt: src.identifiedAt } : {}),
    ...(src.artRule ? { artRule: src.artRule } : {}),
  };
}

/** The entry without the keys the art decides: a stand-in cover and the platform it was inferred for. */
function withoutArtChoice(entry) {
  const { coverFrom, platform, ...rest } = entry;
  return rest;
}

/** Keeps the previous identity on an entry (its art too). Without one, the entry stays as it is. */
function keepIdentity(entry, previous) {
  return { ...entry, ...identityKeys(previous) };
}

/**
 * The Wikidata identity of a title: candidates (looked up in prefetch), then the decision from lib/identify.mjs.
 * Throws when the title was not looked up in this run (budget, or the server stopped): the caller keeps its previous values.
 */
async function identityOf(title, platform, description) {
  const candidates = wikidata.candidatesOf(title);
  if (candidates === undefined) throw new Error("not looked up in Wikidata this run");
  return identify({ title, description, platform, candidates, maxYear: new Date().getFullYear() });
}

/**
 * Cover and gameplay of a title, given its identity:
 * 1. libretro box and snaps for the port's own platform (name match, as before);
 * 2. Steam through the identified game's Steam id; or by exact name when Wikidata has exactly one game of that name,
 *    and that game is identified (or no year is known) and the platform allows Steam;
 * 3. the libretro box of the identified game's other platforms, only on an exact name match, in coverPlatformOrder
 *    (never a handheld unless the port is one; a pc or "other" port takes the home consoles first). Its platform is coverFrom.
 * complete is false when a source could not answer, so the caller keeps its previous value.
 */
async function artFor(title, platform, identity) {
  let cover = null;
  let coverSource = null;
  let coverFrom = null;
  let gameplay = [];
  let complete = true;
  const chosen = identity.chosen ?? null;
  const merged = identity.merged ?? [];

  const system = LIBRETRO_REPOS[platform];
  if (system) {
    try {
      const listing = await libretro.listing(platform);
      const art = libretroArt(system, title, listing);
      if (art.cover) {
        cover = art.cover;
        coverSource = "libretro";
      }
      gameplay = art.gameplay;
    } catch (err) {
      if (err instanceof RateLimited) throw err;
      complete = false;
      console.error(`${title}: libretro listing for ${platform} failed (${err.message})`);
    }
  }

  const oneGameOfName = merged.length === 1 && (chosen !== null || identity.year === null);
  if (!cover && chosen?.steam) {
    const s = await steam.coverById(chosen.steam);
    if (s.url) {
      cover = s.url;
      coverSource = "steam-id";
    } else if (s.status === "stopped" || s.status === "error") complete = false;
  } else if (!cover && oneGameOfName && steamAllowed(platform)) {
    const s = await steam.coverFor(title);
    if (s.url) {
      cover = s.url;
      coverSource = "steam-name";
    } else if (s.status === "stopped" || s.status === "error") complete = false;
  }

  if (!cover && chosen) {
    for (const pid of coverPlatformOrder(chosen.platforms ?? [], platform)) {
      try {
        const listing = await libretro.listing(pid);
        const name = exactBoxName(listing.boxarts.map(([n]) => n), [chosen.label, title]);
        if (name) {
          cover = libretroUrl(LIBRETRO_REPOS[pid], "Named_Boxarts", name);
          coverSource = "libretro-platform";
          coverFrom = pid;
          break;
        }
      } catch (err) {
        if (err instanceof RateLimited) throw err;
        complete = false;
      }
    }
  }
  return { cover, coverSource, coverFrom, gameplay, complete };
}

/** A report row for the verification table: what was stated, what was chosen, and where the cover came from. */
function reportRow(kind, id, title, platform, identity, art, platformEvidence = null) {
  return {
    kind,
    id,
    title,
    platform,
    platformEvidence,
    stated: identity.stated,
    source: identity.source,
    year: identity.year,
    sameName: identity.sameName ?? null,
    chosen: identity.chosen ? { id: identity.chosen.id, label: identity.chosen.label, year: identity.chosen.year } : null,
    cover: art.cover,
    coverSource: art.coverSource,
    coverFrom: art.coverFrom,
    candidates: (identity.merged ?? []).map((c) => ({ id: c.id, label: c.label, year: c.year, platforms: c.platforms.slice(0, 8), steam: c.steam })),
  };
}

/**
 * Identity and art of a port's entry. Kept while fresh; otherwise resolved. Wikidata failing keeps the previous values.
 * An incomplete answer keeps the previous values, or stores what was found without identifiedAt, so the next run asks again.
 */
async function withIdentity(entry, port, previous, state, now, rows) {
  if (identityFresh(previous, now, port.platform)) return keepIdentity(entry, previous);
  if (state.stopped) return keepIdentity(entry, previous);
  try {
    const description = port.description?.en ?? null;
    const identity = await identityOf(port.title, port.platform, description);
    // only an "other" port gets an inferred platform; a platform the catalogue gives is never changed here.
    // Its README is read only when the port's own words say nothing (the screenshots read the same call).
    const texts = [port.title, port.repo?.split("/")[1], description];
    const readme = port.platform === "other" && !pcSourceIn(texts) ? await readmeTextOf(port.repo) : null;
    const detail = platformDetail({ platform: port.platform, texts, readme, chosen: identity.chosen });
    const platform = detail.platform;
    const art = await artFor(port.title, platform, identity);
    rows.push(reportRow("port", port.id, port.title, platform, identity, art, detail.evidence));
    if (!art.complete && previous && "year" in previous) return keepIdentity(entry, previous);
    return {
      ...withoutArtChoice(entry),
      year: identity.year,
      ...(identity.sameName ? { sameName: identity.sameName } : {}),
      cover: art.cover,
      ...(art.coverFrom ? { coverFrom: art.coverFrom } : {}),
      gameplay: art.gameplay,
      ...(port.platform === "other" && platform !== "other" ? { platform } : {}),
      ...(art.complete ? { identifiedAt: isoNow(now), artRule: ART_RULE } : {}),
    };
  } catch (err) {
    if (err instanceof RateLimited) onRateLimit(state, err);
    else console.error(`${port.id}: identity kept (${err.message})`);
    return keepIdentity(entry, previous);
  }
}

/**
 * One port. Returns { entry, unchanged, artRead } or { skip }. Throws on an error, so the caller keeps the previous entry.
 */
async function buildPort(port, previous, state, now, rows) {
  const release = await findRelease(port.repo, { pattern: port.assets.android.pattern, channel: port.channel ?? "latest" });
  if (!release) return { skip: "no release with a matching APK" };

  if (previous && sameRelease(previous.release, release)) {
    let entry = previous;
    if (Array.isArray(previous.screenshots)) {
      // the same image filter as a fresh read, applied to the kept list (no API call)
      entry = { ...previous, screenshots: previous.screenshots.filter(keepsImage) };
    } else {
      // only the screenshots are missing (an entry from before they existed)
      entry = { ...previous, screenshots: await screenshotsOf(port.repo) };
    }
    const artRead = !identityFresh(previous, now, port.platform) && !wikidata.stopped && !state.stopped;
    if (artRead) entry = await withIdentity(entry, port, previous, state, now, rows);
    return { entry, unchanged: true, artRead };
  }

  const info = await readApkInfo(release.url, release.size);
  if (!info.package) throw new Error("manifest has no package");

  let screenshots;
  try {
    screenshots = await screenshotsOf(port.repo);
  } catch (err) {
    if (err instanceof RateLimited) {
      onRateLimit(state, err);
    } else {
      console.error(`${port.id}: screenshots kept (${err.message})`);
    }
    screenshots = previous?.screenshots;
  }

  let entry = {
    package: info.package,
    minSdk: info.minSdk,
    abis: info.abis,
    vulkan: info.vulkan,
    release: {
      tag: release.tag,
      publishedAt: release.publishedAt,
      url: release.url,
      size: release.size,
      versionName: info.versionName,
      versionCode: info.versionCode,
    },
  };
  if (screenshots !== undefined) entry.screenshots = screenshots;
  entry = await withIdentity(entry, port, previous, state, now, rows);
  return { entry, unchanged: false, artRead: true };
}

/** Runs `fn` over `items`, at most `limit` at a time. No new item starts once `state.stopped` is set. */
async function forEachLimited(items, limit, state, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!state.stopped && next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    console.error(`${path}: unreadable, starting from nothing (${err.message})`);
    return fallback;
  }
}

/** Entries from before this version may carry the old artCheckedAt key; it is dropped. */
function cleanEntry(entry) {
  const { artCheckedAt, ...rest } = entry;
  return rest;
}

/**
 * One multi-game app. The APK gives package, abis, minSdk and release; the hand values win where set
 * (package for an app with no APK, ramGb), and minSdk is the larger of the hand value and the APK's.
 * Each game gets its year and cover, kept while the app's identifiedAt is fresh and the game has them.
 */
async function buildApp(app, prev, state, stats, now, rows, overrides) {
  let release = prev?.release ?? null;
  let apkPackage = prev?.package ?? null;
  let abis = prev?.abis ?? [];
  let apkMinSdk = prev?.minSdk ?? null;

  if (app.repo && !state.stopped) {
    try {
      const found = await findRelease(app.repo, { pattern: app.pattern, channel: app.channel ?? "latest" });
      if (!found) throw new Error("no release with a matching APK");
      if (!sameRelease(release, found) || !apkPackage) {
        const info = await readApkInfo(found.url, found.size);
        if (!info.package) throw new Error("manifest has no package");
        apkPackage = info.package;
        abis = info.abis;
        apkMinSdk = info.minSdk;
        release = {
          tag: found.tag,
          publishedAt: found.publishedAt,
          url: found.url,
          size: found.size,
          versionName: info.versionName,
          versionCode: info.versionCode,
        };
      }
    } catch (err) {
      if (err instanceof RateLimited) onRateLimit(state, err);
      else {
        stats.failed.push(`${app.id}: ${err.message}`);
        console.error(`${app.id}: kept previous release (${err.message})`);
      }
    }
  }

  const pkg = app.package ?? apkPackage ?? null;
  const minSdk = Math.max(app.minSdk ?? 0, apkMinSdk ?? 0) || null;
  let launch = null;
  if (app.launch) {
    const cls = app.launch.class.replaceAll("{package}", pkg ?? "");
    launch = { class: cls.includes("{package}") || cls.startsWith(".") ? null : cls, extra: app.launch.extra };
  }

  let games = prev?.games ?? [];
  if (app.games && !state.stopped) {
    try {
      const parse = GAME_PARSERS[app.games.parser];
      if (!parse) throw new Error(`no parser ${app.games.parser}`);
      const res = await fetch(app.games.url, { headers: { "User-Agent": "ports-catalogue" }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = parse(await res.text());
      if (parsed.length === 0) throw new Error("no games found");
      games = parsed;
    } catch (err) {
      console.error(`${app.id}: games kept (${err.message})`);
    }
  }

  // identity of each game: kept while the app's identifiedAt is fresh and the game has its keys
  const appFresh = Boolean(prev?.identifiedAt && now - Date.parse(prev.identifiedAt) < IDENTITY_TTL_MS);
  const prevGames = new Map((prev?.games ?? []).map((g) => [g.id, g]));
  if (!appFresh) await wikidata.prefetch(games.map((g) => g.name));
  let complete = true;
  const resolved = [];
  for (const game of games) {
    const old = prevGames.get(game.id);
    if (appFresh && old && "year" in old && "cover" in old) {
      resolved.push({ ...game, ...identityKeys(old, { games: true }) });
      continue;
    }
    if (state.stopped || wikidata.stopped) {
      resolved.push({ ...game, ...identityKeys(old, { games: true }) });
      complete = false;
      continue;
    }
    try {
      const identity = await identityOf(game.name, app.platform, null);
      const art = await artFor(game.name, app.platform, identity);
      rows.push(reportRow("game", game.id, game.name, app.platform, identity, art));
      if (!art.complete) complete = false;
      resolved.push({
        ...game,
        year: identity.year,
        ...(identity.sameName ? { sameName: identity.sameName } : {}),
        cover: art.cover,
        ...(art.coverFrom ? { coverFrom: art.coverFrom } : {}),
      });
    } catch (err) {
      complete = false;
      if (err instanceof RateLimited) onRateLimit(state, err);
      else console.error(`${app.id}/${game.id}: identity kept (${err.message})`);
      resolved.push({ ...game, ...identityKeys(old, { games: true }) });
    }
  }
  games = resolved.map((g) => applyOverride(g, overrides));

  return {
    id: app.id,
    name: app.name,
    repo: app.repo ?? null,
    page: app.page,
    platform: app.platform,
    ramGb: app.ramGb ?? null,
    minSdk,
    abis,
    package: pkg,
    release,
    launch,
    games,
    ...(complete && games.length ? { identifiedAt: isoNow(now) } : prev?.identifiedAt ? { identifiedAt: prev.identifiedAt } : {}),
  };
}

/** A hand-made cover (cover-overrides.json, by id) wins over the computed one; null means "no cover". */
function applyOverride(raw, overrides) {
  // a resolved year is never ambiguous: drop what a previous run left
  const { sameName: old, ...clean } = raw;
  const entry = raw.year ? clean : raw;
  if (!overrides || !Object.prototype.hasOwnProperty.call(overrides, entry.id)) return entry;
  const o = overrides[entry.id];
  // a hand cover is not a stand-in: the computed coverFrom goes with the computed cover
  if (o === null || typeof o === "string") {
    const copy = { ...entry, cover: o };
    delete copy.coverFrom;
    return copy;
  }
  // { cover, year, title }: the hand knows which game it is, so it is not ambiguous any more
  const { sameName, ...rest } = entry;
  if ("cover" in o) delete rest.coverFrom;
  return { ...rest, ...o };
}

async function main() {
  if (!token) console.error("GITHUB_TOKEN is not set: GitHub allows only 60 API calls per hour");
  mkdirSync(CACHE_DIR, { recursive: true });
  const now = Date.now();
  const catalogue = JSON.parse(readFileSync(CATALOGUE_PATH, "utf8"));
  const apps = readJson(APPS_PATH, []);
  const overrides = readJson(OVERRIDES_PATH, {});
  const folders = readJson(FOLDERS_PATH, {});
  const previous = readJson(OUT_PATH, { ports: {}, apps: [] });
  const previousPorts = previous.ports ?? {};
  const previousApps = new Map((previous.apps ?? []).map((a) => [a.id, a]));

  const state = makeState();
  const rows = [];
  const stats = { read: 0, unchanged: 0, skipped: 0, keptAfterError: 0, failed: [], notVisited: 0, identityResolved: 0 };
  const failureReasons = {};

  const androidPorts = catalogue.ports.filter((p) => p.assets?.android);
  await wikidata.prefetch(androidPorts.map((p) => p.title));
  const built = new Map();
  await forEachLimited(androidPorts, CONCURRENCY, state, async (port) => {
    const prev = previousPorts[port.id];
    try {
      const result = await buildPort(port, prev, state, now, rows);
      if (result.skip) {
        stats.skipped += 1;
        console.log(`${port.id}: skipped (${result.skip})`);
        return;
      }
      built.set(port.id, cleanEntry(result.entry));
      if (result.artRead) stats.identityResolved += 1;
      if (result.unchanged) stats.unchanged += 1;
      else {
        stats.read += 1;
        console.log(`${port.id}: ${result.entry.package} ${result.entry.release.tag}`);
      }
    } catch (err) {
      if (err instanceof RateLimited) {
        onRateLimit(state, err);
        return;
      }
      if (prev) {
        built.set(port.id, cleanEntry(prev));
        stats.keptAfterError += 1;
      }
      stats.failed.push(`${port.id}: ${err.message}`);
      failureReasons[err.message.replace(/\d+/g, "N")] = (failureReasons[err.message.replace(/\d+/g, "N")] ?? 0) + 1;
      console.error(`${port.id}: kept previous entry (${err.message})`);
    }
  });

  // Catalogue order, so the file does not change order between runs. A port not visited keeps its previous entry.
  const ports = {};
  for (const port of androidPorts) {
    if (built.has(port.id)) ports[port.id] = applyOverride({ id: port.id, ...built.get(port.id) }, overrides);
    else if (previousPorts[port.id]) {
      ports[port.id] = applyOverride({ id: port.id, ...cleanEntry(previousPorts[port.id]) }, overrides);
      stats.notVisited += 1;
    }
  }
  // a box of another console is marked as a stand-in, so the app can look for a better one; a hand-made cover stays as chosen
  for (const port of androidPorts) {
    const entry = ports[port.id];
    const byHand = overrides[port.id] === null || typeof overrides[port.id] === "string" || "cover" in (overrides[port.id] ?? {});
    const from = entry && !byHand ? standInOf(entry.cover, entry.platform ?? port.platform) : null;
    if (from) entry.coverFrom = from;
    if (entry) ports[port.id] = withFolder(entry, folders[port.id]);
  }
  for (const p of Object.values(ports)) delete p.id;

  const appList = [];
  for (const app of apps) {
    try {
      appList.push(await buildApp(app, previousApps.get(app.id), state, stats, now, rows, overrides));
    } catch (err) {
      stats.failed.push(`${app.id}: ${err.message}`);
      if (previousApps.has(app.id)) appList.push(previousApps.get(app.id));
    }
  }

  wikidata.save();
  writeFileSync(REPORT_PATH, `${JSON.stringify({ at: isoNow(now), rows }, null, 1)}\n`);

  const body = JSON.stringify({ schema: SCHEMA, ports, apps: appList });
  const previousBody = JSON.stringify({ schema: previous.schema, ports: previous.ports, apps: previous.apps });
  const changed = body !== previousBody;
  const updatedAt = changed || !previous.updatedAt ? isoNow(now) : previous.updatedAt;
  writeFileSync(OUT_PATH, `${JSON.stringify({ schema: SCHEMA, updatedAt, ports, apps: appList }, null, 2)}\n`);

  if (state.stopped) console.error(`GitHub rate limit reached (${state.reason}): the later fetches were not made, previous data kept.`);
  if (wikidata.stopped) console.error(`Wikidata stopped (${wikidata.stats.stoppedBy}): the titles left kept their previous identity.`);
  if (steam.stopped) console.error("Steam answered 429: the rest of the Steam lookups were skipped; they run again next time.");
  console.log(`Ports in file: ${Object.keys(ports).length} of ${androidPorts.length} with an Android asset`);
  console.log(`  APK read now: ${stats.read}, unchanged: ${stats.unchanged}, skipped (no matching release): ${stats.skipped}, previous entry kept after an error: ${stats.keptAfterError}, not visited: ${stats.notVisited}`);
  console.log(`  ports whose identity was resolved this run: ${stats.identityResolved}`);
  if (Object.keys(failureReasons).length) console.log(`  port failures by reason: ${JSON.stringify(failureReasons)}`);
  if (stats.failed.length) console.log(`  failed (port or app): ${stats.failed.length}`);
  console.log(`Apps: ${appList.length}`);
  console.log(changed ? `Wrote ${OUT_PATH}` : `Content unchanged; ${OUT_PATH} rewritten with the same updatedAt`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
