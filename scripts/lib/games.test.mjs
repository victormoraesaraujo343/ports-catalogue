import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBananaReadme, parsePeanutsGames, parseSwap2Readme } from "./games.mjs";

test("peanuts: games come from title_id and name, status is null, bad rows are skipped", () => {
  const json = JSON.stringify({
    games: [
      { title_id: "01003FC01670C000", name: "13 Sentinels: Aegis Rim" },
      { title_id: "0100646009fbe000", name: "Dead Cells " },
      { title_id: "nope", name: "Bad id" },
      { title_id: "0100000000010000" },
      { title_id: "01003FC01670C000", name: "Duplicate" },
    ],
  });
  assert.deepEqual(parsePeanutsGames(json), [
    { id: "01003FC01670C000", name: "13 Sentinels: Aegis Rim", status: null },
    { id: "0100646009FBE000", name: "Dead Cells", status: null },
  ]);
});

test("peanuts: a file without a games array is an error", () => {
  assert.throws(() => parsePeanutsGames("{}"), /no games array/);
});

const SWAP2 = `# Swap2-Native

## Games

Status on the phone and the frame rates measured there.

| Game | Title ID | Version | Frame rate on the POCO F7 Ultra | Status on Android |
|---|---|---|---|---|
| [The Legend of Zelda: Ocarina of Time](dm/games/0400486024DEC000/README.md) | \`0400486024DEC000\` | update v131072 | about 30 fps | **In bring-up, gets into gameplay**: Link's house |
| [Donkey Kong Bananza](dm/games/040074A01BF12000/README.md) | \`040074A01BF12000\` | update v458752 | about 30 fps | **Plays** the first level |
| [Pokémon Pokopia](dm/games/0400A3A01EE4C000/README.md) | \`0400A3A01EE4C000\` | update | 60 fps | **Experimental**: the opening |
| [Mario Kart World](dm/games/0400C3F00006E000/README.md) | \`0400C3F00006E000\` | 1.8.0 | 26-51 fps | Plays races with Turnip |

A dump of another game build is refused.

## Tested phones

| Phone | Driver |
|---|---|
| POCO | 891.14 |
`;

test("swap2: rows of the Games table, status from the last column (Plays -> partial, else experimental)", () => {
  assert.deepEqual(parseSwap2Readme(SWAP2), [
    { id: "0400486024DEC000", name: "The Legend of Zelda: Ocarina of Time", status: "experimental" },
    { id: "040074A01BF12000", name: "Donkey Kong Bananza", status: "partial" },
    { id: "0400A3A01EE4C000", name: "Pokémon Pokopia", status: "experimental" },
    { id: "0400C3F00006E000", name: "Mario Kart World", status: "partial" },
  ]);
});

test("swap2: rows outside the Games section are ignored", () => {
  const ids = parseSwap2Readme(SWAP2).map((g) => g.id);
  assert.equal(ids.includes("0000000000000000"), false);
  assert.deepEqual(parseSwap2Readme("# nothing here\n"), []);
});

const BANANA = `# Banana Native

## Games

| Game | Build | Status | Notes |
|---|---|---|---|
| Donkey Kong Bananza (\`040074A01BF12000\`) | update 458752 | Supported | 30 fps |
| The Legend of Zelda: Ocarina of Time (\`0400486024DEC000\`) | 2.0 | Experimental | about 30 fps |
| Broken row | 1.0 | Supported | no id here |
| Something (\`0400E88025B1A000\`) | 1.0 | Abandoned | other status |

## Setup

Text.
`;

test("banana: Supported is playable, Experimental is experimental, other statuses are skipped", () => {
  assert.deepEqual(parseBananaReadme(BANANA), [
    { id: "040074A01BF12000", name: "Donkey Kong Bananza", status: "playable" },
    { id: "0400486024DEC000", name: "The Legend of Zelda: Ocarina of Time", status: "experimental" },
  ]);
});
