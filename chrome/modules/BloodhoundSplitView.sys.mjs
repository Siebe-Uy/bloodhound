// Flat horizontal Split View controller (1..=4 native <browser> panes).
// Keeps native <browser> elements in #tabbrowser-tabpanels so focus and DevTools stay intact.

import { BH_ERR, BH_OK } from "./BloodhoundBridge.sys.mjs";

export const MAX_SPLIT_PANES = 4;
export const MIN_PANE_RATIO = 0.1;
export const SPLIT_ACTIVE_CLASS = "bloodhound-split-active";
export const SPLIT_DIVIDER_CLASS = "bloodhound-split-divider";

function normalizeRatios(ratios) {
  if (!Array.isArray(ratios) || ratios.length === 0) {
    return null;
  }
  const n = ratios.length;
  let total = 0;
  for (const r of ratios) {
    if (typeof r !== "number" || !Number.isFinite(r) || r <= 0) {
      return null;
    }
    total += r;
  }
  if (!Number.isFinite(total) || total <= 0 || n * MIN_PANE_RATIO > 1) {
    return null;
  }
  // Iterative clamp matching core/src/state.blood::normalize_ratios so UI flex ratios stay synced.
  const base = ratios.map((r) => r / total);
  const out = [...base];
  const clamped = Array.from({ length: n }, () => false);
  while (true) {
    let clampedCount = 0;
    let freeSum = 0;
    for (let i = 0; i < n; i += 1) {
      if (clamped[i]) {
        clampedCount += 1;
      } else {
        freeSum += base[i];
      }
    }
    const remaining = 1 - clampedCount * MIN_PANE_RATIO;
    if (remaining <= 0 || freeSum <= 0) {
      break;
    }
    const scale = remaining / freeSum;
    let changed = false;
    for (let i = 0; i < n; i += 1) {
      if (!clamped[i]) {
        const scaled = base[i] * scale;
        if (scaled < MIN_PANE_RATIO) {
          out[i] = MIN_PANE_RATIO;
          clamped[i] = true;
          changed = true;
        } else {
          out[i] = scaled;
        }
      }
    }
    if (!changed) {
      break;
    }
  }
  return out.map((r) => Number(r.toFixed(4)));
}

function equalRatios(count) {
  if (count <= 0) {
    return [];
  }
  const share = Number((1 / count).toFixed(4));
  return Array.from({ length: count }, () => share);
}

export function createBloodhoundSplitView(deps = {}) {
  const bridge = deps.bridge ?? null;
  const getDoc = () => deps.document ?? globalThis.document ?? null;
  const getPaneElement = deps.getPaneElement ?? (() => null);
  const getFocusElement = deps.getFocusElement ?? getPaneElement;

  let state = {
    windowId: 1,
    workspaceId: 1,
    splitId: null,
    panes: [],
    ratios: [],
    focusedKey: null,
  };
  let activeDividers = [];

  function getContainer() {
    return getDoc()?.getElementById?.("tabbrowser-tabpanels") ?? null;
  }

  function clearDividers() {
    for (const div of activeDividers) {
      div.remove?.();
    }
    activeDividers = [];
  }

  function clearPaneStyles(key) {
    const el = getPaneElement(key);
    if (!el) {
      return;
    }
    if (el.style) {
      el.style.flex = "";
    }
    el.removeAttribute?.("data-bloodhound-split-pane");
    el.removeAttribute?.("data-bloodhound-split-focused");
  }

  function attachDividerDrag(divider, index, container) {
    if (typeof divider.addEventListener !== "function") {
      return;
    }
    divider.addEventListener("pointerdown", (downEvt) => {
      downEvt.preventDefault?.();
      const rect = container.getBoundingClientRect?.();
      const totalWidth = rect?.width || 0;
      if (totalWidth <= 0) {
        return;
      }
      const startX = downEvt.clientX ?? 0;
      const startRatios = [...state.ratios];
      const doc = getDoc();
      if (!doc?.addEventListener) {
        return;
      }

      const onMove = (moveEvt) => {
        const deltaRatio = ((moveEvt.clientX ?? 0) - startX) / totalWidth;
        const left = startRatios[index] + deltaRatio;
        const pairSum = startRatios[index] + startRatios[index + 1];
        const clampedLeft = Math.max(
          MIN_PANE_RATIO,
          Math.min(pairSum - MIN_PANE_RATIO, left)
        );
        const clampedRight = pairSum - clampedLeft;
        const next = [...startRatios];
        next[index] = clampedLeft;
        next[index + 1] = clampedRight;
        if (next.every((r) => r >= MIN_PANE_RATIO - 0.001)) {
          splitView.resizePanes(next);
        }
      };

      const onEnd = () => {
        doc.removeEventListener?.("pointermove", onMove);
        doc.removeEventListener?.("pointerup", onEnd);
        doc.removeEventListener?.("pointercancel", onEnd);
      };

      doc.addEventListener("pointermove", onMove);
      doc.addEventListener("pointerup", onEnd);
      doc.addEventListener("pointercancel", onEnd);
    });
  }

  function renderLayout() {
    const container = getContainer();
    const doc = getDoc();
    clearDividers();

    if (!container) {
      return;
    }

    if (state.panes.length < 2) {
      container.classList?.remove?.(SPLIT_ACTIVE_CLASS);
      container.removeAttribute?.("data-bloodhound-split-count");
      for (const key of state.panes) {
        clearPaneStyles(key);
      }
      return;
    }

    container.classList?.add?.(SPLIT_ACTIVE_CLASS);
    container.setAttribute?.(
      "data-bloodhound-split-count",
      String(state.panes.length)
    );

    for (let i = 0; i < state.panes.length; i += 1) {
      const key = state.panes[i];
      const el = getPaneElement(key);
      if (!el) {
        continue;
      }
      el.setAttribute?.("data-bloodhound-split-pane", "true");
      if (el.style) {
        el.style.flex = `${state.ratios[i]} 1 0%`;
      }
      if (key === state.focusedKey) {
        el.setAttribute?.("data-bloodhound-split-focused", "true");
      } else {
        el.removeAttribute?.("data-bloodhound-split-focused");
      }

      if (i < state.panes.length - 1 && (doc?.createElementNS || doc?.createElement) && el.parentNode === container) {
        const divider = doc.createElementNS
          ? doc.createElementNS("http://www.w3.org/1999/xhtml", "div")
          : doc.createElement("div");
        divider.className = SPLIT_DIVIDER_CLASS;
        divider.setAttribute?.("role", "separator");
        divider.setAttribute?.("aria-orientation", "vertical");
        divider.setAttribute?.("data-divider-index", String(i));
        attachDividerDrag(divider, i, container);
        container.insertBefore?.(divider, el.nextSibling ?? null);
        activeDividers.push(divider);
      }
    }
  }

  function mutateCore(op) {
    if (!bridge?.isReady) {
      return { ok: true, code: BH_OK, splitId: state.splitId };
    }
    return bridge.mutateSplit(state.windowId, state.workspaceId, op);
  }

  const splitView = {
    getState() {
      return {
        windowId: state.windowId,
        workspaceId: state.workspaceId,
        splitId: state.splitId,
        panes: [...state.panes],
        ratios: [...state.ratios],
        focusedKey: state.focusedKey,
      };
    },

    createSplit(windowId, workspaceId, tabKeys) {
      const unique = [...new Set(tabKeys ?? [])];
      if (unique.length !== (tabKeys?.length ?? 0)) {
        return { ok: false, code: BH_ERR.DUPLICATE_TAB, error: "duplicate-tab" };
      }
      if (unique.length > MAX_SPLIT_PANES) {
        return { ok: false, code: BH_ERR.SPLIT_LIMIT, error: "split-limit" };
      }
      if (unique.length < 2) {
        return { ok: false, code: BH_ERR.INVALID_RATIO, error: "need-two-panes" };
      }

      if (state.panes.length >= 2 || state.splitId !== null) {
        splitView.dissolve();
      } else {
        for (const oldKey of state.panes) {
          clearPaneStyles(oldKey);
        }
      }

      state = {
        windowId,
        workspaceId,
        splitId: null,
        panes: unique,
        ratios: equalRatios(unique.length),
        focusedKey: unique[0],
      };

      const coreRes = mutateCore({ op: "create", tab_keys: unique });
      if (!coreRes.ok) {
        state = {
          windowId,
          workspaceId,
          splitId: null,
          panes: [],
          ratios: [],
          focusedKey: null,
        };
        renderLayout();
        return coreRes;
      }

      state.splitId = coreRes.splitId ?? null;
      renderLayout();
      return { ok: true, code: BH_OK, splitId: state.splitId };
    },

    addPane(tabKey) {
      if (state.panes.length === 0) {
        return { ok: false, code: BH_ERR.NOT_FOUND, error: "no-active-split" };
      }
      if (state.panes.includes(tabKey)) {
        return { ok: false, code: BH_ERR.DUPLICATE_TAB, error: "duplicate-tab" };
      }
      if (state.panes.length >= MAX_SPLIT_PANES) {
        return { ok: false, code: BH_ERR.SPLIT_LIMIT, error: "split-limit" };
      }

      const op = { op: "add", tab_key: tabKey };
      if (state.splitId !== null) {
        op.split_id = state.splitId;
      }
      const coreRes = mutateCore(op);
      if (!coreRes.ok) {
        return coreRes;
      }

      state.panes.push(tabKey);
      state.ratios = equalRatios(state.panes.length);
      renderLayout();
      return { ok: true, code: BH_OK, count: state.panes.length };
    },

    removePane(tabKey) {
      const idx = state.panes.indexOf(tabKey);
      if (idx === -1) {
        return { ok: false, code: BH_ERR.NOT_FOUND, error: "not-found" };
      }

      const op = { op: "remove", tab_key: tabKey };
      if (state.splitId !== null) {
        op.split_id = state.splitId;
      }
      const coreRes = mutateCore(op);
      if (!coreRes.ok) {
        return coreRes;
      }

      clearPaneStyles(tabKey);
      state.panes.splice(idx, 1);
      if (state.focusedKey === tabKey) {
        state.focusedKey = state.panes[0] ?? null;
      }

      if (state.panes.length < 2) {
        const remaining = [...state.panes];
        state.ratios = remaining.length === 1 ? [1] : [];
        state.splitId = null;
        renderLayout();
        state.panes = [];
        state.ratios = [];
        state.focusedKey = null;
        return { ok: true, code: BH_OK, dissolved: true };
      }

      state.ratios = equalRatios(state.panes.length);
      renderLayout();
      return { ok: true, code: BH_OK, dissolved: false };
    },

    resizePanes(ratios) {
      if (state.panes.length < 2 || ratios?.length !== state.panes.length) {
        return { ok: false, code: BH_ERR.INVALID_RATIO, error: "invalid-ratio" };
      }
      const normalized = normalizeRatios(ratios);
      if (!normalized) {
        return { ok: false, code: BH_ERR.INVALID_RATIO, error: "invalid-ratio" };
      }

      const op = { op: "resize", ratios: normalized };
      if (state.splitId !== null) {
        op.split_id = state.splitId;
      }
      const coreRes = mutateCore(op);
      if (!coreRes.ok) {
        return coreRes;
      }

      state.ratios = normalized;
      // Update flex ratios in place when dividers already match so active pointer drags keep capture.
      if (activeDividers.length === state.panes.length - 1) {
        for (let i = 0; i < state.panes.length; i += 1) {
          const el = getPaneElement(state.panes[i]);
          if (el?.style) {
            el.style.flex = `${normalized[i]} 1 0%`;
          }
        }
      } else {
        renderLayout();
      }
      return { ok: true, code: BH_OK, ratios: [...normalized] };
    },

    focusPane(tabKey) {
      if (!state.panes.includes(tabKey)) {
        return false;
      }
      state.focusedKey = tabKey;
      for (const key of state.panes) {
        const el = getPaneElement(key);
        if (!el) {
          continue;
        }
        if (key === tabKey) {
          el.setAttribute?.("data-bloodhound-split-focused", "true");
          const focusEl = getFocusElement(key) ?? el;
          focusEl.focus?.();
        } else {
          el.removeAttribute?.("data-bloodhound-split-focused");
        }
      }
      return true;
    },

    dissolve() {
      if (state.panes.length >= 2 || state.splitId !== null) {
        const op = { op: "dissolve" };
        if (state.splitId !== null) {
          op.split_id = state.splitId;
        }
        mutateCore(op);
      }
      const container = getContainer();
      clearDividers();
      for (const key of state.panes) {
        clearPaneStyles(key);
      }
      container?.classList?.remove?.(SPLIT_ACTIVE_CLASS);
      container?.removeAttribute?.("data-bloodhound-split-count");
      state = {
        windowId: state.windowId,
        workspaceId: state.workspaceId,
        splitId: null,
        panes: [],
        ratios: [],
        focusedKey: null,
      };
    },
  };

  return splitView;
}
