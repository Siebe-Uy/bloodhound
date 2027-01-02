# Bloodhound Architecture & C ABI Reference

This document explains how Bloodhound combines upstream Firefox (Gecko) with a compiled **Blood** native core (`libbloodhound.dylib`) while keeping Firefox WebExtensions 100% intact and day-to-day builds fast.

---

## 1. Why a Patch-Based Fork + In-Process Blood `cdylib`?

Desktop Gecko does not provide a supported embeddable C library with Firefox WebExtensions support (`GeckoView` is Android-only, and WebExtensions are tightly bound to Firefox's chrome process). To keep AMO `.xpi` extensions, `browser.sessions`, Firefox Containers (`cookieStoreId`), and DevTools working natively while putting Blood in charge of performance-critical logic:

1. **Firefox remains the browser runtime** (networking, TLS, DOM, JS, WebExtensions, `SessionStore`, `ContextualIdentityService`).
2. **Blood owns the native core (`core/` -> `libbloodhound.dylib`)** loaded directly in-process inside Firefox's privileged chrome via `ctypes.sys.mjs`, eliminating heavy browser-chrome JavaScript state layers and GC pauses.
3. **Blood owns the build & patch orchestrator (`cli/` -> `bloodhound`)** replacing Node/Surfer.
4. **Firefox patches (`patches/0001..0004`) stay strictly JS/CSS/XUL/`moz.build` only**—zero C++/Rust Gecko patches in v1—so Mozilla's fast `--enable-artifact-builds` and full stripped release builds remain 100% behaviorally identical.

---

## 2. Sidecar State Model & Multi-Window Semantics

### `SessionStore` Sidecar
Firefox's native `SessionStore` continues to own tab URLs, back/forward navigation stacks, form state, and `browser.sessions` extension compatibility. `libbloodhound.dylib` acts as a fast sidecar owning Bloodhound metadata:
- Workspace catalog (`id`, `name`, `icon`, `color`, Firefox `user_context_id`)
- Per-workspace collapsible Tab Folders (`id`, `workspace_id`, `name`, `collapsed`)
- Per-window tab membership, folder membership (`folder_id`), titles/URLs for search, activity timestamps, and flags
- Global Essentials (single-instance across windows with lazy reopen) and per-workspace pinned tabs
- Flat horizontal Split View groups (`1..=4` panes and normalized ratios)

Tabs link across restarts using a stable key stored via `SessionStore.setCustomTabValue(tab, "bloodhound-tab-key", key)` (with `setTabValue` fallback for mocks). On startup, `BloodhoundWorkspaces.reconcileWindowTabs()` re-binds restored tabs into `libbloodhound`; unknown or pre-Bloodhound tabs safely attach to the default workspace (`Personal`) rather than being hidden or dropped.

### Multi-Window Behavior
- **Shared across windows:** Workspace catalog and global Essentials.
- **Per-window:** Regular and workspace-pinned tabs belong to the window where they were opened (`outerWindowID`), tagged with their `workspace_id`. Switching workspaces filters that window's visible tabs; if the target workspace has no tabs in that window, Bloodhound opens and selects a fresh tab in that workspace's container before hiding the outgoing tab.

### Atomic Binary Persistence (`bloodhound-state.bin`)
`core/src/codec.blood` serializes `CoreState` into `<profile_dir>/bloodhound-state.bin`:

```text
[4B magic "BHND"][2B schema version LE (2)][4B payload_len LE][4B IEEE CRC32 LE][payload]
```

- Writes go to `bloodhound-state.bin.tmp`, sync via `std.sys.Fs.sync(fd, .Stable)`, close, and atomically rename into place.
- Decodes accept both `v1` (migrating cleanly with `folders = []`, `next_folder_id = 1`, `tab.folder_id = 0`) and `v2`, validating magic bytes, schema version, CRC32 checksum, minimum wire byte counts per collection (preventing allocation amplification), UTF-8 validity, and semantic invariants (`workspaces` non-empty, valid `default_workspace_id`, valid folder/workspace/tab references, `SplitGroup` pane counts in `2..=4`, finite positive ratios, monotonic `next_*_id`).
- Any `CodecError` on `bh_init` cleanly falls back to `CoreState.new()` without crashing Firefox or losing restored tabs.

---

## 3. macOS Memory-Pressure Tab Suspender

`core/src/suspender.blood` pairs a minimal 36-line C shim (`core/csrc/macos_mem.c`) with a mockable Blood service boundary:

- `NativeMemProbe` (`extern service`): calls `bh_macos_mem_pressure_level()` (`sysctlbyname("kern.memorystatus_vm_pressure_level", ...)`, normalized from kernel `1/2/4` to `0=normal`, `1=warn`, `2=critical`) and `bh_macos_process_rss_bytes()` (`proc_pid_rusage(getpid(), RUSAGE_INFO_V4, ...)`).
- `MemProbe` (`service` + `MemProbe.MacOs` layer): lets unit tests mock pressure levels and RSS deterministically.

### Strict Exemption Rules
`select_discard_candidates` **never** returns:
- The active tab (`flags.active`)
- Any tab visible in an active Split View pane for that window's active workspace
- Audible tabs (`flags.audible`)
- Essential or pinned tabs (`flags.essential`, `flags.pinned`, or present in `state.essentials`)
- User-exempt tabs (`flags.exempt`)
- Already-discarded tabs (`flags.discarded`)
- The sole remaining live tab in a window (live counts are decremented as candidates are emitted oldest-first)

Effective idle cutoffs tighten automatically under `warn` / `critical` pressure or when RSS exceeds `rss_soft_limit_bytes` (default `2 GiB`). Firefox's `BloodhoundSuspender.sys.mjs` polls on a `Timer.sys.mjs` interval and calls `gBrowser.discardBrowser(tab)` for returned keys.

---

## 4. Zero-Allocation Fuzzy Search

`core/src/search.blood` streams both `query` and `target` in a single UTF-8-safe pass using `std.text.decode_char_bounded` with inline ASCII case folding—enforced at zero heap allocations by a Blood `@budget(max_heap_allocs: 0)` test. Matches score start-of-string (`+20`), word boundaries (`+12`), consecutive characters (`+8`), and gap penalties (`-1`), ranking open tabs, folders, workspaces, and essentials deterministically.

---

## 5. Versioned C ABI (`ABI_VERSION = 1`)

`libbloodhound.dylib` is compiled via `blood build core --emit cdylib --emit-header build/bloodhound.h -o build/libbloodhound.dylib` and loaded exclusively by privileged chrome (`chrome/modules/BloodhoundBridge.sys.mjs`). State instances live in `std.hot` behind opaque `u64` handles.

### Exported Symbols (23 — Strictly Additive on ABI v1)

| Symbol | Signature | Behavior |
| :--- | :--- | :--- |
| `bh_abi_version` | `uint32_t (void)` | Returns `1`; checked immediately after `ctypes.open` (fail-soft on mismatch). |
| `bh_init` | `uint64_t (const char *profile_dir)` | Loads `bloodhound-state.bin` (v1 or v2, or clean default state) and returns opaque handle (`0` on fatal error). |
| `bh_destroy` | `void (uint64_t handle)` | Drops handle (`0`/invalid is a safe no-op). |
| `bh_state_save` | `int32_t (uint64_t handle)` | Atomically saves `bloodhound-state.bin` (`BHND v2`). |
| `bh_workspace_create` | `int32_t (uint64_t h, const char *name, const char *icon, const char *color, uint32_t cid, uint64_t *out_id)` | Creates a container-backed workspace. |
| `bh_workspace_set_container` | `int32_t (uint64_t h, uint64_t ws_id, uint32_t cid)` | Persists a rebound Firefox `userContextId` for an existing workspace. |
| `bh_workspace_list_json` | `uint8_t *(uint64_t h)` | Returns JSON array of workspaces (caller frees with `bh_str_free`). |
| `bh_workspace_switch_json` | `uint8_t *(uint64_t h, uint64_t win_id, uint64_t ws_id)` | Switches window's active workspace and returns `{"window_id","workspace_id","tab_keys"}`. |
| `bh_tab_upsert` | `int32_t (uint64_t h, uint64_t win_id, uint64_t ws_id, uint32_t cid, const char *key, const char *title, const char *url, uint64_t now_ms, uint32_t flags)` | Inserts or updates a tab (`ws_id == 0` reconciles via container/default; `now_ms == 0` preserves existing `last_active_ms`; pinning/essentializing clears `folder_id`). |
| `bh_tab_close` | `int32_t (uint64_t h, const char *key)` | Removes tab and prunes it from any referencing `SplitGroup`. |
| `bh_essential_set` | `int32_t (uint64_t h, const char *key, const char *title, const char *url, uint32_t cid, uint32_t enabled)` | Adds (`enabled != 0`) or removes (`enabled == 0`) a global Essential. |
| `bh_essential_list_json` | `uint8_t *(uint64_t h)` | Returns JSON array of persisted Essentials (`id`, `key`, `title`, `url`, `user_context_id`). |
| `bh_folder_create` | `int32_t (uint64_t h, uint64_t ws_id, const char *name, uint64_t *out_id)` | Creates a per-workspace tab folder and writes its `id` to `out_id`. |
| `bh_folder_rename` | `int32_t (uint64_t h, uint64_t folder_id, const char *name)` | Renames an existing folder. |
| `bh_folder_set_collapsed` | `int32_t (uint64_t h, uint64_t folder_id, uint32_t collapsed)` | Persists a folder's collapsed (`!= 0`) or expanded (`0`) state. |
| `bh_folder_delete` | `int32_t (uint64_t h, uint64_t folder_id)` | Deletes a folder and ungroups its member tabs (`folder_id = 0`) without closing them. |
| `bh_folder_list_json` | `uint8_t *(uint64_t h, uint64_t ws_id)` | Returns JSON array of folders for `ws_id` (`0` returns folders across all workspaces). |
| `bh_tab_set_folder` | `int32_t (uint64_t h, const char *key, uint64_t folder_id)` | Assigns a tab to a same-workspace folder (`0` ungroups the tab). |
| `bh_tab_folders_json` | `uint8_t *(uint64_t h, uint64_t ws_id)` | Returns JSON object mapping `{"<tab_key>": <folder_id>}` for grouped tabs in `ws_id` (`0` = all). |
| `bh_split_mutate` | `int32_t (uint64_t h, uint64_t win_id, uint64_t ws_id, const char *op_json)` | Executes `create` (returns positive `split_id`), `add`, `remove`, `resize`, or `dissolve`. |
| `bh_suspender_poll_json` | `uint8_t *(uint64_t h, uint64_t now_ms, uint64_t normal_ms, uint64_t warn_ms, uint64_t critical_ms)` | Returns JSON array of tab keys eligible for discard (oldest-first). |
| `bh_search_json` | `uint8_t *(uint64_t h, const char *query, uint64_t limit)` | Returns JSON array of ranked `{"kind","id_or_key","title","subtitle","score"}` hits (`tab`, `folder`, `workspace`, `essential`). |
| `bh_str_free` | `void (uint8_t *ptr)` | Frees heap strings returned by `bh_*_json` (`NULL` is a safe no-op). |

### Error Codes & `flags_bitmask`

- **Error codes:** `0` (`BH_OK`), `-1` (`INVALID_HANDLE`), `-2` (`NULL_PTR`), `-3` (`INVALID_UTF8`), `-4` (`NOT_FOUND`), `-5` (`SPLIT_LIMIT`), `-6` (`DUPLICATE_TAB`), `-7` (`INVALID_RATIO`), `-8` (`CANNOT_DELETE_LAST_WORKSPACE`), `-9` (`INVALID_JSON`), `-10` (`IO`), `-11` (`CODEC`).
- **`flags_bitmask` (`bh_tab_upsert`):** `1` (`pinned`), `2` (`essential`), `4` (`audible`), `8` (`active`), `16` (`exempt`), `32` (`discarded`), `64` (`KEEP_EXEMPT` — preserves existing `exempt` flag on background updates).

---

## 6. Firefox Patch Queue (`patches/`)

All four patches are listed in `patches/series` and modify only 7 upstream files (JS/CSS/XUL/`moz.build`, zero C++/Rust):

1. `0001-register-bloodhound-chrome.patch` — Registers `browser/components/bloodhound` (`jar.mn` synced from `chrome/`).
2. `0002-single-toolbar-sidebar.patch` — Loads `bloodhound-sidebar.{css,js}` in `browser.xhtml` and mounts `#bloodhound-sidebar`, `#bloodhound-sidebar-edge`, and `#bloodhound-quick-switcher` in `browser-box.inc.xhtml`.
3. `0003-extensions-popup-anchor.patch` — Anchors WebExtension toolbar popups (`panelUI.js`), Unified Extensions / install doorhangers (`browser-addons.js`), and permission prompts (`ExtensionsUI.sys.mjs`) to `"topright topleft"` relative to `#bloodhound-sidebar` while pinning compact mode open.
4. `0004-split-view-tabpanels.patch` — Enables flat horizontal multi-pane rendering on `#tabbrowser-tabpanels.bloodhound-split-active` with `-moz-subtree-hidden-only-visually: 0` and `position: relative`.
