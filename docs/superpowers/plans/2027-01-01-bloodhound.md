# Bloodhound Browser (v1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Bloodhound v1—a lean, non-Chromium macOS (`arm64`) browser built as a minimal patch-based fork of Firefox Rapid Release with full WebExtensions compatibility, a Zen-inspired single-toolbar vertical sidebar, container-backed workspaces, global essentials, flat split view (up to 4 panes), and an in-process Blood native core (`libbloodhound.dylib`) + Blood build CLI.

**Architecture:** Blood owns two native deliverables: `cli/` (`bloodhound` executable managing Firefox source fetching, ordered JS/CSS/XUL patches, `mozconfig` generation, and builds) and `core/` (`libbloodhound.dylib` compiled via `blood build --emit cdylib --emit-header`). Firefox's privileged chrome loads `libbloodhound.dylib` in-process via `ctypes.sys.mjs` as a fast, zero-GC sidecar for workspace/essentials/split state, atomic binary persistence, macOS memory-pressure tab suspension scheduling, and instant fuzzy search, while Firefox's native `SessionStore`, `ContextualIdentityService`, and WebExtensions runtime remain intact.

**Tech Stack:** Blood (`anomalyco/blood`, pre-alpha pinned commit), minimal C shim (`clang` via `package.blood` `c_sources` for macOS Mach/libproc APIs), Firefox Rapid Release (`mozilla-firefox/firefox` pinned commit with Taskcluster artifact-build support), Firefox privileged ES modules (`.sys.mjs`), CSS/XUL, `git` patch queues.

**Spec:** [2027-01-01-bloodhound-design.md](file:///Users/siebe/Documents/Projects/bloodhound/docs/superpowers/specs/2027-01-01-bloodhound-design.md)

## Global Constraints

- **Platform:** macOS Apple Silicon (`arm64`) local builds first, ad-hoc signed; Blood core code must keep macOS OS hooks behind `extern service` abstractions for future Linux/Windows ports.
- **Firefox Extension Integrity:** Standard `.xpi` / AMO WebExtensions, `browser.sessions`, `cookieStoreId` containers, DevTools, and `ExtensionsUI` popups anchored to the sidebar must work natively.
- **Patch Boundary (v1):** Firefox modifications are strictly limited to `mozconfig`, `policies.json`, default prefs, and JS/CSS/XUL patches—zero C++/Rust Gecko patches so `--enable-artifact-builds` and full release builds remain 100% behaviorally identical.
- **Blood Boundary:** No unaudited Blood networking/TLS modules (Gecko handles all web networking); `libbloodhound.dylib` is loaded exclusively in privileged Firefox chrome via `ctypes.sys.mjs` and never exposed to web content or WebExtensions.
- **Split View Cap:** Flat horizontal strip of `1..=4` resizable panes using native Firefox `<browser>` elements.
- **Bloat Policy:** Strip telemetry, crash reporter, Pocket, Firefox Studies, sponsored tiles/stories, AI chatbot widgets, auto-updater, and EME/Widevine DRM; keep stock Mozilla Firefox Sync available (dormant unless signed in).
- **Pre-Alpha Blood Policy:** Pin a specific `anomalyco/blood` commit in `toolchain.toml`; thin C shims via `package.blood` `ffi.common.c_sources` are permitted strictly for macOS OS struct bindings; fixing Blood compiler bugs is out of scope.

## Review Focus

The five edge cases / failure modes most likely to bite a user that must be pinned by tests:
1. **Corrupt, truncated, or schema-mismatched `bloodhound-state.bin` on startup:** Must fail safely with a typed error (never panic or crash Firefox chrome) and fall back to a clean default workspace without destroying Firefox's restored tabs (pinned in **Task 3**).
2. **Suspending a protected tab under critical memory pressure:** Active tab, any visible Split View pane, audible tab, Essential/pinned tab, user-exempt tab, or sole remaining tab in a window must never be returned as a discard candidate (pinned in **Task 4**).
3. **Missing or ABI-mismatched `libbloodhound.dylib` at browser launch:** `BloodhoundBridge.sys.mjs` must verify `bh_abi_version()` and degrade cleanly without breaking Firefox window startup (pinned in **Task 8**).
4. **Orphaned Firefox `userContextId` or unknown restored tabs (e.g., pre-Bloodhound profile or manually deleted container):** Reconciling restored tabs must safely attach unknown tabs to the default workspace and re-bind missing containers rather than hiding or losing user tabs (pinned in **Task 2** and **Task 8**).
5. **Split View boundary mutations (adding a 5th pane, closing down to 1 pane, or invalid resize ratios):** Adding a 5th pane must return a typed error; removing a pane when only 2 remain must dissolve the split group; ratios must always normalize to positive values summing to `1.0` (pinned in **Task 2**).

---

## User Review Required

> [!IMPORTANT]
> **Toolchain Prerequisites (installed during Task 1):**
> - `blood` is not currently installed on this machine (`blood not found`). Task 1 installs `anomalyco/blood` locally and pins its exact commit in `toolchain.toml`.
> - `rustc`/`cargo` are not currently installed; they are **not** required for fast Firefox artifact dev builds (`bloodhound build dev`), but `./mach bootstrap` will install Mozilla's toolchain when you run a full stripped release build (`bloodhound build release`).
> - Disk space check passed: **561 GiB available** on `/System/Volumes/Data` (Firefox source + artifact build needs ~15–20 GiB; full release build needs ~40–50 GiB).

> [!WARNING]
> **Pre-Alpha Blood Contingency:**
> Blood (`anomalyco/blood`) is pre-alpha. Task 1 includes an immediate verification spike compiling a minimal `@export` `cdylib` (`libbloodhound_probe.dylib`) on macOS `arm64` and calling it from `clang` before any domain code is written. If `--emit cdylib` or `--emit-header` has a macOS `arm64` quirk, we will surface it in Task 1 immediately rather than discovering it after building Tasks 2–5.

---

## Architecture Overview

```mermaid
flowchart TB
    CLI["cli/ (bloodhound Blood CLI)<br/>fetch · patch · build · run · clean"]
    CFG["config/<br/>mozconfig · policies.json · prefs"]
    PATCH["patches/<br/>0001..0004 JS/CSS/XUL patches"]
    FF["Bloodhound.app<br/>(Firefox Rapid Release arm64)"]
    UI["chrome/ (Thin Privileged JS/CSS)<br/>Sidebar · Workspaces · SplitView · Suspender"]
    BRIDGE["BloodhoundBridge.sys.mjs<br/>(ctypes.sys.mjs + ABI guard)"]
    CORE["core/ (libbloodhound.dylib)<br/>State · Binary Codec · Suspender · Fuzzy Search"]
    SHIM["core/csrc/macos_mem.c<br/>sysctl memory pressure · proc_pid_rusage"]
    DISK[("bloodhound-state.bin<br/>(Atomic Local Sidecar)")]

    CLI --> CFG
    CLI --> PATCH
    CLI --> CORE
    CLI --> FF
    FF --> UI
    UI --> BRIDGE
    BRIDGE -- "C ABI (in-process)" --> CORE
    CORE -- "extern service" --> SHIM
    CORE <--> DISK
```

## Planned File Structure

| Path | Responsibility |
| --- | --- |
| `.gitignore` | Ignore build outputs, `vendor/firefox`, objdirs, `.dylib`, dev profiles |
| `toolchain.toml` | Pinned `anomalyco/blood` commit + Firefox Rapid Release ref/commit |
| `workspace.blood` | Root Blood workspace listing `core` and `cli` |
| `core/package.blood` | `libbloodhound` manifest + `ffi.common.c_sources` for `macos_mem.c` |
| `core/csrc/macos_mem.c` | Minimal macOS C shim for memory pressure level + process RSS |
| `core/src/model.blood` | Domain types (`Workspace`, `TabEntry`, `Essential`, `SplitGroup`, `WindowState`, `CoreState`) |
| `core/src/state.blood` | Workspace, essentials, pinned tab, split-view (`<=4`), and tab reconciliation mutations |
| `core/src/codec.blood` | Versioned binary codec (`BHND` magic + CRC32) and atomic snapshot persistence |
| `core/src/suspender.blood` | `MemProbe` `extern service` + idle/pressure tab discard scheduler with strict exemptions |
| `core/src/search.blood` | In-memory fuzzy subsequence scorer across tabs, workspaces, and essentials |
| `core/src/ffi.blood` | Versioned `@export` C ABI handle table and buffer management (`bh_*`) |
| `core/src/lib.blood` | Library root and `ABI_VERSION` constant |
| `cli/package.blood` | `bloodhound` CLI manifest |
| `cli/src/main.blood` | CLI argument parser and command dispatcher |
| `cli/src/config.blood` | `toolchain.toml` loader + `.mozconfig` renderer (`artifact` vs `release`) |
| `cli/src/patcher.blood` | Ordered `patches/series` apply, export, rollback, and status via `git` |
| `cli/src/builder.blood` | Orchestrates `fetch`, `build core`, `build dev`, `build release`, `run`, `clean` |
| `config/mozconfig.artifact.tmpl` | Artifact dev build config (`--enable-artifact-builds`) |
| `config/mozconfig.release.tmpl` | Stripped `arm64` release config (no telemetry/updater/crashreporter/EME, LTO) |
| `config/policies.json` | Enterprise policies disabling telemetry, Pocket, Studies, sponsored, AI (Sync kept) |
| `config/bloodhound-prefs.js` | Default performance, memory, suspension threshold, and de-bloat preferences |
| `chrome/jar.mn` | Registers Bloodhound chrome modules, JS, CSS, and `libbloodhound.dylib` |
| `chrome/modules/BloodhoundBridge.sys.mjs` | `ctypes.sys.mjs` loader with `bh_abi_version()` check and fail-soft fallback |
| `chrome/modules/BloodhoundWorkspaces.sys.mjs` | Container (`userContextId`) mapping, `SessionStore` key sync, window tab filtering |
| `chrome/modules/BloodhoundSplitView.sys.mjs` | Flat horizontal Split View controller (`<=4` native `<browser>` panes + dividers) |
| `chrome/modules/BloodhoundSuspender.sys.mjs` | Timer polling `bh_suspender_poll` and invoking `gBrowser.discardBrowser(tab)` |
| `chrome/content/bloodhound-sidebar.js` | Single-toolbar sidebar, compact auto-hide, Essentials strip, quick-switcher UI |
| `chrome/content/bloodhound-sidebar.css` | Minimal low-overhead styling for sidebar, compact reveal, and split dividers |
| `patches/series` | Ordered patch manifest |
| `patches/0001-register-bloodhound-chrome.patch` | Hooks `chrome/`, `libbloodhound.dylib`, `policies.json`, and prefs into Firefox |
| `patches/0002-single-toolbar-sidebar.patch` | Reparents URL/nav/extensions into `sidebar-main` + compact auto-hide hooks |
| `patches/0003-extensions-popup-anchor.patch` | Anchors `ExtensionsUI` popups cleanly relative to the sidebar |
| `patches/0004-split-view-tabpanels.patch` | Flat multi-pane flex/grid layout hook on `#tabbrowser-tabpanels` |

---

## Proposed Tasks

### Task 1: Environment Bootstrap, Repo Init & Blood `cdylib` Probe

**Files:**
- Create: `.gitignore`
- Create: `toolchain.toml`
- Create: `workspace.blood`
- Create: `core/package.blood`
- Create: `core/src/lib.blood`
- Create: `cli/package.blood`
- Create: `cli/src/main.blood`

**Interfaces:**
- Consumes: Installed `blood` toolchain on `PATH` (`$HOME/.blood/bin`).
- Produces:
  - `toolchain.toml` pinning `blood_commit` and `firefox_branch = "release"` + `firefox_commit`.
  - Verified `blood test` workspace and verified `blood build core --emit cdylib --emit-header` producing `libbloodhound.dylib` callable from C on macOS `arm64`.

- [ ] **Step 1: Initialize git repository and commit the approved design doc**
  Run `git init` in `/Users/siebe/Documents/Projects/bloodhound`, write `.gitignore` (ignoring `vendor/`, `build/`, `objdir-*`, `*.dylib`, `*.o`, `.blood-cache/`, `profiles/`), and commit `docs/superpowers/specs/2027-01-01-bloodhound-design.md` and `.gitignore`.
  Verify: `git status` shows clean working tree on `main`.

- [ ] **Step 2: Install Blood toolchain and verify version**
  Install `anomalyco/blood` via the official installer (`curl -fsSL https://blood-lang.org/install.sh | sh` or shallow clone + `sh install.sh` if needed), confirm `$HOME/.blood/bin/blood --version` works, and query the latest `release` HEAD commit of `https://github.com/mozilla-firefox/firefox.git` via `git ls-remote`.
  Write `toolchain.toml` recording both pinned commits verbatim.

- [ ] **Step 3: Write failing Blood workspace & `cdylib` probe test**
  Create `workspace.blood`, `core/package.blood`, `cli/package.blood`, `cli/src/main.blood` (stub), and `core/src/lib.blood` containing:
  - `pub const ABI_VERSION: u32 = 1`
  - `@export pub fn bh_abi_version() -> u32`
  - A Blood unit test `test "abi version is 1" { assert bh_abi_version() == 1 }`.
  Also verify failing state first by asserting before implementation or running `blood test` prior to exporting `bh_abi_version`.

- [ ] **Step 4: Build `libbloodhound.dylib` and verify C linkage on macOS `arm64`**
  Run:
  ```bash
  blood test
  blood build core --emit cdylib --emit-header build/bloodhound.h -o build/libbloodhound.dylib
  ```
  Compile and run a 6-line temporary C probe with `clang` calling `bh_abi_version()` via `dlopen("build/libbloodhound.dylib", RTLD_NOW)` (matching how Firefox `ctypes.sys.mjs` loads it), asserting return value `1`. Remove temporary probe binary afterward.
  Expected: `blood test` passes and C `dlopen` probe exits `0`.

- [ ] **Step 5: Commit**
  ```bash
  git add toolchain.toml workspace.blood core/ cli/
  git commit -m "chore: bootstrap Bloodhound workspace and verify Blood cdylib ABI"
  ```

---

### Task 2: Core Domain Model & Workspace / Essentials / Split State Engine

**Files:**
- Create: `core/src/model.blood`
- Create: `core/src/state.blood`
- Test: `core/src/state.blood` (inline Blood `test` blocks)

**Interfaces:**
- Consumes: `core/src/lib.blood`
- Produces:
  - Structs/Enums in `core.model`: `Workspace { id: u64, name: str, icon: str, color: str, user_context_id: u32 }`, `TabFlags { pinned: bool, essential: bool, audible: bool, active: bool, exempt: bool, discarded: bool }`, `TabEntry { key: str, window_id: u64, workspace_id: u64, title: str, url: str, last_active_ms: u64, flags: TabFlags }`, `Essential { id: u64, key: str, title: str, url: str, user_context_id: u32 }`, `SplitGroup { id: u64, window_id: u64, workspace_id: u64, tab_keys: Vec<str>, ratios: Vec<f64> }`, `StateError` enum (`NotFound`, `SplitPaneLimitExceeded`, `DuplicateTab`, `InvalidRatio`, `CannotDeleteLastWorkspace`).
  - Methods on `CoreState` in `core.state`:
    - `CoreState.new() -> CoreState` (initializes 1 default workspace `"Personal"`, `user_context_id = 0`)
    - `CoreState.create_workspace(name: str, icon: str, color: str, user_context_id: u32) -> u64`
    - `CoreState.delete_workspace(id: u64) fails { StateError }` (reassigns any tabs to default workspace; fails if last workspace)
    - `CoreState.register_tab(window_id: u64, workspace_id: u64, key: str, title: str, url: str, now_ms: u64) fails { StateError }`
    - `CoreState.reconcile_restored_tab(window_id: u64, key: str, maybe_workspace_id: Option<u64>, maybe_user_context_id: Option<u32>, title: str, url: str, now_ms: u64) -> u64` (attaches orphaned/unknown tabs safely to default workspace)
    - `CoreState.switch_workspace(window_id: u64, workspace_id: u64) -> Vec<str> fails { StateError }` (returns visible tab keys for that window + workspace, keeping per-window isolation)
    - `CoreState.add_essential(key: str, title: str, url: str, user_context_id: u32) -> u64`
    - `CoreState.remove_essential(key: str) -> bool`
    - `CoreState.pin_tab(key: str, pinned: bool) fails { StateError }`
    - `CoreState.create_split(window_id: u64, workspace_id: u64, tab_keys: Vec<str>) -> u64 fails { StateError }`
    - `CoreState.add_split_pane(split_id: u64, tab_key: str) fails { StateError }`
    - `CoreState.remove_split_pane(split_id: u64, tab_key: str) -> bool fails { StateError }` (dissolves group when remaining panes `< 2`, returns `true` if dissolved)
    - `CoreState.resize_split(split_id: u64, ratios: Vec<f64>) fails { StateError }`

- [ ] **Step 1: Write failing tests for workspaces, multi-window filtering, essentials, reconciliation, and Split View limits**
  Add Blood `test` blocks covering:
  - `test "default workspace and container creation"`: verifies default workspace exists, creating `"Work"` with `user_context_id = 2` assigns distinct ID, deleting last workspace fails with `.CannotDeleteLastWorkspace`.
  - `test "multi-window workspace filtering keeps tabs per window"`: registers tabs across window 1 and window 2 in workspaces A and B; switching window 1 to B returns only window 1's workspace-B tabs without moving window 2's tabs.
  - `test "reconcile_restored_tab attaches orphaned workspace to default"`: *(Review Focus #4)* restores tab referencing deleted workspace ID `999`; asserts it attaches to default workspace (`id = 1`) and remains visible.
  - `test "split view enforces 4-pane cap and dissolves at 1 pane"`: *(Review Focus #5)* creates 2-pane split, adds 3rd and 4th panes (ratios normalize to `0.25` each), asserts 5th pane fails with `.SplitPaneLimitExceeded`; removes panes down to 1 and asserts split dissolves cleanly; asserts negative/zero ratio fails with `.InvalidRatio`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `blood test core`
  Expected: FAIL (types/functions not yet implemented).

- [ ] **Step 3: Implement `core/src/model.blood` and `core/src/state.blood`**
  Implement exact structs, enums, and `CoreState` methods. Enforce `MAX_SPLIT_PANES = 4`, always re-normalize split ratios to sum to `1.0` with `MIN_PANE_RATIO = 0.1`, and keep global Essentials shared across windows while regular/pinned tabs remain scoped to `(window_id, workspace_id)`.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `blood test core`
  Expected: PASS (all workspace, essentials, reconciliation, and split-view tests green).

- [ ] **Step 5: Commit**
  ```bash
  git add core/src/model.blood core/src/state.blood
  git commit -m "feat(core): add workspace, essentials, and split-view state engine"
  ```

---

### Task 3: Atomic Versioned Binary State Codec (`bloodhound-state.bin`)

**Files:**
- Create: `core/src/codec.blood`
- Test: `core/src/codec.blood` (inline Blood `test` blocks using `provide { std.sys.MemFs }`)

**Interfaces:**
- Consumes: `core.model.*` (`CoreState`, `Workspace`, `TabEntry`, `Essential`, `SplitGroup`)
- Produces:
  - Constants: `MAGIC: [u8; 4] = [0x42, 0x48, 0x4E, 0x44]` (`"BHND"`), `SCHEMA_VERSION: u16 = 1`
  - `CodecError` enum (`BadMagic`, `UnsupportedVersion(u16)`, `ChecksumMismatch`, `Truncated`, `Io(std.sys.IoError)`)
  - `encode_state(state: CoreState) -> std.bytes.Bytes`
  - `decode_state(data: [u8]) -> CoreState fails { CodecError }`
  - `save_atomic(path: str, state: CoreState) needs { std.sys.Fs } fails { CodecError }` (writes `<path>.tmp`, flushes, atomically renames to `<path>`)
  - `load_snapshot(path: str) -> CoreState needs { std.sys.Fs } fails { CodecError }`

- [ ] **Step 1: Write failing binary codec & corruption tests**
  Add Blood `test` blocks:
  - `test "encode and decode full CoreState round-trip"`: populates 2 workspaces, 3 tabs, 2 essentials, 1 3-pane split group; encodes and decodes; asserts exact equality on every field.
  - `test "save_atomic and load_snapshot via MemFs"`: uses `provide { std.sys.MemFs }`, saves snapshot, verifies no `.tmp` leftover and decoded state matches.
  - `test "corrupt, truncated, and future-version snapshots fail safely"`: *(Review Focus #1)* tests (a) bad magic bytes -> `.BadMagic`, (b) schema version `99` -> `.UnsupportedVersion(99)`, (c) flipped payload byte -> `.ChecksumMismatch`, (d) truncated buffer -> `.Truncated`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `blood test core`
  Expected: FAIL (`codec` module missing).

- [ ] **Step 3: Implement `core/src/codec.blood`**
  Binary frame layout: `[4B magic "BHND"][2B version LE][4B payload_len LE][4B crc32 LE][payload_bytes]`. Encode strings as `[4B len LE][utf8 bytes]`, integers little-endian, floats as IEEE-754 `u64` bits. Implement pure-Blood CRC32 (IEEE polynomial `0xEDB88320`) and `save_atomic` using write-to-`<path>.tmp` + rename.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `blood test core`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add core/src/codec.blood
  git commit -m "feat(core): add versioned CRC32 binary state codec with atomic persistence"
  ```

---

### Task 4: Tab Suspender Scheduler & macOS Memory Pressure Probe

**Files:**
- Create: `core/csrc/macos_mem.c`
- Modify: `core/package.blood` (add `ffi` block with `c_sources: ["csrc/macos_mem.c"]` and exported C symbols)
- Create: `core/src/suspender.blood`
- Test: `core/src/suspender.blood` (inline Blood `test` blocks with mocked `MemProbe`)

**Interfaces:**
- Consumes: `core.model.CoreState`, `core.model.TabEntry`, `core.model.SplitGroup`
- Produces:
  - C shim symbols in `macos_mem.c`:
    - `uint32_t bh_macos_mem_pressure_level(void)` (`0 = normal`, `1 = warn`, `2 = critical`, via `sysctlbyname("kern.memorystatus_vm_pressure_level", ...)`)
    - `uint64_t bh_macos_process_rss_bytes(void)` (via `proc_pid_rusage(getpid(), RUSAGE_INFO_V4, ...)`)
  - Blood `extern service MemProbe { fn pressure_level() -> u32 = "bh_macos_mem_pressure_level"; fn rss_bytes() -> u64 = "bh_macos_process_rss_bytes" }`
  - `SuspenderConfig { normal_idle_ms: u64 = 1_800_000, warn_idle_ms: u64 = 300_000, critical_idle_ms: u64 = 60_000, rss_soft_limit_bytes: u64 = 2_147_483_648 }`
  - `select_discard_candidates(state: CoreState, cfg: SuspenderConfig, now_ms: u64) -> Vec<str> needs { MemProbe }` (returns tab keys ordered oldest-first)

- [ ] **Step 1: Write failing suspender scheduler & exemption tests**
  Add Blood `test` blocks with a mocked `MemProbe` provider:
  - `test "suspends idle tabs past normal threshold ordered oldest-first"`: 3 idle tabs (40m, 35m, 10m) at `pressure = 0`; asserts `[oldest, second_oldest]` returned.
  - `test "tightens idle cutoff under warn and critical pressure"`: tab idle 90s is kept at `pressure = 0`, kept at `pressure = 1` (`warn_idle_ms = 300s`), and returned at `pressure = 2` (`critical_idle_ms = 60s`).
  - `test "never suspends protected tabs even under critical pressure"`: *(Review Focus #2)* creates 6 tabs idle 2 hours at `pressure = 2`: active tab, visible Split View pane tab, audible tab, Essential tab, workspace-pinned tab, user-exempt tab, plus a sole tab in a second window; asserts candidate list is empty (`[]`).
  - `test "skips already-discarded tabs"`: tab with `flags.discarded == true` is not returned again.

- [ ] **Step 2: Run test to verify it fails**
  Run: `blood test core`
  Expected: FAIL (`suspender` module missing).

- [ ] **Step 3: Implement `core/csrc/macos_mem.c`, update `core/package.blood`, and implement `core/src/suspender.blood`**
  Keep `macos_mem.c` under 40 lines using standard macOS `<sys/sysctl.h>`, `<libproc.h>`, `<unistd.h>` (with safe `0` fallback on non-macOS `#ifdef __APPLE__`). In `suspender.blood`, compute effective cutoff from `MemProbe.pressure_level()` and `MemProbe.rss_bytes() > cfg.rss_soft_limit_bytes`, build the set of active Split View pane keys for each window's active workspace, filter out all protected/sole/discarded tabs, and sort remaining keys by `last_active_ms` ascending.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `blood test core`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add core/csrc/macos_mem.c core/package.blood core/src/suspender.blood
  git commit -m "feat(core): add macOS memory-pressure tab suspender scheduler"
  ```

---

### Task 5: Instant Fuzzy Search Engine

**Files:**
- Create: `core/src/search.blood`
- Test: `core/src/search.blood`

**Interfaces:**
- Consumes: `core.model.CoreState`
- Produces:
  - `@derive(Copy, Eq, Show) pub enum SearchKind { Tab, Workspace, Essential }`
  - `pub struct SearchHit { kind: SearchKind, id_or_key: str, title: str, subtitle: str, score: i32 }`
  - `fuzzy_score(query: str, target: str) -> Option<i32>`
  - `search_state(state: CoreState, query: str, limit: u64) -> Vec<SearchHit>`

- [ ] **Step 1: Write failing fuzzy search tests**
  Add Blood `test` blocks:
  - `test "exact prefix outranks scattered subsequence"`: queries `"git"` against `"GitHub — Blood"` and `"Going into town"`; asserts `"GitHub — Blood"` scores higher and ranks first.
  - `test "case-insensitive matching across tabs, workspaces, and essentials"`: queries `"wRk"` and finds workspace `"Work"` plus matching tab URLs.
  - `test "empty query returns most recently active tabs up to limit"`: asserts ordering by `last_active_ms` descending and respects `limit`.
  - `test "non-matching query returns empty list"`: queries `"zzzzzz"` and asserts empty result.

- [ ] **Step 2: Run test to verify it fails**
  Run: `blood test core`
  Expected: FAIL (`search` module missing).

- [ ] **Step 3: Implement `core/src/search.blood`**
  Implement ASCII-lowercased subsequence scoring with bonuses for start-of-string (`+20`), word-boundary after space/`/`/`-`/`_` (`+12`), consecutive character match (`+8`), and length penalty (`-1` per gap). Rank hits by `score` descending (tie-break by `last_active_ms` descending), truncated to `limit`.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `blood test core`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add core/src/search.blood
  git commit -m "feat(core): add in-memory fuzzy search engine for tabs and workspaces"
  ```

---

### Task 6: Versioned C ABI (`ffi.blood`) & `libbloodhound.dylib` C Integration Harness

**Files:**
- Create: `core/src/ffi.blood`
- Modify: `core/src/lib.blood`
- Create: `core/tests/ffi_smoke.c`

**Interfaces:**
- Consumes: `core.model`, `core.state`, `core.codec`, `core.suspender`, `core.search`
- Produces: Exported C ABI symbols in `libbloodhound.dylib` + `build/bloodhound.h`:
  - `uint32_t bh_abi_version(void)` -> returns `1`
  - `uint64_t bh_init(const char* profile_dir)` -> returns opaque handle (`0` on fatal error), loads `bloodhound-state.bin` if valid or starts clean default state on missing/corrupt snapshot
  - `void bh_destroy(uint64_t handle)`
  - `int32_t bh_state_save(uint64_t handle)` -> `0` on success, negative error code on failure
  - `int32_t bh_workspace_create(uint64_t handle, const char* name, const char* icon, const char* color, uint32_t user_context_id, uint64_t* out_id)`
  - `char* bh_workspace_list_json(uint64_t handle)` (caller frees via `bh_str_free`)
  - `char* bh_workspace_switch_json(uint64_t handle, uint64_t window_id, uint64_t workspace_id)`
  - `int32_t bh_tab_upsert(uint64_t handle, uint64_t window_id, uint64_t workspace_id, uint32_t user_context_id, const char* key, const char* title, const char* url, uint64_t now_ms, uint32_t flags_bitmask)`
  - `int32_t bh_tab_close(uint64_t handle, const char* key)`
  - `int32_t bh_essential_set(uint64_t handle, const char* key, const char* title, const char* url, uint32_t user_context_id, uint32_t enabled)`
  - `int32_t bh_split_mutate(uint64_t handle, uint64_t window_id, uint64_t workspace_id, const char* op_json)` (`create` / `add` / `remove` / `resize`)
  - `char* bh_suspender_poll_json(uint64_t handle, uint64_t now_ms, uint64_t normal_ms, uint64_t warn_ms, uint64_t critical_ms)`
  - `char* bh_search_json(uint64_t handle, const char* query, uint64_t limit)`
  - `void bh_str_free(char* ptr)`

- [ ] **Step 1: Write failing C integration smoke test (`core/tests/ffi_smoke.c`)**
  Uses `dlopen` to load `build/libbloodhound.dylib`, verifies `bh_abi_version() == 1`, initializes against a temp directory, creates a workspace, registers 3 tabs, triggers split creation and rejects a 5th pane, polls suspender, runs a fuzzy search, saves and reloads across `bh_destroy` + `bh_init`, frees all strings with `bh_str_free`, and verifies corrupt-file recovery on `bh_init`.

- [ ] **Step 2: Verify C harness fails before `ffi.blood` exists**
  Run: `blood build core --emit cdylib -o build/libbloodhound.dylib && clang core/tests/ffi_smoke.c -o build/ffi_smoke && ./build/ffi_smoke`
  Expected: FAIL (missing exported symbols).

- [ ] **Step 3: Implement `core/src/ffi.blood` and wire exports in `core/src/lib.blood`**
  Implement global handle registry protecting `CoreState` instances, clean UTF-8 C string conversion, null-pointer guards on every entry point, minimal deterministic JSON encoder for list/search/poll responses (avoids complex nested C structs across `ctypes.sys.mjs`), and `bh_str_free`.

- [ ] **Step 4: Build `libbloodhound.dylib` and run both `blood test` and `ffi_smoke`**
  Run:
  ```bash
  blood test core
  blood build core --emit cdylib --emit-header build/bloodhound.h -o build/libbloodhound.dylib
  clang core/tests/ffi_smoke.c -o build/ffi_smoke && ./build/ffi_smoke
  ```
  Expected: All Blood tests pass and `ffi_smoke` exits `0`.

- [ ] **Step 5: Commit**
  ```bash
  git add core/src/ffi.blood core/src/lib.blood core/tests/ffi_smoke.c
  git commit -m "feat(core): expose versioned C ABI and verify libbloodhound.dylib via C smoke test"
  ```

---

### Task 7: `bloodhound` Build & Patch CLI + Hardening Configs

**Files:**
- Create: `config/mozconfig.artifact.tmpl`
- Create: `config/mozconfig.release.tmpl`
- Create: `config/policies.json`
- Create: `config/bloodhound-prefs.js`
- Create: `cli/src/config.blood`
- Create: `cli/src/patcher.blood`
- Create: `cli/src/builder.blood`
- Modify: `cli/src/main.blood`
- Test: `cli/src/config.blood`, `cli/src/patcher.blood`, `cli/src/main.blood`

**Interfaces:**
- Consumes: `toolchain.toml`, `core/` package, `patches/series`
- Produces: Executable `bloodhound` supporting:
  - `bloodhound fetch` (clones/updates `vendor/firefox` at pinned commit from `toolchain.toml`)
  - `bloodhound patch apply` / `bloodhound patch export` / `bloodhound patch status`
  - `bloodhound build core` (compiles `build/libbloodhound.dylib` + `build/bloodhound.h`)
  - `bloodhound build dev` (builds core, applies patches, writes artifact `mozconfig`, runs `./mach build`, copies `libbloodhound.dylib`, `policies.json`, and `bloodhound-prefs.js` into `Bloodhound.app`, ad-hoc signs dylib)
  - `bloodhound build release` (same with stripped optimized `arm64` release `mozconfig` + ad-hoc `codesign --force --deep -s -`)
  - `bloodhound run` (launches built `.app` with isolated dev profile under `profiles/dev`)
  - `bloodhound clean`

- [ ] **Step 1: Write failing CLI config, arg-parser, and patch-queue tests**
  Add Blood `test` blocks:
  - `test "parse CLI commands"`: verifies `fetch`, `patch apply`, `patch export`, `build core`, `build dev`, `build release`, `run`, `clean`, and rejects unknown subcommands with non-zero exit status.
  - `test "render artifact vs release mozconfig"`: verifies artifact config includes `--enable-artifact-builds` and omits `--enable-lto`; release config includes `--enable-optimize`, `--disable-debug`, `--disable-crashreporter`, `--disable-updater`, `--disable-eme`, `MOZ_TELEMETRY_REPORTING=`, and `--target=aarch64-apple-darwin`.
  - `test "policies.json disables bloat while preserving Firefox Sync"`: verifies `DisableTelemetry: true`, `DisableFirefoxStudies: true`, `Pocket: false`, `FirefoxHome.SponsoredTopSites: false`, `GenerativeAI.Enabled: false`, and confirms `DisableFirefoxAccounts` is NOT `true`.
  - `test "patch apply and rollback on temp git repo"`: creates a temporary git repo, applies 2 ordered fixture patches from a `series` file, verifies clean apply, then verifies a conflicting patch cleanly aborts without leaving partial dirty state.

- [ ] **Step 2: Run test to verify it fails**
  Run: `blood test cli`
  Expected: FAIL.

- [ ] **Step 3: Create `config/*` files and implement `cli/src/{config,patcher,builder,main}.blood`**
  Write the 4 config files (`mozconfig.artifact.tmpl`, `mozconfig.release.tmpl`, `policies.json`, `bloodhound-prefs.js` including default suspender threshold prefs `bloodhound.suspender.normalIdleMs`, `warnIdleMs`, `criticalIdleMs`, plus `sidebar.verticalTabs = true`, `browser.ml.chat.enabled = false`, telemetry/Pocket/sponsored off). Implement CLI modules using `git apply --check` / `git am` (or clean `git apply` + commit markers for `patch export`).

- [ ] **Step 4: Run CLI tests and verify binary builds**
  Run:
  ```bash
  blood test cli
  blood build cli -o build/bloodhound
  ./build/bloodhound --help
  ```
  Expected: All CLI tests pass and `--help` lists all subcommands.

- [ ] **Step 5: Commit**
  ```bash
  git add config/ cli/
  git commit -m "feat(cli): implement bloodhound build/patch CLI and Firefox hardening configs"
  ```

---

### Task 8: Thin Firefox Chrome UI Layer (`chrome/*`) & Privileged Bridge

**Files:**
- Create: `chrome/jar.mn`
- Create: `chrome/modules/BloodhoundBridge.sys.mjs`
- Create: `chrome/modules/BloodhoundWorkspaces.sys.mjs`
- Create: `chrome/modules/BloodhoundSplitView.sys.mjs`
- Create: `chrome/modules/BloodhoundSuspender.sys.mjs`
- Create: `chrome/content/bloodhound-sidebar.js`
- Create: `chrome/content/bloodhound-sidebar.css`
- Create: `chrome/tests/bridge_and_ui.test.mjs`

**Interfaces:**
- Consumes: `libbloodhound.dylib` C ABI from Task 6; Firefox privileged APIs (`ctypes.sys.mjs`, `ContextualIdentityService`, `SessionStore`, `gBrowser`, `Services.prefs`).
- Produces:
  - `BloodhoundBridge`: `init(profilePath, dylibPath)` (returns `{ ok, degradedReason }`), `createWorkspace`, `listWorkspaces`, `switchWorkspace`, `upsertTab`, `closeTab`, `setEssential`, `mutateSplit`, `pollSuspender`, `search`, `shutdown`.
  - `BloodhoundWorkspaces`: maps workspace IDs <-> Firefox `userContextId`, persists stable `bhTabKey` via `SessionStore.setTabValue`, filters visible tabs per window, opens new tabs in active workspace container, recovers orphaned containers/tabs.
  - `BloodhoundSplitView`: toggles CSS split container on `#tabbrowser-tabpanels`, supports `1..=4` native `<browser>` panes with drag-resizable dividers, keeps active pane focus & DevTools working.
  - `BloodhoundSuspender`: polls `BloodhoundBridge.pollSuspender()` every 30s and calls `gBrowser.discardBrowser(tab)` for returned tab keys.
  - `bloodhound-sidebar.js` & `.css`: single-toolbar sidebar controller (expanded / icon-collapsed / compact auto-hide on edge hover or `Cmd+Shift+S`), global Essentials grid, per-workspace pinned tabs, workspace switcher bar, and `Cmd+K` instant Blood fuzzy quick-switcher.

- [ ] **Step 1: Write failing JS unit tests (`chrome/tests/bridge_and_ui.test.mjs`)**
  Using standard Node (`node --test` if available, or `python3`/SpiderMonkey fallback — check in execution; write pure ESM test runner):
  - `test "BloodhoundBridge fails soft when dylib missing or ABI version != 1"`: *(Review Focus #3)* mocks `ctypes.open` throwing or returning `bh_abi_version() === 99`; asserts `init()` returns `{ ok: false, degradedReason }` and never throws into window startup.
  - `test "BloodhoundWorkspaces recovers missing container and attaches orphaned tab"`: *(Review Focus #4)* mocks `ContextualIdentityService` missing container `5`; verifies workspace re-creates/re-binds container and orphaned restored tab lands in default workspace.
  - `test "BloodhoundSplitView enforces 4-pane cap and updates flex ratios"`: verifies adding 5th pane is rejected cleanly and removing down to 1 removes split mode class.
  - `test "BloodhoundSuspender discards only tab keys returned by Blood core"`: verifies `gBrowser.discardBrowser` is invoked for exact returned keys and skips missing tabs safely.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test chrome/tests/bridge_and_ui.test.mjs` (or fallback JS runner verified in step 1).
  Expected: FAIL (modules missing).

- [ ] **Step 3: Implement `chrome/jar.mn`, `chrome/modules/*.sys.mjs`, and `chrome/content/bloodhound-sidebar.{js,css}`**
  Keep JS deliberately thin and event-driven—no state duplication outside `libbloodhound.dylib`, no heavy CSS `backdrop-filter` blur or continuous animations. Ensure compact auto-hide expands the sidebar smoothly when an extension popup anchors to a toolbar button inside the sidebar.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `node --test chrome/tests/bridge_and_ui.test.mjs`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add chrome/
  git commit -m "feat(chrome): add thin BloodhoundBridge, container workspaces, split view, suspender, and sidebar UI"
  ```

---

### Task 9: Minimal Firefox Patch Queue (`patches/*`), Artifact Build & End-to-End Verification

**Files:**
- Create: `patches/series`
- Create: `patches/0001-register-bloodhound-chrome.patch`
- Create: `patches/0002-single-toolbar-sidebar.patch`
- Create: `patches/0003-extensions-popup-anchor.patch`
- Create: `patches/0004-split-view-tabpanels.patch`

**Interfaces:**
- Consumes: `build/bloodhound` CLI (Task 7), `build/libbloodhound.dylib` (Task 6), `chrome/*` (Task 8), `config/*` (Task 7), pinned `vendor/firefox` Rapid Release tree.
- Produces: Cleanly applying 4-patch queue, runnable ad-hoc-signed `Bloodhound.app` built via `./build/bloodhound build dev`, and verified end-to-end checklist.

- [ ] **Step 1: Fetch pinned Firefox Rapid Release tree and verify baseline artifact build**
  Run:
  ```bash
  ./build/bloodhound fetch
  ./build/bloodhound build dev
  ```
  Verify upstream artifact build completes cleanly before applying custom patches (confirms Mozilla Taskcluster artifacts match the pinned commit).

- [ ] **Step 2: Author and export the 4 minimal JS/CSS/XUL patches**
  Inspect the pinned Firefox tree's exact `browser/base/content/browser.xhtml`, `browser/components/sidebar/sidebar-main.mjs`, `browser/modules/ExtensionsUI.sys.mjs`, `browser/installer/package-manifest.in`, and `browser/moz.build`.
  Apply the minimal edits for:
  1. `0001-register-bloodhound-chrome.patch`: register `chrome/jar.mn`, copy `libbloodhound.dylib` into `Contents/MacOS/`, bundle `policies.json` + `bloodhound-prefs.js`.
  2. `0002-single-toolbar-sidebar.patch`: move URL bar, nav buttons, and extension toolbar container into the vertical sidebar + compact auto-hide wrapper.
  3. `0003-extensions-popup-anchor.patch`: anchor `ExtensionsUI` popups cleanly relative to sidebar geometry (including forcing sidebar reveal during popup display in compact mode).
  4. `0004-split-view-tabpanels.patch`: minimal CSS/XUL flex container hook on `#tabbrowser-tabpanels` driven by `BloodhoundSplitView.sys.mjs`.
  Export cleanly with `./build/bloodhound patch export`, reset `vendor/firefox`, and verify `./build/bloodhound patch apply` succeeds with zero fuzz/warnings.

- [ ] **Step 3: Rebuild Bloodhound dev app and verify `libbloodhound.dylib` loads cleanly**
  Run:
  ```bash
  ./build/bloodhound build dev
  ./build/bloodhound run
  ```
  Verify in Browser Console / stdout logs:
  - `BloodhoundBridge` initialized with `ABI v1` (no degraded fallback).
  - `bloodhound-state.bin` written atomically inside `profiles/dev/`.
  - `about:policies` confirms telemetry, Pocket, Studies, sponsored content, and AI widgets are disabled while Firefox Sync remains available.

- [ ] **Step 4: Run end-to-end verification checklist (extensions, workspaces, split view, suspender, startup/RAM)**
  Verify all v1 goals live in `Bloodhound.app`:
  - Install a real Firefox WebExtension from AMO (e.g., uBlock Origin or Dark Reader); verify icon appears in sidebar toolbar and popup opens anchored cleanly next to the sidebar in both expanded and compact modes.
  - Create two container-backed Workspaces (`Personal` and `Work`), log into or set distinct cookies on a test site in each, switch workspaces, verify instant tab filtering and cookie isolation, and verify global Essentials stay visible across both.
  - Open 2, 3, and 4 tabs in Split View; drag-resize dividers; verify 5th pane is cleanly rejected; verify DevTools/context menu work in every pane; close panes back to 1 and confirm clean exit from split mode.
  - Set `bloodhound.suspender.normalIdleMs = 15000` in dev profile; open an idle tab and an audible/pinned tab; confirm after 15s only the idle tab discards (`discarded` state) while protected tabs stay loaded.
  - Quit and relaunch `Bloodhound.app`; verify workspaces, essentials, split layout, and tab history restore cleanly.

- [ ] **Step 5: Commit patches and verify full test suite**
  Run:
  ```bash
  blood test
  ./build/ffi_smoke
  node --test chrome/tests/bridge_and_ui.test.mjs
  ./build/bloodhound patch status
  git add patches/
  git commit -m "feat(patches): add minimal Firefox Rapid Release patch queue for Bloodhound v1"
  ```
  Expected: Every automated test passes and patch queue applies cleanly from scratch.

---

## Verification Plan

### Automated Tests
1. **Blood Core & CLI Unit Tests:** `blood test` (covers `core/src/{state,codec,suspender,search}.blood` with `MemFs` & mocked `MemProbe`, plus `cli/src/{config,patcher,main}.blood`).
2. **C ABI Native Library Smoke Test:** `blood build core --emit cdylib --emit-header build/bloodhound.h -o build/libbloodhound.dylib && clang core/tests/ffi_smoke.c -o build/ffi_smoke && ./build/ffi_smoke`.
3. **Firefox Chrome Module Unit Tests:** `node --test chrome/tests/bridge_and_ui.test.mjs` (covers ABI fail-soft, container recovery, split-view limits, suspender actuator).
4. **Patch Queue Clean-Apply Check:** `./build/bloodhound patch status` and fresh `patch apply` on clean pinned Firefox commit.

### Manual Verification (in launched `Bloodhound.app`)
1. **WebExtensions:** Install an AMO extension; verify toolbar button renders inside single-toolbar sidebar and popup anchors accurately in both expanded and compact auto-hide modes.
2. **Container Workspaces & Essentials:** Verify cookie isolation across two workspaces, global Essentials visible across both, per-workspace pinned tabs isolated per workspace, and multi-window switching stays per-window.
3. **Split View:** Open up to 4 panes side by side, resize dividers, verify 5th pane rejected cleanly, verify context menus & DevTools work inside split panes, dissolve back to 1 pane cleanly.
4. **Smart Tab Suspender:** Verify idle tabs discard automatically while active, visible split-pane, audible, pinned/essential, and exempt tabs remain loaded; measure RSS drop in Activity Monitor.
5. **Bloat Stripping & Persistence:** Verify `about:policies` blocks telemetry/Pocket/Studies/sponsored/AI while keeping Mozilla Sync available; verify restart restores workspaces, essentials, splits, and tab back/forward history intact.
6. **Optional Release Build Check:** After dev verification passes, `./build/bloodhound build release` produces a stripped, LTO-optimized, ad-hoc-signed `arm64` `Bloodhound.app`.
