// Which console or computer a port came from (no I/O). Used only when the catalogue says "other": a port made
// from the PC version must not get the box of a console it never ran on, above all a handheld (issue #11).
// Evidence, in order: the port's own words (title, repo name, description); its README opening; the identified
// game, when it is on exactly one platform. Hand values (cover-overrides.json, or a platform the catalogue
// already gives) always win, because this is only called for "other".

import { LIBRETRO_BASE, LIBRETRO_REPOS } from "./art.mjs";
import { platformIdOfLabel } from "./identify.mjs";

/** Words that say the port was made from the computer version. "PC port" and "native PC" name the target, so they do not count. */
const PC_SOURCE = [
  /\.exe\b/i,
  /\bx86-32\b/i,
  /\bPC version\b/i,
  /\(PC(?!\s*port\b)/i,
  /\bPC Black Edition\b/i,
  /\bCarbon PC\b/i,
  /\bPC\/Steam\b/i,
  /PCRecomp/i,
  /\bDOS\b/, // upper case only: "dos" is a word in other languages
];

/** "x86" alone is weak: an Xbox game's code is x86 too, so a console name in the same text overrides it. */
const WEAK_PC_SOURCE = /\bx86\b/i;
const CONSOLE_WORD = /\b(xbox|gamecube|playstation|ps[1-5]|wii|nintendo|dreamcast|saturn|psp|n64|snes|genesis|mega drive)\b/i;

/** Handheld consoles. Their boxes never stand in for a home console's game. */
export const HANDHELD = new Set(["gb", "gbc", "gba", "ds", "3ds", "psp"]);

/** Home consoles in the order a PC or unknown port takes its stand-in box (ps4 first when it is there). */
export const HOME_ORDER = ["ps4", "xbox360", "ps2", "xbox", "gamecube", "wii", "wiiu", "ps1", "dreamcast", "saturn", "n64", "snes", "genesis", "nes"];

/** "pc" when one of the texts says the port came from the computer version, else null. */
export function pcSourceIn(texts) {
  const all = texts.filter((t) => typeof t === "string" && t.length > 0);
  if (all.some((t) => PC_SOURCE.some((re) => re.test(t)))) return "pc";
  if (all.some((t) => WEAK_PC_SOURCE.test(t)) && !all.some((t) => CONSOLE_WORD.test(t))) return "pc";
  return null;
}

// ---- README ----

const README_OPENING = 1500;

/** The text a reader sees at the top of a README: no comments, images, badges, URLs or HTML. The first `max` characters. */
export function visibleOpening(markdown, max = README_OPENING) {
  const text = String(markdown ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ") // images and badges
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // links keep their text
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[*_`#>|]+/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
  return text.slice(0, max);
}

/** Release files of the port's own downloads (its Windows .exe, its APK, its x86-64 Linux build): not the game it came from. */
const ARTIFACT = /[\w.-]*(?:windows|win|macos|mac|linux|android|arm64|x64|x86[-_]64)[\w.-]*\.(?:exe|apk|dmg|appimage|msi|zip)\b/gi;
const X86_64 = /\bx86[-_]64\b/gi;

/** "Made for Android", "runs on Steam Deck", "for Windows/Linux": the target of the port, not its source. */
const TARGET_LEAD = /\b(?:runs? on|works? on|compatible with|available (?:on|for)|ported to|port to|for)\s+(?=(?:the\s+)?(?:Nintendo\s+)?(?:Switch|Steam Deck|Steam|Android|Windows|Linux|macOS|Mac|PC|iOS|arm64|phones?|handhelds?|tablets?|desktops?)\b)[^.\n;:|]{0,80}/gi;

/** A console name right before controller talk ("Xbox controller", "PlayStation DualSense pad", "Switch Pro controller") is the controller's name: it is taken out. */
const CONTROLLER_NAME = /\b(?:Xbox(?:\s+(?:360|One|Series))?|PlayStation(?:\s+\d)?|PS[1-5]|Nintendo(?:\s+Switch)?|Switch|Wii|GameCube)(?=[\s-]+(?:Pro\s+)?(?:DualSense|DualShock|Joy-?Con|controllers?|gamepads?|pads?|layouts?|buttons?|controls?|inputs?|triggers?)\b)/gi;
const BARE_PAD = /\b(?:DualSense|DualShock|Joy-?Con)\b/gi;

/** A mention in a sentence that says "not", "without" or "emulates" is what the port is not. */
const NEGATED = /\b(?:not|no(?!\s+oficial)|never|without|isn't|doesn't|does not|emulat\w*|instead of|rather than)\b/i;

const SERIAL_1 = /\b(?:SLUS|SLES|SCUS|SCES|SLPS|SLPM|SCPS)-0[01]\d{3}\b/;
const SERIAL_2 = /\b(?:SLUS|SLES|SCUS|SCES|SLPS|SLPM|SCPS)-2\d{4}\b/;
const FORMAT_CUBE_OR_WII = /\.(?:gcm|rvz|dol)\b|\b(?:GCM|RVZ|DOL)\b/;

/** Names of each console, with the evidence that is strong on its own. A plain name is weak. */
const CONSOLES = [
  { id: "xbox360", name: /\bXbox\s+360\b/, strong: [/\.xex\b|\bXEX\b/] },
  { id: "xbox", name: /\bXbox\b(?!\s*(?:360|One|Series))/, strong: [/\boriginal Xbox\b/, /\bXbox Black Edition\b/, /\.xbe\b|\bXBE\b/i] },
  { id: "ps4", name: /\bPlayStation\s+4\b|\bPS4\b/ },
  { id: "ps3", name: /\bPlayStation\s+3\b|\bPS3\b/ },
  { id: "ps2", name: /\bPlayStation\s+2\b|\bPS2\b/, strong: [SERIAL_2] },
  { id: "psp", name: /\bPlayStation\s+Portable\b|\bPSP\b/ },
  { id: "ps1", name: /\bPlayStation\b(?!\s*(?:\d|Portable|Vita|Now|Plus|Store|Network))|\bPS1\b|\bPSX\b/, strong: [SERIAL_1] },
  { id: "wiiu", name: /\bWii\s+U\b/ },
  { id: "wii", name: /\bWii\b(?!\s+U\b)/, format: FORMAT_CUBE_OR_WII },
  { id: "gamecube", name: /\bGameCube\b|\bGCN\b/, format: FORMAT_CUBE_OR_WII },
  { id: "n64", name: /\bNintendo\s+64\b|\bN64\b/, strong: [/\.(?:z64|n64|v64)\b/i] },
  { id: "snes", name: /\bSuper\s+(?:Nintendo|Famicom)\b|\bSNES\b/ },
  { id: "nes", name: /\bNintendo\s+Entertainment\s+System\b|\bNES\b|(?<!Super\s)\bFamicom\b/ },
  { id: "ds", name: /\bNintendo\s+DS\b|\bNDS\b/, strong: [/\.nds\b/i] },
  { id: "3ds", name: /\bNintendo\s+3DS\b|\b3DS\b/, strong: [/\.(?:3ds|cia)\b/i] },
  { id: "gba", name: /\bGame\s+Boy\s+Advance\b|\bGBA\b/ },
  { id: "gbc", name: /\bGame\s+Boy\s+Color\b|\bGBC\b/ },
  { id: "gb", name: /\bGame\s+Boy\b(?!\s+(?:Color|Advance))/ },
  { id: "dreamcast", name: /\bDreamcast\b/ },
  { id: "saturn", name: /\bSega\s+Saturn\b/ },
  { id: "genesis", name: /\bMega\s+Drive\b|\bGenesis\b/ },
  { id: "switch", name: /\bNintendo\s+Switch\b/, strong: [/\.(?:nsp|xci)\b/i] },
];

/**
 * PC words that count in a README. Stricter than PC_SOURCE: a README talks about the port's own Windows build
 * ("a Windows PC", "game.exe"), so only words about the original game count.
 */
const PC_README = [
  /\b(?:PC|Windows)\s+(?:version|copy|release|edition|game)\b/i,
  /\boriginal\s+(?:32-bit\s+)?(?:Windows|PC|x86)\b/i,
  /\(PC(?!\s*(?:port\b|\())/,
  /\bWin(?:32|64)\b/,
  /\bPCRecomp\b/i,
  /\bDOS\b/,
];

/** The text with the release files, the controllers and the target clauses taken out. */
function prepare(text) {
  return text
    .replace(ARTIFACT, " ")
    .replace(X86_64, " ")
    .replace(CONTROLLER_NAME, " ")
    .replace(BARE_PAD, " ")
    .replace(TARGET_LEAD, " ");
}

/** Does the pattern match somewhere, in a sentence that does not say "not" before the match? */
function mentions(text, re) {
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  for (const m of text.matchAll(new RegExp(re.source, flags))) {
    const start = Math.max(text.lastIndexOf(".", m.index), text.lastIndexOf("\n", m.index), text.lastIndexOf(";", m.index));
    if (!NEGATED.test(text.slice(start + 1, m.index))) return true;
  }
  return false;
}

/** "PlayStation disc", "Nintendo 64 ROM", "Xbox version": a name with a word of a game's file or release. */
function withRelease(name) {
  return new RegExp(`(?:${name.source})\\s+(?:disc|ISO|ROM|[Vv]ersion|release|edition|game|build|copy)\\b`);
}

/** "Halo 3 (Xbox 360)", "(Nintendo Switch, 2023)": right after a name, it is the game's console. */
function inParentheses(name) {
  return new RegExp(`\\((?:${name.source})(?:\\s*\\)|,\\s*(?:\\d{4}|USA|Europe|Japan)\\b)`);
}

/**
 * The console or computer a README's opening says the port came from, or null. Strong evidence (an original
 * Xbox, a disc serial, a file format, "PlayStation disc") beats a plain name. Only one id is returned: when the
 * evidence points to two, or to nothing, the answer is null. Controllers, target lists and "does not emulate"
 * do not count.
 */
export function consoleInReadme(readme) {
  const text = prepare(visibleOpening(readme));
  const strong = new Set();
  const weak = new Set();
  const weakPc = WEAK_PC_SOURCE.test(text) && !CONSOLE_WORD.test(text);
  if (weakPc || PC_README.some((re) => mentions(text, re))) strong.add("pc");
  for (const c of CONSOLES) {
    const named = mentions(text, c.name);
    const formatHit = c.format ? mentions(text, c.format) : false;
    const release = mentions(text, withRelease(c.name)) || mentions(text, inParentheses(c.name));
    const extra = (c.strong ?? []).some((re) => mentions(text, re));
    if (release || extra || (formatHit && named)) strong.add(c.id);
    else if (named) weak.add(c.id);
  }
  const pick = strong.size ? strong : weak;
  return pick.size === 1 ? [...pick][0] : null;
}

// ---- platform of a port ----

/**
 * The platform to use for a port's art and where it came from: the catalogue platform unless it is "other".
 * For "other": "pc" from the port's words, else the README's console, else the one platform of the identified
 * game (only when the README said nothing). evidence is "words", "readme", "label" or null.
 */
export function platformDetail({ platform, texts, readme, chosen }) {
  if (platform !== "other") return { platform, evidence: null };
  const fromWords = pcSourceIn(texts);
  if (fromWords) return { platform: fromWords, evidence: "words" };
  const named = consoleInReadme(texts.filter((t) => typeof t === "string").join("\n"));
  if (named) return { platform: named, evidence: "words" };
  const fromReadme = readme ? consoleInReadme(readme) : null;
  if (fromReadme) return { platform: fromReadme, evidence: "readme" };
  const labels = chosen?.platforms ?? [];
  if (labels.length === 1) {
    const id = platformIdOfLabel(labels[0]);
    if (id) return { platform: id, evidence: "label" };
  }
  return { platform: "other", evidence: null };
}

/** The platform only (see platformDetail). */
export function inferPlatform(args) {
  return platformDetail(args).platform;
}

/**
 * The libretro platform ids to try for a stand-in cover, in order, from the identified game's platform labels.
 * Handhelds only when the port's own platform is a handheld, which keeps the order of the labels; every
 * other port takes HOME_ORDER first.
 */
export function coverPlatformOrder(labels, port) {
  const ids = [];
  for (const label of labels) {
    const id = platformIdOfLabel(label);
    if (id && LIBRETRO_REPOS[id] && !ids.includes(id)) ids.push(id);
  }
  const allowed = ids.filter((id) => !HANDHELD.has(id) || HANDHELD.has(port));
  if (HANDHELD.has(port)) return allowed;
  const home = HOME_ORDER.filter((id) => allowed.includes(id));
  return [...home, ...allowed.filter((id) => !home.includes(id))];
}

/** A cover that is a handheld's libretro box (gb, gbc, gba, ds, 3ds, psp). */
export function isHandheldBox(cover) {
  if (typeof cover !== "string") return false;
  return [...HANDHELD].some((id) => cover.startsWith(`${LIBRETRO_BASE}/${LIBRETRO_REPOS[id]}/`));
}

/** The other console a libretro box belongs to (its platform id), when it is not the port's own. Null when it is, or when the cover is not libretro's. */
export function standInOf(cover, platform) {
  if (!cover || !platform || platform === "other") return null;
  const found = Object.keys(LIBRETRO_REPOS).filter((id) => cover.startsWith(`${LIBRETRO_BASE}/${LIBRETRO_REPOS[id]}/`));
  return found.length === 0 || found.includes(platform) ? null : found[0];
}
