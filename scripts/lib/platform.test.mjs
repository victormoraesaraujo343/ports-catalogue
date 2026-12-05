import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { consoleInReadme, coverPlatformOrder, inferPlatform, isHandheldBox, platformDetail, pcSourceIn, visibleOpening, standInOf } from "./platform.mjs";

/** The first part of the real README of each repo (a copy in testdata/). */
const readme = (name) => readFileSync(fileURLToPath(new URL(`./testdata/readme-${name}.md`, import.meta.url)), "utf8");

// The platforms of the identified game, as Wikidata lists them (cache of build-android.mjs).
const NFSU2 = { label: "Need for Speed: Underground 2", platforms: ["Microsoft Windows", "Nintendo DS", "Nintendo GameCube"] };
const NFSMW_2005 = { label: "Need for Speed: Most Wanted", platforms: ["Microsoft Windows", "PlayStation 3", "Nintendo DS", "PlayStation Portable", "Nintendo GameCube"] };
const CARBON = { label: "Need for Speed: Carbon", platforms: ["Microsoft Windows", "Wii", "macOS", "PlayStation 3", "Nintendo DS", "PlayStation Portable", "Nintendo GameCube"] };
const DK64 = { label: "Donkey Kong 64", platforms: ["Nintendo 64"] };
const NIGHTMARE = { label: "Nightmare Creatures", platforms: ["Microsoft Windows", "Nintendo 64"] };
const XMEN2 = { label: "X-Men Legends II: Rise of Apocalypse", platforms: ["Microsoft Windows", "PlayStation Portable", "Nintendo GameCube", "N-Gage"] };

test("pcSourceIn: the words of the computer version count", () => {
  assert.equal(pcSourceIn(["Need for Speed: Underground 2 (nfsu2-recompiled)", null, "(SPEED2.EXE x86-32 -> C) with pcrecomp."]), "pc");
  assert.equal(pcSourceIn(["Need for Speed: Most Wanted (2005 PC Black Edition)"]), "pc");
  assert.equal(pcSourceIn(["Need for Speed: Carbon (NFS Carbon PC — Android Evolved)"]), "pc");
  assert.equal(pcSourceIn(["Need for Speed Carbon PC (2006) statically recompiled for Android"]), "pc");
  assert.equal(pcSourceIn(["Need for Speed Most Wanted 2005 (PC version) - static recompilation"]), "pc");
  assert.equal(pcSourceIn(["Rayman Origins", "RaymanOriginsPCRecomp", "Static recompilation of Rayman Origins (PC/Steam, x86-32)"]), "pc");
  assert.equal(pcSourceIn(["Pinball Fantasies (1992 DOS) Android port"]), "pc");
  assert.equal(pcSourceIn(["Some game (PC port)"]), null, "(PC port) names the target");
});

test("pcSourceIn: the target is not the source (PC port, native PC, Windows/Linux)", () => {
  assert.equal(pcSourceIn(["Shattered Pixel Dungeon (PC port)"]), null);
  assert.equal(pcSourceIn(["A native PC port of a game for Windows/Linux, now on Android"]), null);
  assert.equal(pcSourceIn(["Native Android port of a game with PC support"]), null);
  assert.equal(pcSourceIn(["Dungeon game, dos jogos antigos no celular"]), null, "DOS only in upper case");
});

test("pcSourceIn: x86 alone is weak; an Xbox game's x86 code is not a PC source", () => {
  assert.equal(pcSourceIn(["Unofficial native Android port of Need for Speed: Most Wanted (Xbox Black Edition). The x86 code is recompiled"]), null);
  assert.equal(pcSourceIn(["A game recompiled from x86 binaries"]), "pc");
});

test("inferPlatform: the cases of issue #11", () => {
  const rows = [
    ["nfsu2-recompiled", "other", ["Need for Speed: Underground 2 (nfsu2-recompiled)", "nfsu2-recompiled", "Static recompilation of Need for Speed Underground 2 (SPEED2.EXE x86-32 -> C) with pcrecomp."], NFSU2, "pc"],
    ["debarshi-sarkar-nfsmw-recomp-android", "pc", ["Need for Speed: Most Wanted (nfsmw-recomp-android)", "nfsmw-recomp-android", "A recompilation of Need for Speed: Most Wanted (the 2005 PC Black Edition) for Android, Linux"], NFSMW_2005, "pc"],
    ["codepdbh-nfscarbonpc-androidevolved", "other", ["Need for Speed: Carbon (NFS Carbon PC — Android Evolved)", "nfscarbonpc-androidevolved", "Need for Speed Carbon PC (2006) statically recompiled for Android, with the NFSCO online mod"], CARBON, "pc"],
    ["codepdbh-nfsmw-android", "other", ["Need for Speed: Most Wanted (NFSMW Android Evolved)", "nfsmw-android", "NFSMW Android Evolved is a native Android port of Need for Speed: Most Wanted (2005) with Vulkan support and customizable touch controls."], NFSMW_2005, "other"],
    ["donkey-kong-64", "other", ["Donkey Kong 64", "Donkey-Kong-64-Recompiled-Android", "Android version of Donkey Kong 64: Recompiled: touch buttons, Back menu, RetroArch shaders, Turnip driver. Fork of Rainchus/Donkey-Kong-64-Recompiled; branch android."], DK64, "n64"],
    ["nightmare-creatures", "other", ["Nightmare Creatures", "nightmare-creatures-decomp", "Community project. Requires your own copy of the game."], NIGHTMARE, "other"],
    ["rayman-origins", "pc", ["Rayman Origins", "RaymanOriginsPCRecomp", "Static recompilation of Rayman Origins (PC/Steam, x86-32) to native Linux and Android arm64"], null, "pc"],
    ["someoneisworking-xmen2", "pc", ["X-Men Legends II: Rise of Apocalypse (xmen2)", "xmen2", "Community project. Requires your own copy of the game."], XMEN2, "pc"],
  ];
  for (const [id, platform, texts, chosen, expected] of rows) {
    assert.equal(inferPlatform({ platform, texts, chosen }), expected, id);
  }
});

test("inferPlatform: a game on exactly one platform gives it; several labels or none keep other", () => {
  assert.equal(inferPlatform({ platform: "other", texts: ["Some Game"], chosen: { label: "Some Game", platforms: ["Nintendo DS"] } }), "ds");
  assert.equal(inferPlatform({ platform: "other", texts: ["Some Game"], chosen: { label: "Some Game", platforms: ["Nintendo DS", "Nintendo 64"] } }), "other");
  assert.equal(inferPlatform({ platform: "other", texts: ["Some Game"], chosen: { label: "Some Game", platforms: ["Android"] } }), "other", "a label with no catalogue id");
  assert.equal(inferPlatform({ platform: "other", texts: ["Some Game"], chosen: null }), "other");
  assert.equal(inferPlatform({ platform: "snes", texts: ["Pinball Fantasies (1992 DOS)"], chosen: NFSU2 }), "snes", "a platform the catalogue gives is never changed");
});

test("coverPlatformOrder: a pc or other port never gets a handheld box and takes the home consoles first", () => {
  assert.deepEqual(coverPlatformOrder(NFSU2.platforms, "pc"), ["gamecube"], "DS dropped, GameCube kept");
  assert.deepEqual(coverPlatformOrder(NFSMW_2005.platforms, "other"), ["gamecube"], "PS3 has no libretro repo; DS and PSP are handhelds");
  assert.deepEqual(coverPlatformOrder(["Nintendo DS", "Nintendo 64", "PlayStation Portable", "Super Nintendo Entertainment System", "Xbox 360"], "pc"), ["xbox360", "n64", "snes"]);
  assert.deepEqual(coverPlatformOrder(["PlayStation 4", "PlayStation 2", "Xbox"], "other"), ["ps4", "ps2", "xbox"]);
  assert.deepEqual(coverPlatformOrder(["Nintendo DS", "Nintendo GameCube"], "pc"), ["gamecube"]);
});

test("coverPlatformOrder: a console port takes the home order and drops handhelds", () => {
  assert.deepEqual(coverPlatformOrder(["Nintendo DS", "Super Nintendo Entertainment System", "Nintendo 64"], "snes"), ["n64", "snes"]);
  assert.deepEqual(coverPlatformOrder(["Nintendo DS", "PlayStation Portable"], "wii"), []);
});

test("coverPlatformOrder: a handheld port may use its own handheld box", () => {
  assert.deepEqual(coverPlatformOrder(["Game Boy Advance", "Nintendo DS", "Super Nintendo Entertainment System"], "gba"), ["gba", "ds", "snes"]);
});

test("visibleOpening: no badges, images, links' URLs or HTML; the first characters only", () => {
  const md = '<p align="center"><img src="x.png"></p>\n# Title\n![badge](https://img.shields.io/x) [Docs](https://example.com/d) **bold** <b>tag</b>';
  assert.equal(visibleOpening(md), "Title\nDocs bold tag");
  assert.equal(visibleOpening("a".repeat(2000)).length, 1500);
});

test("consoleInReadme: the real README openings of the issue's ports", () => {
  assert.equal(consoleInReadme(readme("bmx-xxx")), "xbox", "BMX XXX (USA, original Xbox), default.xbe");
  assert.equal(consoleInReadme(readme("nightmare-creatures")), "ps1", "USA PlayStation disc (SLUS-00582); PC port is the target");
  assert.equal(consoleInReadme(readme("donkey-kong-64")), "n64", "N64 layout, touch buttons");
  assert.equal(consoleInReadme(readme("nfsmw-android")), "xbox360", "default.xex; 'does not emulate an Xbox 360' is not the source");
  assert.equal(consoleInReadme(readme("mostwanted-android")), "xbox", "original Xbox version; XboxXBE-Recomp is a tool");
});

test("consoleInReadme: controllers and the target of the port are not the source", () => {
  assert.equal(consoleInReadme("Use your Xbox controller, a PlayStation DualSense pad, or a Switch Pro controller."), null);
  assert.equal(consoleInReadme("Works with a PlayStation DualSense and an Xbox 360 controller."), null);
  assert.equal(consoleInReadme("A native PC port of Nightmare Creatures, the PlayStation game."), "ps1");
  assert.equal(consoleInReadme("Port for Steam Deck, Android and Windows/Linux."), null);
});

test("consoleInReadme: 'does not emulate' is not a source; conflicting evidence gives null", () => {
  assert.equal(consoleInReadme("It does not emulate an Xbox 360."), null);
  assert.equal(consoleInReadme("Port of the PlayStation 2 version, with the Nintendo 64 ROM (.z64) for reference."), null);
});

test("consoleInReadme: a release file of the port (.exe, x86-64) is not PC evidence", () => {
  assert.equal(consoleInReadme("| Windows | `Game-windows-x64.exe` |\n| Linux (x86-64) | `Game-linux.AppImage` |\n\nThe PlayStation disc (SLUS-00582)."), "ps1");
  assert.equal(consoleInReadme("Built from the PC version: SPEED2.EXE x86-32."), "pc");
});

test("platformDetail: own words, then README, then the single label; the evidence is named", () => {
  const label = { label: "Donkey Kong 64", platforms: ["Nintendo 64"] };
  assert.deepEqual(platformDetail({ platform: "other", texts: ["Some (PC version)"], readme: readme("bmx-xxx"), chosen: label }), { platform: "pc", evidence: "words" });
  assert.deepEqual(platformDetail({ platform: "other", texts: ["Pinball"], readme: readme("bmx-xxx"), chosen: label }), { platform: "xbox", evidence: "readme" });
  assert.deepEqual(platformDetail({ platform: "other", texts: ["Donkey Kong 64"], readme: "Community project.", chosen: label }), { platform: "n64", evidence: "label" });
  assert.deepEqual(platformDetail({ platform: "other", texts: ["Nightmare Creatures"], readme: "Community project.", chosen: { platforms: ["Microsoft Windows", "Nintendo 64"] } }), { platform: "other", evidence: null });
  assert.deepEqual(platformDetail({ platform: "snes", texts: [], readme: readme("bmx-xxx"), chosen: label }), { platform: "snes", evidence: null });
});

test("isHandheldBox: a handheld's libretro box, not a home console's", () => {
  assert.equal(isHandheldBox("https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Nintendo_DS/master/Named_Boxarts/X.png"), true);
  assert.equal(isHandheldBox("https://raw.githubusercontent.com/libretro-thumbnails/Sony_-_PlayStation_Portable/master/Named_Boxarts/X.png"), true);
  assert.equal(isHandheldBox("https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_GameCube/master/Named_Boxarts/X.png"), false);
  assert.equal(isHandheldBox("https://cdn.cloudflare.steamstatic.com/steam/apps/1/library_600x900.jpg"), false);
  assert.equal(isHandheldBox(null), false);
});

test("the port's own Windows build is not the source; the console named in the description is", () => {
  const of = (texts, readme = "") => platformDetail({ platform: "other", texts, readme, chosen: null }).platform;
  assert.equal(of(["Halo 3", "halo3recomp", "Port no oficial de Halo 3 (Xbox 360) a Android por recompilación estática"], "Mandos físicos (Xbox, PlayStation y la mayoría)"), "xbox360");
  assert.equal(of(["3u", "3u-native", "Monster Hunter 3 Ultimate recompiled to native code for Android and PC."], "Play on Android and on a Windows PC with a controller (PC (Windows))."), "other");
  assert.equal(of(["Painkiller", "x", null], "The original Windows x86 code is recompiled ahead of time."), "pc");
  assert.equal(of(["Zelda", "x", null], "Works with any pad (Xbox, PlayStation)."), "other");
});

test("a box of another console is a stand-in, whatever the port's console has at libretro", () => {
  const wii = "https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Wii/master/Named_Boxarts/Sonic%20Unleashed%20(USA).png";
  assert.equal(standInOf(wii, "xbox360"), "wii");
  assert.equal(standInOf(wii, "wii"), null);
  assert.equal(standInOf(wii, "other"), null);
  assert.equal(standInOf("https://cdn.cloudflare.steamstatic.com/steam/apps/1/library_600x900.jpg", "xbox360"), null);
  assert.equal(standInOf(null, "xbox360"), null);
});
