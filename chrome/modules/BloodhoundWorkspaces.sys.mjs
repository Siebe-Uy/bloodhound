// Maps Bloodhound Workspaces <-> Firefox ContextualIdentityService containers,
// persists stable tab keys via SessionStore, and recovers orphaned containers/tabs.

export const TAB_KEY_ATTR = "bloodhound-tab-key";

const DEFAULT_ICON = "fingerprint";
const DEFAULT_COLOR = "blue";

function getDefaultContextualIdentityService() {
  return globalThis.ContextualIdentityService ?? null;
}

function getDefaultSessionStore() {
  return globalThis.SessionStore ?? null;
}

function defaultGenerateKey() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `bh-${globalThis.crypto.randomUUID()}`;
  }
  return `bh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getTabContainerId(tab) {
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

export function createBloodhoundWorkspaces(deps = {}) {
  const bridge = deps.bridge ?? null;
  const getCIS = () =>
    deps.contextualIdentityService ?? getDefaultContextualIdentityService();
  const getSS = () => deps.sessionStore ?? getDefaultSessionStore();
  const generateKey = deps.generateKey ?? defaultGenerateKey;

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
    for (const ws of list) {
      workspacesById.set(ws.id, ws);
      const cid = Number(ws.user_context_id ?? 0);
      wsToLiveCid.set(ws.id, cid);
      if (!liveCidToWs.has(cid)) {
        liveCidToWs.set(cid, ws.id);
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

    getTabKey(tab) {
      return getSS()?.getTabValue?.(tab, TAB_KEY_ATTR) || "";
    },

    ensureTabKey(tab) {
      const ss = getSS();
      const existing = ss?.getTabValue?.(tab, TAB_KEY_ATTR);
      if (existing) {
        return existing;
      }
      const key = generateKey();
      ss?.setTabValue?.(tab, TAB_KEY_ATTR, key);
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
        const existing = cis.getPublicIdentityFromId?.(oldCid);
        if (existing) {
          continue;
        }
        const created = cis.create?.(
          ws.name || `Workspace ${ws.id}`,
          ws.icon || DEFAULT_ICON,
          ws.color || DEFAULT_COLOR
        );
        if (created && Number.isFinite(Number(created.userContextId))) {
          const newCid = Number(created.userContextId);
          liveCidToWs.delete(oldCid);
          wsToLiveCid.set(ws.id, newCid);
          liveCidToWs.set(newCid, ws.id);
          recovered.push({
            workspaceId: ws.id,
            oldUserContextId: oldCid,
            newUserContextId: newCid,
          });
        }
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
      liveCidToWs.set(containerId, ws.id);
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
      const tabs = gBrowser?.tabs ?? [];
      const synced = [];
      for (const tab of tabs) {
        synced.push(manager.syncTab(tab, windowId));
      }
      return synced;
    },

    applyVisibility(gBrowser, activeWorkspaceId) {
      const tabs = gBrowser?.tabs ?? [];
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
        setTabVisibility(gBrowser, tab, wsId === activeWorkspaceId);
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
        manager.applyVisibility(gBrowser, targetId);
      }
      return { workspaceId: targetId, snapshot };
    },

    openTabInActiveWorkspace(windowId, url, gBrowser, options = {}) {
      const activeWsId = manager.getActiveWorkspaceId(windowId);
      const userContextId = manager.getContainerForWorkspace(activeWsId);
      return gBrowser.addTab(url, {
        ...options,
        userContextId,
      });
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
  };

  return manager;
}
