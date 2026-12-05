import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isGameFolder, withFolder } from "./folders.mjs";

test("a game's own folder is accepted; storage roots and the person's folders are not", () => {
  for (const ok of ["nfsu2", "BioShock/game", "jogos/ForzaHorizon2", "NieR Automata"]) assert.equal(isGameFolder(ok), true, ok);
  for (const bad of ["", "/", "/sdcard/nfsu2", "..", "a/../b", "Download", "Android", "Android/data/x", "DCIM", "jogos", "ROMs", ".hidden", "a//b", "primary:nfsu2", undefined]) assert.equal(isGameFolder(bad), false, String(bad));
});

test("an entry gets the folder of the file, and loses one that left it", () => {
  assert.deepEqual(withFolder({ package: "a" }, { path: "nfsu2" }), { package: "a", gameFolder: { path: "nfsu2" } });
  assert.deepEqual(withFolder({ package: "a", gameFolder: { path: "old" } }, undefined), { package: "a" });
  assert.throws(() => withFolder({}, { path: "Download" }));
  assert.throws(() => withFolder({}, { path: "nfsu2", saves: "maybe" }));
});

test("the hand-made file is valid and only names ports of the catalogue", () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"));
  const ids = new Set(read("ports-catalogue.json").ports.map((p) => p.id));
  for (const [id, folder] of Object.entries(read("game-folders.json"))) {
    assert.ok(ids.has(id), id);
    assert.deepEqual(withFolder({}, folder), { gameFolder: folder }, id);
  }
});
