// Thin single-toolbar sidebar controller (expanded / collapsed / compact auto-hide),
// Essentials grid, workspace switcher, and Cmd+K instant Blood fuzzy quick-switcher.

export const SIDEBAR_COMPACT_PREF = "bloodhound.sidebar.compactMode";
export const SIDEBAR_COLLAPSED_PREF = "bloodhound.sidebar.collapsedMode";
export const BLOODHOUND_TAB_MIME = "application/x-bloodhound-tab-key";

export function isMacOSPlatform(deps = {}) {
  const os = deps.os ?? globalThis.Services?.appinfo?.OS ?? "";
  if (os) {
    return os === "Darwin";
  }
  const navPlatform = deps.platform ?? globalThis.navigator?.platform ?? "";
  if (navPlatform) {
    return /mac/i.test(navPlatform);
  }
  return true;
}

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

function defaultSetBoolPref(name, value) {
  const prefs = globalThis.Services?.prefs;
  if (!prefs?.setBoolPref) {
    return;
  }
  try {
    prefs.setBoolPref(name, Boolean(value));
  } catch {
    // Ignore preference write errors.
  }
}

const EXTENSION_POPUP_IDS = new Set([
  "customizationui-widget-panel",
  "widget-overflow",
  "unified-extensions-panel",
  "notification-popup",
]);

function isInsideExtensionPopup(node) {
  if (typeof node?.closest !== "function") {
    return false;
  }
  return Boolean(
    node.closest(
      "#customizationui-widget-panel, #widget-overflow, #unified-extensions-panel, #notification-popup"
    )
  );
}

function isExtensionPopupTarget(target) {
  if (!target) {
    return false;
  }
  const id = String(target.id ?? "");
  if (EXTENSION_POPUP_IDS.has(id)) {
    return true;
  }
  if (target.hasAttribute?.("data-extension-id")) {
    return true;
  }
  if (target.classList?.contains?.("webextension-popup-browser")) {
    return true;
  }
  return Boolean(
    target.classList?.contains?.("panel-viewstack") && isInsideExtensionPopup(target)
  );
}

function normalizePopupKey(popupId) {
  if (popupId === undefined || popupId === null || popupId === "") {
    return "__default__";
  }
  if (typeof popupId === "string") {
    return popupId;
  }
  return popupId.id || popupId;
}

export const BLOODHOUND_NEWTAB_URL = "chrome://bloodhound/content/bloodhound-newtab.html";

export const BLOODHOUND_ICON_DATA_URI =
  "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20512%20512%22%3E%3Cdefs%3E%3CclipPath%20id%3D%22c%22%3E%3Crect%20x%3D%2216%22%20y%3D%2216%22%20width%3D%22480%22%20height%3D%22480%22%20rx%3D%22112%22%20ry%3D%22112%22%2F%3E%3C%2FclipPath%3E%3C%2Fdefs%3E%3Cg%20clip-path%3D%22url(%23c)%22%3E%3Crect%20x%3D%2216%22%20y%3D%2216%22%20width%3D%22480%22%20height%3D%22480%22%20fill%3D%22%23D91F3E%22%2F%3E%3Cpath%20d%3D%22M0%20348L174%20218L114%20126L236%20176L314%20190L338%20224L434%20248Q446%20252%20440%20266L408%20308Q396%20322%20378%20322L262%20322L178%20512L0%20512Z%22%20fill%3D%22%230D0E12%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E";

export function promptBloodhoundText(title, message, defaultValue = "", deps = {}) {
  const promptSvc = deps.promptService ?? globalThis.Services?.prompt ?? null;
  const win = deps.window ?? globalThis.window ?? null;
  if (promptSvc && typeof promptSvc.prompt === "function") {
    const input = { value: String(defaultValue ?? "") };
    const accepted = promptSvc.prompt(win, title, message, input, null, {});
    return accepted ? String(input.value ?? "") : null;
  }
  if (typeof win?.prompt === "function") {
    return win.prompt(message, defaultValue);
  }
  return null;
}

export function resolveFaviconUrl(item) {
  if (!item) {
    return "";
  }
  const url = String(item.url || "").trim();
  const direct = String(item.icon || item.image || "").trim();
  if (
    url === "about:newtab" ||
    url === "about:home" ||
    url === BLOODHOUND_NEWTAB_URL ||
    direct.startsWith("chrome://branding/")
  ) {
    return BLOODHOUND_ICON_DATA_URI;
  }
  if (direct) {
    return direct;
  }
  if (/^https?:\/\//i.test(url)) {
    return `page-icon:${url}`;
  }
  return "";
}

function createTabFaviconElement(doc, item) {
  const makeFallback = () => {
    const fallback = doc.createElement("span");
    fallback.className = "bloodhound-tab-favicon-fallback";
    fallback.setAttribute?.("aria-hidden", "true");
    return fallback;
  };
  const src = resolveFaviconUrl(item);
  if (!src) {
    return makeFallback();
  }
  const img = doc.createElement("img");
  img.className = "bloodhound-tab-favicon";
  img.setAttribute?.("alt", "");
  img.setAttribute?.("aria-hidden", "true");
  img.addEventListener?.("error", () => {
    const parent = img.parentNode;
    if (parent) {
      parent.insertBefore(makeFallback(), img);
      parent.removeChild(img);
    }
  });
  img.setAttribute?.("src", src);
  img.src = src;
  return img;
}

function createEssentialIconElement(doc, item) {
  const monogramText = (item.title || item.url || "?").slice(0, 2);
  const makeMonogram = () => {
    const span = doc.createElement("span");
    span.className = "bloodhound-essential-monogram";
    span.textContent = monogramText;
    return span;
  };
  const src = resolveFaviconUrl(item);
  if (!src) {
    return makeMonogram();
  }
  const img = doc.createElement("img");
  img.className = "bloodhound-essential-favicon";
  img.setAttribute?.("alt", "");
  img.setAttribute?.("aria-hidden", "true");
  img.addEventListener?.("error", () => {
    const parent = img.parentNode;
    if (parent) {
      parent.insertBefore(makeMonogram(), img);
      parent.removeChild(img);
    }
  });
  img.setAttribute?.("src", src);
  img.src = src;
  return img;
}

export function resolveNavigationInput(raw, { getSearchUrl } = {}) {
  const value = String(raw ?? "").trim();
  if (!value) {
    return null;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    return value;
  }
  if (!/\s/.test(value) && (/^localhost(:\d+)?(\/|$)/i.test(value) || value.includes("."))) {
    return `https://${value}`;
  }
  if (typeof getSearchUrl === "function") {
    const custom = getSearchUrl(value);
    if (custom) {
      return custom;
    }
  }
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`;
}

export function createSidebarController(deps = {}) {
  const getDoc = () => deps.document ?? globalThis.document ?? null;
  const getWin = () => deps.window ?? globalThis.window ?? null;
  const isMac = typeof deps.isMac === "boolean" ? deps.isMac : isMacOSPlatform();
  const accelLabel = isMac ? "Cmd" : "Ctrl";
  const bridge = deps.bridge ?? null;
  const getBoolPref = deps.getBoolPref ?? defaultGetBoolPref;
  const setBoolPref = deps.setBoolPref ?? defaultSetBoolPref;
  const onActivateResult = deps.onActivateResult ?? (() => {});
  const onOpenUrl = deps.onOpenUrl ?? null;
  const onCheckUpdates = deps.onCheckUpdates ?? null;
  const getSearchUrl = deps.getSearchUrl ?? null;
  const onSwitchWorkspace = deps.onSwitchWorkspace ?? (() => {});
  const onCycleWorkspace = deps.onCycleWorkspace ?? null;
  const onCreateWorkspace = deps.onCreateWorkspace ?? null;
  const onCopyActiveUrl = deps.onCopyActiveUrl ?? null;
  const onTogglePinActiveTab = deps.onTogglePinActiveTab ?? null;
  const onSplitActive = deps.onSplitActive ?? null;
  const onToggleExtensionsPanel =
    deps.onToggleExtensionsPanel ?? ((evt) => globalThis.gUnifiedExtensions?.togglePanel?.(evt));
  const onOpenEssential = deps.onOpenEssential ?? (() => {});
  const onReorderTab = deps.onReorderTab ?? null;
  const onDropTabOnFolder = deps.onDropTabOnFolder ?? null;
  const onDropTabOnUngrouped = deps.onDropTabOnUngrouped ?? null;
  const onDropTabOnPinned = deps.onDropTabOnPinned ?? null;
  const onDropTabOnEssentials = deps.onDropTabOnEssentials ?? null;
  const onDropTabOnWorkspace = deps.onDropTabOnWorkspace ?? null;
  const compactHideDelayMs = deps.compactHideDelayMs ?? 220;
  const setTimeoutFn =
    deps.setTimeoutFn ?? ((fn, ms) => globalThis.setTimeout?.(fn, ms));
  const clearTimeoutFn =
    deps.clearTimeoutFn ?? ((id) => globalThis.clearTimeout?.(id));

  let mode = "expanded";
  let preferredNonCompactMode = "expanded";
  let revealed = false;
  let hideTimer = null;
  let toastTimer = null;
  let toastEl = null;
  let lastActiveWorkspaceId = null;
  const openPopups = new Set();
  let quickOpen = false;
  let quickMode = "switch";
  let results = [];
  let selectedIndex = 0;
  let cleanupFns = [];
  let draggingTabKey = "";
  let activeDragEl = null;
  const highlightedDropEls = new Set();
  let wiredDropContainers = new WeakSet();
  const containerDropHandlers = new Map([
    ["tab-list", onDropTabOnUngrouped],
    ["pinned", onDropTabOnPinned],
    ["essentials", onDropTabOnEssentials],
  ]);

  function getDraggedTabKey(evt) {
    const dt = evt?.dataTransfer;
    if (dt && typeof dt.getData === "function") {
      try {
        const mimeVal = dt.getData(BLOODHOUND_TAB_MIME);
        if (mimeVal) {
          return String(mimeVal);
        }
      } catch {
        // Some environments restrict getData during dragover.
      }
    }
    if (draggingTabKey) {
      return draggingTabKey;
    }
    if (dt && typeof dt.getData === "function") {
      try {
        const hasMimeType =
          !dt.types ||
          (Array.isArray(dt.types)
            ? dt.types.includes(BLOODHOUND_TAB_MIME)
            : typeof dt.types.contains === "function"
              ? dt.types.contains(BLOODHOUND_TAB_MIME)
              : false);
        if (hasMimeType) {
          const plainVal = dt.getData("text/plain");
          if (plainVal) {
            return String(plainVal);
          }
        }
      } catch {
        // Ignore restricted getData.
      }
    }
    return "";
  }

  function hasDraggedTab(evt) {
    if (draggingTabKey) {
      return true;
    }
    const dt = evt?.dataTransfer;
    if (!dt) {
      return false;
    }
    if (Array.isArray(dt.types) && dt.types.includes(BLOODHOUND_TAB_MIME)) {
      return true;
    }
    if (typeof dt.types?.contains === "function" && dt.types.contains(BLOODHOUND_TAB_MIME)) {
      return true;
    }
    return Boolean(getDraggedTabKey(evt));
  }

  function clearDropIndicators() {
    for (const node of highlightedDropEls) {
      node.removeAttribute?.("data-drop-position");
      node.removeAttribute?.("data-drop-target");
    }
    highlightedDropEls.clear();
  }

  function clearAllDragState() {
    clearDropIndicators();
    if (activeDragEl) {
      activeDragEl.removeAttribute?.("data-dragging");
      activeDragEl = null;
    }
    el("bloodhound-sidebar")?.removeAttribute?.("data-tab-dragging");
    draggingTabKey = "";
  }

  function setDropPositionIndicator(targetEl, position) {
    for (const node of [...highlightedDropEls]) {
      if (node !== targetEl) {
        node.removeAttribute?.("data-drop-position");
        node.removeAttribute?.("data-drop-target");
        highlightedDropEls.delete(node);
      }
    }
    targetEl.removeAttribute?.("data-drop-target");
    targetEl.setAttribute?.("data-drop-position", position);
    highlightedDropEls.add(targetEl);
  }

  function setDropTargetIndicator(targetEl) {
    for (const node of [...highlightedDropEls]) {
      if (node !== targetEl) {
        node.removeAttribute?.("data-drop-position");
        node.removeAttribute?.("data-drop-target");
        highlightedDropEls.delete(node);
      }
    }
    targetEl.removeAttribute?.("data-drop-position");
    targetEl.setAttribute?.("data-drop-target", "true");
    highlightedDropEls.add(targetEl);
  }

  function clearElementDropIndicator(targetEl) {
    targetEl.removeAttribute?.("data-drop-position");
    targetEl.removeAttribute?.("data-drop-target");
    highlightedDropEls.delete(targetEl);
  }

  function setMoveDropEffect(evt) {
    if (evt?.dataTransfer) {
      try {
        evt.dataTransfer.dropEffect = "move";
      } catch {
        // Ignore read-only dropEffect in mock events.
      }
    }
  }

  function computeRowDropPosition(row, evt) {
    const rect = row.getBoundingClientRect?.();
    if (
      rect &&
      typeof evt?.clientY === "number" &&
      Number.isFinite(evt.clientY) &&
      Number.isFinite(rect.top) &&
      Number.isFinite(rect.height)
    ) {
      return evt.clientY < rect.top + rect.height / 2 ? "before" : "after";
    }
    const existing = row.getAttribute?.("data-drop-position");
    if (existing === "before" || existing === "after") {
      return existing;
    }
    return "after";
  }

  function attachDragSource(element, key) {
    if (!element || !key) {
      return;
    }
    element.setAttribute?.("draggable", "true");
    element.draggable = true;
    element.addEventListener?.("dragstart", (evt) => {
      draggingTabKey = String(key);
      if (activeDragEl && activeDragEl !== element) {
        activeDragEl.removeAttribute?.("data-dragging");
      }
      activeDragEl = element;
      element.setAttribute?.("data-dragging", "true");
      el("bloodhound-sidebar")?.setAttribute?.("data-tab-dragging", "true");
      const dt = evt?.dataTransfer;
      if (dt) {
        try {
          dt.effectAllowed = "move";
        } catch {
          // Ignore read-only effectAllowed in mock events.
        }
        if (typeof dt.setData === "function") {
          dt.setData(BLOODHOUND_TAB_MIME, String(key));
          dt.setData("text/plain", String(key));
        }
      }
    });
    element.addEventListener?.("dragend", () => {
      clearAllDragState();
    });
  }

  function attachRowDropTarget(row, targetKey, targetFolderId, handler) {
    if (!row || !targetKey) {
      return;
    }
    row.addEventListener?.("dragover", (evt) => {
      if (!hasDraggedTab(evt)) {
        return;
      }
      const sourceKey = getDraggedTabKey(evt);
      if (sourceKey && sourceKey === targetKey) {
        return;
      }
      evt.preventDefault?.();
      evt.stopPropagation?.();
      setMoveDropEffect(evt);
      setDropPositionIndicator(row, computeRowDropPosition(row, evt));
    });
    row.addEventListener?.("dragleave", (evt) => {
      const related = evt?.relatedTarget ?? null;
      if (related && typeof row.contains === "function" && row.contains(related)) {
        return;
      }
      clearElementDropIndicator(row);
    });
    row.addEventListener?.("drop", (evt) => {
      const sourceKey = getDraggedTabKey(evt);
      if (!sourceKey) {
        return;
      }
      evt.preventDefault?.();
      evt.stopPropagation?.();
      const position = computeRowDropPosition(row, evt);
      clearAllDragState();
      if (sourceKey !== targetKey) {
        handler?.(sourceKey, targetKey, position, targetFolderId);
      }
    });
  }

  function attachSimpleDropTarget(element, onDropKey) {
    if (!element) {
      return;
    }
    element.addEventListener?.("dragover", (evt) => {
      if (!hasDraggedTab(evt)) {
        return;
      }
      evt.preventDefault?.();
      evt.stopPropagation?.();
      setMoveDropEffect(evt);
      setDropTargetIndicator(element);
    });
    element.addEventListener?.("dragleave", (evt) => {
      const related = evt?.relatedTarget ?? null;
      if (related && typeof element.contains === "function" && element.contains(related)) {
        return;
      }
      clearElementDropIndicator(element);
    });
    element.addEventListener?.("drop", (evt) => {
      const sourceKey = getDraggedTabKey(evt);
      if (!sourceKey) {
        return;
      }
      evt.preventDefault?.();
      evt.stopPropagation?.();
      clearAllDragState();
      onDropKey?.(sourceKey);
    });
  }

  function ensureContainerDropZone(container, slotKey, handler) {
    if (handler !== undefined) {
      containerDropHandlers.set(slotKey, handler);
    }
    if (!container || wiredDropContainers.has(container)) {
      return;
    }
    wiredDropContainers.add(container);
    listen(container, "dragover", (evt) => {
      if (!hasDraggedTab(evt)) {
        return;
      }
      evt.preventDefault?.();
      setMoveDropEffect(evt);
      setDropTargetIndicator(container);
    });
    listen(container, "dragleave", (evt) => {
      const related = evt?.relatedTarget ?? null;
      if (related && typeof container.contains === "function" && container.contains(related)) {
        return;
      }
      clearElementDropIndicator(container);
    });
    listen(container, "drop", (evt) => {
      const sourceKey = getDraggedTabKey(evt);
      if (!sourceKey) {
        return;
      }
      evt.preventDefault?.();
      clearAllDragState();
      containerDropHandlers.get(slotKey)?.(sourceKey);
    });
  }

  function cancelPendingHide() {
    if (hideTimer !== null) {
      clearTimeoutFn(hideTimer);
      hideTimer = null;
    }
  }

  function cancelPendingToast() {
    if (toastTimer !== null) {
      clearTimeoutFn(toastTimer);
      toastTimer = null;
    }
  }

  function ensureToastElement() {
    const existing = el("bloodhound-toast") ?? toastEl;
    if (existing) {
      toastEl = existing;
      return existing;
    }
    const sidebar = el("bloodhound-sidebar");
    const doc = getDoc();
    if (!sidebar || !doc?.createElement) {
      return null;
    }
    const toast = doc.createElement("div");
    toast.id = "bloodhound-toast";
    toast.setAttribute?.("id", "bloodhound-toast");
    toast.setAttribute?.("role", "status");
    toast.setAttribute?.("aria-live", "polite");
    toast.hidden = true;
    toast.setAttribute?.("hidden", "");
    const ws = el("bloodhound-workspace-switcher");
    if (ws && typeof sidebar.insertBefore === "function") {
      sidebar.insertBefore(toast, ws);
    } else {
      sidebar.appendChild?.(toast);
    }
    toastEl = toast;
    return toast;
  }

  function safeListWorkspaces() {
    if (typeof bridge?.listWorkspaces !== "function") {
      return [];
    }
    try {
      const list = bridge.listWorkspaces();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function exitCompactMode() {
    const restoreCollapsed = getBoolPref(
      SIDEBAR_COLLAPSED_PREF,
      preferredNonCompactMode === "collapsed"
    );
    controller.setMode(restoreCollapsed ? "collapsed" : "expanded");
  }

  function scheduleCompactHide() {
    if (mode !== "compact" || openPopups.size > 0 || !revealed) {
      return;
    }
    cancelPendingHide();
    hideTimer = setTimeoutFn(() => {
      hideTimer = null;
      if (mode === "compact" && openPopups.size === 0) {
        controller.setRevealed(false);
      }
    }, compactHideDelayMs);
  }

  function getSidebarRevealWidth() {
    const sidebar = el("bloodhound-sidebar");
    const offsetWidth = Number(sidebar?.offsetWidth ?? 0);
    if (Number.isFinite(offsetWidth) && offsetWidth > 0) {
      return offsetWidth;
    }
    const rectWidth = Number(sidebar?.getBoundingClientRect?.()?.width ?? 0);
    if (Number.isFinite(rectWidth) && rectWidth > 0) {
      return rectWidth;
    }
    return 240;
  }

  function isPointerInNativeWindowControls(evt) {
    const x = evt?.clientX;
    const y = evt?.clientY;
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return false;
    }
    const revealWidth = getSidebarRevealWidth();
    const header = el("bloodhound-window-controls");
    const headerRect = header?.getBoundingClientRect?.();
    const headerBottom =
      headerRect && Number.isFinite(headerRect.bottom) && headerRect.bottom > 0
        ? Math.max(headerRect.bottom + 4, 48)
        : 56;
    return x > 2 && x < revealWidth - 2 && y > 2 && y <= headerBottom;
  }

  function listen(target, type, fn, options) {
    if (!target?.addEventListener) {
      return;
    }
    target.addEventListener(type, fn, options);
    cleanupFns.push(() => target.removeEventListener?.(type, fn, options));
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
    sidebar.setAttribute?.("data-popup-open", String(openPopups.size > 0));
    const compactBtn = el("bloodhound-compact-toggle");
    if (compactBtn) {
      const isCompact = mode === "compact";
      compactBtn.setAttribute?.("aria-pressed", String(isCompact));
      compactBtn.setAttribute?.(
        "title",
        isCompact ? `Expand sidebar (${accelLabel}+Alt+S)` : `Compact mode (${accelLabel}+Alt+S)`
      );
      compactBtn.textContent = isCompact ? "◨" : "◧";
    }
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

  function isBlankNewTabResult(item) {
    if (!item || item.kind !== "tab") {
      return false;
    }
    const url = String(item.subtitle || "").trim();
    return (
      url === "" ||
      url === "about:newtab" ||
      url === "about:blank" ||
      url === BLOODHOUND_NEWTAB_URL
    );
  }

  function refreshSearch() {
    const input = el("bloodhound-quick-switcher-input");
    const query = input?.value ?? "";
    const normalized = query.trim().toLowerCase();
    if (quickMode === "newtab" && normalized.length === 0) {
      results = [];
      selectedIndex = -1;
      renderResults();
      return;
    }
    const rawResults = bridge?.search?.(query, SEARCH_LIMIT) ?? [];
    const baseResults =
      quickMode === "newtab"
        ? rawResults.filter((item) => !isBlankNewTabResult(item))
        : rawResults;
    if (
      quickMode === "switch" &&
      typeof onCheckUpdates === "function" &&
      normalized.length >= 2 &&
      ("update".includes(normalized) ||
        normalized.includes("update") ||
        normalized.includes("upgrade"))
    ) {
      results = [
        ...baseResults,
        {
          kind: "action",
          id_or_key: "check-updates",
          title: "Check for Bloodhound updates",
          subtitle: "GitHub Releases",
        },
      ];
    } else {
      results = baseResults;
    }
    selectedIndex = quickMode === "newtab" ? -1 : 0;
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
      return openPopups.size > 0;
    },

    setMode(nextMode) {
      if (nextMode !== "expanded" && nextMode !== "collapsed" && nextMode !== "compact") {
        return;
      }
      cancelPendingHide();
      mode = nextMode;
      if (mode === "compact") {
        setBoolPref(SIDEBAR_COMPACT_PREF, true);
      } else {
        revealed = true;
        preferredNonCompactMode = mode;
        setBoolPref(SIDEBAR_COMPACT_PREF, false);
        setBoolPref(SIDEBAR_COLLAPSED_PREF, mode === "collapsed");
      }
      syncAttributes();
    },

    showToast(message, durationMs = 1400) {
      const text = String(message ?? "").trim();
      if (!text) {
        return;
      }
      const toast = ensureToastElement();
      if (!toast) {
        return;
      }
      cancelPendingToast();
      toast.textContent = text;
      toast.hidden = false;
      toast.removeAttribute?.("hidden");
      toast.setAttribute?.("data-visible", "true");
      const delay = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 1400;
      toastTimer = setTimeoutFn(() => {
        toastTimer = null;
        toast.hidden = true;
        toast.setAttribute?.("hidden", "");
        toast.setAttribute?.("data-visible", "false");
      }, delay);
    },

    setRevealed(nextRevealed) {
      cancelPendingHide();
      revealed = Boolean(nextRevealed);
      syncAttributes();
    },

    setExtensionPopupOpen(isOpen, popupId) {
      cancelPendingHide();
      const key = normalizePopupKey(popupId);
      if (isOpen) {
        openPopups.add(key);
        if (mode === "compact") {
          revealed = true;
        }
      } else {
        openPopups.delete(key);
        if (openPopups.size === 0 && mode === "compact") {
          revealed = false;
        }
      }
      syncAttributes();
    },

    openQuickSwitcher(nextQuickMode = "switch") {
      const overlay = el("bloodhound-quick-switcher");
      const input = el("bloodhound-quick-switcher-input");
      if (!overlay) {
        return;
      }
      quickOpen = true;
      quickMode = nextQuickMode === "newtab" ? "newtab" : "switch";
      overlay.hidden = false;
      overlay.setAttribute?.("data-quick-mode", quickMode);
      if (input) {
        input.value = "";
        input.setAttribute?.(
          "placeholder",
          quickMode === "newtab"
            ? "Search or enter address..."
            : "Search tabs and workspaces..."
        );
        input.focus?.();
      }
      refreshSearch();
    },

    openFloatingSearch() {
      controller.openQuickSwitcher("newtab");
    },

    closeQuickSwitcher() {
      const overlay = el("bloodhound-quick-switcher");
      const input = el("bloodhound-quick-switcher-input");
      if (!overlay) {
        return;
      }
      quickOpen = false;
      quickMode = "switch";
      overlay.hidden = true;
      results = [];
      selectedIndex = 0;
      if (input) {
        input.value = "";
      }
    },

    refreshSearch,

    activateSelectedResult() {
      if (selectedIndex >= 0 && results[selectedIndex]) {
        const item = results[selectedIndex];
        controller.closeQuickSwitcher();
        if (item.kind === "action" && item.id_or_key === "check-updates") {
          onCheckUpdates?.();
          return item;
        }
        onActivateResult(item);
        return item;
      }
      if (quickMode === "newtab") {
        const raw = el("bloodhound-quick-switcher-input")?.value ?? "";
        const url = resolveNavigationInput(raw, { getSearchUrl });
        controller.closeQuickSwitcher();
        if (url && typeof onOpenUrl === "function") {
          onOpenUrl(url);
          return { kind: "url", url };
        }
        return null;
      }
      return null;
    },

    renderEssentials(items = [], { onRemove, onDropTabOnEssentials: renderOnDropEssentials } = {}) {
      const grid = el("bloodhound-essentials");
      const doc = getDoc();
      if (!grid || !doc?.createElement) {
        return;
      }
      ensureContainerDropZone(
        grid,
        "essentials",
        renderOnDropEssentials ?? onDropTabOnEssentials
      );
      const tiles = items.map((item) => {
        const tile = doc.createElement("div");
        tile.className = "bloodhound-essential-tile";
        tile.setAttribute?.("data-essential-key", item.key ?? "");
        attachDragSource(tile, item.key);

        const btn = doc.createElement("button");
        btn.className = "bloodhound-essential-item";
        btn.setAttribute?.("type", "button");
        btn.setAttribute?.("data-essential-key", item.key ?? "");
        if (item.unloaded) {
          btn.setAttribute?.("data-unloaded", "true");
        }
        btn.setAttribute?.("title", item.title || item.url || "");
        btn.appendChild(createEssentialIconElement(doc, item));
        btn.addEventListener?.("click", () => onOpenEssential(item));
        tile.appendChild(btn);

        if (typeof onRemove === "function") {
          const removeBtn = doc.createElement("button");
          removeBtn.className = "bloodhound-essential-remove";
          removeBtn.setAttribute?.("type", "button");
          removeBtn.setAttribute?.(
            "aria-label",
            `Remove ${item.title || item.url || item.key || "Essential"} from Essentials`
          );
          removeBtn.setAttribute?.("title", "Remove from Essentials");
          removeBtn.textContent = "×";
          removeBtn.addEventListener?.("click", (evt) => {
            evt?.stopPropagation?.();
            onRemove(item);
          });
          tile.appendChild(removeBtn);
        }

        return tile;
      });
      if (typeof grid.replaceChildren === "function") {
        grid.replaceChildren(...tiles);
      } else {
        for (const tile of tiles) {
          grid.appendChild(tile);
        }
      }
    },

    renderPinnedTabs(
      pinnedTabs = [],
      {
        onSelect,
        onUnpin,
        onPromoteEssential,
        onReorderTab: renderOnReorderTab,
        onDropTabOnPinned: renderOnDropPinned,
      } = {}
    ) {
      const container = el("bloodhound-pinned-tabs");
      const doc = getDoc();
      if (!container || !doc?.createElement) {
        return;
      }
      ensureContainerDropZone(
        container,
        "pinned",
        renderOnDropPinned ?? onDropTabOnPinned
      );
      const reorderHandler = renderOnReorderTab ?? onReorderTab;
      const rows = pinnedTabs.map((tab) => {
        const row = doc.createElement("div");
        row.className = "bloodhound-pinned-tab-row";
        row.setAttribute?.("data-tab-key", tab.key ?? "");
        attachDragSource(row, tab.key);
        if (typeof reorderHandler === "function") {
          attachRowDropTarget(row, tab.key, 0, reorderHandler);
        }

        const label = tab.title || tab.url || tab.key || "";
        const selectBtn = doc.createElement("button");
        selectBtn.className = "bloodhound-pinned-tab-item";
        selectBtn.setAttribute?.("type", "button");
        selectBtn.setAttribute?.("data-tab-key", tab.key ?? "");
        selectBtn.setAttribute?.("title", tab.title || tab.url || "");
        selectBtn.appendChild(createTabFaviconElement(doc, tab));
        const labelSpan = doc.createElement("span");
        labelSpan.className = "bloodhound-tab-label";
        labelSpan.textContent = label;
        selectBtn.appendChild(labelSpan);
        selectBtn.addEventListener?.("click", () => onSelect?.(tab));
        row.appendChild(selectBtn);

        if (typeof onPromoteEssential === "function") {
          const promoteBtn = doc.createElement("button");
          promoteBtn.className = "bloodhound-pinned-tab-promote";
          promoteBtn.setAttribute?.("type", "button");
          promoteBtn.setAttribute?.(
            "aria-label",
            `Add ${label || "tab"} to Essentials`
          );
          promoteBtn.setAttribute?.("title", "Add to Essentials");
          promoteBtn.textContent = "★";
          promoteBtn.addEventListener?.("click", () => onPromoteEssential(tab));
          row.appendChild(promoteBtn);
        }

        if (typeof onUnpin === "function") {
          const unpinBtn = doc.createElement("button");
          unpinBtn.className = "bloodhound-pinned-tab-unpin";
          unpinBtn.setAttribute?.("type", "button");
          unpinBtn.setAttribute?.(
            "aria-label",
            `Unpin ${label || "tab"}`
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
      {
        activeKey = "",
        folders = [],
        tabFolderMap = {},
        onSelect,
        onPin,
        onSplit,
        onClose,
        onNewTab,
        onCreateFolder,
        onToggleFolder,
        onRenameFolder,
        onDeleteFolder,
        onReorderTab: renderOnReorderTab,
        onDropTabOnFolder: renderOnDropFolder,
        onDropTabOnUngrouped: renderOnDropUngrouped,
      } = {}
    ) {
      const container = el("bloodhound-tab-list");
      const doc = getDoc();
      if (!container || !doc?.createElement) {
        return;
      }
      ensureContainerDropZone(
        container,
        "tab-list",
        renderOnDropUngrouped ?? onDropTabOnUngrouped
      );
      const reorderHandler = renderOnReorderTab ?? onReorderTab;
      const dropFolderHandler = renderOnDropFolder ?? onDropTabOnFolder;

      const buildTabRow = (tab, targetFolderId = 0) => {
        const row = doc.createElement("div");
        row.className = "bloodhound-tab-row";
        row.setAttribute?.("role", "listitem");
        row.setAttribute?.("data-tab-key", tab.key ?? "");
        const isActive = Boolean(activeKey && tab.key === activeKey);
        row.setAttribute?.("data-active", String(isActive));
        row.setAttribute?.("data-audible", String(Boolean(tab.audible)));
        row.setAttribute?.("data-discarded", String(Boolean(tab.discarded)));
        attachDragSource(row, tab.key);
        if (typeof reorderHandler === "function") {
          attachRowDropTarget(row, tab.key, targetFolderId, reorderHandler);
        }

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
        selectBtn.appendChild(createTabFaviconElement(doc, tab));
        const labelSpan = doc.createElement("span");
        labelSpan.className = "bloodhound-tab-label";
        labelSpan.textContent = badges.length > 0 ? `${label} [${badges.join(" ")}]` : label;
        selectBtn.appendChild(labelSpan);
        selectBtn.addEventListener?.("click", () => onSelect?.(tab));
        row.appendChild(selectBtn);

        if (typeof onPin === "function") {
          const pinBtn = doc.createElement("button");
          pinBtn.className = "bloodhound-tab-pin";
          pinBtn.setAttribute?.("type", "button");
          pinBtn.setAttribute?.("aria-label", `Pin ${label}`);
          pinBtn.setAttribute?.("title", `Pin ${label}`);
          pinBtn.textContent = "⊙";
          pinBtn.addEventListener?.("click", () => onPin(tab));
          row.appendChild(pinBtn);
        }
        if (typeof onSplit === "function") {
          const splitBtn = doc.createElement("button");
          splitBtn.className = "bloodhound-tab-split";
          splitBtn.setAttribute?.("type", "button");
          splitBtn.setAttribute?.("aria-label", `Split ${label}`);
          splitBtn.setAttribute?.("title", `Split ${label}`);
          splitBtn.textContent = "◫";
          splitBtn.addEventListener?.("click", () => onSplit(tab));
          row.appendChild(splitBtn);
        }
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
      };

      const folderList = Array.isArray(folders) ? folders : [];
      const folderMap = tabFolderMap && typeof tabFolderMap === "object" ? tabFolderMap : {};
      const tabsByFolder = new Map();
      for (const folder of folderList) {
        const fid = Number(folder?.id);
        if (Number.isFinite(fid) && fid > 0) {
          tabsByFolder.set(fid, []);
        }
      }

      const ungroupedTabs = [];
      for (const tab of tabs) {
        const fid = Number(folderMap[tab.key]);
        if (Number.isFinite(fid) && fid > 0 && tabsByFolder.has(fid)) {
          tabsByFolder.get(fid).push(tab);
        } else {
          ungroupedTabs.push(tab);
        }
      }

      const nodes = [];

      for (const folder of folderList) {
        const fid = Number(folder?.id);
        const childTabs = tabsByFolder.get(fid) ?? [];
        const isCollapsed = Boolean(folder?.collapsed);
        const hasActive = Boolean(activeKey && childTabs.some((t) => t.key === activeKey));
        const folderName = folder?.name || "Untitled Folder";

        const group = doc.createElement("div");
        group.className = "bloodhound-folder-group";
        group.setAttribute?.("data-folder-id", String(folder?.id ?? ""));
        group.setAttribute?.("data-collapsed", String(isCollapsed));
        group.setAttribute?.("data-has-active", String(hasActive));

        const header = doc.createElement("div");
        header.className = "bloodhound-folder-header";
        header.setAttribute?.("data-folder-id", String(folder?.id ?? ""));
        header.setAttribute?.("data-collapsed", String(isCollapsed));
        header.setAttribute?.("data-has-active", String(hasActive));
        header.addEventListener?.("click", () => onToggleFolder?.(folder));
        attachSimpleDropTarget(header, (sourceKey) => {
          dropFolderHandler?.(sourceKey, folder.id);
        });

        const toggleBtn = doc.createElement("button");
        toggleBtn.className = "bloodhound-folder-toggle";
        toggleBtn.setAttribute?.("type", "button");
        toggleBtn.setAttribute?.("aria-expanded", String(!isCollapsed));
        toggleBtn.setAttribute?.("title", folderName);
        toggleBtn.addEventListener?.("click", (evt) => {
          evt?.stopPropagation?.();
          onToggleFolder?.(folder);
        });

        const chevron = doc.createElement("span");
        chevron.className = "bloodhound-folder-chevron";
        chevron.setAttribute?.("aria-hidden", "true");
        chevron.textContent = isCollapsed ? "▸" : "▾";
        toggleBtn.appendChild(chevron);

        const nameSpan = doc.createElement("span");
        nameSpan.className = "bloodhound-folder-name";
        nameSpan.textContent = folderName;
        toggleBtn.appendChild(nameSpan);

        if (isCollapsed) {
          const countPill = doc.createElement("span");
          countPill.className = "bloodhound-folder-count";
          countPill.textContent = String(childTabs.length);
          toggleBtn.appendChild(countPill);
        }

        header.appendChild(toggleBtn);

        if (typeof onRenameFolder === "function") {
          const renameBtn = doc.createElement("button");
          renameBtn.className = "bloodhound-folder-rename";
          renameBtn.setAttribute?.("type", "button");
          renameBtn.setAttribute?.("aria-label", `Rename folder ${folderName}`);
          renameBtn.setAttribute?.("title", "Rename folder");
          renameBtn.textContent = "✎";
          renameBtn.addEventListener?.("click", (evt) => {
            evt?.stopPropagation?.();
            onRenameFolder(folder);
          });
          header.appendChild(renameBtn);
        }

        if (typeof onDeleteFolder === "function") {
          const deleteBtn = doc.createElement("button");
          deleteBtn.className = "bloodhound-folder-delete";
          deleteBtn.setAttribute?.("type", "button");
          deleteBtn.setAttribute?.("aria-label", `Delete folder ${folderName}`);
          deleteBtn.setAttribute?.("title", "Delete folder");
          deleteBtn.textContent = "×";
          deleteBtn.addEventListener?.("click", (evt) => {
            evt?.stopPropagation?.();
            onDeleteFolder(folder);
          });
          header.appendChild(deleteBtn);
        }

        group.appendChild(header);

        if (!isCollapsed && childTabs.length > 0) {
          const childrenEl = doc.createElement("div");
          childrenEl.className = "bloodhound-folder-children";
          childrenEl.setAttribute?.("role", "list");
          for (const tab of childTabs) {
            childrenEl.appendChild(buildTabRow(tab, fid));
          }
          group.appendChild(childrenEl);
        }

        nodes.push(group);
      }

      for (const tab of ungroupedTabs) {
        nodes.push(buildTabRow(tab, 0));
      }

      if (typeof onCreateFolder === "function") {
        const actionsRow = doc.createElement("div");
        actionsRow.className = "bloodhound-tab-list-actions";
        if (typeof onNewTab === "function") {
          const newTabBtn = doc.createElement("button");
          newTabBtn.className = "bloodhound-new-tab-button";
          newTabBtn.setAttribute?.("type", "button");
          newTabBtn.textContent = "+ New Tab";
          newTabBtn.addEventListener?.("click", () => onNewTab());
          actionsRow.appendChild(newTabBtn);
        }
        const newFolderBtn = doc.createElement("button");
        newFolderBtn.className = "bloodhound-new-folder-button";
        newFolderBtn.setAttribute?.("type", "button");
        newFolderBtn.textContent = "+ Folder";
        newFolderBtn.addEventListener?.("click", () => onCreateFolder());
        actionsRow.appendChild(newFolderBtn);
        nodes.push(actionsRow);
      } else if (typeof onNewTab === "function") {
        const newTabBtn = doc.createElement("button");
        newTabBtn.className = "bloodhound-new-tab-button";
        newTabBtn.setAttribute?.("type", "button");
        newTabBtn.textContent = "+ New Tab";
        newTabBtn.addEventListener?.("click", () => onNewTab());
        nodes.push(newTabBtn);
      }

      if (typeof container.replaceChildren === "function") {
        container.replaceChildren(...nodes);
      } else {
        for (const node of nodes) {
          container.appendChild(node);
        }
      }
    },

    renderWorkspaces(
      activeWorkspaceId,
      { onDropTabOnWorkspace: renderOnDropWorkspace } = {}
    ) {
      const bar = el("bloodhound-workspace-switcher");
      const doc = getDoc();
      lastActiveWorkspaceId = activeWorkspaceId ?? null;
      if (!bar || !doc?.createElement) {
        return;
      }
      const dropWorkspaceHandler = renderOnDropWorkspace ?? onDropTabOnWorkspace;
      const workspaces = bridge?.listWorkspaces?.() ?? [];
      const pills = workspaces.map((ws) => {
        const btn = doc.createElement("button");
        btn.className = "bloodhound-workspace-pill";
        btn.setAttribute?.("type", "button");
        btn.setAttribute?.("data-workspace-id", String(ws.id));
        if (ws.color) {
          btn.setAttribute?.("data-color", String(ws.color));
        }
        btn.setAttribute?.("aria-pressed", String(ws.id === activeWorkspaceId));
        btn.textContent = ws.name || `WS ${ws.id}`;
        btn.addEventListener?.("click", () => onSwitchWorkspace(ws.id));
        attachSimpleDropTarget(btn, (sourceKey) => {
          dropWorkspaceHandler?.(sourceKey, ws.id);
        });
        return btn;
      });
      if (typeof onCreateWorkspace === "function") {
        const addBtn = doc.createElement("button");
        addBtn.className = "bloodhound-workspace-add";
        addBtn.setAttribute?.("type", "button");
        addBtn.setAttribute?.("aria-label", "New workspace");
        addBtn.setAttribute?.("title", "New workspace");
        addBtn.textContent = "+";
        addBtn.addEventListener?.("click", () => onCreateWorkspace());
        pills.push(addBtn);
      }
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
      const isCompact = getBoolPref(SIDEBAR_COMPACT_PREF, false);
      const isCollapsed = getBoolPref(SIDEBAR_COLLAPSED_PREF, false);
      preferredNonCompactMode = isCollapsed ? "collapsed" : "expanded";
      mode = isCompact ? "compact" : preferredNonCompactMode;
      revealed = mode !== "compact";
      syncAttributes();

      const sidebar = el("bloodhound-sidebar");
      const edge = el("bloodhound-sidebar-edge");
      const input = el("bloodhound-quick-switcher-input");
      const doc = getDoc();
      const win = getWin();

      ensureContainerDropZone(el("bloodhound-essentials"), "essentials");
      ensureContainerDropZone(el("bloodhound-pinned-tabs"), "pinned");
      ensureContainerDropZone(el("bloodhound-tab-list"), "tab-list");

      listen(edge, "pointerenter", () => {
        if (mode === "compact") {
          cancelPendingHide();
          controller.setRevealed(true);
        }
      });

      listen(sidebar, "pointerenter", () => {
        if (mode === "compact") {
          cancelPendingHide();
          controller.setRevealed(true);
        }
      });

      listen(sidebar, "pointerleave", (evt) => {
        if (mode !== "compact" || openPopups.size > 0) {
          return;
        }
        const related = evt?.relatedTarget ?? null;
        if (
          related &&
          (related === edge ||
            (typeof edge?.contains === "function" && edge.contains(related)) ||
            (typeof sidebar?.contains === "function" && sidebar.contains(related)))
        ) {
          return;
        }
        // On macOS, native traffic-light NSButtons sit above Gecko's ChildView,
        // firing pointerleave with relatedTarget === null while the pointer is
        // still over #bloodhound-window-controls. Keep the sidebar open.
        if (!related && isPointerInNativeWindowControls(evt)) {
          cancelPendingHide();
          return;
        }
        scheduleCompactHide();
      });

      listen(doc, "pointermove", (evt) => {
        if (mode !== "compact" || !revealed || openPopups.size > 0) {
          return;
        }
        const x = evt?.clientX;
        if (typeof x !== "number" || !Number.isFinite(x)) {
          return;
        }
        if (x <= getSidebarRevealWidth()) {
          cancelPendingHide();
        } else if (hideTimer === null) {
          scheduleCompactHide();
        }
      });

      listen(win, "blur", () => {
        if (mode === "compact" && openPopups.size === 0 && revealed) {
          cancelPendingHide();
          controller.setRevealed(false);
        }
      });

      listen(doc, "popupshowing", (evt) => {
        if (isExtensionPopupTarget(evt.target)) {
          controller.setExtensionPopupOpen(true, evt.target);
        }
      });

      listen(doc, "popuphidden", (evt) => {
        if (isExtensionPopupTarget(evt.target)) {
          controller.setExtensionPopupOpen(false, evt.target);
        }
      });

      listen(el("bloodhound-compact-toggle"), "click", () => {
        if (mode === "compact") {
          exitCompactMode();
        } else {
          controller.setMode("compact");
          controller.setRevealed(false);
        }
      });

      listen(el("bloodhound-split-toggle"), "click", () => {
        onSplitActive?.();
      });

      // #unified-extensions-button is reparented out of #navigator-toolbox into
      // #bloodhound-extensions-slot, so navigator-toolbox.js's delegated mousedown/keypress
      // listener no longer sees it; forward directly to gUnifiedExtensions.togglePanel.
      const unifiedExtBtn = el("unified-extensions-button");
      listen(unifiedExtBtn, "mousedown", (evt) => {
        if (evt.button !== 0 || (isMac && evt.ctrlKey)) {
          return;
        }
        onToggleExtensionsPanel?.(evt);
      });
      listen(unifiedExtBtn, "keypress", (evt) => {
        if (evt.key === " " || evt.key === "Enter") {
          onToggleExtensionsPanel?.(evt);
        }
      });

      // Intercept Firefox's reserved Cmd+T XUL command so it opens Zen-style floating search.
      const newTabCmd = el("cmd_newNavigatorTabNoEvent");
      listen(
        newTabCmd,
        "command",
        (evt) => {
          evt.preventDefault?.();
          evt.stopImmediatePropagation?.();
          if (quickOpen && quickMode === "newtab") {
            controller.closeQuickSwitcher();
          } else {
            controller.openFloatingSearch();
          }
        },
        true
      );

      listen(
        doc,
        "pointerdown",
        (evt) => {
          if (!quickOpen) {
            return;
          }
          const overlay = el("bloodhound-quick-switcher");
          if (overlay && typeof overlay.contains === "function" && !overlay.contains(evt.target)) {
            controller.closeQuickSwitcher();
          }
        },
        true
      );

      listen(
        win,
        "keydown",
        (evt) => {
          const key = String(evt.key ?? "").toLowerCase();
          const code = String(evt.code ?? "");
          const hasAccel = isMac
            ? Boolean(evt.metaKey && !evt.ctrlKey)
            : Boolean(evt.ctrlKey && !evt.metaKey);
          const isKeyT = code === "KeyT" || key === "t";
          if (hasAccel && !evt.shiftKey && !evt.altKey && isKeyT) {
            evt.preventDefault?.();
            evt.stopImmediatePropagation?.();
            if (quickOpen && quickMode === "newtab") {
              controller.closeQuickSwitcher();
            } else {
              controller.openFloatingSearch();
            }
            return;
          }
          if (hasAccel && !evt.shiftKey && !evt.altKey && key === "k") {
            evt.preventDefault?.();
            if (quickOpen && quickMode === "switch") {
              controller.closeQuickSwitcher();
            } else {
              controller.openQuickSwitcher("switch");
            }
            return;
          }
          const isKeyS = code === "KeyS" || key === "s";
          if (hasAccel && evt.altKey && !evt.shiftKey && isKeyS) {
            evt.preventDefault?.();
            if (mode === "compact") {
              exitCompactMode();
            } else {
              controller.setMode("compact");
              controller.setRevealed(false);
            }
            return;
          }
          const isKeyB = code === "KeyB" || key === "b";
          if (hasAccel && evt.altKey && !evt.shiftKey && isKeyB) {
            evt.preventDefault?.();
            controller.setMode(mode === "collapsed" ? "expanded" : "collapsed");
            return;
          }
          const isKeyP = code === "KeyP" || key === "p";
          if (hasAccel && evt.altKey && !evt.shiftKey && isKeyP) {
            evt.preventDefault?.();
            onTogglePinActiveTab?.();
            return;
          }
          const isKeyC = code === "KeyC" || key === "c";
          if (hasAccel && evt.shiftKey && !evt.altKey && isKeyC) {
            evt.preventDefault?.();
            if (typeof onCopyActiveUrl === "function") {
              const copied = onCopyActiveUrl();
              if (copied !== false) {
                controller.showToast("Copied URL", 1400);
              }
            }
            return;
          }
          if (hasAccel && evt.altKey && !evt.shiftKey) {
            const isLeft = code === "ArrowLeft" || evt.key === "ArrowLeft";
            const isRight = code === "ArrowRight" || evt.key === "ArrowRight";
            if (isLeft || isRight) {
              evt.preventDefault?.();
              const delta = isRight ? 1 : -1;
              if (typeof onCycleWorkspace === "function") {
                onCycleWorkspace(delta);
              } else {
                const list = safeListWorkspaces();
                if (list.length >= 2) {
                  const idx = list.findIndex((ws) => ws.id === lastActiveWorkspaceId);
                  const currentIdx = idx >= 0 ? idx : 0;
                  const next = list[(currentIdx + delta + list.length) % list.length];
                  if (next && next.id !== undefined) {
                    lastActiveWorkspaceId = next.id;
                    onSwitchWorkspace(next.id);
                  }
                }
              }
              return;
            }
          }
          if (hasAccel && !evt.altKey && !evt.shiftKey) {
            let digit = 0;
            if (/^Digit[1-9]$/.test(code)) {
              digit = Number(code.slice(5));
            } else if (/^[1-9]$/.test(key)) {
              digit = Number(key);
            }
            if (digit >= 1 && digit <= 9) {
              const list = safeListWorkspaces();
              const target = list[digit - 1];
              if (target && target.id !== undefined) {
                evt.preventDefault?.();
                lastActiveWorkspaceId = target.id;
                onSwitchWorkspace(target.id);
              }
            }
          }
        },
        true
      );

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
            selectedIndex = selectedIndex < 0 ? 0 : (selectedIndex + 1) % results.length;
            renderResults();
          }
        } else if (evt.key === "ArrowUp") {
          evt.preventDefault?.();
          if (results.length > 0) {
            selectedIndex =
              selectedIndex <= 0 ? results.length - 1 : (selectedIndex - 1) % results.length;
            renderResults();
          }
        } else if (evt.key === "Enter") {
          evt.preventDefault?.();
          controller.activateSelectedResult();
        }
      });
    },

    destroy() {
      cancelPendingHide();
      cancelPendingToast();
      toastEl = null;
      clearAllDragState();
      openPopups.clear();
      for (const fn of cleanupFns) {
        fn();
      }
      cleanupFns = [];
      wiredDropContainers = new WeakSet();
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

function insertExtensionWidget(extSlot, node) {
  if (!extSlot || !node) {
    return;
  }
  const doc = extSlot.ownerDocument ?? globalThis.document ?? null;
  const unifiedExtBtn =
    Array.from(extSlot.children ?? []).find((child) => child?.id === "unified-extensions-button") ??
    doc?.getElementById?.("unified-extensions-button") ??
    null;
  if (
    unifiedExtBtn &&
    unifiedExtBtn !== node &&
    unifiedExtBtn.parentNode === extSlot &&
    typeof extSlot.insertBefore === "function"
  ) {
    extSlot.insertBefore(node, unifiedExtBtn);
  } else {
    extSlot.appendChild(node);
  }
}

function moveExtensionWidgets(source, extSlot) {
  if (!source || !extSlot) {
    return 0;
  }
  let moved = 0;
  const children = Array.from(source.children ?? []);
  for (const child of children) {
    if (child.parentNode !== extSlot && isExtensionToolbarWidget(child)) {
      insertExtensionWidget(extSlot, child);
      moved += 1;
    }
  }
  return moved;
}

function stripExtensionToolbarStyling(node) {
  if (!node) {
    return;
  }
  node.removeAttribute?.("cui-areatype");
  const actionBtn = node.querySelector?.(".unified-extensions-item-action-button") ?? null;
  const menuBtn = node.querySelector?.(".unified-extensions-item-menu-button") ?? null;
  actionBtn?.classList?.remove?.("toolbarbutton-1");
  menuBtn?.classList?.remove?.("toolbarbutton-1");
  actionBtn?.classList?.add?.("subviewbutton");
  menuBtn?.classList?.add?.("subviewbutton");
}

function resolveCustomizableUI() {
  if (globalThis.CustomizableUI) {
    return globalThis.CustomizableUI;
  }
  if (typeof globalThis.ChromeUtils?.importESModule === "function") {
    try {
      return globalThis.ChromeUtils.importESModule(
        "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs"
      ).CustomizableUI;
    } catch {
      return null;
    }
  }
  return null;
}

export function mountSingleToolbarSlots(doc) {
  if (!doc?.getElementById) {
    return;
  }
  const toolbar = doc.getElementById("bloodhound-sidebar-toolbar");
  if (toolbar && doc.createElement) {
    let header = doc.getElementById("bloodhound-window-controls");
    if (!header) {
      header = doc.createElement("div");
      header.id = "bloodhound-window-controls";
      header.className = "bloodhound-drag-strip";
      if (typeof toolbar.insertBefore === "function") {
        toolbar.insertBefore(header, toolbar.firstChild ?? toolbar.children?.[0] ?? null);
      } else {
        toolbar.appendChild?.(header);
      }
    }
    const titlebarButtons = doc.querySelector?.(".titlebar-buttonbox-container") ?? null;
    if (titlebarButtons && titlebarButtons.parentNode !== header) {
      if (typeof header.insertBefore === "function") {
        header.insertBefore(titlebarButtons, header.firstChild ?? header.children?.[0] ?? null);
      } else {
        header.appendChild?.(titlebarButtons);
      }
    }
    let actions = doc.getElementById("bloodhound-sidebar-actions");
    if (!actions) {
      actions = doc.createElement("div");
      actions.id = "bloodhound-sidebar-actions";
      header.appendChild?.(actions);
    }
    if (!doc.getElementById("bloodhound-split-toggle")) {
      const splitBtn = doc.createElement("button");
      splitBtn.id = "bloodhound-split-toggle";
      splitBtn.className = "bloodhound-icon-button";
      splitBtn.setAttribute?.("type", "button");
      splitBtn.setAttribute?.("aria-label", "Toggle split view");
      splitBtn.setAttribute?.("title", "Toggle split view");
      splitBtn.textContent = "◫";
      actions.appendChild?.(splitBtn);
    }
    if (!doc.getElementById("bloodhound-compact-toggle")) {
      const compactBtn = doc.createElement("button");
      compactBtn.id = "bloodhound-compact-toggle";
      compactBtn.className = "bloodhound-icon-button";
      compactBtn.setAttribute?.("type", "button");
      compactBtn.setAttribute?.("aria-label", "Toggle compact mode");
      compactBtn.setAttribute?.("title", "Compact mode (Cmd+Alt+S)");
      compactBtn.textContent = "◧";
      actions.appendChild?.(compactBtn);
    }
  }
  const navSlot = doc.getElementById("bloodhound-nav-slot");
  const urlbarSlot = doc.getElementById("bloodhound-urlbar-slot");
  const extSlot = doc.getElementById("bloodhound-extensions-slot");
  if (toolbar && doc.createElement && (navSlot || extSlot)) {
    let toolbarRow = doc.getElementById("bloodhound-toolbar-row");
    if (!toolbarRow) {
      toolbarRow = doc.createElement("div");
      toolbarRow.id = "bloodhound-toolbar-row";
      if (urlbarSlot && urlbarSlot.parentNode === toolbar && typeof toolbar.insertBefore === "function") {
        toolbar.insertBefore(toolbarRow, urlbarSlot);
      } else {
        toolbar.appendChild?.(toolbarRow);
      }
    }
    if (navSlot && navSlot.parentNode !== toolbarRow) {
      toolbarRow.appendChild?.(navSlot);
    }
    if (extSlot && extSlot.parentNode !== toolbarRow) {
      toolbarRow.appendChild?.(extSlot);
    }
  }
  if (navSlot) {
    for (const id of ["back-button", "forward-button", "stop-reload-button"]) {
      const node = doc.getElementById(id);
      if (node && node.parentNode !== navSlot) {
        navSlot.appendChild(node);
      }
    }
  }
  const urlbarContainer = doc.getElementById("urlbar-container");
  if (urlbarSlot && urlbarContainer && urlbarContainer.parentNode !== urlbarSlot) {
    urlbarSlot.appendChild(urlbarContainer);
  }
  const unifiedExtBtn = doc.getElementById("unified-extensions-button");
  if (extSlot) {
    extSlot.setAttribute?.("context", "toolbar-context-menu");
  }
  if (extSlot && unifiedExtBtn && unifiedExtBtn.parentNode !== extSlot) {
    extSlot.appendChild(unifiedExtBtn);
  }
  if (extSlot) {
    moveExtensionWidgets(doc.getElementById("nav-bar-customization-target"), extSlot);
  }
}

export function observeExtensionToolbarWidgets(
  doc,
  { MutationObserverImpl, CustomizableUI } = {}
) {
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
          insertExtensionWidget(extSlot, node);
        }
      }
    }
  });
  observer.observe(navTarget, { childList: true });

  const cui = CustomizableUI ?? resolveCustomizableUI();
  let cuiListener = null;
  if (cui && typeof cui.addListener === "function") {
    const areaNavbar = cui.AREA_NAVBAR ?? "nav-bar";
    const areaAddons = cui.AREA_ADDONS ?? "unified-extensions-area";
    cuiListener = {
      onWidgetRemoved(widgetId, area) {
        if (area !== areaNavbar) {
          return;
        }
        const node = doc.getElementById?.(widgetId) ?? null;
        if (node && node.parentNode === extSlot && isExtensionToolbarWidget(node)) {
          stripExtensionToolbarStyling(node);
          if (typeof node.remove === "function") {
            node.remove();
          } else {
            extSlot.removeChild?.(node);
          }
        }
      },
      onWidgetAdded(widgetId, area) {
        const node = doc.getElementById?.(widgetId) ?? null;
        if (!node || !isExtensionToolbarWidget(node)) {
          return;
        }
        if (area === areaNavbar) {
          if (node.parentNode !== extSlot) {
            insertExtensionWidget(extSlot, node);
          }
        } else if (area === areaAddons) {
          if (node.parentNode === extSlot) {
            stripExtensionToolbarStyling(node);
            node.setAttribute?.("cui-areatype", "panel");
            const unifiedArea = doc.getElementById?.("unified-extensions-area") ?? null;
            if (unifiedArea && unifiedArea !== node.parentNode) {
              unifiedArea.appendChild?.(node);
            } else if (typeof node.remove === "function") {
              node.remove();
            } else {
              extSlot.removeChild?.(node);
            }
          }
        }
      },
    };
    cui.addListener(cuiListener);
  }

  return () => {
    observer.disconnect();
    if (cui && cuiListener && typeof cui.removeListener === "function") {
      cui.removeListener(cuiListener);
    }
  };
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

  const handleOpenOrSelect = (evt) => {
    const tab = evt?.target ?? gBrowser?.selectedTab ?? null;
    if (tab) {
      workspaces?.syncTab?.(tab, windowId, { nowMs: Date.now() });
    }
    onRender();
    scheduleSave();
  };

  const RELEVANT_TAB_ATTRS = new Set([
    "label",
    "image",
    "busy",
    "pinned",
    "soundplaying",
    "muted",
    "pending",
    "usercontextid",
    "selected",
  ]);
  const PERSISTED_TAB_ATTRS = new Set([
    "label",
    "pinned",
    "soundplaying",
    "pending",
    "usercontextid",
  ]);

  const handleBackgroundAttr = (evt) => {
    const changed = evt?.detail?.changed;
    if (Array.isArray(changed) && changed.length > 0) {
      let relevant = false;
      for (const attr of changed) {
        if (RELEVANT_TAB_ATTRS.has(attr)) {
          relevant = true;
          break;
        }
      }
      if (!relevant) {
        return;
      }
    }
    const tab = evt?.target ?? null;
    if (tab) {
      const isActive = Boolean(tab.selected || tab === gBrowser?.selectedTab);
      workspaces?.syncTab?.(tab, windowId, { nowMs: isActive ? Date.now() : 0 });
    }
    onRender();
    if (!Array.isArray(changed) || changed.some((attr) => PERSISTED_TAB_ATTRS.has(attr))) {
      scheduleSave();
    }
  };

  listen(tabContainer, "TabOpen", handleOpenOrSelect);
  listen(tabContainer, "TabAttrModified", handleBackgroundAttr);
  listen(tabContainer, "TabPinned", handleBackgroundAttr);
  listen(tabContainer, "TabUnpinned", handleBackgroundAttr);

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
      workspaces?.syncTab?.(tab, windowId, { nowMs: Date.now() });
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
        flushSave();
      }
      for (const fn of cleanups) {
        fn();
      }
      cleanups.length = 0;
    },
  };
}

function fallbackGetTabContainerId(tab) {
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

export function collectSidebarSections(
  tabs = [],
  activeWsId,
  {
    getTabKey,
    getWorkspaceForContainer,
    getWorkspaceForTab,
    getTabContainerId = fallbackGetTabContainerId,
    persistedEssentials = [],
  }
) {
  const resolveTabWorkspace =
    typeof getWorkspaceForTab === "function"
      ? getWorkspaceForTab
      : (t) => getWorkspaceForContainer(getTabContainerId(t));
  const essentials = [];
  const pinned = [];
  const regularTabs = [];
  const openKeys = new Set();
  for (const tab of tabs) {
    if (!tab || tab.closing) {
      continue;
    }
    const key = getTabKey(tab);
    if (!key) {
      continue;
    }
    openKeys.add(key);
    const entry = {
      key,
      title: tab.label ?? "",
      url: tab.linkedBrowser?.currentURI?.spec ?? "",
      icon: tab.image || "",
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
      if (resolveTabWorkspace(tab) === activeWsId) {
        if (tab.pinned) {
          pinned.push(entry);
        } else {
          regularTabs.push(entry);
        }
      }
    }
  }
  if (Array.isArray(persistedEssentials)) {
    for (const item of persistedEssentials) {
      if (!item?.key || openKeys.has(item.key)) {
        continue;
      }
      openKeys.add(item.key);
      essentials.push({
        key: item.key,
        title: item.title ?? "",
        url: item.url ?? "",
        userContextId: Number(item.user_context_id ?? item.userContextId ?? 0),
        icon: item.icon || item.image || "",
        audible: false,
        discarded: false,
        unloaded: true,
        tab: null,
      });
    }
  }
  return { essentials, pinned, regularTabs };
}

export function openEssentialItem(
  item,
  {
    workspaces,
    bridge,
    gBrowser,
    windowId,
    windowEnumerator,
    sessionStore,
    triggeringPrincipal,
    onRender,
  } = {}
) {
  if (!item?.key || !workspaces) {
    return null;
  }
  const found = workspaces.findEssentialAcrossWindows?.(
    item.key,
    gBrowser,
    windowEnumerator
  );
  if (found?.tab && found.gBrowser) {
    if (found.gBrowser !== gBrowser) {
      found.window?.focus?.();
    }
    if (typeof found.gBrowser.showTab === "function") {
      found.gBrowser.showTab(found.tab);
    } else {
      found.tab.hidden = false;
    }
    found.gBrowser.selectedTab = found.tab;
    return { action: "focused", ...found };
  }

  if (typeof gBrowser?.addTab !== "function") {
    return null;
  }
  const url = item.url || "about:blank";
  const addTabOpts = {
    userContextId: Number(item.userContextId ?? item.user_context_id ?? 0),
  };
  const principal =
    triggeringPrincipal ??
    globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.();
  if (principal) {
    addTabOpts.triggeringPrincipal = principal;
  }
  const tab = gBrowser.addTab(url, addTabOpts);
  if (!tab) {
    return null;
  }

  const ss = sessionStore ?? globalThis.SessionStore ?? null;
  let priorKey = workspaces.getTabKey?.(tab) || "";
  if (!priorKey && ss) {
    if (typeof ss.getCustomTabValue === "function") {
      priorKey = ss.getCustomTabValue(tab, "bloodhound-tab-key") || "";
    } else if (typeof ss.getTabValue === "function") {
      priorKey = ss.getTabValue(tab, "bloodhound-tab-key") || "";
    }
  }
  if (!priorKey) {
    priorKey = tab.getAttribute?.("bloodhound-tab-key") || "";
  }
  if (priorKey && priorKey !== item.key) {
    bridge?.closeTab?.(priorKey);
  }

  if (ss) {
    if (typeof ss.setCustomTabValue === "function") {
      ss.setCustomTabValue(tab, "bloodhound-tab-key", String(item.key));
    } else if (typeof ss.setTabValue === "function") {
      ss.setTabValue(tab, "bloodhound-tab-key", String(item.key));
    }
  }
  tab.setAttribute?.("bloodhound-tab-key", String(item.key));
  tab.setAttribute?.("data-bloodhound-essential", "true");
  workspaces.syncTab?.(tab, windowId, {
    title: item.title || tab.label || "",
    url,
    nowMs: Date.now(),
  });
  gBrowser.selectedTab = tab;
  onRender?.();
  return { action: "opened", window: gBrowser.ownerGlobal ?? null, gBrowser, tab };
}

export function removeEssentialItem(
  item,
  {
    workspaces,
    bridge,
    gBrowser,
    windowId,
    windowEnumerator,
    onRender,
  } = {}
) {
  if (!item?.key) {
    return null;
  }
  bridge?.setEssential?.(
    item.key,
    item.title || "",
    item.url || "",
    Number(item.userContextId ?? item.user_context_id ?? 0),
    false
  );
  const found = item.tab
    ? { window: gBrowser?.ownerGlobal ?? null, gBrowser, tab: item.tab }
    : workspaces?.findEssentialAcrossWindows?.(
        item.key,
        gBrowser,
        windowEnumerator
      ) ?? null;
  const openTab = found?.tab ?? null;
  if (openTab) {
    openTab.removeAttribute?.("data-bloodhound-essential");
    openTab.removeAttribute?.("bloodhound-essential");
    if (openTab.essential) {
      openTab.essential = false;
    }
    const targetWindowId =
      found?.window?.windowUtils?.outerWindowID ??
      found?.window?.docShell?.outerWindowID ??
      windowId;
    workspaces?.syncTab?.(openTab, targetWindowId, {
      nowMs: openTab.selected ? Date.now() : 0,
    });
  }
  bridge?.saveState?.();
  onRender?.();
  return { removed: true, tab: openTab, window: found?.window ?? null };
}

export function activateQuickSwitcherResult(
  item,
  { workspaces, bridge, gBrowser, windowId, onRender, onOpenEssential, onOpenUrl } = {}
) {
  if (!item) {
    return null;
  }
  if (item.kind === "workspace") {
    const wsId = Number(item.id_or_key);
    workspaces?.switchWorkspace?.(windowId, wsId, gBrowser);
    onRender?.(wsId);
    return { kind: "workspace", workspaceId: wsId };
  }
  if (item.kind === "folder") {
    const folderId = Number(item.id_or_key);
    if (!Number.isFinite(folderId) || folderId <= 0) {
      return null;
    }
    let wsId = Number(item.workspace_id);
    if (!Number.isFinite(wsId) || wsId <= 0) {
      const allFolders = bridge?.listFolders?.(0) ?? [];
      const match = allFolders.find((f) => Number(f?.id) === folderId);
      wsId = Number(match?.workspace_id);
    }
    const expandRes = bridge?.setFolderCollapsed?.(folderId, false);
    if (expandRes?.ok) {
      bridge?.saveState?.();
    }
    if (Number.isFinite(wsId) && wsId > 0) {
      workspaces?.switchWorkspace?.(windowId, wsId, gBrowser);
      onRender?.(wsId);
    } else {
      onRender?.();
    }
    return {
      kind: "folder",
      folderId,
      workspaceId: Number.isFinite(wsId) && wsId > 0 ? wsId : null,
    };
  }
  if (item.kind === "essential" && typeof onOpenEssential === "function") {
    onOpenEssential({
      key: item.id_or_key,
      title: item.title || "",
      url: item.subtitle || "",
    });
    return { kind: "essential", key: item.id_or_key };
  }
  const tab = workspaces?.findTabByKey?.(gBrowser, item.id_or_key);
  if (tab && gBrowser) {
    const tabWsId = workspaces?.getWorkspaceForTab?.(tab);
    const activeWsId = workspaces?.getActiveWorkspaceId?.(windowId);
    if (
      Number.isFinite(tabWsId) &&
      tabWsId > 0 &&
      Number.isFinite(activeWsId) &&
      tabWsId !== activeWsId
    ) {
      workspaces?.switchWorkspace?.(windowId, tabWsId, gBrowser);
    }
    gBrowser.selectedTab = tab;
    onRender?.(Number.isFinite(tabWsId) && tabWsId > 0 ? tabWsId : undefined);
    return { kind: "tab", tab };
  }
  const fallbackUrl = String(item.subtitle || "").trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(fallbackUrl) && typeof onOpenUrl === "function") {
    onOpenUrl(fallbackUrl);
    return { kind: "url", url: fallbackUrl };
  }
  return null;
}

export function createSidebarDragHandlers({
  workspaces,
  bridge,
  gBrowser,
  windowId,
  getTabContainerId = fallbackGetTabContainerId,
  onRender = () => {},
} = {}) {
  const isEssentialTab = (tab) =>
    Boolean(
      tab?.essential ||
        tab?.hasAttribute?.("bloodhound-essential") ||
        tab?.getAttribute?.("data-bloodhound-essential") === "true"
    );

  const demoteEssentialIfNeeded = (tab, key) => {
    if (!tab || !isEssentialTab(tab)) {
      return;
    }
    bridge?.setEssential?.(
      key,
      tab.label || "",
      tab.linkedBrowser?.currentURI?.spec || "",
      getTabContainerId(tab),
      false
    );
    tab.removeAttribute?.("data-bloodhound-essential");
    tab.removeAttribute?.("bloodhound-essential");
    if (tab.essential) {
      tab.essential = false;
    }
  };

  return {
    onReorderTab(sourceKey, targetKey, position, targetFolderId = 0) {
      const sourceTab = workspaces?.findTabByKey?.(gBrowser, sourceKey);
      const targetTab = workspaces?.findTabByKey?.(gBrowser, targetKey);
      if (!sourceTab || !targetTab || sourceTab === targetTab) {
        return false;
      }
      demoteEssentialIfNeeded(sourceTab, sourceKey);
      if (targetTab.pinned && !sourceTab.pinned) {
        gBrowser?.pinTab?.(sourceTab);
      } else if (!targetTab.pinned && sourceTab.pinned) {
        gBrowser?.unpinTab?.(sourceTab);
      }
      const tabs = Array.from(gBrowser?.tabs ?? []);
      const sourceIndex = tabs.indexOf(sourceTab);
      const targetIndex = tabs.indexOf(targetTab);
      if (
        sourceIndex !== -1 &&
        targetIndex !== -1 &&
        typeof gBrowser?.moveTabTo === "function"
      ) {
        let destIndex =
          position === "before"
            ? sourceIndex < targetIndex
              ? targetIndex - 1
              : targetIndex
            : sourceIndex < targetIndex
              ? targetIndex
              : targetIndex + 1;
        destIndex = Math.max(0, Math.min(tabs.length - 1, destIndex));
        gBrowser.moveTabTo(sourceTab, destIndex);
      }
      if (targetTab.pinned) {
        bridge?.setTabFolder?.(sourceKey, 0);
      } else {
        const fid = Number(targetFolderId);
        bridge?.setTabFolder?.(sourceKey, Number.isFinite(fid) && fid > 0 ? fid : 0);
      }
      workspaces?.syncTab?.(sourceTab, windowId, {
        nowMs: sourceTab.selected ? Date.now() : 0,
      });
      bridge?.saveState?.();
      onRender();
      return true;
    },

    onDropTabOnFolder(sourceKey, folderId) {
      const sourceTab = workspaces?.findTabByKey?.(gBrowser, sourceKey);
      const fid = Number(folderId);
      if (!sourceTab || !Number.isFinite(fid) || fid <= 0) {
        return false;
      }
      demoteEssentialIfNeeded(sourceTab, sourceKey);
      if (sourceTab.pinned) {
        gBrowser?.unpinTab?.(sourceTab);
      }
      bridge?.setTabFolder?.(sourceKey, fid);
      bridge?.setFolderCollapsed?.(fid, false);
      workspaces?.syncTab?.(sourceTab, windowId, {
        nowMs: sourceTab.selected ? Date.now() : 0,
      });
      bridge?.saveState?.();
      onRender();
      return true;
    },

    onDropTabOnUngrouped(sourceKey) {
      const sourceTab = workspaces?.findTabByKey?.(gBrowser, sourceKey);
      if (!sourceTab) {
        return false;
      }
      demoteEssentialIfNeeded(sourceTab, sourceKey);
      if (sourceTab.pinned) {
        gBrowser?.unpinTab?.(sourceTab);
      }
      bridge?.setTabFolder?.(sourceKey, 0);
      workspaces?.syncTab?.(sourceTab, windowId, {
        nowMs: sourceTab.selected ? Date.now() : 0,
      });
      bridge?.saveState?.();
      onRender();
      return true;
    },

    onDropTabOnPinned(sourceKey) {
      const sourceTab = workspaces?.findTabByKey?.(gBrowser, sourceKey);
      if (!sourceTab) {
        return false;
      }
      demoteEssentialIfNeeded(sourceTab, sourceKey);
      bridge?.setTabFolder?.(sourceKey, 0);
      if (!sourceTab.pinned) {
        gBrowser?.pinTab?.(sourceTab);
      }
      workspaces?.syncTab?.(sourceTab, windowId, {
        nowMs: sourceTab.selected ? Date.now() : 0,
      });
      bridge?.saveState?.();
      onRender();
      return true;
    },

    onDropTabOnEssentials(sourceKey) {
      const sourceTab = workspaces?.findTabByKey?.(gBrowser, sourceKey);
      if (!sourceTab) {
        return false;
      }
      bridge?.setTabFolder?.(sourceKey, 0);
      sourceTab.setAttribute?.("data-bloodhound-essential", "true");
      bridge?.setEssential?.(
        sourceKey,
        sourceTab.label || "",
        sourceTab.linkedBrowser?.currentURI?.spec || "",
        getTabContainerId(sourceTab),
        true
      );
      workspaces?.syncTab?.(sourceTab, windowId, {
        nowMs: sourceTab.selected ? Date.now() : 0,
      });
      bridge?.saveState?.();
      onRender();
      return true;
    },

    onDropTabOnWorkspace(sourceKey, workspaceId) {
      const sourceTab = workspaces?.findTabByKey?.(gBrowser, sourceKey);
      const wsId = Number(workspaceId);
      if (!sourceTab || !Number.isFinite(wsId) || wsId <= 0) {
        return false;
      }
      const wasEssential = isEssentialTab(sourceTab);
      const essentialMeta = wasEssential
        ? {
            title: sourceTab.label || "",
            url: sourceTab.linkedBrowser?.currentURI?.spec || "",
            cid: getTabContainerId(sourceTab),
          }
        : null;
      const res = workspaces?.moveTabToWorkspace?.(sourceTab, wsId, windowId, gBrowser);
      if (res?.ok) {
        if (wasEssential) {
          bridge?.setEssential?.(
            sourceKey,
            essentialMeta.title,
            essentialMeta.url,
            essentialMeta.cid,
            false
          );
          if (!res.reopened && res.tab) {
            res.tab.removeAttribute?.("data-bloodhound-essential");
            res.tab.removeAttribute?.("bloodhound-essential");
            if (res.tab.essential) {
              res.tab.essential = false;
            }
            workspaces?.syncTab?.(res.tab, windowId, { workspaceId: wsId });
            workspaces?.applyVisibility?.(
              gBrowser,
              workspaces.getActiveWorkspaceId?.(windowId)
            );
          }
        }
        bridge?.saveState?.();
        onRender();
        return true;
      }
      return false;
    },
  };
}

function copyTextToClipboard(text) {
  const value = String(text ?? "");
  if (!value) {
    return false;
  }
  const fallbackCopy = () => {
    try {
      const helper = globalThis.Cc?.["@mozilla.org/widget/clipboardhelper;1"]?.getService(
        globalThis.Ci?.nsIClipboardHelper
      );
      if (helper?.copyString) {
        helper.copyString(value);
        return true;
      }
    } catch {
      // Ignore clipboard fallback errors.
    }
    return false;
  };
  try {
    if (typeof globalThis.navigator?.clipboard?.writeText === "function") {
      const result = globalThis.navigator.clipboard.writeText(value);
      if (result && typeof result.catch === "function") {
        result.catch(() => {
          fallbackCopy();
        });
      }
      return true;
    }
  } catch {
    // Fall through to nsIClipboardHelper.
  }
  return fallbackCopy();
}

function bootstrapInFirefox() {
  if (
    typeof globalThis.ChromeUtils?.importESModule !== "function" ||
    !globalThis.document
  ) {
    return;
  }

  // Mark root immediately so CSS avoids expensive :root:has(...) invalidations.
  globalThis.document.documentElement?.setAttribute?.("data-bloodhound", "true");

  const start = () => {
    if (!globalThis.gBrowser) {
      logBloodhound("warn", "gBrowser unavailable; skipping bootstrap");
      return;
    }
    try {
      const { BloodhoundBridge } = globalThis.ChromeUtils.importESModule(
        "chrome://bloodhound/content/modules/BloodhoundBridge.sys.mjs"
      );
      const { createBloodhoundWorkspaces, getTabContainerId } = globalThis.ChromeUtils.importESModule(
        "chrome://bloodhound/content/modules/BloodhoundWorkspaces.sys.mjs"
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
      let splitViewInstance = null;
      const ensureSplitView = () => {
        if (!splitViewInstance) {
          const { createBloodhoundSplitView } = globalThis.ChromeUtils.importESModule(
            "chrome://bloodhound/content/modules/BloodhoundSplitView.sys.mjs"
          );
          splitViewInstance = createBloodhoundSplitView({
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
        }
        return splitViewInstance;
      };
      const splitView = {
        getState: () => (splitViewInstance ? splitViewInstance.getState() : { panes: [] }),
        createSplit: (...args) => ensureSplitView().createSplit(...args),
        addPane: (...args) => ensureSplitView().addPane(...args),
        removePane: (...args) => splitViewInstance?.removePane(...args),
        dissolve: (...args) => splitViewInstance?.dissolve(...args),
        focusPane: (...args) => splitViewInstance?.focusPane(...args),
      };
      let suspender = null;

      const getSessionStore = () => {
        if (globalThis.SessionStore) {
          return globalThis.SessionStore;
        }
        try {
          return globalThis.ChromeUtils.importESModule(
            "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs"
          ).SessionStore;
        } catch {
          return null;
        }
      };

      const onPromoteEssential = (item) => {
        if (!item?.tab || !item?.key) {
          return;
        }
        item.tab.setAttribute?.("data-bloodhound-essential", "true");
        BloodhoundBridge.setEssential?.(
          item.key,
          item.title || item.tab.label || "",
          item.url || item.tab.linkedBrowser?.currentURI?.spec || "",
          getTabContainerId(item.tab),
          true
        );
        workspaces.syncTab(item.tab, windowId, {
          nowMs: item.tab.selected ? Date.now() : 0,
        });
        BloodhoundBridge.saveState?.();
        renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
      };

      const onRemoveEssential = (item) => {
        removeEssentialItem(item, {
          workspaces,
          bridge: BloodhoundBridge,
          gBrowser: globalThis.gBrowser,
          windowId,
          onRender: () => renderSidebarSections(workspaces.getActiveWorkspaceId(windowId)),
        });
      };

      const renderSidebarSections = (activeWsId) => {
        const activeId = activeWsId ?? workspaces.getActiveWorkspaceId(windowId);
        const tabs = globalThis.gBrowser?.tabs ?? [];
        const activeTab = globalThis.gBrowser?.selectedTab ?? null;
        const activeKey = activeTab && !activeTab.closing ? workspaces.getTabKey(activeTab) : "";
        const persistedEssentials = BloodhoundBridge.listEssentials?.() ?? [];
        const { essentials, pinned, regularTabs } = collectSidebarSections(tabs, activeId, {
          getTabKey: (tab) => workspaces.getTabKey(tab),
          getWorkspaceForContainer: (cid) => workspaces.getWorkspaceForContainer(cid),
          getWorkspaceForTab: (tab) => workspaces.getWorkspaceForTab(tab),
          getTabContainerId,
          persistedEssentials,
        });
        controller.renderEssentials(essentials, { onRemove: onRemoveEssential });
        controller.renderPinnedTabs(pinned, {
          onSelect: (item) => {
            if (item.tab) {
              globalThis.gBrowser.selectedTab = item.tab;
            }
          },
          onPromoteEssential,
          onUnpin: (item) => {
            if (item.tab) {
              globalThis.gBrowser.unpinTab?.(item.tab);
              workspaces.syncTab(item.tab, windowId, {
                nowMs: item.tab.selected ? Date.now() : 0,
              });
              renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
            }
          },
        });
        const folders = BloodhoundBridge.isReady
          ? BloodhoundBridge.listFolders?.(activeId) ?? []
          : [];
        const tabFolderMap = BloodhoundBridge.isReady
          ? BloodhoundBridge.getTabFolders?.(activeId) ?? {}
          : {};
        controller.renderTabList(regularTabs, {
          activeKey,
          folders,
          tabFolderMap,
          onSelect: (item) => {
            if (item.tab) {
              globalThis.gBrowser.selectedTab = item.tab;
            }
          },
          onPin: (item) => {
            if (item.tab) {
              globalThis.gBrowser.pinTab?.(item.tab);
              workspaces.syncTab(item.tab, windowId, {
                nowMs: item.tab.selected ? Date.now() : 0,
              });
              renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
            }
          },
          onSplit: (item) => {
            if (!item.tab) {
              return;
            }
            const wsId = workspaces.getActiveWorkspaceId(windowId);
            const st = splitView.getState();
            if (st.panes.length >= 2 && !st.panes.includes(item.key)) {
              splitView.addPane(item.key);
            } else if (activeKey && activeKey !== item.key) {
              splitView.createSplit(windowId, wsId, [activeKey, item.key]);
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
          onCreateFolder: BloodhoundBridge.isReady
            ? () => {
                const rawName = promptBloodhoundText("New Folder", "Folder name:", "");
                const name = String(rawName ?? "").trim();
                if (!name) {
                  return;
                }
                const wsId = workspaces.getActiveWorkspaceId(windowId);
                const res = BloodhoundBridge.createFolder?.(wsId, name);
                if (res?.ok) {
                  BloodhoundBridge.saveState?.();
                  renderSidebarSections(wsId);
                }
              }
            : undefined,
          onToggleFolder: (folder) => {
            if (!folder || !BloodhoundBridge.isReady) {
              return;
            }
            const res = BloodhoundBridge.setFolderCollapsed?.(folder.id, !folder.collapsed);
            if (res?.ok) {
              BloodhoundBridge.saveState?.();
              renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
            }
          },
          onRenameFolder: (folder) => {
            if (!folder || !BloodhoundBridge.isReady) {
              return;
            }
            const rawName = promptBloodhoundText(
              "Rename Folder",
              "Folder name:",
              folder.name || ""
            );
            const name = String(rawName ?? "").trim();
            if (!name || name === folder.name) {
              return;
            }
            const res = BloodhoundBridge.renameFolder?.(folder.id, name);
            if (res?.ok) {
              BloodhoundBridge.saveState?.();
              renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
            }
          },
          onDeleteFolder: (folder) => {
            if (!folder || !BloodhoundBridge.isReady) {
              return;
            }
            const res = BloodhoundBridge.deleteFolder?.(folder.id);
            if (res?.ok) {
              BloodhoundBridge.saveState?.();
              renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
            }
          },
        });
        controller.renderWorkspaces(activeId);
      };

      const dragHandlers = createSidebarDragHandlers({
        workspaces,
        bridge: BloodhoundBridge,
        gBrowser: globalThis.gBrowser,
        windowId,
        getTabContainerId,
        onRender: () => renderSidebarSections(workspaces.getActiveWorkspaceId(windowId)),
      });

      // Point about:newtab to Bloodhound's clean Obsidian Precision new tab page.
      const controller = createSidebarController({
        bridge: BloodhoundBridge,
        ...dragHandlers,
        getSearchUrl: (query) => {
          try {
            const engine = globalThis.Services?.search?.defaultEngine;
            return engine?.getSubmission?.(query)?.uri?.spec ?? null;
          } catch {
            return null;
          }
        },
        onOpenUrl: (url) => {
          const created = workspaces.openTabInActiveWorkspace(
            windowId,
            url,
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
        onCheckUpdates: () => {
          updatePill?.notifyManualCheck?.();
          updater?.checkForUpdates?.({ force: true });
        },
        onSwitchWorkspace: (id) => {
          workspaces.switchWorkspace(windowId, id, globalThis.gBrowser);
          renderSidebarSections(id);
        },
        onCycleWorkspace: (delta) => {
          const list = BloodhoundBridge.isReady
            ? BloodhoundBridge.listWorkspaces?.() ?? []
            : [];
          if (list.length < 2) {
            return;
          }
          const currentId = workspaces.getActiveWorkspaceId(windowId);
          const currentIdx = list.findIndex((ws) => ws.id === currentId);
          const baseIdx = currentIdx >= 0 ? currentIdx : 0;
          const next = list[(baseIdx + delta + list.length) % list.length];
          if (next && next.id !== currentId) {
            workspaces.switchWorkspace(windowId, next.id, globalThis.gBrowser);
            renderSidebarSections(next.id);
          }
        },
        onCopyActiveUrl: () => {
          const activeTab = globalThis.gBrowser?.selectedTab ?? null;
          const url = String(activeTab?.linkedBrowser?.currentURI?.spec ?? "").trim();
          if (!url) {
            return false;
          }
          return copyTextToClipboard(url);
        },
        onTogglePinActiveTab: () => {
          const activeTab = globalThis.gBrowser?.selectedTab ?? null;
          if (!activeTab || activeTab.closing) {
            return;
          }
          if (activeTab.pinned) {
            globalThis.gBrowser.unpinTab?.(activeTab);
          } else {
            const activeKey = workspaces.getTabKey(activeTab);
            if (activeKey && BloodhoundBridge.isReady) {
              BloodhoundBridge.setTabFolder?.(activeKey, 0);
            }
            globalThis.gBrowser.pinTab?.(activeTab);
          }
          workspaces.syncTab(activeTab, windowId, {
            nowMs: activeTab.selected ? Date.now() : 0,
          });
          if (BloodhoundBridge.isReady) {
            BloodhoundBridge.saveState?.();
          }
          renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
        },
        onCreateWorkspace: () => {
          const rawName = promptBloodhoundText("New Workspace", "Workspace name:", "");
          const name = String(rawName ?? "").trim();
          if (!name) {
            return;
          }
          const created = workspaces.createWorkspace({ name });
          if (created?.ok) {
            workspaces.switchWorkspace(windowId, created.id, globalThis.gBrowser);
            BloodhoundBridge.saveState();
            renderSidebarSections(created.id);
          }
        },
        onSplitActive: () => {
          const st = splitView.getState();
          if (st.panes.length >= 2) {
            splitView.dissolve();
            return;
          }
          const activeId = workspaces.getActiveWorkspaceId(windowId);
          const { regularTabs } = collectSidebarSections(
            globalThis.gBrowser?.tabs ?? [],
            activeId,
            {
              getTabKey: (tab) => workspaces.getTabKey(tab),
              getWorkspaceForContainer: (cid) => workspaces.getWorkspaceForContainer(cid),
              getWorkspaceForTab: (tab) => workspaces.getWorkspaceForTab(tab),
              getTabContainerId,
            }
          );
          const activeTab = globalThis.gBrowser?.selectedTab ?? null;
          const activeKey = activeTab && !activeTab.closing ? workspaces.getTabKey(activeTab) : "";
          const other = regularTabs.find((entry) => entry.key !== activeKey);
          if (activeKey && other) {
            splitView.createSplit(windowId, activeId, [activeKey, other.key]);
          }
        },
        onOpenEssential: (item) => {
          openEssentialItem(item, {
            workspaces,
            bridge: BloodhoundBridge,
            gBrowser: globalThis.gBrowser,
            windowId,
            sessionStore: getSessionStore(),
            triggeringPrincipal:
              globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.(),
            onRender: () => renderSidebarSections(workspaces.getActiveWorkspaceId(windowId)),
          });
        },
        onActivateResult: (item) =>
          activateQuickSwitcherResult(item, {
            workspaces,
            bridge: BloodhoundBridge,
            gBrowser: globalThis.gBrowser,
            windowId,
            onRender: (wsId) =>
              renderSidebarSections(wsId ?? workspaces.getActiveWorkspaceId(windowId)),
            onOpenEssential: (ess) => {
              const persisted =
                BloodhoundBridge.listEssentials?.().find((e) => e.key === ess.key) ?? ess;
              openEssentialItem(persisted, {
                workspaces,
                bridge: BloodhoundBridge,
                gBrowser: globalThis.gBrowser,
                windowId,
                sessionStore: getSessionStore(),
                triggeringPrincipal:
                  globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.(),
                onRender: () => renderSidebarSections(workspaces.getActiveWorkspaceId(windowId)),
              });
            },
            onOpenUrl: (url) => {
              const created = workspaces.openTabInActiveWorkspace(
                windowId,
                url,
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
          }),
      });

      let renderScheduled = false;
      let renderRafId = null;
      const scheduleRender = (wsId = null) => {
        if (renderScheduled) {
          return;
        }
        const raf = globalThis.window?.requestAnimationFrame;
        if (typeof raf !== "function") {
          renderSidebarSections(wsId ?? workspaces.getActiveWorkspaceId(windowId));
          return;
        }
        renderScheduled = true;
        renderRafId = raf(() => {
          renderScheduled = false;
          renderRafId = null;
          renderSidebarSections(wsId ?? workspaces.getActiveWorkspaceId(windowId));
        });
      };

      // Override about:newtab immediately so even the first new tab uses Bloodhound's page.
      try {
        const { AboutNewTab } = globalThis.ChromeUtils.importESModule(
          "resource:///modules/AboutNewTab.sys.mjs"
        );
        if (AboutNewTab && AboutNewTab.newTabURL !== BLOODHOUND_NEWTAB_URL) {
          AboutNewTab.newTabURL = BLOODHOUND_NEWTAB_URL;
        }
      } catch (err) {
        logBloodhound("warn", `AboutNewTab override skipped: ${err?.message ?? String(err)}`);
      }

      workspaces.reconcileContainers();
      workspaces.reconcileWindowTabs(windowId, globalThis.gBrowser);
      controller.init();
      renderSidebarSections(workspaces.getActiveWorkspaceId(windowId));
      const lifecycle = wireWindowLifecycle({
        gBrowser: globalThis.gBrowser,
        window: globalThis.window,
        windowId,
        workspaces,
        splitView,
        bridge: BloodhoundBridge,
        onRender: () => scheduleRender(),
        setTimeoutFn: (fn, ms) => globalThis.window.setTimeout(fn, ms),
        clearTimeoutFn: (id) => globalThis.window.clearTimeout(id),
      });

      let stopExtObserver = () => {};
      let updater = null;
      let updatePill = null;
      let unloaded = false;
      const runDeferredStartup = () => {
        if (unloaded) {
          return;
        }
        stopExtObserver = observeExtensionToolbarWidgets(globalThis.document);
        const { createBloodhoundSuspender } = globalThis.ChromeUtils.importESModule(
          "chrome://bloodhound/content/modules/BloodhoundSuspender.sys.mjs"
        );
        suspender = createBloodhoundSuspender({
          bridge: BloodhoundBridge,
          gBrowser: globalThis.gBrowser,
          findTabByKey: (key) => workspaces.findTabByKey(globalThis.gBrowser, key),
        });
        suspender.start();
        try {
          const { getSharedBloodhoundUpdater } = globalThis.ChromeUtils.importESModule(
            "chrome://bloodhound/content/modules/BloodhoundUpdater.sys.mjs"
          );
          updater = getSharedBloodhoundUpdater({
            setIntervalFn: (fn, ms) => globalThis.window.setInterval(fn, ms),
            clearIntervalFn: (id) => globalThis.window.clearInterval(id),
          });
          updatePill = createUpdatePillController({
            document: globalThis.document,
            updater,
            onOpenUrl: (url) => {
              workspaces.openTabInActiveWorkspace(windowId, url, globalThis.gBrowser, {
                triggeringPrincipal:
                  globalThis.Services?.scriptSecurityManager?.getSystemPrincipal?.(),
              });
            },
            setTimeoutFn: (fn, ms) => globalThis.window.setTimeout(fn, ms),
            clearTimeoutFn: (id) => globalThis.window.clearTimeout(id),
          });
          updatePill.init();
          updater.start();
        } catch (err) {
          logBloodhound("warn", `BloodhoundUpdater init skipped: ${err?.message ?? String(err)}`);
        }
        if (globalThis.BloodhoundUI) {
          globalThis.BloodhoundUI.suspender = suspender;
          globalThis.BloodhoundUI.updater = updater;
        }
        lifecycle.scheduleSave();
        logBloodhound("info", "deferred startup complete");
      };

      if (typeof globalThis.ChromeUtils?.idleDispatch === "function") {
        globalThis.ChromeUtils.idleDispatch(runDeferredStartup);
      } else if (typeof globalThis.window?.setTimeout === "function") {
        globalThis.window.setTimeout(runDeferredStartup, 0);
      } else {
        runDeferredStartup();
      }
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
          unloaded = true;
          if (renderRafId !== null) {
            globalThis.window?.cancelAnimationFrame?.(renderRafId);
            renderRafId = null;
          }
          stopExtObserver();
          lifecycle.dispose();
          suspender?.stop();
          updatePill?.destroy();
          controller.destroy();
        },
        { once: true }
      );
    } catch (err) {
      logBloodhound("error", `bootstrap failed: ${err?.message ?? String(err)}`);
    }
  };

  const startAfterPaint = () => {
    const rawOs = globalThis.Services?.appinfo?.OS ?? "";
    const osTag = rawOs === "Linux" ? "linux" : rawOs === "WINNT" ? "windows" : "macos";
    globalThis.document?.documentElement?.setAttribute?.("data-os", osTag);
    // Mount single-toolbar slots immediately so there is no layout flash,
    // then defer ctypes.open / FFI / workspace init to the next animation frame
    // so the browser's first paint is never blocked.
    mountSingleToolbarSlots(globalThis.document);
    if (typeof globalThis.window?.requestAnimationFrame === "function") {
      globalThis.window.requestAnimationFrame(() => start());
    } else {
      start();
    }
  };

  if (globalThis.gBrowser && globalThis.document.readyState !== "loading") {
    startAfterPaint();
  } else if (globalThis.window?.addEventListener) {
    globalThis.window.addEventListener("load", startAfterPaint, { once: true });
  } else {
    globalThis.document.addEventListener("DOMContentLoaded", startAfterPaint, { once: true });
  }
}

export function createUpdatePillController(deps = {}) {
  const getDoc = () => deps.document ?? globalThis.document ?? null;
  const updater = deps.updater ?? null;
  const os =
    deps.os ??
    (globalThis.Services?.appinfo?.OS === "Linux"
      ? "linux"
      : globalThis.Services?.appinfo?.OS === "WINNT"
        ? "windows"
        : "macos");
  const onOpenUrl = deps.onOpenUrl ?? (() => {});
  const setTimeoutFn =
    deps.setTimeoutFn ?? ((fn, ms) => globalThis.setTimeout?.(fn, ms));
  const clearTimeoutFn =
    deps.clearTimeoutFn ?? ((id) => globalThis.clearTimeout?.(id));

  let pill = null;
  let unsubscribe = null;
  let hideToastTimer = null;
  let showManualToast = false;

  function clearToastTimer() {
    if (hideToastTimer !== null) {
      clearTimeoutFn(hideToastTimer);
      hideToastTimer = null;
    }
  }

  function ensurePill() {
    const doc = getDoc();
    if (!doc?.getElementById || !doc?.createElement) {
      return null;
    }
    const existing = doc.getElementById("bloodhound-update-pill");
    if (existing) {
      pill = existing;
      return pill;
    }
    const sidebar = doc.getElementById("bloodhound-sidebar");
    if (!sidebar) {
      return null;
    }
    const el = doc.createElement("div");
    el.id = "bloodhound-update-pill";
    el.setAttribute("id", "bloodhound-update-pill");
    el.setAttribute("role", "status");
    el.hidden = true;
    const ws = doc.getElementById("bloodhound-workspace-switcher");
    if (ws && typeof sidebar.insertBefore === "function") {
      sidebar.insertBefore(el, ws);
    } else {
      sidebar.appendChild(el);
    }
    pill = el;
    return pill;
  }

  function render(state) {
    const doc = getDoc();
    const host = ensurePill();
    if (!host || !doc?.createElement || !state) {
      return;
    }
    clearToastTimer();
    const status = state.status || "idle";
    host.setAttribute("data-status", status);

    if (status === "idle" || (status === "up_to_date" && !showManualToast)) {
      host.hidden = true;
      host.replaceChildren();
      return;
    }

    const nodes = [];
    const primary = doc.createElement("button");
    primary.className = "bloodhound-update-btn";
    primary.setAttribute("type", "button");

    if (status === "checking") {
      primary.textContent = "Checking for updates…";
      nodes.push(primary);
    } else if (status === "up_to_date") {
      showManualToast = false;
      primary.textContent = `Up to date (v${state.currentVersion || "0.1.0"})`;
      nodes.push(primary);
      hideToastTimer = setTimeoutFn(() => {
        hideToastTimer = null;
        if (pill) {
          pill.hidden = true;
        }
      }, 4000);
    } else if (status === "available") {
      showManualToast = false;
      primary.textContent = `Update v${state.availableVersion}`;
      primary.addEventListener("click", () => updater?.downloadUpdate?.());
      const dismiss = doc.createElement("button");
      dismiss.className = "bloodhound-update-dismiss";
      dismiss.setAttribute("type", "button");
      dismiss.setAttribute("title", "Dismiss update");
      dismiss.textContent = "×";
      dismiss.addEventListener("click", (evt) => {
        evt?.stopPropagation?.();
        updater?.dismissUpdate?.();
      });
      nodes.push(primary, dismiss);
    } else if (status === "downloading") {
      const pct = Math.max(0, Math.min(100, Number(state.progress ?? 0)));
      primary.textContent = `Updating… ${pct}%`;
      const bar = doc.createElement("div");
      bar.className = "bloodhound-update-progress";
      bar.style.width = `${pct}%`;
      nodes.push(primary, bar);
    } else if (status === "ready") {
      primary.textContent = "Restart to update";
      primary.addEventListener("click", () => updater?.applyUpdateAndRestart?.());
      nodes.push(primary);
    } else if (status === "read_only") {
      primary.textContent =
        os === "linux"
          ? "Update available — open release"
          : os === "windows"
            ? "Download update to install"
            : "Move to Applications to update";
      primary.addEventListener("click", () => {
        if (state.releaseUrl) {
          onOpenUrl(state.releaseUrl);
        }
      });
      nodes.push(primary);
    } else if (status === "error") {
      primary.textContent = "Update failed — Retry";
      primary.addEventListener("click", () => updater?.checkForUpdates?.({ force: true }));
      nodes.push(primary);
    } else {
      host.hidden = true;
      host.replaceChildren();
      return;
    }

    host.hidden = false;
    host.replaceChildren(...nodes);
  }

  return {
    init() {
      ensurePill();
      if (updater?.subscribe) {
        unsubscribe = updater.subscribe((st) => render(st));
      }
      if (updater?.getState) {
        render(updater.getState());
      }
    },
    notifyManualCheck() {
      showManualToast = true;
    },
    destroy() {
      clearToastTimer();
      unsubscribe?.();
      unsubscribe = null;
      pill?.remove?.();
      pill = null;
    },
  };
}

bootstrapInFirefox();
