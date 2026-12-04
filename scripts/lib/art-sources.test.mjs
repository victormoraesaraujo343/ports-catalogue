import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSteam } from "./art-sources.mjs";
import { steamBrowseUrl, steamCapsuleUrl, steamCoverUrl } from "./art.mjs";

// The store browse answer for Rayman Origins (app 207490), trimmed to the fields that are read.
const RAYMAN_BROWSE = {
  response: {
    store_items: [{
      id: 207490,
      name: "Rayman® Origins",
      assets: {
        asset_url_format: "steam/apps/207490/${FILENAME}?t=1792082676",
        library_capsule: "8510a9c91e14d414a2100a1066aaceec615e361d/library_capsule.jpg",
        library_capsule_2x: "8510a9c91e14d414a2100a1066aaceec615e361d/library_capsule_2x.jpg",
      },
    }],
  },
};
const RAYMAN_CAPSULE = "https://shared.steamstatic.com/store_item_assets/steam/apps/207490/8510a9c91e14d414a2100a1066aaceec615e361d/library_capsule_2x.jpg?t=1792082676";

test("steamBrowseUrl asks for the assets of the app in english, US, with no key", () => {
  const url = new URL(steamBrowseUrl(207490));
  assert.equal(url.origin + url.pathname, "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/");
  assert.deepEqual(JSON.parse(url.searchParams.get("input_json")), {
    ids: [{ appid: 207490 }],
    context: { language: "english", country_code: "US" },
    data_request: { include_assets: true },
  });
});

test("steamCapsuleUrl joins the 2x capsule to the asset format; 1x when there is no 2x; null without a capsule", () => {
  assert.equal(steamCapsuleUrl(RAYMAN_BROWSE, 207490), RAYMAN_CAPSULE);
  const oneX = structuredClone(RAYMAN_BROWSE);
  delete oneX.response.store_items[0].assets.library_capsule_2x;
  assert.equal(steamCapsuleUrl(oneX, 207490), RAYMAN_CAPSULE.replace("library_capsule_2x", "library_capsule"));
  assert.equal(steamCapsuleUrl(RAYMAN_BROWSE, 1), null, "an answer for another app");
  assert.equal(steamCapsuleUrl({ response: { store_items: [] } }, 207490), null);
  assert.equal(steamCapsuleUrl(null, 207490), null);
});

test("steamCapsuleUrl: a portrait.png or header file is a stretched banner, not a capsule (app 13530)", () => {
  const banner = structuredClone(RAYMAN_BROWSE);
  const assets = banner.response.store_items[0].assets;
  delete assets.library_capsule_2x;
  assets.library_capsule = "portrait.png";
  assert.equal(steamCapsuleUrl(banner, 207490), null);
  assets.library_capsule = "header.jpg";
  assert.equal(steamCapsuleUrl(banner, 207490), null);
});

/** A fake fetch: each call takes the next answer from `answers`, in order, and records the request. */
function fakeFetch(answers) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET" });
    const next = answers.shift();
    if (!next) throw new Error(`unexpected request ${url}`);
    return {
      status: next.status,
      ok: next.status >= 200 && next.status < 300,
      headers: new Headers(next.type ? { "content-type": next.type } : {}),
      body: null,
      json: async () => next.json,
    };
  };
  return { fetchImpl, calls };
}

const NO_SLEEP = async () => {};

test("coverById: the old library_600x900 when it is there, with no store call", async () => {
  const { fetchImpl, calls } = fakeFetch([{ status: 200, type: "image/jpeg" }]);
  const steam = makeSteam({ fetchImpl, gapMs: 0, sleep: NO_SLEEP });
  const r = await steam.coverById(1262560);
  assert.deepEqual(r, { url: steamCoverUrl(1262560), status: "found" });
  assert.equal(calls.length, 1);
});

test("coverById: a 404 on the old file asks the store and HEAD-checks the capsule it gives (Rayman Origins)", async () => {
  const { fetchImpl, calls } = fakeFetch([
    { status: 404, type: "text/html" },
    { status: 200, json: RAYMAN_BROWSE },
    { status: 200, type: "image/jpeg" },
  ]);
  const steam = makeSteam({ fetchImpl, gapMs: 0, sleep: NO_SLEEP });
  const r = await steam.coverById(207490);
  assert.deepEqual(r, { url: RAYMAN_CAPSULE, status: "found" });
  assert.equal(calls[1].url.startsWith("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/"), true);
  assert.equal(calls[2].method, "HEAD");
  assert.equal(calls[2].url, RAYMAN_CAPSULE);
});

test("coverById: no capsule in the store answer is none, and a 429 on the store stops Steam", async () => {
  const none = makeSteam({ fetchImpl: fakeFetch([{ status: 404 }, { status: 200, json: { response: { store_items: [] } } }]).fetchImpl, gapMs: 0, sleep: NO_SLEEP });
  assert.deepEqual(await none.coverById(999), { url: null, status: "none" });

  const limited = makeSteam({ fetchImpl: fakeFetch([{ status: 404 }, { status: 429 }]).fetchImpl, gapMs: 0, sleep: NO_SLEEP });
  assert.deepEqual(await limited.coverById(207490), { url: null, status: "stopped" });
  assert.equal(limited.stopped, true);
  assert.deepEqual(await limited.coverById(1), { url: null, status: "stopped" }, "later lookups do not ask again");
});

test("coverFor: the store's capsule is used for an app whose old file is missing", async () => {
  const search = { items: [{ id: 207490, name: "Rayman® Origins" }] };
  const { fetchImpl } = fakeFetch([
    { status: 200, json: search },
    { status: 404, type: "text/html" },
    { status: 200, json: RAYMAN_BROWSE },
    { status: 200, type: "image/jpeg" },
  ]);
  const steam = makeSteam({ fetchImpl, gapMs: 0, sleep: NO_SLEEP });
  assert.deepEqual(await steam.coverFor("Rayman Origins"), { url: RAYMAN_CAPSULE, status: "found" });
});

test("coverFor: an exact name with no store match is none, with no HEAD request", async () => {
  const { fetchImpl, calls } = fakeFetch([{ status: 200, json: { items: [{ id: 1, name: "Something Else" }] } }]);
  const steam = makeSteam({ fetchImpl, gapMs: 0, sleep: NO_SLEEP });
  assert.deepEqual(await steam.coverFor("Rayman Origins"), { url: null, status: "none" });
  assert.equal(calls.length, 1);
});

test("the gap is paid between the two requests of one lookup", async () => {
  const waits = [];
  const { fetchImpl } = fakeFetch([{ status: 404 }, { status: 200, json: RAYMAN_BROWSE }, { status: 200, type: "image/jpeg" }]);
  const steam = makeSteam({ fetchImpl, gapMs: 250, sleep: async (ms) => { waits.push(ms); } });
  await steam.coverById(207490);
  assert.equal(waits.filter((ms) => ms === 250).length, 3, "one gap between requests and one after the lookup");
});
