import {
  BENCHMARKS,
  RELEASES_API_URL,
  clampSplitRatio,
  computeDelta,
  detectPlatform,
  fuzzyScore,
  matchReleaseAssets,
} from './lib.js';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* --------------------------------------------------------------------------
   1. Theme Toggle (Obsidian Dark default / Crisp Alabaster Light)
   -------------------------------------------------------------------------- */
function initTheme() {
  const root = document.documentElement;
  const btn = document.querySelector('[data-theme-toggle]');
  let saved = null;
  try {
    saved = window.localStorage.getItem('bh-site-theme');
  } catch {
    saved = null;
  }

  const applyTheme = (theme) => {
    const next = theme === 'light' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    if (btn) {
      btn.setAttribute('aria-label', next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    }
    try {
      window.localStorage.setItem('bh-site-theme', next);
    } catch {
      // Storage unavailable (private mode or sandboxed frame)
    }
  };

  if (saved === 'light' || saved === 'dark') {
    applyTheme(saved);
  }

  btn?.addEventListener('click', () => {
    const current = root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });
}

/* --------------------------------------------------------------------------
   2. OS Detection & Live GitHub Release Asset Resolver
   -------------------------------------------------------------------------- */
async function initDownloads() {
  const detected = detectPlatform(navigator.userAgent, navigator.platform);
  const heroLink = document.querySelector('[data-hero-download]');
  const heroLabel = document.querySelector('[data-hero-download-label]');
  const versionEl = document.querySelector('[data-release-version]');
  const checksumsLink = document.querySelector('[data-checksums-link]');

  if (heroLabel) {
    heroLabel.textContent = detected.label;
  }

  if (detected.os !== 'unknown') {
    const card = document.querySelector(`[data-platform-card="${detected.os}"]`);
    card?.classList.add('is-detected');
  }

  let releaseData = null;
  try {
    const res = await fetch(RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (res.ok) {
      releaseData = await res.json();
    }
  } catch {
    releaseData = null;
  }

  const resolved = matchReleaseAssets(releaseData);
  if (resolved.tag && versionEl) {
    versionEl.textContent = `${resolved.tag} · Firefox 162.0.3 · Blood v0.0.30`;
  }
  if (checksumsLink) {
    checksumsLink.href = resolved.checksumsUrl;
  }

  if (heroLink) {
    const primaryAsset = detected.assetKey ? resolved.assets[detected.assetKey] : null;
    heroLink.href = primaryAsset ? primaryAsset.url : resolved.fallbackUrl;
  }

  document.querySelectorAll('[data-asset-key]').forEach((anchor) => {
    const key = anchor.getAttribute('data-asset-key');
    const asset = key ? resolved.assets[key] : null;
    anchor.href = asset ? asset.url : resolved.fallbackUrl;
    const meta = document.querySelector(`[data-asset-meta="${key}"]`);
    if (meta && asset?.sizeLabel) {
      meta.textContent = asset.sizeLabel;
    }
  });
}

/* --------------------------------------------------------------------------
   3. Interactive Benchmarks (vs. Zen 1.28b / vs. Firefox 156.0)
   -------------------------------------------------------------------------- */
function initBenchmarks() {
  const body = document.querySelector('[data-bench-body]');
  const rivalCol = document.querySelector('[data-rival-col-label]');
  const buttons = Array.from(document.querySelectorAll('[data-rival-btn]'));
  if (!body) return;

  let activeRival = 'zen';

  const formatMetric = (value, decimals, unit) => `${value.toFixed(decimals)} ${unit}`;

  const renderRows = (rival, animate) => {
    activeRival = rival;
    if (rivalCol) {
      rivalCol.textContent = rival === 'zen' ? 'Zen 1.28b' : 'Firefox 156.0';
    }
    buttons.forEach((b) => {
      const selected = b.getAttribute('data-rival-btn') === rival;
      b.classList.toggle('is-active', selected);
      b.setAttribute('aria-selected', String(selected));
    });

    const frag = document.createDocumentFragment();
    for (const row of BENCHMARKS) {
      const rivalVal = row[rival];
      const delta = computeDelta(row.bloodhound, rivalVal);
      const maxVal = Math.max(row.bloodhound, rivalVal);
      const bhPct = Math.max(6, Math.round((row.bloodhound / maxVal) * 100));
      const rivalPct = Math.max(6, Math.round((rivalVal / maxVal) * 100));

      const el = document.createElement('div');
      el.className = 'bench-row';
      el.innerHTML = `
        <div class="bench-label-wrap">
          <span class="bench-label">${row.label}</span>
          <div class="bench-bars" aria-hidden="true">
            <div class="bench-bar-track"><div class="bench-bar-fill bench-bar-bh" style="width:${bhPct}%"></div></div>
            <div class="bench-bar-track"><div class="bench-bar-fill bench-bar-rival" style="width:${rivalPct}%"></div></div>
          </div>
        </div>
        <span class="bench-delta ${delta.isWin ? 'is-win' : 'is-neutral'}">${delta.formatted}</span>
        <span class="col-num bench-bh">${formatMetric(row.bloodhound, row.decimals, row.unit)}</span>
        <span class="col-num bench-rival" data-anim-target="${rivalVal}" data-decimals="${row.decimals}" data-unit="${row.unit}">${formatMetric(rivalVal, row.decimals, row.unit)}</span>
      `;
      frag.appendChild(el);
    }

    body.innerHTML = '';
    body.appendChild(frag);

    if (animate && !prefersReducedMotion()) {
      const cells = Array.from(body.querySelectorAll('[data-anim-target]'));
      const start = performance.now();
      const duration = 220;
      const tick = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        for (const cell of cells) {
          const target = Number(cell.getAttribute('data-anim-target'));
          const dec = Number(cell.getAttribute('data-decimals'));
          const unit = cell.getAttribute('data-unit') || '';
          const val = target * (0.72 + 0.28 * eased);
          cell.textContent = formatMetric(val, dec, unit);
        }
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  };

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const rival = btn.getAttribute('data-rival-btn');
      if (rival && rival !== activeRival) {
        renderRows(rival, true);
      }
    });
  });

  renderRows('zen', false);
}

/* --------------------------------------------------------------------------
   4. Interactive Chrome Preview (Workspaces, Suspended Tabs, Cmd+K, Split)
   -------------------------------------------------------------------------- */
function initPreview() {
  const root = document.querySelector('[data-preview-root]');
  if (!root) return;

  const workspaces = {
    personal: {
      name: 'Personal',
      containerLabel: 'Personal · Container #1',
      tabs: [
        { id: 'p1', title: 'Hacker News', url: 'news.ycombinator.com', desc: 'Isolated Personal container session with zero cross-workspace cookie leakage.', suspended: false },
        { id: 'p2', title: 'Fastmail Inbox', url: 'app.fastmail.com', desc: 'Pinned personal mail session kept isolated from Work credentials.', suspended: false },
        { id: 'p3', title: 'Weekend Cycling Routes', url: 'ridewithgps.com/routes', desc: 'Idle for 42m — discarded by Blood memory-pressure scheduler to reclaim 148 MB RSS.', suspended: true },
      ],
    },
    work: {
      name: 'Work',
      containerLabel: 'Work · Container #2',
      tabs: [
        { id: 'w1', title: 'Typed Effects & Handlers', url: 'blood-lang.org/docs/effects', desc: 'Native Gecko <browser> pane with full WebExtensions, DevTools, and isolated container cookies.', suspended: false },
        { id: 'w2', title: 'Bloodhound PR #42 — Linux AppImage', url: 'github.com/Siebe-Uy/bloodhound', desc: 'CI release pipeline building arm64 & x86_64 binaries across macOS, Linux, and Windows.', suspended: false },
        { id: 'w3', title: 'Gecko nsIWindowMediator', url: 'searchfox.org/mozilla-central', desc: 'Idle for 35m — suspended at 55% opacity; click to wake instantly.', suspended: true },
        { id: 'w4', title: 'Mozilla Rapid Release Notes', url: 'firefox.com/releases/162.0.3', desc: 'Idle for 1h 12m — suspended by core.suspender under macOS memory pressure.', suspended: true },
      ],
    },
    research: {
      name: 'Research',
      containerLabel: 'Research · Container #3',
      tabs: [
        { id: 'r1', title: 'Generational References Paper', url: 'blood-lang.org/spec/memory', desc: 'Zero-GC memory safety with deterministic drop and typed algebraic effects.', suspended: false },
        { id: 'r2', title: 'Firefox Container Isolation', url: 'developer.mozilla.org/containers', desc: 'ContextualIdentityService separates cookies, localStorage, and cache per workspace.', suspended: true },
      ],
    },
  };

  let activeWsKey = 'work';
  let activeTabId = 'w1';
  let splitEnabled = true;
  let splitRatio = 0.52;

  const tabListEl = root.querySelector('[data-preview-tabs]');
  const wsLabelEl = root.querySelector('[data-preview-ws-label]');
  const rssEl = root.querySelector('[data-preview-rss]');
  const urlEl = root.querySelector('[data-preview-url]');
  const paneHostEl = root.querySelector('[data-pane-left-host]');
  const paneTitleEl = root.querySelector('[data-pane-left-title]');
  const paneDescEl = root.querySelector('[data-pane-left-desc]');
  const paneContainerEl = root.querySelector('[data-pane-container]');
  const paneStateEl = root.querySelector('[data-pane-state]');
  const viewportEl = root.querySelector('[data-preview-viewport]');
  const paneLeftEl = root.querySelector('[data-pane-left]');
  const paneRightEl = root.querySelector('[data-pane-right]');
  const splitPctEl = root.querySelector('[data-split-pct]');
  const dividerEl = root.querySelector('[data-split-divider]');
  const splitToggleBtn = document.querySelector('[data-split-toggle]');
  const wsBtns = Array.from(root.querySelectorAll('[data-ws-btn]'));
  const essBtns = Array.from(root.querySelectorAll('.bh-ess-tile'));

  const modalEl = root.querySelector('[data-cmdk-modal]');
  const cmdkInput = root.querySelector('[data-cmdk-input]');
  const cmdkResults = root.querySelector('[data-cmdk-results]');

  const computeRss = () => {
    let activeCount = 0;
    for (const ws of Object.values(workspaces)) {
      for (const t of ws.tabs) {
        if (!t.suspended) activeCount++;
      }
    }
    return (0.98 + activeCount * 0.1).toFixed(2);
  };

  const applySplit = () => {
    if (!viewportEl || !paneLeftEl || !paneRightEl) return;
    viewportEl.classList.toggle('is-split', splitEnabled);
    if (splitToggleBtn) {
      splitToggleBtn.setAttribute('aria-pressed', String(splitEnabled));
      splitToggleBtn.textContent = splitEnabled ? 'Split View: On' : 'Split View: Off';
    }
    if (splitEnabled) {
      const leftPct = Math.round(splitRatio * 100);
      const rightPct = 100 - leftPct;
      paneLeftEl.style.flex = `0 0 ${leftPct}%`;
      paneRightEl.style.flex = `1 1 ${rightPct}%`;
      if (splitPctEl) splitPctEl.textContent = `${leftPct}% / ${rightPct}%`;
    } else {
      paneLeftEl.style.flex = '1 1 100%';
    }
  };

  const renderPreview = () => {
    const ws = workspaces[activeWsKey];
    let activeTab = ws.tabs.find((t) => t.id === activeTabId) || ws.tabs[0];
    activeTabId = activeTab.id;

    if (wsLabelEl) wsLabelEl.textContent = ws.containerLabel;
    if (rssEl) rssEl.textContent = `${computeRss()} GB RSS`;
    if (urlEl) urlEl.textContent = activeTab.url;
    if (paneHostEl) paneHostEl.textContent = activeTab.url.split('/')[0];
    if (paneTitleEl) paneTitleEl.textContent = activeTab.title;
    if (paneDescEl) paneDescEl.textContent = activeTab.desc;
    if (paneContainerEl) paneContainerEl.textContent = ws.name;
    if (paneStateEl) paneStateEl.textContent = activeTab.suspended ? 'Suspended' : 'Active';

    wsBtns.forEach((b) => {
      const selected = b.getAttribute('data-ws-btn') === activeWsKey;
      b.classList.toggle('is-active', selected);
      b.setAttribute('aria-selected', String(selected));
    });

    if (tabListEl) {
      tabListEl.innerHTML = '';
      for (const tab of ws.tabs) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bh-tab-btn';
        if (tab.id === activeTabId) btn.classList.add('is-active');
        if (tab.suspended) btn.classList.add('is-suspended');
        btn.innerHTML = `
          <span class="bh-tab-title">${tab.title}</span>
          ${tab.suspended ? '<span class="bh-tab-tag">zzz</span>' : ''}
        `;
        btn.addEventListener('click', () => {
          tab.suspended = false;
          activeTabId = tab.id;
          renderPreview();
        });
        li.appendChild(btn);
        tabListEl.appendChild(li);
      }
    }
  };

  wsBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-ws-btn');
      if (key && workspaces[key]) {
        activeWsKey = key;
        activeTabId = workspaces[key].tabs[0].id;
        renderPreview();
      }
    });
  });

  essBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      essBtns.forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      const title = btn.getAttribute('data-ess-title') || 'Essential';
      const url = btn.getAttribute('data-ess-url') || '';
      if (urlEl) urlEl.textContent = url;
      if (paneHostEl) paneHostEl.textContent = url.split('/')[0];
      if (paneTitleEl) paneTitleEl.textContent = title;
      if (paneDescEl) paneDescEl.textContent = 'Global Essential tile — stays pinned across every workspace and protected from tab suspension.';
      if (paneStateEl) paneStateEl.textContent = 'Essential (Protected)';
    });
  });

  splitToggleBtn?.addEventListener('click', () => {
    splitEnabled = !splitEnabled;
    applySplit();
  });

  // Draggable split divider (pointer + keyboard)
  if (dividerEl && viewportEl) {
    let dragging = false;
    const updateFromClientX = (clientX) => {
      const rect = viewportEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      splitRatio = clampSplitRatio((clientX - rect.left) / rect.width);
      applySplit();
    };

    dividerEl.addEventListener('pointerdown', (e) => {
      dragging = true;
      dividerEl.classList.add('is-dragging');
      dividerEl.setPointerCapture?.(e.pointerId);
      updateFromClientX(e.clientX);
    });

    dividerEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      updateFromClientX(e.clientX);
    });

    const endDrag = () => {
      dragging = false;
      dividerEl.classList.remove('is-dragging');
    };
    dividerEl.addEventListener('pointerup', endDrag);
    dividerEl.addEventListener('pointercancel', endDrag);

    dividerEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        splitRatio = clampSplitRatio(splitRatio - 0.05);
        applySplit();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        splitRatio = clampSplitRatio(splitRatio + 0.05);
        applySplit();
      }
    });
  }

  // Cmd+K Fuzzy Switcher
  let cmdkItems = [];
  let cmdkActiveIndex = 0;
  let lastFocusedBeforeCmdk = null;

  const activateCmdkItem = (item) => {
    if (!item) return;
    activeWsKey = item.wsKey;
    item.tab.suspended = false;
    activeTabId = item.tab.id;
    closeCmdk();
    renderPreview();
  };

  const syncCmdkHighlight = () => {
    if (!cmdkResults) return;
    const optionBtns = Array.from(cmdkResults.querySelectorAll('[role="option"]'));
    optionBtns.forEach((btn, idx) => {
      const selected = idx === cmdkActiveIndex;
      btn.setAttribute('aria-selected', String(selected));
      btn.classList.toggle('is-highlighted', selected);
    });
  };

  const renderCmdk = (query) => {
    if (!cmdkResults) return;
    const items = [];
    for (const [wsKey, ws] of Object.entries(workspaces)) {
      for (const tab of ws.tabs) {
        const sTitle = fuzzyScore(query, tab.title);
        const sUrl = fuzzyScore(query, tab.url);
        const score = sTitle === null ? sUrl : sUrl === null ? sTitle : Math.max(sTitle, sUrl);
        if (score !== null) {
          items.push({ score, wsKey, wsName: ws.name, tab });
        }
      }
    }
    items.sort((a, b) => b.score - a.score);
    cmdkItems = items;
    cmdkActiveIndex = 0;
    cmdkResults.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'cmdk-empty';
      empty.setAttribute('role', 'presentation');
      empty.textContent = 'No matching tabs or workspaces';
      cmdkResults.appendChild(empty);
      return;
    }

    items.forEach((item, idx) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'presentation');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmdk-item-btn';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(idx === 0));
      if (idx === 0) btn.classList.add('is-highlighted');
      btn.innerHTML = `
        <span>${item.tab.title}</span>
        <span class="cmdk-item-sub">${item.wsName}${item.tab.suspended ? ' · suspended' : ''}</span>
      `;
      btn.addEventListener('click', () => activateCmdkItem(item));
      li.appendChild(btn);
      cmdkResults.appendChild(li);
    });
  };

  const openCmdk = () => {
    if (!modalEl) return;
    lastFocusedBeforeCmdk = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    modalEl.hidden = false;
    if (cmdkInput) {
      cmdkInput.value = '';
      renderCmdk('');
      cmdkInput.focus();
    }
  };

  const closeCmdk = () => {
    if (!modalEl) return;
    modalEl.hidden = true;
    lastFocusedBeforeCmdk?.focus?.();
    lastFocusedBeforeCmdk = null;
  };

  document.querySelectorAll('[data-cmdk-open]').forEach((el) => {
    el.addEventListener('click', openCmdk);
  });
  root.querySelector('[data-cmdk-close]')?.addEventListener('click', closeCmdk);
  modalEl?.addEventListener('click', (e) => {
    if (e.target === modalEl) closeCmdk();
  });
  cmdkInput?.addEventListener('input', (e) => {
    renderCmdk(e.target.value);
  });
  cmdkInput?.addEventListener('keydown', (e) => {
    if (cmdkItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      cmdkActiveIndex = (cmdkActiveIndex + 1) % cmdkItems.length;
      syncCmdkHighlight();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      cmdkActiveIndex = (cmdkActiveIndex - 1 + cmdkItems.length) % cmdkItems.length;
      syncCmdkHighlight();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activateCmdkItem(cmdkItems[cmdkActiveIndex]);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalEl && !modalEl.hidden) {
      closeCmdk();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (modalEl?.hidden) openCmdk();
      else closeCmdk();
    }
  });

  applySplit();
  renderPreview();
}

/* --------------------------------------------------------------------------
   5. Blood Core Code Tabs & Copy Button
   -------------------------------------------------------------------------- */
function initCodeTabs() {
  const tabs = Array.from(document.querySelectorAll('[data-code-tab]'));
  const panels = Array.from(document.querySelectorAll('[data-code-panel]'));

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute('data-code-tab');
      tabs.forEach((t) => {
        const active = t.getAttribute('data-code-tab') === target;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      panels.forEach((p) => {
        const active = p.getAttribute('data-code-panel') === target;
        p.classList.toggle('is-active', active);
        p.hidden = !active;
      });
    });
  });

  document.querySelectorAll('[data-copy-btn]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const selector = btn.getAttribute('data-copy-target');
      const target = selector ? document.querySelector(selector) : null;
      const text = target?.textContent?.trim();
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied';
        setTimeout(() => {
          btn.textContent = 'Copy';
        }, 1600);
      } catch {
        btn.textContent = 'Select & Copy';
      }
    });
  });
}

initTheme();
initDownloads();
initBenchmarks();
initPreview();
initCodeTabs();
