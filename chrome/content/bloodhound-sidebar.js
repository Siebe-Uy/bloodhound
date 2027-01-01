// Thin single-toolbar sidebar controller (expanded / collapsed / compact auto-hide),
// Essentials grid, workspace switcher, and Cmd+K instant Blood fuzzy quick-switcher.

export const SIDEBAR_COMPACT_PREF = "bloodhound.sidebar.compactMode";

const SEARCH_LIMIT = 20;

function defaultGetBoolPref(name, fallback) {
  const prefs = globalThis.Services?.prefs;
  if (!prefs?.getBoolPref) {
    return fallback;
  }
  try {
    return prefs.getBoolPref(name, fallback);
  } catch {
    return fallback;
  }
}

function isExtensionPopupTarget(target) {
  if (!target) {
    return false;
  }
  const id = target.id ?? "";
  return (
    id === "customizationui-widget-panel" ||
    id === "widget-overflow" ||
    id.endsWith("-panel") ||
    Boolean(target.hasAttribute?.("data-extension-id")) ||
    Boolean(target.classList?.contains?.("panel-viewstack"))
  );
}

export function createSidebarController(deps = {}) {
  const getDoc = () => deps.document ?? globalThis.document ?? null;
  const getWin = () => deps.window ?? globalThis.window ?? null;
  const bridge = deps.bridge ?? null;
  const getBoolPref = deps.getBoolPref ?? defaultGetBoolPref;
  const onActivateResult = deps.onActivateResult ?? (() => {});
  const onSwitchWorkspace = deps.onSwitchWorkspace ?? (() => {});
  const onOpenEssential = deps.onOpenEssential ?? (() => {});

  let mode = "expanded";
  let revealed = false;
  let popupOpen = false;
  let quickOpen = false;
  let results = [];
  let selectedIndex = 0;
  let cleanupFns = [];

  function listen(target, type, fn) {
    if (!target?.addEventListener) {
      return;
    }
    target.addEventListener(type, fn);
    cleanupFns.push(() => target.removeEventListener?.(type, fn));
  }

  function el(id) {
    return getDoc()?.getElementById?.(id) ?? null;
  }

  function syncAttributes() {
    const sidebar = el("bloodhound-sidebar");
    if (!sidebar) {
      return;
    }
    sidebar.setAttribute?.("data-mode", mode);
    sidebar.setAttribute?.("data-revealed", String(revealed));
    sidebar.setAttribute?.("data-popup-open", String(popupOpen));
  }

  function renderResults() {
    const list = el("bloodhound-quick-switcher-results");
    const doc = getDoc();
    if (!list || !doc?.createElement) {
      return;
    }
    const items = results.map((item, idx) => {
      const row = doc.createElement("button");
      row.className = "bloodhound-quick-switcher-item";
      row.setAttribute?.("type", "button");
      row.setAttribute?.("role", "option");
      row.setAttribute?.("data-kind", item.kind ?? "");
      row.setAttribute?.("data-id", item.id_or_key ?? "");
      row.setAttribute?.("aria-selected", String(idx === selectedIndex));
      row.textContent = item.title || item.subtitle || item.id_or_key || "";
      row.addEventListener?.("click", () => {
        selectedIndex = idx;
        controller.activateSelectedResult();
      });
      return row;
    });
    if (typeof list.replaceChildren === "function") {
      list.replaceChildren(...items);
    } else {
      for (const item of items) {
        list.appendChild(item);
      }
    }
  }

  function refreshSearch() {
    const input = el("bloodhound-quick-switcher-input");
    const query = input?.value ?? "";
    results = bridge?.search?.(query, SEARCH_LIMIT) ?? [];
    selectedIndex = 0;
    renderResults();
  }

  const controller = {
    get mode() {
      return mode;
    },

    get isRevealed() {
      return revealed;
    },

    get isPopupOpen() {
      return popupOpen;
    },

    setMode(nextMode) {
      if (nextMode !== "expanded" && nextMode !== "collapsed" && nextMode !== "compact") {
        return;
      }
      mode = nextMode;
      if (mode !== "compact") {
        revealed = true;
      }
      syncAttributes();
    },

    setRevealed(nextRevealed) {
      revealed = Boolean(nextRevealed);
      syncAttributes();
    },

    setExtensionPopupOpen(isOpen) {
      popupOpen = Boolean(isOpen);
      if (popupOpen && mode === "compact") {
        revealed = true;
      } else if (!popupOpen && mode === "compact") {
        revealed = false;
      }
      syncAttributes();
    },

    openQuickSwitcher() {
      const overlay = el("bloodhound-quick-switcher");
      const input = el("bloodhound-quick-switcher-input");
      if (!overlay) {
        return;
      }
      quickOpen = true;
      overlay.hidden = false;
      if (input) {
        input.value = "";
        input.focus?.();
      }
      refreshSearch();
    },

    closeQuickSwitcher() {
      const overlay = el("bloodhound-quick-switcher");
      if (!overlay) {
        return;
      }
      quickOpen = false;
      overlay.hidden = true;
      results = [];
      selectedIndex = 0;
    },

    activateSelectedResult() {
      const item = results[selectedIndex];
      if (!item) {
        return null;
      }
      controller.closeQuickSwitcher();
      onActivateResult(item);
      return item;
    },

    renderEssentials(items = []) {
      const grid = el("bloodhound-essentials");
      const doc = getDoc();
      if (!grid || !doc?.createElement) {
        return;
      }
      const tiles = items.map((item) => {
        const btn = doc.createElement("button");
        btn.className = "bloodhound-essential-item";
        btn.setAttribute?.("type", "button");
        btn.setAttribute?.("data-essential-key", item.key ?? "");
        btn.setAttribute?.("title", item.title || item.url || "");
        btn.textContent = (item.title || item.url || "?").slice(0, 2);
        btn.addEventListener?.("click", () => onOpenEssential(item));
        return btn;
      });
      if (typeof grid.replaceChildren === "function") {
        grid.replaceChildren(...tiles);
      } else {
        for (const tile of tiles) {
          grid.appendChild(tile);
        }
      }
    },

    renderWorkspaces(activeWorkspaceId) {
      const bar = el("bloodhound-workspace-switcher");
      const doc = getDoc();
      if (!bar || !doc?.createElement) {
        return;
      }
      const workspaces = bridge?.listWorkspaces?.() ?? [];
      const pills = workspaces.map((ws) => {
        const btn = doc.createElement("button");
        btn.className = "bloodhound-workspace-pill";
        btn.setAttribute?.("type", "button");
        btn.setAttribute?.("data-workspace-id", String(ws.id));
        btn.setAttribute?.("aria-pressed", String(ws.id === activeWorkspaceId));
        btn.textContent = ws.name || `WS ${ws.id}`;
        btn.addEventListener?.("click", () => onSwitchWorkspace(ws.id));
        return btn;
      });
      if (typeof bar.replaceChildren === "function") {
        bar.replaceChildren(...pills);
      } else {
        for (const pill of pills) {
          bar.appendChild(pill);
        }
      }
    },

    init() {
      controller.destroy();
      mode = getBoolPref(SIDEBAR_COMPACT_PREF, false) ? "compact" : "expanded";
      revealed = mode !== "compact";
      syncAttributes();

      const sidebar = el("bloodhound-sidebar");
      const edge = el("bloodhound-sidebar-edge");
      const input = el("bloodhound-quick-switcher-input");
      const doc = getDoc();
      const win = getWin();

      listen(edge, "pointerenter", () => {
        if (mode === "compact") {
          controller.setRevealed(true);
        }
      });

      listen(sidebar, "pointerenter", () => {
        if (mode === "compact") {
          controller.setRevealed(true);
        }
      });

      listen(sidebar, "pointerleave", () => {
        if (mode === "compact" && !popupOpen) {
          controller.setRevealed(false);
        }
      });

      listen(doc, "popupshowing", (evt) => {
        if (isExtensionPopupTarget(evt.target)) {
          controller.setExtensionPopupOpen(true);
        }
      });

      listen(doc, "popuphidden", (evt) => {
        if (isExtensionPopupTarget(evt.target)) {
          controller.setExtensionPopupOpen(false);
        }
      });

      listen(win, "keydown", (evt) => {
        const key = String(evt.key ?? "").toLowerCase();
        if (evt.metaKey && !evt.shiftKey && key === "k") {
          evt.preventDefault?.();
          if (quickOpen) {
            controller.closeQuickSwitcher();
          } else {
            controller.openQuickSwitcher();
          }
          return;
        }
        if (evt.metaKey && evt.shiftKey && key === "s") {
          evt.preventDefault?.();
          if (mode === "compact") {
            controller.setRevealed(!revealed);
          } else {
            controller.setMode("compact");
            controller.setRevealed(false);
          }
        }
      });

      listen(input, "input", () => {
        refreshSearch();
      });

      listen(input, "keydown", (evt) => {
        if (evt.key === "Escape") {
          evt.preventDefault?.();
          controller.closeQuickSwitcher();
        } else if (evt.key === "ArrowDown") {
          evt.preventDefault?.();
          if (results.length > 0) {
            selectedIndex = (selectedIndex + 1) % results.length;
            renderResults();
          }
        } else if (evt.key === "ArrowUp") {
          evt.preventDefault?.();
          if (results.length > 0) {
            selectedIndex = (selectedIndex - 1 + results.length) % results.length;
            renderResults();
          }
        } else if (evt.key === "Enter") {
          evt.preventDefault?.();
          controller.activateSelectedResult();
        }
      });
    },

    destroy() {
      for (const fn of cleanupFns) {
        fn();
      }
      cleanupFns = [];
    },
  };

  return controller;
}

// Auto-bootstrap inside Firefox browser windows only; never runs on Node import.
function bootstrapInFirefox() {
  if (
    typeof globalThis.ChromeUtils?.importESModule !== "function" ||
    !globalThis.document ||
    !globalThis.gBrowser
  ) {
    return;
  }

  const start = () => {
    try {
      const { BloodhoundBridge } = globalThis.ChromeUtils.importESModule(
        "chrome://bloodhound/content/modules/BloodhoundBridge.sys.mjs"
      );
      const { createBloodhoundWorkspaces } = globalThis.ChromeUtils.importESModule(
        "chrome://bloodhound/content/modules/BloodhoundWorkspaces.sys.mjs"
      );
      const { createBloodhoundSuspender } = globalThis.ChromeUtils.importESModule(
        "chrome://bloodhound/content/modules/BloodhoundSuspender.sys.mjs"
      );
      const { createBloodhoundSplitView } = globalThis.ChromeUtils.importESModule(
        "chrome://bloodhound/content/modules/BloodhoundSplitView.sys.mjs"
      );

      if (!BloodhoundBridge.isReady) {
        BloodhoundBridge.init();
      }

      const windowId =
        globalThis.window?.windowUtils?.outerWindowID ??
        globalThis.window?.docShell?.outerWindowID ??
        1;
      const workspaces = createBloodhoundWorkspaces({ bridge: BloodhoundBridge });
      const splitView = createBloodhoundSplitView({
        bridge: BloodhoundBridge,
        getPaneElement: (key) =>
          workspaces.findTabByKey(globalThis.gBrowser, key)?.linkedBrowser ?? null,
      });
      const suspender = createBloodhoundSuspender({
        bridge: BloodhoundBridge,
        findTabByKey: (key) => workspaces.findTabByKey(globalThis.gBrowser, key),
      });

      const controller = createSidebarController({
        bridge: BloodhoundBridge,
        onSwitchWorkspace: (id) => {
          workspaces.switchWorkspace(windowId, id, globalThis.gBrowser);
          controller.renderWorkspaces(id);
        },
        onOpenEssential: (item) => {
          const tab = workspaces.findTabByKey(globalThis.gBrowser, item.key);
          if (tab) {
            globalThis.gBrowser.selectedTab = tab;
          }
        },
        onActivateResult: (item) => {
          if (item.kind === "workspace") {
            const wsId = Number(item.id_or_key);
            workspaces.switchWorkspace(windowId, wsId, globalThis.gBrowser);
            controller.renderWorkspaces(wsId);
            return;
          }
          const tab = workspaces.findTabByKey(globalThis.gBrowser, item.id_or_key);
          if (tab) {
            globalThis.gBrowser.selectedTab = tab;
          }
        },
      });

      workspaces.reconcileContainers();
      workspaces.reconcileWindowTabs(windowId, globalThis.gBrowser);
      controller.init();
      controller.renderWorkspaces(workspaces.getActiveWorkspaceId(windowId));
      suspender.start();

      globalThis.BloodhoundUI = {
        bridge: BloodhoundBridge,
        workspaces,
        splitView,
        suspender,
        controller,
      };

      globalThis.window?.addEventListener?.(
        "unload",
        () => {
          suspender.stop();
          controller.destroy();
        },
        { once: true }
      );
    } catch {
      // Never break Firefox window startup if Bloodhound chrome fails to bootstrap.
    }
  };

  if (globalThis.document.readyState === "loading") {
    globalThis.document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
}

bootstrapInFirefox();
