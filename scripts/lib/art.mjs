// Cover and gameplay art (no I/O). Port of the Android app's matching rules:
// Casamento.kt (pontuar), Titulos.kt (Titulo.semParenteses, limparParaBusca, porParte) and
// Midia.kt (object Libretro: melhor, casamIntercalado). Sources are untrusted names from third parties.

export const LIBRETRO_BASE = "https://raw.githubusercontent.com/libretro-thumbnails";
export const LIBRETRO_MIN_BYTES = 2048;
export const GAMEPLAY_MAX = 5;

/** Catalogue platform id to libretro-thumbnails repo (its Named_Boxarts, Named_Snaps and Named_Titles). */
export const LIBRETRO_REPOS = {
  n64: "Nintendo_-_Nintendo_64",
  snes: "Nintendo_-_Super_Nintendo_Entertainment_System",
  nes: "Nintendo_-_Nintendo_Entertainment_System",
  gb: "Nintendo_-_Game_Boy",
  gbc: "Nintendo_-_Game_Boy_Color",
  gba: "Nintendo_-_Game_Boy_Advance",
  ds: "Nintendo_-_Nintendo_DS",
  "3ds": "Nintendo_-_Nintendo_3DS",
  gamecube: "Nintendo_-_GameCube",
  wii: "Nintendo_-_Wii",
  wiiu: "Nintendo_-_Wii_U",
  genesis: "Sega_-_Mega_Drive_-_Genesis",
  saturn: "Sega_-_Saturn",
  dreamcast: "Sega_-_Dreamcast",
  ps1: "Sony_-_PlayStation",
  ps2: "Sony_-_PlayStation_2",
  ps4: "Sony_-_PlayStation_4",
  psp: "Sony_-_PlayStation_Portable",
  xbox: "Microsoft_-_Xbox",
  xbox360: "Microsoft_-_Xbox_360",
  arcade: "FBNeo_-_Arcade_Games",
};

/** Platforms that have a libretro repo but may still use Steam for an exact name: a same-name console game would be wrong otherwise. */
export const STEAM_FOR_CONSOLE = new Set(["ps2", "ps3", "ps4", "xbox", "xbox360", "psp"]);

/** Steam is used when libretro has no repo for the platform (pc, other, switch, switch2, ps3, ...) or for STEAM_FOR_CONSOLE. */
export function steamAllowed(platform) {
  return !LIBRETRO_REPOS[platform] || STEAM_FOR_CONSOLE.has(platform);
}

// ---- Casamento.kt ----

const LIMITE_JACCARD = 0.6;

/** Lowercase, no accents, no punctuation, single spaces. "&" becomes "and". */
export function normalizar(texto) {
  return texto
    .replaceAll("&", " and ")
    .normalize("NFD")
    .replace(/\p{Mn}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function notaUma(a, b) {
  if (a === b) return 1;
  const ta = new Set(a.split(" "));
  const tb = new Set(b.split(" "));
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  const union = new Set([...ta, ...tb]).size;
  const jaccard = inter / union;
  if (` ${a} `.includes(` ${b} `)) return null; // the query has more words: a different game
  if (` ${b} `.includes(` ${a} `)) return 0.9 + 0.1 * jaccard;
  if (jaccard >= LIMITE_JACCARD) return jaccard;
  return null;
}

/** Score 0..1 if `nome` is the game `consulta`, else null. The query counts whole or by its first part (before " / "). */
export function pontuar(consulta, nome) {
  const alvo = normalizar(nome);
  if (!alvo) return null;
  const notas = [consulta, consulta.split(" / ")[0]]
    .map(normalizar)
    .filter((s) => s.length > 0)
    .filter((s, i, all) => all.indexOf(s) === i)
    .map((s) => notaUma(s, alvo))
    .filter((n) => n !== null);
  return notas.length ? Math.max(...notas) : null;
}

// ---- Titulos.kt ----

const ENTRE_PARENTESES = /\([^()]*\)|\[[^[\]]*\]/g;
const RUIDO = /\b(recomp|recompiled|recompilation|decomp|decompilation|port|pc|native|remake|project)\b/gi;

/** Removes parentheses and brackets, nested ones too. */
export function semParenteses(titulo) {
  let atual = titulo;
  for (;;) {
    const novo = atual.replace(ENTRE_PARENTESES, " ");
    if (novo === atual) break;
    atual = novo;
  }
  return atual.replace(/\s+/g, " ").trim();
}

/** Title for searching: no parentheses and no recompilation words. */
export function limparParaBusca(titulo) {
  const semRuido = semParenteses(titulo).replace(RUIDO, " ").replace(/\s+/g, " ");
  return semRuido.replace(/^[\s\-–:,|]+|[\s\-–:,|]+$/g, "");
}

/** NFC and "Pokémon" without the accent, as libretro indexes it. */
function arrumar(texto) {
  return texto.normalize("NFC").replace(/Pokémon/gi, "Pokemon");
}

/** One search per game of a " / " title ("Pokemon Gold / Silver / Crystal" gives Gold, Silver and Crystal). */
export function porParte(titulo) {
  const partes = limparParaBusca(titulo).split(" / ").map((p) => p.trim()).filter((p) => p.length > 0);
  if (partes.length < 2) return consultas(titulo);
  const franquia = partes[0].split(" ").slice(0, -1).join(" ");
  const buscas = [partes[0], ...partes.slice(1).map((p) => (franquia && !p.includes(" ") ? `${franquia} ${p}` : p))];
  return dedupe(buscas.map(arrumar).filter((b) => b.trim().length > 0));
}

function consultas(titulo) {
  const limpo = limparParaBusca(titulo);
  const partes = limpo.includes(" / ") ? [limpo, limpo.split(" / ")[0].trim()] : [limpo];
  return dedupe(partes.map(arrumar).filter((b) => b.trim().length > 0));
}

function dedupe(list) {
  return list.filter((s, i) => list.indexOf(s) === i);
}

// ---- Midia.kt, object Libretro ----

/** Score for the names against the title's first game (the same rule as Libretro.pontuar). */
function pontuarNome(buscas, nome) {
  const alvo = semParenteses(nome);
  const notas = buscas.map((b) => pontuar(b, alvo)).filter((n) => n !== null);
  return notas.length ? Math.max(...notas) : null;
}

/**
 * The name that best matches the title's first game, or null. Ties: (USA) first, then the shortest name,
 * then the first in the list.
 */
export function melhorNome(titulo, nomes) {
  const primeira = porParte(titulo)[0];
  if (!primeira) return null;
  const candidatos = [];
  nomes.forEach((nome, ordem) => {
    const nota = pontuarNome([primeira], nome);
    if (nota !== null) candidatos.push({ nome, nota, ordem });
  });
  candidatos.sort((x, y) =>
    y.nota - x.nota
    || Number(!x.nome.includes("(USA")) - Number(!y.nome.includes("(USA"))
    || x.nome.length - y.nome.length
    || x.ordem - y.ordem);
  return candidatos[0]?.nome ?? null;
}

/** The names of every game of the title, interleaved by game (Gold, Silver, Crystal, Gold, ...), so the limit does not drop a whole game. */
export function intercaladoNomes(titulo, nomes) {
  const grupos = porParte(titulo).map((busca) => nomes.filter((n) => pontuarNome([busca], n) !== null));
  const saida = [];
  const vistos = new Set();
  const maior = Math.max(0, ...grupos.map((g) => g.length));
  for (let i = 0; i < maior; i++) {
    for (const g of grupos) {
      const nome = g[i];
      if (nome !== undefined && !vistos.has(nome)) {
        vistos.add(nome);
        saida.push(nome);
      }
    }
  }
  return saida;
}

/** Raw URL of a libretro file. Name is the file name without ".png". */
export function libretroUrl(system, folder, name) {
  return `${LIBRETRO_BASE}/${system}/master/${folder}/${encodeURIComponent(name)}.png`;
}

/**
 * Cover and gameplay from a libretro listing.
 * listing: { boxarts: [[name, sha]], snaps: [[name, sha]], titles: [[name, sha]] } (name without ".png").
 * Gameplay: up to GAMEPLAY_MAX images, snaps without the same image twice (by git blob sha),
 * then the title screen last, which takes one of the slots.
 */
export function libretroArt(system, title, listing) {
  const boxName = melhorNome(title, listing.boxarts.map(([n]) => n));
  const cover = boxName ? libretroUrl(system, "Named_Boxarts", boxName) : null;

  const titleName = melhorNome(title, listing.titles.map(([n]) => n));
  const titleUrl = titleName ? libretroUrl(system, "Named_Titles", titleName) : null;

  const shaOf = new Map(listing.snaps);
  const limit = titleUrl ? GAMEPLAY_MAX - 1 : GAMEPLAY_MAX;
  const gameplay = [];
  const seen = new Set();
  for (const name of intercaladoNomes(title, listing.snaps.map(([n]) => n))) {
    if (gameplay.length >= limit) break;
    const sha = shaOf.get(name);
    if (seen.has(sha)) continue;
    seen.add(sha);
    gameplay.push(libretroUrl(system, "Named_Snaps", name));
  }
  if (titleUrl) gameplay.push(titleUrl);
  return { cover, gameplay };
}

// ---- Steam ----

const MARCAS_REGISTRO = /[®™]/g;

/** Name for the exact comparison with Steam: no ® or ™, normalised. */
export function nomeComparavel(texto) {
  return normalizar(texto.replace(MARCAS_REGISTRO, ""));
}

/**
 * The Steam store item whose name is exactly the title (after the same normalisation), or null.
 * Items come from the storesearch API in its own order; the first exact match wins.
 */
export function pickSteamItem(title, items) {
  const candidatos = new Set([title, semParenteses(title), limparParaBusca(title)].map(nomeComparavel).filter((s) => s.length > 0));
  return items.find((item) => candidatos.has(nomeComparavel(String(item.name ?? "")))) ?? null;
}

export function steamSearchUrl(title) {
  const term = limparParaBusca(title) || semParenteses(title) || title;
  return `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&cc=us&l=english`;
}

export function steamCoverUrl(appId) {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`;
}

/** The store browse call for one app's assets. No API key. */
export function steamBrowseUrl(appId) {
  const input = {
    ids: [{ appid: Number(appId) }],
    context: { language: "english", country_code: "US" },
    data_request: { include_assets: true },
  };
  return `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
}

/**
 * The library capsule of an app from a store browse answer: the 2x file, else the 1x one, joined to the store's
 * asset URL format. Newer apps have their art under a hash, so the old library_600x900.jpg is missing for them.
 * Only a library_capsule file counts: some apps have "portrait.png" there, a stretched banner, which is not used.
 * Null when the answer has no capsule for this app.
 */
export function steamCapsuleUrl(json, appId) {
  const item = json?.response?.store_items?.[0];
  const assets = item?.assets;
  if (!assets?.asset_url_format || Number(item.id) !== Number(appId)) return null;
  const file = [assets.library_capsule_2x, assets.library_capsule].find((f) => typeof f === "string" && /(^|\/)library_capsule(_2x)?\.(jpg|png)$/.test(f));
  if (!file) return null;
  return `https://shared.steamstatic.com/store_item_assets/${assets.asset_url_format.replace("${FILENAME}", file)}`;
}

// ---- libretro listing filter ----

/** A file of a libretro folder counts when it is a real PNG of at least LIBRETRO_MIN_BYTES (not a symlink). */
export function listingEntry(node) {
  if (node.type !== "blob" || node.mode === "120000") return null;
  if (!node.path.toLowerCase().endsWith(".png")) return null;
  if (typeof node.size === "number" && node.size < LIBRETRO_MIN_BYTES) return null;
  return [node.path.slice(0, -4), node.sha];
}
