// Screenshots of a port's own repository (no I/O). Port of the rules in the Android app
// (android/core Midia.kt: ImagensDoReadme and FiltroRepo). The sources are the README images and
// the image folders of the repo tree; the same filters apply to both.

export const MAX_REPO_SCREENSHOTS = 5;

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const IMG_TAG = /<img\b[^>]*>/gi;
const SRC_ATTR = /(?<![\w-])src\s*=\s*["']([^"']+)["']/i;
const ALT_ATTR = /(?<![\w-])alt\s*=\s*["']([^"']*)["']/i;
const BLOB_GITHUB = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/?#]+)\/([^?#]+)/;
const BADGE_MARKS = ["shields.io", "star-history.com", "contrib.rocks", "badge", "appveyor", "travis-ci", "codecov", "/actions/workflows/"];
/** Store art, not a screenshot: the Play Store feature graphic. */
const STORE_ART_MARKS = ["featuregraphic"];
const SVG_QUERY = /[?&]svg(=|&|$)/i;
const LOGO_MARKS = ["logo", "icon", "banner", "sponsor", "donate", "discord", "kofi", "ko-fi", "patreon"];

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".gif"];
/** Folders that only hold screens, wherever they are. */
const SCREEN_FOLDERS = ["screenshot", "screens", "capturas", "shots/"];
/** Folders that show the project. "images" alone is not one: inside the game's resources it holds keys, letters and menus. */
const SHOWCASE_START = /^(?:[^/]+\/)?(?:docs?|media|images|img|site|\.github|fastlane|metadata|promo)\//;
/** Game data and code, even under a showcase folder. */
const DATA_PARTS = ["/resources/", "/data/", "/datafiles/", "/raw/", "/skins/", "/mods/", "/win32/", "/windows/", "/sys/", "/externals/", "/locale", "/examples/", "/artifacts/", "/achievements/", "/skybox/", "/manual/"];
const REFUSED_PATH_PARTS = ["icon", "logo", "mipmap", "drawable", "/res/", "badge", "font", "ui/", "sprite", "secondary"];
/** Third-party code shipped inside the repo: its images are its own docs, not the game's. */
const VENDORED_PARTS = ["/jni/", "/vendor/", "/third_party/", "/thirdparty/", "/external/", "/deps/", "/node_modules/", "/libs/", "/submodules/"];

/** Every image of a markdown text, in order: markdown `![alt](url)` and HTML `<img src>`. URLs not resolved yet. */
export function extractImages(text) {
  const found = [];
  for (const m of text.matchAll(MARKDOWN_IMAGE)) {
    found.push({ index: m.index, alt: (m[1] ?? "").trim(), url: m[2] || m[3] || "" });
  }
  for (const m of text.matchAll(IMG_TAG)) {
    const src = SRC_ATTR.exec(m[0]);
    if (!src) continue;
    const alt = ALT_ATTR.exec(m[0]);
    found.push({ index: m.index, alt: alt ? alt[1] : "", url: src[1] });
  }
  return found.sort((a, b) => a.index - b.index).map(({ alt, url }) => ({ alt, url }));
}

/** Absolute URL of an image, relative to the README's own address. Null when it cannot be downloaded. */
export function resolveImage(base, url) {
  const raw = url.trim();
  if (!raw || raw.startsWith("#") || raw.toLowerCase().startsWith("data:")) return null;
  let absolute;
  try {
    absolute = new URL(raw, base);
  } catch {
    return null;
  }
  if (absolute.protocol !== "https:" && absolute.protocol !== "http:") return null;
  return toRaw(absolute.href);
}

/** A GitHub page link (`/blob/` or `/raw/`) becomes the raw file, which is what gets downloaded. */
function toRaw(url) {
  const m = BLOB_GITHUB.exec(url);
  if (!m) return url;
  const [, owner, repo, branch, path] = m;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`;
}

/** Not an image of the game: SVG (also "?svg=true"), badges (shields, AppVeyor, CI), store feature graphics, logos, icons, banners, donation buttons, "secondary" screens. */
export function isGameImageUrl(url, alt = "") {
  const path = url.split(/[?#]/)[0].toLowerCase();
  if (path.endsWith(".svg") || SVG_QUERY.test(url)) return false;
  if (BADGE_MARKS.some((m) => path.includes(m))) return false;
  if (path.includes("github.com/") && path.includes("/workflows/")) return false;
  const text = `${path} ${alt.toLowerCase()}`;
  if (text.includes("secondary")) return false;
  if (STORE_ART_MARKS.some((m) => text.includes(m))) return false;
  return !LOGO_MARKS.some((m) => text.includes(m));
}

/** The URLs of a README's game images, resolved against `base` and filtered. Duplicates removed. */
export function readmeImages(markdown, base) {
  const urls = [];
  for (const image of extractImages(markdown)) {
    const url = resolveImage(base, image.url);
    if (url && isGameImageUrl(url, image.alt) && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

/** A file path of the repo is a game image when it is in an image folder and not a logo, icon, vendored or UI file. */
export function isGameImagePath(path) {
  const p = path.toLowerCase();
  return IMAGE_EXTENSIONS.some((e) => p.endsWith(e))
    && (SCREEN_FOLDERS.some((f) => p.includes(f)) || SHOWCASE_START.test(p))
    && !DATA_PARTS.some((d) => `/${p}`.includes(d))
    && !REFUSED_PATH_PARTS.some((r) => `/${p}`.includes(r))
    && !VENDORED_PARTS.some((v) => `/${p}`.includes(v));
}

const FROM_TREE = /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/HEAD\/(.+)$/;

/** An image already in the list still follows today's rules. Those read from the repo tree have the HEAD ref; the others are the README's. */
export function keepsImage(url) {
  const m = FROM_TREE.exec(url.split(/[?#]/)[0]);
  return isGameImageUrl(url) && (!m || isGameImagePath(decodeURIComponent(m[1])));
}

/** Raw URL of a repo file. `HEAD` is the default branch on raw.githubusercontent.com. */
export function rawFileUrl(repo, path, ref = "HEAD") {
  return `https://raw.githubusercontent.com/${repo}/${ref}/` + path.split("/").map(encodeURIComponent).join("/");
}

/** Game images of a repo tree listing (blob paths), as raw URLs. */
export function treeImages(repo, paths) {
  return paths.filter(isGameImagePath).map((p) => rawFileUrl(repo, p));
}
