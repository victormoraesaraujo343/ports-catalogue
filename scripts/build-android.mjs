#!/usr/bin/env node
// Writes android.json: the Android APK of every port (ports-catalogue.json, entries with assets.android)
// and the multi-game apps (multi-apps.json). The requirements come from the APK itself, read with HTTP
// Range requests (scripts/lib/apk.mjs), and the screenshots from the port's own repo.
// Usage: GITHUB_TOKEN=... node scripts/build-android.mjs
//
// Reuse: a port whose release tag and APK URL are unchanged keeps its entry and its APK is not read again.
// A failed port keeps its previous entry. A GitHub rate limit stops every later fetch; the file is still
// written. updatedAt changes only when the content does.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readApkInfo } from "./lib/apk.mjs";
import { parseBananaReadme, parsePeanutsGames, parseSwap2Readme } from "./lib/games.mjs";
import { pickRelease } from "./lib/releases.mjs";
import { MAX_REPO_SCREENSHOTS, readmeImages, treeImages } from "./lib/screenshots.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_PATH = resolve(ROOT, "android.json");
const CATALOGUE_PATH = resolve(ROOT, "ports-catalogue.json");
const APPS_PATH = resolve(ROOT, "multi-apps.json");
const CONCURRENCY = 6;
const SCHEMA = 1;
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

/**
 * Screenshots of a repo: README images first, then the image folders of the tree, up to 5.
 * The tree is read only when the README gave fewer than 5.
 */
async function screenshotsOf(repo) {
  const urls = [];
  const readme = await github(`/repos/${repo}/readme`);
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

/** Shared state of one run: a rate limit stops every later fetch. */
function makeState() {
  return { stopped: false, reason: null };
}

function onRateLimit(state, err) {
  state.stopped = true;
  state.reason = err.message;
}

/**
 * One port. Returns { entry, unchanged } or { skip }. Throws on an error, so the caller keeps the previous entry.
 */
async function buildPort(port, previous, state) {
  const release = await findRelease(port.repo, { pattern: port.assets.android.pattern, channel: port.channel ?? "latest" });
  if (!release) return { skip: "no release with a matching APK" };

  if (previous && sameRelease(previous.release, release)) {
    if (Array.isArray(previous.screenshots)) return { entry: previous, unchanged: true };
    // only the screenshots are missing (an entry from before they existed)
    const screenshots = await screenshotsOf(port.repo);
    return { entry: { ...previous, screenshots }, unchanged: true };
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

  const entry = {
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
  return { entry, unchanged: false };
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

/**
 * One multi-game app. The APK gives package, abis, minSdk and release; the hand values win where set
 * (package for an app with no APK, ramGb), and minSdk is the larger of the hand value and the APK's.
 * Returns the entry, or null when there is nothing to keep.
 */
async function buildApp(app, prev, state, stats) {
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
  };
}

async function main() {
  if (!token) console.error("GITHUB_TOKEN is not set: GitHub allows only 60 API calls per hour");
  const catalogue = JSON.parse(readFileSync(CATALOGUE_PATH, "utf8"));
  const apps = readJson(APPS_PATH, []);
  const previous = readJson(OUT_PATH, { ports: {}, apps: [] });
  const previousPorts = previous.ports ?? {};
  const previousApps = new Map((previous.apps ?? []).map((a) => [a.id, a]));

  const state = makeState();
  const stats = { read: 0, unchanged: 0, skipped: 0, keptAfterError: 0, failed: [], notVisited: 0 };
  const failureReasons = {};

  const androidPorts = catalogue.ports.filter((p) => p.assets?.android);
  const built = new Map();
  await forEachLimited(androidPorts, CONCURRENCY, state, async (port) => {
    const prev = previousPorts[port.id];
    try {
      const result = await buildPort(port, prev, state);
      if (result.skip) {
        stats.skipped += 1;
        console.log(`${port.id}: skipped (${result.skip})`);
        return;
      }
      built.set(port.id, result.entry);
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
        built.set(port.id, prev);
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
    if (built.has(port.id)) ports[port.id] = built.get(port.id);
    else if (previousPorts[port.id]) {
      ports[port.id] = previousPorts[port.id];
      stats.notVisited += 1;
    }
  }

  const appList = [];
  for (const app of apps) {
    try {
      appList.push(await buildApp(app, previousApps.get(app.id), state, stats));
    } catch (err) {
      stats.failed.push(`${app.id}: ${err.message}`);
      if (previousApps.has(app.id)) appList.push(previousApps.get(app.id));
    }
  }

  const body = JSON.stringify({ schema: SCHEMA, ports, apps: appList });
  const previousBody = JSON.stringify({ schema: previous.schema, ports: previous.ports, apps: previous.apps });
  const changed = body !== previousBody;
  const updatedAt = changed || !previous.updatedAt
    ? new Date().toISOString().replace(/\.\d{3}Z$/, "Z")
    : previous.updatedAt;
  writeFileSync(OUT_PATH, `${JSON.stringify({ schema: SCHEMA, updatedAt, ports, apps: appList }, null, 2)}\n`);

  if (state.stopped) console.error(`GitHub rate limit reached (${state.reason}): the later fetches were not made, previous data kept.`);
  console.log(`Ports in file: ${Object.keys(ports).length} of ${androidPorts.length} with an Android asset`);
  console.log(`  APK read now: ${stats.read}, unchanged: ${stats.unchanged}, skipped (no matching release): ${stats.skipped}, previous entry kept after an error: ${stats.keptAfterError}, not visited: ${stats.notVisited}`);
  if (Object.keys(failureReasons).length) console.log(`  port failures by reason: ${JSON.stringify(failureReasons)}`);
  if (stats.failed.length) console.log(`  failed (port or app): ${stats.failed.length}`);
  console.log(`Apps: ${appList.length}`);
  console.log(changed ? `Wrote ${OUT_PATH}` : `Content unchanged; ${OUT_PATH} rewritten with the same updatedAt`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
