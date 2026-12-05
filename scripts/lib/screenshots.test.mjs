import { test } from "node:test";
import assert from "node:assert/strict";
import { extractImages, isGameImagePath, isGameImageUrl, keepsImage, readmeImages, resolveImage, treeImages } from "./screenshots.mjs";

const BASE = "https://raw.githubusercontent.com/owner/game/main/README.md";

test("markdown and HTML images are found in order, with alt text", () => {
  const md = '![Logo](logo.png) text ![Title shot](docs/a.png "t") <img alt="Battle" src="shots/b.jpg"> <img src=\'c.gif\'>';
  assert.deepEqual(extractImages(md), [
    { alt: "Logo", url: "logo.png" },
    { alt: "Title shot", url: "docs/a.png" },
    { alt: "Battle", url: "shots/b.jpg" },
    { alt: "", url: "c.gif" },
  ]);
});

test("relative, root-relative, protocol-relative, blob links and data URIs resolve as the app does", () => {
  assert.equal(resolveImage(BASE, "docs/a.png"), "https://raw.githubusercontent.com/owner/game/main/docs/a.png");
  assert.equal(resolveImage(BASE, "../x/b.png"), "https://raw.githubusercontent.com/owner/game/x/b.png");
  assert.equal(resolveImage(BASE, "/abs/c.png"), "https://raw.githubusercontent.com/abs/c.png");
  assert.equal(resolveImage(BASE, "//cdn.example.org/d.png"), "https://cdn.example.org/d.png");
  assert.equal(resolveImage(BASE, "https://github.com/owner/game/blob/main/screens/e.png"), "https://raw.githubusercontent.com/owner/game/main/screens/e.png");
  assert.equal(resolveImage(BASE, "data:image/png;base64,AAAA"), null);
  assert.equal(resolveImage(BASE, "#anchor"), null);
});

test("SVG, badges, logos, icons, sponsor buttons and secondary screens are not game images", () => {
  assert.equal(isGameImageUrl("https://x.test/a.svg"), false);
  assert.equal(isGameImageUrl("https://img.shields.io/badge/a.png"), false);
  assert.equal(isGameImageUrl("https://x.test/logo.png"), false);
  assert.equal(isGameImageUrl("https://x.test/a.png", "Sponsor"), false);
  assert.equal(isGameImageUrl("https://x.test/secondary.png"), false);
  assert.equal(isGameImageUrl("https://ci.appveyor.com/api/projects/status/abc?svg=true"), false, "CI badge");
  assert.equal(isGameImageUrl("https://x.test/status.png?svg=true"), false, "svg query");
  assert.equal(isGameImageUrl("https://raw.githubusercontent.com/o/r/HEAD/metadata/en-US/images/featureGraphic.png"), false, "store feature graphic");
  assert.equal(isGameImageUrl("https://x.test/screens/battle.png", "Battle"), true);
});

test("README images keep only game images, without duplicates", () => {
  const md = "![a](screens/1.png)\n![a](screens/1.png)\n![x](logo.png)\n![b](https://img.shields.io/x.svg)\n<img src=\"screens/2.webp\">";
  assert.deepEqual(readmeImages(md, BASE), [
    "https://raw.githubusercontent.com/owner/game/main/screens/1.png",
    "https://raw.githubusercontent.com/owner/game/main/screens/2.webp",
  ]);
});

test("tree paths: image folders only, minus icons, resources, vendored code and UI", () => {
  assert.equal(isGameImagePath("docs/intro.png"), true);
  assert.equal(isGameImagePath("screenshots/battle.jpg"), true);
  assert.equal(isGameImagePath("Screenshots/Battle.JPG"), true);
  assert.equal(isGameImagePath("assets/images/icon.png"), false, "icon");
  assert.equal(isGameImagePath("android/app/src/main/res/drawable/a.png"), false, "res and drawable");
  assert.equal(isGameImagePath("docs/vendor/lib/a.png"), false, "vendored");
  assert.equal(isGameImagePath("images/ui/menu.png"), false, "ui");
  assert.equal(isGameImagePath("screens/readme.txt"), false, "not an image");
  assert.equal(isGameImagePath("src/a.png"), false, "not in an image folder");
});

test("tree images become raw URLs with each path part encoded", () => {
  assert.deepEqual(treeImages("owner/game", ["docs/a b.png", "src/x.png"]), [
    "https://raw.githubusercontent.com/owner/game/HEAD/docs/a%20b.png",
  ]);
});

test("images inside the game's own resources are not screenshots, and leave an old list too", () => {
  assert.equal(isGameImagePath("UnleashedRecompResources/images/common/raw/kb_enter_0.png"), false);
  assert.equal(isGameImagePath("assets/skins/gb_anim/img/a.png"), false);
  assert.equal(isGameImagePath("win/win32/vs2017/images/a.png"), false);
  assert.equal(isGameImagePath("docs/images/race.png"), true);
  assert.equal(isGameImagePath("port/screenshots/race.png"), true);
  const raw = "https://raw.githubusercontent.com/o/g";
  assert.equal(keepsImage(`${raw}/HEAD/Res/images/common/raw/kb_enter_0.png`), false);
  assert.equal(keepsImage(`${raw}/HEAD/docs/a%20b.png`), true);
  assert.equal(keepsImage(`${raw}/main/anything/shown/in/readme.png`), true);
  assert.equal(keepsImage("https://github.com/user-attachments/assets/00fa9b4a"), true);
});

test("charts of stars and of contributors are not game images", () => {
  assert.equal(isGameImageUrl("https://api.star-history.com/chart?repos=a/b&type=date"), false);
  assert.equal(isGameImageUrl("https://contrib.rocks/image?repo=a/b"), false);
});
