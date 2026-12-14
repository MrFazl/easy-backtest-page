'use strict';

// =========================================================================
// Active Dataset & Chart Rendering
// =========================================================================
function getActiveDataset() {
  return state.datasets.find(d => d.id === state.activeDatasetId) || state.datasets[0];
}

function loadDataset(id, resetReplay = true) {
  const ds = state.datasets.find(d => d.id === id);
  if (!ds) return;
  state.activeDatasetId = ds.id;
  if (state.activeTfSec < ds.baseTfSec) state.activeTfSec = ds.baseTfSec;
  if (!ds.hasAsk && state.priceMode !== 'bid') state.priceMode = 'bid';
  if (resetReplay) {
    stopPlayback();
    state.replayActive = false;
    state.replayIdx = ds.candles.length - 1;
    state.cutMode = false;
    state.drawings = [];
    state.undoStack = [];
    state.redoStack = [];
    selectDrawing(null);
    updateUndoRedoButtons();
    updateReplayUI();
  }
  updateHeaderMeta();
  refreshChartData(true);
}

function refreshChartData(fit = false) {
  const ds = getActiveDataset();
  if (!ds) return;
  const endIdx = state.replayActive ? Math.max(0, Math.min(state.replayIdx, ds.candles.length - 1)) : ds.candles.length - 1;
  const slice = ds.candles.slice(0, endIdx + 1);
  const bars = resampleCandles(slice, state.activeTfSec, state.priceMode);
  state.displayedCandles = bars;

  if (useLWC && candleSeries) {
    candleSeries.setData(bars);
    if (fit && chart) {
      const len = bars.length;
      if (len > 90) chart.timeScale().setVisibleLogicalRange({ from: len - 85, to: len + 20 });
      else chart.timeScale().fitContent();
    }
  } else {
    if (fit || fb.to === 0) {
      const len = bars.length;
      fb.from = Math.max(0, len - 75);
      fb.to = len + 6;
    } else if (state.replayActive) {
      const len = bars.length;
      if (len > fb.to - 4) {
        const span = fb.to - fb.from;
        fb.to = len + 6;
        fb.from = fb.to - span;
      }
    }
    renderFallbackChart();
  }

  updatePriceHeader();
  updateReplayTimeTag();
  updateOpenPositionPnL();
  renderDrawings();
}

function formatPrice(p) {
  if (p === null || p === undefined || Number.isNaN(p)) return '--';
  const abs = Math.abs(p);
  if (abs >= 1000) return p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 50) return p.toFixed(2);
  return p.toFixed(5);
}

function formatEST(ts) {
  const d = new Date(ts * 1000);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function updateHeaderMeta() {
  const ds = getActiveDataset();
  if (!ds) return;
  document.getElementById('sym-title').textContent = ds.displayName;
  document.getElementById('nav-symbol').textContent = ds.symbol;
  document.getElementById('nav-symbol-sub').textContent = ds.builtIn ? 'Sample M1' : `${ds.candles.length.toLocaleString()} bars`;
  const badge = document.getElementById('sym-badge');
  if (ds.symbol.includes('NAS') || ds.symbol.includes('100')) { badge.textContent = '100'; badge.style.background = '#1496c8'; }
  else if (ds.symbol.includes('XAU') || ds.symbol.includes('GOLD')) { badge.textContent = 'AU'; badge.style.background = '#d97706'; }
  else { badge.textContent = ds.symbol.slice(0, 3); badge.style.background = '#5f2ca6'; }

  const tfObj = TIMEFRAMES.find(t => t.sec === state.activeTfSec);
  document.getElementById('nav-tf').textContent = tfObj ? tfObj.label : `${Math.round(state.activeTfSec / 60)}m`;

  const pmBtn = document.getElementById('btn-price-mode');
  pmBtn.textContent = state.priceMode.charAt(0).toUpperCase() + state.priceMode.slice(1);
  pmBtn.style.display = ds.hasAsk ? 'inline-flex' : 'none';
}

function updatePriceHeader() {
  const bars = state.displayedCandles;
  if (!bars.length) return;
  const first = bars[0], last = bars[bars.length - 1];
  const diff = last.close - first.open;
  const pct = first.open !== 0 ? (diff / first.open) * 100 : 0;
  document.getElementById('hdr-price').textContent = formatPrice(last.close);
  const chgEl = document.getElementById('hdr-change');
  const sign = diff >= 0 ? '+' : '';
  chgEl.textContent = `${sign}${formatPrice(diff)} (${sign}${pct.toFixed(2)}%)`;
  chgEl.className = 'price-chg ' + (diff >= 0 ? 'pos' : 'neg');
}

function updateReplayTimeTag() {
  const ds = getActiveDataset();
  const tag = document.getElementById('replay-time-tag');
  if (!ds || !ds.candles.length) { tag.textContent = '--'; return; }
  const idx = state.replayActive ? state.replayIdx : ds.candles.length - 1;
  tag.textContent = formatEST(ds.candles[Math.min(idx, ds.candles.length - 1)].time) + ' EST';
}

// =========================================================================
// Bar Replay Engine
// =========================================================================
function toggleReplayBar() {
  const ds = getActiveDataset();
  if (!ds) return;
  if (!state.replayActive) {
    state.replayActive = true;
    if (state.replayIdx >= ds.candles.length - 1) {
      state.replayIdx = Math.max(30, Math.floor(ds.candles.length * 0.45));
    }
    updateReplayUI();
    refreshChartData(true);
    showToast('Bar Replay active — press ▶ or ⏭ to step forward');
  } else {
    exitReplay();
  }
}

function exitReplay() {
  stopPlayback();
  state.replayActive = false;
  state.cutMode = false;
  const ds = getActiveDataset();
  if (ds) state.replayIdx = ds.candles.length - 1;
  updateReplayUI();
  refreshChartData(false);
  showToast('Exited Bar Replay');
}

function updateReplayUI() {
  document.getElementById('replay-bar').classList.toggle('visible', state.replayActive);
  document.getElementById('btn-replay-pill').classList.toggle('replay-active', state.replayActive);
  document.getElementById('btn-nav-replay').classList.toggle('active', state.replayActive);
  document.getElementById('cut-banner').classList.toggle('visible', state.cutMode);
  document.getElementById('btn-cut-mode').classList.toggle('active', state.cutMode);
  document.getElementById('btn-play-pause').textContent = state.isPlaying ? '⏸' : '▶';
  document.getElementById('btn-speed').textContent = SPEEDS[state.speedIdx].label;
  setTimeout(resizeAll, 20);
}

function cutAtTimestamp(ts) {
  const ds = getActiveDataset();
  if (!ds) return;
  let found = ds.candles.length - 1;
  for (let i = 0; i < ds.candles.length; i++) {
    if (ds.candles[i].time >= ts) { found = i; break; }
  }
  state.replayActive = true;
  state.replayIdx = Math.max(10, found);
  state.cutMode = false;
  stopPlayback();
  updateReplayUI();
  refreshChartData(false);
  showToast('Replay set to ' + formatEST(ds.candles[state.replayIdx].time) + ' EST');
}

function stepForward() {
  const ds = getActiveDataset();
  if (!ds || !state.replayActive) return;
  const stepBars = Math.max(1, Math.round(state.activeTfSec / ds.baseTfSec));
  const prevIdx = state.replayIdx;
  const nextIdx = Math.min(ds.candles.length - 1, state.replayIdx + stepBars);
  if (nextIdx === prevIdx) { stopPlayback(); showToast('Reached end of dataset'); return; }
  for (let i = prevIdx + 1; i <= nextIdx; i++) checkOpenPositionOnBar(ds.candles[i]);
  state.replayIdx = nextIdx;
  refreshChartData(false);
}

function stepBackward() {
  const ds = getActiveDataset();
  if (!ds || !state.replayActive) return;
  stopPlayback();
  const stepBars = Math.max(1, Math.round(state.activeTfSec / ds.baseTfSec));
  state.replayIdx = Math.max(5, state.replayIdx - stepBars);
  refreshChartData(false);
}

function togglePlayback() {
  if (state.isPlaying) { stopPlayback(); }
  else {
    if (!state.replayActive) toggleReplayBar();
    state.isPlaying = true;
    updateReplayUI();
    state.playTimer = setInterval(stepForward, SPEEDS[state.speedIdx].ms);
  }
}

function stopPlayback() {
  if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = null; }
  state.isPlaying = false;
  document.getElementById('btn-play-pause').textContent = '▶';
}

// =========================================================================
// Paper Trading / Backtest Execution Engine
// =========================================================================
function getCurrentBar() {
  const ds = getActiveDataset();
  if (!ds || !ds.candles.length) return null;
  const idx = state.replayActive ? state.replayIdx : ds.candles.length - 1;
  return ds.candles[Math.min(idx, ds.candles.length - 1)];
}

function openOrderModal(side) {
  const bar = getCurrentBar();
  if (!bar) return;
  state.pendingOrderSide = side;
  const entry = side === 'LONG' ? bar.ac : bar.bc;
  const recent = state.displayedCandles.slice(-20);
  let atr = 0;
  for (const b of recent) atr += (b.high - b.low);
  atr = (atr / Math.max(1, recent.length)) || (entry * 0.0015);
  document.getElementById('order-modal-title').textContent = `${side} Market @ ${formatPrice(entry)}`;
  document.getElementById('ord-sl').value = +(side === 'LONG' ? entry - atr * 1.5 : entry + atr * 1.5).toFixed(2);
  document.getElementById('ord-tp').value = +(side === 'LONG' ? entry + atr * 3.0 : entry - atr * 3.0).toFixed(2);
  updateOrderPreview();
  openModal('modal-order');
}

function updateOrderPreview() {
  const bar = getCurrentBar();
  if (!bar) return;
  const entry = state.pendingOrderSide === 'LONG' ? bar.ac : bar.bc;
  const sl = parseFloat(document.getElementById('ord-sl').value);
  const tp = parseFloat(document.getElementById('ord-tp').value);
  const riskDist = Math.abs(entry - sl);
  const rr = riskDist > 0 ? Math.abs(tp - entry) / riskDist : 0;
  const riskAmt = state.balance * (state.riskPct / 100);
  document.getElementById('ord-preview').textContent =
    `Risk: $${riskAmt.toFixed(0)} (${state.riskPct}%)  |  R:R ${rr.toFixed(2)}  |  Target: +$${(riskAmt * rr).toFixed(0)}`;
}

function executeTrade(side, entry, sl, tp) {
  if (state.openPosition) { showToast('Close current open position first.'); return; }
  const bar = getCurrentBar();
  if (!bar) return;
  const riskDist = Math.abs(entry - sl);
  if (riskDist <= 0 || Number.isNaN(sl) || Number.isNaN(tp)) { showToast('Invalid SL or TP.'); return; }
  const riskAmt = state.balance * (state.riskPct / 100);
  const rr = Math.abs(tp - entry) / riskDist;
  state.openPosition = {
    id: 'tr-' + Date.now(), side, entry, sl, tp,
    qty: riskAmt / riskDist, riskAmt, rr, entryTime: bar.time
  };
  drawPositionPriceLines();
  updateOpenPositionPnL();
  showToast(`${side} opened @ ${formatPrice(entry)} (${rr.toFixed(2)}R)`);
}

function clearPositionPriceLines() {
  if (useLWC && candleSeries) {
    for (const pl of state.posLines) { try { candleSeries.removePriceLine(pl); } catch (_) {} }
    state.posLines = [];
  } else {
    renderFallbackChart();
  }
}

function drawPositionPriceLines() {
  clearPositionPriceLines();
  const pos = state.openPosition;
  if (!pos) return;
  if (useLWC && candleSeries) {
    state.posLines.push(candleSeries.createPriceLine({ price: pos.entry, color: '#2563eb', lineWidth: 1, lineStyle: LightweightCharts.LineStyle.Solid, axisLabelVisible: true, title: pos.side }));
    state.posLines.push(candleSeries.createPriceLine({ price: pos.sl, color: '#d93025', lineWidth: 1, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: 'SL' }));
    state.posLines.push(candleSeries.createPriceLine({ price: pos.tp, color: '#0f9d58', lineWidth: 1, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: 'TP' }));
  } else {
    renderFallbackChart();
  }
}

function checkOpenPositionOnBar(bar) {
  const pos = state.openPosition;
  if (!pos) return;
  if (pos.side === 'LONG') {
    if (bar.bl <= pos.sl) { closeOpenPosition(pos.sl, bar.time, 'SL'); return; }
    if (bar.bh >= pos.tp) { closeOpenPosition(pos.tp, bar.time, 'TP'); return; }
  } else {
    if (bar.ah >= pos.sl) { closeOpenPosition(pos.sl, bar.time, 'SL'); return; }
    if (bar.al <= pos.tp) { closeOpenPosition(pos.tp, bar.time, 'TP'); return; }
  }
}

function closeOpenPosition(exitPrice, exitTime, reason) {
  const pos = state.openPosition;
  if (!pos) return;
  const diff = pos.side === 'LONG' ? (exitPrice - pos.entry) : (pos.entry - exitPrice);
  const pnl = diff * pos.qty;
  const rMult = pos.riskAmt > 0 ? pnl / pos.riskAmt : 0;
  state.balance = +(state.balance + pnl).toFixed(2);
  state.trades.push({
    id: pos.id, symbol: getActiveDataset().symbol, side: pos.side,
    entry: pos.entry, exit: exitPrice, sl: pos.sl, tp: pos.tp,
    entryTime: pos.entryTime, exitTime, pnl: +pnl.toFixed(2),
    rMult: +rMult.toFixed(2), reason, balanceAfter: state.balance
  });
  state.openPosition = null;
  clearPositionPriceLines();
  updateOpenPositionPnL();
  updateTopBalancePill();
  showToast(`${reason} hit: ${pnl >= 0 ? '+' : ''}$${pnl.toFixed(0)} (${rMult >= 0 ? '+' : ''}${rMult.toFixed(2)}R)`);
}

function updateOpenPositionPnL() {
  const pill = document.getElementById('pos-pill');
  const pos = state.openPosition;
  if (!pos) { pill.classList.remove('visible'); return; }
  const bar = getCurrentBar();
  if (!bar) return;
  const mark = pos.side === 'LONG' ? bar.bc : bar.ac;
  const pnl = (pos.side === 'LONG' ? (mark - pos.entry) : (pos.entry - mark)) * pos.qty;
  const rMult = pos.riskAmt > 0 ? pnl / pos.riskAmt : 0;
  document.getElementById('pos-side-badge').textContent = pos.side;
  document.getElementById('pos-side-badge').style.color = pos.side === 'LONG' ? 'var(--green)' : 'var(--red)';
  const pnlEl = document.getElementById('pos-pnl-text');
  pnlEl.textContent = `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(0)} (${rMult >= 0 ? '+' : ''}${rMult.toFixed(2)}R)`;
  pnlEl.className = 'pos-pnl ' + (pnl >= 0 ? 'pos' : 'neg');
  pill.classList.add('visible');
}

function updateTopBalancePill() {
  const k = state.balance >= 1000 ? `$${(state.balance / 1000).toFixed(1)}k` : `$${state.balance.toFixed(0)}`;
  document.getElementById('btn-stats-top').textContent = k;
}

// =========================================================================
// Unified Coordinate Mapping (Works for BOTH LightweightCharts & Fallback)
// =========================================================================
function timeToX(ts) {
  const bars = state.displayedCandles;
  if (!bars.length) return null;
  if (useLWC && chart) {
    const tsApi = chart.timeScale();
    const direct = tsApi.timeToCoordinate(ts);
    if (direct !== null) return direct;
    let lo = 0, hi = bars.length - 1;
    if (ts <= bars[0].time) {
      const x0 = tsApi.logicalToCoordinate(0), x1 = tsApi.logicalToCoordinate(Math.min(1, hi));
      const sp = (x1 !== null && x0 !== null && hi > 0) ? (x1 - x0) : 7;
      return x0 !== null ? x0 + ((ts - bars[0].time) / state.activeTfSec) * sp : null;
    }
    if (ts >= bars[hi].time) {
      const dtBars = (ts - bars[hi].time) / state.activeTfSec;
      const futX = tsApi.logicalToCoordinate(hi + dtBars);
      if (futX !== null) return futX;
      const xL = tsApi.logicalToCoordinate(hi), xP = tsApi.logicalToCoordinate(Math.max(0, hi - 1));
      const sp = (xL !== null && xP !== null && hi > 0) ? (xL - xP) : 7;
      return xL !== null ? xL + dtBars * sp : null;
    }
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].time <= ts) lo = mid + 1; else hi = mid - 1;
    }
    return tsApi.logicalToCoordinate(Math.max(0, hi));
  }
  // Fallback canvas mapping
  const plotW = Math.max(1, fb.w - fb.axisW);
  const span = Math.max(1, fb.to - fb.from);
  let idx = 0;
  if (ts <= bars[0].time) idx = (ts - bars[0].time) / state.activeTfSec;
  else if (ts >= bars[bars.length - 1].time) idx = (bars.length - 1) + (ts - bars[bars.length - 1].time) / state.activeTfSec;
  else {
    let lo = 0, hi = bars.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].time <= ts) lo = mid + 1; else hi = mid - 1;
    }
    idx = Math.max(0, hi);
  }
  return ((idx - fb.from) / span) * plotW;
}

function xToTime(x) {
  const bars = state.displayedCandles;
  if (!bars.length) return null;
  if (useLWC && chart) {
    const tsApi = chart.timeScale();
    const t = tsApi.coordinateToTime(x);
    if (t !== null) return t;
    const logical = tsApi.coordinateToLogical(x);
    if (logical === null) return null;
    const lastIdx = bars.length - 1;
    if (logical < 0) return Math.round(bars[0].time + logical * state.activeTfSec);
    if (logical > lastIdx) return Math.round(bars[lastIdx].time + (logical - lastIdx) * state.activeTfSec);
    return bars[Math.round(logical)].time;
  }
  const plotW = Math.max(1, fb.w - fb.axisW);
  const logical = fb.from + (x / plotW) * (fb.to - fb.from);
  const lastIdx = bars.length - 1;
  if (logical < 0) return Math.round(bars[0].time + logical * state.activeTfSec);
  if (logical > lastIdx) return Math.round(bars[lastIdx].time + (logical - lastIdx) * state.activeTfSec);
  return bars[Math.round(logical)].time;
}

function priceToY(p) {
  if (useLWC && candleSeries) return candleSeries.priceToCoordinate(p);
  const plotH = Math.max(1, fb.h - fb.axisH);
  return plotH * (1 - (p - fb.minP) / Math.max(1e-9, fb.maxP - fb.minP));
}

function yToPrice(y) {
  if (useLWC && candleSeries) return candleSeries.coordinateToPrice(y);
  const plotH = Math.max(1, fb.h - fb.axisH);
  return fb.minP + (1 - y / plotH) * (fb.maxP - fb.minP);
}

function snapToOHLC(t, p, rawY) {
  if (state.magnet === 'off' || !state.displayedCandles.length) return { t, p, snapped: false };
  const bars = state.displayedCandles;
  // Allow drawing & dragging freely into future whitespace beyond the last formed candle
  const firstT = bars[0].time, lastT = bars[bars.length - 1].time;
  if (t > lastT + state.activeTfSec * 0.5 || t < firstT - state.activeTfSec * 0.5) {
    return { t, p, snapped: false };
  }
  let lo = 0, hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  let idx = lo;
  if (idx > 0 && Math.abs(bars[idx - 1].time - t) < Math.abs(bars[idx].time - t)) idx = idx - 1;
  const bar = bars[idx];
  const candidates = [bar.high, bar.low, bar.open, bar.close];
  let bestP = candidates[0], bestDist = Math.abs(p - candidates[0]);
  for (let i = 1; i < candidates.length; i++) {
    const dist = Math.abs(p - candidates[i]);
    if (dist < bestDist) { bestDist = dist; bestP = candidates[i]; }
  }
  if (state.magnet === 'weak' && rawY !== undefined) {
    const snapY = priceToY(bestP);
    if (snapY === null || Math.abs(snapY - rawY) > 28) {
      return { t, p, snapped: false };
    }
  }
  return { t: bar.time, p: bestP, snapped: true };
}
