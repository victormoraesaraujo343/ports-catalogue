// Which GitHub release gives a port's APK (no I/O). Same rules as the Android app
// (android/core Lancamento.kt): the API lists releases newest first; drafts never count; a release
// counts only if one of its assets matches the pattern; channel "latest" prefers a stable release,
// "prerelease" takes the newest one. An empty pattern takes the first .apk.

/** The asset of `assets` the pattern picks, or null. An invalid regex picks nothing (as in the app). */
export function pickApkAsset(pattern, assets) {
  if (!pattern || !pattern.trim()) {
    return assets.find((a) => a.name.toLowerCase().endsWith(".apk")) ?? null;
  }
  let regex;
  try {
    regex = new RegExp(pattern);
  } catch {
    return null;
  }
  return assets.find((a) => regex.test(a.name)) ?? null;
}

/**
 * The release that delivers the APK, as { release, asset }, or null.
 * `releases` is the GitHub API list (newest first), each with draft, prerelease, tag_name,
 * published_at and assets [{ name, browser_download_url, size }].
 */
export function pickRelease(releases, { pattern, channel = "latest" }) {
  const valid = [];
  for (const r of releases) {
    if (r.draft) continue;
    const asset = pickApkAsset(pattern, r.assets ?? []);
    if (asset) valid.push({ release: r, asset });
  }
  const chosen = channel === "prerelease"
    ? valid[0]
    : valid.find((v) => !v.release.prerelease) ?? valid[0];
  return chosen ?? null;
}
