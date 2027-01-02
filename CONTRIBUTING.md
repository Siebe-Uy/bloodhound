# Contributing to Bloodhound

Thanks for your interest in contributing to Bloodhound!

> [!IMPORTANT]
> **You do NOT need a 60-minute Firefox C++ build to hack on Bloodhound.**
>
> Bloodhound uses **Mozilla Artifact Builds** for day-to-day development. `./build/bloodhound build dev` downloads precompiled Gecko binaries from Mozilla Taskcluster and only compiles our small Blood core (`core/`) + JS/CSS/XUL chrome layer (`chrome/`, `patches/`).
>
> **Incremental rebuilds take ~9 seconds** — no Rust toolchain, no 50 GB C++ objdir, no hour-long waits.

---

## Fast Dev Setup (5 Minutes)

### Prerequisites
- **Blood (`v0.0.30`):** Install from [anomalyco/blood](https://github.com/anomalyco/blood) (`curl -fsSL https://blood-lang.org/install.sh | sh`) and add `$HOME/.blood/bin` to `PATH`.
- **Python `3.10+`** on `PATH` (required by Mozilla `./mach`; on macOS, system Python 3.9 is too old — use `uv`, Homebrew, or `pyenv`).
- **C compiler & git** (Xcode CLT on macOS, `clang`/`gcc` + `git` on Linux, MSVC/LLVM + `git` on Windows).
- **Node.js `20+`** (for running the Chrome UI & bridge unit tests).

### Build & Launch in Artifact Mode

```bash
export PATH="$HOME/.blood/bin:$PATH"

# 1. Build the Bloodhound CLI
blood build cli -o build/bloodhound

# 2. Fetch the pinned Firefox source tree (one-time, SHA-256 verified)
./build/bloodhound fetch

# 3. Compile Blood core + sync chrome/ + apply 4 patches + artifact build
./build/bloodhound build dev

# 4. Launch Bloodhound with an isolated dev profile (profiles/dev)
./build/bloodhound run
```

After editing files in `core/` or `chrome/`, re-run `./build/bloodhound build dev && ./build/bloodhound run` — incremental rebuilds finish in **~9 seconds**.

> For full stripped LTO release builds, packaging (`.dmg`, `.AppImage`, `.deb`, `-setup.exe`), and troubleshooting, see [docs/building.md](docs/building.md).

---

## Where Things Live

| Directory | What it owns | Rebuild / Test loop |
| :--- | :--- | :--- |
| `core/` | Native Blood library (`libbloodhound`): workspace state, `BHND v2` binary codec, memory-pressure tab suspender, zero-alloc fuzzy search, C ABI (`ffi.blood`), OS memory shim (`csrc/macos_mem.c`). | `blood test core && blood check core` |
| `chrome/` | Thin privileged Firefox UI: vertical sidebar (`content/bloodhound-sidebar.{js,css}`), custom New Tab, and `.sys.mjs` bridge/workspace/split-view/suspender/updater modules. | `node --test chrome/tests/bridge_and_ui.test.mjs chrome/tests/updater.test.mjs` |
| `patches/` | 4 minimal, ordered JS/CSS/XUL patches against Firefox (`patches/series`). **Zero C++/Rust patches** — keeping this boundary clean is what makes artifact builds work. | `./build/bloodhound patch status` |
| `cli/` | Compiled Blood CLI (`fetch`, `patch`, `build`, `package`, `run`, `clean`). | `blood test cli && blood build cli -o build/bloodhound` |
| `config/` | Artifact/release `mozconfig` templates, `policies.json`, and `bloodhound-prefs.js`. | Applied automatically by `./build/bloodhound build dev` |

---

## Running the Test Suite

Run the relevant checks before opening a PR:

```bash
export PATH="$HOME/.blood/bin:$PATH"

# Blood unit tests & type/effect checks (core + cli)
blood test && blood check

# C ABI dlopen smoke test against libbloodhound
blood build core --emit cdylib --emit-header build/bloodhound.h -o build/libbloodhound.dylib
clang -Wall -Wextra core/tests/ffi_smoke.c -o build/ffi_smoke && ./build/ffi_smoke

# Firefox chrome module & sidebar UI unit tests
node --test chrome/tests/bridge_and_ui.test.mjs chrome/tests/updater.test.mjs

# Verify Firefox patch queue is clean
./build/bloodhound patch status
```

---

## Editing Firefox Patches (`patches/`)

We keep `patches/` strictly limited to minimal JS/CSS/XUL hooks (no C++ or Rust patches) so artifact builds stay fast and Firefox upgrades stay painless.

If your change touches `vendor/firefox`:

1. Make a clean commit inside `vendor/firefox` on top of `bloodhound-base`.
2. Export the patch series back into `patches/`:
   ```bash
   ./build/bloodhound patch export
   ```
3. Verify a clean round-trip apply from scratch:
   ```bash
   git -C vendor/firefox reset --hard bloodhound-base
   ./build/bloodhound patch apply
   ./build/bloodhound patch status
   ```

---

## Design & Code Conventions

- **Design System:** UI changes should follow [DESIGN.md](DESIGN.md) and use the tokens in [docs/brand/tokens.css](docs/brand/tokens.css) (Obsidian Precision dark + Crisp Alabaster light parity, Surgical Crimson `#D91F3E` reserved for active signals, no `backdrop-filter` blur, respect `prefers-reduced-motion`).
- **Keep Chrome Thin:** Put stateful logic, persistence, search, and suspension heuristics in `core/` (Blood) and keep `chrome/` as a thin DOM/Gecko actuator.
- **Zero-Alloc Hot Paths:** Preserve `@budget(max_heap_allocs: 0)` on `core/src/search.blood` (`fuzzy_score`).
- **Small, Focused PRs:** Check the [`good first issue`](https://github.com/Siebe-Uy/bloodhound/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) label for scoped starter tasks, and include which test commands you ran in your PR description.
