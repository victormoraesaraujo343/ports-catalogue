// Reads an APK's requirements without downloading it (no dependencies).
// Pure parsers work on Buffers: the end of the zip (EOCD), the central directory, one entry and
// the binary AndroidManifest.xml. fetchRange() reads byte ranges over HTTP, so a whole APK never
// has to be downloaded. Used by scripts/build-android.mjs. Everything read here is untrusted data.

import { inflateRawSync } from "node:zlib";

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const EOCD_MIN = 22;
const MAX_COMMENT = 65535;
const MAX_MANIFEST = 16 * 1024 * 1024;

const RES_XML = 0x0003;
const RES_STRING_POOL = 0x0001;
const RES_START_ELEMENT = 0x0102;
const TYPE_REFERENCE = 0x01;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;

/** Bytes to read from the end of the file to find the EOCD record (fixed part plus the longest comment). */
export const EOCD_TAIL = EOCD_MIN + MAX_COMMENT;

/**
 * Finds the end-of-central-directory record in the last bytes of a zip.
 * `tail` holds the last `tail.length` bytes of a file of `fileSize` bytes.
 * Returns { cdOffset, cdSize, entries }. Throws on a zip without EOCD or with zip64 markers.
 */
export function parseEocd(tail) {
  const start = Math.max(0, tail.length - EOCD_MIN - MAX_COMMENT);
  for (let p = tail.length - EOCD_MIN; p >= start; p--) {
    if (tail.readUInt32LE(p) !== EOCD_SIG) continue;
    const commentLen = tail.readUInt16LE(p + 20);
    if (p + EOCD_MIN + commentLen > tail.length) continue;
    const entries = tail.readUInt16LE(p + 10);
    const cdSize = tail.readUInt32LE(p + 12);
    const cdOffset = tail.readUInt32LE(p + 16);
    if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      throw new Error("zip64 archives are not supported");
    }
    return { cdOffset, cdSize, entries };
  }
  throw new Error("no end-of-central-directory record");
}

/** Parses the central directory (the bytes read at cdOffset, cdSize long). */
export function parseCentralDirectory(buf, expectedEntries = null) {
  const entries = [];
  let p = 0;
  while (p + 46 <= buf.length && buf.readUInt32LE(p) === CD_SIG) {
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const entry = {
      flags: buf.readUInt16LE(p + 8),
      method: buf.readUInt16LE(p + 10),
      compressedSize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      localOffset: buf.readUInt32LE(p + 42),
      name: buf.toString("utf8", p + 46, p + 46 + nameLen),
    };
    if (entry.compressedSize === 0xffffffff || entry.localOffset === 0xffffffff) {
      throw new Error("zip64 entries are not supported");
    }
    entries.push(entry);
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (expectedEntries !== null && entries.length !== expectedEntries) {
    throw new Error(`central directory has ${entries.length} entries, expected ${expectedEntries}`);
  }
  return entries;
}

/** The ABIs of an APK: the folders under lib/. An APK with no lib/ folder returns [] (it means "any"). */
export function abisOf(entries) {
  const abis = new Set();
  for (const { name } of entries) {
    const m = /^lib\/([^/]+)\//.exec(name);
    if (m) abis.add(m[1]);
  }
  return [...abis].sort();
}

/** Size of the local file header, so the data can be read from where it really starts. */
export function localHeaderLength(buf) {
  if (buf.length < 30 || buf.readUInt32LE(0) !== LOCAL_SIG) throw new Error("bad local file header");
  return 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28);
}

/** Decompresses an entry's stored or deflated data. Other methods are refused. */
export function inflateEntry(entry, data) {
  let out;
  if (entry.method === 0) out = data;
  else if (entry.method === 8) out = inflateRawSync(data, { maxOutputLength: MAX_MANIFEST });
  else throw new Error(`unsupported compression method ${entry.method}`);
  if (out.length !== entry.size) throw new Error(`${entry.name}: size ${out.length}, expected ${entry.size}`);
  return out;
}

/**
 * Reads the string pool chunk at `pos`. UTF-8 and UTF-16 pools are both handled, including
 * the long-length forms (2 bytes for UTF-8, 4 bytes for UTF-16).
 */
function readStringPool(buf, pos) {
  const headerSize = buf.readUInt16LE(pos + 2);
  const count = buf.readUInt32LE(pos + 8);
  const flags = buf.readUInt32LE(pos + 16);
  const stringsStart = pos + buf.readUInt32LE(pos + 20);
  const utf8 = (flags & 0x100) !== 0;
  const strings = new Array(count);
  for (let i = 0; i < count; i++) {
    let p = stringsStart + buf.readUInt32LE(pos + headerSize + 4 * i);
    if (utf8) {
      if (buf[p] & 0x80) p += 2; else p += 1; // UTF-16 length, not used
      let len = buf[p++];
      if (len & 0x80) len = ((len & 0x7f) << 8) | buf[p++];
      strings[i] = buf.toString("utf8", p, p + len);
    } else {
      let len = buf.readUInt16LE(p);
      p += 2;
      if (len & 0x8000) {
        len = ((len & 0x7fff) << 16) | buf.readUInt16LE(p);
        p += 2;
      }
      strings[i] = buf.toString("utf16le", p, p + len * 2);
    }
  }
  return strings;
}

/**
 * Reads the attributes of a start element into { name, value } where value is:
 * a string, a number (int types), a boolean-as-number (0 is false), or null for references.
 */
function readAttributes(buf, pos, strings) {
  const attrStart = pos + 16 + buf.readUInt16LE(pos + 24);
  const attrSize = buf.readUInt16LE(pos + 26) || 20;
  const count = buf.readUInt16LE(pos + 28);
  const attrs = {};
  for (let i = 0; i < count; i++) {
    const a = attrStart + i * attrSize;
    const name = strings[buf.readUInt32LE(a + 4)];
    const type = buf[a + 15];
    const data = buf.readUInt32LE(a + 16);
    let value;
    if (type === TYPE_STRING) value = strings[data] ?? null;
    else if (type === TYPE_INT_DEC || type === TYPE_INT_HEX || type === TYPE_INT_BOOLEAN) value = data;
    else value = null; // references, colours, floats: not used here
    attrs[name] = { type, value };
  }
  return attrs;
}

/** Plain text of a string attribute, or null when it is a resource reference (`@string/...`). */
function textOf(attr) {
  if (!attr || attr.type !== TYPE_STRING || typeof attr.value !== "string") return null;
  const text = attr.value.trim();
  if (text === "" || text.startsWith("@") || text.startsWith("?")) return null;
  return text;
}

/** A whole number from an int attribute, or from a string that is only digits. Anything else is null. */
function intOf(attr) {
  if (!attr) return null;
  if (attr.type === TYPE_INT_DEC || attr.type === TYPE_INT_HEX) return attr.value;
  if (attr.type === TYPE_STRING && /^\d{1,10}$/.test(attr.value ?? "")) return Number(attr.value);
  return null;
}

/**
 * Reads the requirements from a binary AndroidManifest.xml (AXML).
 * Returns { package, versionName, versionCode, minSdk, vulkan }. Values that are resource
 * references, or cannot be read as they are, come back as null (vulkan is a boolean).
 */
export function parseManifest(buf) {
  if (buf.length < 8 || buf.readUInt16LE(0) !== RES_XML) throw new Error("not a binary XML manifest");
  const end = Math.min(buf.length, buf.readUInt32LE(4));
  let strings = [];
  const elements = [];
  let pos = buf.readUInt16LE(2);
  while (pos + 8 <= end) {
    const type = buf.readUInt16LE(pos);
    const size = buf.readUInt32LE(pos + 4);
    if (size < 8 || pos + size > buf.length) throw new Error("bad chunk in manifest");
    if (type === RES_STRING_POOL) strings = readStringPool(buf, pos);
    else if (type === RES_START_ELEMENT) {
      elements.push({ name: strings[buf.readUInt32LE(pos + 20)], attrs: readAttributes(buf, pos, strings) });
    }
    pos += size;
  }

  const manifest = elements.find((e) => e.name === "manifest");
  if (!manifest) throw new Error("manifest element not found");
  const sdk = elements.find((e) => e.name === "uses-sdk");
  const vulkan = elements.some((e) => {
    if (e.name !== "uses-feature") return false;
    const feature = textOf(e.attrs.name);
    if (!feature || !feature.includes("vulkan")) return false;
    const required = e.attrs.required;
    return !(required && required.value === 0 && required.type >= TYPE_INT_DEC && required.type <= TYPE_INT_BOOLEAN);
  });

  return {
    package: textOf(manifest.attrs.package),
    versionName: textOf(manifest.attrs.versionName),
    versionCode: intOf(manifest.attrs.versionCode),
    minSdk: sdk ? intOf(sdk.attrs.minSdkVersion) : null,
    vulkan,
  };
}

/** Reads the bytes [start, end] of a URL with an HTTP Range request. Refuses a server that ignores Range. */
export async function fetchRange(url, start, end, { fetchImpl = fetch, timeoutMs = 30_000 } = {}) {
  const res = await fetchImpl(url, {
    headers: { Range: `bytes=${start}-${end}`, "User-Agent": "ports-catalogue" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status !== 206) {
    await res.body?.cancel?.();
    throw new Error(`range request answered HTTP ${res.status}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length !== end - start + 1) throw new Error(`range returned ${bytes.length} bytes`);
  return bytes;
}

/**
 * Everything the catalogue needs from an APK, read in four small requests: the end of the file,
 * the central directory, the manifest's local header and its data. `size` is the asset size from the API.
 */
export async function readApkInfo(url, size, options = {}) {
  if (!Number.isInteger(size) || size < EOCD_MIN) throw new Error("asset size unknown or too small");
  const tailStart = Math.max(0, size - EOCD_TAIL);
  const tail = await fetchRange(url, tailStart, size - 1, options);
  const eocd = parseEocd(tail);
  const cdBytes = await fetchRange(url, eocd.cdOffset, eocd.cdOffset + eocd.cdSize - 1, options);
  const entries = parseCentralDirectory(cdBytes, eocd.entries);
  const manifestEntry = entries.find((e) => e.name === "AndroidManifest.xml");
  if (!manifestEntry) throw new Error("AndroidManifest.xml not found");
  if (manifestEntry.size > MAX_MANIFEST) throw new Error("manifest too large");

  const headerBytes = await fetchRange(url, manifestEntry.localOffset, manifestEntry.localOffset + 29, options);
  const dataStart = manifestEntry.localOffset + localHeaderLength(headerBytes);
  const dataEnd = dataStart + manifestEntry.compressedSize - 1;
  const raw = manifestEntry.compressedSize === 0
    ? Buffer.alloc(0)
    : await fetchRange(url, dataStart, dataEnd, options);
  const manifest = parseManifest(inflateEntry(manifestEntry, raw));

  return { abis: abisOf(entries), ...manifest };
}
