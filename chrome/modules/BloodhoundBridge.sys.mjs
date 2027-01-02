// Privileged chrome bridge to libbloodhound.dylib via ctypes.sys.mjs.
// Safe to import in both Firefox chrome and Node test runners (no top-level Gecko globals).

export const EXPECTED_ABI_VERSION = 1;

export const BH_OK = 0;

export const BH_ERR = Object.freeze({
  INVALID_HANDLE: -1,
  NULL_PTR: -2,
  INVALID_UTF8: -3,
  NOT_FOUND: -4,
  SPLIT_LIMIT: -5,
  DUPLICATE_TAB: -6,
  INVALID_RATIO: -7,
  CANNOT_DELETE_LAST_WORKSPACE: -8,
  INVALID_JSON: -9,
  IO: -10,
  CODEC: -11,
});

export const BH_TAB_FLAGS = Object.freeze({
  PINNED: 1,
  ESSENTIAL: 2,
  AUDIBLE: 4,
  ACTIVE: 8,
  EXEMPT: 16,
  DISCARDED: 32,
  KEEP_EXEMPT: 64,
});

function isZeroHandle(handle) {
  if (handle === null || handle === undefined || handle === false) {
    return true;
  }
  if (typeof handle === "number" || typeof handle === "bigint") {
    return handle === 0 || handle === 0n;
  }
  if (typeof handle.toString === "function") {
    return handle.toString() === "0";
  }
  return false;
}

function toSafeNumber(val) {
  if (typeof val === "number") {
    return val;
  }
  if (typeof val === "bigint") {
    return Number(val);
  }
  if (val && typeof val.toString === "function") {
    return Number(val.toString());
  }
  return 0;
}

export function encodeTabFlags(flags) {
  if (typeof flags === "number") {
    return flags >>> 0;
  }
  if (!flags || typeof flags !== "object") {
    return 0;
  }
  let mask = 0;
  if (flags.pinned) {
    mask |= BH_TAB_FLAGS.PINNED;
  }
  if (flags.essential) {
    mask |= BH_TAB_FLAGS.ESSENTIAL;
  }
  if (flags.audible) {
    mask |= BH_TAB_FLAGS.AUDIBLE;
  }
  if (flags.active) {
    mask |= BH_TAB_FLAGS.ACTIVE;
  }
  if (flags.exempt) {
    mask |= BH_TAB_FLAGS.EXEMPT;
  }
  if (flags.discarded) {
    mask |= BH_TAB_FLAGS.DISCARDED;
  }
  if (flags.keepExempt) {
    mask |= BH_TAB_FLAGS.KEEP_EXEMPT;
  }
  return mask >>> 0;
}

function resolveGeckoCtypes() {
  if (typeof globalThis.ChromeUtils?.importESModule !== "function") {
    return null;
  }
  try {
    return globalThis.ChromeUtils.importESModule(
      "resource://gre/modules/ctypes.sys.mjs"
    ).ctypes;
  } catch {
    return null;
  }
}

export function resolveSharedLibName(os) {
  if (os === "Linux") {
    return "libbloodhound.so";
  }
  if (os === "WINNT") {
    return "bloodhound.dll";
  }
  return "libbloodhound.dylib";
}

function resolveDefaultDylibPath() {
  const Services = globalThis.Services;
  const Ci = globalThis.Ci;
  if (!Services?.dirsvc || !Ci?.nsIFile) {
    return null;
  }
  try {
    const exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
    const dylib = exe.parent.clone();
    dylib.append(resolveSharedLibName(Services.appinfo?.OS));
    return dylib.path;
  } catch {
    return null;
  }
}

function resolveDefaultProfilePath() {
  const Services = globalThis.Services;
  const Ci = globalThis.Ci;
  if (!Services?.dirsvc || !Ci?.nsIFile) {
    return null;
  }
  try {
    return Services.dirsvc.get("ProfD", Ci.nsIFile).path;
  } catch {
    return null;
  }
}

export function createBloodhoundBridge(deps = {}) {
  const state = {
    ctypes: deps.ctypes ?? null,
    lib: null,
    syms: null,
    handle: 0,
    ok: false,
    degradedReason: null,
  };

  function closeLibSafely() {
    if (state.lib) {
      try {
        state.lib.close();
      } catch {
        // Ignore close errors while tearing down.
      }
      state.lib = null;
    }
    state.syms = null;
    state.handle = 0;
    state.ok = false;
  }

  function readAndFreeJson(ptr, fallback) {
    if (!ptr || (typeof ptr.isNull === "function" && ptr.isNull())) {
      return fallback;
    }
    try {
      const raw =
        typeof ptr.readString === "function" ? ptr.readString() : String(ptr);
      if (!raw) {
        return fallback;
      }
      return JSON.parse(raw);
    } catch {
      return fallback;
    } finally {
      try {
        state.syms?.bh_str_free(ptr);
      } catch {
        // Ignore cleanup errors during degraded shutdown.
      }
    }
  }

  function failSoft(reason) {
    closeLibSafely();
    state.degradedReason = reason;
    return { ok: false, degradedReason: reason };
  }

  const bridge = {
    get isReady() {
      return state.ok;
    },

    get degradedReason() {
      return state.degradedReason;
    },

    init(profilePath, dylibPath) {
      if (state.lib || state.ok) {
        bridge.shutdown();
      }
      state.degradedReason = null;

      const ctypes = state.ctypes ?? resolveGeckoCtypes();
      if (!ctypes) {
        return failSoft("ctypes-unavailable");
      }
      state.ctypes = ctypes;

      const resolvedProfile = profilePath || resolveDefaultProfilePath();
      if (!resolvedProfile || typeof resolvedProfile !== "string") {
        return failSoft("invalid-profile-path");
      }

      const resolvedDylib = dylibPath || resolveDefaultDylibPath();
      if (!resolvedDylib || typeof resolvedDylib !== "string") {
        return failSoft("missing-dylib-path");
      }

      let lib;
      try {
        lib = ctypes.open(resolvedDylib);
      } catch (err) {
        return failSoft(`dylib-open-failed: ${err?.message ?? String(err)}`);
      }
      state.lib = lib;

      try {
        const abi = ctypes.default_abi;
        const u32 = ctypes.uint32_t;
        const i32 = ctypes.int32_t;
        const u64 = ctypes.uint64_t;
        const u64Ptr = ctypes.uint64_t.ptr;
        const cstr = ctypes.char.ptr;
        const voidT = ctypes.void_t;

        const bhAbiVersion = lib.declare("bh_abi_version", abi, u32);
        const foundAbi = toSafeNumber(bhAbiVersion());
        if (foundAbi !== EXPECTED_ABI_VERSION) {
          return failSoft(
            `abi-mismatch: expected ${EXPECTED_ABI_VERSION}, got ${foundAbi}`
          );
        }

        const tryDeclare = (name, ...args) => {
          try {
            return lib.declare(name, ...args);
          } catch {
            return null;
          }
        };

        state.syms = {
          bh_abi_version: bhAbiVersion,
          bh_init: lib.declare("bh_init", abi, u64, cstr),
          bh_destroy: lib.declare("bh_destroy", abi, voidT, u64),
          bh_str_free: lib.declare("bh_str_free", abi, voidT, cstr),
          bh_state_save: lib.declare("bh_state_save", abi, i32, u64),
          bh_workspace_create: lib.declare(
            "bh_workspace_create",
            abi,
            i32,
            u64,
            cstr,
            cstr,
            cstr,
            u32,
            u64Ptr
          ),
          bh_workspace_set_container: lib.declare(
            "bh_workspace_set_container",
            abi,
            i32,
            u64,
            u64,
            u32
          ),
          bh_workspace_list_json: lib.declare(
            "bh_workspace_list_json",
            abi,
            cstr,
            u64
          ),
          bh_workspace_switch_json: lib.declare(
            "bh_workspace_switch_json",
            abi,
            cstr,
            u64,
            u64,
            u64
          ),
          bh_tab_upsert: lib.declare(
            "bh_tab_upsert",
            abi,
            i32,
            u64,
            u64,
            u64,
            u32,
            cstr,
            cstr,
            cstr,
            u64,
            u32
          ),
          bh_tab_close: lib.declare("bh_tab_close", abi, i32, u64, cstr),
          bh_essential_set: lib.declare(
            "bh_essential_set",
            abi,
            i32,
            u64,
            cstr,
            cstr,
            cstr,
            u32,
            u32
          ),
          bh_split_mutate: lib.declare(
            "bh_split_mutate",
            abi,
            i32,
            u64,
            u64,
            u64,
            cstr
          ),
          bh_suspender_poll_json: lib.declare(
            "bh_suspender_poll_json",
            abi,
            cstr,
            u64,
            u64,
            u64,
            u64,
            u64
          ),
          bh_search_json: lib.declare(
            "bh_search_json",
            abi,
            cstr,
            u64,
            cstr,
            u64
          ),
          bh_essential_list_json: tryDeclare(
            "bh_essential_list_json",
            abi,
            cstr,
            u64
          ),
          bh_folder_create: tryDeclare(
            "bh_folder_create",
            abi,
            i32,
            u64,
            u64,
            cstr,
            u64Ptr
          ),
          bh_folder_rename: tryDeclare(
            "bh_folder_rename",
            abi,
            i32,
            u64,
            u64,
            cstr
          ),
          bh_folder_set_collapsed: tryDeclare(
            "bh_folder_set_collapsed",
            abi,
            i32,
            u64,
            u64,
            u32
          ),
          bh_folder_delete: tryDeclare(
            "bh_folder_delete",
            abi,
            i32,
            u64,
            u64
          ),
          bh_folder_list_json: tryDeclare(
            "bh_folder_list_json",
            abi,
            cstr,
            u64,
            u64
          ),
          bh_tab_set_folder: tryDeclare(
            "bh_tab_set_folder",
            abi,
            i32,
            u64,
            cstr,
            u64
          ),
          bh_tab_folders_json: tryDeclare(
            "bh_tab_folders_json",
            abi,
            cstr,
            u64,
            u64
          ),
        };
      } catch (err) {
        return failSoft(`symbol-bind-failed: ${err?.message ?? String(err)}`);
      }

      let handle;
      try {
        handle = state.syms.bh_init(resolvedProfile);
      } catch (err) {
        return failSoft(`bh-init-threw: ${err?.message ?? String(err)}`);
      }

      if (isZeroHandle(handle)) {
        return failSoft("bh-init-failed");
      }

      state.handle = handle;
      state.ok = true;
      state.degradedReason = null;
      return { ok: true, degradedReason: null };
    },

    saveState() {
      if (!state.ok) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const code = toSafeNumber(state.syms.bh_state_save(state.handle));
      return { ok: code === BH_OK, code };
    },

    createWorkspace(name, icon = "", color = "", userContextId = 0) {
      if (!state.ok) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE, id: null };
      }
      const outId = new state.ctypes.uint64_t(0);
      const code = toSafeNumber(
        state.syms.bh_workspace_create(
          state.handle,
          String(name ?? ""),
          String(icon ?? ""),
          String(color ?? ""),
          userContextId >>> 0,
          outId.address()
        )
      );
      if (code !== BH_OK) {
        return { ok: false, code, id: null };
      }
      return { ok: true, code: BH_OK, id: toSafeNumber(outId.value) };
    },

    setWorkspaceContainer(workspaceId, userContextId) {
      if (!state.ok) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const code = toSafeNumber(
        state.syms.bh_workspace_set_container(
          state.handle,
          Number(workspaceId),
          userContextId >>> 0
        )
      );
      return { ok: code === BH_OK, code };
    },

    listWorkspaces() {
      if (!state.ok) {
        return [];
      }
      const ptr = state.syms.bh_workspace_list_json(state.handle);
      const parsed = readAndFreeJson(ptr, []);
      return Array.isArray(parsed) ? parsed : [];
    },

    switchWorkspace(windowId, workspaceId) {
      if (!state.ok) {
        return null;
      }
      const ptr = state.syms.bh_workspace_switch_json(
        state.handle,
        Number(windowId),
        Number(workspaceId)
      );
      return readAndFreeJson(ptr, null);
    },

    upsertTab({
      windowId,
      workspaceId = 0,
      userContextId = 0,
      key,
      title = "",
      url = "",
      nowMs = Date.now(),
      flags = 0,
    }) {
      if (!state.ok) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const bitmask = encodeTabFlags(flags);
      const code = toSafeNumber(
        state.syms.bh_tab_upsert(
          state.handle,
          Number(windowId),
          Number(workspaceId),
          userContextId >>> 0,
          String(key ?? ""),
          String(title ?? ""),
          String(url ?? ""),
          Number(nowMs),
          bitmask
        )
      );
      return { ok: code === BH_OK, code };
    },

    closeTab(key) {
      if (!state.ok) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const code = toSafeNumber(
        state.syms.bh_tab_close(state.handle, String(key ?? ""))
      );
      return { ok: code === BH_OK, code };
    },

    setEssential(key, title = "", url = "", userContextId = 0, enabled = true) {
      if (!state.ok) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const flag = enabled ? 1 : 0;
      const code = toSafeNumber(
        state.syms.bh_essential_set(
          state.handle,
          String(key ?? ""),
          enabled ? String(title ?? "") : null,
          enabled ? String(url ?? "") : null,
          userContextId >>> 0,
          flag
        )
      );
      return { ok: code === BH_OK, code };
    },

    listEssentials() {
      if (!state.ok || !state.syms?.bh_essential_list_json) {
        return [];
      }
      const ptr = state.syms.bh_essential_list_json(state.handle);
      const parsed = readAndFreeJson(ptr, []);
      return Array.isArray(parsed) ? parsed : [];
    },

    createFolder(workspaceId, name) {
      if (!state.ok || !state.syms?.bh_folder_create) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE, id: null };
      }
      const outId = new state.ctypes.uint64_t(0);
      const code = toSafeNumber(
        state.syms.bh_folder_create(
          state.handle,
          Number(workspaceId),
          String(name ?? ""),
          outId.address()
        )
      );
      if (code !== BH_OK) {
        return { ok: false, code, id: null };
      }
      return { ok: true, code: BH_OK, id: toSafeNumber(outId.value) };
    },

    renameFolder(folderId, name) {
      if (!state.ok || !state.syms?.bh_folder_rename) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const code = toSafeNumber(
        state.syms.bh_folder_rename(
          state.handle,
          Number(folderId),
          String(name ?? "")
        )
      );
      return { ok: code === BH_OK, code };
    },

    setFolderCollapsed(folderId, collapsed) {
      if (!state.ok || !state.syms?.bh_folder_set_collapsed) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const code = toSafeNumber(
        state.syms.bh_folder_set_collapsed(
          state.handle,
          Number(folderId),
          collapsed ? 1 : 0
        )
      );
      return { ok: code === BH_OK, code };
    },

    deleteFolder(folderId) {
      if (!state.ok || !state.syms?.bh_folder_delete) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const code = toSafeNumber(
        state.syms.bh_folder_delete(state.handle, Number(folderId))
      );
      return { ok: code === BH_OK, code };
    },

    listFolders(workspaceId = 0) {
      if (!state.ok || !state.syms?.bh_folder_list_json) {
        return [];
      }
      const ptr = state.syms.bh_folder_list_json(
        state.handle,
        Number(workspaceId)
      );
      const parsed = readAndFreeJson(ptr, []);
      return Array.isArray(parsed) ? parsed : [];
    },

    setTabFolder(key, folderId) {
      if (!state.ok || !state.syms?.bh_tab_set_folder) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE };
      }
      const code = toSafeNumber(
        state.syms.bh_tab_set_folder(
          state.handle,
          String(key ?? ""),
          Number(folderId ?? 0)
        )
      );
      return { ok: code === BH_OK, code };
    },

    getTabFolders(workspaceId = 0) {
      if (!state.ok || !state.syms?.bh_tab_folders_json) {
        return {};
      }
      const ptr = state.syms.bh_tab_folders_json(
        state.handle,
        Number(workspaceId)
      );
      const parsed = readAndFreeJson(ptr, {});
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    },

    mutateSplit(windowId, workspaceId, op) {
      if (!state.ok) {
        return { ok: false, code: BH_ERR.INVALID_HANDLE, splitId: null };
      }
      let opJson;
      try {
        opJson = typeof op === "string" ? op : JSON.stringify(op);
      } catch {
        return { ok: false, code: BH_ERR.INVALID_JSON, splitId: null };
      }
      const rc = toSafeNumber(
        state.syms.bh_split_mutate(
          state.handle,
          Number(windowId),
          Number(workspaceId),
          opJson
        )
      );
      if (rc < 0) {
        return { ok: false, code: rc, splitId: null };
      }
      if (rc > 0) {
        return { ok: true, code: BH_OK, splitId: rc };
      }
      return { ok: true, code: BH_OK, splitId: null };
    },

    pollSuspender(nowMs, { normalMs, warnMs, criticalMs }) {
      if (!state.ok) {
        return [];
      }
      const ptr = state.syms.bh_suspender_poll_json(
        state.handle,
        Number(nowMs),
        Number(normalMs),
        Number(warnMs),
        Number(criticalMs)
      );
      const parsed = readAndFreeJson(ptr, []);
      return Array.isArray(parsed) ? parsed : [];
    },

    search(query, limit = 20) {
      if (!state.ok) {
        return [];
      }
      const ptr = state.syms.bh_search_json(
        state.handle,
        String(query ?? ""),
        Number(limit)
      );
      const parsed = readAndFreeJson(ptr, []);
      return Array.isArray(parsed) ? parsed : [];
    },

    shutdown() {
      if (state.ok && state.syms) {
        try {
          state.syms.bh_state_save(state.handle);
        } catch {
          // Best-effort save on shutdown.
        }
        try {
          state.syms.bh_destroy(state.handle);
        } catch {
          // Ignore destroy errors.
        }
      }
      closeLibSafely();
    },
  };

  return bridge;
}

export const BloodhoundBridge = createBloodhoundBridge();
