// Wikidata client (I/O): candidate games for many titles at once, with one SPARQL query per batch of titles.
// One request at a time, a pause between requests, a total time budget per run, and the daily job never hangs:
// when the budget runs out, or the server answers 429 twice in a row, the rest is left for the next run.
// A generic User-Agent with no personal data. Results are cached per title for 90 days in .cache/wikidata.json.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { semParenteses } from "./art.mjs";

export const USER_AGENT = "ports-catalogue-build/1.0 (catalogue script; no contact)";
export const TTL_MS = 90 * 24 * 3600 * 1000;
export const BATCH = 40;
export const GAP_MS = 1000;
export const BUDGET_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 60_000;
const ENDPOINT = "https://query.wikidata.org/sparql";

/**
 * The SPARQL for a list of search strings: items whose label or alias is exactly the string (English or
 * multilingual), that are a video game or a subclass of one, and that have a release date (MIN year of P577).
 */
export function buildQuery(strings) {
  const values = strings.flatMap((s) => [`${JSON.stringify(s)}@en`, `${JSON.stringify(s)}@mul`]).join(" ");
  return `SELECT ?t ?i (MIN(YEAR(?d)) AS ?ano) (GROUP_CONCAT(DISTINCT ?pl;separator="|") AS ?pls) (SAMPLE(?s) AS ?steam) WHERE {
 VALUES ?t { ${values} } ?i rdfs:label|skos:altLabel ?t . ?i wdt:P31/wdt:P279* wd:Q7889 .
 ?i wdt:P577 ?d .
 OPTIONAL { ?i wdt:P1733 ?s } OPTIONAL { ?i wdt:P400 ?p . ?p rdfs:label ?pl FILTER(LANG(?pl)="en") } } GROUP BY ?t ?i`;
}

/**
 * SPARQL bindings → { [string]: candidates }. A candidate is { id, label, year, platforms, steam }; the label is the
 * search string. Rows without a year are dropped (an item with no date is not a candidate).
 */
export function rowsToCandidates(bindings) {
  const out = {};
  for (const b of bindings) {
    const key = b.t.value;
    const year = b.ano ? Number(b.ano.value) : null;
    if (year === null) continue;
    const id = b.i.value.split("/").pop();
    const platforms = b.pls?.value ? [...new Set(b.pls.value.split("|").filter(Boolean))] : [];
    (out[key] ??= []).push({ id, label: key, year, platforms, steam: b.steam?.value ?? null });
  }
  return out;
}

/**
 * Variants of a title for the second pass: the subtitle punctuation (kept, " - " or dropped), "and" or "&", and the
 * case, in every combination. The title itself is not a variant.
 */
export function variantsOf(title) {
  const base = semParenteses(title).trim();
  const colon = [base, base.replace(/:\s*/g, " - "), base.replace(/:\s*/g, " ")];
  const amp = (x) => [x, x.replace(/\s*&\s*/g, " and ")];
  const cases = (x) => [x, x.toLowerCase(), x.replace(/\b\w/g, (c) => c.toUpperCase())];
  const forms = new Set(colon.flatMap((c) => amp(c)).flatMap((x) => cases(x)));
  forms.delete(base);
  return [...forms].map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/**
 * makeWikidata({ cachePath }) → { prefetch(titles), candidatesOf(title), save(), stats, stopped }.
 * prefetch looks up the titles without a fresh cache entry: pass 1 with the title, pass 2 with the variants of
 * the titles that found no game. It stops at the time budget, or after two 429s in a row, and logs what is left.
 * candidatesOf(title) returns the candidates (possibly []), or undefined when the title was not looked up.
 */
export function makeWikidata({
  fetchImpl = fetch,
  cachePath,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = Date.now,
  budgetMs = BUDGET_MS,
  gapMs = GAP_MS,
  log = console.log,
} = {}) {
  const cache = readCache(cachePath);
  cache.titles ??= {};
  let dirty = false;
  let stopped = false;
  const stats = { requests: 0, fetched: 0, left: 0, stoppedBy: null };
  // one budget for the whole run, however many prefetch calls there are
  const deadline = now() + budgetMs;

  const fresh = (key) => Boolean(cache.titles[key] && now() - cache.titles[key].at < TTL_MS);

  async function query(strings) {
    const body = new URLSearchParams({ query: buildQuery(strings) }).toString();
    const res = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    stats.requests += 1;
    if (res.status === 429) {
      const retry = Number(res.headers.get("retry-after")) || 30;
      await res.body?.cancel();
      return { throttled: true, retry: Math.min(retry, 120) };
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    return { rows: rowsToCandidates(json.results.bindings) };
  }

  /** Runs the strings in batches; onAnswer(string, candidates) for each. Returns false when it had to stop. */
  async function runPass(strings, onAnswer) {
    if (stopped) return false;
    let consecutive429 = 0;
    let batches = 0;
    for (let i = 0; i < strings.length; i += BATCH) {
      if (now() > deadline) {
        stopped = true;
        stats.stoppedBy = "time budget";
        return false;
      }
      const batch = strings.slice(i, i + BATCH);
      let result;
      try {
        result = await query(batch);
      } catch (err) {
        log(`wikidata: batch failed (${err.message}); left for the next run`);
        stats.stoppedBy = `error: ${err.message}`;
        stopped = true;
        return false;
      }
      if (result.throttled) {
        consecutive429 += 1;
        if (consecutive429 >= 2) {
          stopped = true;
          stats.stoppedBy = "429 twice in a row";
          return false;
        }
        log(`wikidata: 429, waiting ${result.retry}s`);
        await sleep(result.retry * 1000);
        i -= BATCH; // the same batch again
        continue;
      }
      consecutive429 = 0;
      for (const s of batch) onAnswer(s, result.rows[s] ?? []);
      batches += 1;
      if (batches % 5 === 0) log(`wikidata: ${batches} batches in this pass, ${stats.requests} requests so far`);
      await sleep(gapMs);
    }
    return true;
  }

  async function prefetch(titles) {
    const unique = [...new Set(titles.map((t) => semParenteses(t).trim()).filter(Boolean))];
    const needed = unique.filter((t) => !fresh(t));
    log(`wikidata: ${unique.length} titles, ${needed.length} to look up`);
    const found = new Map();
    await runPass(needed, (s, c) => found.set(s, c));
    // second pass, only with the variants of the titles that found no game
    const noHit = needed.filter((t) => found.has(t) && found.get(t).length === 0);
    const pairs = [];
    for (const t of noHit) for (const v of variantsOf(t)) pairs.push([t, v]);
    const variants = [...new Set(pairs.map(([, v]) => v))];
    const variantHits = new Map();
    if (!stopped && variants.length) {
      log(`wikidata: second pass, ${noHit.length} titles with no game, ${variants.length} variants`);
      await runPass(variants, (v, c) => {
        if (c.length) variantHits.set(v, c);
      });
    }
    for (const [t, v] of pairs) {
      if (!found.get(t)?.length && variantHits.has(v)) found.set(t, variantHits.get(v));
    }
    let answered = 0;
    for (const t of needed) {
      if (!found.has(t)) continue;
      cache.titles[t] = { at: now(), candidates: found.get(t) };
      dirty = true;
      answered += 1;
    }
    stats.fetched += answered;
    const left = needed.length - answered;
    stats.left += left;
    if (left) log(`wikidata: ${left} titles left for the next run (${stats.stoppedBy})`);
    save();
  }

  function candidatesOf(title) {
    const key = semParenteses(title).trim();
    return fresh(key) ? cache.titles[key].candidates : undefined;
  }

  function save() {
    if (!dirty) return;
    writeFileSync(cachePath, JSON.stringify(cache));
    dirty = false;
  }

  return { prefetch, candidatesOf, save, stats, get stopped() { return stopped; } };
}

function readCache(path) {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}
