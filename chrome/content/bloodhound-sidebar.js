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
    id === "notification-popup" ||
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

    renderTabList(
      tabs = [],
      { activeKey = "", onSelect, onClose, onNewTab } = {}
    ) {
      const container = el("bloodhound-tab-list");
      const doc = getDoc();
      if (!container || !doc?.createElement) {
        return;
      }
      const rows = tabs.map((tab) => {
        const row = doc.createElement("div");
        row.className = "bloodhound-tab-row";
        row.setAttribute?.("role", "listitem");
        row.setAttribute?.("data-tab-key", tab.key ?? "");
        const isActive = Boolean(activeKey && tab.key === activeKey);
        row.setAttribute?.("data-active", String(isActive));
        row.setAttribute?.("data-audible", String(Boolean(tab.audible)));
        row.setAttribute?.("data-discarded", String(Boolean(tab.discarded)));

        const selectBtn = doc.createElement("button");
        selectBtn.className = "bloodhound-tab-item";
        selectBtn.setAttribute?.("type", "button");
        selectBtn.setAttribute?.("data-tab-key", tab.key ?? "");
        selectBtn.setAttribute?.("title", tab.title || tab.url || "");
        if (isActive) {
          selectBtn.setAttribute?.("aria-current", "true");
        }
        const label = tab.title || tab.url || tab.key || "Untitled";
        const badges = [];
        if (tab.audible) {
          badges.push("♪");
        }
        if (tab.discarded) {
          badges.push("zzz");
        }
        selectBtn.textContent = badges.length > 0 ? `${label} [${badges.join(" ")}]` : label;
        selectBtn.addEventListener?.("click", () => onSelect?.(tab));
        row.appendChild(selectBtn);

        if (typeof onClose === "function") {
          const closeBtn = doc.createElement("button");
          closeBtn.className = "bloodhound-tab-close";
          closeBtn.setAttribute?.("type", "button");
          closeBtn.setAttribute?.("aria-label", `Close ${label}`);
          closeBtn.textContent = "×";
          closeBtn.addEventListener?.("click", () => onClose(tab));
          row.appendChild(closeBtn);
        }
        return row;
      });

      if (typeof onNewTab === "function") {
        const newTabBtn = doc.createElement("button");
        newTabBtn.className = "bloodhound-new-tab-button";
        newTabBtn.setAttribute?.("type", "button");
        newTabBtn.textContent = "+ New Tab";
        newTabBtn.addEventListener?.("click", () => onNewTab());
        rows.push(newTabBtn);
      }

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

export function isExtensionToolbarWidget(node) {
  if (!node) {
    return false;
  }
  if (typeof node.nodeType === "number" && node.nodeType !== 1) {
    return false;
  }
  const id = String(node.id ?? "");
  return (
    id.endsWith("-browser-action") ||
    Boolean(node.classList?.contains?.("webextension-browser-action")) ||
    Boolean(node.hasAttribute?.("data-extensionid")) ||
    node.getAttribute?.("widget-type") === "extension"
  );
}

function moveExtensionWidgets(source, extSlot) {
  if (!source || !extSlot) {
    return 0;
  }
  let moved = 0;
  const children = Array.from(source.children ?? []);
  for (const child of children) {
    if (child.parentNode !== extSlot && isExtensionToolbarWidget(child)) {
      extSlot.appendChild(child);
      moved += 1;
    }
  }
  return moved;
}

export function mountSingleToolbarSlots(doc) {
  if (!doc?.getElementById) {
    return;
  }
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
  if (extSlot) {
    moveExtensionWidgets(doc.getElementById("nav-bar-customization-target"), extSlot);
  }
}

export function observeExtensionToolbarWidgets(doc, { MutationObserverImpl } = {}) {
  const Observer = MutationObserverImpl ?? globalThis.MutationObserver ?? null;
  const extSlot = doc?.getElementById?.("bloodhound-extensions-slot");
  const navTarget = doc?.getElementById?.("nav-bar-customization-target");
  if (!Observer || !extSlot || !navTarget) {
    return () => {};
  }
  const observer = new Observer((mutations) => {
    for (const mutation of mutations ?? []) {
      for (const node of mutation.addedNodes ?? []) {
        if (node.parentNode !== extSlot && isExtensionToolbarWidget(node)) {
          extSlot.appendChild(node);
        }
      }
    }
  });
  observer.observe(navTarget, { childList: true });
  return () => observer.disconnect();
}

export function wireWindowLifecycle({
  gBrowser,
  window: win,
  windowId,
  workspaces,
  splitView,
  bridge,
  onRender = () => {},
  saveDebounceMs = 500,
  setTimeoutFn = (fn, ms) => globalThis.setTimeout?.(fn, ms),
  clearTimeoutFn = (id) => globalThis.clearTimeout?.(id),
}) {
  let saveTimer = null;
  const cleanups = [];

  const listen = (target, type, fn) => {
    if (!target?.addEventListener) {
      return;
    }
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener?.(type, fn));
  };

  const flushSave = () => {
    if (saveTimer !== null) {
      clearTimeoutFn(saveTimer);
      saveTimer = null;
    }
    if (bridge?.isReady) {
      bridge.saveState();
    }
  };

  const scheduleSave = () => {
    if (!bridge?.isReady) {
      return;
    }
    if (saveTimer !== null) {
      clearTimeoutFn(saveTimer);
    }
    saveTimer = setTimeoutFn(() => {
      saveTimer = null;
      if (bridge?.isReady) {
        bridge.saveState();
      }
    }, saveDebounceMs);
  };

  const tabContainer = gBrowser?.tabContainer ?? null;

  const handleSyncEvent = (evt) => {
    const tab = evt?.target ?? null;
    if (tab) {
      workspaces?.syncTab?.(tab, windowId);
    }
    onRender();
    scheduleSave();
  };

  listen(tabContainer, "TabOpen", handleSyncEvent);
  listen(tabContainer, "TabAttrModified", handleSyncEvent);
  listen(tabContainer, "TabPinned", handleSyncEvent);
  listen(tabContainer, "TabUnpinned", handleSyncEvent);

  listen(tabContainer, "TabClose", (evt) => {
    const tab = evt?.target ?? null;
    const key = tab ? workspaces?.getTabKey?.(tab) : "";
    if (tab) {
      workspaces?.handleTabClose?.(tab);
    }
    if (key && splitView?.getState?.().panes?.includes(key)) {
      splitView.removePane(key);
    }
    onRender();
    scheduleSave();
  });

  listen(tabContainer, "TabSelect", (evt) => {
    const tab = evt?.target ?? gBrowser?.selectedTab ?? null;
    if (tab) {
      workspaces?.syncTab?.(tab, windowId);
    }
    const splitState = splitView?.getState?.();
    if (splitState && splitState.panes.length >= 2) {
      const selectedKey = tab ? workspaces?.getTabKey?.(tab) : "";
      if (!selectedKey || !splitState.panes.includes(selectedKey)) {
        splitView.dissolve();
      } else {
        splitView.focusPane(selectedKey);
      }
    }
    onRender();
    scheduleSave();
  });

  listen(win, "SSWindowStateReady", () => {
    workspaces?.reconcileContainers?.();
    workspaces?.reconcileWindowTabs?.(windowId, gBrowser);
    onRender();
    scheduleSave();
  });

  return {
    scheduleSave,
    flushSave,
    dispose() {
      if (saveTimer !== null) {
        clearTimeoutFn(saveTimer);
        saveTimer = null;
      }
      for (const fn of cleanups) {
        fn();
      }
      cleanups.length = 0;
    },
  };
}

async function runLiveSelfTest(mode, ctx) {
  const { bridge, workspaces, splitView, suspender, windowId, gBrowser, doc, win, renderSidebarSections } = ctx;
  const failures = [];
  const check = (name, cond, detail = "") => {
    if (cond) {
      logBloodhound("info", `[SELF_TEST] PASS: ${name}${detail ? ` (${detail})` : ""}`);
    } else {
      failures.push(`${name}: ${detail}`);
      logBloodhound("error", `[SELF_TEST] FAIL: ${name}${detail ? ` (${detail})` : ""}`);
    }
  };
  const tick = () => new Promise((r) => win.setTimeout(r, 120));

  try {
    if (mode === "verify-reload") {
      const wsList = bridge.listWorkspaces();
      check("reload-bridge-ready", bridge.isReady, `wsCount=${wsList.length}`);
      check(
        "reload-persistence",
        wsList.some((w) => w.name === "Work"),
        JSON.stringify(wsList.map((w) => w.name))
      );
    } else {
      check("bridge-abi-v1", bridge.isReady, "BloodhoundBridge.isReady");

      // 1. Policies verification
      const activePolicies = globalThis.Services?.policies?.getActivePolicies?.() ?? {};
      const pocketPrefOff =
        globalThis.Services?.prefs?.getBoolPref?.("extensions.pocket.enabled", true) === false;
      check(
        "policies-hardening",
        activePolicies.DisableTelemetry === true &&
          activePolicies.DisableFirefoxStudies === true &&
          (activePolicies.DisablePocket === true || pocketPrefOff) &&
          activePolicies.FirefoxHome?.Pocket === false &&
          activePolicies.FirefoxHome?.SponsoredTopSites === false &&
          activePolicies.GenerativeAI?.Enabled === false &&
          activePolicies.DisableFirefoxAccounts !== true,
        `telemetry=${activePolicies.DisableTelemetry} pocketPolicy=${activePolicies.DisablePocket} pocketPrefOff=${pocketPrefOff} homePocket=${activePolicies.FirefoxHome?.Pocket} sponsored=${activePolicies.FirefoxHome?.SponsoredTopSites} genai=${activePolicies.GenerativeAI?.Enabled} fxaDisabled=${activePolicies.DisableFirefoxAccounts}`
      );

      // 2. Live tab lifecycle events + search
      const triggerURI = globalThis.Services.io.newURI("about:blank");
      const openTab = () =>
        gBrowser.addTab("about:blank", {
          triggeringPrincipal: globalThis.Services.scriptSecurityManager.getSystemPrincipal(),
          userContextId: 0,
        });
      const lifeTab = openTab();
      await tick();
      lifeTab.label = "BloodhoundLifeProbe";
      const lifeEvt = new win.CustomEvent("TabAttrModified", { bubbles: true });
      lifeTab.dispatchEvent(lifeEvt);
      await tick();
      const lifeKey = workspaces.getTabKey(lifeTab);
      const foundOpen = bridge.search("BloodhoundLifeProbe", 10).some((r) => r.id_or_key === lifeKey);
      check("lifecycle-tab-open-attr", Boolean(lifeKey) && foundOpen, `key=${lifeKey}`);
      gBrowser.removeTab(lifeTab);
      const rowRemovedImmediately = !doc.querySelector(
        `#bloodhound-tab-list .bloodhound-tab-row[data-tab-key="${lifeKey}"]`
      );
      await tick();
      const stillThere = bridge.search("BloodhoundLifeProbe", 10).some((r) => r.id_or_key === lifeKey);
      check(
        "lifecycle-tab-close",
        rowRemovedImmediately && !stillThere,
        `removed=${lifeKey} immediateDomGone=${rowRemovedImmediately}`
      );

      // 3. Container-backed workspace creation + #bloodhound-tab-list render
      const workWs = workspaces.createWorkspace({ name: "Work", icon: "briefcase", color: "orange" });
      check("workspace-create-container", workWs.ok && workWs.userContextId > 0, `id=${workWs.id} cid=${workWs.userContextId}`);
      workspaces.switchWorkspace(windowId, workWs.id, gBrowser);
      const workTab = workspaces.openTabInActiveWorkspace(windowId, "about:blank", gBrowser, {
        triggeringPrincipal: globalThis.Services.scriptSecurityManager.getSystemPrincipal(),
      });
      await tick();
      workTab.label = "WorkTab";
      renderSidebarSections(workWs.id);
      const tabRows = doc.querySelectorAll("#bloodhound-tab-list .bloodhound-tab-row");
      check("sidebar-tab-list-renders", tabRows.length >= 1, `rows=${tabRows.length}`);

      // 4. Split View (2 panes visible side-by-side, divider visible, 5th pane rejected, non-split TabSelect dissolves)
      const openWorkTab = () =>
        workspaces.openTabInActiveWorkspace(windowId, "about:blank", gBrowser, {
          triggeringPrincipal: globalThis.Services.scriptSecurityManager.getSystemPrincipal(),
        });
      const splitTabs = [openWorkTab(), openWorkTab(), openWorkTab(), openWorkTab(), openWorkTab()];
      await tick();
      const splitKeys = splitTabs.map((t) => workspaces.ensureTabKey(t));
      const createRes = splitView.createSplit(windowId, workWs.id, splitKeys.slice(0, 2));
      await tick();
      const tabpanels = doc.getElementById("tabbrowser-tabpanels");
      tabpanels?.getBoundingClientRect?.();
      const p0 = doc.getElementById(splitTabs[0].linkedPanel);
      const p1 = doc.getElementById(splitTabs[1].linkedPanel);
      const divider = tabpanels?.querySelector?.(".bloodhound-split-divider");
      const s0 = p0 ? win.getComputedStyle(p0) : null;
      const s1 = p1 ? win.getComputedStyle(p1) : null;
      const sd = divider ? win.getComputedStyle(divider) : null;
      const r0 = p0?.getBoundingClientRect?.();
      const r1 = p1?.getBoundingClientRect?.();
      const sub0 = s0?.getPropertyValue?.("-moz-subtree-hidden-only-visually") ?? "";
      const sub1 = s1?.getPropertyValue?.("-moz-subtree-hidden-only-visually") ?? "";
      const subd = sd?.getPropertyValue?.("-moz-subtree-hidden-only-visually") ?? "";
      const tpStyle = tabpanels ? win.getComputedStyle(tabpanels) : null;
      const tpRect = tabpanels?.getBoundingClientRect?.();
      const rd = divider?.getBoundingClientRect?.();
      check(
        "split-view-2-panes-visible",
        createRes.ok &&
          s0?.display === "flex" &&
          s1?.display === "flex" &&
          s0?.visibility === "visible" &&
          s1?.visibility === "visible" &&
          sd?.visibility === "visible" &&
          (sub0 === "0" || sub0 === "") &&
          (sub1 === "0" || sub1 === "") &&
          (subd === "0" || subd === "") &&
          (r0?.width ?? 0) > 0 &&
          (r1?.width ?? 0) > 0 &&
          (r0?.left ?? 0) !== (r1?.left ?? 0),
        `tp=${tpStyle?.display}/${tpStyle?.flexDirection}/pos=${tpStyle?.position}/w=${Math.round(tpRect?.width ?? 0)} p0=${s0?.display}/${s0?.visibility}/pos=${s0?.position}/x=${Math.round(r0?.left ?? -1)}/y=${Math.round(r0?.top ?? -1)}/w=${Math.round(r0?.width ?? 0)}/order=${s0?.order}/flex=${s0?.flex} p1=${s1?.display}/${s1?.visibility}/pos=${s1?.position}/x=${Math.round(r1?.left ?? -1)}/y=${Math.round(r1?.top ?? -1)}/w=${Math.round(r1?.width ?? 0)}/order=${s1?.order}/flex=${s1?.flex} div=${sd?.visibility}/pos=${sd?.position}/x=${Math.round(rd?.left ?? -1)}/y=${Math.round(rd?.top ?? -1)}/w=${Math.round(rd?.width ?? 0)}/par=${p0?.parentNode?.id}/${p1?.parentNode?.id}/${divider?.parentNode?.id}`
      );
      const add3 = splitView.addPane(splitKeys[2]);
      const add4 = splitView.addPane(splitKeys[3]);
      const add5 = splitView.addPane(splitKeys[4]);
      check("split-view-5th-pane-rejected", add3.ok && add4.ok && !add5.ok, `add5=${add5.error ?? add5.code}`);
      gBrowser.selectedTab = workTab;
      await tick();
      check(
        "split-view-dissolve-on-non-split-select",
        splitView.getState().panes.length === 0 && !tabpanels?.classList?.contains?.("bloodhound-split-active"),
        `panes=${splitView.getState().panes.length}`
      );

      // 5. Suspender live discard (idle tab discarded; active & pinned protected)
      const idleTab = openTab();
      const pinnedTab = openTab();
      gBrowser.pinTab(pinnedTab);
      await tick();
      const oldTs = Date.now() - 120000;
      const idleKey = workspaces.ensureTabKey(idleTab);
      const pinnedKey = workspaces.ensureTabKey(pinnedTab);
      const idleUp = bridge.upsertTab({
        windowId,
        workspaceId: workWs.id,
        userContextId: 0,
        key: idleKey,
        title: "IdleProbe",
        url: triggerURI.spec,
        nowMs: oldTs,
        flags: {},
      });
      bridge.upsertTab({
        windowId,
        workspaceId: workWs.id,
        userContextId: 0,
        key: pinnedKey,
        title: "PinnedProbe",
        url: triggerURI.spec,
        nowMs: oldTs,
        flags: { pinned: true },
      });
      const prefs = globalThis.Services.prefs;
      const prevNormal = prefs.getIntPref("bloodhound.suspender.normalIdleMs", 1800000);
      const prevWarn = prefs.getIntPref("bloodhound.suspender.warnIdleMs", 300000);
      const prevCrit = prefs.getIntPref("bloodhound.suspender.criticalIdleMs", 60000);
      prefs.setIntPref("bloodhound.suspender.normalIdleMs", 15000);
      prefs.setIntPref("bloodhound.suspender.warnIdleMs", 15000);
      prefs.setIntPref("bloodhound.suspender.criticalIdleMs", 15000);
      const pollNow = Date.now();
      const pollRes = suspender.pollOnce(pollNow);
      const thr = suspender.getThresholds();
      prefs.setIntPref("bloodhound.suspender.normalIdleMs", prevNormal);
      prefs.setIntPref("bloodhound.suspender.warnIdleMs", prevWarn);
      prefs.setIntPref("bloodhound.suspender.criticalIdleMs", prevCrit);
      check(
        "suspender-discards-idle-only",
        pollRes.discarded.includes(idleKey) && !pollRes.discarded.includes(pinnedKey),
        `up=${JSON.stringify(idleUp)} thr=${JSON.stringify(thr)} discarded=${JSON.stringify(pollRes.discarded)} skipped=${JSON.stringify(pollRes.skipped)}`
      );

      // Save state for verify-reload
      const saved = bridge.saveState();
      check("state-saved", saved.ok, `code=${saved.code}`);
    }
  } catch (err) {
    failures.push(`exception: ${err?.message ?? String(err)}`);
    logBloodhound("error", `[SELF_TEST] EXCEPTION: ${err?.message ?? String(err)}`);
  }

  if (failures.length === 0) {
    logBloodhound("info", `[SELF_TEST] ALL_PASSED mode=${mode}`);
  } else {
    logBloodhound("error", `[SELF_TEST] FAILED=${failures.length} mode=${mode}`);
  }
  try {
    globalThis.Services?.startup?.quit?.(globalThis.Ci.nsIAppStartup.eForceQuit);
  } catch {
    // Ignore quit errors.
  }
}

export function collectSidebarSections(
  tabs = [],
  activeWsId,
  { getTabKey, getWorkspaceForContainer }
) {
  const essentials = [];
  const pinned = [];
  const regularTabs = [];
  for (const tab of tabs) {
    if (!tab || tab.closing) {
      continue;
    }
    const key = getTabKey(tab);
    if (!key) {
      continue;
    }
    const entry = {
      key,
      title: tab.label ?? "",
      url: tab.linkedBrowser?.currentURI?.spec ?? "",
      audible: Boolean(tab.soundPlaying || tab.hasAttribute?.("soundplaying")),
      discarded: Boolean(tab.hasAttribute?.("discarded")),
      tab,
    };
    const isEssential = Boolean(
      tab.essential ||
        tab.hasAttribute?.("bloodhound-essential") ||
        tab.getAttribute?.("data-bloodhound-essential") === "true"
    );
    if (isEssential) {
      essentials.push(entry);
    } else {
      const cid = Number(tab.getAttribute?.("usercontextid") ?? tab.userContextId ?? 0);
      if (getWorkspaceForContainer(cid) === activeWsId) {
        if (tab.pinned) {
          pinned.push(entry);
        } else {
          regularTabs.push(entry);
        }
      }
    }
  }
  return { essentials, pinned, regularTabs };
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
        document: globalThis.document,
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
        gBrowser: globalThis.gBrowser,
        findTabByKey: (key) => workspaces.findTabByKey(globalThis.gBrowser, key),
      });

      const renderSidebarSections = (activeWsId) => {
        const activeId = activeWsId ?? workspaces.getActiveWorkspaceId(windowId);
        const tabs = globalThis.gBrowser?.tabs ?? [];
        const activeTab = globalThis.gBrowser?.selectedTab ?? null;
        const activeKey = activeTab && !activeTab.closing ? workspaces.getTabKey(activeTab) : "";
        const { essentials, pinned, regularTabs } = collectSidebarSections(tabs, activeId, {
          getTabKey: (tab) => workspaces.getTabKey(tab),
          getWorkspaceForContainer: (cid) => workspaces.getWorkspaceForContainer(cid),
        });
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
        controller.renderTabList(regularTabs, {
          activeKey,
          onSelect: (item) => {
            if (item.tab) {
              globalThis.gBrowser.selectedTab = item.tab;
            }
          },
          onClose: (item) => {
            if (item.tab) {
              globalThis.gBrowser.removeTab?.(item.tab);
            }
          },
          onNewTab: () => {
            const created = workspaces.openTabInActiveWorkspace(
              windowId,
              "about:newtab",
              globalThis.gBrowser,
              {
                triggeringPrincipal:
                  globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.(),
              }
            );
            if (created) {
              renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
            }
          },
        });
        controller.renderWorkspaces(activeId);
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
      const stopExtObserver = observeExtensionToolbarWidgets(globalThis.document);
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
      const lifecycle = wireWindowLifecycle({
        gBrowser: globalThis.gBrowser,
        window: globalThis.window,
        windowId,
        workspaces,
        splitView,
        bridge: BloodhoundBridge,
        onRender: () => renderSidebarSections(workspaces.getActiveWorkspaceId(windowId)),
        setTimeoutFn: (fn, ms) => globalThis.window.setTimeout(fn, ms),
        clearTimeoutFn: (id) => globalThis.window.clearTimeout(id),
      });
      suspender.start();
      logBloodhound("info", "bootstrap complete");

      globalThis.BloodhoundUI = {
        bridge: BloodhoundBridge,
        workspaces,
        splitView,
        suspender,
        controller,
        lifecycle,
      };

      globalThis.window?.addEventListener?.(
        "unload",
        () => {
          stopExtObserver();
          lifecycle.dispose();
          suspender.stop();
          controller.destroy();
        },
        { once: true }
      );

      const selfTestMode = globalThis.Services?.env?.get?.("BLOODHOUND_SELF_TEST") ?? "";
      if (selfTestMode === "1" || selfTestMode === "verify-reload") {
        globalThis.window.setTimeout(() => {
          runLiveSelfTest(selfTestMode, {
            bridge: BloodhoundBridge,
            workspaces,
            splitView,
            suspender,
            windowId,
            gBrowser: globalThis.gBrowser,
            doc: globalThis.document,
            win: globalThis.window,
            renderSidebarSections,
          });
        }, 500);
      }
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
