import test from "node:test";
import assert from "node:assert/strict";

import {
  UPDATER_PREFS,
  parseSemver,
  isNewerVersion,
  parseSha256Sums,
  resolvePlatformInfo,
  selectReleaseAssets,
  createBloodhoundUpdater,
  getSharedBloodhoundUpdater,
} from "../modules/BloodhoundUpdater.sys.mjs";
import {
  createSidebarController,
  createUpdatePillController,
} from "../content/bloodhound-sidebar.js";

function createMemoryPrefs(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getString(key, fallback = "") {
      return store.has(key) ? String(store.get(key)) : fallback;
    },
    setString(key, val) {
      store.set(key, String(val));
    },
    getBool(key, fallback = false) {
      return store.has(key) ? Boolean(store.get(key)) : fallback;
    },
    setBool(key, val) {
      store.set(key, Boolean(val));
    },
    getInt(key, fallback = 0) {
      return store.has(key) ? Number(store.get(key)) : fallback;
    },
    setInt(key, val) {
      store.set(key, Number(val));
    },
    store,
  };
}

function makeRelease({
  tag = "v0.2.0",
  draft = false,
  prerelease = false,
  archiveUrl = "https://github.com/Siebe-Uy/bloodhound/releases/download/v0.2.0/Bloodhound-0.2.0-macos-arm64.tar.gz",
  checksumsUrl = "https://github.com/Siebe-Uy/bloodhound/releases/download/v0.2.0/SHA256SUMS.txt",
} = {}) {
  const ver = tag.replace(/^v/, "");
  return {
    tag_name: tag,
    html_url: `https://github.com/Siebe-Uy/bloodhound/releases/tag/${tag}`,
    draft,
    prerelease,
    assets: [
      { name: `Bloodhound-${ver}-macos-arm64.tar.gz`, browser_download_url: archiveUrl },
      { name: `Bloodhound-${ver}-macos-arm64.dmg`, browser_download_url: archiveUrl.replace(".tar.gz", ".dmg") },
      { name: "SHA256SUMS.txt", browser_download_url: checksumsUrl },
    ],
  };
}

test("parseSemver and isNewerVersion handle v prefix, prereleases, and ordering", () => {
  assert.deepEqual(parseSemver("v0.2.0"), { major: 0, minor: 2, patch: 0, normalized: "0.2.0" });
  assert.deepEqual(parseSemver("1.10.3"), { major: 1, minor: 10, patch: 3, normalized: "1.10.3" });
  assert.equal(parseSemver("v0.2.0-beta.1"), null);
  assert.equal(parseSemver("not-a-version"), null);

  assert.equal(isNewerVersion("0.1.0", "v0.2.0"), true);
  assert.equal(isNewerVersion("0.1.0", "0.1.1"), true);
  assert.equal(isNewerVersion("0.1.0", "1.0.0"), true);
  assert.equal(isNewerVersion("0.2.0", "0.2.0"), false);
  assert.equal(isNewerVersion("0.2.0", "0.1.9"), false);
  assert.equal(isNewerVersion("0.1.0", "v0.2.0-rc.1"), false);
});

test("parseSha256Sums extracts valid 64-hex digest and rejects missing/malformed entries", () => {
  const validHex = "a".repeat(64);
  const text = `${validHex}  Bloodhound-0.2.0-macos-arm64.tar.gz\n${"b".repeat(64)}  Bloodhound-0.2.0-macos-arm64.dmg\n`;
  assert.equal(parseSha256Sums(text, "Bloodhound-0.2.0-macos-arm64.tar.gz"), validHex);
  assert.equal(parseSha256Sums(text, "Missing.tar.gz"), null);
  assert.equal(parseSha256Sums("short  Bloodhound-0.2.0-macos-arm64.tar.gz\n", "Bloodhound-0.2.0-macos-arm64.tar.gz"), null);
});

test("selectReleaseAssets matches archive + SHA256SUMS.txt and enforces HTTPS", () => {
  const ok = selectReleaseAssets(makeRelease(), "0.2.0");
  assert.equal(ok?.archiveName, "Bloodhound-0.2.0-macos-arm64.tar.gz");
  assert.ok(ok?.archiveUrl.startsWith("https://"));
  assert.ok(ok?.checksumsUrl.startsWith("https://"));

  const insecure = selectReleaseAssets(
    makeRelease({ archiveUrl: "http://evil.example/Bloodhound-0.2.0-macos-arm64.tar.gz" }),
    "0.2.0"
  );
  assert.equal(insecure, null);
});

test("checkForUpdates caches ETag, handles 304 Not Modified, and respects checkIntervalMs", async () => {
  let nowMs = 1_000_000;
  const prefs = createMemoryPrefs({
    [UPDATER_PREFS.APP_VERSION]: "0.1.0",
    [UPDATER_PREFS.ENABLED]: true,
    [UPDATER_PREFS.CHECK_INTERVAL_MS]: 60_000,
  });

  const requests = [];
  const fetchFn = async (url, init) => {
    requests.push({ url, headers: init?.headers ?? {} });
    if (requests.length === 1) {
      return {
        status: 200,
        ok: true,
        headers: new Map([["etag", '"etag-1"']]),
        json: async () => makeRelease({ tag: "v0.1.0" }),
      };
    }
    return {
      status: 304,
      ok: false,
      headers: new Map(),
      json: async () => {
        throw new Error("should not parse 304 body");
      },
    };
  };

  const updater = createBloodhoundUpdater({
    prefs,
    fetchFn,
    now: () => nowMs,
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
  });

  await updater.checkForUpdates({ force: false });
  assert.equal(requests.length, 1);
  assert.equal(prefs.getString(UPDATER_PREFS.ETAG), '"etag-1"');
  assert.equal(updater.getState().status, "up_to_date");

  // Within interval: skipped unless forced
  nowMs += 10_000;
  await updater.checkForUpdates({ force: false });
  assert.equal(requests.length, 1);

  // After interval elapses: non-forced check sends If-None-Match and handles 304 cleanly
  nowMs += 60_000;
  await updater.checkForUpdates({ force: false });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].headers["If-None-Match"], '"etag-1"');
  assert.equal(updater.getState().status, "up_to_date");
});

test("checkForUpdates ignores drafts/prereleases, respects skippedVersion, and detects read-only DMG", async () => {
  const prefs = createMemoryPrefs({
    [UPDATER_PREFS.APP_VERSION]: "0.1.0",
    [UPDATER_PREFS.ENABLED]: true,
  });

  // Draft ignored
  const draftUpdater = createBloodhoundUpdater({
    prefs,
    fetchFn: async () => ({
      status: 200,
      ok: true,
      headers: new Map(),
      json: async () => makeRelease({ tag: "v0.2.0", draft: true }),
    }),
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
  });
  await draftUpdater.checkForUpdates({ force: true });
  assert.equal(draftUpdater.getState().status, "up_to_date");

  // Read-only /Volumes/Bloodhound DMG detected
  const dmgUpdater = createBloodhoundUpdater({
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async () => ({
      status: 200,
      ok: true,
      headers: new Map(),
      json: async () => makeRelease({ tag: "v0.2.0" }),
    }),
    resolveCurrentAppBundle: () => ({
      appPath: "/Volumes/Bloodhound/Bloodhound.app",
      writable: false,
      reason: "read_only_volume",
    }),
  });
  await dmgUpdater.checkForUpdates({ force: true });
  assert.equal(dmgUpdater.getState().status, "read_only");
  assert.equal(dmgUpdater.getState().availableVersion, "0.2.0");

  // Dismiss sets skippedVersion and hides non-forced check
  const skipPrefs = createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true });
  const skipUpdater = createBloodhoundUpdater({
    prefs: skipPrefs,
    fetchFn: async () => ({
      status: 200,
      ok: true,
      headers: new Map(),
      json: async () => makeRelease({ tag: "v0.2.0" }),
    }),
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
  });
  await skipUpdater.checkForUpdates({ force: false });
  assert.equal(skipUpdater.getState().status, "available");
  skipUpdater.dismissUpdate();
  assert.equal(skipPrefs.getString(UPDATER_PREFS.SKIPPED_VERSION), "0.2.0");
  assert.equal(skipUpdater.getState().status, "idle");

  // Non-forced check stays idle for skipped version
  skipPrefs.setString(UPDATER_PREFS.LAST_CHECK_MS, "0");
  await skipUpdater.checkForUpdates({ force: false });
  assert.equal(skipUpdater.getState().status, "idle");

  // Forced check shows it again
  await skipUpdater.checkForUpdates({ force: true });
  assert.equal(skipUpdater.getState().status, "available");
});

test("checkForUpdates handles 403 rate limit cleanly (silent in background, error when forced)", async () => {
  const updater = createBloodhoundUpdater({
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async () => ({ status: 403, ok: false, headers: new Map() }),
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
  });

  await updater.checkForUpdates({ force: false });
  assert.equal(updater.getState().status, "idle");

  await updater.checkForUpdates({ force: true });
  assert.equal(updater.getState().status, "error");
});

test("downloadUpdate verifies SHA-256, extracts, and applyUpdateAndRestart spawns helper + quits", async () => {
  const expectedSha = "c".repeat(64);
  const removedDirs = [];
  const spawned = [];
  let quitCalled = false;

  const updater = createBloodhoundUpdater({
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async (url) => {
      if (url.endsWith("releases/latest")) {
        return { status: 200, ok: true, headers: new Map(), json: async () => makeRelease({ tag: "v0.2.0" }) };
      }
      if (url.endsWith("SHA256SUMS.txt")) {
        return {
          status: 200,
          ok: true,
          headers: new Map(),
          text: async () => `${expectedSha}  Bloodhound-0.2.0-macos-arm64.tar.gz\n`,
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    },
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
    getCacheDir: () => "/Users/test/Library/Caches/Bloodhound/updates",
    makeDir: async () => {},
    downloadAndHashFile: async (_url, _dest, onProgress) => {
      onProgress(50);
      onProgress(100);
      return expectedSha;
    },
    extractArchive: async () => {},
    pathExists: async (p) => p.endsWith("/Bloodhound.app/Contents/MacOS"),
    removeTree: async (dir) => {
      removedDirs.push(dir);
    },
    getPid: () => 4242,
    spawnSwapHelper: async (args) => {
      spawned.push(args);
    },
    quitApp: () => {
      quitCalled = true;
    },
  });

  const progressSeen = [];
  updater.subscribe((st) => {
    if (st.status === "downloading") {
      progressSeen.push(st.progress);
    }
  });

  await updater.checkForUpdates({ force: true });
  await updater.downloadUpdate();
  assert.equal(updater.getState().status, "ready");
  assert.ok(progressSeen.includes(50));
  assert.ok(progressSeen.includes(100));

  await updater.applyUpdateAndRestart();
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].pid, 4242);
  assert.equal(spawned[0].targetApp, "/Applications/Bloodhound.app");
  assert.equal(spawned[0].stagedApp, "/Users/test/Library/Caches/Bloodhound/updates/0.2.0/Bloodhound.app");
  assert.equal(quitCalled, true);
  assert.equal(removedDirs.length, 0);
});

test("downloadUpdate cleans up staging directory on SHA-256 mismatch", async () => {
  const removedDirs = [];
  const updater = createBloodhoundUpdater({
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async (url) => {
      if (url.endsWith("releases/latest")) {
        return { status: 200, ok: true, headers: new Map(), json: async () => makeRelease({ tag: "v0.2.0" }) };
      }
      if (url.endsWith("SHA256SUMS.txt")) {
        return {
          status: 200,
          ok: true,
          headers: new Map(),
          text: async () => `${"a".repeat(64)}  Bloodhound-0.2.0-macos-arm64.tar.gz\n`,
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    },
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
    getCacheDir: () => "/Users/test/Library/Caches/Bloodhound/updates",
    makeDir: async () => {},
    pathExists: async () => false,
    downloadAndHashFile: async () => "f".repeat(64),
    removeTree: async (dir) => {
      removedDirs.push(dir);
    },
  });

  await updater.checkForUpdates({ force: true });
  await updater.downloadUpdate();
  assert.equal(updater.getState().status, "error");
  assert.match(updater.getState().error, /SHA-256/i);
  assert.deepEqual(removedDirs, ["/Users/test/Library/Caches/Bloodhound/updates/0.2.0"]);
});

test("ETag 304 never hides updates after restart, dismiss, or forced check, and preserves read_only", async () => {
  // 1. Simulated restart: persisted ETag in prefs, fresh updater instance (empty in-memory state)
  const restartPrefs = createMemoryPrefs({
    [UPDATER_PREFS.APP_VERSION]: "0.1.0",
    [UPDATER_PREFS.ENABLED]: true,
    [UPDATER_PREFS.ETAG]: '"stale-etag"',
    [UPDATER_PREFS.LAST_CHECK_MS]: "0",
  });
  const seenHeaders = [];
  const restartUpdater = createBloodhoundUpdater({
    prefs: restartPrefs,
    fetchFn: async (_url, init) => {
      seenHeaders.push(init?.headers ?? {});
      return {
        status: 200,
        ok: true,
        headers: new Map([["etag", '"etag-2"']]),
        json: async () => makeRelease({ tag: "v0.2.0" }),
      };
    },
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
  });
  await restartUpdater.checkForUpdates({ force: false });
  assert.equal(seenHeaders[0]["If-None-Match"], undefined);
  assert.equal(restartUpdater.getState().status, "available");

  // 2. After dismiss, forced check must NOT send If-None-Match
  restartUpdater.dismissUpdate();
  await restartUpdater.checkForUpdates({ force: true });
  assert.equal(seenHeaders[1]["If-None-Match"], undefined);
  assert.equal(restartUpdater.getState().status, "available");

  // 3. Read-only DMG receiving 304 on next background check must stay read_only
  let nowMs = 1_000_000;
  let callCount = 0;
  const roUpdater = createBloodhoundUpdater({
    prefs: createMemoryPrefs({
      [UPDATER_PREFS.APP_VERSION]: "0.1.0",
      [UPDATER_PREFS.ENABLED]: true,
      [UPDATER_PREFS.CHECK_INTERVAL_MS]: 1000,
    }),
    now: () => nowMs,
    fetchFn: async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          status: 200,
          ok: true,
          headers: new Map([["etag", '"ro-etag"']]),
          json: async () => makeRelease({ tag: "v0.2.0" }),
        };
      }
      return { status: 304, ok: false, headers: new Map() };
    },
    resolveCurrentAppBundle: () => ({
      appPath: "/Volumes/Bloodhound/Bloodhound.app",
      writable: false,
      reason: "read_only_volume",
    }),
  });
  await roUpdater.checkForUpdates({ force: false });
  assert.equal(roUpdater.getState().status, "read_only");
  nowMs += 5000;
  await roUpdater.checkForUpdates({ force: false });
  assert.equal(roUpdater.getState().status, "read_only");
});

test("release.html_url enforces https://, downloadUpdate guards read_only/re-entrancy, and singleton shares instance", async () => {
  let downloadCalls = 0;
  const roRelease = {
    ...makeRelease({ tag: "v0.2.0" }),
    html_url: "javascript:alert(1)",
  };
  const roUpdater = createBloodhoundUpdater({
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async () => ({ status: 200, ok: true, headers: new Map(), json: async () => roRelease }),
    resolveCurrentAppBundle: () => ({ appPath: "/Volumes/Bloodhound/Bloodhound.app", writable: false }),
    downloadAndHashFile: async () => {
      downloadCalls += 1;
      return "a".repeat(64);
    },
  });
  await roUpdater.checkForUpdates({ force: true });
  assert.equal(roUpdater.getState().status, "read_only");
  assert.equal(roUpdater.getState().releaseUrl, "https://github.com/Siebe-Uy/bloodhound/releases/latest");
  await roUpdater.downloadUpdate();
  assert.equal(downloadCalls, 0);
  assert.equal(roUpdater.getState().status, "read_only");

  // applyUpdateAndRestart rejects invalid pid <= 1
  const badPidUpdater = createBloodhoundUpdater({
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async (url) => {
      if (url.endsWith("releases/latest")) {
        return { status: 200, ok: true, headers: new Map(), json: async () => makeRelease({ tag: "v0.2.0" }) };
      }
      return {
        status: 200,
        ok: true,
        headers: new Map(),
        text: async () => `${"c".repeat(64)}  Bloodhound-0.2.0-macos-arm64.tar.gz\n`,
      };
    },
    resolveCurrentAppBundle: () => ({ appPath: "/Applications/Bloodhound.app", writable: true }),
    getCacheDir: () => "/tmp/bh-test",
    makeDir: async () => {},
    pathExists: async (p) => p.endsWith("/Contents/MacOS"),
    downloadAndHashFile: async () => "c".repeat(64),
    extractArchive: async () => {},
    getPid: () => 0,
    spawnSwapHelper: async () => {
      throw new Error("should not spawn with pid 0");
    },
  });
  await badPidUpdater.checkForUpdates({ force: true });
  await badPidUpdater.downloadUpdate();
  assert.equal(await badPidUpdater.applyUpdateAndRestart(), false);

  // Singleton returns same instance
  const a = getSharedBloodhoundUpdater({ prefs: createMemoryPrefs() });
  const b = getSharedBloodhoundUpdater({ prefs: createMemoryPrefs() });
  assert.equal(a, b);
});

test("resolvePlatformInfo and selectReleaseAssets support macOS, Linux (.tar.gz / .AppImage), and Windows (.zip)", () => {
  assert.deepEqual(resolvePlatformInfo({ os: "Darwin", abi: "aarch64-gcc3" }), {
    os: "macos",
    arch: "arm64",
    format: "tar.gz",
    appImagePath: "",
  });
  assert.deepEqual(resolvePlatformInfo({ os: "Linux", abi: "x86_64-gcc3" }), {
    os: "linux",
    arch: "x86_64",
    format: "tar.gz",
    appImagePath: "",
  });
  assert.deepEqual(
    resolvePlatformInfo({ os: "Linux", abi: "aarch64-gcc3", appImagePath: "/home/u/Bloodhound.AppImage" }),
    {
      os: "linux",
      arch: "arm64",
      format: "AppImage",
      appImagePath: "/home/u/Bloodhound.AppImage",
    }
  );
  assert.deepEqual(resolvePlatformInfo({ os: "WINNT", abi: "x86_64-msvc" }), {
    os: "windows",
    arch: "x86_64",
    format: "zip",
    appImagePath: "",
  });
  assert.deepEqual(resolvePlatformInfo({ os: "WINNT", abi: "aarch64-msvc" }), {
    os: "windows",
    arch: "arm64",
    format: "zip",
    appImagePath: "",
  });

  const multiRelease = {
    tag_name: "v0.2.0",
    html_url: "https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.2.0",
    assets: [
      { name: "Bloodhound-0.2.0-macos-arm64.tar.gz", browser_download_url: "https://example.com/mac.tar.gz" },
      { name: "Bloodhound-0.2.0-linux-x86_64.tar.gz", browser_download_url: "https://example.com/lin-x64.tar.gz" },
      { name: "Bloodhound-0.2.0-linux-arm64.AppImage", browser_download_url: "https://example.com/lin-arm.AppImage" },
      { name: "Bloodhound-0.2.0-windows-x86_64.zip", browser_download_url: "https://example.com/win-x64.zip" },
      { name: "Bloodhound-0.2.0-windows-arm64.zip", browser_download_url: "https://example.com/win-arm.zip" },
      { name: "SHA256SUMS.txt", browser_download_url: "https://example.com/SHA256SUMS.txt" },
    ],
  };

  assert.equal(
    selectReleaseAssets(multiRelease, "0.2.0", { os: "linux", arch: "x86_64", format: "tar.gz" })?.archiveName,
    "Bloodhound-0.2.0-linux-x86_64.tar.gz"
  );
  assert.equal(
    selectReleaseAssets(multiRelease, "0.2.0", { os: "linux", arch: "arm64", format: "AppImage" })?.archiveName,
    "Bloodhound-0.2.0-linux-arm64.AppImage"
  );
  assert.equal(
    selectReleaseAssets(multiRelease, "0.2.0", { os: "windows", arch: "x86_64", format: "zip" })?.archiveName,
    "Bloodhound-0.2.0-windows-x86_64.zip"
  );
  assert.equal(
    selectReleaseAssets(multiRelease, "0.2.0", { os: "windows", arch: "arm64", format: "zip" })?.archiveName,
    "Bloodhound-0.2.0-windows-arm64.zip"
  );
});

test("Linux AppImage update skips extraction and spawns appimage swap; Windows zip extracts and spawns windows swap", async () => {
  const sha = "d".repeat(64);
  let extractCalls = 0;
  const spawned = [];
  const aiPlatform = { os: "linux", arch: "x86_64", format: "AppImage", appImagePath: "/home/u/Bloodhound.AppImage" };
  const aiRelease = {
    tag_name: "v0.2.0",
    html_url: "https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.2.0",
    assets: [
      { name: "Bloodhound-0.2.0-linux-x86_64.AppImage", browser_download_url: "https://example.com/Bloodhound.AppImage" },
      { name: "SHA256SUMS.txt", browser_download_url: "https://example.com/SHA256SUMS.txt" },
    ],
  };

  const aiUpdater = createBloodhoundUpdater({
    platform: aiPlatform,
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async (url) => {
      if (url.endsWith("releases/latest")) {
        return { status: 200, ok: true, headers: new Map(), json: async () => aiRelease };
      }
      return {
        status: 200,
        ok: true,
        headers: new Map(),
        text: async () => `${sha}  Bloodhound-0.2.0-linux-x86_64.AppImage\n`,
      };
    },
    resolveCurrentAppBundle: () => ({ appPath: "/home/u/Bloodhound.AppImage", writable: true }),
    getCacheDir: () => "/home/u/.cache/bloodhound/updates",
    makeDir: async () => {},
    pathExists: async (p) => p.endsWith(".AppImage"),
    downloadAndHashFile: async () => sha,
    extractArchive: async () => {
      extractCalls += 1;
    },
    getPid: () => 5555,
    spawnSwapHelper: async (args) => spawned.push(args),
    quitApp: () => {},
  });

  await aiUpdater.checkForUpdates({ force: true });
  await aiUpdater.downloadUpdate();
  assert.equal(aiUpdater.getState().status, "ready");
  assert.equal(extractCalls, 0);
  await aiUpdater.applyUpdateAndRestart();
  assert.equal(spawned[0].mode, "appimage");
  assert.equal(spawned[0].targetApp, "/home/u/Bloodhound.AppImage");

  // Windows .zip flow
  const winPlatform = { os: "windows", arch: "x86_64", format: "zip", appImagePath: "" };
  const winRelease = {
    tag_name: "v0.2.0",
    html_url: "https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.2.0",
    assets: [
      { name: "Bloodhound-0.2.0-windows-x86_64.zip", browser_download_url: "https://example.com/Bloodhound.zip" },
      { name: "SHA256SUMS.txt", browser_download_url: "https://example.com/SHA256SUMS.txt" },
    ],
  };
  let winExtractCalls = 0;
  const winSpawned = [];
  const winUpdater = createBloodhoundUpdater({
    platform: winPlatform,
    prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
    fetchFn: async (url) => {
      if (url.endsWith("releases/latest")) {
        return { status: 200, ok: true, headers: new Map(), json: async () => winRelease };
      }
      return {
        status: 200,
        ok: true,
        headers: new Map(),
        text: async () => `${sha}  Bloodhound-0.2.0-windows-x86_64.zip\n`,
      };
    },
    resolveCurrentAppBundle: () => ({ appPath: "C:\\Users\\u\\AppData\\Local\\Programs\\Bloodhound", writable: true }),
    getCacheDir: () => "C:\\Users\\u\\AppData\\Local\\Bloodhound\\updates",
    makeDir: async () => {},
    pathExists: async (p) => p.endsWith("Bloodhound\\bloodhound.exe"),
    downloadAndHashFile: async () => sha,
    extractArchive: async () => {
      winExtractCalls += 1;
    },
    getPid: () => 7777,
    spawnSwapHelper: async (args) => winSpawned.push(args),
    quitApp: () => {},
  });

  await winUpdater.checkForUpdates({ force: true });
  await winUpdater.downloadUpdate();
  assert.equal(winUpdater.getState().status, "ready");
  assert.equal(winExtractCalls, 1);
  await winUpdater.applyUpdateAndRestart();
  assert.equal(winSpawned[0].platform.os, "windows");
});

test("Linux /usr/lib/bloodhound (.deb) and Windows Program Files report read_only and do not download", async () => {
  let dlCalls = 0;
  for (const scenario of [
    {
      platform: { os: "linux", arch: "x86_64", format: "tar.gz", appImagePath: "" },
      appPath: "/usr/lib/bloodhound",
      assetName: "Bloodhound-0.2.0-linux-x86_64.tar.gz",
    },
    {
      platform: { os: "windows", arch: "x86_64", format: "zip", appImagePath: "" },
      appPath: "C:\\Program Files\\Bloodhound",
      assetName: "Bloodhound-0.2.0-windows-x86_64.zip",
    },
  ]) {
    const rel = {
      tag_name: "v0.2.0",
      html_url: "https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.2.0",
      assets: [
        { name: scenario.assetName, browser_download_url: `https://example.com/${scenario.assetName}` },
        { name: "SHA256SUMS.txt", browser_download_url: "https://example.com/SHA256SUMS.txt" },
      ],
    };
    const u = createBloodhoundUpdater({
      platform: scenario.platform,
      prefs: createMemoryPrefs({ [UPDATER_PREFS.APP_VERSION]: "0.1.0", [UPDATER_PREFS.ENABLED]: true }),
      fetchFn: async () => ({ status: 200, ok: true, headers: new Map(), json: async () => rel }),
      resolveCurrentAppBundle: () => ({ appPath: scenario.appPath, writable: false, reason: "parent_not_writable" }),
      downloadAndHashFile: async () => {
        dlCalls += 1;
        return "a".repeat(64);
      },
    });
    await u.checkForUpdates({ force: true });
    assert.equal(u.getState().status, "read_only");
    await u.downloadUpdate();
    assert.equal(dlCalls, 0);
  }
});

test("createUpdatePillController shows OS-appropriate read_only copy on Linux and Windows", () => {
  for (const [os, expected] of [
    ["macos", "Move to Applications to update"],
    ["linux", "Update available — open release"],
    ["windows", "Download update to install"],
  ]) {
    const dom = createFakeDom();
    let listener = null;
    const fakeUpdater = {
      state: { status: "read_only", releaseUrl: "https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.2.0" },
      getState() { return { ...this.state }; },
      subscribe(fn) { listener = fn; return () => { listener = null; }; },
    };
    const ctrl = createUpdatePillController({ document: dom.document, updater: fakeUpdater, os });
    ctrl.init();
    const pill = dom.document.getElementById("bloodhound-update-pill");
    const btn = pill.children.find((c) => c.className === "bloodhound-update-btn");
    assert.equal(btn.textContent, expected);
    ctrl.destroy();
  }
});

function createFakeDom() {
  const byId = new Map();
  function makeEl(tag, id = "") {
    const listeners = new Map();
    const attrs = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: "",
      textContent: "",
      value: "",
      hidden: false,
      style: {},
      children: [],
      parentNode: null,
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === "id") {
          el.id = String(v);
          byId.set(el.id, el);
        }
        if (k === "hidden") {
          el.hidden = true;
        }
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === "hidden") {
          el.hidden = false;
        }
      },
      appendChild(child) {
        child.parentNode = el;
        el.children.push(child);
        if (child.id) {
          byId.set(child.id, child);
        }
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = el;
        const idx = el.children.indexOf(ref);
        if (idx >= 0) {
          el.children.splice(idx, 0, child);
        } else {
          el.children.push(child);
        }
        if (child.id) {
          byId.set(child.id, child);
        }
        return child;
      },
      replaceChildren(...nodes) {
        el.children = [];
        for (const n of nodes) {
          el.appendChild(n);
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) {
          listeners.set(type, []);
        }
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type) ?? [];
        listeners.set(type, list.filter((f) => f !== fn));
      },
      click() {
        for (const fn of listeners.get("click") ?? []) {
          fn({ type: "click", target: el, stopPropagation() {} });
        }
      },
      remove() {
        if (el.parentNode) {
          el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
        }
        if (el.id) {
          byId.delete(el.id);
        }
      },
    };
    if (id) {
      byId.set(id, el);
    }
    return el;
  }

  const sidebar = makeEl("aside", "bloodhound-sidebar");
  const ws = makeEl("nav", "bloodhound-workspace-switcher");
  sidebar.appendChild(ws);
  const qs = makeEl("div", "bloodhound-quick-switcher");
  const qsInput = makeEl("input", "bloodhound-quick-switcher-input");
  const qsResults = makeEl("div", "bloodhound-quick-switcher-results");
  qs.appendChild(qsInput);
  qs.appendChild(qsResults);

  return {
    sidebar,
    ws,
    qsInput,
    qsResults,
    document: {
      getElementById: (id) => byId.get(id) ?? null,
      createElement: (tag) => makeEl(tag),
    },
  };
}

test("createUpdatePillController renders all updater states and wires actions", async () => {
  const dom = createFakeDom();
  let listener = null;
  const calls = [];
  const openedUrls = [];
  let timerFn = null;
  const fakeUpdater = {
    state: { status: "idle", currentVersion: "0.1.0", availableVersion: "", releaseUrl: "", progress: 0, error: "" },
    getState() {
      return { ...this.state };
    },
    subscribe(fn) {
      listener = fn;
      return () => {
        listener = null;
      };
    },
    emit(patch) {
      this.state = { ...this.state, ...patch };
      listener?.(this.getState());
    },
    downloadUpdate() {
      calls.push("download");
    },
    dismissUpdate() {
      calls.push("dismiss");
    },
    applyUpdateAndRestart() {
      calls.push("apply");
    },
    checkForUpdates(opts) {
      calls.push(`check:${Boolean(opts?.force)}`);
    },
  };

  const pillCtrl = createUpdatePillController({
    document: dom.document,
    updater: fakeUpdater,
    onOpenUrl: (u) => openedUrls.push(u),
    setTimeoutFn: (fn) => {
      timerFn = fn;
      return 1;
    },
    clearTimeoutFn: () => {
      timerFn = null;
    },
  });
  pillCtrl.init();

  const pill = dom.document.getElementById("bloodhound-update-pill");
  assert.ok(pill);
  assert.equal(pill.hidden, true);
  assert.equal(dom.sidebar.children[0], pill);

  // available
  fakeUpdater.emit({ status: "available", availableVersion: "0.2.0" });
  assert.equal(pill.hidden, false);
  assert.equal(pill.getAttribute("data-status"), "available");
  const primaryBtn = pill.children.find((c) => c.className === "bloodhound-update-btn");
  const dismissBtn = pill.children.find((c) => c.className === "bloodhound-update-dismiss");
  assert.equal(primaryBtn.textContent, "Update v0.2.0");
  primaryBtn.click();
  dismissBtn.click();
  assert.deepEqual(calls.slice(0, 2), ["download", "dismiss"]);

  // downloading
  fakeUpdater.emit({ status: "downloading", progress: 50 });
  const dlBtn = pill.children.find((c) => c.className === "bloodhound-update-btn");
  const bar = pill.children.find((c) => c.className === "bloodhound-update-progress");
  assert.equal(dlBtn.textContent, "Updating… 50%");
  assert.equal(bar.style.width, "50%");

  // ready
  fakeUpdater.emit({ status: "ready", progress: 100 });
  const readyBtn = pill.children.find((c) => c.className === "bloodhound-update-btn");
  assert.equal(readyBtn.textContent, "Restart to update");
  readyBtn.click();
  assert.equal(calls.at(-1), "apply");

  // read_only
  fakeUpdater.emit({
    status: "read_only",
    releaseUrl: "https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.2.0",
  });
  const roBtn = pill.children.find((c) => c.className === "bloodhound-update-btn");
  assert.equal(roBtn.textContent, "Move to Applications to update");
  roBtn.click();
  assert.deepEqual(openedUrls, ["https://github.com/Siebe-Uy/bloodhound/releases/tag/v0.2.0"]);

  // error
  fakeUpdater.emit({ status: "error", error: "network" });
  const errBtn = pill.children.find((c) => c.className === "bloodhound-update-btn");
  assert.equal(errBtn.textContent, "Update failed — Retry");
  errBtn.click();
  assert.equal(calls.at(-1), "check:true");

  // manual up_to_date toast auto-hides
  pillCtrl.notifyManualCheck();
  fakeUpdater.emit({ status: "up_to_date", currentVersion: "0.1.0" });
  assert.equal(pill.hidden, false);
  assert.equal(pill.children[0].textContent, "Up to date (v0.1.0)");
  assert.equal(typeof timerFn, "function");
  timerFn();
  assert.equal(pill.hidden, true);

  pillCtrl.destroy();
});

test("quick-switcher surfaces 'Check for Bloodhound updates' action when querying update", () => {
  const dom = createFakeDom();
  let checked = false;
  const ctrl = createSidebarController({
    document: dom.document,
    bridge: { search: () => [] },
    onCheckUpdates: () => {
      checked = true;
    },
  });
  ctrl.init();
  ctrl.openQuickSwitcher("switch");
  dom.qsInput.value = "update";
  ctrl.refreshSearch?.();
  // Trigger input event or activate
  const activated = ctrl.activateSelectedResult();
  assert.equal(activated?.kind, "action");
  assert.equal(activated?.id_or_key, "check-updates");
  assert.equal(checked, true);
  ctrl.destroy();
});
