// The folder of the shared storage where a port keeps the game's files, so the app can offer to delete it with the port.
// game-folders.json is hand-made, from what each project's README states as its folder (not from an example, and never guessed).
// saves: "port" (inside the app, they go with it), "folder" (inside that folder, they go with it), "elsewhere" (they stay); absent when the README does not say.

const SAVES = ["port", "folder", "elsewhere"];
/** Folders of the person, not of a game: never a port's own, whatever the file says. */
const NOT_A_GAME = /^(android|dcim|download|downloads|documents|movies|music|pictures|podcasts|recordings|ringtones|alarms|notifications|audiobooks|roms|games|jogos|bluetooth)$/i;

/** True for a relative path of a game's own folder: no way out of the storage, no folder of the person, no hidden folder. */
export function isGameFolder(path) {
  if (typeof path !== "string") return false;
  const parts = path.split("/");
  return parts.length <= 3
    && parts.every((p) => p !== "" && p === p.trim() && !p.startsWith(".") && !/[\\:*?"<>|]/.test(p))
    && !NOT_A_GAME.test(parts[parts.length - 1])
    && !/^android$/i.test(parts[0]);
}

/** The entry with its folder from the hand-made file. Without one there, it has none: an old value does not stay. */
export function withFolder(entry, folder) {
  const { gameFolder, ...rest } = entry;
  if (!folder) return rest;
  if (!isGameFolder(folder.path)) throw new Error(`game folder refused: ${folder.path}`);
  if (folder.saves !== undefined && !SAVES.includes(folder.saves)) throw new Error(`unknown saves place: ${folder.saves}`);
  return { ...rest, gameFolder: folder };
}
