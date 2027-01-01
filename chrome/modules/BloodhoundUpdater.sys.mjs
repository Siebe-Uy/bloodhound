// Privileged GitHub Releases self-updater for Bloodhound (macOS arm64).
// Safe to import in both Firefox chrome and Node test runners (no top-level Gecko globals).

export const UPDATER_PREFS = Object.freeze({
  APP_VERSION: "bloodhound.app.version",
  ENABLED: "bloodhound.updater.enabled",
  REPO: "bloodhound.updater.repo",
  CHECK_INTERVAL_MS: "bloodhound.updater.checkIntervalMs",
  ETAG: "bloodhound.updater.etag",
  LAST_CHECK_MS: "bloodhound.updater.lastCheckMs",
  SKIPPED_VERSION: "bloodhound.updater.skippedVersion",
});

const DEFAULT_REPO = "Siebe-Uy/bloodhound";
const DEFAULT_CHECK_INTERVAL_MS = 43_200_000; // 12 hours
const HEX64_RE = /^[0-9a-f]{64}$/i;

export function parseSemver(raw) {
  const value = String(raw ?? "").trim().replace(/^v/i, "");
  if (!value || value.includes("-")) {
    return null;
  }
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  return { major, minor, patch, normalized: `${major}.${minor}.${patch}` };
}

export function isNewerVersion(current, candidate) {
  const cur = parseSemver(current);
  const cand = parseSemver(candidate);
  if (!cur || !cand) {
    return false;
  }
  if (cand.major !== cur.major) {
    return cand.major > cur.major;
  }
  if (cand.minor !== cur.minor) {
    return cand.minor > cur.minor;
  }
  return cand.patch > cur.patch;
}

export function parseSha256Sums(text, filename) {
  if (!text || !filename) {
    return null;
  }
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match) {
      continue;
    }
    const digest = match[1].toLowerCase();
    const name = match[2].trim();
    if (name === filename && HEX64_RE.test(digest)) {
      return digest;
    }
  }
  return null;
}

export function resolvePlatformInfo(deps = {}) {
  const rawOs = deps.os ?? globalThis.Services?.appinfo?.OS ?? "Darwin";
  const rawAbi = String(deps.abi ?? globalThis.Services?.appinfo?.XPCOMABI ?? "aarch64-gcc3").toLowerCase();
  const os = rawOs === "Linux" ? "linux" : rawOs === "WINNT" ? "windows" : "macos";
  const arch = rawAbi.startsWith("aarch64") || rawAbi.startsWith("arm64") ? "arm64" : "x86_64";
  const appImagePath =
    os === "linux"
      ? String(deps.appImagePath ?? globalThis.Services?.env?.get?.("APPIMAGE") ?? "").trim()
      : "";
  const format =
    os === "windows" ? "zip" : os === "linux" && appImagePath ? "AppImage" : "tar.gz";
  return { os, arch, format, appImagePath };
}

export function selectReleaseAssets(release, version, platform = null) {
  const p = platform ?? { os: "macos", arch: "arm64", format: "tar.gz" };
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const archiveName = `Bloodhound-${version}-${p.os}-${p.arch}.${p.format}`;
  const archive = assets.find((a) => a?.name === archiveName);
  const checksums = assets.find((a) => a?.name === "SHA256SUMS.txt");
  const archiveUrl = String(archive?.browser_download_url ?? "");
  const checksumsUrl = String(checksums?.browser_download_url ?? "");
  if (!archiveUrl.startsWith("https://") || !checksumsUrl.startsWith("https://")) {
    return null;
  }
  return { archiveName, archiveUrl, checksumsUrl };
}

function defaultPrefsAdapter() {
  const prefs = globalThis.Services?.prefs;
  return {
    getString(key, fallback = "") {
      try {
        return prefs?.getStringPref?.(key, fallback) ?? fallback;
      } catch {
        return fallback;
      }
    },
    setString(key, val) {
      try {
        prefs?.setStringPref?.(key, String(val));
      } catch {
        // Ignore preference write errors.
      }
    },
    getBool(key, fallback = false) {
      try {
        return prefs?.getBoolPref?.(key, fallback) ?? fallback;
      } catch {
        return fallback;
      }
    },
    setBool(key, val) {
      try {
        prefs?.setBoolPref?.(key, Boolean(val));
      } catch {
        // Ignore preference write errors.
      }
    },
    getInt(key, fallback = 0) {
      try {
        return prefs?.getIntPref?.(key, fallback) ?? fallback;
      } catch {
        return fallback;
      }
    },
    setInt(key, val) {
      try {
        prefs?.setIntPref?.(key, Number(val));
      } catch {
        // Ignore preference write errors.
      }
    },
  };
}

function defaultResolveCurrentAppBundle(platform) {
  const Services = globalThis.Services;
  const Ci = globalThis.Ci;
  const Cc = globalThis.Cc;
  if (!Services?.dirsvc || !Ci?.nsIFile) {
    return { appPath: "", writable: false, reason: "unavailable" };
  }
  if (platform.os === "linux" && platform.format === "AppImage" && platform.appImagePath) {
    const aiFile = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    aiFile.initWithPath(platform.appImagePath);
    const writable = Boolean(aiFile.parent?.isWritable?.());
    return {
      appPath: aiFile.path,
      writable,
      reason: writable ? "ok" : "parent_not_writable",
    };
  }

  let file = Services.dirsvc.get("XREExeF", Ci.nsIFile);
  if (platform.os === "macos") {
    while (file && !file.leafName.endsWith(".app")) {
      file = file.parent;
    }
    if (!file || !file.leafName.endsWith(".app")) {
      return { appPath: "", writable: false, reason: "not_in_app_bundle" };
    }
    const appPath = file.path;
    if (appPath.startsWith("/Volumes/") || appPath.includes("/AppTranslocation/")) {
      return { appPath, writable: false, reason: "read_only_volume" };
    }
    const parentWritable = Boolean(file.parent?.isWritable?.());
    return {
      appPath,
      writable: parentWritable,
      reason: parentWritable ? "ok" : "parent_not_writable",
    };
  }

  // Linux portable directory or Windows install directory
  const installDir = file?.parent;
  if (!installDir) {
    return { appPath: "", writable: false, reason: "not_in_install_dir" };
  }
  const appPath = installDir.path;
  let writable = false;
  if (platform.os === "windows") {
    // nsLocalFileWin::IsWritable only checks FILE_ATTRIBUTE_READONLY, not NTFS DACLs.
    // Perform an actual create/delete probe in the parent directory so Program Files is caught.
    try {
      const probe = installDir.parent.clone();
      probe.append(`.bloodhound-write-probe-${Date.now()}`);
      probe.create(Ci.nsIFile.NORMAL_FILE_TYPE, 0o600);
      probe.remove(false);
      writable = true;
    } catch {
      writable = false;
    }
  } else {
    writable = Boolean(installDir.isWritable?.() && installDir.parent?.isWritable?.());
  }
  return {
    appPath,
    writable,
    reason: writable ? "ok" : "parent_not_writable",
  };
}

function defaultGetCacheDir(platform) {
  const Services = globalThis.Services;
  const Ci = globalThis.Ci;
  if (platform.os === "windows") {
    const localAppData =
      Services?.env?.get?.("LOCALAPPDATA") ||
      Services?.dirsvc?.get?.("LocalAppData", Ci?.nsIFile)?.path ||
      "C:\\Temp";
    return `${localAppData}\\Bloodhound\\updates`;
  }
  if (platform.os === "linux") {
    const xdgCache = Services?.env?.get?.("XDG_CACHE_HOME");
    if (xdgCache) {
      return `${xdgCache}/bloodhound/updates`;
    }
    const home = Services?.dirsvc?.get?.("Home", Ci?.nsIFile)?.path ?? "/tmp";
    return `${home}/.cache/bloodhound/updates`;
  }
  const home = Services?.dirsvc?.get?.("Home", Ci?.nsIFile)?.path ?? "/tmp";
  return `${home}/Library/Caches/Bloodhound/updates`;
}

async function defaultMakeDir(dirPath) {
  await globalThis.IOUtils.makeDirectory(dirPath, {
    createAncestors: true,
    ignoreExisting: true,
  });
}

async function defaultPathExists(filePath) {
  return Boolean(await globalThis.IOUtils.exists(filePath));
}

async function defaultRemoveTree(dirPath) {
  try {
    await globalThis.IOUtils.remove(dirPath, { recursive: true, ignoreAbsent: true });
  } catch {
    // Ignore cleanup errors.
  }
}

function binaryStringToHex(binStr) {
  let out = "";
  for (let i = 0; i < binStr.length; i++) {
    out += binStr.charCodeAt(i).toString(16).padStart(2, "0");
  }
  return out;
}

async function defaultDownloadAndHashFile(url, destPath, onProgress) {
  const Cc = globalThis.Cc;
  const Ci = globalThis.Ci;
  const resp = await globalThis.fetch(url);
  if (!resp.ok || !resp.body) {
    throw new Error(`download failed (${resp.status})`);
  }
  const totalBytes = Number(resp.headers?.get?.("content-length") ?? 0);
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
  hash.init(Ci.nsICryptoHash.SHA256);

  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(destPath);
  const outStream = Cc["@mozilla.org/network/file-output-stream;1"].createInstance(
    Ci.nsIFileOutputStream
  );
  // PR_WRONLY (0x02) | PR_CREATE_FILE (0x08) | PR_TRUNCATE (0x20)
  outStream.init(file, 0x02 | 0x08 | 0x20, 0o644, 0);

  const binStream = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(
    Ci.nsIBinaryOutputStream
  );
  binStream.setOutputStream(outStream);

  let received = 0;
  let lastPercent = -1;
  const reader = resp.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value && value.length > 0) {
        hash.update(value, value.length);
        binStream.writeByteArray(value);
        received += value.length;
        if (totalBytes > 0) {
          const pct = Math.min(100, Math.floor((received / totalBytes) * 100));
          if (pct !== lastPercent) {
            lastPercent = pct;
            onProgress(pct);
          }
        }
      }
    }
  } finally {
    binStream.close();
    outStream.close();
  }
  onProgress(100);
  return binaryStringToHex(hash.finish(false));
}

async function defaultExtractArchive(archivePath, stagingDir, platform) {
  const { Subprocess } = globalThis.ChromeUtils.importESModule(
    "resource://gre/modules/Subprocess.sys.mjs"
  );
  const proc =
    platform.os === "windows"
      ? await Subprocess.call({
          command: "powershell.exe",
          arguments: [
            "-NoProfile",
            "-Command",
            `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${stagingDir.replace(/'/g, "''")}' -Force`,
          ],
        })
      : await Subprocess.call({
          command: "/usr/bin/tar",
          arguments: ["-xzf", archivePath, "-C", stagingDir],
        });
  const result = await proc.wait();
  if (result.exitCode !== 0) {
    throw new Error(`archive extract failed with exit code ${result.exitCode}`);
  }
}

function defaultGetPid() {
  return Number(globalThis.Services?.appinfo?.processID ?? 0);
}

async function defaultSpawnSwapHelper({ pid, targetApp, stagedApp, stagingDir, platform, mode }) {
  const Cc = globalThis.Cc;
  const Ci = globalThis.Ci;

  if (platform.os === "windows") {
    const srcScript = `${targetApp}\\bloodhound-apply-update.ps1`;
    const tmpDir = globalThis.Services?.env?.get?.("TEMP") || stagingDir;
    const tmpScript = `${tmpDir}\\bloodhound-apply-update-${pid}.ps1`;
    const bytes = await globalThis.IOUtils.read(srcScript);
    await globalThis.IOUtils.write(tmpScript, bytes);

    const psFile = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    psFile.initWithPath("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    const proc = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    proc.init(psFile);
    const args = [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      tmpScript,
      "-ParentPid",
      String(pid),
      "-TargetDir",
      targetApp,
      "-StagedDir",
      stagedApp,
      "-StagingRoot",
      stagingDir,
    ];
    proc.runwAsync(args, args.length);
    return;
  }

  const isLinux = platform.os === "linux";
  const srcScript = isLinux
    ? `${globalThis.Services.dirsvc.get("XREExeF", Ci.nsIFile).parent.path}/bloodhound-apply-update-linux.sh`
    : `${targetApp}/Contents/Resources/bloodhound-apply-update.sh`;
  const cacheBase = defaultGetCacheDir(platform);
  await defaultMakeDir(cacheBase);
  const tmpScript = `${cacheBase}/bloodhound-apply-update-${pid}.sh`;
  const bytes = await globalThis.IOUtils.read(srcScript);
  await globalThis.IOUtils.write(tmpScript, bytes);
  await globalThis.IOUtils.setPermissions(tmpScript, 0o700);

  const shFile = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  shFile.initWithPath("/bin/sh");
  const proc = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
  proc.init(shFile);
  if (isLinux) {
    const modeFlag = mode === "appimage" ? "--appimage" : "--dir";
    const cmd = 'nohup /bin/sh "$1" "$2" "$3" "$4" "$5" "$6" >/dev/null 2>&1 &';
    const args = ["-c", cmd, "_", tmpScript, modeFlag, String(pid), targetApp, stagedApp, stagingDir];
    proc.runwAsync(args, args.length);
  } else {
    const cmd = 'nohup /bin/sh "$1" "$2" "$3" "$4" "$5" >/dev/null 2>&1 &';
    const args = ["-c", cmd, "_", tmpScript, String(pid), targetApp, stagedApp, stagingDir];
    proc.runwAsync(args, args.length);
  }
}

function defaultQuitApp() {
  const Services = globalThis.Services;
  const Ci = globalThis.Ci;
  Services?.startup?.quit?.(Ci.nsIAppStartup.eAttemptQuit);
}

function getHeaderCaseInsensitive(headers, name) {
  if (!headers) {
    return "";
  }
  if (typeof headers.get === "function") {
    return headers.get(name) ?? headers.get(name.toLowerCase()) ?? "";
  }
  return headers[name] ?? headers[name.toLowerCase()] ?? "";
}

export function createBloodhoundUpdater(deps = {}) {
  const platform = deps.platform ?? resolvePlatformInfo();
  const prefs = deps.prefs ?? defaultPrefsAdapter();
  const fetchFn = deps.fetchFn ?? ((url, init) => globalThis.fetch(url, init));
  const now = deps.now ?? (() => Date.now());
  const resolveCurrentAppBundle =
    deps.resolveCurrentAppBundle ?? (() => defaultResolveCurrentAppBundle(platform));
  const getCacheDir = deps.getCacheDir ?? (() => defaultGetCacheDir(platform));
  const makeDir = deps.makeDir ?? defaultMakeDir;
  const downloadAndHashFile = deps.downloadAndHashFile ?? defaultDownloadAndHashFile;
  const extractArchive =
    deps.extractArchive ?? ((archivePath, stagingDir) => defaultExtractArchive(archivePath, stagingDir, platform));
  const pathExists = deps.pathExists ?? defaultPathExists;
  const removeTree = deps.removeTree ?? defaultRemoveTree;
  const getPid = deps.getPid ?? defaultGetPid;
  const spawnSwapHelper = deps.spawnSwapHelper ?? defaultSpawnSwapHelper;
  const quitApp = deps.quitApp ?? defaultQuitApp;
  const setIntervalFn =
    deps.setIntervalFn ?? ((fn, ms) => globalThis.setInterval?.(fn, ms));
  const clearIntervalFn =
    deps.clearIntervalFn ?? ((id) => globalThis.clearInterval?.(id));

  let state = {
    status: "idle",
    currentVersion: prefs.getString(UPDATER_PREFS.APP_VERSION, "0.1.0"),
    availableVersion: "",
    releaseUrl: "",
    progress: 0,
    error: "",
    stagedAppPath: "",
    stagingDir: "",
  };

  let pendingAssets = null;
  let currentAppPath = "";
  let hasInMemoryCheck = false;
  let timerId = null;
  const listeners = new Set();

  function emit(patch) {
    state = { ...state, ...patch };
    for (const fn of listeners) {
      try {
        fn({ ...state });
      } catch {
        // Isolate subscriber errors.
      }
    }
  }

  function getState() {
    return { ...state };
  }

  function subscribe(fn) {
    if (typeof fn !== "function") {
      return () => {};
    }
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  async function checkForUpdates({ force = false } = {}) {
    if (!force && !prefs.getBool(UPDATER_PREFS.ENABLED, true)) {
      return getState();
    }
    if (state.status === "downloading" || state.status === "ready") {
      return getState();
    }

    const currentTime = now();
    const lastCheck = Number(prefs.getString(UPDATER_PREFS.LAST_CHECK_MS, "0")) || 0;
    const interval =
      prefs.getInt(UPDATER_PREFS.CHECK_INTERVAL_MS, DEFAULT_CHECK_INTERVAL_MS) ||
      DEFAULT_CHECK_INTERVAL_MS;
    if (!force && lastCheck > 0 && currentTime - lastCheck < interval) {
      return getState();
    }

    const currentVersion = prefs.getString(UPDATER_PREFS.APP_VERSION, "0.1.0");
    const repo = prefs.getString(UPDATER_PREFS.REPO, DEFAULT_REPO).trim() || DEFAULT_REPO;
    const url = `https://api.github.com/repos/${repo}/releases/latest`;
    const headers = {
      Accept: "application/vnd.github+json",
      "User-Agent": `Bloodhound/${currentVersion}`,
    };
    const cachedEtag = prefs.getString(UPDATER_PREFS.ETAG, "");
    if (!force && hasInMemoryCheck && cachedEtag) {
      headers["If-None-Match"] = cachedEtag;
    }

    if (force) {
      emit({ status: "checking", currentVersion, error: "" });
    }

    try {
      const resp = await fetchFn(url, { headers });
      if (resp.status === 304) {
        prefs.setString(UPDATER_PREFS.LAST_CHECK_MS, String(currentTime));
        let nextStatus = "up_to_date";
        if (state.availableVersion && isNewerVersion(currentVersion, state.availableVersion)) {
          const bundle = resolveCurrentAppBundle();
          nextStatus = bundle.writable ? "available" : "read_only";
        }
        emit({
          status: nextStatus,
          currentVersion,
          error: "",
        });
        return getState();
      }
      if (!resp.ok) {
        throw new Error(`GitHub API returned ${resp.status}`);
      }

      const newEtag = getHeaderCaseInsensitive(resp.headers, "etag");
      if (newEtag) {
        prefs.setString(UPDATER_PREFS.ETAG, newEtag);
      }
      prefs.setString(UPDATER_PREFS.LAST_CHECK_MS, String(currentTime));
      hasInMemoryCheck = true;

      const release = await resp.json();
      if (!release || release.draft || release.prerelease) {
        emit({ status: "up_to_date", currentVersion, availableVersion: "", error: "" });
        return getState();
      }

      const parsed = parseSemver(release.tag_name);
      if (!parsed || !isNewerVersion(currentVersion, parsed.normalized)) {
        emit({ status: "up_to_date", currentVersion, availableVersion: "", error: "" });
        return getState();
      }

      const assets = selectReleaseAssets(release, parsed.normalized, platform);
      if (!assets) {
        emit({ status: "up_to_date", currentVersion, availableVersion: "", error: "" });
        return getState();
      }

      const skipped = prefs.getString(UPDATER_PREFS.SKIPPED_VERSION, "");
      if (!force && skipped === parsed.normalized) {
        emit({ status: "idle", currentVersion, availableVersion: "", error: "" });
        return getState();
      }

      const bundle = resolveCurrentAppBundle();
      currentAppPath = bundle.appPath || "";
      const fallbackUrl = `https://github.com/${repo}/releases/latest`;
      const rawHtmlUrl = typeof release.html_url === "string" ? release.html_url : "";
      const releaseUrl = rawHtmlUrl.startsWith("https://") ? rawHtmlUrl : fallbackUrl;

      if (!bundle.writable) {
        pendingAssets = null;
        emit({
          status: "read_only",
          currentVersion,
          availableVersion: parsed.normalized,
          releaseUrl,
          error: "",
        });
        return getState();
      }

      pendingAssets = assets;

      emit({
        status: "available",
        currentVersion,
        availableVersion: parsed.normalized,
        releaseUrl,
        error: "",
      });
      return getState();
    } catch (err) {
      if (force) {
        emit({
          status: "error",
          currentVersion,
          error: err?.message ?? String(err),
        });
      }
      return getState();
    }
  }

  async function downloadUpdate() {
    if (
      state.status === "downloading" ||
      state.status === "ready" ||
      state.status === "read_only"
    ) {
      return getState();
    }
    if (!pendingAssets || !state.availableVersion) {
      emit({ status: "error", error: "No update available to download" });
      return getState();
    }

    const version = state.availableVersion;
    const sep = platform.os === "windows" ? "\\" : "/";
    const stagingDir = `${getCacheDir()}${sep}${version}`;
    const archivePath = `${stagingDir}${sep}${pendingAssets.archiveName}`;
    const stagedAppPath =
      platform.format === "AppImage"
        ? archivePath
        : platform.os === "macos"
          ? `${stagingDir}/Bloodhound.app`
          : platform.os === "linux"
            ? `${stagingDir}/bloodhound`
            : `${stagingDir}\\Bloodhound`;

    emit({ status: "downloading", progress: 0, error: "" });
    try {
      const sumsResp = await fetchFn(pendingAssets.checksumsUrl);
      if (!sumsResp.ok) {
        throw new Error(`Failed to fetch SHA256SUMS.txt (${sumsResp.status})`);
      }
      const sumsText = await sumsResp.text();
      const expectedSha = parseSha256Sums(sumsText, pendingAssets.archiveName);
      if (!expectedSha) {
        throw new Error(`SHA-256 entry missing for ${pendingAssets.archiveName}`);
      }

      if (await pathExists(stagingDir)) {
        await removeTree(stagingDir);
      }
      await makeDir(stagingDir);

      const actualSha = String(
        await downloadAndHashFile(pendingAssets.archiveUrl, archivePath, (pct) => {
          emit({ status: "downloading", progress: pct });
        })
      ).toLowerCase();

      if (actualSha !== expectedSha) {
        throw new Error(`SHA-256 mismatch: expected ${expectedSha}, got ${actualSha}`);
      }

      if (platform.format !== "AppImage") {
        await extractArchive(archivePath, stagingDir);
      }
      let validBundle = false;
      if (platform.format === "AppImage") {
        validBundle = await pathExists(stagedAppPath);
      } else if (platform.os === "macos") {
        validBundle = await pathExists(`${stagedAppPath}/Contents/MacOS`);
      } else if (platform.os === "linux") {
        validBundle =
          (await pathExists(`${stagedAppPath}/bloodhound`)) ||
          (await pathExists(`${stagedAppPath}/firefox`));
      } else {
        validBundle =
          (await pathExists(`${stagedAppPath}\\bloodhound.exe`)) ||
          (await pathExists(`${stagedAppPath}\\firefox.exe`));
      }
      if (!validBundle) {
        throw new Error(`Staged update bundle missing expected executable in: ${stagedAppPath}`);
      }

      emit({
        status: "ready",
        progress: 100,
        stagedAppPath,
        stagingDir,
        error: "",
      });
      return getState();
    } catch (err) {
      await removeTree(stagingDir);
      emit({
        status: "error",
        progress: 0,
        stagedAppPath: "",
        stagingDir: "",
        error: err?.message ?? String(err),
      });
      return getState();
    }
  }

  async function applyUpdateAndRestart() {
    if (state.status !== "ready" || !state.stagedAppPath || !currentAppPath) {
      return false;
    }
    try {
      const pid = getPid();
      if (!Number.isInteger(pid) || pid <= 1) {
        emit({ status: "error", error: `Invalid process ID for update swap: ${pid}` });
        return false;
      }
      await spawnSwapHelper({
        pid,
        targetApp: currentAppPath,
        stagedApp: state.stagedAppPath,
        stagingDir: state.stagingDir,
        platform,
        mode: platform.format === "AppImage" ? "appimage" : "dir",
      });
      quitApp();
      return true;
    } catch (err) {
      emit({ status: "error", error: err?.message ?? String(err) });
      return false;
    }
  }

  function dismissUpdate() {
    if (state.availableVersion) {
      prefs.setString(UPDATER_PREFS.SKIPPED_VERSION, state.availableVersion);
    }
    pendingAssets = null;
    hasInMemoryCheck = false;
    emit({ status: "idle", availableVersion: "", error: "" });
  }

  function start() {
    if (timerId !== null) {
      return;
    }
    checkForUpdates({ force: false });
    const interval =
      prefs.getInt(UPDATER_PREFS.CHECK_INTERVAL_MS, DEFAULT_CHECK_INTERVAL_MS) ||
      DEFAULT_CHECK_INTERVAL_MS;
    timerId = setIntervalFn(() => {
      checkForUpdates({ force: false });
    }, interval);
  }

  function stop() {
    if (timerId !== null) {
      clearIntervalFn(timerId);
      timerId = null;
    }
  }

  return {
    getState,
    subscribe,
    checkForUpdates,
    downloadUpdate,
    applyUpdateAndRestart,
    dismissUpdate,
    start,
    stop,
  };
}

let sharedUpdater = null;

export function getSharedBloodhoundUpdater(deps = {}) {
  if (!sharedUpdater) {
    sharedUpdater = createBloodhoundUpdater(deps);
  }
  return sharedUpdater;
}
