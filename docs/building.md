# Building Bloodhound & CLI Reference

Bloodhound uses a compiled **Blood** CLI (`cli/` -> `build/bloodhound`) instead of Node/Surfer to fetch Firefox, manage the patch queue, build `libbloodhound.dylib`, drive Mozilla `./mach`, and launch isolated dev profiles.

---

## 1. Prerequisites (macOS Apple Silicon `arm64`)

| Tool | Requirement | Notes |
| :--- | :--- | :--- |
| **Blood** | `v0.0.30` (pinned in `toolchain.toml`) | Install via `curl -fsSL https://blood-lang.org/install.sh \| sh` and add `$HOME/.blood/bin` to `PATH`. |
| **Python** | `3.10+` on `PATH` | Required by Mozilla `./mach`. macOS system Python (`3.9.6`) is too old—use `uv`, Homebrew, or pyenv. |
| **Xcode CLT** | `clang`, `git`, `codesign`, `shasum`, `curl`, `tar` | Standard Apple Developer tools (`xcode-select --install`). |
| **Node.js** | `20+` | Used for `node --test chrome/tests/bridge_and_ui.test.mjs`. |
| **Disk Space** | ~15–20 GiB (dev) / ~45–50 GiB (release) | `vendor/firefox` and `objdir-*` are gitignored. |
| **Rust / Cargo** | Release builds only | Not needed for fast artifact dev builds; installed via `./mach bootstrap` for full release compiles. |

Make sure Blood and Python 3.10+ are on your `PATH`:

```bash
export PATH="$HOME/.blood/bin:$PATH"
# Example if using uv-managed Python 3.10+:
export PATH="$HOME/.local/share/uv/python/cpython-3.10-macos-aarch64-none/bin:$PATH"
```

---

## 2. `bloodhound` CLI Commands

Build the CLI once (or after editing `cli/src/*.blood`):

```bash
blood build cli -o build/bloodhound
```

| Command | What it does |
| :--- | :--- |
| `./build/bloodhound fetch` | Downloads the pinned Firefox Rapid Release tarball from `toolchain.toml`, verifies its SHA-256 checksum via `shasum -a 256`, unpacks into `vendor/firefox`, and tags the clean base commit as `bloodhound-base`. Refuses to detach `HEAD` if patches are already applied. |
| `./build/bloodhound patch status` | Shows `[applied]`, `[pending]`, or `[conflict]` for each patch in `patches/series`. |
| `./build/bloodhound patch apply` | Validates and applies all pending patches in `patches/series` cleanly; rolls back via `git reset --hard` on failure so zero partial state remains. |
| `./build/bloodhound patch export` | Exports commits ahead of `bloodhound-base` back into `patches/` atomically and updates `patches/series` before pruning stale patch files. |
| `./build/bloodhound build core` | Compiles `build/libbloodhound.dylib` and generates `build/bloodhound.h`. |
| `./build/bloodhound build dev` | Builds `core`, syncs `chrome/` into `vendor/firefox/browser/components/bloodhound/`, applies patches, writes artifact `mozconfig`, runs `./mach build` with `MOZ_ARTIFACT_REVISION`, installs and ad-hoc signs `libbloodhound.dylib`, and installs `policies.json` + `bloodhound-prefs.js`. |
| `./build/bloodhound build release` | Same pipeline using `config/mozconfig.release.tmpl` (full stripped, LTO-optimized `arm64` `Bloodhound.app`, ad-hoc deep-signed). |
| `./build/bloodhound package` | Packages the built app for the host OS/arch (`package dev` or `package release` optional) into `build/dist/` (`.dmg`/`.tar.gz` on macOS, `.tar.gz`/`.AppImage`/`.deb` on Linux, `.zip`/`-setup.exe` on Windows) plus `SHA256SUMS.txt`. |
| `./build/bloodhound run` | Launches the built `.app` bundle with an isolated profile under `profiles/dev`. |
| `./build/bloodhound clean` | Removes `build/` and `vendor/firefox/objdir-*` build artifacts (preserves `vendor/firefox` source checkout). |

---

## 3. Daily Development Workflow

### Iterating on Blood Core (`core/`)
```bash
blood test core && blood check core
blood build core --emit cdylib --emit-header build/bloodhound.h -o build/libbloodhound.dylib
clang -Wall -Wextra core/tests/ffi_smoke.c -o build/ffi_smoke && ./build/ffi_smoke
./build/bloodhound build dev   # ~9s incremental rebuild
./build/bloodhound run
```

### Iterating on Chrome UI (`chrome/`)
```bash
node --test chrome/tests/bridge_and_ui.test.mjs
./build/bloodhound build dev   # syncs chrome/ -> vendor/firefox & rebuilds in ~9s
./build/bloodhound run
```

### Editing or Rebasing Firefox Patches (`patches/`)
1. Make clean, atomic commits inside `vendor/firefox` on top of `bloodhound-base`.
2. Export back to `patches/`:
   ```bash
   ./build/bloodhound patch export
   ```
3. Verify clean round-trip apply from scratch:
   ```bash
   git -C vendor/firefox reset --hard bloodhound-base
   ./build/bloodhound patch apply
   ./build/bloodhound patch status
   ```
4. To upgrade Firefox later, update `firefox_commit` and `firefox_tarball_sha256` in `toolchain.toml`, re-fetch into a fresh `vendor/firefox`, and run `./build/bloodhound patch apply` to rebase the 4 small JS/CSS/XUL patches.

### Cutting a GitHub Release
1. Bump `bloodhound_version` in `toolchain.toml` (e.g. `"0.2.0"`).
2. Commit the change, tag it with the matching `v` prefix, and push:
   ```bash
   git tag v0.2.0
   git push origin main v0.2.0
   ```
3. `.github/workflows/release.yml` validates that the tag matches `toolchain.toml`, runs all Blood/Node/swap tests, builds `Bloodhound.app` on `macos-14`, packages `.dmg` + `.tar.gz` + `SHA256SUMS.txt`, and publishes the GitHub Release. Existing Bloodhound installations will detect the new release and offer a one-click in-app update.

---

## 4. Troubleshooting

- **`blood: command not found`:** Add `export PATH="$HOME/.blood/bin:$PATH"` to your shell profile (`~/.zshrc`).
- **`./mach` fails with Python version error:** macOS ships Python 3.9.6 at `/usr/bin/python3`; prepend Python 3.10+ to `PATH` before running `./build/bloodhound build dev`.
- **Dev bundle is named `Nightly.app`:** Artifact builds use `--with-branding=browser/branding/unofficial` so precompiled Taskcluster binaries match cleanly. Full release builds (`./build/bloodhound build release`) emit `Bloodhound.app`. `./build/bloodhound run` locates both automatically.
- **Checking if `libbloodhound.dylib` loaded:** Launch with stdout visible (`vendor/firefox/objdir-artifact/dist/Nightly.app/Contents/MacOS/firefox -no-remote -profile profiles/dev`) and check for `[Bloodhound] BloodhoundBridge initialized with ABI v1`. If the dylib is missing or ABI-mismatched, Bloodhound logs a warning and fails soft without crashing startup.
