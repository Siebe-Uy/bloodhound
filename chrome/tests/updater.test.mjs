import test from "node:test";
import assert from "node:assert/strict";

import {
  UPDATER_PREFS,
  parseSemver,
  isNewerVersion,
  parseSha256Sums,
  selectReleaseAssets,
  createBloodhoundUpdater,
} from "../modules/BloodhoundUpdater.sys.mjs";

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

  // Forced check sends If-None-Match and handles 304 cleanly
  await updater.checkForUpdates({ force: true });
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
