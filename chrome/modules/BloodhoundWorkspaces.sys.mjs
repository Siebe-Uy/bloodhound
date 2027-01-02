// Maps Bloodhound Workspaces <-> Firefox ContextualIdentityService containers,
// persists stable tab keys via SessionStore, and recovers orphaned containers/tabs.

export const TAB_KEY_ATTR = "bloodhound-tab-key";

const DEFAULT_ICON = "fingerprint";
const DEFAULT_COLOR = "blue";

// Process-wide rebind cache shared across browser windows (workspaceId -> { oldCid, newCid }).
const sharedReboundContainers = new Map();

export function resetSharedReboundContainers() {
  sharedReboundContainers.clear();
}

let cachedCIS = null;
let cachedSS = null;

function getDefaultContextualIdentityService() {
  if (globalThis.ContextualIdentityService) {
    return globalThis.ContextualIdentityService;
  }
  if (cachedCIS) {
    return cachedCIS;
  }
  if (typeof globalThis.ChromeUtils?.importESModule === "function") {
    try {
      cachedCIS = globalThis.ChromeUtils.importESModule(
        "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs"
      ).ContextualIdentityService;
      return cachedCIS;
    } catch {
      return null;
    }
  }
  return null;
}

function getDefaultSessionStore() {
  if (globalThis.SessionStore) {
    return globalThis.SessionStore;
  }
  if (cachedSS) {
    return cachedSS;
  }
  if (typeof globalThis.ChromeUtils?.importESModule === "function") {
    try {
      cachedSS = globalThis.ChromeUtils.importESModule(
        "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs"
      ).SessionStore;
      return cachedSS;
    } catch (err) {
      globalThis.console?.error?.("[Bloodhound] SessionStore import failed:", err);
      return null;
    }
  }
  return null;
}

function defaultGenerateKey() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `bh-${globalThis.crypto.randomUUID()}`;
  }
  return `bh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getTabContainerId(tab) {
  const attr = tab?.getAttribute?.("usercontextid");
  if (attr !== null && attr !== undefined && attr !== "") {
    const parsed = Number(attr);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  const direct = Number(tab?.userContextId ?? 0);
  return Number.isFinite(direct) && direct >= 0 ? direct : 0;
}

function isTabEssential(tab) {
  return Boolean(
    tab?.essential ||
      tab?.hasAttribute?.("bloodhound-essential") ||
      tab?.getAttribute?.("data-bloodhound-essential") === "true"
  );
}

function getTabUrl(tab) {
  return (
    tab?.linkedBrowser?.currentURI?.spec ??
    tab?.url ??
    ""
  );
}

function setTabVisibility(gBrowser, tab, visible) {
  if (visible) {
    if (typeof gBrowser?.showTab === "function") {
      gBrowser.showTab(tab);
    } else {
      tab.hidden = false;
    }
  } else if (typeof gBrowser?.hideTab === "function") {
    gBrowser.hideTab(tab);
  } else {
    tab.hidden = true;
  }
}

function readTabValue(ss, tab, key) {
  if (!ss) {
    return "";
  }
  if (typeof ss.getCustomTabValue === "function") {
    return ss.getCustomTabValue(tab, key) || "";
  }
  if (typeof ss.getTabValue === "function") {
    return ss.getTabValue(tab, key) || "";
  }
  return "";
}

function writeTabValue(ss, tab, key, value) {
  if (!ss) {
    return;
  }
  if (typeof ss.setCustomTabValue === "function") {
    ss.setCustomTabValue(tab, key, String(value));
  } else if (typeof ss.setTabValue === "function") {
    ss.setTabValue(tab, key, String(value));
  }
}

export function createBloodhoundWorkspaces(deps = {}) {
  const bridge = deps.bridge ?? null;
  const getCIS = () =>
    deps.contextualIdentityService ?? getDefaultContextualIdentityService();
  const getSS = () => deps.sessionStore ?? getDefaultSessionStore();
  const generateKey = deps.generateKey ?? defaultGenerateKey;
  const reboundContainers = deps.reboundContainers ?? sharedReboundContainers;

  const workspacesById = new Map();
  // Maps workspaceId -> live Firefox userContextId (may differ from core id if recreated)
  const wsToLiveCid = new Map();
  const liveCidToWs = new Map();
  const tabWorkspaceByKey = new Map();
  const activeWorkspaceByWindow = new Map();
  let defaultWorkspaceId = 1;

  function loadWorkspaces() {
    const list = bridge?.listWorkspaces?.() ?? [];
    workspacesById.clear();
    wsToLiveCid.clear();
    liveCidToWs.clear();

    if (list.length === 0) {
      const fallback = {
        id: 1,
        name: "Personal",
        icon: DEFAULT_ICON,
        color: DEFAULT_COLOR,
        user_context_id: 0,
      };
      workspacesById.set(1, fallback);
      wsToLiveCid.set(1, 0);
      liveCidToWs.set(0, 1);
      defaultWorkspaceId = 1;
      return [fallback];
    }

    defaultWorkspaceId = list[0].id;
    const cis = getCIS();
    for (const ws of list) {
      workspacesById.set(ws.id, ws);
      const oldCid = Number(ws.user_context_id ?? 0);
      const cached = oldCid > 0 ? reboundContainers.get(ws.id) : null;
      const liveCid =
        cached &&
        cached.oldCid === oldCid &&
        (!cis?.getPublicIdentityFromId || cis.getPublicIdentityFromId(cached.newCid))
          ? cached.newCid
          : oldCid;
      wsToLiveCid.set(ws.id, liveCid);
      if (!liveCidToWs.has(liveCid)) {
        liveCidToWs.set(liveCid, ws.id);
      }
    }
    return list;
  }

  const manager = {
    getDefaultWorkspaceId() {
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      return defaultWorkspaceId;
    },

    getActiveWorkspaceId(windowId) {
      return activeWorkspaceByWindow.get(windowId) ?? manager.getDefaultWorkspaceId();
    },

    getContainerForWorkspace(workspaceId) {
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      return wsToLiveCid.get(workspaceId) ?? 0;
    },

    getWorkspaceForContainer(userContextId) {
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      return liveCidToWs.get(userContextId) ?? defaultWorkspaceId;
    },

    getWorkspaceForTab(tab) {
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      const key = manager.getTabKey(tab);
      return (
        (key ? tabWorkspaceByKey.get(key) : undefined) ??
        liveCidToWs.get(getTabContainerId(tab)) ??
        defaultWorkspaceId
      );
    },

    getTabKey(tab) {
      return readTabValue(getSS(), tab, TAB_KEY_ATTR);
    },

    ensureTabKey(tab) {
      const ss = getSS();
      const existing = readTabValue(ss, tab, TAB_KEY_ATTR);
      if (existing) {
        return existing;
      }
      const key = generateKey();
      writeTabValue(ss, tab, TAB_KEY_ATTR, key);
      return key;
    },

    reconcileContainers() {
      const list = loadWorkspaces();
      const cis = getCIS();
      const recovered = [];
      if (!cis) {
        return recovered;
      }

      for (const ws of list) {
        const oldCid = Number(ws.user_context_id ?? 0);
        // userContextId 0 is Firefox's built-in Default container; never recreate it.
        if (oldCid === 0) {
          continue;
        }
        const cached = reboundContainers.get(ws.id);
        if (cached && cached.oldCid === oldCid && cis.getPublicIdentityFromId?.(cached.newCid)) {
          liveCidToWs.delete(oldCid);
          wsToLiveCid.set(ws.id, cached.newCid);
          liveCidToWs.set(cached.newCid, ws.id);
          continue;
        }
        const existing = cis.getPublicIdentityFromId?.(oldCid);
        if (existing) {
          reboundContainers.delete(ws.id);
          continue;
        }
        const created = cis.create?.(
          ws.name || `Workspace ${ws.id}`,
          ws.icon || DEFAULT_ICON,
          ws.color || DEFAULT_COLOR
        );
        if (created && Number.isFinite(Number(created.userContextId))) {
          const newCid = Number(created.userContextId);
          reboundContainers.set(ws.id, { oldCid, newCid });
          liveCidToWs.delete(oldCid);
          wsToLiveCid.set(ws.id, newCid);
          liveCidToWs.set(newCid, ws.id);
          const setRes = bridge?.setWorkspaceContainer?.(ws.id, newCid);
          if (setRes?.ok) {
            workspacesById.set(ws.id, { ...ws, user_context_id: newCid });
          }
          recovered.push({
            workspaceId: ws.id,
            oldUserContextId: oldCid,
            newUserContextId: newCid,
          });
        }
      }
      if (recovered.length > 0) {
        bridge?.saveState?.();
      }
      return recovered;
    },

    createWorkspace({ name, icon = DEFAULT_ICON, color = DEFAULT_COLOR }) {
      const cis = getCIS();
      let containerId = 0;
      if (cis?.create) {
        const identity = cis.create(name, icon, color);
        containerId = Number(identity?.userContextId ?? 0);
      }
      const created = bridge?.createWorkspace?.(name, icon, color, containerId);
      if (!created?.ok) {
        return created ?? { ok: false, code: -1, id: null };
      }
      const ws = {
        id: created.id,
        name,
        icon,
        color,
        user_context_id: containerId,
      };
      workspacesById.set(ws.id, ws);
      wsToLiveCid.set(ws.id, containerId);
      if (containerId > 0 || !liveCidToWs.has(0)) {
        liveCidToWs.set(containerId, ws.id);
      }
      return { ok: true, id: ws.id, userContextId: containerId };
    },

    syncTab(tab, windowId, options = {}) {
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      const key = manager.ensureTabKey(tab);
      const liveCid = getTabContainerId(tab);
      const matchedWsId = liveCidToWs.get(liveCid);
      const targetWsId =
        options.workspaceId ??
        tabWorkspaceByKey.get(key) ??
        matchedWsId ??
        defaultWorkspaceId;
      tabWorkspaceByKey.set(key, targetWsId);

      // Use Blood-side user_context_id when container was rebound in-session so
      // core reconcile_restored_tab keeps the tab attached to targetWsId.
      const ws = workspacesById.get(targetWsId);
      const coreCid = ws ? Number(ws.user_context_id ?? 0) : 0;

      const flags = options.flags ?? {
        pinned: Boolean(tab.pinned),
        essential: isTabEssential(tab),
        audible: Boolean(tab.soundPlaying),
        active: Boolean(tab.selected),
        exempt: Boolean(options.exempt),
        keepExempt: options.exempt === undefined,
        discarded: Boolean(tab.hasAttribute?.("discarded")),
      };

      const res = bridge?.upsertTab?.({
        windowId,
        workspaceId: targetWsId,
        userContextId: coreCid,
        key,
        title: options.title ?? tab.label ?? "",
        url: options.url ?? getTabUrl(tab),
        nowMs: options.nowMs ?? Date.now(),
        flags,
      });
      return { key, workspaceId: targetWsId, result: res };
    },

    reconcileWindowTabs(windowId, gBrowser) {
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      const essentials = bridge?.listEssentials?.() ?? [];
      const essentialKeys = new Set(
        essentials.map((e) => e?.key).filter(Boolean)
      );
      const tabs = gBrowser?.tabs ?? [];
      const synced = [];
      for (const tab of tabs) {
        const key = manager.ensureTabKey(tab);
        if (essentialKeys.has(key)) {
          tab.setAttribute?.("data-bloodhound-essential", "true");
        }
        synced.push(manager.syncTab(tab, windowId));
      }
      return synced;
    },

    applyVisibility(gBrowser, activeWorkspaceId) {
      const tabs = gBrowser?.tabs ?? [];
      const toHide = [];
      for (const tab of tabs) {
        if (isTabEssential(tab)) {
          setTabVisibility(gBrowser, tab, true);
          continue;
        }
        const key = manager.getTabKey(tab);
        const wsId =
          tabWorkspaceByKey.get(key) ??
          liveCidToWs.get(getTabContainerId(tab)) ??
          defaultWorkspaceId;
        if (wsId === activeWorkspaceId) {
          setTabVisibility(gBrowser, tab, true);
        } else {
          toHide.push(tab);
        }
      }
      for (const tab of toHide) {
        setTabVisibility(gBrowser, tab, false);
      }
    },

    switchWorkspace(windowId, workspaceId, gBrowser) {
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      const targetId = workspacesById.has(workspaceId)
        ? workspaceId
        : defaultWorkspaceId;
      activeWorkspaceByWindow.set(windowId, targetId);
      const snapshot = bridge?.switchWorkspace?.(windowId, targetId) ?? null;
      if (gBrowser) {
        const tabs = gBrowser.tabs ?? [];
        const selected = gBrowser.selectedTab;
        const selectedKey = selected ? manager.getTabKey(selected) : "";
        const selectedWsId = selected
          ? (tabWorkspaceByKey.get(selectedKey) ??
            liveCidToWs.get(getTabContainerId(selected)) ??
            defaultWorkspaceId)
          : targetId;
        // Firefox refuses to hide gBrowser.selectedTab, so move selection into targetId first.
        if (selected && !isTabEssential(selected) && selectedWsId !== targetId) {
          const targetTab = tabs.find((tab) => {
            if (isTabEssential(tab)) {
              return false;
            }
            const key = manager.getTabKey(tab);
            const wsId =
              tabWorkspaceByKey.get(key) ??
              liveCidToWs.get(getTabContainerId(tab)) ??
              defaultWorkspaceId;
            return wsId === targetId;
          });
          if (targetTab) {
            setTabVisibility(gBrowser, targetTab, true);
            gBrowser.selectedTab = targetTab;
          } else if (typeof gBrowser.addTab === "function") {
            const targetCid = manager.getContainerForWorkspace(targetId);
            const created = gBrowser.addTab("about:newtab", {
              userContextId: targetCid,
              triggeringPrincipal:
                globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.(),
            });
            if (created) {
              manager.syncTab(created, windowId, { workspaceId: targetId });
              setTabVisibility(gBrowser, created, true);
              gBrowser.selectedTab = created;
            }
          }
        }
        manager.applyVisibility(gBrowser, targetId);
      }
      return { workspaceId: targetId, snapshot };
    },

    openTabInActiveWorkspace(windowId, url, gBrowser, options = {}) {
      const activeWsId = manager.getActiveWorkspaceId(windowId);
      const userContextId = manager.getContainerForWorkspace(activeWsId);
      const { inBackground = false, ...tabOptions } = options;
      const tab = gBrowser.addTab(url, {
        ...tabOptions,
        userContextId,
      });
      if (tab && !inBackground) {
        gBrowser.selectedTab = tab;
      }
      return tab;
    },

    handleTabClose(tab) {
      const key = manager.getTabKey(tab);
      if (!key) {
        return { ok: true, skipped: true };
      }
      tabWorkspaceByKey.delete(key);
      return bridge?.closeTab?.(key) ?? { ok: false };
    },

    findTabByKey(gBrowser, key) {
      if (!key) {
        return null;
      }
      const tabs = gBrowser?.tabs ?? [];
      for (const tab of tabs) {
        if (manager.getTabKey(tab) === key) {
          return tab;
        }
      }
      return null;
    },

    moveTabToWorkspace(tab, targetWorkspaceId, windowId, gBrowser, opts = {}) {
      if (!tab) {
        return { ok: false, tab: null, reopened: false };
      }
      if (workspacesById.size === 0) {
        loadWorkspaces();
      }
      if (!workspacesById.has(targetWorkspaceId)) {
        return { ok: false, tab, reopened: false };
      }

      const oldKey = manager.ensureTabKey(tab);
      const currentCid = getTabContainerId(tab);
      const targetCid = manager.getContainerForWorkspace(targetWorkspaceId);
      const activeWorkspaceId = manager.getActiveWorkspaceId(windowId);

      const selectFallbackInActiveWorkspace = (excludeTabs) => {
        if (!gBrowser) {
          return;
        }
        const tabs = gBrowser.tabs ?? [];
        const candidate = tabs.find((t) => {
          if (excludeTabs.has(t)) {
            return false;
          }
          if (isTabEssential(t)) {
            return true;
          }
          const k = manager.getTabKey(t);
          const wsId =
            tabWorkspaceByKey.get(k) ??
            liveCidToWs.get(getTabContainerId(t)) ??
            defaultWorkspaceId;
          return wsId === activeWorkspaceId;
        });
        if (candidate) {
          setTabVisibility(gBrowser, candidate, true);
          gBrowser.selectedTab = candidate;
        } else if (typeof gBrowser.addTab === "function") {
          const activeCid = manager.getContainerForWorkspace(activeWorkspaceId);
          const created = gBrowser.addTab("about:newtab", {
            userContextId: activeCid,
            triggeringPrincipal:
              globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.(),
          });
          if (created) {
            manager.syncTab(created, windowId, { workspaceId: activeWorkspaceId });
            setTabVisibility(gBrowser, created, true);
            gBrowser.selectedTab = created;
          }
        }
      };

      if (currentCid === targetCid) {
        bridge?.setTabFolder?.(oldKey, 0);
        tabWorkspaceByKey.set(oldKey, targetWorkspaceId);
        manager.syncTab(tab, windowId, { workspaceId: targetWorkspaceId });
        if (gBrowser) {
          if (
            targetWorkspaceId !== activeWorkspaceId &&
            !isTabEssential(tab) &&
            gBrowser.selectedTab === tab
          ) {
            selectFallbackInActiveWorkspace(new Set([tab]));
          }
          manager.applyVisibility(gBrowser, activeWorkspaceId);
        }
        return { ok: true, tab, reopened: false };
      }

      if (typeof gBrowser?.addTab !== "function") {
        return { ok: false, tab, reopened: false };
      }

      const url = opts.url || getTabUrl(tab) || "about:blank";
      const title = opts.title ?? tab.label ?? "";
      const wasSelected = gBrowser.selectedTab === tab;
      const wasPinned = Boolean(tab.pinned);

      const addTabOpts = {
        ...(opts.addTabOptions ?? {}),
        userContextId: targetCid,
      };
      if (!addTabOpts.triggeringPrincipal) {
        const principal =
          globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.();
        if (principal) {
          addTabOpts.triggeringPrincipal = principal;
        }
      }

      const newTab = gBrowser.addTab(url, addTabOpts);
      if (!newTab) {
        return { ok: false, tab, reopened: false };
      }
      bridge?.setTabFolder?.(oldKey, 0);
      if (wasPinned && typeof gBrowser.pinTab === "function") {
        gBrowser.pinTab(newTab);
      }

      const newKey = manager.ensureTabKey(newTab);
      tabWorkspaceByKey.set(newKey, targetWorkspaceId);
      manager.syncTab(newTab, windowId, {
        workspaceId: targetWorkspaceId,
        title,
        url,
      });
      bridge?.setTabFolder?.(newKey, 0);

      if (wasSelected) {
        if (targetWorkspaceId === activeWorkspaceId) {
          setTabVisibility(gBrowser, newTab, true);
          gBrowser.selectedTab = newTab;
        } else {
          selectFallbackInActiveWorkspace(new Set([tab, newTab]));
        }
      }

      manager.handleTabClose(tab);
      if (typeof gBrowser.removeTab === "function") {
        gBrowser.removeTab(tab);
      }
      manager.applyVisibility(gBrowser, activeWorkspaceId);
      return { ok: true, tab: newTab, reopened: true };
    },

    findEssentialAcrossWindows(key, currentGBrowser, windowEnumerator) {
      if (!key) {
        return null;
      }
      if (currentGBrowser) {
        const localTab = manager.findTabByKey(currentGBrowser, key);
        if (localTab) {
          return {
            window: currentGBrowser.ownerGlobal ?? null,
            gBrowser: currentGBrowser,
            tab: localTab,
          };
        }
      }

      const source =
        typeof windowEnumerator === "function"
          ? windowEnumerator()
          : windowEnumerator ??
            globalThis.Services?.wm?.getEnumerator?.("navigator:browser");
      if (!source) {
        return null;
      }

      const windows = [];
      if (
        typeof source.hasMoreElements === "function" &&
        typeof source.getNext === "function"
      ) {
        while (source.hasMoreElements()) {
          windows.push(source.getNext());
        }
      } else if (typeof source[Symbol.iterator] === "function") {
        for (const win of source) {
          windows.push(win);
        }
      }

      for (const win of windows) {
        if (!win || win.closed) {
          continue;
        }
        const gb = win.gBrowser;
        if (!gb || gb === currentGBrowser) {
          continue;
        }
        const found = manager.findTabByKey(gb, key);
        if (found) {
          return { window: win, gBrowser: gb, tab: found };
        }
      }
      return null;
    },
  };

  return manager;
}
