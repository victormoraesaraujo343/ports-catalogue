import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GAMEPLAY_MAX,
  intercaladoNomes,
  libretroArt,
  libretroUrl,
  listingEntry,
  limparParaBusca,
  melhorNome,
  nomeComparavel,
  normalizar,
  pickSteamItem,
  pontuar,
  porParte,
  semParenteses,
  steamAllowed,
} from "./art.mjs";

test("normalizar: accents, punctuation, & as and", () => {
  assert.equal(normalizar("Banjo-Kazooie: Nuts & Bolts"), "banjo kazooie nuts and bolts");
  assert.equal(normalizar("Pokémon   Gold"), "pokemon gold");
});

test("pontuar: exact name is 1, a query with more words than the name is refused", () => {
  assert.equal(pontuar("Perfect Dark", "Perfect Dark"), 1);
  assert.ok(Math.abs(pontuar("Perfect Dark", "Perfect Dark (USA)") - (0.9 + 0.1 * (2 / 3))) < 1e-9);
  assert.equal(pontuar("Perfect Dark Zero", "Perfect Dark (USA)"), null);
  assert.ok(Math.abs(pontuar("Dead Cells", "Dead Cells: Return to Castlevania") - 0.94) < 1e-9);
});

test("semParenteses and limparParaBusca strip parentheses and recompilation words", () => {
  assert.equal(semParenteses("Mario Kart Wii (USA) [Recomp]"), "Mario Kart Wii");
  assert.equal(limparParaBusca("Shattered Pixel Dungeon (PC port)"), "Shattered Pixel Dungeon");
});

test("porParte: one search per game of a slash title, franchise word added to short parts", () => {
  assert.deepEqual(porParte("Pokemon Gold / Silver / Crystal"), ["Pokemon Gold", "Pokemon Silver", "Pokemon Crystal"]);
  assert.deepEqual(porParte("Pokémon Gold"), ["Pokemon Gold"]);
});

const PERFECT_DARK_N64 = [
  "Perfect Dark (Europe)",
  "Perfect Dark (Japan)",
  "Perfect Dark (USA) (Rev 1)",
  "Perfect Dark (USA)",
  "Perfect Dark (USA) (Debug Version)",
];

test("melhorNome: Perfect Dark picks the USA release, Perfect Dark Zero is not Perfect Dark", () => {
  assert.equal(melhorNome("Perfect Dark", PERFECT_DARK_N64), "Perfect Dark (USA)");
  assert.equal(melhorNome("Perfect Dark Zero", PERFECT_DARK_N64), null);
});

test("melhorNome: Banjo-Kazooie stays on the base game when its box is listed, Nuts & Bolts is its own title", () => {
  const n64 = ["Banjo-Kazooie (USA)", "Banjo-Kazooie (Europe)"];
  assert.equal(melhorNome("Banjo-Kazooie", n64), "Banjo-Kazooie (USA)");
  const x360 = ["Banjo-Kazooie - Nuts & Bolts (USA)", "Halo 3 (USA)"];
  assert.equal(melhorNome("Banjo-Kazooie: Nuts & Bolts", x360), "Banjo-Kazooie - Nuts & Bolts (USA)");
});

test("melhorNome: a slash title takes its first game", () => {
  const gbc = [
    "Pokemon - Crystal Version (USA, Europe)",
    "Pokemon - Gold Version (USA, Europe)",
    "Pokemon - Silver Version (USA, Europe)",
  ];
  assert.equal(melhorNome("Pokemon Gold / Silver / Crystal", gbc), "Pokemon - Gold Version (USA, Europe)");
});

test("intercaladoNomes: games alternate so one game does not take the whole limit", () => {
  const names = [
    "Pokemon Gold (USA)", "Pokemon Gold (Europe)", "Pokemon Gold (Japan)",
    "Pokemon Silver (USA)", "Pokemon Crystal (USA)",
  ];
  const out = intercaladoNomes("Pokemon Gold / Silver / Crystal", names);
  assert.deepEqual(out.slice(0, 3), ["Pokemon Gold (USA)", "Pokemon Silver (USA)", "Pokemon Crystal (USA)"]);
});

test("listingEntry keeps PNG blobs of at least 2 KB and drops symlinks, tiny files and other files", () => {
  assert.deepEqual(listingEntry({ type: "blob", mode: "100644", path: "A (USA).png", sha: "s1", size: 5000 }), ["A (USA)", "s1"]);
  assert.equal(listingEntry({ type: "blob", mode: "120000", path: "B.png", sha: "s2", size: 30 }), null);
  assert.equal(listingEntry({ type: "blob", mode: "100644", path: "C.png", sha: "s3", size: 100 }), null);
  assert.equal(listingEntry({ type: "blob", mode: "100644", path: "D.txt", sha: "s4", size: 5000 }), null);
  assert.equal(listingEntry({ type: "tree", mode: "040000", path: "E.png", sha: "s5" }), null);
});

test("libretroArt: cover, gameplay without the same image twice (by sha), title screen last within the limit", () => {
  const listing = {
    boxarts: [["Mario Kart Wii (USA)", "b1"]],
    titles: [["Mario Kart Wii (USA)", "t1"]],
    snaps: [
      ["Mario Kart Wii (USA) (A)", "x1"],
      ["Mario Kart Wii (USA) (B)", "x1"], // same image as A
      ["Mario Kart Wii (USA) (C)", "x2"],
      ["Mario Kart Wii (USA) (D)", "x3"],
      ["Mario Kart Wii (USA) (E)", "x4"],
      ["Mario Kart Wii (USA) (F)", "x5"],
      ["Mario Kart Wii (USA) (G)", "x6"],
    ],
  };
  const art = libretroArt("Nintendo_-_Wii", "Mario Kart Wii", listing);
  assert.equal(art.cover, libretroUrl("Nintendo_-_Wii", "Named_Boxarts", "Mario Kart Wii (USA)"));
  assert.equal(art.gameplay.length, GAMEPLAY_MAX);
  assert.equal(art.gameplay[art.gameplay.length - 1], libretroUrl("Nintendo_-_Wii", "Named_Titles", "Mario Kart Wii (USA)"));
  const snaps = art.gameplay.slice(0, -1).map((u) => decodeURIComponent(u.split("/").pop()));
  assert.equal(new Set(snaps).size, snaps.length);
  assert.ok(!snaps.includes("Mario Kart Wii (USA) (B).png"), "the duplicate is skipped");
});

test("libretroArt: no cover and no title gives empty values", () => {
  const art = libretroArt("Sony_-_PlayStation", "Nothing Here", { boxarts: [], snaps: [], titles: [] });
  assert.deepEqual(art, { cover: null, gameplay: [] });
});

test("steamAllowed: libretro-covered consoles only for the listed platforms; pc, other, switch and platforms without repo", () => {
  assert.equal(steamAllowed("n64"), false);
  assert.equal(steamAllowed("saturn"), false);
  assert.equal(steamAllowed("ps2"), true);
  assert.equal(steamAllowed("xbox360"), true);
  assert.equal(steamAllowed("psp"), true);
  assert.equal(steamAllowed("ps3"), true);
  assert.equal(steamAllowed("pc"), true);
  assert.equal(steamAllowed("other"), true);
  assert.equal(steamAllowed("switch2"), true);
});

test("pickSteamItem: only an exact normalised name, ® and ™ ignored, never a longer or shorter name", () => {
  const items = [{ id: 1, name: "Dead Cells: Return to Castlevania" }, { id: 2, name: "Dead Cells" }];
  assert.equal(pickSteamItem("Dead Cells", items).id, 2);
  assert.equal(pickSteamItem("Hades", [{ id: 3, name: "Hades®" }]).id, 3);
  assert.equal(pickSteamItem("Dead", [{ id: 4, name: "Dead Cells" }]), null);
  assert.equal(pickSteamItem("Perfect Dark", [{ id: 5, name: "Perfect Dark Zero" }]), null);
  assert.equal(nomeComparavel("Nuts & Bolts™"), "nuts and bolts");
});
