import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import {
  abisOf,
  inflateEntry,
  parseCentralDirectory,
  parseEocd,
  parseManifest,
  readApkInfo,
} from "./apk.mjs";

// ---- builders: tiny zip and binary-XML buffers, made in the test ----

/**
 * A zip with the given files. `method` is 0 (stored) or 8 (deflate) per file. `descriptor` writes
 * data descriptors and zero sizes in the local headers, as zip tools that stream do.
 */
function makeZip(files, { comment = "", descriptor = false, cdPadding = 0 } = {}) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const method = f.method ?? 0;
    const data = f.data;
    const packed = method === 8 ? deflateRawSync(data) : data;
    const name = Buffer.from(f.name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(descriptor ? 0x08 : 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(descriptor ? 0 : packed.length, 18);
    local.writeUInt32LE(descriptor ? 0 : data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, packed);
    let descLen = 0;
    if (descriptor) {
      const desc = Buffer.alloc(16);
      desc.writeUInt32LE(0x08074b50, 0);
      desc.writeUInt32LE(packed.length, 8);
      desc.writeUInt32LE(data.length, 12);
      parts.push(desc);
      descLen = 16;
    }
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(descriptor ? 0x08 : 0, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(packed.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(cdPadding, 30);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name, Buffer.alloc(cdPadding));
    offset += 30 + name.length + packed.length + descLen;
  }
  const cdBuf = Buffer.concat(central);
  const commentBuf = Buffer.from(comment, "utf8");
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(commentBuf.length, 20);
  return Buffer.concat([...parts, cdBuf, eocd, commentBuf]);
}

/**
 * A binary AndroidManifest.xml. `attrs` values: a string, { int }, { ref }, { bool: false|true }.
 * `pool` is "utf8" or "utf16". Elements: [{ name, attrs }].
 */
function makeAxml(elements, { pool = "utf8" } = {}) {
  const strings = [];
  const idx = (s) => {
    if (!strings.includes(s)) strings.push(s);
    return strings.indexOf(s);
  };
  for (const el of elements) {
    idx(el.name);
    for (const [k, v] of Object.entries(el.attrs ?? {})) {
      idx(k);
      if (typeof v === "string") idx(v);
    }
  }
  const encode = (s) => {
    if (pool === "utf8") {
      const bytes = Buffer.from(s, "utf8");
      const chars = [...s].length;
      const head = [chars < 128 ? chars : 0x80 | (chars >> 8), chars < 128 ? null : chars & 0xff].filter((b) => b !== null);
      const len = bytes.length < 128 ? [bytes.length] : [0x80 | (bytes.length >> 8), bytes.length & 0xff];
      return Buffer.concat([Buffer.from([...head, ...len]), bytes, Buffer.from([0])]);
    }
    const chars = Buffer.from(s, "utf16le");
    const n = chars.length / 2;
    const len = n < 0x8000 ? Buffer.from([n & 0xff, n >> 8]) : Buffer.from([(n >> 16) | 0x80, 0, n & 0xff, (n >> 8) & 0xff]);
    return Buffer.concat([len, chars, Buffer.from([0, 0])]);
  };
  const encoded = strings.map(encode);
  const offsets = [];
  let acc = 0;
  for (const e of encoded) {
    offsets.push(acc);
    acc += e.length;
  }
  const stringData = Buffer.concat(encoded);
  const padded = Buffer.concat([stringData, Buffer.alloc((4 - (stringData.length % 4)) % 4)]);
  const headerSize = 28;
  const stringsStart = headerSize + 4 * strings.length;
  const poolSize = stringsStart + padded.length;
  const poolHeader = Buffer.alloc(stringsStart);
  poolHeader.writeUInt16LE(0x0001, 0);
  poolHeader.writeUInt16LE(headerSize, 2);
  poolHeader.writeUInt32LE(poolSize, 4);
  poolHeader.writeUInt32LE(strings.length, 8);
  poolHeader.writeUInt32LE(pool === "utf8" ? 0x100 : 0, 16);
  poolHeader.writeUInt32LE(stringsStart, 20);
  offsets.forEach((o, i) => poolHeader.writeUInt32LE(o, headerSize + 4 * i));
  const pieces = [poolHeader, padded];

  for (const el of elements) {
    const attrs = Object.entries(el.attrs ?? {});
    const size = 36 + 20 * attrs.length;
    const node = Buffer.alloc(size);
    node.writeUInt16LE(0x0102, 0);
    node.writeUInt16LE(16, 2);
    node.writeUInt32LE(size, 4);
    node.writeUInt32LE(0, 8); // line number
    node.writeUInt32LE(0xffffffff, 16); // ns
    node.writeUInt32LE(idx(el.name), 20);
    node.writeUInt16LE(20, 24); // attributeStart
    node.writeUInt16LE(20, 26); // attributeSize
    node.writeUInt16LE(attrs.length, 28);
    attrs.forEach(([k, v], i) => {
      const a = 36 + 20 * i;
      node.writeUInt32LE(0xffffffff, a);
      node.writeUInt32LE(idx(k), a + 4);
      if (typeof v === "string") {
        node.writeUInt32LE(idx(v), a + 8);
        node.writeUInt16LE(8, a + 12);
        node[a + 15] = 0x03;
        node.writeUInt32LE(idx(v), a + 16);
      } else {
        node.writeUInt32LE(0xffffffff, a + 8);
        node.writeUInt16LE(8, a + 12);
        if ("int" in v) {
          node[a + 15] = 0x10;
          node.writeUInt32LE(v.int >>> 0, a + 16);
        } else if ("ref" in v) {
          node[a + 15] = 0x01;
          node.writeUInt32LE(v.ref >>> 0, a + 16);
        } else {
          node[a + 15] = 0x12;
          node.writeUInt32LE(v.bool ? 0xffffffff : 0, a + 16);
        }
      }
    });
    pieces.push(node);
  }
  const body = Buffer.concat(pieces);
  const root = Buffer.alloc(8);
  root.writeUInt16LE(0x0003, 0);
  root.writeUInt16LE(8, 2);
  root.writeUInt32LE(8 + body.length, 4);
  return Buffer.concat([root, body]);
}

const MANIFEST = (over = {}) => [
  {
    name: "manifest",
    attrs: { package: "com.example.game", versionName: "1.3", versionCode: { int: 13 }, ...over.manifest },
  },
  { name: "uses-sdk", attrs: { minSdkVersion: { int: 29 }, targetSdkVersion: { int: 34 }, ...over.sdk } },
  ...(over.features ?? []),
];

/** Serves byte ranges of a buffer as the HTTP server would (206 for a Range request). */
function rangeServer(bytes) {
  const calls = [];
  const fetchImpl = async (url, { headers }) => {
    const m = /^bytes=(\d+)-(\d+)$/.exec(headers.Range);
    const start = Number(m[1]);
    const end = Math.min(Number(m[2]), bytes.length - 1);
    calls.push(end - start + 1);
    return new Response(bytes.subarray(start, end + 1), { status: 206 });
  };
  return { fetchImpl, calls };
}

// ---- tests ----

test("parseEocd finds the record behind a comment", () => {
  const zip = makeZip([{ name: "a.txt", data: Buffer.from("hi") }], { comment: "x".repeat(300) });
  const tail = zip.subarray(Math.max(0, zip.length - 65557));
  const eocd = parseEocd(tail);
  assert.equal(eocd.entries, 1);
  assert.equal(zip.readUInt32LE(zip.length - 300 - 22 + 16), eocd.cdOffset);
});

test("parseEocd refuses a file without the record", () => {
  assert.throws(() => parseEocd(Buffer.alloc(100)), /no end-of-central-directory/);
});

test("central directory lists names, methods and sizes", () => {
  const zip = makeZip([
    { name: "AndroidManifest.xml", data: Buffer.from("abc"), method: 8 },
    { name: "lib/arm64-v8a/libgame.so", data: Buffer.from("0123456789") },
  ]);
  const eocd = parseEocd(zip);
  const cd = zip.subarray(eocd.cdOffset, eocd.cdOffset + eocd.cdSize);
  const entries = parseCentralDirectory(cd, eocd.entries);
  assert.deepEqual(entries.map((e) => [e.name, e.method, e.size]), [
    ["AndroidManifest.xml", 8, 3],
    ["lib/arm64-v8a/libgame.so", 0, 10],
  ]);
});

test("central directory with the wrong entry count is refused", () => {
  const zip = makeZip([{ name: "a", data: Buffer.from("x") }]);
  const eocd = parseEocd(zip);
  const cd = zip.subarray(eocd.cdOffset, eocd.cdOffset + eocd.cdSize);
  assert.throws(() => parseCentralDirectory(cd, 2), /expected 2/);
});

test("abis are the folders under lib/, and an APK without lib/ has none", () => {
  const withLib = parseCentralDirectory(
    (() => {
      const z = makeZip([
        { name: "lib/armeabi-v7a/a.so", data: Buffer.from("1") },
        { name: "lib/arm64-v8a/a.so", data: Buffer.from("1") },
        { name: "lib/arm64-v8a/b.so", data: Buffer.from("1") },
        { name: "assets/lib/x86/no.so", data: Buffer.from("1") },
      ]);
      const e = parseEocd(z);
      return z.subarray(e.cdOffset, e.cdOffset + e.cdSize);
    })(),
  );
  assert.deepEqual(abisOf(withLib), ["arm64-v8a", "armeabi-v7a"]);
  assert.deepEqual(abisOf([{ name: "AndroidManifest.xml" }, { name: "classes.dex" }]), []);
});

test("inflateEntry handles stored and deflated data and refuses other methods", () => {
  const data = Buffer.from("manifest bytes ".repeat(20));
  const stored = { name: "s", method: 0, size: data.length };
  const deflated = { name: "d", method: 8, size: data.length };
  assert.deepEqual(inflateEntry(stored, data), data);
  assert.deepEqual(inflateEntry(deflated, deflateRawSync(data)), data);
  assert.throws(() => inflateEntry({ name: "x", method: 12, size: 1 }, data), /unsupported compression method 12/);
  assert.throws(() => inflateEntry(stored, data.subarray(1)), /expected/);
});

test("manifest: UTF-8 pool gives package, versions, minSdk and vulkan", () => {
  const axml = makeAxml(MANIFEST({
    features: [{ name: "uses-feature", attrs: { name: "android.hardware.vulkan.level", required: { bool: true } } }],
  }));
  assert.deepEqual(parseManifest(axml), {
    package: "com.example.game",
    versionName: "1.3",
    versionCode: 13,
    minSdk: 29,
    vulkan: true,
  });
});

test("manifest: UTF-16 pool reads the same values", () => {
  const axml = makeAxml(MANIFEST({ manifest: { versionName: "2.0-çã" } }), { pool: "utf16" });
  const m = parseManifest(axml);
  assert.equal(m.package, "com.example.game");
  assert.equal(m.versionName, "2.0-çã");
  assert.equal(m.versionCode, 13);
  assert.equal(m.minSdk, 29);
});

test("manifest: UTF-8 names and values with non-ASCII text", () => {
  const axml = makeAxml(MANIFEST({ manifest: { versionName: "versão 1.0 ✓" } }));
  assert.equal(parseManifest(axml).versionName, "versão 1.0 ✓");
});

test("manifest: resource references come back as null, never as a number", () => {
  const axml = makeAxml([
    { name: "manifest", attrs: { package: "p.q", versionName: { ref: 0x7f010001 }, versionCode: { ref: 0x7f010002 } } },
    { name: "uses-sdk", attrs: { minSdkVersion: { ref: 0x7f010003 } } },
  ]);
  assert.deepEqual(parseManifest(axml), { package: "p.q", versionName: null, versionCode: null, minSdk: null, vulkan: false });
});

test("manifest: a codename minSdk is not turned into a number", () => {
  const axml = makeAxml([
    { name: "manifest", attrs: { package: "p.q", versionName: "1" } },
    { name: "uses-sdk", attrs: { minSdkVersion: "Tiramisu" } },
  ]);
  assert.equal(parseManifest(axml).minSdk, null);
});

test("manifest: a missing uses-sdk gives no minSdk", () => {
  const axml = makeAxml([{ name: "manifest", attrs: { package: "p.q", versionName: "1" } }]);
  assert.equal(parseManifest(axml).minSdk, null);
});

test("vulkan: a feature with required=false does not count, other features do not either", () => {
  const off = makeAxml(MANIFEST({
    features: [{ name: "uses-feature", attrs: { name: "android.hardware.vulkan.level", required: { bool: false } } }],
  }));
  assert.equal(parseManifest(off).vulkan, false);
  const opengl = makeAxml(MANIFEST({
    features: [{ name: "uses-feature", attrs: { name: "android.hardware.opengles.version", required: { int: 0x30000 } } }],
  }));
  assert.equal(parseManifest(opengl).vulkan, false);
  const versionOnly = makeAxml(MANIFEST({
    features: [{ name: "uses-feature", attrs: { name: "android.hardware.vulkan.version" } }],
  }));
  assert.equal(parseManifest(versionOnly).vulkan, true, "required defaults to true");
});

test("manifest refuses a file that is not binary XML", () => {
  assert.throws(() => parseManifest(Buffer.from("<manifest/>")), /not a binary XML/);
});

test("readApkInfo reads only ranges and returns the requirements of a stored APK with no lib folder", async () => {
  const zip = makeZip([
    { name: "classes.dex", data: Buffer.alloc(200_000, 1) },
    { name: "AndroidManifest.xml", data: makeAxml(MANIFEST()) },
  ]);
  const { fetchImpl, calls } = rangeServer(zip);
  const info = await readApkInfo("https://example.invalid/app.apk", zip.length, { fetchImpl });
  assert.deepEqual(info, { abis: [], package: "com.example.game", versionName: "1.3", versionCode: 13, minSdk: 29, vulkan: false });
  assert.ok(calls.reduce((a, b) => a + b, 0) < zip.length, "less than the whole file is read");
});

test("readApkInfo handles deflated manifests, data descriptors and EOCD comments", async () => {
  const zip = makeZip([
    { name: "lib/arm64-v8a/libgame.so", data: Buffer.alloc(300, 7), method: 8 },
    { name: "AndroidManifest.xml", data: makeAxml(MANIFEST({
      features: [{ name: "uses-feature", attrs: { name: "android.hardware.vulkan.level" } }],
    })), method: 8 },
  ], { descriptor: true, comment: "signed by a tool", cdPadding: 4 });
  const { fetchImpl } = rangeServer(zip);
  const info = await readApkInfo("https://example.invalid/app.apk", zip.length, { fetchImpl });
  assert.deepEqual(info.abis, ["arm64-v8a"]);
  assert.equal(info.package, "com.example.game");
  assert.equal(info.vulkan, true);
});

test("readApkInfo refuses a server that ignores Range", async () => {
  const zip = makeZip([{ name: "AndroidManifest.xml", data: makeAxml(MANIFEST()) }]);
  const fetchImpl = async () => new Response(zip, { status: 200 });
  await assert.rejects(readApkInfo("https://example.invalid/a.apk", zip.length, { fetchImpl }), /HTTP 200/);
});

test("readApkInfo refuses an APK without a manifest", async () => {
  const zip = makeZip([{ name: "classes.dex", data: Buffer.from("dex") }]);
  const { fetchImpl } = rangeServer(zip);
  await assert.rejects(readApkInfo("https://example.invalid/a.apk", zip.length, { fetchImpl }), /AndroidManifest.xml not found/);
});
