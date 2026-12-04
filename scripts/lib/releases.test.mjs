import { test } from "node:test";
import assert from "node:assert/strict";
import { pickApkAsset, pickRelease } from "./releases.mjs";

const asset = (name) => ({ name, browser_download_url: `https://example.invalid/${name}`, size: 100 });
const rel = (tag, { prerelease = false, draft = false, names = ["app.apk"] } = {}) => ({
  tag_name: tag, prerelease, draft, published_at: "2026-01-01T00:00:00Z", assets: names.map(asset),
});

test("pattern picks the first asset whose name matches; invalid pattern picks nothing; empty pattern takes the first .apk", () => {
  const assets = [asset("src.zip"), asset("Game-1.0-GPlay.apk"), asset("Game-1.0-debug.apk")];
  assert.equal(pickApkAsset("GPlay\\.apk$", assets).name, "Game-1.0-GPlay.apk");
  assert.equal(pickApkAsset("(", assets), null);
  assert.equal(pickApkAsset("", assets).name, "Game-1.0-GPlay.apk");
  assert.equal(pickApkAsset(null, [asset("a.zip")]), null);
});

test("drafts never count", () => {
  const releases = [rel("v2", { draft: true }), rel("v1")];
  assert.equal(pickRelease(releases, { pattern: "app" }).release.tag_name, "v1");
});

test("latest channel prefers the newest stable release with a matching APK, else the newest prerelease", () => {
  const releases = [
    rel("v3-beta", { prerelease: true }),
    rel("v2", { names: ["kit.zip"] }),
    rel("v1"),
  ];
  assert.equal(pickRelease(releases, { pattern: "^app", channel: "latest" }).release.tag_name, "v1");
  const onlyPre = [rel("v3-beta", { prerelease: true }), rel("v1", { names: ["kit.zip"] })];
  assert.equal(pickRelease(onlyPre, { pattern: "^app", channel: "latest" }).release.tag_name, "v3-beta");
});

test("prerelease channel takes the newest matching release, stable or not", () => {
  const releases = [rel("v3-beta", { prerelease: true }), rel("v1")];
  assert.equal(pickRelease(releases, { pattern: "^app", channel: "prerelease" }).release.tag_name, "v3-beta");
});

test("no release with a matching APK gives null", () => {
  assert.equal(pickRelease([rel("v1", { names: ["x.zip"] })], { pattern: "^app" }), null);
  assert.equal(pickRelease([], { pattern: "^app" }), null);
});
