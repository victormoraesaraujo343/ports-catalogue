// Which game a title is (no I/O). A title can be the name of several games (Doom 1993 and Doom 2016,
// Need for Speed: Most Wanted 2005 and 2012). This module decides the year of the game a port is based on,
// from the year the project states, from the candidates of Wikidata and from the port's platform.
// Steam dates are never used. Rules are in the commit that added this file, and the tests show each case.

import { normalizar, semParenteses } from "./art.mjs";

/** Platforms whose games are told apart by the earliest release on that platform (cartridge and disc consoles up to the 2000s). */
export const CLASSIC = new Set([
  "nes", "snes", "n64", "gb", "gbc", "gba", "ds", "gamecube", "wii", "genesis", "saturn",
  "dreamcast", "ps1", "ps2", "xbox", "xbox360", "psp",
]);

/** Wikidata platform labels that match each catalogue platform id. "other" has no filter. */
const PLATFORM_LABEL = {
  pc: /windows|ms-dos|^dos$|macos|mac os|linux|os x|classic mac/i,
  n64: /^nintendo 64$/i,
  snes: /super nintendo|super nes|super famicom/i,
  nes: /^(nintendo entertainment system|nes|famicom)$/i,
  gb: /^game boy$/i,
  gbc: /^game boy color$/i,
  gba: /^game boy advance$/i,
  ds: /^nintendo ds$/i,
  "3ds": /^nintendo 3ds$/i,
  gamecube: /gamecube/i,
  wii: /^wii$/i,
  wiiu: /^wii u$/i,
  switch: /^nintendo switch$/i,
  switch2: /^nintendo switch 2$/i,
  genesis: /mega drive|genesis/i,
  saturn: /^sega saturn$/i,
  dreamcast: /dreamcast/i,
  ps1: /^playstation$/i,
  ps2: /^playstation 2$/i,
  ps3: /^playstation 3$/i,
  ps4: /^playstation 4$/i,
  psp: /playstation portable/i,
  xbox: /^xbox$/i,
  xbox360: /^xbox 360$/i,
  arcade: /arcade/i,
};

/** The catalogue platform id of a Wikidata platform label, or null. */
export function platformIdOfLabel(label) {
  for (const [id, re] of Object.entries(PLATFORM_LABEL)) if (re.test(label)) return id;
  return null;
}

/** Does a candidate exist on this catalogue platform? "other" accepts everything; no platform data counts as a match (unknown, not excluded). */
export function candidateHasPlatform(candidate, platform) {
  if (!platform || platform === "other") return true;
  if (!candidate.platforms?.length) return true;
  const re = PLATFORM_LABEL[platform];
  if (!re) return true;
  return candidate.platforms.some((label) => re.test(label));
}

// ---- the year the project states ----

const VOCAB = new RegExp(
  "^(pc|dos|ms-dos|windows|win|mac|macos|linux|switch|ps[1-5]|playstation|psp|xbox|xbox360|wii|wiiu|gamecube|gc|n64|snes|nes|gb|gbc|gba|ds|3ds|arcade|mega|drive|genesis|saturn|dreamcast|remake|remaster|remastered|original|edition|port|android|ios|vr|for|and|the|portable|u|\\d)$",
  "i",
);
const PLATFORM_WORDS = "pc|dos|windows|mac|switch|ps[1-5]|playstation|xbox|wii|gamecube|n64|snes|psp|dreamcast|saturn|mega drive|genesis|arcade|3ds|gba|gbc|gb|nes|ds|android";
const YEAR = /(?<!\d)(19\d{2}|20\d{2})(?!\d)/g;

/**
 * The year stated in one text: "(2005)", "(Switch, 2023)", "(1998 DOS)" or "2005 PC". Only inside parentheses
 * with platform words around it, or a year followed by a platform name. Years of a name ("Dune 2000") and
 * ranges ("2000-2003") are not years of the game. `maxYear` is the current year.
 */
export function statedYearIn(text, maxYear) {
  const inRange = (y) => y >= 1978 && y <= maxYear;
  for (const m of text.matchAll(/\(([^()]*)\)/g)) {
    const content = m[1];
    if (/\d\s*[-–]\s*\d/.test(content)) continue;
    const years = [...content.matchAll(YEAR)].map((x) => Number(x[1]));
    if (years.length !== 1 || !inRange(years[0])) continue;
    const rest = content.replace(YEAR, " ").split(/[\s,;/]+/).filter(Boolean);
    if (rest.every((w) => VOCAB.test(w))) return years[0];
  }
  const bare = new RegExp(`(?<![\\w\\-–])(19\\d{2}|20\\d{2})\\s+(${PLATFORM_WORDS})\\b`, "i").exec(text);
  if (bare && inRange(Number(bare[1]))) return Number(bare[1]);
  return null;
}

/** The first stated year of several texts (title first, then description), or null. */
export function statedYear(texts, maxYear = new Date().getFullYear()) {
  for (const t of texts) {
    const y = statedYearIn(t ?? "", maxYear);
    if (y !== null) return y;
  }
  return null;
}

// ---- candidates ----

/** The names a title can go by when matching Wikidata labels: without parentheses, and without the recompilation words. */
export function titleVariants(title) {
  const forms = [semParenteses(title), title];
  return [...new Set(forms.map(normalizar).filter((s) => s.length > 0))];
}

/**
 * Candidates of the same game (same name, release years within 1 year of each other) become one.
 * A candidate is { id, label, year, platforms: [labels], steam }.
 */
export function mergeCandidates(list) {
  const sorted = [...list].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
  const groups = [];
  for (const c of sorted) {
    const g = c.year === null ? null : groups.find((x) => x.year !== null && Math.abs(x.year - c.year) <= 1);
    if (g) {
      g.platforms = [...new Set([...g.platforms, ...c.platforms])];
      g.steam ??= c.steam ?? null;
      g.ids.push(c.id);
    } else {
      groups.push({ id: c.id, ids: [c.id], label: c.label, year: c.year, platforms: [...c.platforms], steam: c.steam ?? null });
    }
  }
  return groups;
}

/**
 * The decision. Returns { year, stated, chosen, sameName?, source }:
 * - a stated year: the candidate within 1 year is chosen; with none, the stated year is trusted and no candidate's art is used;
 * - one candidate: it is the game;
 * - several: the candidates on the port's platform; one left is the game; for a classic console the earliest one is;
 * - still several: year null and sameName lists their years (the game is not known).
 */
export function identify({ title, description, platform, candidates, maxYear }) {
  const stated = statedYear([title, description ?? ""], maxYear);
  const merged = mergeCandidates(candidates);
  if (stated !== null) {
    const near = merged
      .filter((c) => c.year !== null && Math.abs(c.year - stated) <= 1)
      .sort((a, b) => Math.abs(a.year - stated) - Math.abs(b.year - stated));
    if (near.length) return { year: near[0].year, stated, chosen: near[0], source: "stated+candidate", merged };
    return { year: stated, stated, chosen: null, source: "stated", merged };
  }
  if (merged.length === 0) return { year: null, stated: null, chosen: null, source: "no-candidates", merged };
  if (merged.length === 1) return { year: merged[0].year, stated: null, chosen: merged[0], source: "single", merged };

  const here = merged.filter((c) => candidateHasPlatform(c, platform));
  if (here.length === 1) return { year: here[0].year, stated: null, chosen: here[0], source: "platform", merged };
  if (here.length > 1) {
    if (CLASSIC.has(platform)) {
      const earliest = here.filter((c) => c.year !== null).sort((a, b) => a.year - b.year)[0];
      if (earliest) return { year: earliest.year, stated: null, chosen: earliest, source: "platform-earliest", merged };
    }
    return { year: null, stated: null, chosen: null, sameName: yearsOf(here), source: "ambiguous", merged };
  }
  return { year: null, stated: null, chosen: null, sameName: yearsOf(merged), source: "ambiguous-no-platform", merged };
}

function yearsOf(list) {
  return [...new Set(list.map((c) => c.year).filter((y) => y !== null))].sort((a, b) => a - b);
}

/** The libretro name that matches the game exactly (same name without parentheses), USA first, or null. Never a prefix. */
export function exactBoxName(names, labels) {
  const want = new Set(labels.map((l) => normalizar(semParenteses(l))).filter(Boolean));
  const hits = names.filter((n) => want.has(normalizar(semParenteses(n))));
  hits.sort((a, b) => Number(!a.includes("(USA")) - Number(!b.includes("(USA")) || a.length - b.length);
  return hits[0] ?? null;
}
