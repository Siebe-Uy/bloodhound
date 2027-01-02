import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BH_ERR,
  BH_OK,
  BH_TAB_FLAGS,
  EXPECTED_ABI_VERSION,
  createBloodhoundBridge,
  resolveSharedLibName,
} from "../modules/BloodhoundBridge.sys.mjs";
import {
  TAB_KEY_ATTR,
  createBloodhoundWorkspaces,
  getTabContainerId,
  resetSharedReboundContainers,
} from "../modules/BloodhoundWorkspaces.sys.mjs";
import {
  MAX_SPLIT_PANES,
  SPLIT_ACTIVE_CLASS,
  SPLIT_DIVIDER_CLASS,
  createBloodhoundSplitView,
} from "../modules/BloodhoundSplitView.sys.mjs";
import {
  SUSPENDER_PREFS,
  createBloodhoundSuspender,
} from "../modules/BloodhoundSuspender.sys.mjs";
import {
  BLOODHOUND_TAB_MIME,
  SIDEBAR_COLLAPSED_PREF,
  SIDEBAR_COMPACT_PREF,
  activateQuickSwitcherResult,
  collectSidebarSections,
  createSidebarController,
  createSidebarDragHandlers,
  isMacOSPlatform,
  mountSingleToolbarSlots,
  observeExtensionToolbarWidgets,
  openEssentialItem,
  removeEssentialItem,
  BLOODHOUND_ICON_DATA_URI,
  BLOODHOUND_NEWTAB_URL,
  promptBloodhoundText,
  resolveFaviconUrl,
  wireWindowLifecycle,
} from "../content/bloodhound-sidebar.js";

function createMockCtypes({
  openThrows = null,
  abiVersion = EXPECTED_ABI_VERSION,
  initHandle = 42,
  jsonResponses = {},
  readStringThrows = false,
  workspaceCreateId = 7,
  folderCreateId = 11,
  splitMutateCode = 3,
  omitOptionalSymbols = false,
} = {}) {
  const calls = [];
  let closed = 0;
  const freedPtrs = [];
  let nextPtrId = 1;

  const makePtr = (payload) => {
    const id = nextPtrId++;
    return {
      __id: id,
      isNull: () => payload === null,
      readString: () => {
        if (readStringThrows) {
          throw new Error("bad utf8");
        }
        return payload;
      },
    };
  };

  class MockUInt64Box {
    constructor(v = 0) {
      this.value = v;
    }
    address() {
      return this;
    }
  }

  const ctypes = {
    default_abi: "default_abi",
    uint32_t: "uint32_t",
    int32_t: "int32_t",
    uint64_t: Object.assign(MockUInt64Box, { ptr: "uint64_t*" }),
    char: { ptr: "char*" },
    void_t: "void_t",
    open(path) {
      calls.push(["open", path]);
      if (openThrows) {
        throw openThrows;
      }
      return {
        close() {
          closed += 1;
          calls.push(["close"]);
        },
        declare(name) {
          calls.push(["declare", name]);
          switch (name) {
            case "bh_abi_version":
              return () => abiVersion;
            case "bh_init":
              return (profileDir) => {
                calls.push(["bh_init", profileDir]);
                return initHandle;
              };
            case "bh_destroy":
              return (handle) => calls.push(["bh_destroy", handle]);
            case "bh_str_free":
              return (ptr) => {
                freedPtrs.push(ptr.__id);
                calls.push(["bh_str_free", ptr.__id]);
              };
            case "bh_state_save":
              return (handle) => {
                calls.push(["bh_state_save", handle]);
                return BH_OK;
              };
            case "bh_workspace_create":
              return (handle, nameArg, icon, color, userContextId, outId) => {
                calls.push([
                  "bh_workspace_create",
                  handle,
                  nameArg,
                  icon,
                  color,
                  userContextId,
                ]);
                outId.value = workspaceCreateId;
                return BH_OK;
              };
            case "bh_workspace_set_container":
              return (handle, workspaceId, userContextId) => {
                calls.push([
                  "bh_workspace_set_container",
                  handle,
                  workspaceId,
                  userContextId,
                ]);
                return BH_OK;
              };
            case "bh_workspace_list_json":
              return (handle) => {
                calls.push(["bh_workspace_list_json", handle]);
                return makePtr(
                  jsonResponses.workspaceList ??
                    JSON.stringify([
                      {
                        id: 1,
                        name: "Personal",
                        icon: "",
                        color: "",
                        user_context_id: 0,
                      },
                    ])
                );
              };
            case "bh_workspace_switch_json":
              return (handle, windowId, workspaceId) => {
                calls.push([
                  "bh_workspace_switch_json",
                  handle,
                  windowId,
                  workspaceId,
                ]);
                return makePtr(
                  jsonResponses.workspaceSwitch ??
                    JSON.stringify({
                      window_id: windowId,
                      workspace_id: workspaceId,
                      tab_keys: ["tab-1"],
                    })
                );
              };
            case "bh_tab_upsert":
              return (...args) => {
                calls.push(["bh_tab_upsert", ...args]);
                return BH_OK;
              };
            case "bh_tab_close":
              return (handle, key) => {
                calls.push(["bh_tab_close", handle, key]);
                return BH_OK;
              };
            case "bh_essential_set":
              return (...args) => {
                calls.push(["bh_essential_set", ...args]);
                return BH_OK;
              };
            case "bh_split_mutate":
              return (handle, windowId, workspaceId, opJson) => {
                calls.push([
                  "bh_split_mutate",
                  handle,
                  windowId,
                  workspaceId,
                  opJson,
                ]);
                return splitMutateCode;
              };
            case "bh_suspender_poll_json":
              return (...args) => {
                calls.push(["bh_suspender_poll_json", ...args]);
                return makePtr(
                  jsonResponses.suspenderPoll ?? JSON.stringify(["tab-old"])
                );
              };
            case "bh_search_json":
              return (handle, query, limit) => {
                calls.push(["bh_search_json", handle, query, limit]);
                return makePtr(
                  jsonResponses.search ??
                    JSON.stringify([
                      {
                        kind: "tab",
                        id_or_key: "tab-1",
                        title: "Docs",
                        subtitle: "https://example.com",
                        score: 42,
                      },
                    ])
                );
              };
            case "bh_essential_list_json":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle) => {
                calls.push(["bh_essential_list_json", handle]);
                return makePtr(
                  jsonResponses.essentialList ??
                    JSON.stringify([
                      {
                        id: 1,
                        key: "ess-1",
                        title: "Mail",
                        url: "https://mail.example",
                        user_context_id: 0,
                      },
                    ])
                );
              };
            case "bh_folder_create":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle, workspaceId, folderName, outId) => {
                calls.push(["bh_folder_create", handle, workspaceId, folderName]);
                outId.value = folderCreateId;
                return BH_OK;
              };
            case "bh_folder_rename":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle, folderId, folderName) => {
                calls.push(["bh_folder_rename", handle, folderId, folderName]);
                return BH_OK;
              };
            case "bh_folder_set_collapsed":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle, folderId, collapsed) => {
                calls.push(["bh_folder_set_collapsed", handle, folderId, collapsed]);
                return BH_OK;
              };
            case "bh_folder_delete":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle, folderId) => {
                calls.push(["bh_folder_delete", handle, folderId]);
                return BH_OK;
              };
            case "bh_folder_list_json":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle, workspaceId) => {
                calls.push(["bh_folder_list_json", handle, workspaceId]);
                return makePtr(
                  jsonResponses.folderList ??
                    JSON.stringify([
                      {
                        id: 11,
                        workspace_id: workspaceId || 1,
                        name: "Research",
                        collapsed: false,
                      },
                    ])
                );
              };
            case "bh_tab_set_folder":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle, key, folderId) => {
                calls.push(["bh_tab_set_folder", handle, key, folderId]);
                return BH_OK;
              };
            case "bh_tab_folders_json":
              if (omitOptionalSymbols) {
                throw new Error(`Missing optional symbol ${name}`);
              }
              return (handle, workspaceId) => {
                calls.push(["bh_tab_folders_json", handle, workspaceId]);
                return makePtr(
                  jsonResponses.tabFolders ??
                    JSON.stringify({ "tab-1": 11 })
                );
              };
            default:
              throw new Error(`Unexpected symbol ${name}`);
          }
        },
      };
    },
  };

  return { ctypes, calls, freedPtrs, getClosed: () => closed };
}

class FakeElement {
  constructor(tagName = "div", id = "") {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.dataset = {};
    this.attributes = new Map();
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.hidden = false;
    this.value = "";
    this._textContent = "";
    this.focused = false;
    this._classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((n) => this._classes.add(n)),
      remove: (...names) => names.forEach((n) => this._classes.delete(n)),
      contains: (n) => this._classes.has(n),
      toggle: (n, force) => {
        if (force === undefined) {
          if (this._classes.has(n)) {
            this._classes.delete(n);
            return false;
          }
          this._classes.add(n);
          return true;
        }
        if (force) {
          this._classes.add(n);
        } else {
          this._classes.delete(n);
        }
        return force;
      },
    };
  }
  get className() {
    return [...this._classes].join(" ");
  }
  set className(val) {
    this._classes = new Set(String(val).split(/\s+/).filter(Boolean));
  }
  get textContent() {
    if (this.children.length === 0) {
      return this._textContent;
    }
    return this._textContent + this.children.map((c) => c.textContent).join("");
  }
  set textContent(val) {
    this._textContent = String(val ?? "");
    for (const c of this.children) {
      c.parentNode = null;
    }
    this.children = [];
  }
  setAttribute(k, v) {
    const str = String(v);
    this.attributes.set(k, str);
    if (k.startsWith("data-")) {
      const camel = k
        .slice(5)
        .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = str;
    }
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  removeAttribute(k) {
    this.attributes.delete(k);
    if (k.startsWith("data-")) {
      const camel = k
        .slice(5)
        .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      delete this.dataset[camel];
    }
  }
  hasAttribute(k) {
    return this.attributes.has(k);
  }
  appendChild(child) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    if (!ref) {
      this.children.push(child);
      return child;
    }
    const idx = this.children.indexOf(ref);
    if (idx === -1) {
      this.children.push(child);
    } else {
      this.children.splice(idx, 0, child);
    }
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }
  replaceChildren(...nodes) {
    for (const c of this.children) {
      c.parentNode = null;
    }
    this.children = [];
    for (const n of nodes) {
      this.appendChild(n);
    }
  }
  get nextSibling() {
    if (!this.parentNode) {
      return null;
    }
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.children.length
      ? this.parentNode.children[idx + 1]
      : null;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) {
      return;
    }
    const idx = list.indexOf(fn);
    if (idx !== -1) {
      list.splice(idx, 1);
    }
  }
  dispatchEvent(event) {
    const evt = {
      type: event.type,
      target: event.target ?? this,
      currentTarget: this,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.stopped = true;
      },
      ...event,
    };
    const list = this.listeners.get(evt.type) ?? [];
    for (const fn of [...list]) {
      fn(evt);
    }
    return evt;
  }
  querySelectorAll(selector) {
    const results = [];
    const match = (el) => {
      if (selector.startsWith(".")) {
        return el.classList.contains(selector.slice(1));
      }
      if (selector.startsWith("#")) {
        return el.id === selector.slice(1);
      }
      return el.tagName.toLowerCase() === selector.toLowerCase();
    };
    const walk = (node) => {
      for (const child of node.children) {
        if (match(child)) {
          results.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return results;
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) {
        return true;
      }
      cur = cur.parentNode ?? null;
    }
    return false;
  }
  focus() {
    this.focused = true;
  }
  getBoundingClientRect() {
    return { left: 0, width: 1000, top: 0, height: 600 };
  }
}

function createFakeDocument(elementsById = {}) {
  const emitter = new FakeElement("#document");
  return {
    getElementById: (id) => elementsById[id] ?? null,
    createElement: (tag) => new FakeElement(tag),
    addEventListener: (type, fn) => emitter.addEventListener(type, fn),
    removeEventListener: (type, fn) => emitter.removeEventListener(type, fn),
    dispatchEvent: (event) => emitter.dispatchEvent(event),
  };
}

describe("BloodhoundBridge", () => {
  it("BloodhoundBridge fails soft when dylib missing or ABI version != 1", () => {
    const missingMock = createMockCtypes({
      openThrows: new Error("dlopen failed: file not found"),
    });
    const bridgeMissing = createBloodhoundBridge({ ctypes: missingMock.ctypes });
    const resMissing = bridgeMissing.init("/tmp/prof", "/missing/lib.dylib");
    assert.equal(resMissing.ok, false);
    assert.match(resMissing.degradedReason, /dylib-open-failed/);
    assert.equal(bridgeMissing.isReady, false);

    // Degraded calls must never throw
    assert.deepEqual(bridgeMissing.listWorkspaces(), []);
    assert.equal(bridgeMissing.switchWorkspace(1, 1), null);
    assert.deepEqual(bridgeMissing.pollSuspender(1000, { normalMs: 1, warnMs: 1, criticalMs: 1 }), []);
    assert.deepEqual(bridgeMissing.search("docs"), []);
    assert.equal(bridgeMissing.upsertTab({ windowId: 1, key: "t1" }).code, BH_ERR.INVALID_HANDLE);
    assert.equal(bridgeMissing.closeTab("t1").code, BH_ERR.INVALID_HANDLE);
    assert.equal(bridgeMissing.setEssential("t1", "A", "https://a", 0, true).code, BH_ERR.INVALID_HANDLE);
    assert.equal(bridgeMissing.mutateSplit(1, 1, { op: "create", tab_keys: ["a", "b"] }).ok, false);
    assert.doesNotThrow(() => bridgeMissing.shutdown());

    const badAbiMock = createMockCtypes({ abiVersion: 99 });
    const bridgeBadAbi = createBloodhoundBridge({ ctypes: badAbiMock.ctypes });
    const resBadAbi = bridgeBadAbi.init("/tmp/prof", "/tmp/libbloodhound.dylib");
    assert.equal(resBadAbi.ok, false);
    assert.match(resBadAbi.degradedReason, /abi-mismatch.*99/);
    assert.equal(badAbiMock.getClosed(), 1);

    const zeroHandleMock = createMockCtypes({ initHandle: 0 });
    const bridgeZero = createBloodhoundBridge({ ctypes: zeroHandleMock.ctypes });
    const resZero = bridgeZero.init("/tmp/prof", "/tmp/libbloodhound.dylib");
    assert.equal(resZero.ok, false);
    assert.equal(resZero.degradedReason, "bh-init-failed");
    assert.equal(zeroHandleMock.getClosed(), 1);
  });

  it("binds all 14 symbols and always frees native strings via bh_str_free", () => {
    const mock = createMockCtypes({
      jsonResponses: {
        workspaceList: "{not valid json",
      },
    });
    const bridge = createBloodhoundBridge({ ctypes: mock.ctypes });
    const initRes = bridge.init("/tmp/prof", "/tmp/libbloodhound.dylib");
    assert.deepEqual(initRes, { ok: true, degradedReason: null });
    assert.equal(bridge.isReady, true);

    assert.deepEqual(bridge.listWorkspaces(), []);
    assert.equal(mock.freedPtrs.length, 1);

    const created = bridge.createWorkspace("Work", "briefcase", "blue", 3);
    assert.deepEqual(created, { ok: true, code: BH_OK, id: 7 });
    assert.deepEqual(bridge.setWorkspaceContainer(7, 12), { ok: true, code: BH_OK });
    assert.ok(
      mock.calls.some(
        (c) => c[0] === "bh_workspace_set_container" && c[1] === 42 && c[2] === 7 && c[3] === 12
      )
    );

    const switched = bridge.switchWorkspace(1, 7);
    assert.deepEqual(switched, { window_id: 1, workspace_id: 7, tab_keys: ["tab-1"] });

    const upRes = bridge.upsertTab({
      windowId: 1,
      workspaceId: 7,
      userContextId: 3,
      key: "tab-1",
      title: "Docs",
      url: "https://example.com",
      nowMs: 1234,
      flags: { pinned: true, active: true, keepExempt: true },
    });
    assert.equal(upRes.ok, true);
    const upsertCall = mock.calls.find((c) => c[0] === "bh_tab_upsert");
    assert.equal(
      upsertCall[9],
      BH_TAB_FLAGS.PINNED | BH_TAB_FLAGS.ACTIVE | BH_TAB_FLAGS.KEEP_EXEMPT
    );

    assert.equal(bridge.setEssential("tab-1", "Docs", "https://example.com", 0, true).ok, true);
    assert.deepEqual(bridge.mutateSplit(1, 7, { op: "create", tab_keys: ["tab-1", "tab-2"] }), {
      ok: true,
      code: BH_OK,
      splitId: 3,
    });
    assert.deepEqual(
      bridge.pollSuspender(5000, { normalMs: 1000, warnMs: 500, criticalMs: 100 }),
      ["tab-old"]
    );
    assert.equal(bridge.search("doc", 10)[0].id_or_key, "tab-1");
    assert.equal(bridge.closeTab("tab-1").ok, true);
    assert.equal(bridge.saveState().ok, true);

    // Every JSON-returning call freed its pointer (list, switch, poll, search = 4)
    assert.equal(mock.freedPtrs.length, 4);

    bridge.shutdown();
    assert.equal(bridge.isReady, false);
    assert.equal(mock.getClosed(), 1);
    assert.ok(mock.calls.some((c) => c[0] === "bh_destroy" && c[1] === 42));

    // Also verify bh_str_free runs if readString throws
    const throwMock = createMockCtypes({ readStringThrows: true });
    const bridgeThrow = createBloodhoundBridge({ ctypes: throwMock.ctypes });
    bridgeThrow.init("/tmp/prof", "/tmp/libbloodhound.dylib");
    assert.deepEqual(bridgeThrow.search("x"), []);
    assert.equal(throwMock.freedPtrs.length, 1);
  });

  it("binds and calls all 8 folder/essential symbols and degrades safely when omitted or uninitialized", () => {
    // 1. Degraded / uninitialized bridge returns safe defaults
    const degraded = createBloodhoundBridge({
      ctypes: createMockCtypes({ openThrows: new Error("missing") }).ctypes,
    });
    degraded.init("/tmp/prof", "/missing/lib.dylib");
    assert.deepEqual(degraded.listEssentials(), []);
    assert.deepEqual(degraded.createFolder(1, "Docs"), {
      ok: false,
      code: BH_ERR.INVALID_HANDLE,
      id: null,
    });
    assert.deepEqual(degraded.renameFolder(11, "Renamed"), {
      ok: false,
      code: BH_ERR.INVALID_HANDLE,
    });
    assert.deepEqual(degraded.setFolderCollapsed(11, true), {
      ok: false,
      code: BH_ERR.INVALID_HANDLE,
    });
    assert.deepEqual(degraded.deleteFolder(11), {
      ok: false,
      code: BH_ERR.INVALID_HANDLE,
    });
    assert.deepEqual(degraded.listFolders(1), []);
    assert.deepEqual(degraded.setTabFolder("tab-1", 11), {
      ok: false,
      code: BH_ERR.INVALID_HANDLE,
    });
    assert.deepEqual(degraded.getTabFolders(1), {});

    // 2. Legacy mock dylib omitting optional symbols still initializes and returns safe defaults
    const legacyMock = createMockCtypes({ omitOptionalSymbols: true });
    const legacyBridge = createBloodhoundBridge({ ctypes: legacyMock.ctypes });
    assert.deepEqual(legacyBridge.init("/tmp/prof", "/tmp/libbloodhound.dylib"), {
      ok: true,
      degradedReason: null,
    });
    assert.deepEqual(legacyBridge.listEssentials(), []);
    assert.equal(legacyBridge.createFolder(1, "Docs").ok, false);
    assert.equal(legacyBridge.renameFolder(11, "New").ok, false);
    assert.equal(legacyBridge.setFolderCollapsed(11, true).ok, false);
    assert.equal(legacyBridge.deleteFolder(11).ok, false);
    assert.deepEqual(legacyBridge.listFolders(1), []);
    assert.equal(legacyBridge.setTabFolder("tab-1", 11).ok, false);
    assert.deepEqual(legacyBridge.getTabFolders(1), {});

    // 3. Full dylib binds and invokes all 8 new symbols and frees returned JSON strings
    const mock = createMockCtypes({ folderCreateId: 19 });
    const bridge = createBloodhoundBridge({ ctypes: mock.ctypes });
    assert.equal(bridge.init("/tmp/prof", "/tmp/libbloodhound.dylib").ok, true);

    assert.deepEqual(bridge.listEssentials(), [
      {
        id: 1,
        key: "ess-1",
        title: "Mail",
        url: "https://mail.example",
        user_context_id: 0,
      },
    ]);
    assert.deepEqual(bridge.createFolder(2, "Research"), {
      ok: true,
      code: BH_OK,
      id: 19,
    });
    assert.deepEqual(bridge.renameFolder(19, "Papers"), { ok: true, code: BH_OK });
    assert.deepEqual(bridge.setFolderCollapsed(19, true), { ok: true, code: BH_OK });
    assert.deepEqual(bridge.setFolderCollapsed(19, false), { ok: true, code: BH_OK });
    assert.deepEqual(bridge.deleteFolder(19), { ok: true, code: BH_OK });
    assert.deepEqual(bridge.listFolders(2), [
      { id: 11, workspace_id: 2, name: "Research", collapsed: false },
    ]);
    assert.deepEqual(bridge.setTabFolder("tab-1", 11), { ok: true, code: BH_OK });
    assert.deepEqual(bridge.getTabFolders(2), { "tab-1": 11 });

    // Verify exact C ABI call arguments
    assert.ok(mock.calls.some((c) => c[0] === "bh_folder_create" && c[1] === 42 && c[2] === 2 && c[3] === "Research"));
    assert.ok(mock.calls.some((c) => c[0] === "bh_folder_rename" && c[1] === 42 && c[2] === 19 && c[3] === "Papers"));
    assert.ok(mock.calls.some((c) => c[0] === "bh_folder_set_collapsed" && c[1] === 42 && c[2] === 19 && c[3] === 1));
    assert.ok(mock.calls.some((c) => c[0] === "bh_folder_set_collapsed" && c[1] === 42 && c[2] === 19 && c[3] === 0));
    assert.ok(mock.calls.some((c) => c[0] === "bh_folder_delete" && c[1] === 42 && c[2] === 19));
    assert.ok(mock.calls.some((c) => c[0] === "bh_tab_set_folder" && c[1] === 42 && c[2] === "tab-1" && c[3] === 11));
    // 3 JSON-returning calls freed their native pointers
    assert.equal(mock.freedPtrs.length, 3);
  });
});

describe("BloodhoundWorkspaces", () => {
  it("BloodhoundWorkspaces recovers missing container, shares rebind across windows, and selects target tab before hiding", () => {
    resetSharedReboundContainers();
    const identities = new Map([[2, { userContextId: 2, name: "Existing" }]]);
    let nextCid = 12;
    const createdContainers = [];
    const ContextualIdentityService = {
      getPublicIdentityFromId: (id) => identities.get(id) ?? null,
      create: (name, icon, color) => {
        const identity = { userContextId: nextCid++, name, icon, color };
        identities.set(identity.userContextId, identity);
        createdContainers.push(identity);
        return identity;
      },
    };

    const tabValues = new WeakMap();
    const SessionStore = {
      getTabValue: (tab, key) => tabValues.get(tab)?.get(key) ?? "",
      setTabValue: (tab, key, val) => {
        if (!tabValues.has(tab)) {
          tabValues.set(tab, new Map());
        }
        tabValues.get(tab).set(key, val);
      },
    };

    const upserts = [];
    const setContainerCalls = [];
    let saveCalls = 0;
    const workspacesList = [
      { id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 },
      { id: 2, name: "Work", icon: "briefcase", color: "blue", user_context_id: 5 },
    ];
    const mockBridge = {
      isReady: true,
      listWorkspaces: () => workspacesList,
      setWorkspaceContainer: (wsId, cid) => {
        setContainerCalls.push({ wsId, cid });
        const ws = workspacesList.find((w) => w.id === wsId);
        if (ws) {
          ws.user_context_id = cid;
        }
        return { ok: true, code: BH_OK };
      },
      saveState: () => {
        saveCalls += 1;
        return { ok: true, code: BH_OK };
      },
      upsertTab: (args) => {
        upserts.push(args);
        return { ok: true, code: BH_OK };
      },
      switchWorkspace: (windowId, workspaceId) => ({
        window_id: windowId,
        workspace_id: workspaceId,
        tab_keys: [],
      }),
      createWorkspace: () => ({ ok: true, code: BH_OK, id: 3 }),
    };

    const hiddenTabs = [];
    const shownTabs = [];
    const addedTabs = [];
    const orphanedTab = {
      userContextId: 99,
      label: "Restored",
      linkedBrowser: { currentURI: { spec: "https://example.org" } },
      getAttribute: (k) => (k === "usercontextid" ? "99" : null),
      hidden: false,
    };
    const essentialTab = {
      userContextId: 0,
      label: "Mail",
      essential: true,
      linkedBrowser: { currentURI: { spec: "https://mail.example" } },
      getAttribute: () => "0",
      hidden: false,
    };
    const workTab = {
      userContextId: 12,
      label: "Jira",
      linkedBrowser: { currentURI: { spec: "https://jira.example" } },
      getAttribute: (k) => (k === "usercontextid" ? "12" : null),
      hidden: false,
    };
    const gBrowser = {
      tabs: [orphanedTab, essentialTab, workTab],
      selectedTab: orphanedTab,
      hideTab: (tab) => {
        if (tab === gBrowser.selectedTab) {
          throw new Error("Firefox refuses to hide selectedTab");
        }
        tab.hidden = true;
        hiddenTabs.push(tab);
      },
      showTab: (tab) => {
        tab.hidden = false;
        shownTabs.push(tab);
      },
      addTab: (url, opts) => {
        addedTabs.push({ url, opts });
        return { url, ...opts };
      },
    };

    let counter = 0;
    const manager = createBloodhoundWorkspaces({
      bridge: mockBridge,
      contextualIdentityService: ContextualIdentityService,
      sessionStore: SessionStore,
      generateKey: () => `bh-key-${++counter}`,
    });

    const recovered = manager.reconcileContainers();
    // Default container 0 must NOT be recreated; missing container 5 MUST be recreated as 12
    assert.equal(createdContainers.length, 1);
    assert.equal(createdContainers[0].name, "Work");
    assert.equal(recovered.length, 1);
    assert.deepEqual(recovered[0], {
      workspaceId: 2,
      oldUserContextId: 5,
      newUserContextId: 12,
    });
    assert.equal(manager.getContainerForWorkspace(2), 12);
    assert.equal(manager.getContainerForWorkspace(1), 0);
    assert.deepEqual(setContainerCalls, [{ wsId: 2, cid: 12 }]);
    assert.equal(saveCalls, 1);

    // Second window instance MUST reuse rebound container 12 without calling cis.create() again
    const managerWin2 = createBloodhoundWorkspaces({
      bridge: mockBridge,
      contextualIdentityService: ContextualIdentityService,
      sessionStore: SessionStore,
      generateKey: () => `bh-key-${++counter}`,
    });
    const recoveredWin2 = managerWin2.reconcileContainers();
    assert.equal(createdContainers.length, 1);
    assert.equal(recoveredWin2.length, 0);
    assert.equal(managerWin2.getContainerForWorkspace(2), 12);

    manager.reconcileWindowTabs(1, gBrowser);

    // Stable key persisted via SessionStore
    const orphanKey = SessionStore.getTabValue(orphanedTab, TAB_KEY_ATTR);
    assert.equal(orphanKey, "bh-key-1");

    // Orphaned restored tab assigned to default workspace (1), never hidden on default workspace
    const orphanUpsert = upserts.find((u) => u.key === orphanKey);
    assert.equal(orphanUpsert.workspaceId, 1);
    assert.equal(orphanUpsert.userContextId, 0);

    // Switch to default workspace 1: orphanedTab & essentialTab visible, workTab hidden
    manager.switchWorkspace(1, 1, gBrowser);
    assert.equal(orphanedTab.hidden, false);
    assert.equal(essentialTab.hidden, false);
    assert.equal(workTab.hidden, true);
    assert.ok(hiddenTabs.includes(workTab));
    assert.ok(shownTabs.includes(orphanedTab));

    // Switch to Work (2): must select workTab BEFORE hiding orphanedTab (otherwise hideTab throws)
    manager.switchWorkspace(1, 2, gBrowser);
    assert.equal(gBrowser.selectedTab, workTab);
    assert.equal(essentialTab.hidden, false);
    assert.equal(workTab.hidden, false);
    assert.equal(orphanedTab.hidden, true);

    manager.openTabInActiveWorkspace(1, "https://work.example", gBrowser);
    assert.equal(addedTabs[0].opts.userContextId, 12);
    resetSharedReboundContainers();
  });

  it("opens and selects a new tab in the target container when switching to an empty workspace", () => {
    resetSharedReboundContainers();
    const tabValues = new WeakMap();
    const SessionStore = {
      getTabValue: (tab, key) => tabValues.get(tab)?.get(key) ?? "",
      setTabValue: (tab, key, val) => {
        if (!tabValues.has(tab)) {
          tabValues.set(tab, new Map());
        }
        tabValues.get(tab).set(key, val);
      },
    };
    const mockBridge = {
      isReady: true,
      listWorkspaces: () => [
        { id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 },
        { id: 2, name: "Empty", icon: "star", color: "purple", user_context_id: 4 },
      ],
      upsertTab: () => ({ ok: true, code: BH_OK }),
      switchWorkspace: (windowId, workspaceId) => ({
        window_id: windowId,
        workspace_id: workspaceId,
        tab_keys: [],
      }),
    };
    const personalTab = {
      userContextId: 0,
      label: "Home",
      hidden: false,
      getAttribute: () => "0",
    };
    const gBrowser = {
      tabs: [personalTab],
      selectedTab: personalTab,
      hideTab: (tab) => {
        if (tab === gBrowser.selectedTab) {
          throw new Error("Firefox refuses to hide selectedTab");
        }
        tab.hidden = true;
      },
      showTab: (tab) => {
        tab.hidden = false;
      },
      addTab: (url, opts) => {
        const created = {
          url,
          userContextId: opts.userContextId,
          hidden: false,
          getAttribute: (k) => (k === "usercontextid" ? String(opts.userContextId) : null),
        };
        gBrowser.tabs.push(created);
        return created;
      },
    };
    let seq = 0;
    const manager = createBloodhoundWorkspaces({
      bridge: mockBridge,
      sessionStore: SessionStore,
      generateKey: () => `empty-key-${++seq}`,
    });
    manager.reconcileWindowTabs(1, gBrowser);
    manager.switchWorkspace(1, 2, gBrowser);
    assert.equal(gBrowser.tabs.length, 2);
    assert.equal(gBrowser.selectedTab.url, "about:newtab");
    assert.equal(gBrowser.selectedTab.userContextId, 4);
    assert.equal(gBrowser.selectedTab.hidden, false);
    assert.equal(personalTab.hidden, true);
  });

  it("does not let createWorkspace with containerId 0 hijack the Default workspace mapping", () => {
    resetSharedReboundContainers();
    const mockBridge = {
      isReady: true,
      listWorkspaces: () => [
        { id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 },
      ],
      createWorkspace: () => ({ ok: true, code: BH_OK, id: 2 }),
    };
    const manager = createBloodhoundWorkspaces({
      bridge: mockBridge,
      contextualIdentityService: {
        create: () => null, // simulates failed container creation -> containerId 0
      },
    });
    assert.equal(manager.getDefaultWorkspaceId(), 1);
    const created = manager.createWorkspace({ name: "Fallback" });
    assert.equal(created.ok, true);
    assert.equal(created.userContextId, 0);
    assert.equal(manager.getWorkspaceForContainer(0), 1);
  });

  it("reconcileWindowTabs stamps data-bloodhound-essential on restored Essential tabs", () => {
    resetSharedReboundContainers();
    const tabValues = new WeakMap();
    const SessionStore = {
      getTabValue: (tab, key) => tabValues.get(tab)?.get(key) ?? "",
      setTabValue: (tab, key, val) => {
        if (!tabValues.has(tab)) {
          tabValues.set(tab, new Map());
        }
        tabValues.get(tab).set(key, val);
      },
    };
    const upserts = [];
    const mockBridge = {
      isReady: true,
      listWorkspaces: () => [
        { id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 },
      ],
      listEssentials: () => [
        {
          id: 1,
          key: "ess-mail",
          title: "Mail",
          url: "https://mail.example",
          user_context_id: 0,
        },
      ],
      upsertTab: (args) => {
        upserts.push(args);
        return { ok: true, code: BH_OK };
      },
    };

    const makeTab = (label, key) => {
      const el = new FakeElement("tab");
      el.label = label;
      el.userContextId = 0;
      el.linkedBrowser = { currentURI: { spec: `https://${label.toLowerCase()}.example` } };
      if (key) {
        SessionStore.setTabValue(el, TAB_KEY_ATTR, key);
      }
      return el;
    };

    const mailTab = makeTab("Mail", "ess-mail");
    const docsTab = makeTab("Docs", "normal-docs");
    const gBrowser = { tabs: [mailTab, docsTab] };

    const manager = createBloodhoundWorkspaces({
      bridge: mockBridge,
      sessionStore: SessionStore,
    });

    manager.reconcileWindowTabs(1, gBrowser);
    assert.equal(mailTab.getAttribute("data-bloodhound-essential"), "true");
    assert.equal(docsTab.getAttribute("data-bloodhound-essential"), null);
    const mailUpsert = upserts.find((u) => u.key === "ess-mail");
    const docsUpsert = upserts.find((u) => u.key === "normal-docs");
    assert.equal(mailUpsert.flags.essential, true);
    assert.equal(docsUpsert.flags.essential, false);
  });

  it("moveTabToWorkspace handles same-container move in place and cross-container reopen + close", () => {
    resetSharedReboundContainers();
    const tabValues = new WeakMap();
    const SessionStore = {
      getTabValue: (tab, key) => tabValues.get(tab)?.get(key) ?? "",
      setTabValue: (tab, key, val) => {
        if (!tabValues.has(tab)) {
          tabValues.set(tab, new Map());
        }
        tabValues.get(tab).set(key, val);
      },
    };
    const folderClears = [];
    const closedKeys = [];
    const upserts = [];
    const mockBridge = {
      isReady: true,
      listWorkspaces: () => [
        { id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 },
        { id: 2, name: "Side", icon: "", color: "", user_context_id: 0 },
        { id: 3, name: "Work", icon: "briefcase", color: "blue", user_context_id: 5 },
      ],
      listEssentials: () => [],
      setTabFolder: (key, folderId) => {
        folderClears.push({ key, folderId });
        return { ok: true, code: BH_OK };
      },
      upsertTab: (args) => {
        upserts.push(args);
        return { ok: true, code: BH_OK };
      },
      closeTab: (key) => {
        closedKeys.push(key);
        return { ok: true, code: BH_OK };
      },
    };

    const makeTab = (label, url, cid) => {
      const el = new FakeElement("tab");
      el.label = label;
      el.userContextId = cid;
      el.setAttribute("usercontextid", String(cid));
      el.linkedBrowser = { currentURI: { spec: url } };
      return el;
    };

    const tabA = makeTab("Home", "https://home.example", 0);
    const tabB = makeTab("Notes", "https://notes.example", 0);
    const removedTabs = [];
    const addedTabs = [];
    const gBrowser = {
      tabs: [tabA, tabB],
      selectedTab: tabA,
      hideTab: (t) => {
        if (t === gBrowser.selectedTab) {
          throw new Error("Cannot hide selectedTab");
        }
        t.hidden = true;
      },
      showTab: (t) => {
        t.hidden = false;
      },
      addTab: (url, opts) => {
        const created = makeTab("Reopened", url, opts.userContextId ?? 0);
        addedTabs.push({ url, opts, tab: created });
        gBrowser.tabs.push(created);
        return created;
      },
      removeTab: (t) => {
        removedTabs.push(t);
        const idx = gBrowser.tabs.indexOf(t);
        if (idx !== -1) {
          gBrowser.tabs.splice(idx, 1);
        }
      },
    };

    let seq = 0;
    const manager = createBloodhoundWorkspaces({
      bridge: mockBridge,
      sessionStore: SessionStore,
      generateKey: () => `mv-key-${++seq}`,
    });
    manager.reconcileWindowTabs(1, gBrowser);

    // 1. Same-container move (workspace 1 -> workspace 2, both cid 0): in place, folder cleared
    const sameRes = manager.moveTabToWorkspace(tabB, 2, 1, gBrowser);
    assert.equal(sameRes.ok, true);
    assert.equal(sameRes.reopened, false);
    assert.equal(sameRes.tab, tabB);
    assert.equal(tabB.hidden, true);
    assert.ok(
      folderClears.some((c) => c.key === "mv-key-2" && c.folderId === 0)
    );
    assert.ok(
      upserts.some((u) => u.key === "mv-key-2" && u.workspaceId === 2)
    );
    assert.equal(removedTabs.length, 0);

    // 2. Cross-container move (workspace 2 cid 0 -> workspace 3 cid 5): reopens in cid 5, clears folder, closes old tab
    const crossRes = manager.moveTabToWorkspace(tabB, 3, 1, gBrowser);
    assert.equal(crossRes.ok, true);
    assert.equal(crossRes.reopened, true);
    assert.notEqual(crossRes.tab, tabB);
    assert.equal(addedTabs.length, 1);
    assert.equal(addedTabs[0].url, "https://notes.example");
    assert.equal(addedTabs[0].opts.userContextId, 5);
    assert.equal(getTabContainerId(crossRes.tab), 5);
    assert.ok(removedTabs.includes(tabB));
    assert.ok(closedKeys.includes("mv-key-2"));
    const newKey = manager.getTabKey(crossRes.tab);
    assert.equal(newKey, "mv-key-3");
    assert.ok(
      folderClears.some((c) => c.key === "mv-key-3" && c.folderId === 0)
    );
    assert.ok(
      upserts.some((u) => u.key === "mv-key-3" && u.workspaceId === 3)
    );
    // Active workspace is still 1, so the reopened tab in workspace 3 is hidden
    assert.equal(crossRes.tab.hidden, true);
  });

  it("moveTabToWorkspace leaves folder untouched when cross-container reopen fails", () => {
    resetSharedReboundContainers();
    const tabValues = new WeakMap();
    const SessionStore = {
      getTabValue: (tab, key) => tabValues.get(tab)?.get(key) ?? "",
      setTabValue: (tab, key, val) => {
        if (!tabValues.has(tab)) {
          tabValues.set(tab, new Map());
        }
        tabValues.get(tab).set(key, val);
      },
    };
    const folderClears = [];
    const mockBridge = {
      isReady: true,
      listWorkspaces: () => [
        { id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 },
        { id: 2, name: "Work", icon: "briefcase", color: "blue", user_context_id: 5 },
      ],
      listEssentials: () => [],
      setTabFolder: (key, folderId) => {
        folderClears.push({ key, folderId });
        return { ok: true, code: BH_OK };
      },
      upsertTab: () => ({ ok: true, code: BH_OK }),
      closeTab: () => ({ ok: true, code: BH_OK }),
    };

    const tab = new FakeElement("tab");
    tab.label = "Notes";
    tab.userContextId = 0;
    tab.setAttribute("usercontextid", "0");
    tab.linkedBrowser = { currentURI: { spec: "https://notes.example" } };

    const manager = createBloodhoundWorkspaces({
      bridge: mockBridge,
      sessionStore: SessionStore,
      generateKey: () => "fail-mv-key",
    });

    // 1. Missing addTab
    const noAddTabRes = manager.moveTabToWorkspace(tab, 2, 1, { tabs: [tab] });
    assert.deepEqual(noAddTabRes, { ok: false, tab, reopened: false });
    assert.equal(folderClears.length, 0);

    // 2. addTab returns null
    const nullAddTabRes = manager.moveTabToWorkspace(tab, 2, 1, {
      tabs: [tab],
      addTab: () => null,
    });
    assert.deepEqual(nullAddTabRes, { ok: false, tab, reopened: false });
    assert.equal(folderClears.length, 0);
  });

  it("findEssentialAcrossWindows locates an open Essential in current or secondary browser window", () => {
    resetSharedReboundContainers();
    const tabValues = new WeakMap();
    const SessionStore = {
      getTabValue: (tab, key) => tabValues.get(tab)?.get(key) ?? "",
      setTabValue: (tab, key, val) => {
        if (!tabValues.has(tab)) {
          tabValues.set(tab, new Map());
        }
        tabValues.get(tab).set(key, val);
      },
    };
    const manager = createBloodhoundWorkspaces({
      bridge: { isReady: true, listWorkspaces: () => [] },
      sessionStore: SessionStore,
    });

    const localTab = new FakeElement("tab");
    SessionStore.setTabValue(localTab, TAB_KEY_ATTR, "ess-local");
    const remoteTab = new FakeElement("tab");
    SessionStore.setTabValue(remoteTab, TAB_KEY_ATTR, "ess-remote");

    const win1 = { id: "win1", closed: false };
    const gb1 = { ownerGlobal: win1, tabs: [localTab] };
    win1.gBrowser = gb1;

    const win2 = { id: "win2", closed: false };
    const gb2 = { ownerGlobal: win2, tabs: [remoteTab] };
    win2.gBrowser = gb2;

    // XPCOM-style enumerator
    const makeEnumerator = (items) => {
      let i = 0;
      return {
        hasMoreElements: () => i < items.length,
        getNext: () => items[i++],
      };
    };

    // Finds local Essential first
    const foundLocal = manager.findEssentialAcrossWindows(
      "ess-local",
      gb1,
      () => makeEnumerator([win1, win2])
    );
    assert.deepEqual(foundLocal, { window: win1, gBrowser: gb1, tab: localTab });

    // Finds Essential in secondary window
    const foundRemote = manager.findEssentialAcrossWindows(
      "ess-remote",
      gb1,
      () => makeEnumerator([win1, win2])
    );
    assert.deepEqual(foundRemote, { window: win2, gBrowser: gb2, tab: remoteTab });

    // Returns null when not open in any window
    assert.equal(
      manager.findEssentialAcrossWindows("ess-missing", gb1, () => makeEnumerator([win1, win2])),
      null
    );
  });

  it("openTabInActiveWorkspace selects the newly opened tab unless inBackground is true", () => {
    const bridge = {
      listWorkspaces: () => [{ id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 }],
    };
    const manager = createBloodhoundWorkspaces({ bridge });
    const existingTab = { key: "existing", url: "https://old.example" };
    const added = [];
    const gBrowser = {
      tabs: [existingTab],
      selectedTab: existingTab,
      addTab(url, opts) {
        const tab = { url, opts };
        added.push(tab);
        this.tabs.push(tab);
        return tab;
      },
    };

    const fgTab = manager.openTabInActiveWorkspace(1, "https://search.example", gBrowser);
    assert.equal(gBrowser.selectedTab, fgTab);
    assert.equal(fgTab.opts.userContextId, 0);
    assert.equal("inBackground" in fgTab.opts, false);

    const bgTab = manager.openTabInActiveWorkspace(1, "https://bg.example", gBrowser, {
      inBackground: true,
    });
    assert.equal(gBrowser.selectedTab, fgTab);
    assert.equal(bgTab.url, "https://bg.example");
  });
});

describe("BloodhoundSplitView", () => {
  it("BloodhoundSplitView targets direct panel children, enforces 4-pane cap, and clamps ratios", () => {
    const tabpanels = new FakeElement("tabpanels", "tabbrowser-tabpanels");
    const doc = createFakeDocument({ "tabbrowser-tabpanels": tabpanels });
    const panelEntries = ["t1", "t2", "t3", "t4", "t5"].map((k) => {
      const panel = new FakeElement("vbox", `panel-${k}`);
      const wrapper = new FakeElement("hbox", `wrapper-${k}`);
      const browser = new FakeElement("browser", `browser-${k}`);
      wrapper.appendChild(browser);
      panel.appendChild(wrapper);
      tabpanels.appendChild(panel);
      return [k, { panel, browser }];
    });
    const paneMap = new Map(panelEntries);

    const mutateCalls = [];
    const mockBridge = {
      isReady: true,
      mutateSplit: (windowId, workspaceId, op) => {
        mutateCalls.push({ windowId, workspaceId, op });
        if (op.op === "create") {
          return { ok: true, code: BH_OK, splitId: 10 };
        }
        return { ok: true, code: BH_OK, splitId: op.split_id ?? 10 };
      },
    };

    const split = createBloodhoundSplitView({
      bridge: mockBridge,
      document: doc,
      getPaneElement: (key) => paneMap.get(key)?.panel ?? null,
      getFocusElement: (key) => paneMap.get(key)?.browser ?? null,
    });

    assert.equal(MAX_SPLIT_PANES, 4);
    const created = split.createSplit(1, 1, ["t1", "t2"]);
    assert.equal(created.ok, true);
    assert.equal(created.splitId, 10);
    assert.equal(tabpanels.classList.contains(SPLIT_ACTIVE_CLASS), true);
    assert.equal(tabpanels.getAttribute("data-bloodhound-split-count"), "2");
    assert.equal(tabpanels.querySelectorAll(`.${SPLIT_DIVIDER_CLASS}`).length, 1);
    assert.equal(paneMap.get("t1").panel.getAttribute("data-bloodhound-split-pane"), "true");
    assert.equal(paneMap.get("t1").browser.hasAttribute("data-bloodhound-split-pane"), false);

    // Extreme ratio clamps iteratively to MIN_PANE_RATIO = 0.1 matching core/src/state.blood
    const clamped = split.resizePanes([0.01, 0.99]);
    assert.equal(clamped.ok, true);
    assert.deepEqual(clamped.ratios, [0.1, 0.9]);
    assert.equal(paneMap.get("t1").panel.style.flex, "0.1 1 0%");
    assert.equal(paneMap.get("t2").panel.style.flex, "0.9 1 0%");

    // Reject duplicate tab
    assert.equal(split.addPane("t2").code, BH_ERR.DUPLICATE_TAB);

    // Add 3rd and 4th panes cleanly
    assert.equal(split.addPane("t3").ok, true);
    assert.equal(split.addPane("t4").ok, true);
    assert.equal(tabpanels.getAttribute("data-bloodhound-split-count"), "4");
    assert.equal(tabpanels.querySelectorAll(`.${SPLIT_DIVIDER_CLASS}`).length, 3);

    // 5th pane rejected cleanly
    const fifth = split.addPane("t5");
    assert.equal(fifth.ok, false);
    assert.equal(fifth.code, BH_ERR.SPLIT_LIMIT);
    assert.equal(split.getState().panes.length, 4);

    // Invalid ratios rejected
    assert.equal(split.resizePanes([0.5, 0.5]).code, BH_ERR.INVALID_RATIO);
    assert.equal(split.resizePanes([0, 1, 1, 1]).code, BH_ERR.INVALID_RATIO);

    // Valid ratios update direct panel flex styles (normalized)
    const resized = split.resizePanes([2, 1, 1, 1]);
    assert.equal(resized.ok, true);
    assert.equal(paneMap.get("t1").panel.style.flex, "0.4 1 0%");
    assert.equal(paneMap.get("t2").panel.style.flex, "0.2 1 0%");

    // Focus marks the direct panel child and focuses nested native <browser>
    split.focusPane("t3");
    assert.equal(paneMap.get("t3").panel.getAttribute("data-bloodhound-split-focused"), "true");
    assert.equal(paneMap.get("t3").browser.focused, true);
    assert.equal(paneMap.get("t1").panel.hasAttribute("data-bloodhound-split-focused"), false);

    // Remove down to 2 panes keeps split active
    assert.equal(split.removePane("t4").ok, true);
    assert.equal(split.removePane("t3").ok, true);
    assert.equal(tabpanels.classList.contains(SPLIT_ACTIVE_CLASS), true);
    assert.equal(tabpanels.querySelectorAll(`.${SPLIT_DIVIDER_CLASS}`).length, 1);

    // Remove down to 1 pane dissolves split and removes class/styles/dividers
    assert.equal(split.removePane("t2").ok, true);
    assert.equal(tabpanels.classList.contains(SPLIT_ACTIVE_CLASS), false);
    assert.equal(tabpanels.hasAttribute("data-bloodhound-split-count"), false);
    assert.equal(tabpanels.querySelectorAll(`.${SPLIT_DIVIDER_CLASS}`).length, 0);
    assert.equal(paneMap.get("t1").panel.style.flex, "");
    assert.equal(paneMap.get("t1").panel.hasAttribute("data-bloodhound-split-pane"), false);
    assert.ok(mutateCalls.some((c) => c.op.op === "resize"));
  });

  it("notifies Blood core on dissolve() and before replacing an active split, and cleans up drag on pointercancel", () => {
    const tabpanels = new FakeElement("tabpanels", "tabbrowser-tabpanels");
    const doc = createFakeDocument({ "tabbrowser-tabpanels": tabpanels });
    const paneMap = new Map(
      ["t1", "t2", "t3"].map((k) => {
        const panel = new FakeElement("vbox", `panel-${k}`);
        tabpanels.appendChild(panel);
        return [k, panel];
      })
    );
    const mutateCalls = [];
    let nextSplitId = 20;
    const mockBridge = {
      isReady: true,
      mutateSplit: (windowId, workspaceId, op) => {
        mutateCalls.push({ windowId, workspaceId, op });
        if (op.op === "create") {
          return { ok: true, code: BH_OK, splitId: nextSplitId++ };
        }
        return { ok: true, code: BH_OK, splitId: op.split_id ?? null };
      },
    };
    const split = createBloodhoundSplitView({
      bridge: mockBridge,
      document: doc,
      getPaneElement: (key) => paneMap.get(key) ?? null,
    });

    split.createSplit(1, 1, ["t1", "t2"]);
    // Drag divider, cancel pointer, verify subsequent pointermove does not resize
    const divider = tabpanels.querySelectorAll(`.${SPLIT_DIVIDER_CLASS}`)[0];
    divider.dispatchEvent({ type: "pointerdown", clientX: 500 });
    const beforeCancel = mutateCalls.filter((c) => c.op.op === "resize").length;
    doc.dispatchEvent({ type: "pointermove", clientX: 600 });
    assert.equal(mutateCalls.filter((c) => c.op.op === "resize").length, beforeCancel + 1);
    doc.dispatchEvent({ type: "pointercancel" });
    doc.dispatchEvent({ type: "pointermove", clientX: 200 });
    assert.equal(mutateCalls.filter((c) => c.op.op === "resize").length, beforeCancel + 1);

    // dissolve() sends op:"dissolve" with split_id
    split.dissolve();
    const dissolveCall = mutateCalls.find((c) => c.op.op === "dissolve");
    assert.deepEqual(dissolveCall, {
      windowId: 1,
      workspaceId: 1,
      op: { op: "dissolve", split_id: 20 },
    });

    // Re-splitting immediately works, and replacing an active split dissolves the old one first
    split.createSplit(1, 1, ["t1", "t2"]);
    mutateCalls.length = 0;
    split.createSplit(1, 1, ["t2", "t3"]);
    assert.deepEqual(
      mutateCalls.map((c) => c.op.op),
      ["dissolve", "create"]
    );
    assert.equal(mutateCalls[0].op.split_id, 21);
  });
});

describe("BloodhoundSuspender", () => {
  it("BloodhoundSuspender discards only tab keys returned by Blood core", () => {
    const prefs = new Map([
      [SUSPENDER_PREFS.normalIdleMs, 900000],
      [SUSPENDER_PREFS.warnIdleMs, 180000],
      [SUSPENDER_PREFS.criticalIdleMs, 30000],
      [SUSPENDER_PREFS.pollIntervalMs, 30000],
    ]);
    assert.equal(SUSPENDER_PREFS.normalIdleMs, "bloodhound.suspender.normalIdleMs");
    assert.equal(SUSPENDER_PREFS.warnIdleMs, "bloodhound.suspender.warnIdleMs");
    assert.equal(SUSPENDER_PREFS.criticalIdleMs, "bloodhound.suspender.criticalIdleMs");
    assert.equal(SUSPENDER_PREFS.pollIntervalMs, "bloodhound.suspender.pollIntervalMs");

    const pollCalls = [];
    const mockBridge = {
      isReady: true,
      pollSuspender: (nowMs, thresholds) => {
        pollCalls.push({ nowMs, thresholds });
        return ["tab-a", "tab-missing", "tab-already-discarded", "tab-b"];
      },
    };

    const tabA = { key: "tab-a", hasAttribute: () => false };
    const tabB = { key: "tab-b", hasAttribute: () => false };
    const tabDiscarded = {
      key: "tab-already-discarded",
      hasAttribute: (k) => k === "discarded",
    };
    const tabsByKey = new Map([
      ["tab-a", tabA],
      ["tab-b", tabB],
      ["tab-already-discarded", tabDiscarded],
    ]);

    const discarded = [];
    const gBrowser = {
      discardBrowser: (tab) => discarded.push(tab.key),
    };

    let scheduled = null;
    let clearedId = null;
    const suspender = createBloodhoundSuspender({
      bridge: mockBridge,
      gBrowser,
      findTabByKey: (key) => tabsByKey.get(key) ?? null,
      getIntPref: (name, fallback) => prefs.get(name) ?? fallback,
      setIntervalFn: (fn, ms) => {
        scheduled = { fn, ms, id: 77 };
        return 77;
      },
      clearIntervalFn: (id) => {
        clearedId = id;
      },
    });

    const result = suspender.pollOnce(55555);
    assert.deepEqual(pollCalls[0], {
      nowMs: 55555,
      thresholds: { normalMs: 900000, warnMs: 180000, criticalMs: 30000 },
    });
    assert.deepEqual(discarded, ["tab-a", "tab-b"]);
    assert.deepEqual(result.discarded, ["tab-a", "tab-b"]);
    assert.deepEqual(result.skipped, ["tab-missing", "tab-already-discarded"]);

    suspender.start();
    assert.equal(scheduled.ms, 30000);
    suspender.stop();
    assert.equal(clearedId, 77);
  });
});

describe("bloodhound-sidebar controller", () => {
  it("handles compact auto-hide, popup pinning, essentials, pinned tabs, workspace switching, and Cmd+K quick-switcher", () => {
    const sidebar = new FakeElement("vbox", "bloodhound-sidebar");
    const edge = new FakeElement("hbox", "bloodhound-sidebar-edge");
    const essentials = new FakeElement("hbox", "bloodhound-essentials");
    const pinnedTabs = new FakeElement("vbox", "bloodhound-pinned-tabs");
    const workspaceSwitcher = new FakeElement("hbox", "bloodhound-workspace-switcher");
    const quickSwitcher = new FakeElement("vbox", "bloodhound-quick-switcher");
    quickSwitcher.hidden = true;
    const quickInput = new FakeElement("input", "bloodhound-quick-switcher-input");
    const quickResults = new FakeElement("vbox", "bloodhound-quick-switcher-results");

    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-sidebar-edge": edge,
      "bloodhound-essentials": essentials,
      "bloodhound-pinned-tabs": pinnedTabs,
      "bloodhound-workspace-switcher": workspaceSwitcher,
      "bloodhound-quick-switcher": quickSwitcher,
      "bloodhound-quick-switcher-input": quickInput,
      "bloodhound-quick-switcher-results": quickResults,
    });
    const win = new FakeElement("window");
    const searchQueries = [];
    const activated = [];
    const switchedWorkspaces = [];

    const controller = createSidebarController({
      document: doc,
      window: win,
      bridge: {
        isReady: true,
        listWorkspaces: () => [
          { id: 1, name: "Personal", icon: "", color: "blue", user_context_id: 0 },
          { id: 2, name: "Work", icon: "", color: "orange", user_context_id: 2 },
        ],
        search: (query, limit) => {
          searchQueries.push({ query, limit });
          return [
            { kind: "tab", id_or_key: "t1", title: "Blood Docs", subtitle: "https://blood", score: 50 },
            { kind: "workspace", id_or_key: "2", title: "Work", subtitle: "", score: 30 },
          ];
        },
      },
      getBoolPref: (name, fallback) =>
        name === SIDEBAR_COMPACT_PREF ? true : fallback,
      onActivateResult: (item) => activated.push(item),
      onSwitchWorkspace: (id) => switchedWorkspaces.push(id),
    });

    controller.init();
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    assert.equal(sidebar.getAttribute("data-revealed"), "false");

    // Hover edge reveals compact sidebar
    edge.dispatchEvent({ type: "pointerenter" });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");

    // Extension popup open pins sidebar open even when pointer leaves
    controller.setExtensionPopupOpen(true);
    assert.equal(sidebar.getAttribute("data-popup-open"), "true");
    sidebar.dispatchEvent({ type: "pointerleave" });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");

    // Closing popup allows compact sidebar to auto-hide again
    controller.setExtensionPopupOpen(false);
    assert.equal(sidebar.getAttribute("data-revealed"), "false");

    // Cmd+Alt+S toggles cleanly between compact and expanded (including macOS Option+S -> "ß")
    win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false, code: "KeyS", key: "ß" });
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false, code: "KeyS", key: "ß" });
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    assert.equal(sidebar.getAttribute("data-revealed"), "false");
    // Cmd+Shift+S (Firefox Screenshot) must NOT toggle compact mode
    win.dispatchEvent({ type: "keydown", metaKey: true, shiftKey: true, key: "S" });
    assert.equal(sidebar.getAttribute("data-mode"), "compact");

    // Essentials, pinned tabs, and workspace switcher render
    controller.renderEssentials([{ key: "e1", title: "Mail", url: "https://mail" }]);
    assert.equal(essentials.children.length, 1);

    const selectedPinned = [];
    const unpinned = [];
    controller.renderPinnedTabs(
      [{ key: "p1", title: "Spec", url: "https://spec.example" }],
      {
        onSelect: (tab) => selectedPinned.push(tab.key),
        onUnpin: (tab) => unpinned.push(tab.key),
      }
    );
    assert.equal(pinnedTabs.children.length, 1);
    const pinnedSelectBtn = pinnedTabs.children[0].children[0];
    const pinnedUnpinBtn = pinnedTabs.children[0].children[1];
    assert.equal(pinnedSelectBtn.getAttribute("data-tab-key"), "p1");
    pinnedSelectBtn.dispatchEvent({ type: "click" });
    pinnedUnpinBtn.dispatchEvent({ type: "click" });
    assert.deepEqual(selectedPinned, ["p1"]);
    assert.deepEqual(unpinned, ["p1"]);

    // Cmd+T opens Zen-style floating search bar for URLs and search queries
    controller.destroy();
    const openedUrls = [];
    const floatCtrl = createSidebarController({
      document: doc,
      window: win,
      bridge: { search: () => [] },
      onActivateResult: (item) => activated.push(item),
      onOpenUrl: (url) => openedUrls.push(url),
    });
    floatCtrl.init();
    win.dispatchEvent({ type: "keydown", metaKey: true, code: "KeyT", key: "t" });
    assert.equal(quickSwitcher.hidden, false);
    assert.equal(quickSwitcher.getAttribute("data-quick-mode"), "newtab");
    quickInput.value = "github.com/anomalyco/blood";
    quickInput.dispatchEvent({ type: "input" });
    quickInput.dispatchEvent({ type: "keydown", key: "Enter" });
    assert.equal(quickSwitcher.hidden, true);
    assert.deepEqual(openedUrls, ["https://github.com/anomalyco/blood"]);

    // Search query opens default search URL
    floatCtrl.openFloatingSearch();
    quickInput.value = "blood programming language";
    quickInput.dispatchEvent({ type: "input" });
    quickInput.dispatchEvent({ type: "keydown", key: "Enter" });
    assert.equal(
      openedUrls[1],
      "https://www.google.com/search?q=blood%20programming%20language"
    );
    floatCtrl.destroy();
    controller.init();

    controller.renderWorkspaces(1);
    assert.equal(workspaceSwitcher.children.length, 2);
    workspaceSwitcher.children[1].dispatchEvent({ type: "click" });
    assert.deepEqual(switchedWorkspaces, [2]);

    // Cmd+K opens quick-switcher, searches Blood core, navigates and selects
    win.dispatchEvent({ type: "keydown", metaKey: true, key: "k" });
    assert.equal(quickSwitcher.hidden, false);
    quickInput.value = "bl";
    quickInput.dispatchEvent({ type: "input" });
    assert.deepEqual(searchQueries[searchQueries.length - 1], { query: "bl", limit: 20 });
    assert.equal(quickResults.children.length, 2);

    quickInput.dispatchEvent({ type: "keydown", key: "ArrowDown" });
    quickInput.dispatchEvent({ type: "keydown", key: "Enter" });
    assert.equal(quickSwitcher.hidden, true);
    assert.equal(activated[0].id_or_key, "2");
    assert.equal(activated[0].kind, "workspace");

    // Escape closes quick-switcher
    controller.openQuickSwitcher();
    assert.equal(quickSwitcher.hidden, false);
    quickInput.dispatchEvent({ type: "keydown", key: "Escape" });
    assert.equal(quickSwitcher.hidden, true);

    // Explicit mode switching
    controller.setMode("collapsed");
    assert.equal(sidebar.getAttribute("data-mode"), "collapsed");
    controller.setMode("expanded");
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");

    controller.destroy();
  });

  it("renders tab list with active/audible/discarded indicators, close, new tab, and pins notification-popup", () => {
    const sidebar = new FakeElement("vbox", "bloodhound-sidebar");
    const tabList = new FakeElement("div", "bloodhound-tab-list");
    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-tab-list": tabList,
    });
    const win = new FakeElement("window");
    const controller = createSidebarController({
      document: doc,
      window: win,
      getBoolPref: (name, fallback) =>
        name === SIDEBAR_COMPACT_PREF ? true : fallback,
    });
    controller.init();

    // #notification-popup keeps compact sidebar revealed until popuphidden
    doc.dispatchEvent({ type: "popupshowing", target: { id: "notification-popup" } });
    assert.equal(sidebar.getAttribute("data-popup-open"), "true");
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    // Overlapping popup keeps sidebar open until both close
    doc.dispatchEvent({ type: "popupshowing", target: { id: "unified-extensions-panel" } });
    doc.dispatchEvent({ type: "popuphidden", target: { id: "notification-popup" } });
    assert.equal(sidebar.getAttribute("data-popup-open"), "true");
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    doc.dispatchEvent({ type: "popuphidden", target: { id: "unified-extensions-panel" } });
    assert.equal(sidebar.getAttribute("data-popup-open"), "false");
    assert.equal(sidebar.getAttribute("data-revealed"), "false");

    // Non-extension *-panel like #translations-panel must NOT pin compact sidebar
    doc.dispatchEvent({ type: "popupshowing", target: { id: "translations-panel" } });
    assert.equal(sidebar.getAttribute("data-popup-open"), "false");
    assert.equal(sidebar.getAttribute("data-revealed"), "false");
    // Bare .panel-viewstack outside extension panels must NOT pin compact sidebar
    doc.dispatchEvent({
      type: "popupshowing",
      target: {
        id: "",
        classList: { contains: (c) => c === "panel-viewstack" },
        closest: () => null,
      },
    });
    assert.equal(sidebar.getAttribute("data-popup-open"), "false");
    // .panel-viewstack inside #unified-extensions-panel MUST pin compact sidebar
    const extViewstack = {
      id: "",
      classList: { contains: (c) => c === "panel-viewstack" },
      closest: (sel) => (sel.includes("#unified-extensions-panel") ? { id: "unified-extensions-panel" } : null),
    };
    doc.dispatchEvent({ type: "popupshowing", target: extViewstack });
    assert.equal(sidebar.getAttribute("data-popup-open"), "true");
    doc.dispatchEvent({ type: "popuphidden", target: extViewstack });
    assert.equal(sidebar.getAttribute("data-popup-open"), "false");

    const selected = [];
    const closed = [];
    let newTabs = 0;
    controller.renderTabList(
      [
        { key: "t1", title: "Music", url: "https://m.example", audible: true, discarded: false },
        { key: "t2", title: "Old", url: "https://o.example", audible: false, discarded: true },
      ],
      {
        activeKey: "t1",
        onSelect: (tab) => selected.push(tab.key),
        onClose: (tab) => closed.push(tab.key),
        onNewTab: () => {
          newTabs += 1;
        },
      }
    );

    assert.equal(tabList.children.length, 3); // 2 tab rows + "+ New Tab"
    assert.equal(tabList.children[0].getAttribute("data-active"), "true");
    assert.equal(tabList.children[0].getAttribute("data-audible"), "true");
    assert.equal(tabList.children[0].children[0].getAttribute("aria-current"), "true");
    assert.match(tabList.children[0].children[0].textContent, /♪/);
    assert.equal(tabList.children[1].getAttribute("data-discarded"), "true");
    assert.match(tabList.children[1].children[0].textContent, /zzz/);

    tabList.children[0].children[0].dispatchEvent({ type: "click" });
    tabList.children[1].children[1].dispatchEvent({ type: "click" });
    tabList.children[2].dispatchEvent({ type: "click" });
    assert.deepEqual(selected, ["t1"]);
    assert.deepEqual(closed, ["t2"]);
    assert.equal(newTabs, 1);

    controller.destroy();
  });

  it("moves only pinned nav-bar extension buttons and leaves #unified-extensions-area untouched", () => {
    const navSlot = new FakeElement("div", "bloodhound-nav-slot");
    const urlbarSlot = new FakeElement("div", "bloodhound-urlbar-slot");
    const extSlot = new FakeElement("div", "bloodhound-extensions-slot");
    const navTarget = new FakeElement("hbox", "nav-bar-customization-target");
    const unifiedPanel = new FakeElement("panel", "unified-extensions-panel");
    const unifiedArea = new FakeElement("vbox", "unified-extensions-area");
    unifiedPanel.appendChild(unifiedArea);
    const backBtn = new FakeElement("toolbarbutton", "back-button");
    const fwdBtn = new FakeElement("toolbarbutton", "forward-button");
    const stopBtn = new FakeElement("toolbaritem", "stop-reload-button");
    const urlbar = new FakeElement("toolbaritem", "urlbar-container");
    const unifiedBtn = new FakeElement("toolbarbutton", "unified-extensions-button");
    const ublockBtn = new FakeElement("toolbarbutton", "ublock0_raymondhill_net-browser-action");
    const unpinnedBtn = new FakeElement("toolbaritem", "unpinned_ext-browser-action");
    const toolbar = new FakeElement("div", "bloodhound-sidebar-toolbar");
    const titlebarButtons = new FakeElement("hbox");
    titlebarButtons.className = "titlebar-buttonbox-container";
    navTarget.appendChild(ublockBtn);
    unifiedArea.appendChild(unpinnedBtn);

    const doc = createFakeDocument({
      "bloodhound-sidebar-toolbar": toolbar,
      "bloodhound-nav-slot": navSlot,
      "bloodhound-urlbar-slot": urlbarSlot,
      "bloodhound-extensions-slot": extSlot,
      "nav-bar-customization-target": navTarget,
      "unified-extensions-panel": unifiedPanel,
      "unified-extensions-area": unifiedArea,
      "back-button": backBtn,
      "forward-button": fwdBtn,
      "stop-reload-button": stopBtn,
      "urlbar-container": urlbar,
      "unified-extensions-button": unifiedBtn,
    });
    doc.querySelector = (sel) => (sel === ".titlebar-buttonbox-container" ? titlebarButtons : null);

    mountSingleToolbarSlots(doc);
    assert.equal(toolbar.children[0].id, "bloodhound-window-controls");
    assert.equal(toolbar.children[0].children[0], titlebarButtons);
    assert.equal(toolbar.children[0].children[1].id, "bloodhound-sidebar-actions");
    assert.equal(navSlot.parentNode.id, "bloodhound-toolbar-row");
    assert.equal(extSlot.parentNode, navSlot.parentNode);
    assert.equal(navSlot.children.length, 3);
    assert.equal(urlbarSlot.children[0], urlbar);
    assert.equal(extSlot.getAttribute("context"), "toolbar-context-menu");
    assert.equal(extSlot.children[0], ublockBtn);
    assert.equal(extSlot.children[1], unifiedBtn);
    // Unpinned extension stays inside #unified-extensions-area / #unified-extensions-panel
    assert.equal(unifiedArea.children.length, 1);
    assert.equal(unifiedArea.children[0], unpinnedBtn);
    assert.equal(unpinnedBtn.parentNode, unifiedArea);
    assert.equal(unifiedArea.parentNode, unifiedPanel);

    let observerCb = null;
    const observedTargets = [];
    let disconnected = false;
    class FakeObserver {
      constructor(cb) {
        observerCb = cb;
      }
      observe(target) {
        observedTargets.push(target);
      }
      disconnect() {
        disconnected = true;
      }
    }
    const cuiListeners = [];
    const fakeCUI = {
      AREA_NAVBAR: "nav-bar",
      AREA_ADDONS: "unified-extensions-area",
      addListener(l) {
        cuiListeners.push(l);
      },
      removeListener(l) {
        const idx = cuiListeners.indexOf(l);
        if (idx >= 0) {
          cuiListeners.splice(idx, 1);
        }
      },
    };
    const stop = observeExtensionToolbarWidgets(doc, {
      MutationObserverImpl: FakeObserver,
      CustomizableUI: fakeCUI,
    });
    assert.deepEqual(observedTargets, [navTarget]);
    assert.equal(cuiListeners.length, 1);

    const darkReaderBtn = new FakeElement("toolbarbutton", "addon_darkreader_org-browser-action");
    darkReaderBtn.setAttribute("cui-areatype", "toolbar");
    navTarget.appendChild(darkReaderBtn);
    observerCb([{ addedNodes: [darkReaderBtn] }]);
    // Newly installed/pinned extension sits to the left of #unified-extensions-button
    assert.equal(extSlot.children[0], ublockBtn);
    assert.equal(extSlot.children[1], darkReaderBtn);
    assert.equal(extSlot.children[2], unifiedBtn);

    // Unpinning moves extension out of #bloodhound-extensions-slot and into #unified-extensions-area
    const origGetById = doc.getElementById.bind(doc);
    doc.getElementById = (id) =>
      id === "addon_darkreader_org-browser-action" ? darkReaderBtn : origGetById(id);
    cuiListeners[0].onWidgetAdded("addon_darkreader_org-browser-action", "unified-extensions-area");
    assert.equal(darkReaderBtn.parentNode, unifiedArea);
    assert.equal(darkReaderBtn.getAttribute("cui-areatype"), "panel");
    assert.equal(extSlot.children.includes(darkReaderBtn), false);

    // Re-pinning puts it back before #unified-extensions-button
    cuiListeners[0].onWidgetAdded("addon_darkreader_org-browser-action", "nav-bar");
    assert.equal(darkReaderBtn.parentNode, extSlot);
    assert.equal(extSlot.children[extSlot.children.length - 1], unifiedBtn);

    // Removing from nav-bar strips it from extSlot
    cuiListeners[0].onWidgetRemoved("addon_darkreader_org-browser-action", "nav-bar");
    assert.equal(extSlot.children.includes(darkReaderBtn), false);

    stop();
    assert.equal(disconnected, true);
    assert.equal(cuiListeners.length, 0);

    // Clicking or pressing Enter/Space on reparented #unified-extensions-button toggles panel
    const toggledEvents = [];
    const extCtrl = createSidebarController({
      document: doc,
      window: new FakeElement("window"),
      isMac: true,
      onToggleExtensionsPanel: (evt) => toggledEvents.push(evt.type),
    });
    extCtrl.init();
    unifiedBtn.dispatchEvent({ type: "mousedown", button: 0, ctrlKey: false });
    unifiedBtn.dispatchEvent({ type: "mousedown", button: 2, ctrlKey: false });
    unifiedBtn.dispatchEvent({ type: "mousedown", button: 0, ctrlKey: true });
    unifiedBtn.dispatchEvent({ type: "keypress", key: "Enter" });
    unifiedBtn.dispatchEvent({ type: "keypress", key: " " });
    assert.deepEqual(toggledEvents, ["mousedown", "keypress", "keypress"]);
    extCtrl.destroy();
  });

  it("skips closing tabs and handles empty usercontextid attribute in collectSidebarSections", () => {
    const liveTab = {
      key: "t-live",
      label: "Live",
      closing: false,
      pinned: false,
      userContextId: 0,
      getAttribute: () => "0",
      hasAttribute: () => false,
    };
    const emptyAttrWorkTab = {
      key: "t-work-empty-attr",
      label: "Work",
      closing: false,
      pinned: false,
      userContextId: 3,
      getAttribute: (k) => (k === "usercontextid" ? "" : null),
      hasAttribute: () => false,
    };
    const closingTab = {
      key: "t-closing",
      label: "Closing",
      closing: true,
      pinned: false,
      userContextId: 0,
      getAttribute: () => "0",
      hasAttribute: () => false,
    };
    const wsForCid = (cid) => (cid === 3 ? 2 : 1);
    const sections = collectSidebarSections([liveTab, emptyAttrWorkTab, closingTab], 1, {
      getTabKey: (tab) => tab.key,
      getWorkspaceForContainer: wsForCid,
      getTabContainerId,
    });
    assert.deepEqual(
      sections.regularTabs.map((t) => t.key),
      ["t-live"]
    );
    const workSections = collectSidebarSections([liveTab, emptyAttrWorkTab, closingTab], 2, {
      getTabKey: (tab) => tab.key,
      getWorkspaceForContainer: wsForCid,
    });
    assert.deepEqual(
      workSections.regularTabs.map((t) => t.key),
      ["t-work-empty-attr"]
    );
  });

  it("forwards TabOpen, TabClose, TabSelect, TabAttrModified, and SSWindowStateReady with debounced save", () => {
    const tabContainer = new FakeElement("tabs");
    const win = new FakeElement("window");
    const calls = [];
    let saves = 0;
    let nextTimerId = 1;
    const timers = new Map();
    const gBrowser = { tabContainer, selectedTab: null };
    const tabA = { key: "k-a", selected: false };
    const tabB = { key: "k-b", selected: true };
    let splitPanes = ["k-a", "k-c"];
    const workspaces = {
      getTabKey: (t) => t?.key ?? "",
      syncTab: (t, wid, opts) => calls.push(["syncTab", t.key, wid, opts]),
      handleTabClose: (t) => calls.push(["closeTab", t.key]),
      reconcileContainers: () => calls.push(["reconcileContainers"]),
      reconcileWindowTabs: (wid) => calls.push(["reconcileWindowTabs", wid]),
    };
    const splitView = {
      getState: () => ({ panes: [...splitPanes] }),
      removePane: (k) => {
        calls.push(["removePane", k]);
        splitPanes = splitPanes.filter((p) => p !== k);
      },
      focusPane: (k) => calls.push(["focusPane", k]),
      dissolve: () => {
        calls.push(["dissolve"]);
        splitPanes = [];
      },
    };
    const bridge = {
      isReady: true,
      saveState: () => {
        saves += 1;
      },
    };
    let renders = 0;
    const lifecycle = wireWindowLifecycle({
      gBrowser,
      window: win,
      windowId: 9,
      workspaces,
      splitView,
      bridge,
      onRender: () => {
        renders += 1;
      },
      saveDebounceMs: 500,
      setTimeoutFn: (fn) => {
        const id = nextTimerId++;
        timers.set(id, fn);
        return id;
      },
      clearTimeoutFn: (id) => timers.delete(id),
    });

    tabContainer.dispatchEvent({ type: "TabOpen", target: tabA });
    tabContainer.dispatchEvent({ type: "TabAttrModified", target: tabA });
    tabContainer.dispatchEvent({ type: "TabSelect", target: tabA });
    tabContainer.dispatchEvent({ type: "TabSelect", target: tabB }); // outside split -> dissolve
    tabContainer.dispatchEvent({ type: "TabClose", target: tabA });
    win.dispatchEvent({ type: "SSWindowStateReady" });

    assert.equal(renders, 6);
    assert.ok(calls.some((c) => c[0] === "syncTab" && c[1] === "k-a" && c[2] === 9));
    // Background TabAttrModified on inactive tabA must pass nowMs: 0 and leave exempt undefined
    assert.equal(calls[1][0], "syncTab");
    assert.equal(calls[1][3].nowMs, 0);
    assert.equal(calls[1][3].exempt, undefined);
    // TabOpen / TabSelect pass positive nowMs
    assert.ok(calls[0][3].nowMs > 0);
    assert.ok(calls[2][3].nowMs > 0);
    assert.ok(calls.some((c) => c[0] === "focusPane" && c[1] === "k-a"));
    assert.ok(calls.some((c) => c[0] === "dissolve"));
    assert.ok(calls.some((c) => c[0] === "closeTab" && c[1] === "k-a"));
    assert.ok(calls.some((c) => c[0] === "reconcileContainers"));
    assert.ok(calls.some((c) => c[0] === "reconcileWindowTabs" && c[1] === 9));

    // Debounced: only 1 pending timer fires 1 save
    assert.equal(timers.size, 1);
    assert.equal(saves, 0);
    for (const fn of timers.values()) {
      fn();
    }
    timers.clear();
    assert.equal(saves, 1);

    // dispose() flushes any pending debounced save immediately
    tabContainer.dispatchEvent({ type: "TabAttrModified", target: tabA });
    assert.equal(timers.size, 1);
    lifecycle.dispose();
    assert.equal(timers.size, 0);
    assert.equal(saves, 2);
  });

  it("renders sidebar compact toggle, split toggle, new workspace button, and tab pin/split actions", () => {
    const sidebar = new FakeElement("vbox", "bloodhound-sidebar");
    const toolbar = new FakeElement("div", "bloodhound-sidebar-toolbar");
    const tabList = new FakeElement("div", "bloodhound-tab-list");
    const wsBar = new FakeElement("nav", "bloodhound-workspace-switcher");
    const elements = {
      "bloodhound-sidebar": sidebar,
      "bloodhound-sidebar-toolbar": toolbar,
      "bloodhound-tab-list": tabList,
      "bloodhound-workspace-switcher": wsBar,
    };
    const doc = {
      getElementById: (id) => {
        if (elements[id]) {
          return elements[id];
        }
        for (const root of Object.values(elements)) {
          const found = root.querySelectorAll(`#${id}`)[0];
          if (found) {
            return found;
          }
        }
        return null;
      },
      createElement: (tag) => new FakeElement(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
      querySelector: () => null,
    };
    const win = new FakeElement("window");
    mountSingleToolbarSlots(doc);

    let createdWs = 0;
    let splitToggled = 0;
    const pinned = [];
    const splitTabs = [];
    const controller = createSidebarController({
      document: doc,
      window: win,
      bridge: {
        isReady: true,
        listWorkspaces: () => [{ id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 }],
      },
      onCreateWorkspace: () => {
        createdWs += 1;
      },
      onSplitActive: () => {
        splitToggled += 1;
      },
    });
    controller.init();
    controller.renderWorkspaces(1);
    controller.renderTabList([{ key: "t1", title: "Alpha", url: "https://a.example" }], {
      activeKey: "t1",
      onPin: (t) => pinned.push(t.key),
      onSplit: (t) => splitTabs.push(t.key),
      onClose: () => {},
    });

    doc.getElementById("bloodhound-compact-toggle").dispatchEvent({ type: "click" });
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    doc.getElementById("bloodhound-compact-toggle").dispatchEvent({ type: "click" });
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");

    doc.getElementById("bloodhound-split-toggle").dispatchEvent({ type: "click" });
    assert.equal(splitToggled, 1);

    wsBar.children[1].dispatchEvent({ type: "click" });
    assert.equal(createdWs, 1);

    tabList.children[0].children[1].dispatchEvent({ type: "click" });
    tabList.children[0].children[2].dispatchEvent({ type: "click" });
    assert.deepEqual(pinned, ["t1"]);
    assert.deepEqual(splitTabs, ["t1"]);

    controller.destroy();
  });

  it("keeps compact sidebar stable across slide-in grace delay, edge transitions, and macOS native window controls", () => {
    const sidebar = new FakeElement("aside", "bloodhound-sidebar");
    sidebar.offsetWidth = 240;
    const edge = new FakeElement("div", "bloodhound-sidebar-edge");
    const windowControls = new FakeElement("div", "bloodhound-window-controls");
    windowControls.getBoundingClientRect = () => ({ left: 10, right: 230, top: 12, bottom: 40, width: 220, height: 28 });
    sidebar.appendChild(windowControls);

    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-sidebar-edge": edge,
      "bloodhound-window-controls": windowControls,
    });
    const win = new FakeElement("window");

    let nextTimerId = 1;
    const timers = new Map();
    const controller = createSidebarController({
      document: doc,
      window: win,
      getBoolPref: (name, fallback) =>
        name === SIDEBAR_COMPACT_PREF ? true : fallback,
      compactHideDelayMs: 220,
      setTimeoutFn: (fn, ms) => {
        const id = nextTimerId++;
        timers.set(id, { fn, ms });
        return id;
      },
      clearTimeoutFn: (id) => {
        timers.delete(id);
      },
    });
    controller.init();
    assert.equal(sidebar.getAttribute("data-revealed"), "false");

    // Hover edge reveals compact sidebar
    edge.dispatchEvent({ type: "pointerenter" });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");

    // Moving from sidebar onto the edge strip must NOT collapse or schedule hide
    sidebar.dispatchEvent({ type: "pointerleave", relatedTarget: edge, clientX: 2, clientY: 20 });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    assert.equal(timers.size, 0);

    // Moving onto native macOS traffic lights (relatedTarget === null inside #bloodhound-window-controls)
    // must keep the sidebar open without scheduling a hide timer
    sidebar.dispatchEvent({ type: "pointerleave", relatedTarget: null, clientX: 24, clientY: 22 });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    assert.equal(timers.size, 0);

    // Moving pointer into the webpage past sidebar width schedules a delayed hide
    doc.dispatchEvent({ type: "pointermove", clientX: 300, clientY: 120 });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    assert.equal(timers.size, 1);

    // Moving back within sidebar width during the grace period cancels the hide
    doc.dispatchEvent({ type: "pointermove", clientX: 120, clientY: 120 });
    assert.equal(timers.size, 0);
    assert.equal(sidebar.getAttribute("data-revealed"), "true");

    // Leaving sidebar into webpage hides after the grace delay fires
    sidebar.dispatchEvent({ type: "pointerleave", relatedTarget: new FakeElement("browser"), clientX: 260, clientY: 120 });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    assert.equal(timers.size, 1);
    const [{ fn: hideFn, ms: delayMs }] = [...timers.values()];
    assert.equal(delayMs, 220);
    timers.clear();
    hideFn();
    assert.equal(sidebar.getAttribute("data-revealed"), "false");

    // Re-open, then blur window -> hides immediately and clears timers
    edge.dispatchEvent({ type: "pointerenter" });
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    win.dispatchEvent({ type: "blur" });
    assert.equal(sidebar.getAttribute("data-revealed"), "false");

    // destroy() cancels any pending hide timer
    edge.dispatchEvent({ type: "pointerenter" });
    sidebar.dispatchEvent({ type: "pointerleave", relatedTarget: new FakeElement("browser"), clientX: 280, clientY: 120 });
    assert.equal(timers.size, 1);
    controller.destroy();
    assert.equal(timers.size, 0);
  });

  it("persists compact/expanded sidebar mode across restarts via bloodhound.sidebar.compactMode", () => {
    const sidebar = new FakeElement("aside", "bloodhound-sidebar");
    const compactBtn = new FakeElement("button", "bloodhound-compact-toggle");
    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-compact-toggle": compactBtn,
    });
    const win = new FakeElement("window");
    const prefs = new Map([[SIDEBAR_COMPACT_PREF, false]]);

    const makeCtrl = () =>
      createSidebarController({
        document: doc,
        window: win,
        getBoolPref: (name, fallback) => (prefs.has(name) ? prefs.get(name) : fallback),
        setBoolPref: (name, value) => prefs.set(name, Boolean(value)),
      });

    const first = makeCtrl();
    first.init();
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");

    // Clicking compact toggle saves compactMode = true
    compactBtn.dispatchEvent({ type: "click" });
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    assert.equal(prefs.get(SIDEBAR_COMPACT_PREF), true);
    first.destroy();

    // New session restores compact mode
    const second = makeCtrl();
    second.init();
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    assert.equal(sidebar.getAttribute("data-revealed"), "false");

    // Toggling back via Cmd+Alt+S saves compactMode = false
    win.dispatchEvent({
      type: "keydown",
      metaKey: true,
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      code: "KeyS",
      key: "ß",
    });
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");
    assert.equal(prefs.get(SIDEBAR_COMPACT_PREF), false);
    second.destroy();

    // Next session restores expanded mode
    const third = makeCtrl();
    third.init();
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");
    assert.equal(sidebar.getAttribute("data-revealed"), "true");
    third.destroy();
  });

  it("resolveSharedLibName maps Darwin, Linux, and WINNT to platform library filenames", () => {
    assert.equal(resolveSharedLibName("Darwin"), "libbloodhound.dylib");
    assert.equal(resolveSharedLibName("Linux"), "libbloodhound.so");
    assert.equal(resolveSharedLibName("WINNT"), "bloodhound.dll");
    assert.equal(resolveSharedLibName("Unknown"), "libbloodhound.dylib");
  });

  it("uses Ctrl shortcuts and Ctrl+Alt+S tooltip on Linux and Windows (isMac: false)", () => {
    assert.equal(isMacOSPlatform({ os: "Darwin" }), true);
    assert.equal(isMacOSPlatform({ os: "Linux" }), false);
    assert.equal(isMacOSPlatform({ os: "WINNT" }), false);

    const sidebar = new FakeElement("aside", "bloodhound-sidebar");
    const compactBtn = new FakeElement("button", "bloodhound-compact-toggle");
    const overlay = new FakeElement("div", "bloodhound-quick-switcher");
    overlay.hidden = true;
    const input = new FakeElement("input", "bloodhound-quick-switcher-input");
    const results = new FakeElement("div", "bloodhound-quick-switcher-results");
    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-compact-toggle": compactBtn,
      "bloodhound-quick-switcher": overlay,
      "bloodhound-quick-switcher-input": input,
      "bloodhound-quick-switcher-results": results,
    });
    const win = new FakeElement("window");

    const ctrl = createSidebarController({
      document: doc,
      window: win,
      isMac: false,
      bridge: { search: () => [] },
    });
    ctrl.init();

    assert.equal(compactBtn.getAttribute("title"), "Compact mode (Ctrl+Alt+S)");

    // Ctrl+K opens quick-switcher
    win.dispatchEvent({
      type: "keydown",
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      code: "KeyK",
      key: "k",
    });
    assert.equal(overlay.hidden, false);
    ctrl.closeQuickSwitcher();

    // Ctrl+T opens floating search
    win.dispatchEvent({
      type: "keydown",
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      code: "KeyT",
      key: "t",
    });
    assert.equal(overlay.hidden, false);
    ctrl.closeQuickSwitcher();

    // Ctrl+Alt+S toggles compact mode
    win.dispatchEvent({
      type: "keydown",
      ctrlKey: true,
      metaKey: false,
      altKey: true,
      shiftKey: false,
      code: "KeyS",
      key: "s",
    });
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    assert.equal(compactBtn.getAttribute("title"), "Expand sidebar (Ctrl+Alt+S)");

    ctrl.destroy();
  });

  it("resolveFaviconUrl resolves direct icon/image, page-icon for http(s), and empty otherwise", () => {
    assert.equal(
      resolveFaviconUrl({ icon: "https://cdn.example/a.png", url: "https://a.example" }),
      "https://cdn.example/a.png"
    );
    assert.equal(
      resolveFaviconUrl({ image: "data:image/png;base64,AA", url: "https://a.example" }),
      "data:image/png;base64,AA"
    );
    assert.equal(
      resolveFaviconUrl({ icon: "", url: "https://mail.example/inbox" }),
      "page-icon:https://mail.example/inbox"
    );
    assert.equal(
      resolveFaviconUrl({ url: "http://localhost:3000" }),
      "page-icon:http://localhost:3000"
    );
    assert.equal(resolveFaviconUrl({ url: "about:newtab" }), BLOODHOUND_ICON_DATA_URI);
    assert.equal(resolveFaviconUrl({ url: BLOODHOUND_NEWTAB_URL }), BLOODHOUND_ICON_DATA_URI);
    assert.equal(
      resolveFaviconUrl({
        icon: "chrome://branding/content/icon32.png",
        url: "about:preferences",
      }),
      BLOODHOUND_ICON_DATA_URI
    );
    assert.equal(resolveFaviconUrl({ url: "about:blank" }), "");
    assert.equal(resolveFaviconUrl(null), "");
  });

  it("promptBloodhoundText uses Services.prompt with custom dialog title instead of window.prompt", () => {
    const calls = [];
    const promptService = {
      prompt(win, title, text, valueObj) {
        calls.push({ win, title, text, initial: valueObj.value });
        valueObj.value = "Design Docs";
        return true;
      },
    };
    const fakeWin = {
      prompt() {
        throw new Error("window.prompt should not be called when Services.prompt is available");
      },
    };
    const result = promptBloodhoundText("New Folder", "Folder name:", "", {
      promptService,
      window: fakeWin,
    });
    assert.equal(result, "Design Docs");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].title, "New Folder");
    assert.equal(calls[0].text, "Folder name:");

    const cancelled = promptBloodhoundText("Rename Folder", "Folder name:", "Old", {
      promptService: { prompt: () => false },
      window: fakeWin,
    });
    assert.equal(cancelled, null);
  });

  it("collectSidebarSections extracts tab.image and merges unloaded persisted Essentials", () => {
    const openEssential = {
      key: "ess-open",
      label: "Mail",
      image: "https://mail.example/favicon.ico",
      linkedBrowser: { currentURI: { spec: "https://mail.example" } },
      closing: false,
      pinned: false,
      userContextId: 0,
      getAttribute: (k) => (k === "data-bloodhound-essential" ? "true" : k === "usercontextid" ? "0" : null),
      hasAttribute: () => false,
    };
    const pinnedTab = {
      key: "pin-1",
      label: "Docs",
      image: "https://docs.example/icon.png",
      linkedBrowser: { currentURI: { spec: "https://docs.example" } },
      closing: false,
      pinned: true,
      userContextId: 0,
      getAttribute: () => "0",
      hasAttribute: () => false,
    };
    const regularTab = {
      key: "reg-1",
      label: "Home",
      image: "",
      linkedBrowser: { currentURI: { spec: "https://home.example" } },
      closing: false,
      pinned: false,
      userContextId: 0,
      getAttribute: () => "0",
      hasAttribute: () => false,
    };

    const sections = collectSidebarSections([openEssential, pinnedTab, regularTab], 1, {
      getTabKey: (t) => t.key,
      getWorkspaceForContainer: () => 1,
      persistedEssentials: [
        { id: 1, key: "ess-open", title: "Mail", url: "https://mail.example", user_context_id: 0 },
        { id: 2, key: "ess-closed", title: "Calendar", url: "https://cal.example", user_context_id: 2 },
      ],
    });

    assert.equal(sections.essentials.length, 2);
    assert.equal(sections.essentials[0].key, "ess-open");
    assert.equal(sections.essentials[0].icon, "https://mail.example/favicon.ico");
    assert.equal(Boolean(sections.essentials[0].unloaded), false);
    assert.equal(sections.essentials[1].key, "ess-closed");
    assert.equal(sections.essentials[1].unloaded, true);
    assert.equal(sections.essentials[1].userContextId, 2);
    assert.equal(sections.essentials[1].tab, null);

    assert.equal(sections.pinned[0].icon, "https://docs.example/icon.png");
    assert.equal(sections.regularTabs[0].icon, "");
  });

  it("renderEssentials renders favicon img, falls back to 2-char monogram on error or empty icon, and wires remove button", () => {
    const essentialsEl = new FakeElement("div", "bloodhound-essentials");
    const doc = createFakeDocument({ "bloodhound-essentials": essentialsEl });
    const win = new FakeElement("window");
    const opened = [];
    const removed = [];

    const ctrl = createSidebarController({
      document: doc,
      window: win,
      onOpenEssential: (item) => opened.push(item.key),
    });

    ctrl.renderEssentials(
      [
        { key: "e1", title: "Mail", url: "https://mail.example", icon: "https://mail.example/fav.ico" },
        { key: "e2", title: "Notes", url: "about:blank", icon: "", unloaded: true },
      ],
      { onRemove: (item) => removed.push(item.key) }
    );

    assert.equal(essentialsEl.children.length, 2);

    // Tile 1: favicon <img> + error fallback to 2-char monogram
    const tile1 = essentialsEl.children[0];
    const btn1 = tile1.querySelectorAll(".bloodhound-essential-item")[0];
    const img1 = btn1.querySelectorAll(".bloodhound-essential-favicon")[0];
    assert.ok(img1);
    assert.equal(img1.tagName, "IMG");
    assert.equal(img1.getAttribute("src"), "https://mail.example/fav.ico");

    // Simulate image load error -> replaced with 2-char monogram
    img1.dispatchEvent({ type: "error" });
    assert.equal(btn1.querySelectorAll(".bloodhound-essential-favicon").length, 0);
    const mono1 = btn1.querySelectorAll(".bloodhound-essential-monogram")[0];
    assert.ok(mono1);
    assert.equal(mono1.textContent, "Ma");

    // Clicking tile opens essential; clicking remove invokes onRemove without opening
    btn1.dispatchEvent({ type: "click" });
    assert.deepEqual(opened, ["e1"]);
    const remove1 = tile1.querySelectorAll(".bloodhound-essential-remove")[0];
    assert.ok(remove1);
    remove1.dispatchEvent({ type: "click" });
    assert.deepEqual(removed, ["e1"]);
    assert.deepEqual(opened, ["e1"]);

    // Tile 2: unloaded + empty icon -> direct 2-char monogram and data-unloaded="true"
    const tile2 = essentialsEl.children[1];
    const btn2 = tile2.querySelectorAll(".bloodhound-essential-item")[0];
    assert.equal(btn2.getAttribute("data-unloaded"), "true");
    assert.equal(btn2.querySelectorAll(".bloodhound-essential-favicon").length, 0);
    assert.equal(btn2.querySelectorAll(".bloodhound-essential-monogram")[0].textContent, "No");
  });

  it("renderPinnedTabs and renderTabList render favicons with fallback and pinned promote-to-Essential button", () => {
    const pinnedEl = new FakeElement("div", "bloodhound-pinned-tabs");
    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const doc = createFakeDocument({
      "bloodhound-pinned-tabs": pinnedEl,
      "bloodhound-tab-list": tabListEl,
    });
    const ctrl = createSidebarController({ document: doc, window: new FakeElement("window") });

    const promoted = [];
    ctrl.renderPinnedTabs(
      [
        { key: "p1", title: "Spec", url: "https://spec.example", icon: "https://spec.example/i.png" },
        { key: "p2", title: "Local", url: "about:config", icon: "" },
      ],
      {
        onSelect: () => {},
        onUnpin: () => {},
        onPromoteEssential: (tab) => promoted.push(tab.key),
      }
    );

    const p1Img = pinnedEl.children[0].querySelectorAll(".bloodhound-tab-favicon")[0];
    assert.ok(p1Img);
    assert.equal(p1Img.tagName, "IMG");
    assert.equal(p1Img.getAttribute("src"), "https://spec.example/i.png");
    // Error swaps to fallback
    p1Img.dispatchEvent({ type: "error" });
    assert.equal(pinnedEl.children[0].querySelectorAll(".bloodhound-tab-favicon").length, 0);
    assert.equal(pinnedEl.children[0].querySelectorAll(".bloodhound-tab-favicon-fallback").length, 1);

    // Pinned tab without icon or http(s) URL renders fallback directly
    assert.equal(pinnedEl.children[1].querySelectorAll(".bloodhound-tab-favicon").length, 0);
    assert.equal(pinnedEl.children[1].querySelectorAll(".bloodhound-tab-favicon-fallback").length, 1);

    // Promote button invokes onPromoteEssential
    const promoteBtn = pinnedEl.children[0].querySelectorAll(".bloodhound-pinned-tab-promote")[0];
    assert.ok(promoteBtn);
    promoteBtn.dispatchEvent({ type: "click" });
    assert.deepEqual(promoted, ["p1"]);

    // Regular tab list favicons + fallback
    ctrl.renderTabList(
      [
        { key: "t1", title: "Docs", url: "https://docs.example", icon: "" },
        { key: "t2", title: "Blank", url: "about:blank", icon: "" },
      ],
      { activeKey: "t1" }
    );
    const t1Img = tabListEl.children[0].querySelectorAll(".bloodhound-tab-favicon")[0];
    assert.ok(t1Img);
    assert.equal(t1Img.getAttribute("src"), "page-icon:https://docs.example");
    assert.equal(tabListEl.children[1].querySelectorAll(".bloodhound-tab-favicon").length, 0);
    assert.equal(tabListEl.children[1].querySelectorAll(".bloodhound-tab-favicon-fallback").length, 1);
  });

  it("wireWindowLifecycle re-renders on TabAttrModified image changes without scheduling save", () => {
    const tabContainer = new FakeElement("tabs");
    const win = new FakeElement("window");
    const timers = new Map();
    let renders = 0;
    const lifecycle = wireWindowLifecycle({
      gBrowser: { tabContainer, selectedTab: null },
      window: win,
      windowId: 1,
      workspaces: { syncTab: () => {} },
      splitView: { getState: () => ({ panes: [] }) },
      bridge: { isReady: true, saveState: () => {} },
      onRender: () => {
        renders += 1;
      },
      setTimeoutFn: (fn) => {
        const id = timers.size + 1;
        timers.set(id, fn);
        return id;
      },
      clearTimeoutFn: (id) => timers.delete(id),
    });

    tabContainer.dispatchEvent({
      type: "TabAttrModified",
      target: { selected: false },
      detail: { changed: ["image"] },
    });
    assert.equal(renders, 1);
    assert.equal(timers.size, 0);
    lifecycle.dispose();
  });

  it("openEssentialItem focuses existing tab across windows and lazily opens + stamps only when closed everywhere", () => {
    const tabValues = new WeakMap();
    const sessionStore = {
      getTabValue: (t, k) => tabValues.get(t)?.get(k) ?? "",
      setTabValue: (t, k, v) => {
        if (!tabValues.has(t)) {
          tabValues.set(t, new Map());
        }
        tabValues.get(t).set(k, v);
      },
    };

    const synced = [];
    const addedTabs = [];
    let otherWinFocused = 0;
    const remoteTab = new FakeElement("tab");
    sessionStore.setTabValue(remoteTab, TAB_KEY_ATTR, "ess-remote");

    const otherGBrowser = {
      tabs: [remoteTab],
      selectedTab: null,
      showTab: (t) => {
        t.hidden = false;
      },
    };
    const otherWin = {
      closed: false,
      gBrowser: otherGBrowser,
      focus: () => {
        otherWinFocused += 1;
      },
    };

    const currentGBrowser = {
      tabs: [],
      selectedTab: null,
      addTab: (url, opts) => {
        const t = new FakeElement("tab");
        t.url = url;
        t.userContextId = opts?.userContextId ?? 0;
        t.linkedBrowser = { currentURI: { spec: url } };
        currentGBrowser.tabs.push(t);
        addedTabs.push({ url, opts, tab: t });
        return t;
      },
    };

    const workspaces = createBloodhoundWorkspaces({
      bridge: {
        isReady: true,
        listWorkspaces: () => [{ id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 }],
        upsertTab: (args) => {
          synced.push(args);
          return { ok: true, code: BH_OK };
        },
      },
      sessionStore,
    });

    // 1. Found in another window -> focuses other window + selects tab, does NOT addTab
    const resRemote = openEssentialItem(
      { key: "ess-remote", title: "Mail", url: "https://mail.example", userContextId: 0 },
      {
        workspaces,
        gBrowser: currentGBrowser,
        windowId: 1,
        windowEnumerator: () => [otherWin],
        sessionStore,
      }
    );
    assert.equal(resRemote.action, "focused");
    assert.equal(otherWinFocused, 1);
    assert.equal(otherGBrowser.selectedTab, remoteTab);
    assert.equal(addedTabs.length, 0);

    // 2. Closed in all windows -> lazily opens, stamps bloodhound-tab-key & data-bloodhound-essential="true"
    let rendered = 0;
    const resLazy = openEssentialItem(
      { key: "ess-lazy", title: "Cal", url: "https://cal.example", userContextId: 2 },
      {
        workspaces,
        gBrowser: currentGBrowser,
        windowId: 1,
        windowEnumerator: () => [otherWin],
        sessionStore,
        onRender: () => {
          rendered += 1;
        },
      }
    );
    assert.equal(resLazy.action, "opened");
    assert.equal(addedTabs.length, 1);
    assert.equal(addedTabs[0].url, "https://cal.example");
    assert.equal(addedTabs[0].opts.userContextId, 2);
    const createdTab = addedTabs[0].tab;
    assert.equal(sessionStore.getTabValue(createdTab, TAB_KEY_ATTR), "ess-lazy");
    assert.equal(createdTab.getAttribute("data-bloodhound-essential"), "true");
    assert.equal(currentGBrowser.selectedTab, createdTab);
    assert.equal(synced.length, 1);
    assert.equal(synced[0].key, "ess-lazy");
    assert.equal(rendered, 1);
  });

  it("openEssentialItem closes orphaned TabOpen-minted key before syncing lazy Essential", () => {
    const tabValues = new WeakMap();
    const sessionStore = {
      getTabValue: (t, k) => tabValues.get(t)?.get(k) ?? "",
      setTabValue: (t, k, v) => {
        if (!tabValues.has(t)) {
          tabValues.set(t, new Map());
        }
        tabValues.get(t).set(k, v);
      },
    };

    const closedKeys = [];
    const upsertedKeys = [];
    const bridge = {
      isReady: true,
      listWorkspaces: () => [{ id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 }],
      upsertTab: (args) => {
        upsertedKeys.push(args.key);
        return { ok: true, code: BH_OK };
      },
      closeTab: (key) => {
        closedKeys.push(key);
        return { ok: true, code: BH_OK };
      },
    };

    const workspaces = createBloodhoundWorkspaces({
      bridge,
      sessionStore,
      generateKey: () => "bh-throwaway-uuid",
    });

    const gBrowser = {
      tabs: [],
      selectedTab: null,
      addTab: (url, opts) => {
        const t = new FakeElement("tab");
        t.url = url;
        t.userContextId = opts?.userContextId ?? 0;
        t.linkedBrowser = { currentURI: { spec: url } };
        gBrowser.tabs.push(t);
        // Simulate Firefox's synchronous TabOpen event firing inside addTab()
        workspaces.syncTab(t, 1, { nowMs: Date.now() });
        return t;
      },
    };

    const res = openEssentialItem(
      { key: "ess-persisted", title: "Mail", url: "https://mail.example", userContextId: 0 },
      { workspaces, bridge, gBrowser, windowId: 1, sessionStore }
    );

    assert.equal(res.action, "opened");
    assert.deepEqual(closedKeys, ["bh-throwaway-uuid"]);
    assert.equal(sessionStore.getTabValue(res.tab, TAB_KEY_ATTR), "ess-persisted");
    assert.equal(res.tab.getAttribute("data-bloodhound-essential"), "true");
    assert.equal(upsertedKeys[upsertedKeys.length - 1], "ess-persisted");
  });

  it("removeEssentialItem strips data-bloodhound-essential from a tab hosted in another window", () => {
    const tabValues = new WeakMap();
    const sessionStore = {
      getTabValue: (t, k) => tabValues.get(t)?.get(k) ?? "",
      setTabValue: (t, k, v) => {
        if (!tabValues.has(t)) {
          tabValues.set(t, new Map());
        }
        tabValues.get(t).set(k, v);
      },
    };

    const essentialCalls = [];
    const upserts = [];
    let saves = 0;
    const bridge = {
      isReady: true,
      listWorkspaces: () => [{ id: 1, name: "Personal", icon: "", color: "", user_context_id: 0 }],
      setEssential: (...args) => {
        essentialCalls.push(args);
        return { ok: true, code: BH_OK };
      },
      upsertTab: (args) => {
        upserts.push(args);
        return { ok: true, code: BH_OK };
      },
      saveState: () => {
        saves += 1;
        return { ok: true, code: BH_OK };
      },
    };

    const workspaces = createBloodhoundWorkspaces({ bridge, sessionStore });

    const remoteTab = new FakeElement("tab");
    remoteTab.setAttribute("data-bloodhound-essential", "true");
    remoteTab.linkedBrowser = { currentURI: { spec: "https://mail.example" } };
    sessionStore.setTabValue(remoteTab, TAB_KEY_ATTR, "ess-cross");

    const windowB = {
      closed: false,
      windowUtils: { outerWindowID: 22 },
      gBrowser: { tabs: [remoteTab], selectedTab: remoteTab },
    };
    const windowAGBrowser = { tabs: [], selectedTab: null };

    let rendered = 0;
    const res = removeEssentialItem(
      { key: "ess-cross", title: "Mail", url: "https://mail.example", userContextId: 0, unloaded: true, tab: null },
      {
        workspaces,
        bridge,
        gBrowser: windowAGBrowser,
        windowId: 11,
        windowEnumerator: () => [windowB],
        onRender: () => {
          rendered += 1;
        },
      }
    );

    assert.equal(res.removed, true);
    assert.equal(res.tab, remoteTab);
    assert.equal(remoteTab.hasAttribute("data-bloodhound-essential"), false);
    assert.deepEqual(essentialCalls, [["ess-cross", "Mail", "https://mail.example", 0, false]]);
    assert.equal(upserts.length, 1);
    assert.equal(upserts[0].windowId, 22);
    assert.equal(upserts[0].flags.essential, false);
    assert.equal(saves, 1);
    assert.equal(rendered, 1);
  });

  it("renderTabList groups tabs into folders, hides collapsed children with count badge, and marks active collapsed folder", () => {
    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const doc = createFakeDocument({ "bloodhound-tab-list": tabListEl });
    const ctrl = createSidebarController({ document: doc, window: new FakeElement("window") });

    const folders = [
      { id: 1, workspace_id: 1, name: "Research", collapsed: false },
      { id: 2, workspace_id: 1, name: "Specs", collapsed: true },
    ];
    const tabs = [
      { key: "t1", title: "Paper A", url: "https://a.example", icon: "" },
      { key: "t2", title: "Spec 1", url: "https://s1.example", icon: "" },
      { key: "t3", title: "Spec 2", url: "https://s2.example", icon: "" },
      { key: "t4", title: "Loose Tab", url: "https://loose.example", icon: "" },
    ];
    const tabFolderMap = { t1: 1, t2: 2, t3: 2 };

    ctrl.renderTabList(tabs, {
      activeKey: "t2",
      folders,
      tabFolderMap,
    });

    // Two folder groups rendered above the ungrouped tab row
    assert.equal(tabListEl.children.length, 3);
    const group1 = tabListEl.children[0];
    const group2 = tabListEl.children[1];
    const ungroupedRow = tabListEl.children[2];

    assert.equal(group1.classList.contains("bloodhound-folder-group"), true);
    assert.equal(group1.getAttribute("data-folder-id"), "1");
    assert.equal(group1.getAttribute("data-collapsed"), "false");
    assert.equal(group1.getAttribute("data-has-active"), "false");
    assert.equal(group1.querySelectorAll(".bloodhound-folder-chevron")[0].textContent, "▾");
    assert.equal(group1.querySelectorAll(".bloodhound-folder-name")[0].textContent, "Research");
    assert.equal(group1.querySelectorAll(".bloodhound-folder-count").length, 0);
    const group1Children = group1.querySelectorAll(".bloodhound-folder-children")[0];
    assert.ok(group1Children);
    assert.equal(group1Children.querySelectorAll(".bloodhound-tab-row").length, 1);
    assert.equal(
      group1Children.querySelectorAll(".bloodhound-tab-row")[0].getAttribute("data-tab-key"),
      "t1"
    );

    // Collapsed folder hides children, shows tab count badge, and marks data-has-active="true"
    assert.equal(group2.classList.contains("bloodhound-folder-group"), true);
    assert.equal(group2.getAttribute("data-folder-id"), "2");
    assert.equal(group2.getAttribute("data-collapsed"), "true");
    assert.equal(group2.getAttribute("data-has-active"), "true");
    const header2 = group2.querySelectorAll(".bloodhound-folder-header")[0];
    assert.equal(header2.getAttribute("data-has-active"), "true");
    assert.equal(group2.querySelectorAll(".bloodhound-folder-chevron")[0].textContent, "▸");
    assert.equal(group2.querySelectorAll(".bloodhound-folder-count")[0].textContent, "2");
    assert.equal(group2.querySelectorAll(".bloodhound-folder-children").length, 0);
    assert.equal(group2.querySelectorAll(".bloodhound-tab-row").length, 0);

    // Ungrouped tab renders after folder groups
    assert.equal(ungroupedRow.classList.contains("bloodhound-tab-row"), true);
    assert.equal(ungroupedRow.getAttribute("data-tab-key"), "t4");
  });

  it("wires folder toggle, rename, delete, and + Folder actions in renderTabList", () => {
    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const doc = createFakeDocument({ "bloodhound-tab-list": tabListEl });
    const ctrl = createSidebarController({ document: doc, window: new FakeElement("window") });

    const toggled = [];
    const renamed = [];
    const deleted = [];
    let createdFolders = 0;
    let createdTabs = 0;

    const folder = { id: 5, workspace_id: 1, name: "Work", collapsed: false };
    ctrl.renderTabList([], {
      folders: [folder],
      tabFolderMap: {},
      onToggleFolder: (f) => toggled.push(f.id),
      onRenameFolder: (f) => renamed.push(f.id),
      onDeleteFolder: (f) => deleted.push(f.id),
      onCreateFolder: () => {
        createdFolders += 1;
      },
      onNewTab: () => {
        createdTabs += 1;
      },
    });

    const toggleBtn = tabListEl.querySelectorAll(".bloodhound-folder-toggle")[0];
    const renameBtn = tabListEl.querySelectorAll(".bloodhound-folder-rename")[0];
    const deleteBtn = tabListEl.querySelectorAll(".bloodhound-folder-delete")[0];
    const newTabBtn = tabListEl.querySelectorAll(".bloodhound-new-tab-button")[0];
    const newFolderBtn = tabListEl.querySelectorAll(".bloodhound-new-folder-button")[0];

    assert.ok(toggleBtn);
    assert.ok(renameBtn);
    assert.ok(deleteBtn);
    assert.ok(newTabBtn);
    assert.ok(newFolderBtn);
    assert.equal(renameBtn.textContent, "✎");
    assert.equal(deleteBtn.textContent, "×");
    assert.equal(newFolderBtn.textContent, "+ Folder");

    toggleBtn.dispatchEvent({ type: "click" });
    renameBtn.dispatchEvent({ type: "click" });
    deleteBtn.dispatchEvent({ type: "click" });
    newTabBtn.dispatchEvent({ type: "click" });
    newFolderBtn.dispatchEvent({ type: "click" });

    assert.deepEqual(toggled, [5]);
    assert.deepEqual(renamed, [5]);
    assert.deepEqual(deleted, [5]);
    assert.equal(createdTabs, 1);
    assert.equal(createdFolders, 1);
  });

  it("quick-switcher activates folder result by switching to its workspace and expanding it", () => {
    const overlay = new FakeElement("div", "bloodhound-quick-switcher");
    overlay.hidden = true;
    const input = new FakeElement("input", "bloodhound-quick-switcher-input");
    const resultsEl = new FakeElement("div", "bloodhound-quick-switcher-results");
    const doc = createFakeDocument({
      "bloodhound-quick-switcher": overlay,
      "bloodhound-quick-switcher-input": input,
      "bloodhound-quick-switcher-results": resultsEl,
    });
    const win = new FakeElement("window");

    const switched = [];
    const collapsedCalls = [];
    const rendered = [];
    let saved = 0;

    const bridge = {
      isReady: true,
      search: () => [
        { kind: "folder", id_or_key: "3", title: "Design", subtitle: "Work", score: 80 },
      ],
      listFolders: (wsId) =>
        wsId === 0
          ? [{ id: 3, workspace_id: 2, name: "Design", collapsed: true }]
          : [],
      setFolderCollapsed: (folderId, collapsed) => {
        collapsedCalls.push({ folderId, collapsed });
        return { ok: true, code: BH_OK };
      },
      saveState: () => {
        saved += 1;
        return { ok: true, code: BH_OK };
      },
    };

    const workspaces = {
      switchWorkspace: (winId, wsId, gBrowser) => {
        switched.push({ winId, wsId, gBrowser });
      },
      findTabByKey: () => null,
    };
    const fakeGBrowser = { selectedTab: null };

    const ctrl = createSidebarController({
      document: doc,
      window: win,
      bridge,
      onActivateResult: (item) =>
        activateQuickSwitcherResult(item, {
          workspaces,
          bridge,
          gBrowser: fakeGBrowser,
          windowId: 9,
          onRender: (wsId) => rendered.push(wsId),
        }),
    });
    ctrl.init();
    ctrl.openQuickSwitcher("switch");
    ctrl.activateSelectedResult();

    assert.deepEqual(switched, [{ winId: 9, wsId: 2, gBrowser: fakeGBrowser }]);
    assert.deepEqual(collapsedCalls, [{ folderId: 3, collapsed: false }]);
    assert.deepEqual(rendered, [2]);
    assert.equal(saved, 1);
    ctrl.destroy();
  });

  it("Cmd+T floating search hides results until typed, filters blank New Tabs, and activates cross-workspace or fallback URL results", () => {
    const sidebar = new FakeElement("div", "bloodhound-sidebar");
    const overlay = new FakeElement("div", "bloodhound-quick-switcher");
    const input = new FakeElement("input", "bloodhound-quick-switcher-input");
    const resultsEl = new FakeElement("div", "bloodhound-quick-switcher-results");
    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-quick-switcher": overlay,
      "bloodhound-quick-switcher-input": input,
      "bloodhound-quick-switcher-results": resultsEl,
    });
    const win = new FakeElement("window");
    const bridge = {
      search(query) {
        if (!query) {
          return [
            { kind: "tab", id_or_key: "t-new", title: "New Tab", subtitle: "about:newtab", score: 0 },
            { kind: "tab", id_or_key: "t-docs", title: "Docs", subtitle: "https://docs.example", score: 0 },
          ];
        }
        return [
          { kind: "tab", id_or_key: "t-new", title: "New Tab", subtitle: "about:newtab", score: 5 },
          { kind: "tab", id_or_key: "t-docs", title: "Docs", subtitle: "https://docs.example", score: 30 },
        ];
      },
    };
    const activated = [];
    const ctrl = createSidebarController({
      document: doc,
      window: win,
      bridge,
      onActivateResult: (item) => activated.push(item),
    });
    ctrl.init();
    ctrl.openFloatingSearch();
    // Empty query in Cmd+T shows no results at all
    assert.equal(resultsEl.children.length, 0);

    // Typing shows matching non-blank results; ArrowDown + Enter activates the selected item
    input.value = "doc";
    input.dispatchEvent({ type: "input" });
    assert.equal(resultsEl.children.length, 1);
    assert.equal(resultsEl.children[0].getAttribute("data-id"), "t-docs");
    input.dispatchEvent({ type: "keydown", key: "ArrowDown" });
    input.dispatchEvent({ type: "keydown", key: "Enter" });
    assert.equal(activated.length, 1);
    assert.equal(activated[0].id_or_key, "t-docs");
    ctrl.destroy();

    // activateQuickSwitcherResult switches workspace for cross-workspace tab and falls back to onOpenUrl for stale tabs
    const otherTab = { key: "t-work" };
    const switchedWs = [];
    const openedUrls = [];
    const fakeGBrowser = { selectedTab: null };
    const fakeWorkspaces = {
      findTabByKey: (_gb, key) => (key === "t-work" ? otherTab : null),
      getWorkspaceForTab: () => 2,
      getActiveWorkspaceId: () => 1,
      switchWorkspace: (wId, wsId) => switchedWs.push([wId, wsId]),
    };

    const crossRes = activateQuickSwitcherResult(
      { kind: "tab", id_or_key: "t-work", title: "Work", subtitle: "https://work.example" },
      { workspaces: fakeWorkspaces, gBrowser: fakeGBrowser, windowId: 7 }
    );
    assert.equal(crossRes.kind, "tab");
    assert.deepEqual(switchedWs, [[7, 2]]);
    assert.equal(fakeGBrowser.selectedTab, otherTab);

    const staleRes = activateQuickSwitcherResult(
      { kind: "tab", id_or_key: "t-stale", title: "Old", subtitle: "https://stale.example" },
      {
        workspaces: fakeWorkspaces,
        gBrowser: fakeGBrowser,
        windowId: 7,
        onOpenUrl: (u) => openedUrls.push(u),
      }
    );
    assert.deepEqual(staleRes, { kind: "url", url: "https://stale.example" });
    assert.deepEqual(openedUrls, ["https://stale.example"]);
  });

  it("supports HTML5 drag-and-drop reordering on top/bottom halves of tab rows with target folderId", () => {
    assert.equal(BLOODHOUND_TAB_MIME, "application/x-bloodhound-tab-key");

    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const doc = createFakeDocument({ "bloodhound-tab-list": tabListEl });
    const reordered = [];
    const ctrl = createSidebarController({
      document: doc,
      window: new FakeElement("window"),
      onReorderTab: (sourceKey, targetKey, position, targetFolderId) => {
        reordered.push({ sourceKey, targetKey, position, targetFolderId });
      },
    });

    ctrl.renderTabList(
      [
        { key: "t1", title: "Alpha", url: "https://a.example", icon: "" },
        { key: "t2", title: "Beta", url: "https://b.example", icon: "" },
        { key: "t3", title: "Gamma", url: "https://c.example", icon: "" },
      ],
      {
        activeKey: "t1",
        folders: [{ id: 7, workspace_id: 1, name: "Work", collapsed: false }],
        tabFolderMap: { t2: 7 },
      }
    );

    const rows = tabListEl.querySelectorAll(".bloodhound-tab-row");
    assert.equal(rows.length, 3);
    const folderTabRow = rows.find((r) => r.getAttribute("data-tab-key") === "t2");
    const ungroupedRow1 = rows.find((r) => r.getAttribute("data-tab-key") === "t1");
    const ungroupedRow3 = rows.find((r) => r.getAttribute("data-tab-key") === "t3");

    assert.equal(ungroupedRow1.getAttribute("draggable"), "true");
    assert.equal(folderTabRow.getAttribute("draggable"), "true");

    // Position row rects explicitly for midpoint testing (top=100, height=32 -> midY=116)
    folderTabRow.getBoundingClientRect = () => ({ top: 100, height: 32, left: 0, width: 220 });
    ungroupedRow3.getBoundingClientRect = () => ({ top: 200, height: 32, left: 0, width: 220 });

    const dtStore = new Map();
    const dt = {
      effectAllowed: "",
      dropEffect: "",
      setData: (type, val) => dtStore.set(type, val),
      // Simulate restricted getData during dragover returning empty string
      getData: () => "",
    };

    // Drag t1 onto top half of t2 (inside folder 7)
    ungroupedRow1.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    assert.equal(ungroupedRow1.getAttribute("data-dragging"), "true");
    assert.equal(dtStore.get(BLOODHOUND_TAB_MIME), "t1");
    assert.equal(dtStore.get("text/plain"), "t1");

    const overTop = folderTabRow.dispatchEvent({
      type: "dragover",
      clientY: 108,
      dataTransfer: dt,
    });
    assert.equal(overTop.defaultPrevented, true);
    assert.equal(folderTabRow.getAttribute("data-drop-position"), "before");

    // Drop on top half
    const dropDt = {
      getData: (type) => dtStore.get(type) ?? "",
    };
    folderTabRow.dispatchEvent({ type: "drop", clientY: 108, dataTransfer: dropDt });
    assert.equal(folderTabRow.hasAttribute("data-drop-position"), false);
    assert.equal(ungroupedRow1.hasAttribute("data-dragging"), false);

    // Drag t2 onto bottom half of t3 (ungrouped -> targetFolderId 0)
    dtStore.clear();
    folderTabRow.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    ungroupedRow3.dispatchEvent({ type: "dragover", clientY: 224, dataTransfer: dt });
    assert.equal(ungroupedRow3.getAttribute("data-drop-position"), "after");
    ungroupedRow3.dispatchEvent({ type: "drop", clientY: 224, dataTransfer: dropDt });

    assert.deepEqual(reordered, [
      { sourceKey: "t1", targetKey: "t2", position: "before", targetFolderId: 7 },
      { sourceKey: "t2", targetKey: "t3", position: "after", targetFolderId: 0 },
    ]);
    assert.equal(ungroupedRow3.hasAttribute("data-drop-position"), false);
    assert.equal(folderTabRow.hasAttribute("data-dragging"), false);
  });

  it("supports dropping tabs on folder headers, pinned/essentials/ungrouped containers, and workspace pills and clears drag attributes", () => {
    const essentialsEl = new FakeElement("div", "bloodhound-essentials");
    const pinnedEl = new FakeElement("div", "bloodhound-pinned-tabs");
    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const wsBarEl = new FakeElement("div", "bloodhound-workspace-switcher");
    const doc = createFakeDocument({
      "bloodhound-essentials": essentialsEl,
      "bloodhound-pinned-tabs": pinnedEl,
      "bloodhound-tab-list": tabListEl,
      "bloodhound-workspace-switcher": wsBarEl,
    });

    const events = [];
    const ctrl = createSidebarController({
      document: doc,
      window: new FakeElement("window"),
      bridge: {
        listWorkspaces: () => [
          { id: 1, name: "Personal", color: "blue" },
          { id: 2, name: "Work", color: "green" },
        ],
      },
      onDropTabOnFolder: (key, folderId) => events.push(["folder", key, folderId]),
      onDropTabOnUngrouped: (key) => events.push(["ungrouped", key]),
      onDropTabOnPinned: (key) => events.push(["pinned", key]),
      onDropTabOnEssentials: (key) => events.push(["essentials", key]),
      onDropTabOnWorkspace: (key, wsId) => events.push(["workspace", key, wsId]),
    });

    ctrl.renderEssentials([{ key: "e1", title: "Mail", url: "https://mail.example" }]);
    ctrl.renderPinnedTabs([{ key: "p1", title: "Spec", url: "https://spec.example" }]);
    ctrl.renderTabList(
      [{ key: "t1", title: "Docs", url: "https://docs.example" }],
      { folders: [{ id: 11, workspace_id: 1, name: "Research", collapsed: false }], tabFolderMap: {} }
    );
    ctrl.renderWorkspaces(1);

    const essentialTile = essentialsEl.children[0];
    const pinnedRow = pinnedEl.children[0];
    const tabRow = tabListEl.querySelectorAll(".bloodhound-tab-row")[0];
    const folderHeader = tabListEl.querySelectorAll(".bloodhound-folder-header")[0];
    const workPill = wsBarEl.querySelectorAll(".bloodhound-workspace-pill")[1];

    assert.equal(essentialTile.getAttribute("draggable"), "true");
    assert.equal(pinnedRow.getAttribute("draggable"), "true");
    assert.equal(tabRow.getAttribute("draggable"), "true");

    const makeDT = () => {
      const store = new Map();
      return {
        setData: (k, v) => store.set(k, v),
        getData: (k) => store.get(k) ?? "",
      };
    };

    // 1. Drop tab on folder header
    let dt = makeDT();
    tabRow.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    folderHeader.dispatchEvent({ type: "dragover", dataTransfer: dt });
    assert.equal(folderHeader.getAttribute("data-drop-target"), "true");
    folderHeader.dispatchEvent({ type: "drop", dataTransfer: dt });
    assert.equal(folderHeader.hasAttribute("data-drop-target"), false);
    assert.equal(tabRow.hasAttribute("data-dragging"), false);

    // 2. Drop tab on #bloodhound-pinned-tabs
    dt = makeDT();
    tabRow.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    pinnedEl.dispatchEvent({ type: "dragover", dataTransfer: dt });
    assert.equal(pinnedEl.getAttribute("data-drop-target"), "true");
    pinnedEl.dispatchEvent({ type: "drop", dataTransfer: dt });
    assert.equal(pinnedEl.hasAttribute("data-drop-target"), false);

    // 3. Drop pinned tab on #bloodhound-essentials
    dt = makeDT();
    pinnedRow.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    essentialsEl.dispatchEvent({ type: "dragover", dataTransfer: dt });
    assert.equal(essentialsEl.getAttribute("data-drop-target"), "true");
    essentialsEl.dispatchEvent({ type: "drop", dataTransfer: dt });
    assert.equal(essentialsEl.hasAttribute("data-drop-target"), false);

    // 4. Drop essential tile on #bloodhound-tab-list (ungrouped background)
    dt = makeDT();
    essentialTile.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    tabListEl.dispatchEvent({ type: "dragover", dataTransfer: dt });
    assert.equal(tabListEl.getAttribute("data-drop-target"), "true");
    tabListEl.dispatchEvent({ type: "drop", dataTransfer: dt });
    assert.equal(tabListEl.hasAttribute("data-drop-target"), false);

    // 5. Drop tab on .bloodhound-workspace-pill
    dt = makeDT();
    tabRow.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    workPill.dispatchEvent({ type: "dragover", dataTransfer: dt });
    assert.equal(workPill.getAttribute("data-drop-target"), "true");
    workPill.dispatchEvent({ type: "drop", dataTransfer: dt });
    assert.equal(workPill.hasAttribute("data-drop-target"), false);

    // 6. Cancelled drag clears all attributes on dragend
    dt = makeDT();
    tabRow.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    workPill.dispatchEvent({ type: "dragover", dataTransfer: dt });
    assert.equal(tabRow.getAttribute("data-dragging"), "true");
    assert.equal(workPill.getAttribute("data-drop-target"), "true");
    tabRow.dispatchEvent({ type: "dragend" });
    assert.equal(tabRow.hasAttribute("data-dragging"), false);
    assert.equal(workPill.hasAttribute("data-drop-target"), false);

    assert.deepEqual(events, [
      ["folder", "t1", 11],
      ["pinned", "t1"],
      ["essentials", "p1"],
      ["ungrouped", "e1"],
      ["workspace", "t1", 2],
    ]);
    ctrl.destroy();
  });

  it("cross-container workspace drop integration calls moveTabToWorkspace and clears folder membership", () => {
    const tabValues = new WeakMap();
    const sessionStore = {
      getTabValue: (t, k) => tabValues.get(t)?.get(k) ?? "",
      setTabValue: (t, k, v) => {
        if (!tabValues.has(t)) {
          tabValues.set(t, new Map());
        }
        tabValues.get(t).set(k, v);
      },
    };

    const folderCalls = [];
    const closedKeys = [];
    let saves = 0;
    const bridge = {
      isReady: true,
      listWorkspaces: () => [
        { id: 1, name: "Personal", icon: "", color: "blue", user_context_id: 0 },
        { id: 2, name: "Work", icon: "", color: "green", user_context_id: 5 },
      ],
      upsertTab: () => ({ ok: true, code: BH_OK }),
      closeTab: (key) => {
        closedKeys.push(key);
        return { ok: true, code: BH_OK };
      },
      setTabFolder: (key, folderId) => {
        folderCalls.push({ key, folderId });
        return { ok: true, code: BH_OK };
      },
      setEssential: () => ({ ok: true, code: BH_OK }),
      saveState: () => {
        saves += 1;
        return { ok: true, code: BH_OK };
      },
    };

    let nextKey = 1;
    const workspaces = createBloodhoundWorkspaces({
      bridge,
      sessionStore,
      generateKey: () => `bh-gen-${nextKey++}`,
    });

    const sourceTab = new FakeElement("tab");
    sourceTab.label = "Design Doc";
    sourceTab.userContextId = 0;
    sourceTab.linkedBrowser = { currentURI: { spec: "https://docs.example/spec" } };
    sessionStore.setTabValue(sourceTab, TAB_KEY_ATTR, "tab-in-folder");

    const otherTab = new FakeElement("tab");
    otherTab.label = "Home";
    otherTab.userContextId = 0;
    otherTab.linkedBrowser = { currentURI: { spec: "https://home.example" } };
    sessionStore.setTabValue(otherTab, TAB_KEY_ATTR, "tab-home");

    const addedTabs = [];
    const removedTabs = [];
    const gBrowser = {
      tabs: [sourceTab, otherTab],
      selectedTab: sourceTab,
      showTab: (t) => {
        t.hidden = false;
      },
      hideTab: (t) => {
        t.hidden = true;
      },
      addTab: (url, opts) => {
        const t = new FakeElement("tab");
        t.url = url;
        t.userContextId = opts?.userContextId ?? 0;
        t.linkedBrowser = { currentURI: { spec: url } };
        gBrowser.tabs.push(t);
        addedTabs.push({ url, opts, tab: t });
        return t;
      },
      removeTab: (t) => {
        removedTabs.push(t);
        const idx = gBrowser.tabs.indexOf(t);
        if (idx !== -1) {
          gBrowser.tabs.splice(idx, 1);
        }
      },
    };

    let moveSpyCalls = 0;
    const origMove = workspaces.moveTabToWorkspace.bind(workspaces);
    workspaces.moveTabToWorkspace = (...args) => {
      moveSpyCalls += 1;
      return origMove(...args);
    };

    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const wsBarEl = new FakeElement("div", "bloodhound-workspace-switcher");
    const doc = createFakeDocument({
      "bloodhound-tab-list": tabListEl,
      "bloodhound-workspace-switcher": wsBarEl,
    });

    let renders = 0;
    const dragHandlers = createSidebarDragHandlers({
      workspaces,
      bridge,
      gBrowser,
      windowId: 1,
      getTabContainerId,
      onRender: () => {
        renders += 1;
      },
    });

    const ctrl = createSidebarController({
      document: doc,
      window: new FakeElement("window"),
      bridge,
      ...dragHandlers,
    });

    ctrl.renderTabList(
      [{ key: "tab-in-folder", title: "Design Doc", url: "https://docs.example/spec" }],
      {
        activeKey: "tab-in-folder",
        folders: [{ id: 9, workspace_id: 1, name: "Specs", collapsed: false }],
        tabFolderMap: { "tab-in-folder": 9 },
      }
    );
    ctrl.renderWorkspaces(1);

    const tabRow = tabListEl.querySelectorAll(".bloodhound-tab-row")[0];
    const workPill = wsBarEl.querySelectorAll(".bloodhound-workspace-pill")[1];

    const store = new Map();
    const dt = {
      setData: (k, v) => store.set(k, v),
      getData: (k) => store.get(k) ?? "",
    };
    tabRow.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    workPill.dispatchEvent({ type: "dragover", dataTransfer: dt });
    workPill.dispatchEvent({ type: "drop", dataTransfer: dt });

    assert.equal(moveSpyCalls, 1);
    assert.equal(addedTabs.length, 1);
    assert.equal(addedTabs[0].opts.userContextId, 5);
    assert.deepEqual(removedTabs, [sourceTab]);
    assert.deepEqual(closedKeys, ["tab-in-folder"]);
    // Folder membership cleared for both old key and reopened key
    assert.ok(folderCalls.some((c) => c.key === "tab-in-folder" && c.folderId === 0));
    assert.ok(folderCalls.some((c) => c.key === "bh-gen-1" && c.folderId === 0));
    assert.equal(saves, 1);
    assert.equal(renders, 1);

    // Verify reorder (moveTabTo + setTabFolder), pin, unpin, and essentials handlers
    const movedCalls = [];
    const pinnedCalls = [];
    const unpinnedCalls = [];
    const essentialCalls = [];
    const tA = new FakeElement("tab");
    tA.label = "A";
    tA.pinned = false;
    tA.linkedBrowser = { currentURI: { spec: "https://a.example" } };
    sessionStore.setTabValue(tA, TAB_KEY_ATTR, "tab-a");

    const tB = new FakeElement("tab");
    tB.label = "B";
    tB.pinned = false;
    tB.linkedBrowser = { currentURI: { spec: "https://b.example" } };
    sessionStore.setTabValue(tB, TAB_KEY_ATTR, "tab-b");

    const reorderGBrowser = {
      tabs: [tA, tB],
      selectedTab: tA,
      moveTabTo: (tab, idx) => {
        movedCalls.push({ key: sessionStore.getTabValue(tab, TAB_KEY_ATTR), idx });
      },
      pinTab: (tab) => {
        tab.pinned = true;
        pinnedCalls.push(sessionStore.getTabValue(tab, TAB_KEY_ATTR));
      },
      unpinTab: (tab) => {
        tab.pinned = false;
        unpinnedCalls.push(sessionStore.getTabValue(tab, TAB_KEY_ATTR));
      },
    };
    const reorderBridge = {
      ...bridge,
      setEssential: (...args) => {
        essentialCalls.push(args);
        return { ok: true, code: BH_OK };
      },
    };
    const ops = createSidebarDragHandlers({
      workspaces,
      bridge: reorderBridge,
      gBrowser: reorderGBrowser,
      windowId: 1,
      getTabContainerId,
    });
    assert.equal(ops.onReorderTab("tab-a", "tab-b", "after", 4), true);
    assert.deepEqual(movedCalls, [{ key: "tab-a", idx: 1 }]);
    assert.ok(folderCalls.some((c) => c.key === "tab-a" && c.folderId === 4));
    assert.equal(ops.onDropTabOnPinned("tab-a"), true);
    assert.deepEqual(pinnedCalls, ["tab-a"]);
    assert.equal(ops.onDropTabOnUngrouped("tab-a"), true);
    assert.deepEqual(unpinnedCalls, ["tab-a"]);
    assert.equal(ops.onDropTabOnEssentials("tab-b"), true);
    assert.equal(tB.getAttribute("data-bloodhound-essential"), "true");
    assert.equal(essentialCalls.length, 1);
    assert.equal(essentialCalls[0][0], "tab-b");
    assert.equal(essentialCalls[0][4], true);

    // Dropping a foldered tab onto a pinned tab row pins it AND clears folder_id to 0
    const folderClearStart = folderCalls.length;
    const tPinnedTarget = new FakeElement("tab");
    tPinnedTarget.label = "Pinned Target";
    tPinnedTarget.pinned = true;
    tPinnedTarget.linkedBrowser = { currentURI: { spec: "https://pinned.example" } };
    sessionStore.setTabValue(tPinnedTarget, TAB_KEY_ATTR, "tab-pinned-target");
    tA.pinned = false;
    reorderGBrowser.tabs = [tPinnedTarget, tA, tB];
    assert.equal(ops.onReorderTab("tab-a", "tab-pinned-target", "after", 9), true);
    assert.equal(tA.pinned, true);
    assert.ok(
      folderCalls
        .slice(folderClearStart)
        .some((c) => c.key === "tab-a" && c.folderId === 0)
    );

    // Degraded bridge safety: handlers must not throw when bridge is unavailable
    const degradedHandlers = createSidebarDragHandlers({
      workspaces,
      bridge: null,
      gBrowser,
      windowId: 1,
      getTabContainerId,
    });
    assert.doesNotThrow(() => degradedHandlers.onDropTabOnFolder("tab-home", 9));
    assert.doesNotThrow(() => degradedHandlers.onDropTabOnUngrouped("tab-home"));
    assert.doesNotThrow(() => degradedHandlers.onDropTabOnPinned("tab-home"));
    assert.doesNotThrow(() => degradedHandlers.onDropTabOnEssentials("tab-home"));
    assert.doesNotThrow(() => degradedHandlers.onDropTabOnWorkspace("tab-home", 2));
    ctrl.destroy();
  });

  it("dragleave to a child element preserves drop indicators on tab rows and folder headers", () => {
    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const doc = createFakeDocument({ "bloodhound-tab-list": tabListEl });
    const ctrl = createSidebarController({
      document: doc,
      window: new FakeElement("window"),
      onReorderTab: () => {},
    });

    ctrl.renderTabList(
      [
        { key: "t1", title: "Alpha", url: "https://a.example", icon: "" },
        { key: "t2", title: "Beta", url: "https://b.example", icon: "" },
      ],
      {
        activeKey: "t1",
        folders: [{ id: 3, workspace_id: 1, name: "Docs", collapsed: false }],
        tabFolderMap: {},
      }
    );

    const rows = tabListEl.querySelectorAll(".bloodhound-tab-row");
    const row1 = rows[0];
    const row2 = rows[1];
    const row2ChildBtn = row2.querySelectorAll(".bloodhound-tab-item")[0];
    const folderHeader = tabListEl.querySelectorAll(".bloodhound-folder-header")[0];
    const folderChildToggle = folderHeader.querySelectorAll(".bloodhound-folder-toggle")[0];

    row2.getBoundingClientRect = () => ({ top: 100, height: 32, left: 0, width: 220 });

    const store = new Map();
    const dt = {
      setData: (k, v) => store.set(k, v),
      getData: (k) => store.get(k) ?? "",
    };

    row1.dispatchEvent({ type: "dragstart", dataTransfer: dt });

    // Hover row2 -> dragleave into its child button must NOT clear data-drop-position
    row2.dispatchEvent({ type: "dragover", clientY: 106, dataTransfer: dt });
    assert.equal(row2.getAttribute("data-drop-position"), "before");
    row2.dispatchEvent({ type: "dragleave", relatedTarget: row2ChildBtn });
    assert.equal(row2.getAttribute("data-drop-position"), "before");
    // Leaving row2 to an outside node clears data-drop-position
    row2.dispatchEvent({ type: "dragleave", relatedTarget: tabListEl });
    assert.equal(row2.hasAttribute("data-drop-position"), false);

    // Hover folderHeader -> dragleave into its child toggle must NOT clear data-drop-target
    folderHeader.dispatchEvent({ type: "dragover", dataTransfer: dt });
    assert.equal(folderHeader.getAttribute("data-drop-target"), "true");
    folderHeader.dispatchEvent({ type: "dragleave", relatedTarget: folderChildToggle });
    assert.equal(folderHeader.getAttribute("data-drop-target"), "true");
    // Leaving folderHeader to an outside node clears data-drop-target
    folderHeader.dispatchEvent({ type: "dragleave", relatedTarget: tabListEl });
    assert.equal(folderHeader.hasAttribute("data-drop-target"), false);

    row1.dispatchEvent({ type: "dragend" });
    ctrl.destroy();
  });

  it("switches workspaces with Accel+1..9 on macOS and Linux/Windows and ignores out-of-range digits", () => {
    const bridge = {
      listWorkspaces: () => [
        { id: 10, name: "Work" },
        { id: 20, name: "Personal" },
      ],
    };

    // macOS (metaKey)
    const macWin = new FakeElement("window");
    const macSwitched = [];
    const macCtrl = createSidebarController({
      document: createFakeDocument({ "bloodhound-sidebar": new FakeElement("aside", "bloodhound-sidebar") }),
      window: macWin,
      isMac: true,
      bridge,
      onSwitchWorkspace: (id) => macSwitched.push(id),
    });
    macCtrl.init();

    macWin.dispatchEvent({ type: "keydown", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, code: "Digit1", key: "1" });
    macWin.dispatchEvent({ type: "keydown", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, code: "Digit2", key: "2" });
    macWin.dispatchEvent({ type: "keydown", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, code: "Digit9", key: "9" });
    assert.deepEqual(macSwitched, [10, 20]);
    macCtrl.destroy();

    // Linux/Windows (ctrlKey)
    const linWin = new FakeElement("window");
    const linSwitched = [];
    const linCtrl = createSidebarController({
      document: createFakeDocument({ "bloodhound-sidebar": new FakeElement("aside", "bloodhound-sidebar") }),
      window: linWin,
      isMac: false,
      bridge,
      onSwitchWorkspace: (id) => linSwitched.push(id),
    });
    linCtrl.init();

    linWin.dispatchEvent({ type: "keydown", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, code: "Digit2", key: "2" });
    linWin.dispatchEvent({ type: "keydown", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, code: "Digit1", key: "1" });
    linWin.dispatchEvent({ type: "keydown", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, code: "Digit9", key: "9" });
    assert.deepEqual(linSwitched, [20, 10]);
    linCtrl.destroy();
  });

  it("cycles workspaces with wrap-around via Accel+Alt+ArrowLeft and ArrowRight", () => {
    const wsBar = new FakeElement("div", "bloodhound-workspace-switcher");
    const doc = createFakeDocument({
      "bloodhound-sidebar": new FakeElement("aside", "bloodhound-sidebar"),
      "bloodhound-workspace-switcher": wsBar,
    });
    const win = new FakeElement("window");
    const switched = [];
    const bridge = {
      listWorkspaces: () => [
        { id: 1, name: "One" },
        { id: 2, name: "Two" },
        { id: 3, name: "Three" },
      ],
    };

    const ctrl = createSidebarController({
      document: doc,
      window: win,
      isMac: true,
      bridge,
      onSwitchWorkspace: (id) => switched.push(id),
    });
    ctrl.init();
    ctrl.renderWorkspaces(1);

    // ArrowRight wraps 1 -> 2 -> 3 -> 1
    win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false, code: "ArrowRight", key: "ArrowRight" });
    win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false, code: "ArrowRight", key: "ArrowRight" });
    win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false, code: "ArrowRight", key: "ArrowRight" });
    // ArrowLeft wraps 1 -> 3
    win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, ctrlKey: false, shiftKey: false, code: "ArrowLeft", key: "ArrowLeft" });
    assert.deepEqual(switched, [2, 3, 1, 3]);
    ctrl.destroy();

    // Explicit onCycleWorkspace callback receives +1 / -1
    const deltas = [];
    const win2 = new FakeElement("window");
    const ctrl2 = createSidebarController({
      document: doc,
      window: win2,
      isMac: false,
      onCycleWorkspace: (delta) => deltas.push(delta),
    });
    ctrl2.init();
    win2.dispatchEvent({ type: "keydown", ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, code: "ArrowRight", key: "ArrowRight" });
    win2.dispatchEvent({ type: "keydown", ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, code: "ArrowLeft", key: "ArrowLeft" });
    assert.deepEqual(deltas, [1, -1]);
    ctrl2.destroy();
  });

  it("Accel+Shift+C triggers onCopyActiveUrl and shows a 1400ms Copied URL toast", () => {
    const sidebar = new FakeElement("aside", "bloodhound-sidebar");
    const wsBar = new FakeElement("div", "bloodhound-workspace-switcher");
    sidebar.appendChild(wsBar);
    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-workspace-switcher": wsBar,
    });
    const win = new FakeElement("window");
    let copyCalls = 0;
    const timers = new Map();
    let nextTimerId = 1;

    const ctrl = createSidebarController({
      document: doc,
      window: win,
      isMac: true,
      onCopyActiveUrl: () => {
        copyCalls += 1;
        return true;
      },
      setTimeoutFn: (fn, ms) => {
        const id = nextTimerId++;
        timers.set(id, { fn, ms });
        return id;
      },
      clearTimeoutFn: (id) => timers.delete(id),
    });
    ctrl.init();

    win.dispatchEvent({
      type: "keydown",
      metaKey: true,
      shiftKey: true,
      altKey: false,
      ctrlKey: false,
      code: "KeyC",
      key: "C",
    });

    assert.equal(copyCalls, 1);
    const toast = sidebar.querySelectorAll("#bloodhound-toast")[0] ?? doc.getElementById("bloodhound-toast");
    assert.ok(toast, "expected #bloodhound-toast to be created inside sidebar");
    assert.equal(toast.textContent, "Copied URL");
    assert.equal(toast.hidden, false);
    assert.equal(timers.size, 1);
    const [{ fn, ms }] = [...timers.values()];
    assert.equal(ms, 1400);

    // Firing the 1400ms timer hides the toast
    fn();
    assert.equal(toast.hidden, true);
    ctrl.destroy();
  });

  it("Accel+Alt+P triggers onTogglePinActiveTab on macOS and Linux/Windows", () => {
    const doc = createFakeDocument({ "bloodhound-sidebar": new FakeElement("aside", "bloodhound-sidebar") });
    let toggles = 0;

    const macWin = new FakeElement("window");
    const macCtrl = createSidebarController({
      document: doc,
      window: macWin,
      isMac: true,
      onTogglePinActiveTab: () => {
        toggles += 1;
      },
    });
    macCtrl.init();
    macWin.dispatchEvent({
      type: "keydown",
      metaKey: true,
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      code: "KeyP",
      key: "π",
    });
    assert.equal(toggles, 1);
    macCtrl.destroy();

    const linWin = new FakeElement("window");
    const linCtrl = createSidebarController({
      document: doc,
      window: linWin,
      isMac: false,
      onTogglePinActiveTab: () => {
        toggles += 1;
      },
    });
    linCtrl.init();
    linWin.dispatchEvent({
      type: "keydown",
      ctrlKey: true,
      altKey: true,
      metaKey: false,
      shiftKey: false,
      code: "KeyP",
      key: "p",
    });
    assert.equal(toggles, 2);
    linCtrl.destroy();
  });

  it("persists collapsed rail mode across restarts and restores collapsed when exiting compact", () => {
    assert.equal(SIDEBAR_COLLAPSED_PREF, "bloodhound.sidebar.collapsedMode");
    const sidebar = new FakeElement("aside", "bloodhound-sidebar");
    const compactBtn = new FakeElement("button", "bloodhound-compact-toggle");
    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-compact-toggle": compactBtn,
    });
    const win = new FakeElement("window");
    const prefs = new Map([
      [SIDEBAR_COMPACT_PREF, false],
      [SIDEBAR_COLLAPSED_PREF, false],
    ]);

    const makeCtrl = () =>
      createSidebarController({
        document: doc,
        window: win,
        isMac: true,
        getBoolPref: (name, fallback) => (prefs.has(name) ? prefs.get(name) : fallback),
        setBoolPref: (name, value) => prefs.set(name, Boolean(value)),
      });

    // Startup: expanded when both prefs are false
    const c1 = makeCtrl();
    c1.init();
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");

    // Accel+Alt+B toggles expanded -> collapsed and persists collapsedMode = true
    win.dispatchEvent({
      type: "keydown",
      metaKey: true,
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      code: "KeyB",
      key: "∫",
    });
    assert.equal(sidebar.getAttribute("data-mode"), "collapsed");
    assert.equal(prefs.get(SIDEBAR_COLLAPSED_PREF), true);
    assert.equal(prefs.get(SIDEBAR_COMPACT_PREF), false);

    // Entering compact (Accel+Alt+S) from collapsed preserves collapsedMode = true
    win.dispatchEvent({
      type: "keydown",
      metaKey: true,
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      code: "KeyS",
      key: "ß",
    });
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    assert.equal(prefs.get(SIDEBAR_COMPACT_PREF), true);
    assert.equal(prefs.get(SIDEBAR_COLLAPSED_PREF), true);

    // Exiting compact (Accel+Alt+S) restores collapsed
    win.dispatchEvent({
      type: "keydown",
      metaKey: true,
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      code: "KeyS",
      key: "ß",
    });
    assert.equal(sidebar.getAttribute("data-mode"), "collapsed");
    assert.equal(prefs.get(SIDEBAR_COMPACT_PREF), false);
    assert.equal(prefs.get(SIDEBAR_COLLAPSED_PREF), true);
    c1.destroy();

    // Startup restores collapsed when compactMode is false and collapsedMode is true
    const c2 = makeCtrl();
    c2.init();
    assert.equal(sidebar.getAttribute("data-mode"), "collapsed");
    assert.equal(sidebar.getAttribute("data-revealed"), "true");

    // Accel+Alt+B toggles collapsed -> expanded
    win.dispatchEvent({
      type: "keydown",
      metaKey: true,
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      code: "KeyB",
      key: "∫",
    });
    assert.equal(sidebar.getAttribute("data-mode"), "expanded");
    assert.equal(prefs.get(SIDEBAR_COLLAPSED_PREF), false);
    c2.destroy();

    // Startup prefers compact over collapsed when both prefs are true
    prefs.set(SIDEBAR_COMPACT_PREF, true);
    prefs.set(SIDEBAR_COLLAPSED_PREF, true);
    const c3 = makeCtrl();
    c3.init();
    assert.equal(sidebar.getAttribute("data-mode"), "compact");
    // Clicking compact toggle exits compact into collapsed
    compactBtn.dispatchEvent({ type: "click" });
    assert.equal(sidebar.getAttribute("data-mode"), "collapsed");
    c3.destroy();
  });

  it("all new keyboard shortcuts execute safely without throwing when bridge is null", () => {
    const sidebar = new FakeElement("aside", "bloodhound-sidebar");
    const doc = createFakeDocument({ "bloodhound-sidebar": sidebar });
    const win = new FakeElement("window");
    const ctrl = createSidebarController({
      document: doc,
      window: win,
      isMac: true,
      bridge: null,
    });
    ctrl.init();

    assert.doesNotThrow(() => {
      win.dispatchEvent({ type: "keydown", metaKey: true, code: "Digit1", key: "1" });
      win.dispatchEvent({ type: "keydown", metaKey: true, code: "Digit9", key: "9" });
      win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, code: "ArrowLeft", key: "ArrowLeft" });
      win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, code: "ArrowRight", key: "ArrowRight" });
      win.dispatchEvent({ type: "keydown", metaKey: true, shiftKey: true, code: "KeyC", key: "C" });
      win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, code: "KeyP", key: "π" });
      win.dispatchEvent({ type: "keydown", metaKey: true, altKey: true, code: "KeyB", key: "∫" });
    });
    ctrl.destroy();
  });

  it("auto-expands a collapsed folder when a tab is dropped onto it", () => {
    const tabValues = new WeakMap();
    const sessionStore = {
      getTabValue: (t, k) => tabValues.get(t)?.get(k) ?? "",
      setTabValue: (t, k, v) => {
        if (!tabValues.has(t)) {
          tabValues.set(t, new Map());
        }
        tabValues.get(t).set(k, v);
      },
    };
    const t1 = new FakeElement("tab");
    t1.label = "Tab 1";
    t1.pinned = false;
    t1.linkedBrowser = { currentURI: { spec: "https://one.example" } };
    sessionStore.setTabValue(t1, TAB_KEY_ATTR, "tab-1");

    const folderCalls = [];
    const collapsedCalls = [];
    let saved = 0;
    const bridge = {
      isReady: true,
      listWorkspaces: () => [{ id: 1, name: "Personal", icon: "home", color: "grey", user_context_id: 0 }],
      setTabFolder: (key, folderId) => {
        folderCalls.push({ key, folderId });
        return { ok: true, code: BH_OK };
      },
      setFolderCollapsed: (folderId, collapsed) => {
        collapsedCalls.push({ folderId, collapsed });
        return { ok: true, code: BH_OK };
      },
      saveState: () => {
        saved += 1;
      },
    };
    const workspaces = createBloodhoundWorkspaces({ bridge, sessionStore });
    const gBrowser = { tabs: [t1], selectedTab: t1 };
    const handlers = createSidebarDragHandlers({
      workspaces,
      bridge,
      gBrowser,
      windowId: 1,
      getTabContainerId: () => 0,
    });

    assert.equal(handlers.onDropTabOnFolder("tab-1", 7), true);
    assert.deepEqual(folderCalls, [{ key: "tab-1", folderId: 7 }]);
    assert.deepEqual(collapsedCalls, [{ folderId: 7, collapsed: false }]);
    assert.equal(saved, 1);
  });

  it("same-container workspace move shows tab only in target workspace sidebar section", () => {
    const tabValues = new WeakMap();
    const sessionStore = {
      getTabValue: (t, k) => tabValues.get(t)?.get(k) ?? "",
      setTabValue: (t, k, v) => {
        if (!tabValues.has(t)) {
          tabValues.set(t, new Map());
        }
        tabValues.get(t).set(k, v);
      },
    };
    const bridge = {
      isReady: true,
      listWorkspaces: () => [
        { id: 1, name: "Personal", icon: "home", color: "grey", user_context_id: 0 },
        { id: 2, name: "Side Project", icon: "code", color: "blue", user_context_id: 0 },
      ],
      registerTab: () => ({ ok: true, code: BH_OK }),
      moveTabToWorkspace: () => ({ ok: true, code: BH_OK }),
      saveState: () => {},
    };
    const workspaces = createBloodhoundWorkspaces({ bridge, sessionStore });

    const tabA = new FakeElement("tab");
    tabA.label = "Tab A";
    tabA.userContextId = 0;
    tabA.linkedBrowser = { currentURI: { spec: "https://a.example" } };
    sessionStore.setTabValue(tabA, TAB_KEY_ATTR, "tab-a");

    const tabB = new FakeElement("tab");
    tabB.label = "Tab B";
    tabB.userContextId = 0;
    tabB.linkedBrowser = { currentURI: { spec: "https://b.example" } };
    sessionStore.setTabValue(tabB, TAB_KEY_ATTR, "tab-b");

    const gBrowser = {
      tabs: [tabA, tabB],
      selectedTab: tabA,
      showTab: (t) => {
        t.hidden = false;
      },
      hideTab: (t) => {
        t.hidden = true;
      },
    };

    workspaces.syncTab(tabA, 1);
    workspaces.syncTab(tabB, 1);
    const moved = workspaces.moveTabToWorkspace(tabB, 2, 1, gBrowser);
    assert.equal(moved.ok, true);
    assert.equal(workspaces.getWorkspaceForTab(tabA), 1);
    assert.equal(workspaces.getWorkspaceForTab(tabB), 2);

    const ws1 = collectSidebarSections(gBrowser.tabs, 1, {
      getTabKey: (tab) => workspaces.getTabKey(tab),
      getWorkspaceForContainer: (cid) => workspaces.getWorkspaceForContainer(cid),
      getWorkspaceForTab: (tab) => workspaces.getWorkspaceForTab(tab),
    });
    const ws2 = collectSidebarSections(gBrowser.tabs, 2, {
      getTabKey: (tab) => workspaces.getTabKey(tab),
      getWorkspaceForContainer: (cid) => workspaces.getWorkspaceForContainer(cid),
      getWorkspaceForTab: (tab) => workspaces.getWorkspaceForTab(tab),
    });

    assert.deepEqual(
      ws1.regularTabs.map((t) => t.key),
      ["tab-a"]
    );
    assert.deepEqual(
      ws2.regularTabs.map((t) => t.key),
      ["tab-b"]
    );
  });

  it("sets data-tab-dragging on #bloodhound-sidebar during dragstart and clears on drop and dragend", () => {
    const sidebar = new FakeElement("aside", "bloodhound-sidebar");
    const tabListEl = new FakeElement("div", "bloodhound-tab-list");
    const pinnedEl = new FakeElement("div", "bloodhound-pinned-tabs");
    const doc = createFakeDocument({
      "bloodhound-sidebar": sidebar,
      "bloodhound-tab-list": tabListEl,
      "bloodhound-pinned-tabs": pinnedEl,
    });
    let droppedOnPinned = null;
    const ctrl = createSidebarController({
      document: doc,
      window: new FakeElement("window"),
      onDropTabOnPinned: (key) => {
        droppedOnPinned = key;
      },
    });
    ctrl.renderPinnedTabs([]);
    ctrl.renderTabList([
      { key: "tab-1", title: "One", url: "https://one.example" },
    ]);

    const row = tabListEl.children[0];
    const dt = {
      data: new Map(),
      types: [],
      setData(type, val) {
        this.data.set(type, val);
        if (!this.types.includes(type)) {
          this.types.push(type);
        }
      },
      getData(type) {
        return this.data.get(type) ?? "";
      },
    };

    assert.equal(sidebar.getAttribute("data-tab-dragging"), null);
    row.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    assert.equal(sidebar.getAttribute("data-tab-dragging"), "true");

    // Clearing on dragend
    row.dispatchEvent({ type: "dragend" });
    assert.equal(sidebar.getAttribute("data-tab-dragging"), null);

    // Clearing on drop
    row.dispatchEvent({ type: "dragstart", dataTransfer: dt });
    assert.equal(sidebar.getAttribute("data-tab-dragging"), "true");
    pinnedEl.dispatchEvent({
      type: "drop",
      dataTransfer: dt,
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(droppedOnPinned, "tab-1");
    assert.equal(sidebar.getAttribute("data-tab-dragging"), null);
    ctrl.destroy();
  });
});
