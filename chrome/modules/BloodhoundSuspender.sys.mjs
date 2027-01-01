// Smart tab suspender actuator: polls Blood core on interval and calls gBrowser.discardBrowser.
// All suspension heuristics live in libbloodhound.dylib.

import { TAB_KEY_ATTR } from "./BloodhoundWorkspaces.sys.mjs";

export const SUSPENDER_PREFS = Object.freeze({
  normalIdleMs: "bloodhound.suspender.normalIdleMs",
  warnIdleMs: "bloodhound.suspender.warnIdleMs",
  criticalIdleMs: "bloodhound.suspender.criticalIdleMs",
  pollIntervalMs: "bloodhound.suspender.pollIntervalMs",
});

const DEFAULTS = Object.freeze({
  normalIdleMs: 1800000,
  warnIdleMs: 300000,
  criticalIdleMs: 60000,
  pollIntervalMs: 30000,
});

function defaultGetIntPref(name, fallback) {
  const prefs = globalThis.Services?.prefs;
  if (!prefs?.getIntPref) {
    return fallback;
  }
  try {
    return prefs.getIntPref(name, fallback);
  } catch {
    return fallback;
  }
}

function defaultFindTabByKey(gBrowser, key) {
  const ss = globalThis.SessionStore;
  const tabs = gBrowser?.tabs ?? [];
  for (const tab of tabs) {
    const val =
      typeof ss?.getCustomTabValue === "function"
        ? ss.getCustomTabValue(tab, TAB_KEY_ATTR)
        : ss?.getTabValue?.(tab, TAB_KEY_ATTR);
    if (val === key) {
      return tab;
    }
  }
  return null;
}

function resolveTimers() {
  if (
    typeof globalThis.setInterval === "function" &&
    typeof globalThis.clearInterval === "function"
  ) {
    return {
      setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
      clearInterval: (id) => globalThis.clearInterval(id),
    };
  }
  if (typeof globalThis.ChromeUtils?.importESModule === "function") {
    const timer = globalThis.ChromeUtils.importESModule(
      "resource://gre/modules/Timer.sys.mjs"
    );
    return {
      setInterval: timer.setInterval,
      clearInterval: timer.clearInterval,
    };
  }
  return null;
}

export function createBloodhoundSuspender(deps = {}) {
  const bridge = deps.bridge ?? null;
  const getBrowser = () => deps.gBrowser ?? globalThis.gBrowser ?? null;
  const getIntPref = deps.getIntPref ?? defaultGetIntPref;
  const findTabByKey =
    deps.findTabByKey ?? ((key) => defaultFindTabByKey(getBrowser(), key));
  const resolvedTimers =
    deps.setIntervalFn && deps.clearIntervalFn ? null : resolveTimers();
  const setIntervalFn =
    deps.setIntervalFn ??
    ((fn, ms) => resolvedTimers?.setInterval(fn, ms) ?? null);
  const clearIntervalFn =
    deps.clearIntervalFn ?? ((id) => resolvedTimers?.clearInterval(id));

  let timerId = null;

  const suspender = {
    getThresholds() {
      return {
        normalMs: getIntPref(SUSPENDER_PREFS.normalIdleMs, DEFAULTS.normalIdleMs),
        warnMs: getIntPref(SUSPENDER_PREFS.warnIdleMs, DEFAULTS.warnIdleMs),
        criticalMs: getIntPref(
          SUSPENDER_PREFS.criticalIdleMs,
          DEFAULTS.criticalIdleMs
        ),
      };
    },

    getPollIntervalMs() {
      const value = getIntPref(
        SUSPENDER_PREFS.pollIntervalMs,
        DEFAULTS.pollIntervalMs
      );
      return Number.isFinite(value) && value > 0 ? value : DEFAULTS.pollIntervalMs;
    },

    pollOnce(nowMs = Date.now()) {
      const gBrowser = getBrowser();
      if (!bridge?.isReady || !gBrowser?.discardBrowser) {
        return { candidates: [], discarded: [], skipped: [] };
      }
      const candidates = bridge.pollSuspender(nowMs, suspender.getThresholds());
      const discarded = [];
      const skipped = [];

      for (const key of candidates) {
        const tab = findTabByKey(key);
        if (!tab || tab.hasAttribute?.("discarded")) {
          skipped.push(key);
          continue;
        }
        try {
          gBrowser.discardBrowser(tab);
          discarded.push(key);
        } catch {
          skipped.push(key);
        }
      }
      return { candidates, discarded, skipped };
    },

    start() {
      if (timerId !== null) {
        return;
      }
      timerId = setIntervalFn(() => {
        suspender.pollOnce(Date.now());
      }, suspender.getPollIntervalMs());
    },

    stop() {
      if (timerId === null) {
        return;
      }
      clearIntervalFn(timerId);
      timerId = null;
    },
  };

  return suspender;
}
