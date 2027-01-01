// Thin single-toolbar sidebar controller (expanded / collapsed / compact auto-hide),
// Essentials grid, workspace switcher, and Cmd+K instant Blood fuzzy quick-switcher.

export const SIDEBAR_COMPACT_PREF = "bloodhound.sidebar.compactMode";

const SEARCH_LIMIT = 20;
let quitObserverRegistered = false;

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

    renderPinnedTabs(pinnedTabs = [], { onSelect, onUnpin } = {}) {
      const container = el("bloodhound-pinned-tabs");
      const doc = getDoc();
      if (!container || !doc?.createElement) {
        return;
      }
      const rows = pinnedTabs.map((tab) => {
        const row = doc.createElement("div");
        row.className = "bloodhound-pinned-tab-row";

        const selectBtn = doc.createElement("button");
        selectBtn.className = "bloodhound-pinned-tab-item";
        selectBtn.setAttribute?.("type", "button");
        selectBtn.setAttribute?.("data-tab-key", tab.key ?? "");
        selectBtn.setAttribute?.("title", tab.title || tab.url || "");
        selectBtn.textContent = tab.title || tab.url || tab.key || "";
        selectBtn.addEventListener?.("click", () => onSelect?.(tab));
        row.appendChild(selectBtn);

        if (typeof onUnpin === "function") {
          const unpinBtn = doc.createElement("button");
          unpinBtn.className = "bloodhound-pinned-tab-unpin";
          unpinBtn.setAttribute?.("type", "button");
          unpinBtn.setAttribute?.(
            "aria-label",
            `Unpin ${tab.title || tab.url || tab.key || "tab"}`
          );
          unpinBtn.textContent = "×";
          unpinBtn.addEventListener?.("click", () => onUnpin(tab));
          row.appendChild(unpinBtn);
        }

        return row;
      });
      if (typeof container.replaceChildren === "function") {
        container.replaceChildren(...rows);
      } else {
        for (const row of rows) {
          container.appendChild(row);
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
function logBloodhound(level, msg) {
  const line = `[Bloodhound] ${msg}`;
  try {
    if (level === "warn" || level === "error") {
      globalThis.console?.[level]?.(line);
    } else {
      globalThis.console?.info?.(line);
    }
  } catch {
    // Ignore console errors.
  }
  try {
    globalThis.Services?.console?.logStringMessage?.(line);
  } catch {
    // Ignore nsIConsoleService errors.
  }
  try {
    globalThis.dump?.(`${line}\n`);
  } catch {
    // Ignore dump errors when stdout is unavailable.
  }
}

function mountSingleToolbarSlots(doc) {
  const navSlot = doc.getElementById("bloodhound-nav-slot");
  if (navSlot) {
    for (const id of ["back-button", "forward-button", "stop-reload-button"]) {
      const node = doc.getElementById(id);
      if (node && node.parentNode !== navSlot) {
        navSlot.appendChild(node);
      }
    }
  }
  const urlbarSlot = doc.getElementById("bloodhound-urlbar-slot");
  const urlbarContainer = doc.getElementById("urlbar-container");
  if (urlbarSlot && urlbarContainer && urlbarContainer.parentNode !== urlbarSlot) {
    urlbarSlot.appendChild(urlbarContainer);
  }
  const extSlot = doc.getElementById("bloodhound-extensions-slot");
  const unifiedExtBtn = doc.getElementById("unified-extensions-button");
  if (extSlot && unifiedExtBtn && unifiedExtBtn.parentNode !== extSlot) {
    extSlot.appendChild(unifiedExtBtn);
  }
}

function bootstrapInFirefox() {
  if (
    typeof globalThis.ChromeUtils?.importESModule !== "function" ||
    !globalThis.document
  ) {
    return;
  }

  const start = () => {
    if (!globalThis.gBrowser) {
      logBloodhound("warn", "gBrowser unavailable; skipping bootstrap");
      return;
    }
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
        const initRes = BloodhoundBridge.init();
        if (initRes.ok) {
          logBloodhound("info", "BloodhoundBridge initialized with ABI v1");
        } else {
          logBloodhound("warn", `BloodhoundBridge degraded: ${initRes.degradedReason}`);
        }
      }

      if (!quitObserverRegistered && globalThis.Services?.obs?.addObserver) {
        const quitObserver = {
          observe(_subject, topic) {
            if (topic === "quit-application-granted") {
              try {
                BloodhoundBridge.saveState();
              } finally {
                BloodhoundBridge.shutdown();
                try {
                  globalThis.Services.obs.removeObserver(quitObserver, topic);
                } catch {
                  // Ignore removal errors during final shutdown.
                }
                quitObserverRegistered = false;
              }
            }
          },
        };
        globalThis.Services.obs.addObserver(quitObserver, "quit-application-granted");
        quitObserverRegistered = true;
      }

      const windowId =
        globalThis.window?.windowUtils?.outerWindowID ??
        globalThis.window?.docShell?.outerWindowID ??
        1;
      const workspaces = createBloodhoundWorkspaces({ bridge: BloodhoundBridge });
      const splitView = createBloodhoundSplitView({
        bridge: BloodhoundBridge,
        getPaneElement: (key) => {
          const tab = workspaces.findTabByKey(globalThis.gBrowser, key);
          return tab?.linkedPanel
            ? globalThis.document.getElementById(tab.linkedPanel)
            : null;
        },
        getFocusElement: (key) =>
          workspaces.findTabByKey(globalThis.gBrowser, key)?.linkedBrowser ?? null,
      });
      const suspender = createBloodhoundSuspender({
        bridge: BloodhoundBridge,
        findTabByKey: (key) => workspaces.findTabByKey(globalThis.gBrowser, key),
      });

      const isEssentialTab = (tab) =>
        Boolean(
          tab?.essential ||
            tab?.hasAttribute?.("bloodhound-essential") ||
            tab?.getAttribute?.("data-bloodhound-essential") === "true"
        );

      const renderSidebarSections = (activeWsId) => {
        const tabs = globalThis.gBrowser?.tabs ?? [];
        const essentials = [];
        const pinned = [];
        for (const tab of tabs) {
          const key = workspaces.getTabKey(tab);
          if (!key) {
            continue;
          }
          const entry = {
            key,
            title: tab.label ?? "",
            url: tab.linkedBrowser?.currentURI?.spec ?? "",
            tab,
          };
          if (isEssentialTab(tab)) {
            essentials.push(entry);
          } else if (tab.pinned) {
            const cid = Number(tab.getAttribute?.("usercontextid") ?? tab.userContextId ?? 0);
            if (workspaces.getWorkspaceForContainer(cid) === activeWsId) {
              pinned.push(entry);
            }
          }
        }
        controller.renderEssentials(essentials);
        controller.renderPinnedTabs(pinned, {
          onSelect: (item) => {
            if (item.tab) {
              globalThis.gBrowser.selectedTab = item.tab;
            }
          },
          onUnpin: (item) => {
            if (item.tab) {
              globalThis.gBrowser.unpinTab?.(item.tab);
              workspaces.syncTab(item.tab, windowId);
              renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
            }
          },
        });
        controller.renderWorkspaces(activeWsId);
      };

      const controller = createSidebarController({
        bridge: BloodhoundBridge,
        onSwitchWorkspace: (id) => {
          workspaces.switchWorkspace(windowId, id, globalThis.gBrowser);
          renderSidebarSections(id);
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
            renderSidebarSections(wsId);
            return;
          }
          const tab = workspaces.findTabByKey(globalThis.gBrowser, item.id_or_key);
          if (tab) {
            globalThis.gBrowser.selectedTab = tab;
          }
        },
      });

      mountSingleToolbarSlots(globalThis.document);
      workspaces.reconcileContainers();
      workspaces.reconcileWindowTabs(windowId, globalThis.gBrowser);
      const saveRes = BloodhoundBridge.saveState();
      if (saveRes.ok) {
        logBloodhound("info", "bloodhound-state.bin saved");
      } else {
        logBloodhound("warn", `bloodhound-state.bin save failed: ${saveRes.code}`);
      }
      controller.init();
      renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
      suspender.start();
      logBloodhound("info", "bootstrap complete");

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
    } catch (err) {
      logBloodhound("error", `bootstrap failed: ${err?.message ?? String(err)}`);
    }
  };

  if (globalThis.gBrowser && globalThis.document.readyState !== "loading") {
    start();
  } else if (globalThis.window?.addEventListener) {
    globalThis.window.addEventListener("load", start, { once: true });
  } else {
    globalThis.document.addEventListener("DOMContentLoaded", start, { once: true });
  }
}

bootstrapInFirefox();
