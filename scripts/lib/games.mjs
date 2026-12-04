// Game lists of the multi-game apps (no I/O). Each parser takes the text of the source and returns
// [{ id, name, status }]. Sources are untrusted: a row that does not fit is skipped, never guessed.

const TITLE_ID_RE = /^[0-9A-Fa-f]{16}$/;

/** peanuts-native: `peanuts_games.json`, written by its own tooling. `status` is null (the app has no status). */
export function parsePeanutsGames(text) {
  const json = JSON.parse(text);
  if (!Array.isArray(json.games)) throw new Error("peanuts_games.json has no games array");
  const games = [];
  for (const g of json.games) {
    const id = typeof g.title_id === "string" ? g.title_id.toUpperCase() : "";
    if (!TITLE_ID_RE.test(id) || typeof g.name !== "string" || !g.name.trim()) continue;
    games.push({ id, name: g.name.trim(), status: null });
  }
  return dedupe(games);
}

/** Splits one markdown table row into trimmed cells. Returns null for lines that are not table rows. */
function cellsOf(line) {
  const t = line.trim();
  if (!t.startsWith("|") || !t.endsWith("|")) return null;
  return t.slice(1, -1).split("|").map((c) => c.trim());
}

/** `[Name](link)` or plain text: the name without the link. */
function nameOf(cell) {
  const link = /^\[([^\]]+)\]\([^)]*\)$/.exec(cell);
  return (link ? link[1] : cell).trim();
}

/** The 16-digit title ID inside backticks, or null. */
function titleIdOf(cell) {
  const m = /`([0-9A-Fa-f]{16})`/.exec(cell);
  return m ? m[1].toUpperCase() : null;
}

/**
 * Rows of the README table whose header has a "Title ID" column (Swap2-Native's "Games" table).
 * Status comes from the last column: text that starts with "Plays" (bold markers ignored) is
 * "partial"; any other text is "experimental".
 */
export function parseSwap2Readme(markdown) {
  const games = [];
  const section = sectionOf(markdown, "Games");
  let statusCol = -1;
  for (const line of section) {
    const cells = cellsOf(line);
    if (!cells) continue;
    if (statusCol < 0) {
      // the header row: it must have a "Title ID" column; the status is the last column
      if (cells.some((c) => c.toLowerCase() === "title id")) statusCol = cells.length - 1;
      continue;
    }
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue; // separator row
    const id = titleIdOf(cells.join(" "));
    const name = cells[0] ? nameOf(cells[0]) : "";
    if (!id || !name) continue;
    const text = (cells[statusCol] ?? "").replace(/\*+/g, "").trim();
    games.push({ id, name, status: /^plays\b/i.test(text) ? "partial" : "experimental" });
  }
  return dedupe(games);
}

/**
 * Rows of the README table of Banana Native: `Name (`title id`) | build | status | notes`.
 * "Supported" is "playable", "Experimental" is "experimental". Other statuses are skipped.
 */
export function parseBananaReadme(markdown) {
  const games = [];
  const section = sectionOf(markdown, "Games");
  let header = false;
  for (const line of section) {
    const cells = cellsOf(line);
    if (!cells) continue;
    if (!header) {
      header = true; // the first table row is the header
      continue;
    }
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    const m = /^(.*?)\s*\(`([0-9A-Fa-f]{16})`\)\s*$/.exec(cells[0] ?? "");
    if (!m) continue;
    const status = { supported: "playable", experimental: "experimental" }[(cells[2] ?? "").toLowerCase()];
    if (!status) continue;
    games.push({ id: m[2].toUpperCase(), name: nameOf(m[1]), status });
  }
  return dedupe(games);
}

/** The lines under a `## <title>` heading, up to the next heading of the same or higher level. */
function sectionOf(markdown, title) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{1,6}\s+/.test(l) && l.replace(/^#+\s+/, "").trim().toLowerCase() === title.toLowerCase());
  if (start < 0) return [];
  const level = /^#+/.exec(lines[start])[0].length;
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    const h = /^(#{1,6})\s+/.exec(lines[i]);
    if (h && h[1].length <= level) break;
    out.push(lines[i]);
  }
  return out;
}

/** One game per title ID: the first row wins, as in the source's own order. */
function dedupe(games) {
  const seen = new Set();
  return games.filter((g) => (seen.has(g.id) ? false : seen.add(g.id)));
}
