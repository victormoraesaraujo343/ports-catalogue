import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildQuery, makeWikidata, rowsToCandidates, variantsOf } from "./wikidata.mjs";

const row = (t, id, year, pls = "", steam) => ({
  t: { value: t },
  i: { value: `http://www.wikidata.org/entity/${id}` },
  ...(year !== null ? { ano: { value: String(year) } } : {}),
  ...(pls ? { pls: { value: pls } } : {}),
  ...(steam ? { steam: { value: steam } } : {}),
});

test("query: exact labels in English and multilingual, video game subclasses, dated items only", () => {
  const q = buildQuery(["Marathon", "Doom"]);
  assert.match(q, /"Marathon"@en "Marathon"@mul/);
  assert.match(q, /wdt:P31\/wdt:P279\* wd:Q7889/);
  assert.match(q, /\?i wdt:P577 \?d \./);
});

test("rows → candidates: undated items are dropped, platforms and Steam id kept", () => {
  const out = rowsToCandidates([
    row("Perfect Dark", "Q106547243", null, "", "2986410"),
    row("Perfect Dark", "Q1408723", 2000, "Nintendo 64"),
    row("Prey", "Q4047343", 2017, "Microsoft Windows", "480490"),
    row("Prey", "Q4047343", 2017, "Microsoft Windows|macOS", "480490"),
  ]);
  assert.deepEqual(Object.keys(out).sort(), ["Perfect Dark", "Prey"]);
  assert.equal(out["Perfect Dark"].length, 1);
  assert.equal(out["Perfect Dark"][0].id, "Q1408723");
  assert.equal(out.Prey.length, 2);
  assert.deepEqual(out.Prey[1].platforms, ["Microsoft Windows", "macOS"]);
});

test("variants: subtitle punctuation, and/&, case", () => {
  const v = variantsOf("Banjo-Kazooie: Nuts & Bolts");
  assert.ok(v.includes("Banjo-Kazooie - Nuts & Bolts"));
  assert.ok(v.includes("Banjo-Kazooie Nuts and Bolts"));
  assert.ok(v.includes("banjo-kazooie: nuts & bolts"));
  assert.ok(!v.includes("Banjo-Kazooie: Nuts & Bolts"), "the title itself is not a variant");
});

/** A fake endpoint: answers each requested string from `db`; `script` decides 429s per call. */
function fakeEndpoint(db, script = () => 200) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const q = new URLSearchParams(opts.body).get("query");
    const strings = [...q.matchAll(/"((?:[^"\\]|\\.)*)"@en/g)].map((m) => JSON.parse(`"${m[1]}"`));
    const n = calls.length;
    calls.push(strings);
    const status = script(n);
    if (status === 429) return new Response("", { status: 429, headers: { "retry-after": "1" } });
    const bindings = strings.flatMap((s) => (db[s] ?? []).map((r) => row(s, r.id, r.year, r.pls, r.steam)));
    return new Response(JSON.stringify({ results: { bindings } }), { status: 200 });
  };
  return { fetchImpl, calls };
}

const quiet = () => {};
const noSleep = async () => {};

test("prefetch: a title is looked up once, cached for 90 days; a second run makes no request", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wd-"));
  const path = join(dir, "wd.json");
  const db = { Marathon: [{ id: "Q795399", year: 1994, pls: "Classic Mac OS" }] };
  const { fetchImpl, calls } = fakeEndpoint(db);
  const wd = makeWikidata({ cachePath: path, fetchImpl, sleep: noSleep, gapMs: 0, log: quiet });
  await wd.prefetch(["Marathon", "Marathon"]);
  assert.equal(calls.length, 1);
  assert.equal(wd.candidatesOf("Marathon")[0].year, 1994);
  wd.save();
  const again = makeWikidata({ cachePath: path, fetchImpl, sleep: noSleep, gapMs: 0, log: quiet });
  await again.prefetch(["Marathon"]);
  assert.equal(calls.length, 1, "no request on the warm run");
  assert.equal(again.candidatesOf("Marathon")[0].id, "Q795399");
});

test("second pass: a title with no hit is tried with its variants", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wd-"));
  const db = { "Banjo-Kazooie Nuts and Bolts": [{ id: "Q9", year: 2008, pls: "Xbox 360" }] };
  const { fetchImpl, calls } = fakeEndpoint(db);
  const wd = makeWikidata({ cachePath: join(dir, "wd.json"), fetchImpl, sleep: noSleep, gapMs: 0, log: quiet });
  await wd.prefetch(["Banjo-Kazooie: Nuts & Bolts"]);
  assert.equal(calls.length, 2);
  assert.equal(wd.candidatesOf("Banjo-Kazooie: Nuts & Bolts")[0].id, "Q9");
});

test("two 429s in a row stop the run; the titles left are not looked up and have no candidates", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wd-"));
  const { fetchImpl } = fakeEndpoint({}, () => 429);
  const logs = [];
  const wd = makeWikidata({ cachePath: join(dir, "wd.json"), fetchImpl, sleep: noSleep, gapMs: 0, log: (m) => logs.push(m) });
  await wd.prefetch(["A game", "Another game"]);
  assert.equal(wd.stopped, true);
  assert.equal(wd.stats.stoppedBy, "429 twice in a row");
  assert.equal(wd.candidatesOf("A game"), undefined);
  assert.ok(logs.some((m) => m.includes("left for the next run") || m.includes("titles left")));
});

test("the time budget stops the run before the next batch", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wd-"));
  const { fetchImpl, calls } = fakeEndpoint({});
  let t = 0;
  const wd = makeWikidata({ cachePath: join(dir, "wd.json"), fetchImpl, sleep: noSleep, gapMs: 0, budgetMs: 10, now: () => t, log: quiet });
  t = 100; // past the deadline already
  await wd.prefetch(["Something"]);
  assert.equal(calls.length, 0);
  assert.equal(wd.stats.stoppedBy, "time budget");
});

test("batches of 40 titles per request", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wd-"));
  const { fetchImpl, calls } = fakeEndpoint({});
  const wd = makeWikidata({ cachePath: join(dir, "wd.json"), fetchImpl, sleep: noSleep, gapMs: 0, log: quiet });
  await wd.prefetch(Array.from({ length: 85 }, (_, i) => `Title ${i}`));
  assert.equal(calls[0].length, 40);
  assert.equal(calls[1].length, 40);
  assert.equal(calls[2].length, 5);
});
