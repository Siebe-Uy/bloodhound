# Configuration, Hardening & Theming

Bloodhound's runtime defaults live in two files bundled into the `.app` by `./build/bloodhound build dev|release`:
- `config/bloodhound-prefs.js` -> `Contents/Resources/defaults/pref/bloodhound-prefs.js`
- `config/policies.json` -> `Contents/Resources/distribution/policies.json`

---

## 1. Bloodhound Preferences (`about:config`)

All Bloodhound preferences can be tuned live in `about:config` or changed in `config/bloodhound-prefs.js`:

| Preference | Default | Description |
| :--- | :--- | :--- |
| `bloodhound.sidebar.compactMode` | `false` | Start with the sidebar collapsed into compact auto-hide mode (toggle anytime with `Cmd/Ctrl+Alt+S` or the toolbar button). |
| `bloodhound.sidebar.collapsedMode` | `false` | Start with the sidebar in the `52px` icon-only rail mode (toggle anytime with `Cmd/Ctrl+Alt+B`; restored automatically when exiting compact mode). |
| `browser.tabs.closeWindowWithLastTab` | `false` | Keep the browser window open (opening a fresh Bloodhound New Tab) when closing the last tab. |
| `bloodhound.suspender.normalIdleMs` | `1800000` (30 min) | Idle duration before discarding background tabs under normal macOS memory pressure. |
| `bloodhound.suspender.warnIdleMs` | `300000` (5 min) | Idle duration cutoff when macOS reports `WARN` memory pressure or RSS exceeds the 2 GiB soft limit. |
| `bloodhound.suspender.criticalIdleMs` | `60000` (1 min) | Idle duration cutoff under `CRITICAL` macOS memory pressure. |
| `bloodhound.suspender.pollIntervalMs` | `30000` (30 s) | How often `BloodhoundSuspender.sys.mjs` polls `libbloodhound.dylib` for discard candidates. |
| `bloodhound.app.version` | Stamped from `toolchain.toml` | Current Bloodhound release version (separate from Firefox's Gecko version so WebExtensions compatibility is preserved). |
| `bloodhound.updater.enabled` | `true` | Enable periodic GitHub Releases update checks via `BloodhoundUpdater.sys.mjs` (never downloads without clicking the update pill). |
| `bloodhound.updater.repo` | `"Siebe-Uy/bloodhound"` | GitHub `owner/repo` queried for `releases/latest`. |
| `bloodhound.updater.checkIntervalMs` | `43200000` (12 h) | Minimum interval between automatic update checks (cached via ETag `If-None-Match`). |
| `bloodhound.updater.etag` | `""` | Cached GitHub Releases API ETag for conditional requests within a session. |
| `bloodhound.updater.lastCheckMs` | `"0"` | Epoch millisecond timestamp (stored as string) of the last completed update check. |
| `bloodhound.updater.skippedVersion` | `""` | Release version dismissed by the user (skipped on background checks; shown again on manual check). |
| `browser.startup.homepage` | `chrome://bloodhound/content/bloodhound-newtab.html` | Bloodhound's Obsidian Precision start page (zero pinned sites, zero Nightly branding). |

---

## 2. Hardening & Bloat Stripping (`config/policies.json`)

Visit `about:policies` inside Bloodhound to inspect active enterprise policies.

### Disabled by Default
- **Telemetry & Studies:** `DisableTelemetry`, `DisableFirefoxStudies`, health report uploads, ping-centre, Normandy, and experiment loaders.
- **Pocket & Sponsored Content:** `FirefoxHome.Pocket`, `FirefoxHome.TopSites`, `FirefoxHome.SponsoredTopSites`, `FirefoxHome.SponsoredPocket`, `FirefoxHome.Highlights`, `FirefoxHome.Snippets`, `extensions.pocket.enabled`, and URL bar quick-suggest ads.
- **Generative AI & Promotional Nudges:** `GenerativeAI` (`Enabled`, `Chatbot`, `LinkPreviews`, `TabGroups`), all Firefox AI Controls (`browser.ai.control.* = "blocked"`), `browser.ml.*`, `extensions.ml.enabled = false`, `browser.smartwindow.enabled = false`, extension/feature recommendations, Firefox Labs, VPN/Focus promos, and onboarding tours.
- **Compile-Time Release Stripping (`config/mozconfig.release.tmpl`):** `--disable-crashreporter`, `--disable-updater`, `--disable-eme` (Widevine DRM), `MOZ_TELEMETRY_REPORTING=`, plus `-O3` and thin LTO targeting `aarch64-apple-darwin`.

### Intentionally Preserved
- **Firefox WebExtensions:** Full AMO / `.xpi` extension installation, container APIs (`cookieStoreId`), and `browser.sessions`.
- **Mozilla Firefox Sync:** `DisableFirefoxAccounts` is intentionally **not** set so you can optionally sign in to sync bookmarks, passwords, and extensions; it stays dormant until used.

---

## 3. Visual Theme (`DESIGN.md` & `docs/brand/tokens.css`)

Bloodhound's chrome styling ([chrome/content/bloodhound-sidebar.css](../chrome/content/bloodhound-sidebar.css)) implements the **Precision Instrument** design system from [DESIGN.md](../DESIGN.md):

- **Obsidian Precision (Default Dark):** `#0D0E12` canvas, `#13151B` sidebar chrome, `#1A1D25` active surface, `#242834` hover, `#F4F4F6` primary text, `#8E95A8` muted text, `rgba(255, 255, 255, 0.08)` hairlines.
- **Crisp Alabaster (Light Mode):** Automatically activates under `@media (prefers-color-scheme: light)` (or `:root[data-theme="light"]`): `#FFFFFF` canvas, `#F7F7F9` sidebar chrome, `#EFEFF3` active surface, `#111318` primary text, `#4B5162` secondary text.
- **Surgical Crimson Signal (`#D91F3E`):** Reserved strictly for the Bloodhound mark, active tab indicator bar (`2px` left edge), active workspace tint, URL/palette focus rings, and hovered Split View dividers.
- **Zero Visual Bloat:** No `backdrop-filter` blur, no animated gradients, and all transitions respect `prefers-reduced-motion: reduce`.
