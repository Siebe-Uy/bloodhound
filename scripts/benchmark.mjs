#!/usr/bin/env node
/**
 * Bloodhound vs Firefox vs Zen — Reproducible Browser Benchmark Suite (macOS)
 *
 * Measures startup latency (cold & warm), multi-process memory footprint (1-tab
 * idle & multi-tab load), idle CPU overhead, in-page DOM/JS render throughput,
 * and on-disk bundle size using a local deterministic HTTP server and isolated
 * temporary profiles.
 *
 * Usage:
 *   node scripts/benchmark.mjs [options]
 *
 * Options:
 *   --runs <n>            Iterations for cold/warm startup & render (default: 3)
 *   --tabs <n>            Tab count for multi-tab memory test (default: 10)
 *   --settle <sec>        Seconds to wait before sampling RAM/CPU (default: 5)
 *   --browsers <list>     Comma-separated subset: bloodhound,firefox,zen
 *   --bloodhound <path>   Override Bloodhound executable or .app path
 *   --firefox <path>      Override Firefox executable or .app path
 *   --zen <path>          Override Zen executable or .app path
 *   --markdown <path>     Write a docs-ready Markdown report to <path>
 *   --json <path>         Write raw JSON results to <path>
 *   --quick               Fast smoke preset (--runs 1 --tabs 5 --settle 3)
 *   --help                Show this help message
 */

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

// Track active children & temp dirs for guaranteed cleanup on SIGINT/SIGTERM
const activeProcesses = new Set();
const activeTempDirs = new Set();

function parseArgs(argv) {
  const opts = {
    runs: 3,
    tabs: 10,
    settleSec: 5,
    browsers: ["bloodhound", "firefox", "zen"],
    paths: {},
    markdownPath: null,
    jsonPath: null,
    direct: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--help":
      case "-h":
        opts.help = true;
        break;
      case "--quick":
        opts.runs = 1;
        opts.tabs = 5;
        opts.settleSec = 3;
        break;
      case "--runs":
        opts.runs = Math.max(1, Number.parseInt(argv[++i], 10) || 3);
        break;
      case "--tabs":
        opts.tabs = Math.max(2, Number.parseInt(argv[++i], 10) || 10);
        break;
      case "--settle":
        opts.settleSec = Math.max(1, Number.parseInt(argv[++i], 10) || 5);
        break;
      case "--browsers":
        opts.browsers = (argv[++i] || "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        break;
      case "--bloodhound":
        opts.paths.bloodhound = argv[++i];
        break;
      case "--firefox":
        opts.paths.firefox = argv[++i];
        break;
      case "--zen":
        opts.paths.zen = argv[++i];
        break;
      case "--markdown":
        opts.markdownPath = argv[++i];
        break;
      case "--json":
        opts.jsonPath = argv[++i];
        break;
      case "--direct":
        opts.direct = true;
        break;
      default:
        console.error(`Unknown argument: ${arg}`);
        process.exit(1);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Bloodhound vs Firefox vs Zen Benchmark Suite

Usage:
  node scripts/benchmark.mjs [options]

Options:
  --runs <n>            Iterations for cold/warm startup & render (default: 3)
  --tabs <n>            Tab count for multi-tab memory test (default: 10)
  --settle <sec>        Seconds to wait before sampling RAM/CPU (default: 5)
  --browsers <list>     Comma-separated subset: bloodhound,firefox,zen
  --bloodhound <path>   Override Bloodhound executable or .app path
  --firefox <path>      Override Firefox executable or .app path
  --zen <path>          Override Zen executable or .app path
  --markdown <path>     Write a docs-ready Markdown report to <path>
  --json <path>         Write raw JSON results to <path>
  --quick               Fast smoke preset (--runs 1 --tabs 5 --settle 3)
  --help                Show this help message
`);
}

function resolveExecutable(inputPath, candidateBinNames) {
  if (!inputPath) return null;
  const resolved = path.resolve(inputPath);
  if (!fs.existsSync(resolved)) return null;
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    // Walk up to find enclosing .app bundle if any
    const appMatch = resolved.match(/^(.*?\.app)\//);
    return {
      executable: resolved,
      appBundle: appMatch ? appMatch[1] : null,
    };
  }
  if (stat.isDirectory() && resolved.endsWith(".app")) {
    for (const bin of candidateBinNames) {
      const candidate = path.join(resolved, "Contents", "MacOS", bin);
      if (fs.existsSync(candidate)) {
        return { executable: candidate, appBundle: resolved };
      }
    }
  }
  return null;
}

function discoverBrowsers(opts) {
  const specs = {
    bloodhound: {
      id: "bloodhound",
      name: "Bloodhound",
      binNames: ["firefox", "bloodhound"],
      defaults: [
        path.join(REPO_ROOT, "vendor/firefox/objdir-release/dist/bloodhound/Bloodhound.app"),
        path.join(REPO_ROOT, "vendor/firefox/objdir-release/dist/Bloodhound.app"),
        path.join(REPO_ROOT, "vendor/firefox/objdir-artifact/dist/Bloodhound.app"),
        path.join(REPO_ROOT, "vendor/firefox/objdir-artifact/dist/Nightly.app"),
        "/Applications/Bloodhound.app",
      ],
    },
    firefox: {
      id: "firefox",
      name: "Firefox",
      binNames: ["firefox"],
      defaults: ["/Applications/Firefox.app"],
    },
    zen: {
      id: "zen",
      name: "Zen",
      binNames: ["zen", "firefox"],
      defaults: ["/Applications/Zen.app"],
    },
  };

  const found = [];
  for (const id of opts.browsers) {
    const spec = specs[id];
    if (!spec) {
      console.warn(`Warning: unknown browser "${id}", skipping.`);
      continue;
    }
    const candidates = opts.paths[id] ? [opts.paths[id]] : spec.defaults;
    let resolved = null;
    for (const candidate of candidates) {
      resolved = resolveExecutable(candidate, spec.binNames);
      if (resolved) break;
    }
    if (!resolved) {
      console.warn(`Warning: ${spec.name} not found (checked: ${candidates.join(", ")}), skipping.`);
      continue;
    }
    found.push({
      id: spec.id,
      name: spec.name,
      executable: resolved.executable,
      appBundle: resolved.appBundle,
      ...inspectBinary(spec.id, resolved.executable, resolved.appBundle),
    });
  }
  return found;
}

function safeExec(cmd, args) {
  try {
    return execFileSync(cmd, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15000,
    }).trim();
  } catch {
    return "";
  }
}

function inspectBinary(id, executable, appBundle) {
  const versionRaw = safeExec(executable, ["--version"]);
  let version = versionRaw || "unknown";
  if (id === "bloodhound" && version.startsWith("Mozilla Firefox ")) {
    const buildKind = executable.includes("objdir-release")
      ? "release"
      : executable.includes("objdir-artifact")
        ? "artifact-dev"
        : "local";
    version = `Bloodhound (${buildKind}, Gecko ${version.replace("Mozilla Firefox ", "")})`;
  }

  const fileOut = safeExec("file", [executable]);
  let arch = "unknown";
  if (fileOut.includes("universal binary")) {
    arch = "universal (arm64 + x86_64)";
  } else if (fileOut.includes("arm64")) {
    arch = "arm64";
  } else if (fileOut.includes("x86_64")) {
    arch = "x86_64";
  }

  let bundleSizeMB = null;
  if (appBundle && fs.existsSync(appBundle)) {
    const duOut = safeExec("du", ["-sk", appBundle]);
    const kb = Number.parseInt(duOut.split(/\s+/)[0], 10);
    if (Number.isFinite(kb)) {
      bundleSizeMB = kb / 1024;
    }
  }

  return { version, arch, bundleSizeMB };
}

function getSystemInfo() {
  const chip = safeExec("sysctl", ["-n", "machdep.cpu.brand_string"]) || os.cpus()[0]?.model || "unknown";
  const osVer = safeExec("sw_vers", ["-productVersion"]) || os.release();
  const osBuild = safeExec("sw_vers", ["-buildVersion"]) || "";
  const totalRamGB = (os.totalmem() / 1024 ** 3).toFixed(0);
  return {
    os: `macOS ${osVer}${osBuild ? ` (${osBuild})` : ""}`,
    chip,
    arch: os.arch(),
    ramGB: Number(totalRamGB),
    date: new Date().toISOString().slice(0, 10),
  };
}

// ---------------------------------------------------------------------------
// Local Deterministic Benchmark HTTP Server
// ---------------------------------------------------------------------------

function buildStartupHtml(runId) {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Benchmark Startup ${runId}</title></head>
<body style="font-family:system-ui;background:#0d0e11;color:#e5e7eb;padding:32px">
  <h1>Bloodhound Benchmark — Startup (${runId})</h1>
  <p id="status">Measuring...</p>
  <script>
    window.addEventListener("load", () => {
      let sent = false;
      const send = (stage) => {
        if (sent) return;
        sent = true;
        const nav = performance.getEntriesByType("navigation")[0];
        const payload = JSON.stringify({
          runId: ${JSON.stringify(runId)},
          event: "painted",
          stage,
          visibility: document.visibilityState,
          domContentLoadedMs: nav ? nav.domContentLoadedEventEnd : 0,
          loadEventMs: nav ? nav.loadEventEnd : 0,
        });
        navigator.sendBeacon("/beacon", payload);
        document.getElementById("status").textContent = "Painted (" + stage + ")";
      };
      requestAnimationFrame(() => requestAnimationFrame(() => send("raf")));
      setTimeout(() => send("load-fallback"), 300);
    });
  </script>
</body>
</html>`;
}

function buildTabHtml(runId, tabIndex) {
  // Deterministic realistic web-app page: ~600 DOM nodes, CSS grid, SVG, 4MB backing buffer
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Tab ${tabIndex} — ${runId}</title>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; background: #111318; color: #e2e8f0; }
  header { padding: 16px 24px; border-bottom: 1px solid #262934; display: flex; justify-content: space-between; }
  .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; padding: 20px; }
  .card { background: #181b22; border: 1px solid #2a2f3d; border-radius: 8px; padding: 12px; box-shadow: 0 2px 6px rgba(0,0,0,.3); }
  .card h3 { margin: 0 0 6px; font-size: 13px; color: #f8fafc; }
  .card p { margin: 0; font-size: 11px; color: #94a3b8; line-height: 1.4; }
  .bar { height: 6px; border-radius: 3px; background: #dc2626; margin-top: 8px; }
</style>
</head>
<body>
  <header><strong>Benchmark Workspace Tab #${tabIndex}</strong><span>Run ${runId}</span></header>
  <main class="grid" id="grid"></main>
  <script>
    // Retain a deterministic 4MB buffer to emulate realistic web-app heap usage
    window.__benchBuf = new Uint8Array(4 * 1024 * 1024);
    for (let i = 0; i < window.__benchBuf.length; i += 4096) {
      window.__benchBuf[i] = (i + ${tabIndex}) & 0xff;
    }
    const grid = document.getElementById("grid");
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 150; i++) {
      const card = document.createElement("div");
      card.className = "card";
      const h3 = document.createElement("h3");
      h3.textContent = "Item " + (${tabIndex} * 1000 + i);
      const p = document.createElement("p");
      p.textContent = "Deterministic benchmark card content for layout and memory measurement.";
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.style.width = ((i * 17) % 100) + "%";
      card.append(h3, p, bar);
      frag.appendChild(card);
    }
    grid.appendChild(frag);
    window.addEventListener("load", () => {
      navigator.sendBeacon("/beacon", JSON.stringify({
        runId: ${JSON.stringify(runId)},
        event: "tab_loaded",
        tabIndex: ${tabIndex},
      }));
    });
  </script>
</body>
</html>`;
}

function buildRenderBenchHtml(runId) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Render Micro-Benchmark — ${runId}</title>
<style>
  body { margin: 0; font-family: system-ui; background: #0d0e11; color: #e2e8f0; }
  #stage { display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px; padding: 12px; }
  .cell { height: 18px; border-radius: 3px; font-size: 10px; padding: 2px 4px; background: #1e222b; }
</style>
</head>
<body>
  <canvas id="cv" width="800" height="400"></canvas>
  <div id="stage"></div>
  <script>
    window.addEventListener("load", () => {
      let ran = false;
      const runBench = () => {
        if (ran) return;
        ran = true;
        const t0 = performance.now();

        // 1. DOM creation + forced layout reflows
        const stage = document.getElementById("stage");
        let layoutAcc = 0;
        for (let round = 0; round < 15; round++) {
          stage.textContent = "";
          const frag = document.createDocumentFragment();
          for (let i = 0; i < 400; i++) {
            const el = document.createElement("div");
            el.className = "cell";
            el.style.opacity = ((i % 10) + 1) / 10;
            el.textContent = "r" + round + ":" + i;
            frag.appendChild(el);
          }
          stage.appendChild(frag);
          layoutAcc += stage.getBoundingClientRect().height;
        }
        const tDom = performance.now() - t0;

        // 2. Canvas 2D draw loop
        const t1 = performance.now();
        const ctx = document.getElementById("cv").getContext("2d");
        for (let i = 0; i < 2500; i++) {
          ctx.fillStyle = i % 2 === 0 ? "#dc2626" : "#334155";
          ctx.fillRect((i * 13) % 780, (i * 7) % 380, 20, 20);
        }
        const tCanvas = performance.now() - t1;

        // 3. Pure JS compute (sort + JSON round-trip)
        const t2 = performance.now();
        const arr = [];
        for (let i = 0; i < 20000; i++) {
          arr.push({ id: i, score: ((i * 2654435761) >>> 0) % 100000, label: "item-" + i });
        }
        arr.sort((a, b) => a.score - b.score);
        const serialized = JSON.stringify(arr.slice(0, 4000));
        const parsed = JSON.parse(serialized);
        const tJs = performance.now() - t2;

        const totalMs = performance.now() - t0;
        navigator.sendBeacon("/beacon", JSON.stringify({
          runId: ${JSON.stringify(runId)},
          event: "render_done",
          totalMs,
          domMs: tDom,
          canvasMs: tCanvas,
          jsMs: tJs,
          checksum: layoutAcc + parsed.length,
        }));
      };
      requestAnimationFrame(runBench);
      setTimeout(runBench, 300);
    });
  </script>
</body>
</html>`;
}

function createBenchServer() {
  const waiters = new Map(); // runId -> { onRequest, onBeacon }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const runId = url.searchParams.get("run") || "";

    if (url.pathname === "/beacon" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        res.writeHead(204);
        res.end();
        try {
          const data = JSON.parse(body);
          const waiter = waiters.get(data.runId);
          if (waiter?.onBeacon) waiter.onBeacon(data, performance.now());
        } catch {
          // ignore malformed beacon
        }
      });
      return;
    }

    if (url.pathname === "/startup") {
      const waiter = waiters.get(runId);
      if (waiter?.onRequest) waiter.onRequest(performance.now());
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(buildStartupHtml(runId));
      return;
    }

    if (url.pathname.startsWith("/tab/")) {
      const tabIndex = Number.parseInt(url.pathname.slice(5), 10) || 0;
      const waiter = waiters.get(runId);
      if (waiter?.onRequest) waiter.onRequest(performance.now(), tabIndex);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(buildTabHtml(runId, tabIndex));
      return;
    }

    if (url.pathname === "/render") {
      const waiter = waiters.get(runId);
      if (waiter?.onRequest) waiter.onRequest(performance.now());
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(buildRenderBenchHtml(runId));
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        port,
        baseUrl: `http://127.0.0.1:${port}`,
        registerRun(runId, handlers) {
          waiters.set(runId, handlers);
        },
        unregisterRun(runId) {
          waiters.delete(runId);
        },
        close() {
          return new Promise((r) => server.close(() => r()));
        },
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Process Tree Sampling (macOS `ps`) & Browser Lifecycle
// ---------------------------------------------------------------------------

function parsePsTimeToMs(timeStr) {
  // macOS ps `time` formats: "MM:SS.cc" or "HH:MM:SS" or "D-HH:MM:SS"
  if (!timeStr) return 0;
  let days = 0;
  let rest = timeStr.trim();
  if (rest.includes("-")) {
    const [d, r] = rest.split("-");
    days = Number.parseInt(d, 10) || 0;
    rest = r;
  }
  const parts = rest.split(":");
  let seconds = 0;
  if (parts.length === 2) {
    seconds = Number.parseInt(parts[0], 10) * 60 + Number.parseFloat(parts[1]);
  } else if (parts.length === 3) {
    seconds =
      Number.parseInt(parts[0], 10) * 3600 +
      Number.parseInt(parts[1], 10) * 60 +
      Number.parseFloat(parts[2]);
  }
  return Math.round((days * 86400 + seconds) * 1000);
}

/**
 * Snapshot all processes belonging to a browser launch:
 * - rooted at `rootPid` (if alive), AND/OR
 * - any process whose command line contains `profileDir` (handles self-restarts)
 * and recursively all of their descendants.
 */
function sampleProcessTree(rootPid, profileDir) {
  const raw = safeExec("ps", ["-axo", "pid=,ppid=,rss=,time=,args="]);
  if (!raw) return { totalRssMB: 0, mainRssMB: 0, processCount: 0, cpuTimeMs: 0, pids: [] };

  const procs = new Map();
  const childrenByPpid = new Map();

  for (const line of raw.split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const pid = Number.parseInt(m[1], 10);
    const ppid = Number.parseInt(m[2], 10);
    const rssKB = Number.parseInt(m[3], 10);
    const cpuTimeMs = parsePsTimeToMs(m[4]);
    const args = m[5];
    procs.set(pid, { pid, ppid, rssKB, cpuTimeMs, args });
    if (!childrenByPpid.has(ppid)) childrenByPpid.set(ppid, []);
    childrenByPpid.get(ppid).push(pid);
  }

  const roots = new Set();
  if (procs.has(rootPid)) roots.add(rootPid);
  if (profileDir) {
    for (const p of procs.values()) {
      if (p.args.includes(profileDir)) {
        roots.add(p.pid);
      }
    }
  }

  const visited = new Set();
  const queue = [...roots];
  while (queue.length > 0) {
    const pid = queue.shift();
    if (visited.has(pid) || !procs.has(pid)) continue;
    visited.add(pid);
    const kids = childrenByPpid.get(pid) || [];
    for (const k of kids) {
      if (!visited.has(k)) queue.push(k);
    }
  }

  let totalRssKB = 0;
  let mainRssKB = 0;
  let cpuTimeMs = 0;
  for (const pid of visited) {
    const p = procs.get(pid);
    totalRssKB += p.rssKB;
    cpuTimeMs += p.cpuTimeMs;
    const isTopLevel = !visited.has(p.ppid);
    if (isTopLevel && p.rssKB > mainRssKB) {
      mainRssKB = p.rssKB;
    }
  }

  return {
    totalRssMB: totalRssKB / 1024,
    mainRssMB: mainRssKB / 1024,
    processCount: visited.size,
    cpuTimeMs,
    pids: [...visited],
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function createTempProfile(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `bh-bench-${prefix}-`));
  activeTempDirs.add(dir);
  return dir;
}

function removeTempProfile(dir) {
  activeTempDirs.delete(dir);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore cleanup races
  }
}

function launchBrowser(browser, profileDir, urls, { direct = false } = {}) {
  const browserArgs = ["-profile", profileDir, "-no-remote", ...urls];
  const env = {
    ...process.env,
    MOZ_NO_REMOTE: "1",
    MOZ_DISABLE_SAFE_MODE_KEY: "1",
  };
  const spawnTime = performance.now();
  let child;
  let rootPid = null;

  if (!direct && browser.appBundle && process.platform === "darwin") {
    // Launch via macOS LaunchServices (`open -n -g -a`) so every .app bundle gets
    // its proper TCC container identity (required by Firefox on macOS) and runs
    // without stealing window focus.
    child = spawn("open", ["-n", "-g", "-a", browser.appBundle, "--args", ...browserArgs], {
      env,
      stdio: "ignore",
      detached: false,
    });
  } else {
    child = spawn(browser.executable, browserArgs, {
      env,
      stdio: "ignore",
      detached: false,
    });
    rootPid = child.pid;
  }

  const handle = { child, pid: rootPid, profileDir, spawnTime };
  activeProcesses.add(handle);
  return handle;
}

async function stopBrowser(handle) {
  if (!handle) return;
  activeProcesses.delete(handle);

  const tree = sampleProcessTree(handle.pid, handle.profileDir);
  for (const pid of tree.pids) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already exited
    }
  }

  const deadline = Date.now() + 3500;
  while (Date.now() < deadline) {
    const remaining = sampleProcessTree(handle.pid, handle.profileDir);
    if (remaining.pids.length === 0) break;
    await sleep(120);
  }

  const leftovers = sampleProcessTree(handle.pid, handle.profileDir);
  for (const pid of leftovers.pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already exited
    }
  }
  await sleep(250);
}

// ---------------------------------------------------------------------------
// Statistics Helpers
// ---------------------------------------------------------------------------

function stats(values) {
  const clean = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return {
    median,
    mean,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    samples: clean,
  };
}

function pctDelta(bloodhoundVal, baselineVal) {
  if (
    typeof bloodhoundVal !== "number" ||
    typeof baselineVal !== "number" ||
    baselineVal === 0 ||
    !Number.isFinite(bloodhoundVal) ||
    !Number.isFinite(baselineVal)
  ) {
    return null;
  }
  // Negative means Bloodhound is lower (better for latency, RAM, CPU, size)
  return ((bloodhoundVal - baselineVal) / baselineVal) * 100;
}

function fmtNum(val, decimals = 1, unit = "") {
  if (typeof val !== "number" || !Number.isFinite(val)) return "—";
  return `${val.toFixed(decimals)}${unit}`;
}

function fmtDelta(delta) {
  if (delta === null) return "—";
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toFixed(1)}%`;
}

// ---------------------------------------------------------------------------
// Benchmark Runners
// ---------------------------------------------------------------------------

async function runStartupTrial(server, browser, profileDir, label, timeoutMs = 45000, launchOpts = {}) {
  const runId = `${browser.id}-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let firstRequestTime = null;
  let paintedTime = null;
  let handle = null;

  const paintedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${browser.name} (${label})`)), timeoutMs);
    server.registerRun(runId, {
      onRequest(ts) {
        if (firstRequestTime === null) firstRequestTime = ts;
      },
      onBeacon(data, ts) {
        if (data.event === "painted" && paintedTime === null) {
          paintedTime = ts;
          clearTimeout(timer);
          resolve(data);
        }
      },
    });
  });

  try {
    handle = launchBrowser(browser, profileDir, [`${server.baseUrl}/startup?run=${runId}`], launchOpts);
    await paintedPromise;
    return {
      firstRequestMs: firstRequestTime !== null ? firstRequestTime - handle.spawnTime : null,
      firstPaintMs: paintedTime !== null ? paintedTime - handle.spawnTime : null,
    };
  } finally {
    server.unregisterRun(runId);
    await stopBrowser(handle);
  }
}

async function runIdleFootprint(server, browser, profileDir, settleSec, timeoutMs = 45000, launchOpts = {}) {
  const runId = `${browser.id}-idle-${Date.now()}`;
  let handle = null;

  const paintedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${browser.name} idle tab`)), timeoutMs);
    server.registerRun(runId, {
      onBeacon(data) {
        if (data.event === "painted") {
          clearTimeout(timer);
          resolve();
        }
      },
    });
  });

  try {
    handle = launchBrowser(browser, profileDir, [`${server.baseUrl}/startup?run=${runId}`], launchOpts);
    await paintedPromise;
    await sleep(settleSec * 1000);

    // Measure idle RSS (5 samples over 4s) and idle CPU delta over that 4s window
    const startSnap = sampleProcessTree(handle.pid, profileDir);
    const rssSamples = [startSnap.totalRssMB];
    const mainRssSamples = [startSnap.mainRssMB];
    const procCountSamples = [startSnap.processCount];

    const windowSec = 4;
    for (let i = 0; i < windowSec; i++) {
      await sleep(1000);
      const snap = sampleProcessTree(handle.pid, profileDir);
      rssSamples.push(snap.totalRssMB);
      mainRssSamples.push(snap.mainRssMB);
      procCountSamples.push(snap.processCount);
    }
    const endSnap = sampleProcessTree(handle.pid, profileDir);
    const idleCpuMs = Math.max(0, endSnap.cpuTimeMs - startSnap.cpuTimeMs);

    return {
      totalRssMB: stats(rssSamples).median,
      mainRssMB: stats(mainRssSamples).median,
      processCount: Math.round(stats(procCountSamples).median),
      idleCpuMsPerSec: idleCpuMs / windowSec,
    };
  } finally {
    server.unregisterRun(runId);
    await stopBrowser(handle);
  }
}

async function runMultiTabLoad(server, browser, profileDir, tabCount, settleSec, timeoutMs = 60000, launchOpts = {}) {
  const runId = `${browser.id}-tabs-${Date.now()}`;
  const loadedTabs = new Set();
  let firstLoadedTime = null;
  let allLoadedTime = null;
  let handle = null;

  const loadPromise = new Promise((resolve) => {
    let settleTimer = null;
    const hardTimer = setTimeout(() => resolve(), timeoutMs);

    server.registerRun(runId, {
      onBeacon(data, ts) {
        if (data.event === "tab_loaded") {
          if (firstLoadedTime === null) {
            firstLoadedTime = ts;
            // Some browsers may throttle background tabs; don't hang forever after first tab loads
            settleTimer = setTimeout(() => {
              clearTimeout(hardTimer);
              resolve();
            }, 15000);
          }
          loadedTabs.add(data.tabIndex);
          if (loadedTabs.size >= tabCount) {
            allLoadedTime = ts;
            clearTimeout(hardTimer);
            if (settleTimer) clearTimeout(settleTimer);
            resolve();
          }
        }
      },
    });
  });

  try {
    const urls = [];
    for (let i = 1; i <= tabCount; i++) {
      urls.push(`${server.baseUrl}/tab/${i}?run=${runId}`);
    }
    handle = launchBrowser(browser, profileDir, urls, launchOpts);
    await loadPromise;
    await sleep(settleSec * 1000);

    const rssSamples = [];
    const procCounts = [];
    for (let i = 0; i < 4; i++) {
      const snap = sampleProcessTree(handle.pid, profileDir);
      rssSamples.push(snap.totalRssMB);
      procCounts.push(snap.processCount);
      if (i < 3) await sleep(1000);
    }

    const totalRssMB = stats(rssSamples).median;
    return {
      tabCount,
      loadedCount: loadedTabs.size,
      allLoadedMs: allLoadedTime !== null ? allLoadedTime - handle.spawnTime : null,
      totalRssMB,
      rssPerTabMB: totalRssMB / tabCount,
      processCount: Math.round(stats(procCounts).median),
    };
  } finally {
    server.unregisterRun(runId);
    await stopBrowser(handle);
  }
}

async function runRenderBench(server, browser, profileDir, timeoutMs = 45000, launchOpts = {}) {
  const runId = `${browser.id}-render-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let handle = null;

  const donePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${browser.name} render bench`)), timeoutMs);
    server.registerRun(runId, {
      onBeacon(data) {
        if (data.event === "render_done") {
          clearTimeout(timer);
          resolve(data);
        }
      },
    });
  });

  try {
    handle = launchBrowser(browser, profileDir, [`${server.baseUrl}/render?run=${runId}`], launchOpts);
    const data = await donePromise;
    return {
      totalMs: data.totalMs,
      domMs: data.domMs,
      canvasMs: data.canvasMs,
      jsMs: data.jsMs,
    };
  } finally {
    server.unregisterRun(runId);
    await stopBrowser(handle);
  }
}

async function benchmarkBrowser(server, browser, opts) {
  console.log(`\n━━━ Benchmarking ${browser.name} (${browser.version}) ━━━`);
  const result = {
    id: browser.id,
    name: browser.name,
    version: browser.version,
    arch: browser.arch,
    executable: browser.executable,
    bundleSizeMB: browser.bundleSizeMB,
    coldStartup: { firstRequestMs: [], firstPaintMs: [] },
    warmStartup: { firstRequestMs: [], firstPaintMs: [] },
    idle: null,
    multiTab: null,
    render: { totalMs: [], domMs: [], canvasMs: [], jsMs: [] },
  };

  const launchOpts = { direct: opts.direct };

  // 1. Cold startup (fresh temp profile per run)
  for (let i = 1; i <= opts.runs; i++) {
    const profileDir = createTempProfile(`${browser.id}-cold-${i}`);
    try {
      process.stdout.write(`  [Cold startup ${i}/${opts.runs}] `);
      const r = await runStartupTrial(server, browser, profileDir, `cold-${i}`, 45000, launchOpts);
      result.coldStartup.firstRequestMs.push(r.firstRequestMs);
      result.coldStartup.firstPaintMs.push(r.firstPaintMs);
      console.log(`first-req ${fmtNum(r.firstRequestMs, 0, "ms")}, first-paint ${fmtNum(r.firstPaintMs, 0, "ms")}`);
    } finally {
      removeTempProfile(profileDir);
    }
  }

  // Create a shared warmed profile for warm startup, idle, multi-tab, and render tests
  const warmProfile = createTempProfile(`${browser.id}-warm`);
  try {
    process.stdout.write(`  [Warming profile...] `);
    await runStartupTrial(server, browser, warmProfile, "warmup", 45000, launchOpts);
    console.log("ready");

    // 2. Warm startup
    for (let i = 1; i <= opts.runs; i++) {
      process.stdout.write(`  [Warm startup ${i}/${opts.runs}] `);
      const r = await runStartupTrial(server, browser, warmProfile, `warm-${i}`, 45000, launchOpts);
      result.warmStartup.firstRequestMs.push(r.firstRequestMs);
      result.warmStartup.firstPaintMs.push(r.firstPaintMs);
      console.log(`first-req ${fmtNum(r.firstRequestMs, 0, "ms")}, first-paint ${fmtNum(r.firstPaintMs, 0, "ms")}`);
    }

    // 3. Idle footprint (1 tab)
    process.stdout.write(`  [Idle 1-tab RAM & CPU (${opts.settleSec}s settle + 4s window)] `);
    result.idle = await runIdleFootprint(server, browser, warmProfile, opts.settleSec, 45000, launchOpts);
    console.log(
      `RSS ${fmtNum(result.idle.totalRssMB, 1, " MB")} (${result.idle.processCount} procs), idle CPU ${fmtNum(result.idle.idleCpuMsPerSec, 1, " ms/s")}`
    );

    // 4. Multi-tab memory load
    process.stdout.write(`  [Multi-tab ${opts.tabs} tabs (${opts.settleSec}s settle)] `);
    result.multiTab = await runMultiTabLoad(server, browser, warmProfile, opts.tabs, opts.settleSec, 60000, launchOpts);
    console.log(
      `RSS ${fmtNum(result.multiTab.totalRssMB, 1, " MB")} (${fmtNum(result.multiTab.rssPerTabMB, 1, " MB/tab")}, ${result.multiTab.loadedCount}/${opts.tabs} loaded, ${result.multiTab.processCount} procs)`
    );

    // 5. In-page DOM/Canvas/JS micro-benchmark
    for (let i = 1; i <= opts.runs; i++) {
      process.stdout.write(`  [In-page render ${i}/${opts.runs}] `);
      const r = await runRenderBench(server, browser, warmProfile, 45000, launchOpts);
      result.render.totalMs.push(r.totalMs);
      result.render.domMs.push(r.domMs);
      result.render.canvasMs.push(r.canvasMs);
      result.render.jsMs.push(r.jsMs);
      console.log(
        `total ${fmtNum(r.totalMs, 1, "ms")} (DOM ${fmtNum(r.domMs, 1, "ms")}, Canvas ${fmtNum(r.canvasMs, 1, "ms")}, JS ${fmtNum(r.jsMs, 1, "ms")})`
      );
    }
  } finally {
    removeTempProfile(warmProfile);
  }

  // Compute summary stats
  result.summary = {
    coldFirstPaintMs: stats(result.coldStartup.firstPaintMs),
    coldFirstRequestMs: stats(result.coldStartup.firstRequestMs),
    warmFirstPaintMs: stats(result.warmStartup.firstPaintMs),
    warmFirstRequestMs: stats(result.warmStartup.firstRequestMs),
    idleTotalRssMB: result.idle?.totalRssMB ?? null,
    idleMainRssMB: result.idle?.mainRssMB ?? null,
    idleProcessCount: result.idle?.processCount ?? null,
    idleCpuMsPerSec: result.idle?.idleCpuMsPerSec ?? null,
    multiTabTotalRssMB: result.multiTab?.totalRssMB ?? null,
    multiTabRssPerTabMB: result.multiTab?.rssPerTabMB ?? null,
    multiTabProcessCount: result.multiTab?.processCount ?? null,
    multiTabAllLoadedMs: result.multiTab?.allLoadedMs ?? null,
    multiTabLoadedCount: result.multiTab?.loadedCount ?? null,
    renderTotalMs: stats(result.render.totalMs),
    renderDomMs: stats(result.render.domMs),
    renderCanvasMs: stats(result.render.canvasMs),
    renderJsMs: stats(result.render.jsMs),
    bundleSizeMB: result.bundleSizeMB,
  };

  return result;
}

// ---------------------------------------------------------------------------
// Reporting (Terminal Table & Docs-Ready Markdown)
// ---------------------------------------------------------------------------

function buildComparisonRows(results, opts) {
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));
  const bh = byId.bloodhound?.summary;
  const ff = byId.firefox?.summary;
  const zen = byId.zen?.summary;

  const metrics = [
    {
      label: "Cold Startup (First Paint)",
      get: (s) => s?.coldFirstPaintMs?.median,
      decimals: 0,
      unit: " ms",
    },
    {
      label: "Warm Startup (First Paint)",
      get: (s) => s?.warmFirstPaintMs?.median,
      decimals: 0,
      unit: " ms",
    },
    {
      label: "Idle RAM (1 Tab, All Procs)",
      get: (s) => s?.idleTotalRssMB,
      decimals: 1,
      unit: " MB",
    },
    {
      label: "Idle Process Count",
      get: (s) => s?.idleProcessCount,
      decimals: 0,
      unit: "",
    },
    {
      label: "Idle CPU Overhead",
      get: (s) => s?.idleCpuMsPerSec,
      decimals: 1,
      unit: " ms/s",
    },
    {
      label: `Multi-Tab RAM (${opts.tabs} Tabs)`,
      get: (s) => s?.multiTabTotalRssMB,
      decimals: 1,
      unit: " MB",
    },
    {
      label: `Multi-Tab RAM / Tab (${opts.tabs} Tabs)`,
      get: (s) => s?.multiTabRssPerTabMB,
      decimals: 1,
      unit: " MB",
    },
    {
      label: `Multi-Tab Load Time (${opts.tabs} Tabs)`,
      get: (s) => s?.multiTabAllLoadedMs,
      decimals: 0,
      unit: " ms",
    },
    {
      label: "In-Page Render (DOM+Canvas+JS)",
      get: (s) => s?.renderTotalMs?.median,
      decimals: 1,
      unit: " ms",
    },
    {
      label: "App Bundle Size on Disk*",
      get: (s) => s?.bundleSizeMB,
      decimals: 1,
      unit: " MB",
    },
  ];

  return metrics.map((m) => {
    const bhVal = bh ? m.get(bh) : null;
    const ffVal = ff ? m.get(ff) : null;
    const zenVal = zen ? m.get(zen) : null;
    return {
      label: m.label,
      values: Object.fromEntries(results.map((r) => [r.id, fmtNum(m.get(r.summary), m.decimals, m.unit)])),
      vsFirefox: bh && ff ? fmtDelta(pctDelta(bhVal, ffVal)) : null,
      vsZen: bh && zen ? fmtDelta(pctDelta(bhVal, zenVal)) : null,
    };
  });
}

function formatMarkdownReport(sysInfo, opts, results) {
  const rows = buildComparisonRows(results, opts);
  const hasBh = results.some((r) => r.id === "bloodhound");
  const hasFf = results.some((r) => r.id === "firefox");
  const hasZen = results.some((r) => r.id === "zen");

  const lines = [];
  lines.push("# Bloodhound vs Firefox vs Zen — Benchmarks");
  lines.push("");
  lines.push(`> Measured on **${sysInfo.date}** · **${sysInfo.chip}** (${sysInfo.arch}, ${sysInfo.ramGB} GB RAM) · **${sysInfo.os}**`);
  lines.push("");
  lines.push("## Tested Builds");
  lines.push("");
  lines.push("| Browser | Version | Architecture | App Bundle Size |");
  lines.push("| :--- | :--- | :--- | ---: |");
  for (const r of results) {
    lines.push(
      `| **${r.name}** | ${r.version} | \`${r.arch}\` | ${fmtNum(r.bundleSizeMB, 1, " MB")} |`
    );
  }
  lines.push("");
  lines.push("## Summary Results");
  lines.push("");
  lines.push("Lower is better for all metrics. Negative percentages indicate Bloodhound uses less time, memory, CPU, or disk space.");
  lines.push("");

  const headers = ["Metric", ...results.map((r) => r.name)];
  const aligns = [":---", ...results.map(() => "---:")];
  if (hasBh && hasFf) {
    headers.push("Bloodhound vs Firefox");
    aligns.push("---:");
  }
  if (hasBh && hasZen) {
    headers.push("Bloodhound vs Zen");
    aligns.push("---:");
  }

  lines.push(`| ${headers.join(" | ")} |`);
  lines.push(`| ${aligns.join(" | ")} |`);
  for (const row of rows) {
    const cells = [row.label, ...results.map((r) => row.values[r.id])];
    if (hasBh && hasFf) cells.push(row.vsFirefox ?? "—");
    if (hasBh && hasZen) cells.push(row.vsZen ?? "—");
    lines.push(`| ${cells.join(" | ")} |`);
  }

  lines.push("");
  lines.push(
    "\\* *Note on bundle size:* Official Firefox and Zen `.app` bundles ship as universal (`arm64` + `x86_64`) binaries, whereas local Bloodhound builds target `arm64` only."
  );
  lines.push("");
  lines.push("## Methodology");
  lines.push("");
  lines.push(`- **Reproducibility:** Run \`node scripts/benchmark.mjs --runs ${opts.runs} --tabs ${opts.tabs} --settle ${opts.settleSec}\`.`);
  lines.push("- **Isolated Profiles:** Every browser runs with fresh temporary profiles (`-profile <tmp> -no-remote`) and stock out-of-the-box preferences (no custom `user.js` injected).");
  lines.push("- **Local Deterministic Server:** All pages are served from `http://127.0.0.1` with zero external network variance. Startup latency measures `spawn()` until the page fires a `navigator.sendBeacon` after `load` + two `requestAnimationFrame` ticks.");
  lines.push(`- **Full Process-Tree Memory:** RSS and CPU time are summed across the entire browser process tree (main process + Web Content + GPU/RDD/Socket/Utility helpers) via \`ps\`, taking the median after a ${opts.settleSec}s settle window.`);
  lines.push(`- **Multi-Tab Workload:** Opens ${opts.tabs} simultaneous tabs, each allocating a deterministic 4 MB \`Uint8Array\` and rendering a 150-card CSS Grid layout.`);
  lines.push(`- **Iterations:** Startup and in-page render metrics report the median of ${opts.runs} run(s).`);
  lines.push("");
  return lines.join("\n");
}

function printTerminalSummary(results, opts) {
  const rows = buildComparisonRows(results, opts);
  const hasBh = results.some((r) => r.id === "bloodhound");
  const hasFf = results.some((r) => r.id === "firefox");
  const hasZen = results.some((r) => r.id === "zen");

  const tableData = rows.map((row) => {
    const obj = { Metric: row.label };
    for (const r of results) obj[r.name] = row.values[r.id];
    if (hasBh && hasFf) obj["BH vs FF"] = row.vsFirefox ?? "—";
    if (hasBh && hasZen) obj["BH vs Zen"] = row.vsZen ?? "—";
    return obj;
  });

  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("  BENCHMARK SUMMARY (lower is better; negative % = Bloodhound wins)");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.table(tableData);
}

// ---------------------------------------------------------------------------
// Main & Signal Handling
// ---------------------------------------------------------------------------

async function cleanupAll() {
  for (const handle of [...activeProcesses]) {
    await stopBrowser(handle);
  }
  for (const dir of [...activeTempDirs]) {
    removeTempProfile(dir);
  }
}

process.on("SIGINT", async () => {
  console.error("\nInterrupted — cleaning up browser processes and temporary profiles...");
  await cleanupAll();
  process.exit(130);
});

process.on("SIGTERM", async () => {
  await cleanupAll();
  process.exit(143);
});

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const browsers = discoverBrowsers(opts);
  if (browsers.length === 0) {
    console.error("Error: no target browsers found. Pass --bloodhound / --firefox / --zen explicitly.");
    process.exit(1);
  }

  const sysInfo = getSystemInfo();
  console.log(`System:   ${sysInfo.chip} (${sysInfo.arch}, ${sysInfo.ramGB} GB RAM) · ${sysInfo.os}`);
  console.log(`Config:   runs=${opts.runs}, tabs=${opts.tabs}, settle=${opts.settleSec}s`);
  console.log(`Browsers: ${browsers.map((b) => `${b.name} (${b.version})`).join(" | ")}`);

  const server = await createBenchServer();
  const results = [];

  try {
    for (const browser of browsers) {
      const res = await benchmarkBrowser(server, browser, opts);
      results.push(res);
    }
  } finally {
    await server.close();
    await cleanupAll();
  }

  printTerminalSummary(results, opts);

  const markdown = formatMarkdownReport(sysInfo, opts, results);
  if (opts.markdownPath) {
    const outPath = path.resolve(opts.markdownPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, markdown, "utf8");
    console.log(`Markdown report written to: ${outPath}`);
  }

  if (opts.jsonPath) {
    const outPath = path.resolve(opts.jsonPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ system: sysInfo, config: opts, results }, null, 2), "utf8");
    console.log(`JSON results written to:    ${outPath}`);
  }
}

main().catch(async (err) => {
  console.error(`\nBenchmark failed: ${err.message}`);
  await cleanupAll();
  process.exit(1);
});
