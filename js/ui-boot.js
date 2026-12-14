/* =====================================================================
   Easy Backtest — TradingView Desktop UI Controller, Hotkeys & Boot
   ===================================================================== */

function closeAllDropdowns() {
  ['pop-intervals', 'pop-layout', 'pop-magnet'].forEach(id => {
    document.getElementById(id)?.classList.remove('open');
  });
  document.getElementById('btn-tf-dropdown')?.classList.remove('open');
}

function openAnchoredDropdown(dropId, anchorEl, placement = 'bottom-left') {
  const pop = document.getElementById(dropId);
  if (!pop || !anchorEl) return;
  const wasOpen = pop.classList.contains('open');
  closeAllDropdowns();
  if (wasOpen) return;

  pop.classList.add('open');
  const ar = anchorEl.getBoundingClientRect();
  const pr = pop.getBoundingClientRect();
  let left = ar.left;
  let top = ar.bottom + 4;

  if (placement === 'bottom-right') {
    left = ar.right - pr.width;
  } else if (placement === 'right-top') {
    left = ar.right + 6;
    top = ar.top;
  }

  left = Math.max(8, Math.min(window.innerWidth - pr.width - 8, left));
  top = Math.max(8, Math.min(window.innerHeight - pr.height - 8, top));
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}

/* =====================================================================
   EXACT TRADINGVIEW TIMEFRAME PICKER (Favorites + Grid + Type-to-Jump)
   ===================================================================== */
function renderTopTimeframeStrip() {
  const container = document.getElementById('top-tf-favs');
  const mobPill = document.getElementById('btn-tf-mobile-pill');
  const pane = getActivePane();
  const ds = getDatasetById(pane.datasetId);
  const baseSec = ds ? ds.baseTfSec : 60;

  if (mobPill) {
    mobPill.textContent = pane.tf;
    mobPill.style.display = window.innerWidth < 768 ? 'inline-flex' : 'none';
  }
  if (!container) return;

  const list = [...state.favTimeframes];
  if (!list.includes(pane.tf) && TF_BY_ID[pane.tf]) {
    list.push(pane.tf);
  }
  list.sort((a, b) => (TF_BY_ID[a]?.sec || 0) - (TF_BY_ID[b]?.sec || 0));

  container.innerHTML = list.map(tfId => {
    const tf = TF_BY_ID[tfId];
    if (!tf) return '';
    const isAct = pane.tf === tfId;
    const dis = tf.sec < baseSec ? 'disabled' : '';
    return `<button class="tv-tf-btn ${isAct ? 'active' : ''}" data-top-tf="${tfId}" ${dis} title="${tf.full}">${tf.label}</button>`;
  }).join('');
}

function renderIntervalDropdown(filterStr = '') {
  const wrap = document.getElementById('tf-dd-sections');
  if (!wrap) return;
  const q = String(filterStr || '').trim().toLowerCase();
  const pane = getActivePane();
  const ds = getDatasetById(pane.datasetId);
  const baseSec = ds ? ds.baseTfSec : 60;

  const groups = ['MINUTES', 'HOURS', 'DAYS'];
  let html = '';
  for (const grp of groups) {
    const items = TF_CATALOG.filter(tf => {
      if (tf.group !== grp) return false;
      if (!q) return true;
      return tf.label.toLowerCase().includes(q) || tf.full.toLowerCase().includes(q) || tf.id.toLowerCase().includes(q);
    });
    if (!items.length) continue;
    html += `<div>
      <div class="tf-dd-sec-title">${grp}</div>
      <div class="tf-dd-grid">
        ${items.map(tf => {
          const isAct = pane.tf === tf.id;
          const isFav = state.favTimeframes.includes(tf.id);
          const dis = tf.sec < baseSec ? 'disabled' : '';
          return `<button class="tf-dd-item ${isAct ? 'active' : ''}" data-dd-tf="${tf.id}" ${dis}>
            <span>${tf.label}</span>
            <span class="tf-star ${isFav ? 'starred' : ''}" data-star-tf="${tf.id}" title="${isFav ? 'Remove from favorites' : 'Pin to top bar'}">${isFav ? '★' : '☆'}</span>
          </button>`;
        }).join('')}
      </div>
    </div>`;
  }
  wrap.innerHTML = html || '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:8px;">No matching interval</div>';
}

function toggleFavoriteTimeframe(tfId) {
  if (!TF_BY_ID[tfId]) return;
  const idx = state.favTimeframes.indexOf(tfId);
  if (idx >= 0) {
    if (state.favTimeframes.length <= 1) return showToast('Keep at least 1 pinned interval');
    state.favTimeframes.splice(idx, 1);
  } else {
    state.favTimeframes.push(tfId);
  }
  try { localStorage.setItem('eb_fav_tfs', JSON.stringify(state.favTimeframes)); } catch (_) {}
  renderTopTimeframeStrip();
  renderIntervalDropdown(document.getElementById('tf-dd-search')?.value || '');
}

function parseQuickIntervalInput(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'd' || s === '1d' || s === 'd1') return TF_BY_ID['D'];
  if (s === 'w' || s === '1w' || s === 'w1') return TF_BY_ID['W'];
  if (TF_BY_ID[s]) return TF_BY_ID[s];
  if (/^\d+$/.test(s)) {
    const mins = parseInt(s, 10);
    const sec = mins * 60;
    return TF_CATALOG.find(t => t.sec === sec) || null;
  }
  const m = s.match(/^(\d+)([mhdw])$/);
  if (m) {
    const n = parseInt(m[1], 10);
    const unit = m[2];
    const mult = unit === 'm' ? 60 : (unit === 'h' ? 3600 : (unit === 'd' ? 86400 : 604800));
    return TF_CATALOG.find(t => t.sec === n * mult) || null;
  }
  return null;
}

let quickTfBuffer = '';
let quickTfTimer = null;

function openQuickTfPopup(initialChar) {
  quickTfBuffer = initialChar;
  updateQuickTfPopup();
  document.getElementById('quick-tf-modal')?.classList.add('open');
}

function updateQuickTfPopup() {
  const valEl = document.getElementById('quick-tf-val');
  const subEl = document.getElementById('quick-tf-sub');
  const match = parseQuickIntervalInput(quickTfBuffer);
  if (valEl) valEl.textContent = quickTfBuffer || '—';
  if (subEl) {
    subEl.textContent = match ? `${match.full} · Press Enter` : 'Type e.g. 1, 5, 15, 60, 4h, D';
  }
  clearTimeout(quickTfTimer);
  quickTfTimer = setTimeout(closeQuickTfPopup, 4000);
}

function closeQuickTfPopup() {
  quickTfBuffer = '';
  clearTimeout(quickTfTimer);
  document.getElementById('quick-tf-modal')?.classList.remove('open');
}

/* =====================================================================
   DATASET LIST & CSV IMPORT UI
   ===================================================================== */
function renderDatasetList() {
  const el = document.getElementById('dataset-list');
  if (!el) return;
  const activePane = getActivePane();

  el.innerHTML = state.datasets.map(ds => {
    const isAct = ds.id === activePane.datasetId;
    const rangeTxt = ds.startTime && ds.endTime
      ? `${formatNyCompact(ds.startTime, true)} → ${formatNyCompact(ds.endTime, true)}`
      : '';
    const badge = ds.isSample ? 'Built-in' : 'Saved CSV';
    return `<div class="list-card ${isAct ? 'active' : ''}">
      <div class="list-meta">
        <div class="list-name">${ds.symbol} <span style="font-weight:500;color:var(--text-secondary);font-size:11.5px;">· ${ds.name}</span></div>
        <div class="list-sub">${badge} · ${tfSecToLabel(ds.baseTfSec)} · ${ds.barCount.toLocaleString()} bars ${rangeTxt ? '· ' + rangeTxt : ''}</div>
      </div>
      <div style="display:flex;gap:5px;flex-shrink:0;">
        <button class="pill-btn ${isAct ? 'accent' : ''}" data-load-ds="${ds.id}">${isAct ? 'Loaded' : 'Load'}</button>
        ${ds.isSample ? '' : `<button class="pill-btn" data-del-ds="${ds.id}" title="Delete dataset" style="color:var(--red);">✕</button>`}
      </div>
    </div>`;
  }).join('');
}

async function handleFileImport(file) {
  if (!file) return;
  const progWrap = document.getElementById('import-progress-wrap');
  const progText = document.getElementById('import-progress-text');
  const progPct = document.getElementById('import-progress-pct');
  const progFill = document.getElementById('import-progress-fill');
  const symInput = document.getElementById('import-sym-name');
  const priceColSel = document.getElementById('import-price-col');

  if (progWrap) progWrap.classList.add('visible');
  try {
    const ds = await parseDatasetFile(file, symInput?.value || '', (pct, msg) => {
      if (progPct) progPct.textContent = pct + '%';
      if (progFill) progFill.style.width = pct + '%';
      if (progText) progText.textContent = msg;
    });

    if (priceColSel && ds.hasAsk) {
      state.priceMode = priceColSel.value || 'bid';
    }
    state.datasets.unshift(ds);
    await saveDatasetToDb(ds);
    if (symInput) symInput.value = '';
    setPaneDataset(state.activePane, ds.id);
    renderDatasetList();
    document.getElementById('modal-data')?.classList.remove('open');
    showToast(`Imported ${ds.symbol} (${ds.barCount.toLocaleString()} bars, ${tfSecToLabel(ds.baseTfSec)})`);
  } catch (err) {
    showToast('Import failed: ' + (err?.message || 'Invalid file'), 3500);
  } finally {
    setTimeout(() => {
      if (progWrap) progWrap.classList.remove('visible');
      if (progFill) progFill.style.width = '0%';
    }, 600);
  }
}

/* =====================================================================
   MAGNET, LOCK, HIDE, DRAWER & FLOATING DRAG HANDLERS
   ===================================================================== */
function setMagnetMode(mode) {
  state.drawing.magnetMode = ['off', 'weak', 'strong'].includes(mode) ? mode : 'off';
  const dockBtn = document.getElementById('btn-magnet-dock');
  const mobBtn = document.getElementById('btn-magnet-mob');
  const isOn = state.drawing.magnetMode !== 'off';
  dockBtn?.classList.toggle('active', isOn);
  dockBtn?.classList.toggle('toggle-on', state.drawing.magnetMode === 'strong');
  mobBtn?.classList.toggle('active', isOn);
  document.querySelectorAll('.magnet-opt').forEach(b => {
    b.classList.toggle('active', b.dataset.mag === state.drawing.magnetMode);
  });
  closeAllDropdowns();
  showToast(`Magnet: ${state.drawing.magnetMode === 'off' ? 'Off' : (state.drawing.magnetMode === 'strong' ? 'Strong' : 'Weak')}`);
}

function toggleStayInDraw() {
  state.drawing.stayInDraw = !state.drawing.stayInDraw;
  document.getElementById('btn-stay-draw-dock')?.classList.toggle('active', state.drawing.stayInDraw);
  document.getElementById('btn-stay-draw-mob')?.classList.toggle('active', state.drawing.stayInDraw);
  showToast(`Stay in Drawing Mode: ${state.drawing.stayInDraw ? 'On' : 'Off'}`);
}

function toggleLockAllDrawings() {
  state.drawing.lockAll = !state.drawing.lockAll;
  document.getElementById('btn-lock-all')?.classList.toggle('active', state.drawing.lockAll);
  showToast(`All Drawings ${state.drawing.lockAll ? 'Locked' : 'Unlocked'}`);
}

function toggleHideAllDrawings() {
  state.drawing.hideAll = !state.drawing.hideAll;
  document.getElementById('btn-hide-drawings-dock')?.classList.toggle('active', state.drawing.hideAll);
  document.getElementById('btn-hide-drawings-mob')?.classList.toggle('active', state.drawing.hideAll);
  renderAllPaneDrawings();
  showToast(state.drawing.hideAll ? 'Drawings Hidden' : 'Drawings Visible');
}

function toggleFavoritesBar() {
  state.drawing.favBarVisible = !state.drawing.favBarVisible;
  localStorage.setItem('eb_favbar', state.drawing.favBarVisible ? '1' : '0');
  document.getElementById('draw-toolbar')?.classList.toggle('hidden', !state.drawing.favBarVisible);
  document.getElementById('btn-toggle-favbar')?.classList.toggle('active', state.drawing.favBarVisible);
}

function toggleTradingDrawer(forceOpen) {
  state.drawerOpen = forceOpen !== undefined ? !!forceOpen : !state.drawerOpen;
  document.getElementById('tv-drawer')?.classList.toggle('open', state.drawerOpen);
  document.getElementById('btn-toggle-drawer')?.classList.toggle('active', state.drawerOpen);
  setTimeout(() => {
    resizeAllCharts();
    if (state.drawerOpen) renderEquityCurve();
  }, 20);
}

function makeFloatingDraggable(elId, gripId, storageKey) {
  const el = document.getElementById(elId);
  const grip = document.getElementById(gripId);
  if (!el || !grip) return;

  if (storageKey) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
        el.style.left = saved.left + 'px';
        el.style.top = saved.top + 'px';
        el.style.bottom = 'auto';
        el.style.transform = 'none';
      }
    } catch (_) {}
  }

  let dragging = false, offX = 0, offY = 0;
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const stage = document.getElementById('tv-panes-stage').getBoundingClientRect();
    const er = el.getBoundingClientRect();
    dragging = true;
    offX = e.clientX - er.left;
    offY = e.clientY - er.top;
    el.style.left = (er.left - stage.left) + 'px';
    el.style.top = (er.top - stage.top) + 'px';
    el.style.bottom = 'auto';
    el.style.transform = 'none';
    el.classList.add('dragging');
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const stage = document.getElementById('tv-panes-stage').getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const nx = Math.max(4, Math.min(stage.width - er.width - 4, e.clientX - stage.left - offX));
    const ny = Math.max(4, Math.min(stage.height - er.height - 4, e.clientY - stage.top - offY));
    el.style.left = nx + 'px';
    el.style.top = ny + 'px';
  });

  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, JSON.stringify({
          left: parseFloat(el.style.left) || 14,
          top: parseFloat(el.style.top) || 14
        }));
      } catch (_) {}
    }
  });

  grip.addEventListener('dblclick', () => {
    el.style.left = ''; el.style.top = ''; el.style.bottom = ''; el.style.transform = '';
    if (storageKey) localStorage.removeItem(storageKey);
  });
}

function initPaneSplitter() {
  const splitter = document.getElementById('pane-splitter');
  const stage = document.getElementById('tv-panes-stage');
  const pane0 = document.getElementById('pane-0');
  if (!splitter || !stage || !pane0) return;

  let dragging = false;
  splitter.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    splitter.classList.add('dragging');
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = stage.getBoundingClientRect();
    let ratio = state.layout === 'split-v'
      ? (e.clientY - r.top) / Math.max(1, r.height)
      : (e.clientX - r.left) / Math.max(1, r.width);
    ratio = Math.max(0.2, Math.min(0.8, ratio));
    state.splitRatio = ratio;
    pane0.style.flex = `0 0 ${(ratio * 100).toFixed(2)}%`;
    resizeAllCharts();
  });
  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    splitter.classList.remove('dragging');
    localStorage.setItem('eb_split_ratio', String(state.splitRatio));
  });
}

/* =====================================================================
   LIVE NEW YORK CLOCK (Bottom-Right TradingView Format)
   ===================================================================== */
function updateLiveNyClock() {
  const el = document.getElementById('btn-ny-clock');
  if (!el) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const p = getNyParts(nowSec);
  const off = getNyOffsetHours(nowSec);
  const sign = off >= 0 ? '+' : '';
  el.textContent = `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)} UTC${sign}${off}`;
}

/* =====================================================================
   EVENT BINDING & DESKTOP KEYBOARD SHORTCUTS
   ===================================================================== */
function bindAllUIEvents() {
  const openDataModal = () => {
    closeAllDropdowns();
    renderDatasetList();
    document.getElementById('modal-data')?.classList.add('open');
  };
  document.getElementById('btn-symbol-picker')?.addEventListener('click', openDataModal);
  document.getElementById('btn-import-open')?.addEventListener('click', openDataModal);
  document.getElementById('btn-mob-symbol')?.addEventListener('click', openDataModal);
  document.getElementById('btn-mob-import')?.addEventListener('click', openDataModal);
  document.getElementById('hud-sym-0')?.addEventListener('click', () => { setActivePane(0); openDataModal(); });
  document.getElementById('hud-sym-1')?.addEventListener('click', () => { setActivePane(1); openDataModal(); });

  document.getElementById('top-tf-favs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-top-tf]');
    if (!btn || btn.disabled) return;
    setPaneTimeframe(state.activePane, btn.dataset.topTf);
  });

  const toggleTfMenu = (anchor) => {
    renderIntervalDropdown('');
    const search = document.getElementById('tf-dd-search');
    if (search) search.value = '';
    openAnchoredDropdown('pop-intervals', anchor, 'bottom-left');
    document.getElementById('btn-tf-dropdown')?.classList.toggle('open', document.getElementById('pop-intervals')?.classList.contains('open'));
    setTimeout(() => search?.focus(), 30);
  };
  document.getElementById('btn-tf-dropdown')?.addEventListener('click', (e) => toggleTfMenu(e.currentTarget));
  document.getElementById('btn-tf-mobile-pill')?.addEventListener('click', (e) => toggleTfMenu(e.currentTarget));
  document.getElementById('btn-mob-tf')?.addEventListener('click', (e) => toggleTfMenu(e.currentTarget));

  document.getElementById('tf-dd-search')?.addEventListener('input', (e) => {
    renderIntervalDropdown(e.target.value);
  });
  document.getElementById('tf-dd-search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const m = parseQuickIntervalInput(e.target.value);
      if (m) {
        setPaneTimeframe(state.activePane, m.id);
        closeAllDropdowns();
      }
    }
  });

  document.getElementById('tf-dd-sections')?.addEventListener('click', (e) => {
    const star = e.target.closest('[data-star-tf]');
    if (star) {
      e.stopPropagation();
      toggleFavoriteTimeframe(star.dataset.starTf);
      return;
    }
    const item = e.target.closest('[data-dd-tf]');
    if (item && !item.disabled) {
      setPaneTimeframe(state.activePane, item.dataset.ddTf);
      closeAllDropdowns();
    }
  });

  document.getElementById('btn-replay-toggle')?.addEventListener('click', toggleReplayMode);
  document.getElementById('btn-mob-replay')?.addEventListener('click', toggleReplayMode);
  document.getElementById('btn-undo')?.addEventListener('click', undoDrawing);
  document.getElementById('btn-redo')?.addEventListener('click', redoDrawing);

  document.getElementById('btn-price-mode')?.addEventListener('click', () => {
    const modes = ['bid', 'ask', 'mid'];
    state.priceMode = modes[(modes.indexOf(state.priceMode) + 1) % modes.length];
    renderAllVisiblePanes(true);
    showToast(`Price feed: ${state.priceMode.toUpperCase()}`);
  });

  document.getElementById('btn-layout-menu')?.addEventListener('click', (e) => {
    openAnchoredDropdown('pop-layout', e.currentTarget, 'bottom-right');
  });

  document.querySelectorAll('.layout-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      setLayoutMode(btn.dataset.layout);
      closeAllDropdowns();
    });
  });

  document.querySelectorAll('.sync-row').forEach(row => {
    const key = row.dataset.sync;
    row.classList.toggle('on', !!state.sync[key]);
    row.addEventListener('click', () => {
      state.sync[key] = !state.sync[key];
      row.classList.toggle('on', state.sync[key]);
      localStorage.setItem('eb_sync', JSON.stringify(state.sync));
      if (state.layout !== 'single') {
        if (key === 'symbol' && state.sync.symbol) setPaneDataset(0, panes[0].datasetId);
        if (key === 'interval' && state.sync.interval) setPaneTimeframe(0, panes[0].tf);
      }
    });
  });

  document.getElementById('btn-theme')?.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    showToast(state.theme === 'dark' ? 'Theme: EyesDark' : 'Theme: EyesLight');
  });

  const fitView = () => {
    const p = getActivePane();
    if (p.chart) {
      p.autoScale = true;
      applyPaneScale(p);
      p.chart.timeScale().fitContent();
    }
  };
  document.getElementById('btn-fit')?.addEventListener('click', fitView);
  document.getElementById('btn-mob-fit')?.addEventListener('click', fitView);

  document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  document.getElementById('btn-stats-top')?.addEventListener('click', () => toggleTradingDrawer());
  document.getElementById('btn-toggle-drawer')?.addEventListener('click', () => toggleTradingDrawer());
  document.getElementById('btn-close-drawer')?.addEventListener('click', () => toggleTradingDrawer(false));

  document.getElementById('dock-cursor')?.addEventListener('click', () => setDrawingTool('cursor'));
  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tool;
      setDrawingTool(state.drawing.tool === t ? 'cursor' : t);
    });
  });

  document.getElementById('btn-magnet-dock')?.addEventListener('click', (e) => {
    openAnchoredDropdown('pop-magnet', e.currentTarget, 'right-top');
  });
  document.getElementById('btn-magnet-mob')?.addEventListener('click', () => {
    const next = state.drawing.magnetMode === 'off' ? 'weak' : (state.drawing.magnetMode === 'weak' ? 'strong' : 'off');
    setMagnetMode(next);
  });
  document.querySelectorAll('.magnet-opt').forEach(btn => {
    btn.addEventListener('click', () => setMagnetMode(btn.dataset.mag));
  });

  document.getElementById('btn-stay-draw-dock')?.addEventListener('click', toggleStayInDraw);
  document.getElementById('btn-stay-draw-mob')?.addEventListener('click', toggleStayInDraw);
  document.getElementById('btn-lock-all')?.addEventListener('click', toggleLockAllDrawings);
  document.getElementById('btn-hide-drawings-dock')?.addEventListener('click', toggleHideAllDrawings);
  document.getElementById('btn-hide-drawings-mob')?.addEventListener('click', toggleHideAllDrawings);
  document.getElementById('btn-clear-drawings-dock')?.addEventListener('click', clearDrawingsForActiveSymbol);
  document.getElementById('btn-clear-drawings-mob')?.addEventListener('click', clearDrawingsForActiveSymbol);
  document.getElementById('btn-toggle-favbar')?.addEventListener('click', toggleFavoritesBar);
  document.getElementById('btn-draw-exit')?.addEventListener('click', () => setDrawingTool('cursor'));
  document.getElementById('btn-step-cancel')?.addEventListener('click', () => setDrawingTool('cursor'));

  document.querySelectorAll('[data-pane-auto]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePaneAutoScale(Number(btn.dataset.paneAuto));
    });
  });
  document.querySelectorAll('[data-pane-log]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePaneLogScale(Number(btn.dataset.paneLog));
    });
  });

  document.getElementById('btn-cut-mode')?.addEventListener('click', startCutMode);
  document.getElementById('btn-cancel-cut')?.addEventListener('click', cancelCutMode);
  document.getElementById('btn-step-back')?.addEventListener('click', () => stepReplay(-1));
  document.getElementById('btn-play-pause')?.addEventListener('click', toggleReplayPlay);
  document.getElementById('btn-step-fwd')?.addEventListener('click', () => stepReplay(1));
  document.getElementById('btn-speed')?.addEventListener('click', cycleReplaySpeed);
  document.getElementById('btn-jump-rt')?.addEventListener('click', jumpReplayToEnd);
  document.getElementById('btn-exit-replay')?.addEventListener('click', exitReplayMode);

  document.getElementById('btn-quick-buy')?.addEventListener('click', () => openOrderModal('LONG'));
  document.getElementById('btn-quick-sell')?.addEventListener('click', () => openOrderModal('SHORT'));
  document.getElementById('btn-drawer-buy')?.addEventListener('click', () => openOrderModal('LONG'));
  document.getElementById('btn-drawer-sell')?.addEventListener('click', () => openOrderModal('SHORT'));
  document.getElementById('btn-pos-be')?.addEventListener('click', movePositionToBreakeven);
  document.getElementById('btn-pos-close')?.addEventListener('click', closeOpenPositionManual);
  document.getElementById('ord-sl')?.addEventListener('input', updateOrderModalPreview);
  document.getElementById('ord-tp')?.addEventListener('input', updateOrderModalPreview);
  document.getElementById('btn-confirm-order')?.addEventListener('click', confirmOrderFromModal);

  document.querySelectorAll('.tv-dtab').forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.dtab;
      document.querySelectorAll('.tv-dtab').forEach(t => t.classList.toggle('active', t === tab));
      document.querySelectorAll('.tv-drawer-pane').forEach(p => p.classList.toggle('active', p.id === 'dtab-' + target));
      if (target === 'perf') setTimeout(renderEquityCurve, 20);
    });
  });

  document.getElementById('btn-export-journal')?.addEventListener('click', exportJournalCsv);
  document.getElementById('btn-reset-journal')?.addEventListener('click', resetTradingAccount);

  document.getElementById('cfg-balance')?.addEventListener('change', (e) => {
    const v = Math.max(100, parseFloat(e.target.value) || 100000);
    state.trading.startingBalance = v;
    if (!state.trading.trades.length) state.trading.balance = v;
    saveTradingState(); updateTradingStatsUI();
  });
  document.getElementById('cfg-risk-mode')?.addEventListener('change', (e) => {
    state.trading.riskMode = e.target.value; saveTradingState();
  });
  document.getElementById('cfg-risk')?.addEventListener('change', (e) => {
    state.trading.riskPct = Math.max(0.05, parseFloat(e.target.value) || 1); saveTradingState();
  });
  document.getElementById('cfg-risk-usd')?.addEventListener('change', (e) => {
    state.trading.riskUsd = Math.max(1, parseFloat(e.target.value) || 1000); saveTradingState();
  });

  document.querySelectorAll('[data-range]').forEach(btn => {
    btn.addEventListener('click', () => applyQuickDateRange(btn.dataset.range));
  });
  document.getElementById('btn-goto-date')?.addEventListener('click', openGoToModal);
  document.getElementById('btn-mob-goto')?.addEventListener('click', openGoToModal);
  document.getElementById('btn-confirm-goto')?.addEventListener('click', confirmGoToDate);
  document.getElementById('btn-ny-clock')?.addEventListener('click', () => {
    showToast('Chart & Replay anchored to America/New_York (Auto EST/EDT)');
  });

  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.close)?.classList.remove('open'));
  });
  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.remove('open');
    });
  });

  const dz = document.getElementById('dropzone');
  const fi = document.getElementById('file-input');
  dz?.addEventListener('click', () => fi?.click());
  fi?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) handleFileImport(e.target.files[0]);
    fi.value = '';
  });
  dz?.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
  dz?.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz?.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    if (e.dataTransfer?.files?.[0]) handleFileImport(e.dataTransfer.files[0]);
  });

  document.getElementById('dataset-list')?.addEventListener('click', async (e) => {
    const loadBtn = e.target.closest('[data-load-ds]');
    if (loadBtn) {
      setPaneDataset(state.activePane, loadBtn.dataset.loadDs);
      document.getElementById('modal-data')?.classList.remove('open');
      return;
    }
    const delBtn = e.target.closest('[data-del-ds]');
    if (delBtn) {
      const id = delBtn.dataset.delDs;
      state.datasets = state.datasets.filter(d => d.id !== id);
      await deleteDatasetFromDb(id);
      if (panes[0].datasetId === id && state.datasets[0]) setPaneDataset(0, state.datasets[0].id);
      if (panes[1].datasetId === id && state.datasets[0]) setPaneDataset(1, state.datasets[0].id);
      renderDatasetList();
      showToast('Dataset deleted');
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.tv-dropdown') && !e.target.closest('#btn-tf-dropdown') && !e.target.closest('#btn-tf-mobile-pill') && !e.target.closest('#btn-mob-tf') && !e.target.closest('#btn-layout-menu') && !e.target.closest('#btn-magnet-dock')) {
      closeAllDropdowns();
    }
  });

  document.addEventListener('keydown', (e) => {
    const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    const quickOpen = document.getElementById('quick-tf-modal')?.classList.contains('open');

    if (quickOpen) {
      if (e.key === 'Escape') { closeQuickTfPopup(); return; }
      if (e.key === 'Backspace') {
        e.preventDefault();
        quickTfBuffer = quickTfBuffer.slice(0, -1);
        if (!quickTfBuffer) closeQuickTfPopup(); else updateQuickTfPopup();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const m = parseQuickIntervalInput(quickTfBuffer);
        if (m) setPaneTimeframe(state.activePane, m.id);
        closeQuickTfPopup();
        return;
      }
      if (/^[0-9mhdwMHDW]$/.test(e.key)) {
        e.preventDefault();
        quickTfBuffer = (quickTfBuffer + e.key).slice(0, 5);
        updateQuickTfPopup();
        return;
      }
    }

    if (inInput) return;

    if (e.key === 'Escape') {
      closeAllDropdowns();
      closeAllStylePopovers();
      document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
      if (state.replay.cutMode) cancelCutMode();
      else if (state.drawing.tool !== 'cursor') setDrawingTool('cursor');
      else if (state.drawing.selectedId) {
        state.drawing.selectedId = null;
        updateSelectionToolbar();
        renderAllPaneDrawings();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redoDrawing(); else undoDrawing();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redoDrawing();
      return;
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && state.drawing.selectedId) {
      e.preventDefault();
      deleteSelectedDrawing();
      return;
    }

    if (e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 't') { e.preventDefault(); setDrawingTool('trendline'); return; }
      if (k === 'j') { e.preventDefault(); setDrawingTool('hray'); return; }
      if (k === 'v') { e.preventDefault(); setDrawingTool('vline'); return; }
      if (k === 'b') { e.preventDefault(); setDrawingTool('rect'); return; }
      if (k === 'g') { e.preventDefault(); openGoToModal(); return; }
      if (k === 'r') { e.preventDefault(); fitView(); return; }
    }

    if (state.replay.active) {
      if (e.key === ' ') { e.preventDefault(); toggleReplayPlay(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepReplay(1); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepReplay(-1); return; }
    }

    if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[1-9]$/.test(e.key)) {
      e.preventDefault();
      openQuickTfPopup(e.key);
    }
  });
}

/* =====================================================================
   APPLICATION BOOTSTRAP
   ===================================================================== */
async function bootEasyBacktest() {
  loadTradingState();
  loadDrawingsFromStorage();

  const samples = createBuiltInSamples();
  const saved = await loadSavedDatasetsFromDb();
  state.datasets = [...saved, ...samples];

  panes[0].datasetId = state.datasets[0].id;
  panes[1].datasetId = state.datasets[0].id;

  if (state.theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');

  initPaneChart(panes[0]);
  initPaneChart(panes[1]);
  bindPaneDrawingEvents(panes[0]);
  bindPaneDrawingEvents(panes[1]);
  initStylePopovers();
  initPaneSplitter();
  makeFloatingDraggable('draw-toolbar', 'draw-drag-grip', 'eb_favbar_pos');
  makeFloatingDraggable('sel-bar', 'sel-drag-grip', null);
  bindAllUIEvents();

  document.getElementById('draw-toolbar')?.classList.toggle('hidden', !state.drawing.favBarVisible);
  document.getElementById('btn-toggle-favbar')?.classList.toggle('active', state.drawing.favBarVisible);

  setLayoutMode(state.layout);
  renderAllVisiblePanes(false);
  renderTopTimeframeStrip();
  renderIntervalDropdown();
  updateTradingStatsUI();
  updateOpenPositionPill();
  updateUndoRedoButtons();
  updateLiveNyClock();
  setInterval(updateLiveNyClock, 1000);

  const stage = document.getElementById('tv-panes-stage');
  if (stage && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      resizeAllCharts();
      renderTopTimeframeStrip();
    }).observe(stage);
  }
  window.addEventListener('resize', () => {
    resizeAllCharts();
    renderTopTimeframeStrip();
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !location.href.startsWith('blob:')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootEasyBacktest);
} else {
  bootEasyBacktest();
}
