<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/bloodhound-readme-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/bloodhound-readme-banner-light.svg" />
    <img alt="Bloodhound Browser" src="assets/brand/bloodhound-readme-banner-dark.svg" width="100%" />
  </picture>
</p>

<p align="center">
  <strong>A lean, non-Chromium desktop browser built on stripped Firefox and powered by <a href="https://github.com/anomalyco/blood">Blood</a>.</strong>
</p>

<p align="center">
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="docs/building.md">Building &amp; CLI</a> ·
  <a href="docs/configuration.md">Configuration</a> ·
  <a href="DESIGN.md">Design System</a>
</p>

---

## Why Bloodhound?

Bloodhound combines **100% native Firefox WebExtensions compatibility** with a **Zen-inspired frameless vertical sidebar** and a **compiled, zero-GC native core written in Blood (`libbloodhound.dylib`)**—attacking the four biggest pain points in modern Firefox-based browsers:

1. **Lower RAM usage:** A native Blood tab suspender monitors macOS memory pressure (`kern.memorystatus_vm_pressure_level`) and process RSS (`proc_pid_rusage`), aggressively discarding idle tabs while strictly protecting active, audible, pinned, essential, exempt, and visible split-view tabs.
2. **Snappy UI & search:** Workspace state, persistence, and fuzzy tab/workspace search run in compiled Blood (zero GC pauses; `fuzzy_score` is verified at `@budget(max_heap_allocs: 0)`), loaded in-process via `ctypes.sys.mjs`.
3. **Fast startup:** Atomic versioned binary snapshots (`bloodhound-state.bin` with CRC32 verification) and a stripped Firefox chrome layer eliminate startup bloat.
4. **Zero Firefox bloat:** Telemetry, crash reporting, Pocket, Firefox Studies, sponsored tiles/stories, Generative AI widgets, auto-updater, and EME/Widevine DRM are stripped via `mozconfig`, `policies.json`, and default preferences—while stock **Mozilla Firefox Sync** remains available when you choose to sign in.

## Features (macOS, Linux & Windows)

- **Frameless Single-Toolbar Vertical Sidebar:** Stock Firefox top toolbars disappear; macOS window controls, icon-only nav controls, a `JetBrains Mono` URL bar, pinned WebExtension buttons, Essentials, Pinned Tabs, Vertical Tabs, and the Workspace Switcher live cleanly inside a `240px` Obsidian Precision sidebar (with full Crisp Alabaster light-mode parity).
- **Zen-Style Floating Search (`Cmd+T`) & Instant Fuzzy Switcher (`Cmd+K`):**
  - `Cmd+T` opens a centered floating search/URL bar—type a URL or search query and hit **Enter** to open a new tab in the active workspace's container, or press **ArrowDown** to jump to a Blood fuzzy match.
  - `Cmd+K` opens the instant Blood fuzzy switcher across open tabs, workspaces, and essentials.
- **Container-Backed Workspaces:** Each workspace maps to a Firefox Container (`ContextualIdentityService`) so cookies and logins stay isolated across contexts (e.g., Personal vs. Work). Switching to an empty workspace automatically opens a fresh tab in that workspace's container.
- **Global Essentials + Per-Workspace Pinned Tabs:** Compact `36×36px` Essentials tiles stay visible across all workspaces, with per-workspace pinned tabs below them.
- **Flat Horizontal Split View (up to 4 panes):** Side-by-side native Firefox `<browser>` panes separated by `1px` hairlines (`2px` crimson on hover) with drag-resizable dividers—full WebExtensions, context menus, and DevTools support in every pane.
- **Clean Bloodhound New Tab:** Instant Obsidian Precision start page (`chrome://bloodhound/content/bloodhound-newtab.html`) with the Bloodhound logo, clean search input, and zero pinned sites or Nightly branding.
- **Blood Build & Patch CLI (`bloodhound`):** Replaces Node/Surfer with a single compiled Blood binary managing SHA-256-verified Firefox source fetches, ordered JS/CSS/XUL patches, artifact dev builds (~9s rebuilds), and stripped LTO `arm64` release builds.

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Cmd + T` / `Ctrl + T` | Open floating search / URL bar (new tab in active workspace container) |
| `Cmd + K` / `Ctrl + K` | Open instant Blood fuzzy quick-switcher (tabs, workspaces, essentials, manual update check) |
| `Cmd + Alt + S` / `Ctrl + Alt + S` | Toggle compact auto-hide sidebar mode |
| `Escape` | Close floating search / quick-switcher |

### Supported Platforms & Release Formats
- **macOS (`arm64`):** `.dmg` (drag-to-Applications) and `.tar.gz` (in-app self-update)
- **Linux (`x86_64`, `arm64`):** `.tar.gz` (portable + self-update), `.AppImage` (in-place self-update), and `.deb`
- **Windows (`x86_64`, `arm64`):** per-user `-setup.exe` NSIS installer and portable `.zip` (in-app self-update)

## Quick Start

### Prerequisites (macOS Apple Silicon `arm64`)
- **Blood (`v0.0.30`):** Install from [anomalyco/blood](https://github.com/anomalyco/blood) (`curl -fsSL https://blood-lang.org/install.sh | sh`) and add `$HOME/.blood/bin` to `PATH`.
- **Python `3.10+`** on `PATH` (required by Mozilla `./mach`; macOS system Python 3.9 is too old).
- **Xcode Command Line Tools (`clang`, `git`, `codesign`)** and **Node.js `20+`** (for Chrome module tests).

### Build & Run (Fast Artifact Dev Mode)

```bash
export PATH="$HOME/.blood/bin:$PATH"

# 1. Build the Bloodhound CLI
blood build cli -o build/bloodhound

# 2. Fetch the pinned Firefox 162.0.3 Rapid Release tree (SHA-256 verified)
./build/bloodhound fetch

# 3. Build libbloodhound.dylib, apply the 4 minimal patches, run artifact build, and bundle assets
./build/bloodhound build dev

# 4. Launch Bloodhound with an isolated dev profile
./build/bloodhound run
```

Day-to-day rebuilds after editing Blood core or Chrome UI take **~9 seconds** with artifact builds. For a full stripped, LTO-optimized `arm64` `Bloodhound.app`, run `./build/bloodhound build release` (see [docs/building.md](docs/building.md)).

## Architecture at a Glance

```text
bloodhound CLI (Blood)
  ├── fetches pinned Firefox Rapid Release tarball (SHA-256 verified)
  ├── applies 4 minimal JS/CSS/XUL patches (zero C++/Rust patches)
  ├── builds libbloodhound.dylib (`blood build core --emit cdylib`)
  └── drives ./mach build + bundles policies.json, prefs, and ad-hoc signing
         │
         ▼
Bloodhound.app (Stripped Firefox 162.0.3 Runtime)
  ├── Thin Privileged Chrome UI (chrome/*.sys.mjs, bloodhound-sidebar.{js,css})
  │     └── loads libbloodhound.dylib in-process via ctypes.sys.mjs (ABI v1)
  │           ├── core/src/state.blood      (workspaces, essentials, split view)
  │           ├── core/src/codec.blood      (BHND v1 CRC32 atomic binary store)
  │           ├── core/src/suspender.blood  (macOS memory-pressure tab scheduler)
  │           ├── core/src/search.blood     (zero-alloc streaming fuzzy search)
  │           └── core/csrc/macos_mem.c     (sysctl pressure + proc_pid_rusage)
  └── Native Gecko Engine (WebExtensions, Containers, SessionStore, Sync, TLS)
```

## Repository Layout

| Path | Description |
| :--- | :--- |
| `core/` | `libbloodhound.dylib` Blood library, 15-symbol C ABI, macOS memory shim, and C `dlopen` smoke test |
| `cli/` | `bloodhound` Blood CLI (`fetch`, `patch`, `build`, `run`, `clean`) |
| `chrome/` | Thin privileged Firefox chrome modules (`.sys.mjs`), single-toolbar sidebar UI, custom new tab, and Node tests |
| `config/` | `mozconfig` templates (`artifact` / `release`), `policies.json`, and `bloodhound-prefs.js` |
| `patches/` | 4 minimal ordered JS/CSS/XUL patches against Firefox `162.0.3` (`patches/series`) |
| `toolchain.toml` | Pinned Blood compiler version/commit, Firefox Rapid Release commit, and tarball SHA-256 |
| `DESIGN.md` | Obsidian Precision & Crisp Alabaster design system specification |
| `docs/` | Detailed architecture, build/CLI guide, configuration reference, and brand tokens |

## Running Tests

```bash
export PATH="$HOME/.blood/bin:$PATH"

# Blood unit tests (core + cli — 48 tests, including @budget(max_heap_allocs: 0))
blood test && blood check

# Native C ABI dlopen smoke test against libbloodhound.dylib
blood build core --emit cdylib --emit-header build/bloodhound.h -o build/libbloodhound.dylib
clang -Wall -Wextra core/tests/ffi_smoke.c -o build/ffi_smoke && ./build/ffi_smoke

# Firefox chrome module & UI unit tests (14 tests)
node --test chrome/tests/bridge_and_ui.test.mjs

# Verify patch queue state
./build/bloodhound patch status
```

## Documentation

- [Architecture & C ABI Reference](docs/architecture.md) — Sidecar state model, 15-symbol C ABI v1 contract, suspender algorithm, and patch boundary.
- [Building, CLI & Patch Workflow](docs/building.md) — Toolchain setup, artifact vs. release builds, `bloodhound` commands, and rebasing patches.
- [Configuration & Hardening](docs/configuration.md) — Preferences, enterprise policies, suspender tuning, and theming.
- [Design System](DESIGN.md) & [Brand Tokens](docs/brand/tokens.css) — Color scales, typography, spacing, and visual rules.
