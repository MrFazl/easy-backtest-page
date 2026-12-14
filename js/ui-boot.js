'use strict';

// =========================================================================
// Modals, Datasets List & Stats Rendering
// =========================================================================
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

function renderTimeframeModal() {
  const baseSec = getActiveDataset()?.baseTfSec || 60;
  const grid = document.getElementById('tf-grid');
  grid.innerHTML = '';
  for (const tf of TIMEFRAMES) {
    const btn = document.createElement('button');
    btn.className = 'tf-chip' + (state.activeTfSec === tf.sec ? ' active' : '');
    btn.textContent = tf.label;
    btn.disabled = tf.sec < baseSec;
    btn.addEventListener('click', () => { state.activeTfSec = tf.sec; updateHeaderMeta(); refreshChartData(false); closeModal('modal-tf'); });
    grid.appendChild(btn);
  }
}

function renderDatasetList() {
  const container = document.getElementById('dataset-list');
  container.innerHTML = '';
  for (const ds of state.datasets) {
    const card = document.createElement('div');
    card.className = 'list-card' + (ds.id === state.activeDatasetId ? ' active' : '');
    const meta = document.createElement('div');
    meta.className = 'list-meta';
    const firstT = ds.candles.length ? formatEST(ds.candles[0].time) : '';
    const lastT = ds.candles.length ? formatEST(ds.candles[ds.candles.length - 1].time) : '';
    meta.innerHTML = `<div class="list-name">${ds.symbol} ${ds.builtIn ? '(Demo)' : ''}</div><div class="list-sub">${ds.candles.length.toLocaleString()} bars · ${firstT} → ${lastT}</div>`;
    const acts = document.createElement('div');
    acts.style.display = 'flex'; acts.style.gap = '6px';
    const loadBtn = document.createElement('button');
    loadBtn.className = 'pill-btn' + (ds.id === state.activeDatasetId ? ' accent' : '');
    loadBtn.textContent = ds.id === state.activeDatasetId ? 'Active' : 'Load';
    loadBtn.addEventListener('click', () => { loadDataset(ds.id, true); closeModal('modal-data'); showToast(`Loaded ${ds.symbol}`); });
    acts.appendChild(loadBtn);
    if (!ds.builtIn) {
      const delBtn = document.createElement('button');
      delBtn.className = 'sel-action del'; delBtn.textContent = '✕';
      delBtn.addEventListener('click', async () => {
        await idbDelete(ds.id);
        state.datasets = state.datasets.filter(x => x.id !== ds.id);
        if (state.activeDatasetId === ds.id && state.datasets.length) loadDataset(state.datasets[0].id, true);
        renderDatasetList(); showToast('Dataset deleted');
      });
      acts.appendChild(delBtn);
    }
    card.appendChild(meta); card.appendChild(acts); container.appendChild(card);
  }
}

function renderStatsModal() {
  const trades = state.trades;
  const netPnl = state.balance - state.startBalance;
  const wins = trades.filter(t => t.pnl > 0), losses = trades.filter(t => t.pnl < 0);
  const wr = trades.length ? (wins.length / trades.length) * 100 : 0;
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const pf = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? 99.9 : 0);
  const totalR = trades.reduce((s, t) => s + t.rMult, 0);
  let peak = state.startBalance, maxDD = 0;
  const eqPoints = [state.startBalance];
  for (const t of trades) {
    eqPoints.push(t.balanceAfter);
    if (t.balanceAfter > peak) peak = t.balanceAfter;
    const dd = peak > 0 ? ((peak - t.balanceAfter) / peak) * 100 : 0;
    if (dd > maxDD) maxDD = dd;
  }
  document.getElementById('st-balance').textContent = `$${state.balance.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  const pnlEl = document.getElementById('st-pnl');
  pnlEl.textContent = `${netPnl >= 0 ? '+' : ''}$${netPnl.toFixed(0)}`;
  pnlEl.style.color = netPnl >= 0 ? 'var(--green)' : 'var(--red)';
  document.getElementById('st-wr').textContent = `${wr.toFixed(1)}%`;
  document.getElementById('st-pf').textContent = pf.toFixed(2);
  document.getElementById('st-dd').textContent = `${maxDD.toFixed(1)}%`;
  document.getElementById('st-r').textContent = `${totalR >= 0 ? '+' : ''}${totalR.toFixed(2)}R`;
  document.getElementById('cfg-balance').value = state.startBalance;
  document.getElementById('cfg-risk').value = state.riskPct;

  const ec = document.getElementById('equity-canvas'), ectx = ec.getContext('2d');
  const dpr = window.devicePixelRatio || 1, ew = ec.clientWidth || 320, eh = ec.clientHeight || 108;
  ec.width = ew * dpr; ec.height = eh * dpr; ectx.setTransform(dpr, 0, 0, dpr, 0, 0); ectx.clearRect(0, 0, ew, eh);
  const minE = Math.min(...eqPoints) * 0.999, maxE = Math.max(...eqPoints) * 1.001, span = Math.max(1, maxE - minE);
  ectx.beginPath();
  eqPoints.forEach((val, idx) => {
    const px = eqPoints.length === 1 ? ew / 2 : (idx / (eqPoints.length - 1)) * (ew - 16) + 8;
    const py = eh - 10 - ((val - minE) / span) * (eh - 20);
    if (idx === 0) ectx.moveTo(px, py); else ectx.lineTo(px, py);
  });
  ectx.strokeStyle = netPnl >= 0 ? '#0f9d58' : '#d93025'; ectx.lineWidth = 2; ectx.stroke();

  const listEl = document.getElementById('trade-history-list');
  listEl.innerHTML = '';
  if (!trades.length) { listEl.innerHTML = '<div class="list-sub">No closed trades yet. Use Replay + Buy/Sell or Execute from a Long/Short tool.</div>'; return; }
  for (let i = trades.length - 1; i >= 0; i--) {
    const t = trades[i], row = document.createElement('div');
    row.className = 'list-card';
    row.innerHTML = `<div class="list-meta"><div class="list-name">${t.side} ${t.symbol} · ${t.reason}</div><div class="list-sub">${formatEST(t.entryTime)} → ${formatEST(t.exitTime)} · ${formatPrice(t.entry)} → ${formatPrice(t.exit)}</div></div><div style="text-align:right;font-weight:700;font-size:12.5px;color:${t.pnl >= 0 ? 'var(--green)' : 'var(--red)'}">${t.pnl >= 0 ? '+' : ''}$${t.pnl.toFixed(0)}<br><span style="font-size:10.5px;">${t.rMult >= 0 ? '+' : ''}${t.rMult.toFixed(2)}R</span></div>`;
    listEl.appendChild(row);
  }
}

function exportTradesCSV() {
  if (!state.trades.length) { showToast('No trades to export.'); return; }
  const cols = ['symbol', 'side', 'entry_est', 'exit_est', 'entry', 'exit', 'sl', 'tp', 'pnl', 'r_mult', 'reason', 'balance_after'];
  const lines = [cols.join(',')];
  for (const t of state.trades) {
    lines.push([t.symbol, t.side, formatEST(t.entryTime), formatEST(t.exitTime), t.entry, t.exit, t.sl, t.tp, t.pnl, t.rMult, t.reason, t.balanceAfter].join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `easy_backtest_journal_${Date.now()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Journal CSV downloaded');
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

// Event Wiring
document.querySelectorAll('.tool-btn').forEach(btn => btn.addEventListener('click', () => setActiveTool(btn.dataset.tool)));
document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
document.querySelectorAll('.modal-backdrop').forEach(bg => bg.addEventListener('click', (e) => { if (e.target === bg) bg.classList.remove('open'); }));

document.getElementById('btn-price-mode').addEventListener('click', () => {
  const modes = ['bid', 'ask', 'mid'];
  state.priceMode = modes[(modes.indexOf(state.priceMode) + 1) % modes.length];
  updateHeaderMeta(); refreshChartData(false); showToast(`Price feed: ${state.priceMode.toUpperCase()}`);
});
document.getElementById('btn-replay-pill').addEventListener('click', toggleReplayBar);
document.getElementById('btn-nav-replay').addEventListener('click', toggleReplayBar);
document.getElementById('btn-stats-top').addEventListener('click', () => { renderStatsModal(); openModal('modal-stats'); });
document.getElementById('btn-theme').addEventListener('click', () => {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  try { localStorage.setItem('easy_backtest_theme', state.theme); } catch (_) {}
  applyChartTheme();
});

document.getElementById('btn-cut-mode').addEventListener('click', () => { stopPlayback(); state.cutMode = !state.cutMode; updateReplayUI(); });
document.getElementById('btn-cancel-cut').addEventListener('click', () => { state.cutMode = false; updateReplayUI(); renderDrawings(); });
document.getElementById('btn-step-fwd').addEventListener('click', stepForward);
document.getElementById('btn-step-back').addEventListener('click', stepBackward);
document.getElementById('btn-play-pause').addEventListener('click', togglePlayback);
document.getElementById('btn-speed').addEventListener('click', () => {
  state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
  document.getElementById('btn-speed').textContent = SPEEDS[state.speedIdx].label;
  if (state.isPlaying) { clearInterval(state.playTimer); state.playTimer = setInterval(stepForward, SPEEDS[state.speedIdx].ms); }
});
document.getElementById('btn-exit-replay').addEventListener('click', exitReplay);
document.getElementById('btn-quick-buy').addEventListener('click', () => openOrderModal('LONG'));
document.getElementById('btn-quick-sell').addEventListener('click', () => openOrderModal('SHORT'));

document.getElementById('ord-sl').addEventListener('input', updateOrderPreview);
document.getElementById('ord-tp').addEventListener('input', updateOrderPreview);
document.getElementById('btn-confirm-order').addEventListener('click', () => {
  const bar = getCurrentBar(); if (!bar) return;
  const side = state.pendingOrderSide;
  const entry = side === 'LONG' ? bar.ac : bar.bc;
  closeModal('modal-order');
  executeTrade(side, entry, parseFloat(document.getElementById('ord-sl').value), parseFloat(document.getElementById('ord-tp').value));
});

document.getElementById('btn-pos-be').addEventListener('click', () => {
  if (!state.openPosition) return;
  state.openPosition.sl = state.openPosition.entry;
  drawPositionPriceLines(); showToast('Stop Loss moved to Breakeven');
});
document.getElementById('btn-pos-close').addEventListener('click', () => {
  const bar = getCurrentBar(); if (!state.openPosition || !bar) return;
  closeOpenPosition(state.openPosition.side === 'LONG' ? bar.bc : bar.ac, bar.time, 'Manual');
});

const TV_PALETTE = [
  '#ffffff','#d1d4dc','#b2b5be','#9598a1','#787b86','#5d606b','#434651','#2a2e39','#131722','#000000',
  '#f23645','#ff9800','#ffeb3b','#4caf50','#089981','#00bcd4','#2962ff','#673ab7','#9c27b0','#e91e63',
  '#fccbcd','#ffe0b2','#fff9c4','#c8e6c9','#ace5dc','#b2ebf2','#bbd9fb','#d1c4e9','#e1bee7','#f8bbd0',
  '#faa1a4','#ffcc80','#fff59d','#a5d6a7','#70ccbd','#80deea','#90bff9','#b39ddb','#ce93d8','#f48fb1',
  '#f77c80','#ffb74d','#fff176','#81c784','#42bda8','#4dd0e1','#5b9cf6','#9575cd','#ba68c8','#f06292',
  '#f7525f','#ffa726','#ffee58','#66bb6a','#22ab94','#26c6da','#3179f5','#7e57c2','#ab47bc','#ec407a',
  '#b22833','#f57c00','#fbc02d','#388e3c','#056656','#0097a7','#1848cc','#512da8','#7b1fa2','#c2185b',
  '#801922','#e65100','#f57f17','#1b5e20','#00332a','#006064','#0c3299','#311b92','#4a148c','#880e4f'
];
const colorGrid = document.getElementById('tv-color-grid');
for (const hex of TV_PALETTE) {
  const sw = document.createElement('button');
  sw.className = 'tv-swatch';
  sw.dataset.c = hex;
  sw.style.background = hex;
  sw.addEventListener('click', () => {
    const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
    pushUndo();
    if (state.colorTarget === 'fill') { d.fillColor = hex; }
    else if (state.colorTarget === 'profit') { d.profitColor = hex; if (state.toolDefaults[d.type]) state.toolDefaults[d.type].profitColor = hex; }
    else if (state.colorTarget === 'stop') { d.stopColor = hex; if (state.toolDefaults[d.type]) state.toolDefaults[d.type].stopColor = hex; }
    else { d.color = hex; if (state.toolDefaults[d.type]) state.toolDefaults[d.type].color = hex; }
    syncStyleBar(d); renderDrawings();
  });
  colorGrid.appendChild(sw);
}

function togglePopover(popId, btnId) {
  const wasOpen = state.activePopover === popId;
  closePopovers();
  if (!wasOpen) {
    state.activePopover = popId;
    document.getElementById(popId).classList.add('open');
    const btn = document.getElementById(btnId);
    if (btn) btn.classList.add('active');
  }
}
function openColorPopover(target, btnId) {
  const wasSame = state.activePopover === 'pop-color' && state.colorTarget === target;
  closePopovers();
  if (!wasSame) {
    state.colorTarget = target;
    state.activePopover = 'pop-color';
    document.getElementById('pop-color').classList.add('open');
    const btn = document.getElementById(btnId);
    if (btn) btn.classList.add('active');
    const d = state.drawings.find(x => x.id === state.selectedId);
    if (d) syncStyleBar(d);
  }
}
document.getElementById('btn-tv-color').addEventListener('click', () => openColorPopover('stroke', 'btn-tv-color'));
document.getElementById('btn-tv-fill').addEventListener('click', () => openColorPopover('fill', 'btn-tv-fill'));
document.getElementById('btn-tv-profit').addEventListener('click', () => openColorPopover('profit', 'btn-tv-profit'));
document.getElementById('btn-tv-stop').addEventListener('click', () => openColorPopover('stop', 'btn-tv-stop'));
document.getElementById('btn-tv-bold').addEventListener('click', () => { const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return; d.bold = d.bold === false ? true : false; syncStyleBar(d); renderDrawings(); });
document.getElementById('btn-tv-italic').addEventListener('click', () => { const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return; d.italic = !d.italic; syncStyleBar(d); renderDrawings(); });
document.getElementById('tv-text-color').addEventListener('input', (e) => { const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return; d.textColor = e.target.value; document.getElementById('tv-text-bar').style.background = e.target.value; renderDrawings(); });
document.getElementById('btn-jump-rt').addEventListener('click', () => { exitReplay(); });
document.getElementById('btn-tv-text').addEventListener('click', () => { togglePopover('pop-text', 'btn-tv-text'); if (state.activePopover === 'pop-text') document.getElementById('tv-label-input').focus(); });
document.getElementById('btn-tv-width').addEventListener('click', () => togglePopover('pop-width', 'btn-tv-width'));
document.getElementById('btn-tv-style').addEventListener('click', () => togglePopover('pop-style', 'btn-tv-style'));
document.getElementById('btn-tv-more').addEventListener('click', () => togglePopover('pop-more', 'btn-tv-more'));

document.getElementById('tv-custom-color').addEventListener('input', (e) => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  if (state.colorTarget === 'fill') { d.fillColor = e.target.value; }
  else if (state.colorTarget === 'profit') { d.profitColor = e.target.value; if (state.toolDefaults[d.type]) state.toolDefaults[d.type].profitColor = d.profitColor; }
  else if (state.colorTarget === 'stop') { d.stopColor = e.target.value; if (state.toolDefaults[d.type]) state.toolDefaults[d.type].stopColor = d.stopColor; }
  else { d.color = e.target.value; if (state.toolDefaults[d.type]) state.toolDefaults[d.type].color = d.color; }
  syncStyleBar(d); renderDrawings();
});
document.getElementById('tv-opacity-slider').addEventListener('input', (e) => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  const val = Number(e.target.value) / 100;
  d.opacity = val;
  if (state.toolDefaults[d.type]) state.toolDefaults[d.type].opacity = val;
  document.getElementById('tv-opacity-val').textContent = e.target.value + '%';
  renderDrawings();
});
document.querySelectorAll('#tv-width-opts .tv-opt-btn').forEach(btn => btn.addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  pushUndo(); d.lineWidth = Number(btn.dataset.w);
  if (state.toolDefaults[d.type]) state.toolDefaults[d.type].lineWidth = d.lineWidth;
  syncStyleBar(d); renderDrawings(); closePopovers();
}));
document.querySelectorAll('#tv-style-opts .tv-opt-btn').forEach(btn => btn.addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  pushUndo(); d.lineStyle = btn.dataset.ls;
  if (state.toolDefaults[d.type]) state.toolDefaults[d.type].lineStyle = d.lineStyle;
  syncStyleBar(d); renderDrawings(); closePopovers();
}));
document.getElementById('tv-label-input').addEventListener('input', (e) => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  d.label = e.target.value; renderDrawings();
});
document.querySelectorAll('#tv-fontsize-opts .tv-opt-btn').forEach(btn => btn.addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  d.fontSize = Number(btn.dataset.fs);
  if (state.toolDefaults[d.type]) state.toolDefaults[d.type].fontSize = d.fontSize;
  syncStyleBar(d); renderDrawings();
}));
document.getElementById('btn-tv-angle').addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d || d.type !== 'trendline') return;
  pushUndo();
  if (!d.snapHorz) {
    d._prevP2 = d.p2;
    d.p2 = d.p1;
    d.snapHorz = true;
    showToast('Straightened horizontal (0°)');
  } else {
    d.snapHorz = false;
    if (d._prevP2 !== undefined && Math.abs(d._prevP2 - d.p1) > 1e-9) {
      d.p2 = d._prevP2;
    }
    showToast('Free angle unlocked');
  }
  syncStyleBar(d); renderDrawings();
});
document.getElementById('btn-draw-exit').addEventListener('click', () => {
  setActiveTool(null);
  selectDrawing(null);
});
document.getElementById('btn-stay-draw').addEventListener('click', () => {
  state.stayInDrawMode = !state.stayInDrawMode;
  document.getElementById('btn-stay-draw').classList.toggle('active', state.stayInDrawMode);
  showToast(state.stayInDrawMode ? 'Stay in Drawing Mode: ON' : 'Stay in Drawing Mode: OFF');
});
document.getElementById('btn-hide-drawings').addEventListener('click', () => {
  state.drawingsHidden = !state.drawingsHidden;
  document.getElementById('btn-hide-drawings').classList.toggle('active', state.drawingsHidden);
  renderDrawings();
  showToast(state.drawingsHidden ? 'Drawings hidden' : 'Drawings visible');
});
document.getElementById('btn-clear-drawings').addEventListener('click', () => {
  if (!state.drawings.length) return;
  pushUndo();
  state.drawings = [];
  selectDrawing(null);
  setActiveTool(null);
  renderDrawings();
  showToast('All drawings cleared');
});
function updateMagnetUI() {
  document.getElementById('btn-magnet').classList.toggle('active', state.magnet !== 'off');
  document.getElementById('btn-mag-weak').classList.toggle('active', state.magnet === 'weak');
  document.getElementById('btn-mag-strong').classList.toggle('active', state.magnet === 'strong');
}
document.getElementById('btn-magnet').addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('pop-magnet').classList.toggle('open');
});
document.querySelectorAll('#pop-magnet .magnet-opt').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const mode = btn.dataset.mag;
    state.magnet = state.magnet === mode ? 'off' : mode;
    updateMagnetUI();
    document.getElementById('pop-magnet').classList.remove('open');
    showToast(state.magnet === 'off' ? 'Magnet OFF' : (state.magnet === 'weak' ? 'Weak magnet ON' : 'Strong magnet ON'));
    renderDrawings();
  });
});
document.addEventListener('click', (e) => {
  const pop = document.getElementById('pop-magnet');
  if (pop.classList.contains('open') && !pop.contains(e.target) && !e.target.closest('#btn-magnet')) {
    pop.classList.remove('open');
  }
});
document.getElementById('btn-step-cancel').addEventListener('click', () => setActiveTool(null));
document.getElementById('btn-tv-extend').addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  pushUndo(); d.extendRight = !d.extendRight;
  if (state.toolDefaults[d.type]) state.toolDefaults[d.type].extendRight = d.extendRight;
  syncStyleBar(d); renderDrawings(); closePopovers();
});
document.getElementById('btn-tv-lock').addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  d.locked = !d.locked; syncStyleBar(d); closePopovers();
  showToast(d.locked ? 'Drawing locked' : 'Drawing unlocked');
});
document.getElementById('btn-tv-clone').addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d) return;
  pushUndo();
  const copy = JSON.parse(JSON.stringify(d));
  copy.id = 'dr-' + Date.now();
  copy.locked = false;
  if (copy.t1 !== undefined) copy.t1 += state.activeTfSec * 4;
  if (copy.t2 !== undefined) copy.t2 += state.activeTfSec * 4;
  state.drawings.push(copy);
  selectDrawing(copy.id);
  showToast('Drawing cloned');
});
document.getElementById('btn-tv-close-sel').addEventListener('click', () => selectDrawing(null));

function makeDraggableToolbar(barEl, handleEl, storageKey) {
  let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0, lastTap = 0;
  const parent = document.getElementById('chart-wrap');

  function applyPos(left, top) {
    const pw = parent.clientWidth, ph = parent.clientHeight;
    const bw = barEl.offsetWidth, bh = barEl.offsetHeight;
    const clampedL = Math.max(6, Math.min(pw - bw - 6, left));
    const clampedT = Math.max(6, Math.min(ph - bh - 6, top));
    barEl.style.left = clampedL + 'px';
    barEl.style.top = clampedT + 'px';
    barEl.style.bottom = 'auto';
    barEl.style.transform = 'none';
    return { left: clampedL, top: clampedT };
  }

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
      setTimeout(() => applyPos(saved.left, saved.top), 50);
    }
  } catch (_) {}

  function onStart(e) {
    const now = Date.now();
    if (now - lastTap < 300) {
      barEl.style.left = '50%';
      barEl.style.top = '';
      barEl.style.bottom = '';
      barEl.style.transform = 'translateX(-50%)';
      try { localStorage.removeItem(storageKey); } catch (_) {}
      showToast('Toolbar position reset');
      lastTap = 0;
      return;
    }
    lastTap = now;
    e.preventDefault();
    e.stopPropagation();
    const pt = e.touches ? e.touches[0] : e;
    const pRect = parent.getBoundingClientRect();
    const bRect = barEl.getBoundingClientRect();
    origLeft = bRect.left - pRect.left;
    origTop = bRect.top - pRect.top;
    startX = pt.clientX;
    startY = pt.clientY;
    dragging = true;
    barEl.classList.add('dragging');
    applyPos(origLeft, origTop);
  }

  function onMove(e) {
    if (!dragging) return;
    e.preventDefault();
    const pt = e.touches ? e.touches[0] : e;
    applyPos(origLeft + (pt.clientX - startX), origTop + (pt.clientY - startY));
  }

  function onEnd() {
    if (!dragging) return;
    dragging = false;
    barEl.classList.remove('dragging');
    const pRect = parent.getBoundingClientRect();
    const bRect = barEl.getBoundingClientRect();
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        left: Math.round(bRect.left - pRect.left),
        top: Math.round(bRect.top - pRect.top)
      }));
    } catch (_) {}
  }

  handleEl.addEventListener('mousedown', onStart);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onEnd);
  handleEl.addEventListener('touchstart', onStart, { passive: false });
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('touchend', onEnd);
}

makeDraggableToolbar(document.getElementById('draw-toolbar'), document.getElementById('draw-drag-grip'), 'eb_pos_drawbar');
makeDraggableToolbar(document.getElementById('sel-bar'), document.getElementById('sel-drag-grip'), 'eb_pos_selbar');
document.getElementById('btn-sel-midline').addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d || d.type !== 'rect') return;
  pushUndo(); d.midline = d.midline === false ? true : false; renderDrawings();
});
document.getElementById('btn-sel-exec').addEventListener('click', () => {
  const d = state.drawings.find(x => x.id === state.selectedId); if (!d || (d.type !== 'long' && d.type !== 'short')) return;
  executeTrade(d.type === 'long' ? 'LONG' : 'SHORT', d.entry, d.sl, d.tp); selectDrawing(null);
});
document.getElementById('btn-sel-delete').addEventListener('click', () => {
  if (!state.selectedId) return;
  pushUndo(); state.drawings = state.drawings.filter(x => x.id !== state.selectedId); selectDrawing(null);
});
document.getElementById('btn-sel-done').addEventListener('click', () => selectDrawing(null));

document.getElementById('btn-symbol-picker').addEventListener('click', () => { renderDatasetList(); openModal('modal-data'); });
document.getElementById('btn-import-open').addEventListener('click', () => { renderDatasetList(); openModal('modal-data'); });
document.getElementById('btn-tf-picker').addEventListener('click', () => { renderTimeframeModal(); openModal('modal-tf'); });
document.getElementById('btn-undo').addEventListener('click', () => {
  if (!state.undoStack.length) return;
  state.redoStack.push(JSON.stringify(state.drawings)); state.drawings = JSON.parse(state.undoStack.pop());
  selectDrawing(null); updateUndoRedoButtons(); renderDrawings();
});
document.getElementById('btn-redo').addEventListener('click', () => {
  if (!state.redoStack.length) return;
  state.undoStack.push(JSON.stringify(state.drawings)); state.drawings = JSON.parse(state.redoStack.pop());
  selectDrawing(null); updateUndoRedoButtons(); renderDrawings();
});
document.getElementById('btn-fit').addEventListener('click', () => {
  if (useLWC && chart) chart.timeScale().fitContent();
  else { fb.from = Math.max(0, state.displayedCandles.length - 75); fb.to = state.displayedCandles.length + 6; renderFallbackChart(); renderDrawings(); }
});

const dropzone = document.getElementById('dropzone'), fileInput = document.getElementById('file-input');
dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.style.opacity = '0.8'; });
dropzone.addEventListener('dragleave', () => { dropzone.style.opacity = '1'; });
dropzone.addEventListener('drop', (e) => { e.preventDefault(); dropzone.style.opacity = '1'; if (e.dataTransfer.files?.[0]) handleImportedFile(e.dataTransfer.files[0]); });
fileInput.addEventListener('change', (e) => { if (e.target.files?.[0]) handleImportedFile(e.target.files[0]); fileInput.value = ''; });

async function handleImportedFile(file) {
  try {
    const text = await file.text();
    const ds = parseCandleText(text, file.name);
    const customSym = document.getElementById('import-sym-name').value.trim();
    if (customSym) { ds.symbol = customSym.toUpperCase(); ds.displayName = customSym; }
    state.priceMode = document.getElementById('import-price-col').value || 'bid';
    state.datasets.unshift(ds);
    await idbPut(ds);
    document.getElementById('import-sym-name').value = '';
    loadDataset(ds.id, true); renderDatasetList(); closeModal('modal-data');
    showToast(`Imported ${ds.candles.length.toLocaleString()} candles (${ds.symbol})`);
  } catch (err) { showToast('Import error: ' + (err.message || 'Invalid file')); }
}

document.getElementById('cfg-balance').addEventListener('change', (e) => {
  const v = parseFloat(e.target.value);
  if (v >= 100) { state.balance = +(state.balance + (v - state.startBalance)).toFixed(2); state.startBalance = v; updateTopBalancePill(); renderStatsModal(); }
});
document.getElementById('cfg-risk').addEventListener('change', (e) => {
  const v = parseFloat(e.target.value); if (v >= 0.1 && v <= 20) state.riskPct = v;
});
document.getElementById('btn-export-journal').addEventListener('click', exportTradesCSV);
document.getElementById('btn-reset-journal').addEventListener('click', () => {
  state.openPosition = null; clearPositionPriceLines(); state.trades = [];
  state.balance = state.startBalance; updateOpenPositionPnL(); updateTopBalancePill(); renderStatsModal(); showToast('Account reset');
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space' && state.replayActive) { e.preventDefault(); togglePlayback(); }
  else if (e.code === 'ArrowRight' && state.replayActive) { e.preventDefault(); stepForward(); }
  else if (e.code === 'ArrowLeft' && state.replayActive) { e.preventDefault(); stepBackward(); }
  else if (e.code === 'Escape') { setActiveTool(null); selectDrawing(null); state.cutMode = false; updateReplayUI(); }
});

async function boot() {
  try {
    const savedTheme = localStorage.getItem('easy_backtest_theme');
    if (savedTheme === 'dark' || savedTheme === 'light') {
      state.theme = savedTheme;
      document.documentElement.setAttribute('data-theme', state.theme);
    }
  } catch (_) {}

  await openDB();
  const saved = await idbGetAll();
  const demoNas = generateDemoDataset('NAS100', 'US 100 Cash CFD', 26890.00, 4.2, 1.1, 4219);
  const demoXau = generateDemoDataset('XAU/USD', 'Gold Spot / USD', 2642.50, 0.85, 0.35, 9187);
  state.datasets = [...saved, demoNas, demoXau];

  initChart();
  loadDataset(state.datasets[0].id, true);
  updateTopBalancePill();
}

window.addEventListener('load', () => {
  boot();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
});
