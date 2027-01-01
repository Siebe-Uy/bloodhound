# Bloodhound Browser — Design Specification (v1)

**Date:** 2027-01-01
**Status:** Ready for Approval

---

## 1. Intent & Why

Bloodhound is an optimized, non-Chromium desktop browser built on top of Firefox so Firefox WebExtensions work natively, featuring a Zen Browser–inspired single-sidebar workflow and powered at its tooling and core logic layers by the **Blood** systems programming language (`anomalyco/blood`).

The motivation is to build a noticeably leaner, faster browser than stock Firefox and Zen by attacking four concrete bottlenecks at once:
1. **RAM usage** — aggressively suspending idle tabs under a native, macOS memory-pressure-aware Blood scheduler.
2. **UI and sidebar responsiveness** — replacing sprawling browser-chrome JavaScript state logic with a thin UI shell backed by an in-process compiled Blood library (`libbloodhound.dylib`) with zero garbage-collection pauses.
3. **Startup time** — trimming Firefox's built-in startup services/widgets and using fast binary state persistence in Blood.
4. **Firefox bloat** — stripping telemetry, Pocket, sponsored content, studies, AI widgets, auto-updater, and EME/Widevine via build flags, minimal patches, policies, and locked default preferences.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals (v1)
- **Full Firefox WebExtensions compatibility:** Standard `.xpi` / AMO extensions install, run, render popups cleanly relative to the sidebar toolbar, and access standard WebExtension APIs (including `browser.sessions` and `cookieStoreId` containers) without workarounds.
- **Zen-inspired single-toolbar workflow:**
  - **Single-toolbar vertical sidebar:** URL bar, navigation controls, WebExtension toolbar icons, and vertical tabs all live inside the collapsible sidebar. Compact auto-hide mode collapses the entire sidebar cleanly for maximum viewport space.
  - **Container-backed Workspaces:** Each workspace maps to a Firefox Container (`userContextId` via `ContextualIdentityService`) so logins and cookies stay isolated across workspaces (e.g., Work vs. Personal), with instant switching.
  - **Global Essentials + Per-Workspace Pinned Tabs:** A compact global Essentials icon strip anchored at the top of the sidebar (shared across workspaces), with per-workspace pinned tabs below it and regular tabs underneath.
  - **Split View:** A flat side-by-side strip of **up to 4 resizable panes**, rendered using Firefox's native `<browser>` elements so extensions, DevTools, and context menus work natively in every pane.
- **Smart tab suspender:** Automatic idle-tab unloading driven by Blood's native scheduler (tracking tab activity, exemptions, and macOS memory pressure/RSS), discarding idle tabs via Firefox's native `gBrowser.discardBrowser(tab)` while preserving workspace/split metadata.
- **Genuine Blood ownership:** Blood owns both the build/patch CLI (`bloodhound`) and the compiled in-process core library (`libbloodhound.dylib`) responsible for workspace/essentials/split state, atomic binary persistence, tab suspension scheduling, macOS memory probing, and instant fuzzy search.
- **Fast day-to-day development:** Support Firefox artifact builds so Blood + UI changes rebuild and launch in seconds without 60-minute C++ compiles, alongside full stripped `arm64` release builds.
- **macOS Apple Silicon (`arm64`) local builds first:** Ship ad-hoc-signed local `Bloodhound.app` bundles for macOS `arm64`, while keeping Blood core logic cleanly abstracted for future Linux/Windows/x86_64 ports.

### Non-Goals (v1)
- Zen Mods marketplace, custom theme engines, or heavy visual effects (acrylic blur, animated gradients).
- Glance link previews.
- Custom cloud sync service (stock Mozilla Firefox Sync is kept available, dormant unless signed in).
- Arbitrary nested grid/tree Split View layouts (v1 is a flat horizontal strip of up to 4 panes).
- Public release distribution infrastructure (Universal `arm64`+`x86_64` binaries, Apple Developer signing/notarization, Mozilla auto-updater).
- EME / Widevine DRM playback (stripped by default; macOS custom Firefox forks require a paid Google VMP license).
- Linux and Windows build/packaging pipelines.
- Writing a custom rendering engine or replacing Gecko.

### Anti-Goals (Failure Conditions)
- **Broken Firefox extensions:** Misplaced extension popups, broken `browser.sessions` / container APIs, or blocked AMO installs.
- **Re-bloating the chrome layer:** Rebuilding Zen's large JS/CSS chrome surface inside Firefox in a way that hurts startup or frame timing.
- **Unrebaseable Firefox fork:** Invasive C++/Rust patches or dozens of scattered edits across Firefox core that make upstream security updates painful.
- **Token Blood usage:** Leaving core state, search, or memory-management logic in JS while using Blood only as a thin wrapper.
- **Slow daily iteration:** Requiring full C++ Firefox recompiles to test Blood or sidebar UI changes.

---

## 3. Constraints

1. **No embeddable desktop Gecko C API with WebExtensions:** Mozilla does not provide a desktop embedding library that runs Firefox WebExtensions (GeckoView is Android-only). Firefox itself must remain the browser runtime.
2. **Blood is pre-alpha:** `anomalyco/blood` has no backward-compatibility guarantees prior to 1.0. Bloodhound must pin a specific Blood compiler commit, keep the C-ABI surface small and explicitly versioned, and avoid unaudited Blood stdlib networking/crypto modules (Gecko handles all web networking and TLS).
3. **Privileged FFI boundary:** `libbloodhound.dylib` is loaded strictly from Firefox's privileged chrome context via `ctypes.sys.mjs`. Web content and WebExtensions never get access to `ctypes` or the native library.
4. **Artifact-build parity:** Firefox `--enable-artifact-builds` downloads precompiled Gecko C++/Rust binaries tied to Mozilla Taskcluster trees and only rebuilds JS/CSS/XUL chrome. Keeping v1 Firefox customizations strictly to `mozconfig` + JS/CSS/XUL patches preserves 100% behavioral parity between fast artifact dev builds and full stripped release builds.

---

## 4. Approaches Considered

### Approach 1: Lean Patch-Based Firefox Fork + In-Process Blood Core + Blood Build CLI *(Chosen)*
Build a minimal patch-based fork of upstream Firefox (replacing Node/Surfer with a Blood CLI), and load a compiled Blood shared library (`libbloodhound.dylib` via `blood build --emit cdylib`) directly in-process inside Firefox chrome via `ctypes.sys.mjs`.
- **Pros:** Satisfies all four optimization targets (compile-time bloat stripping + LTO in release builds, native macOS RAM pressure tracking + tab suspension, zero-GC compiled Blood state/search core, ultra-thin UI); 100% native Firefox WebExtensions; clean layout patches; fast daily dev via artifact builds.
- **Cons:** Requires maintaining a small `.patch` queue across Firefox upgrades; full release builds require Mozilla's build toolchain and ~40 GB disk space.

### Approach 2: Packaged Firefox Runtime + Blood Core & AutoConfig Shell
Package an official prebuilt Firefox binary into `Bloodhound.app`, disable bloat via `policies.json` and locked prefs, and inject `libbloodhound.dylib` + the UI via AutoConfig.
- **Pros:** Runnable app in minutes with zero Firefox source checkout or C++ compilation; full extension support.
- **Cons:** Cannot strip Firefox subsystems at compile time (runtime disable only); AutoConfig UI hooks are more brittle across upstream UI updates than explicit patches.

### Approach 3: Native Blood `pkg/ui` Window Shell Wrapping Frameless Firefox
Build the entire window frame, sidebar, and split view in Blood's `pkg/ui`, hosting frameless Firefox windows inside it.
- **Pros:** Maximum Blood code; zero XUL sidebar overhead.
- **Cons:** Cross-process macOS window reparenting/synchronization reliably breaks WebExtension popups, context menus, DevTools docking, drag-and-drop, and focus—directly violating the extension requirement.

**Why Approach 1 won:** It is the only approach that meets all four optimization goals (including real compile-time bloat stripping and clean native sidebar/split-view hooks) while keeping Firefox WebExtensions 100% intact.

---

## 5. System Architecture

```
+-------------------------------------------------------------------+
|  bloodhound CLI (Blood)                                           |
|  - Fetches pinned Firefox Rapid Release source                    |
|  - Applies / exports ordered JS/CSS/XUL .patch queue              |
|  - Builds libbloodhound.dylib (`blood build --emit cdylib`)       |
|  - Generates .mozconfig (artifact dev vs. stripped arm64 release) |
|  - Invokes ./mach build and bundles ad-hoc-signed Bloodhound.app  |
+-------------------------------------------------------------------+
                                 |
                                 v
+-------------------------------------------------------------------+
|  Bloodhound.app (Stripped Firefox Runtime, macOS arm64)           |
|                                                                   |
|  +-----------------------------+   +---------------------------+  |
|  | Thin Chrome UI (JS/CSS/XUL) |   | Gecko Engine & Extensions |  |
|  | - Single-toolbar sidebar    |   | - WebExtensions runtime   |  |
|  |   (URL, nav, ext icons,     |   | - ContextualIdentity      |  |
|  |    compact auto-hide)       |   | - Native SessionStore     |  |
|  | - Container Workspaces      |   | - Native <browser> panes  |  |
|  | - Essentials + pinned tabs  |   | - Stock Firefox Sync      |  |
|  | - Flat Split View (<=4)     |   | - Networking / TLS / DOM  |  |
|  | - Tab discard actuator      |   +---------------------------+  |
|  +--------------+--------------+                                  |
|                 | ctypes.sys.mjs (C ABI)                          |
|                 v                                                 |
|  +-------------------------------------------------------------+  |
|  | libbloodhound.dylib (Blood, compiled --emit cdylib)         |  |
|  | - Workspace / Essentials / Split-View State Engine (sidecar)|  |
|  | - Fast Binary State Store (atomic local snapshot)           |  |
|  | - Tab Suspender Scheduler + macOS Memory Pressure Probe     |  |
|  | - Instant Fuzzy Search Index (tabs, workspaces, essentials) |  |
|  +-------------------------------------------------------------+  |
+-------------------------------------------------------------------+
```

### Component Breakdown

1. **`core/` — `libbloodhound` (Blood `cdylib`)**
   - Configured via `package.blood`, exporting a minimal, explicitly versioned C ABI (`@export`) and generated C header (`--emit-header`).
   - **Sidecar State Engine *(Our call)*:** `libbloodhound` acts as a fast sidecar owning Bloodhound metadata—workspace catalog (id, name, icon/color, mapped Firefox `userContextId`), per-window workspace membership and tab order, global Essentials (default container unless overridden), per-workspace pinned tabs, and flat Split View groups (up to 4 panes + split ratios). Firefox's native `SessionStore` continues to own tab URLs, back/forward history, form state, and `browser.sessions` extension compatibility; tabs bind to Bloodhound metadata via stable tab keys (`SessionStore.setTabValue` / `permanentKey`).
   - **Multi-Window Semantics *(Our call)*:** The workspace catalog and global Essentials are shared across all open windows via Blood core. Regular and workspace-pinned tabs belong to the window where they were opened (tagged with their workspace ID), and switching workspaces filters that window's visible tabs—avoiding fragile cross-window tab teleportation in v1.
   - **Binary Persistence:** Writes compact, versioned binary snapshots (`bloodhound-state.bin`) atomically to the Firefox profile directory (debounced), eliminating heavy JSON churn for Bloodhound metadata.
   - **Tab Suspender & macOS Memory Probe:** Tracks per-tab last-active timestamps and exemption flags (active tab, any visible Split View pane, audible tab, Essential/pinned tab, user-exempt). Queries macOS memory pressure and process RSS via Blood `extern service` (using a minimal C shim compiled through `package.blood` `ffi.common.c_sources` where needed for macOS Mach/GCD structs *(Our call)*) and returns eligible tab IDs for Firefox to discard.
   - **Fuzzy Search Engine:** Maintains an in-memory Blood index over open tabs, workspaces, and essentials for sub-millisecond keyboard switching.

2. **`cli/` — `bloodhound` Build & Patch Tool (Blood executable)**
   - Replaces Node/Surfer with a single fast Blood binary.
   - Commands: `fetch` (clone/checkout pinned Firefox Rapid Release commit), `patch apply` / `patch export` / `patch status`, `build core` (compile `libbloodhound.dylib`), `build dev` (artifact build + install `libbloodhound.dylib` into the build output), `build release` (full stripped optimized `arm64` build + ad-hoc-signed `Bloodhound.app`), `run` (launch with isolated dev profile), `clean`.

3. **`patches/` — Minimal Ordered Firefox Patch Queue**
   - **Release Train & Patch Surface *(Our call)*:** Targets a pinned **Firefox Rapid Release** commit with Taskcluster artifact-build support, and **patches/extends Firefox's native vertical-tabs foundation (`sidebar-main` / `tabbrowser`)** rather than replacing `tabbrowser` from scratch. Patches are restricted to `mozconfig`, JS, CSS, and XUL only—no C++/Rust Gecko patches in v1—so artifact dev builds and full release builds stay behaviorally identical.
   - Registers Bloodhound's `chrome/` modules and bundles `libbloodhound.dylib` inside `Bloodhound.app/Contents/MacOS/`.
   - Reparents the URL bar, navigation controls, and WebExtension toolbar buttons into the single-toolbar vertical sidebar, with compact auto-hide collapsing the entire sidebar on hover/shortcut.
   - Hooks `ExtensionsUI` popup anchoring so WebExtension popups open cleanly adjacent to the sidebar toolbar (both expanded and compact-revealed).
   - Adds flat horizontal Split View container support inside `#tabbrowser-tabpanels` (up to 4 native `<browser>` panes with drag-resizable dividers).

4. **`chrome/` — Thin Firefox Privileged UI Layer (JS / CSS)**
   - `BloodhoundBridge.sys.mjs`: Loads `libbloodhound.dylib` from `Contents/MacOS/` via `ctypes.sys.mjs`, validates ABI version on init, and exposes thin typed wrappers.
   - Wires Firefox `ContextualIdentityService` to Bloodhound Workspaces (creating/reusing containers per workspace and routing new tabs/external links into the active workspace's container).
   - Renders the single-toolbar vertical sidebar (expanded, collapsed, compact auto-hide), top global Essentials strip (default container), per-workspace pinned tabs, regular tabs, workspace switcher, and flat Split View panes.
   - Forwards tab lifecycle events (`TabOpen`, `TabClose`, `TabSelect`, `TabAttrModified`, `SSWindowStateReady`) to `libbloodhound` and executes `gBrowser.discardBrowser(tab)` when Blood's suspender scheduler flags idle tabs.

5. **`config/` — Bloat Stripping & Hardening**
   - `mozconfig.artifact` (fast daily dev) and `mozconfig.release` (`arm64` optimized release stripping telemetry, crash reporter, auto-updater, EME/Widevine DRM, and enabling LTO/Apple Silicon tuning).
   - Bundled `distribution/policies.json` disabling telemetry, Firefox Studies, Pocket, sponsored top sites/stories, and AI chatbot widgets (while keeping stock Mozilla Firefox Sync available when signed in).
   - Default `bloodhound-prefs.js` tuning startup, memory caches, and disabling remaining non-essential background services.

---

## 6. Decisions Summary

### Decided by User
- **Goal:** Optimized non-Chromium browser written in Blood targeting RAM usage, UI/sidebar responsiveness, startup time, and removing Firefox bloat.
- **Engine & Extensions:** Firefox-based so Firefox WebExtensions work natively.
- **Architecture:** Approach 1 — lean patch-based Firefox fork + in-process Blood native core (`libbloodhound.dylib`) + Blood build CLI.
- **Workspaces & Essentials:** Container-backed workspaces (`ContextualIdentityService`), global Essentials at top of sidebar, per-workspace pinned tabs below.
- **Toolbar & Split View:** Single-toolbar vertical sidebar (URL bar, nav, extension icons inside sidebar; compact auto-hide hides the whole sidebar) and flat side-by-side Split View (up to 4 resizable panes).
- **Platform & Release Scope:** macOS Apple Silicon (`arm64`) local builds first, ad-hoc signed, auto-updater stripped.
- **Borderline Firefox Features:** Keep stock Mozilla Firefox Sync (dormant unless signed in); strip EME/Widevine DRM by default.
- **Deferred from v1:** Zen Mods/heavy visual effects, Glance previews, custom cloud sync, Linux/Windows packaging, public Universal/notarized distribution.

### Settled Engineering Calls *(Our Calls — Please Check)*
1. **`SessionStore` sidecar model:** `libbloodhound` stores Bloodhound metadata in a fast binary sidecar linked by stable tab keys; Firefox `SessionStore` keeps owning URLs, back/forward history, and `browser.sessions` extension compatibility.
2. **Multi-window workspace semantics:** Shared workspace catalog & global Essentials across windows; tabs remain per-window and filtered by each window's active workspace.
3. **Firefox Rapid Release + native vertical-tabs foundation:** Pin to a Taskcluster artifact-compatible Firefox Rapid Release commit and patch/extend Firefox's native vertical-tabs (`sidebar-main` / `tabbrowser`) rather than rebuilding `tabbrowser` from scratch.
4. **No C++/Rust Gecko patches in v1:** Keep all Firefox modifications in `mozconfig` + JS/CSS/XUL so fast artifact dev builds and full release builds stay behaviorally identical.
5. **Blood toolchain pin & minimal C shim allowance:** Pin the latest verified `anomalyco/blood` commit at setup time; allow a tiny C/ObjC shim via `package.blood` `ffi.common.c_sources` strictly for macOS Mach/GCD system APIs if pre-alpha Blood FFI needs struct wrappers (all logic stays in Blood; fixing Blood compiler bugs is out of scope).
6. **In-process `cdylib` via `ctypes.sys.mjs`:** Load `libbloodhound.dylib` dynamically in-process rather than linking into `libxul`, keeping Blood rebuilds instant during artifact builds.

---

## 7. What's Left to the Builder

- Exact C ABI function signatures, error codes, buffer ownership conventions, and `bloodhound-state.bin` binary schema.
- Exact `anomalyco/blood` commit pin and Firefox Rapid Release commit/tag pin chosen at implementation start.
- Exact internal file layout within `core/`, `cli/`, `patches/`, `chrome/`, and `config/`.
- Minimal, low-overhead visual styling (colors, typography, spacing, icons, divider handles).
- Default idle-suspension and memory-pressure numeric thresholds (exposed via Firefox preferences).
- Test suite design (`blood test` unit tests with mocked `extern service` for state, binary codec, fuzzy search, and suspender scheduling; CLI patch-queue tests; Firefox launch, extension popup, container workspace, and split-view smoke checks).
