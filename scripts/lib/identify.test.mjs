import { test } from "node:test";
import assert from "node:assert/strict";
import { exactBoxName, identify, statedYearIn, titleVariants, mergeCandidates } from "./identify.mjs";

const NOW = 2026;
const c = (id, year, platforms, steam = null, label = "X") => ({ id, label, year, platforms, steam });
const PC = ["Windows", "macOS"];
const XBOX360 = ["Xbox 360"];

test("stated year: parenthesised, with platform words; not years of a name, not ranges", () => {
  assert.equal(statedYearIn("Need for Speed: Most Wanted (2005)", NOW), 2005);
  assert.equal(statedYearIn("Super Mario RPG (Switch, 2023)", NOW), 2023);
  assert.equal(statedYearIn("Wolfenstein (1998 DOS)", NOW), 1998);
  assert.equal(statedYearIn("Game 2005 PC port", NOW), 2005);
  assert.equal(statedYearIn("Dune 2000 (Recomp)", NOW), null, "a year of the name");
  assert.equal(statedYearIn("Dune (2000 Recomp)", NOW), null, "Recomp is not a platform word");
  assert.equal(statedYearIn("Pro Evo (2000-2003)", NOW), null, "a range");
  assert.equal(statedYearIn("Game (1950)", NOW), null, "before 1978");
  assert.equal(statedYearIn("PreyVR (VR)", NOW), null, "VR is a word, not a year");
});

test("NFS Most Wanted 2005 vs 2012: the stated year picks the candidate within 1 year", () => {
  const cands = [c("Q220365", 2005, PC), c("Q1880781", 2012, PC, "1262560")];
  const r = identify({ title: "Need for Speed: Most Wanted (2005)", platform: "pc", candidates: cands, maxYear: NOW });
  assert.equal(r.year, 2005);
  assert.equal(r.chosen.id, "Q220365");
  assert.equal(r.sameName, undefined);
  const twelve = identify({ title: "Need for Speed: Most Wanted (2012)", platform: "pc", candidates: cands, maxYear: NOW });
  assert.equal(twelve.year, 2012);
  assert.equal(twelve.chosen.steam, "1262560", "the 2012 game has the Steam id, the 2005 one does not");
});

test("NFS Most Wanted with no stated year on PC: two games on the platform, year null and both years listed", () => {
  const cands = [c("Q220365", 2005, PC), c("Q1880781", 2012, PC)];
  const r = identify({ title: "Need for Speed: Most Wanted", platform: "pc", candidates: cands, maxYear: NOW });
  assert.equal(r.year, null);
  assert.equal(r.chosen, null);
  assert.deepEqual(r.sameName, [2005, 2012]);
});

test("Marathon with no stated year: 1994 and 2026 are both on PC, so sameName and no chosen game", () => {
  const cands = [c("Q795399", 1994, PC, "2398450"), c("Qmarathon26", 2026, PC)];
  const r = identify({ title: "Marathon", platform: "pc", candidates: cands, maxYear: NOW });
  assert.equal(r.year, null);
  assert.equal(r.chosen, null);
  assert.deepEqual(r.sameName, [1994, 2026]);
});

test("Prey (2017) stated: the 2017 candidate; PreyVR has no candidate of its own name, so no year and no art", () => {
  const prey = [c("Q1535818", 2006, PC), c("Q4047343", 2017, PC, "480490")];
  const stated = identify({ title: "Prey (2017)", platform: "pc", candidates: prey, maxYear: NOW });
  assert.equal(stated.year, 2017);
  assert.equal(stated.chosen.steam, "480490");
  const vr = identify({ title: "PreyVR", platform: "pc", candidates: [], maxYear: NOW });
  assert.equal(vr.year, null);
  assert.equal(vr.chosen, null);
});

test("Alone in the Dark: three games of the name on PC (1992, 2008, 2024), no stated year, no chosen game", () => {
  const cands = [c("Q5075219", 1992, PC), c("Q967889", 2008, PC), c("Q113510585", 2024, PC, "1310410")];
  const r = identify({ title: "Alone in the Dark", platform: "pc", candidates: cands, maxYear: NOW });
  assert.equal(r.year, null);
  assert.equal(r.chosen, null);
  assert.deepEqual(r.sameName, [1992, 2008, 2024]);
});

test("DOOM (2016) vs 1993: stated 2016 picks the 2016 game", () => {
  const cands = [c("Q189784", 1993, PC, "2280"), c("Q513867", 2016, PC, "379720")];
  const r = identify({ title: "DOOM (2016)", platform: "pc", candidates: cands, maxYear: NOW });
  assert.equal(r.year, 2016);
  assert.equal(r.chosen.steam, "379720");
});

test("Super Mario RPG: Switch 2023 stated picks 2023; a SNES port with no stated year picks 1996 by platform", () => {
  const cands = [c("Qsnes", 1996, ["Super Nintendo Entertainment System"]), c("Qsw", 2023, ["Nintendo Switch"])];
  assert.equal(identify({ title: "Super Mario RPG (Switch, 2023)", platform: "switch", candidates: cands, maxYear: NOW }).year, 2023);
  const snes = identify({ title: "Super Mario RPG", platform: "snes", candidates: cands, maxYear: NOW });
  assert.equal(snes.year, 1996);
  assert.equal(snes.chosen.id, "Qsnes");
});

test("Zelda Link's Awakening: Switch port is 2019, Game Boy port is 1993", () => {
  const cands = [c("Qgb", 1993, ["Game Boy"]), c("Qsw", 2019, ["Nintendo Switch"])];
  assert.equal(identify({ title: "The Legend of Zelda: Link's Awakening", platform: "switch", candidates: cands, maxYear: NOW }).year, 2019);
  assert.equal(identify({ title: "The Legend of Zelda: Link's Awakening", platform: "gb", candidates: cands, maxYear: NOW }).year, 1993);
});

test("Star Fox: SNES port is 1993, Switch 2 port is the 2025 game", () => {
  const cands = [c("Qsnes", 1993, ["Super Nintendo Entertainment System"]), c("Qsw2", 2025, ["Nintendo Switch 2"])];
  assert.equal(identify({ title: "Star Fox", platform: "snes", candidates: cands, maxYear: NOW }).year, 1993);
  assert.equal(identify({ title: "Star Fox", platform: "switch2", candidates: cands, maxYear: NOW }).year, 2025);
});

test("Dune 2000 (year in the name): no stated year, the candidates decide", () => {
  const cands = [c("Qdune", 2000, PC)];
  const r = identify({ title: "Dune 2000", platform: "pc", candidates: cands, maxYear: NOW });
  assert.equal(r.year, 2000);
  assert.equal(r.source, "single");
});

test("single candidate: that is the game, year from it", () => {
  const r = identify({ title: "Hades", platform: "pc", candidates: [c("Qhades", 2020, PC, "1145360")], maxYear: NOW });
  assert.equal(r.year, 2020);
  assert.equal(r.chosen.steam, "1145360");
});

test("no candidates: year null, nothing chosen", () => {
  const r = identify({ title: "Some Fan Port", platform: "pc", candidates: [], maxYear: NOW });
  assert.deepEqual([r.year, r.chosen, r.sameName], [null, null, undefined]);
});

test("classic console with several games on the platform: the earliest one", () => {
  const cands = [c("Qa", 1999, ["Game Boy Color"]), c("Qb", 2001, ["Game Boy Color"])];
  const r = identify({ title: "Pokemon Gold", platform: "gbc", candidates: cands, maxYear: NOW });
  assert.equal(r.year, 1999);
  assert.equal(r.source, "platform-earliest");
});

test("candidates within 1 year of each other are one game", () => {
  const merged = mergeCandidates([c("Qa", 2004, PC, null), c("Qb", 2005, PC, "99")]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].year, 2004);
  assert.equal(merged[0].steam, "99");
});

test("exactBoxName: exact name only, USA first, never a prefix", () => {
  const names = ["Perfect Dark (Europe)", "Perfect Dark (USA)", "Perfect Dark Zero (USA)"];
  assert.equal(exactBoxName(names, ["Perfect Dark"]), "Perfect Dark (USA)");
  assert.equal(exactBoxName(["Need for Speed Most Wanted Black (USA)"], ["Need for Speed: Most Wanted"]), null);
  assert.equal(exactBoxName(["Need for Speed - Most Wanted (USA)"], ["Need for Speed: Most Wanted"]), "Need for Speed - Most Wanted (USA)");
});

test("titleVariants: normalised, without parentheses", () => {
  assert.deepEqual(titleVariants("DOOM (2016)"), ["doom", "doom 2016"]);
  assert.ok(titleVariants("Banjo-Kazooie: Nuts & Bolts").includes("banjo kazooie nuts and bolts"));
});

test("a console game cannot be younger than the console: the era decides when Wikidata lacks the platform", () => {
  const rc = [c("Qold", 2002, []), c("Qnew", 2016, [])];
  assert.equal(identify({ title: "Ratchet & Clank", platform: "ps2", candidates: rc, maxYear: NOW }).year, 2002);
  const mw = [c("Qold", 2009, ["Microsoft Windows"]), c("Qnew", 2022, ["Microsoft Windows"])];
  assert.equal(identify({ title: "Call of Duty: Modern Warfare 2", platform: "xbox360", candidates: mw, maxYear: NOW }).year, 2009);
});

test("a bare year in the description counts only when a candidate has it", () => {
  const nfs = [c("Q05", 2005, PC), c("Q12", 2012, PC)];
  assert.equal(identify({ title: "Need for Speed: Most Wanted", description: "Need for Speed Most Wanted 2005 (PC version) recompiled", platform: "pc", candidates: nfs, maxYear: NOW }).year, 2005);
  const dune = [c("Qa", 1998, PC), c("Qb", 2010, PC)];
  assert.equal(identify({ title: "Dune 2000", description: "Rebuild of Dune 2000", platform: "pc", candidates: dune, maxYear: NOW }).year, null);
});

test("a single candidate younger than the console is not the game", () => {
  assert.equal(identify({ title: "Paper Mario The Thousand-Year Door", platform: "gamecube", candidates: [c("Q24", 2024, ["Nintendo Switch"])], maxYear: NOW }).year, null);
});
