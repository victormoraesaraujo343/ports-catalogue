// I/O for the art sources: libretro-thumbnails listings (git trees API) and the Steam store.
// Matching rules are in art.mjs. Listings are cached in a git-ignored file for LISTING_TTL_MS.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { listingEntry, steamCoverUrl, steamSearchUrl, pickSteamItem, LIBRETRO_REPOS } from "./art.mjs";

export const LISTING_TTL_MS = 7 * 24 * 3600 * 1000;
const STEAM_GAP_MS = 250;
const FOLDERS = { boxarts: "Named_Boxarts", snaps: "Named_Snaps", titles: "Named_Titles" };

/**
 * libretro listings. `github(path)` is the API call of build-android.mjs (it returns { status, body }).
 * `listing(platform)` resolves to { boxarts, snaps, titles } (arrays of [name, sha]); a platform with no repo
 * resolves to null. Failures throw; a RateLimited error from `github` passes through unchanged.
 */
export function makeLibretro({ github, cachePath, log = console.error }) {
  const cache = readCache(cachePath);
  const inflight = new Map();
  let dirty = false;

  async function fetchListing(system) {
    const root = await github(`/repos/libretro-thumbnails/${system}/git/trees/master`);
    if (root.status !== 200) throw new Error(`libretro ${system} tree HTTP ${root.status}`);
    const out = {};
    for (const [key, folder] of Object.entries(FOLDERS)) {
      const node = (root.body.tree ?? []).find((n) => n.path === folder && n.type === "tree");
      if (!node) {
        out[key] = [];
        continue;
      }
      const sub = await github(`/repos/libretro-thumbnails/${system}/git/trees/${node.sha}`);
      if (sub.status !== 200) throw new Error(`libretro ${system}/${folder} HTTP ${sub.status}`);
      if (sub.body.truncated) log(`libretro ${system}/${folder}: listing truncated by GitHub, using what came back`);
      out[key] = (sub.body.tree ?? []).map(listingEntry).filter(Boolean);
    }
    return out;
  }

  async function listing(platform) {
    const system = LIBRETRO_REPOS[platform];
    if (!system) return null;
    const hit = cache[system];
    if (hit && Date.now() - hit.fetchedAt < LISTING_TTL_MS) return hit.listing;
    if (!inflight.has(system)) {
      inflight.set(system, fetchListing(system).then((l) => {
        cache[system] = { fetchedAt: Date.now(), listing: l };
        dirty = true;
        return l;
      }).finally(() => inflight.delete(system)));
    }
    return inflight.get(system);
  }

  function save() {
    if (!dirty) return;
    writeFileSync(cachePath, JSON.stringify(cache));
    dirty = false;
  }

  return { listing, save };
}

function readCache(path) {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

/**
 * Steam: one request at a time, STEAM_GAP_MS apart. A 429 stops Steam for the rest of the run.
 * coverFor(title) resolves to { url, status } where status is "found", "none", "stopped" or "error".
 * "stopped" and "error" mean the answer is unknown, so the caller keeps its previous value.
 */
export function makeSteam({ fetchImpl = fetch, gapMs = STEAM_GAP_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let chain = Promise.resolve();
  let stopped = false;

  function turn(fn) {
    const run = chain.then(async () => {
      try {
        return await fn();
      } finally {
        await sleep(gapMs);
      }
    });
    chain = run.catch(() => {});
    return run;
  }

  async function coverFor(title) {
    if (stopped) return { url: null, status: "stopped" };
    return turn(async () => {
      if (stopped) return { url: null, status: "stopped" };
      let res;
      try {
        res = await fetchImpl(steamSearchUrl(title), { headers: { "User-Agent": "ports-catalogue" }, signal: AbortSignal.timeout(20_000) });
      } catch {
        return { url: null, status: "error" };
      }
      if (res.status === 429) {
        await res.body?.cancel();
        stopped = true;
        return { url: null, status: "stopped" };
      }
      if (!res.ok) {
        await res.body?.cancel();
        return { url: null, status: "error" };
      }
      const json = await res.json().catch(() => null);
      const item = pickSteamItem(title, json?.items ?? []);
      if (!item) return { url: null, status: "none" };
      const cdn = steamCoverUrl(item.id);
      let head;
      try {
        head = await fetchImpl(cdn, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
      } catch {
        return { url: null, status: "error" };
      }
      await head.body?.cancel?.();
      if (head.status === 429) {
        stopped = true;
        return { url: null, status: "stopped" };
      }
      const type = head.headers.get("content-type") ?? "";
      if (head.status === 200 && type.startsWith("image/")) return { url: cdn, status: "found" };
      return { url: null, status: "none" };
    });
  }

  /** Cover of a known Steam app id (from Wikidata): only the HEAD check, the same status rules as coverFor. */
  async function coverById(appId) {
    if (stopped) return { url: null, status: "stopped" };
    return turn(async () => {
      if (stopped) return { url: null, status: "stopped" };
      const cdn = steamCoverUrl(appId);
      let head;
      try {
        head = await fetchImpl(cdn, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
      } catch {
        return { url: null, status: "error" };
      }
      await head.body?.cancel?.();
      if (head.status === 429) {
        stopped = true;
        return { url: null, status: "stopped" };
      }
      const type = head.headers.get("content-type") ?? "";
      if (head.status === 200 && type.startsWith("image/")) return { url: cdn, status: "found" };
      return { url: null, status: "none" };
    });
  }

  return { coverFor, coverById, get stopped() { return stopped; } };
}
