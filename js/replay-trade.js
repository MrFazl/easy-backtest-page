/* =====================================================================
   Easy Backtest — Zero-Lookahead MTF Bar Replay & Trading Simulator
   ===================================================================== */

function getReplayBaseDataset() {
  return getDatasetById(getActivePane().datasetId);
}

function getLatestPriceForSymbol(symbol) {
  const pane = panes.find(p => p.symbol === symbol && p.visibleBars.length) || getActivePane();
  const bars = pane.visibleBars;
  if (!bars.length) return null;
  const last = bars[bars.length - 1];
  return { price: last.close, time: last.time, bar: last, symbol: pane.symbol };
}

function estimateAtr(bars, lookback = 14) {
  if (!bars || bars.length < 2) return 1;
  const start = Math.max(1, bars.length - lookback);
  let sum = 0, cnt = 0;
  for (let i = start; i < bars.length; i++) {
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
    sum += tr;
    cnt++;
  }
  return cnt ? (sum / cnt) : 1;
}

/* =====================================================================
   BAR REPLAY CONTROLS
   ===================================================================== */
function toggleReplayMode() {
  if (state.replay.active) {
    exitReplayMode();
    return;
  }
  const ds = getReplayBaseDataset();
  if (!ds || !ds.bars.length) return;
  state.replay.active = true;
  // Default cursor to ~65% through dataset so user can immediately step or cut
  const idx = Math.max(10, Math.floor(ds.bars.length * 0.65));
  state.replay.cursorTime = ds.bars[Math.min(idx, ds.bars.length - 1)].time;
  state.replay.playing = false;
  updateReplayUI();
  renderAllVisiblePanes(false);
  startCutMode();
}

function startCutMode() {
  if (!state.replay.active) {
    state.replay.active = true;
  }
  pauseReplay();
  state.replay.cutMode = true;
  document.getElementById('cut-banner')?.classList.add('visible');
  document.getElementById('btn-cut-mode')?.classList.add('active');
  // Show full dataset while picking the cut point
  const prevActive = state.replay.active;
  state.replay.active = false;
  renderAllVisiblePanes(true);
  state.replay.active = prevActive;
  updateReplayUI();
}

function cancelCutMode() {
  state.replay.cutMode = false;
  document.getElementById('cut-banner')?.classList.remove('visible');
  document.getElementById('btn-cut-mode')?.classList.remove('active');
  if (state.replay.active) renderAllVisiblePanes(true);
}

function applyReplayCutAtTime(epochSec) {
  const ds = getReplayBaseDataset();
  if (!ds || !ds.bars.length) return;
  const targetBar = findBarAtOrBefore(ds.bars, epochSec) || ds.bars[0];
  state.replay.cutMode = false;
  state.replay.active = true;
  state.replay.cursorTime = targetBar.time;
  document.getElementById('cut-banner')?.classList.remove('visible');
  document.getElementById('btn-cut-mode')?.classList.remove('active');
  updateReplayUI();
  renderAllVisiblePanes(false);
  showToast(`Replay cut at ${formatNyCompact(targetBar.time, false)}`);
}

function stepReplay(delta) {
  const ds = getReplayBaseDataset();
  if (!ds || !ds.bars.length) return;
  if (!state.replay.active) {
    toggleReplayMode();
    return;
  }
  const activePane = getActivePane();
  const stepSec = Math.max(ds.baseTfSec, getPaneTfSec(activePane));
  const bars = ds.bars;
  const curIdx = findBarIndexAtOrBefore(bars, state.replay.cursorTime);

  if (delta > 0) {
    if (curIdx >= bars.length - 1) {
      pauseReplay();
      showToast('Reached end of dataset');
      return;
    }
    const targetTime = state.replay.cursorTime + stepSec;
    let nextIdx = curIdx + 1;
    // Advance through base bars until crossing the active timeframe step (or 1 bar if base TF)
    while (nextIdx < bars.length - 1 && bars[nextIdx].time < targetTime) {
      nextIdx++;
    }
    // Evaluate open trade sequentially across every revealed base bar (zero lookahead!)
    for (let i = curIdx + 1; i <= nextIdx; i++) {
      if (state.trading.openPos && state.trading.openPos.symbol === ds.symbol) {
        const px = extractBarOHLC(bars[i], state.priceMode);
        evaluateOpenPositionOnBar({ time: bars[i].time, open: px.o, high: px.h, low: px.l, close: px.c });
      }
    }
    state.replay.cursorTime = bars[nextIdx].time;
  } else {
    if (curIdx <= 1) return;
    const targetTime = state.replay.cursorTime - stepSec;
    let prevIdx = curIdx - 1;
    while (prevIdx > 1 && bars[prevIdx].time > targetTime) {
      prevIdx--;
    }
    state.replay.cursorTime = bars[prevIdx].time;
  }

  renderAllVisiblePanes(true);
  updateReplayUI();
  updateOpenPositionPill();
}

function findBarIndexAtOrBefore(bars, epochSec) {
  let lo = 0, hi = bars.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= epochSec) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans;
}

function toggleReplayPlay() {
  if (!state.replay.active) toggleReplayMode();
  if (state.replay.cutMode) cancelCutMode();
  if (state.replay.playing) {
    pauseReplay();
  } else {
    state.replay.playing = true;
    scheduleReplayTick();
    updateReplayUI();
  }
}

function scheduleReplayTick() {
  clearInterval(state.replay.timer);
  const ms = SPEED_MS[state.replay.speedIdx] || 850;
  state.replay.timer = setInterval(() => {
    if (!state.replay.playing || !state.replay.active) {
      pauseReplay();
      return;
    }
    stepReplay(1);
  }, ms);
}

function pauseReplay() {
  state.replay.playing = false;
  clearInterval(state.replay.timer);
  state.replay.timer = null;
  updateReplayUI();
}

function cycleReplaySpeed() {
  state.replay.speedIdx = (state.replay.speedIdx + 1) % SPEEDS.length;
  updateReplayUI();
  if (state.replay.playing) scheduleReplayTick();
}

function jumpReplayToEnd() {
  pauseReplay();
  const ds = getReplayBaseDataset();
  if (!ds || !ds.bars.length) return;
  state.replay.cursorTime = ds.bars[ds.bars.length - 1].time;
  renderAllVisiblePanes(false);
  updateReplayUI();
  updateOpenPositionPill();
  showToast('Jumped to latest bar');
}

function exitReplayMode() {
  pauseReplay();
  state.replay.cutMode = false;
  state.replay.active = false;
  state.replay.cursorTime = null;
  document.getElementById('cut-banner')?.classList.remove('visible');
  updateReplayUI();
  renderAllVisiblePanes(false);
}

function updateReplayUI() {
  const dock = document.getElementById('replay-dock');
  const topBtn = document.getElementById('btn-replay-toggle');
  const mobBtn = document.getElementById('btn-mob-replay');
  const playBtn = document.getElementById('btn-play-pause');
  const spdBtn = document.getElementById('btn-speed');
  const tag = document.getElementById('replay-time-tag');

  dock?.classList.toggle('visible', state.replay.active);
  topBtn?.classList.toggle('active', state.replay.active);
  mobBtn?.classList.toggle('active', state.replay.active);
  if (playBtn) {
    playBtn.classList.toggle('active', state.replay.playing);
    playBtn.setAttribute('aria-label', state.replay.playing ? 'Pause Replay' : 'Play Replay');
  }
  if (spdBtn) spdBtn.textContent = SPEEDS[state.replay.speedIdx] + 'x';
  if (tag) {
    tag.textContent = state.replay.cursorTime ? formatNyCompact(state.replay.cursorTime, false) : '--';
  }
}

/* =====================================================================
   GO-TO DATETIME (NEW YORK TIME)
   ===================================================================== */
function openGoToModal() {
  const pane = getActivePane();
  const ds = getDatasetById(pane.datasetId);
  if (!ds || !ds.bars.length) return;

  const refTime = state.replay.active && state.replay.cursorTime
    ? state.replay.cursorTime
    : ds.bars[Math.floor(ds.bars.length * 0.5)].time;
  const p = getNyParts(refTime);
  const dateEl = document.getElementById('goto-date');
  const timeEl = document.getElementById('goto-time');
  const hintEl = document.getElementById('goto-range-hint');
  if (dateEl) dateEl.value = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
  if (timeEl) timeEl.value = `${pad2(p.hour)}:${pad2(p.minute)}`;
  if (hintEl) {
    hintEl.textContent = `Available (NY): ${formatNyCompact(ds.startTime, false)} → ${formatNyCompact(ds.endTime, false)}`;
  }
  document.getElementById('modal-goto')?.classList.add('open');
}

function confirmGoToDate() {
  const dateVal = document.getElementById('goto-date')?.value;
  const timeVal = document.getElementById('goto-time')?.value || '09:30';
  if (!dateVal) return;
  const [y, m, d] = dateVal.split('-').map(Number);
  const [hh, mm] = timeVal.split(':').map(Number);
  const targetEpoch = nyLocalToEpoch(y, m, d, hh || 0, mm || 0);

  const pane = getActivePane();
  const ds = getDatasetById(pane.datasetId);
  if (!ds || !ds.bars.length) return;

  if (state.replay.active) {
    const nearest = findBarAtOrBefore(ds.bars, targetEpoch) || ds.bars[0];
    state.replay.cursorTime = nearest.time;
    renderAllVisiblePanes(false);
    updateReplayUI();
  } else if (pane.chart && pane.visibleBars.length) {
    const tfSec = getPaneTfSec(pane);
    const idx = findBarIndexAtOrBefore(pane.visibleBars, targetEpoch);
    pane.isProgrammaticRange = true;
    try {
      pane.chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, idx - 55),
        to: idx + 55
      });
    } catch (_) {}
    setTimeout(() => { pane.isProgrammaticRange = false; }, 40);
    if (state.layout !== 'single' && state.sync.time) {
      syncTimeFromPane(pane);
    }
  }
  document.getElementById('modal-goto')?.classList.remove('open');
  showToast(`Jumped to ${dateVal} ${timeVal} NY`);
}

/* =====================================================================
   TRADING SIMULATOR, USD / % RISK SIZING & BOTTOM JOURNAL DRAWER
   ===================================================================== */
function getCurrentRiskUsd() {
  if (state.trading.riskMode === 'usd') {
    return Math.max(1, Number(state.trading.riskUsd) || 1000);
  }
  const pct = Math.max(0.05, Number(state.trading.riskPct) || 1);
  return Math.max(1, state.trading.balance * (pct / 100));
}

function openOrderModal(side, presetEntry, presetSl, presetTp) {
  const pane = getActivePane();
  const latest = getLatestPriceForSymbol(pane.symbol);
  if (!latest) return showToast('No candles loaded');

  state.trading.pendingOrderSide = side;
  const entry = Number.isFinite(presetEntry) ? presetEntry : latest.price;
  const atr = estimateAtr(pane.visibleBars, 14);
  const { precision } = getPricePrecision(pane.symbol, entry);

  const defaultSl = Number.isFinite(presetSl) ? presetSl : (side === 'LONG' ? entry - atr * 1.5 : entry + atr * 1.5);
  const defaultTp = Number.isFinite(presetTp) ? presetTp : (side === 'LONG' ? entry + atr * 3.0 : entry - atr * 3.0);

  const titleEl = document.getElementById('order-modal-title');
  const slEl = document.getElementById('ord-sl');
  const tpEl = document.getElementById('ord-tp');
  if (titleEl) titleEl.textContent = `${side === 'LONG' ? 'Market Buy (Long)' : 'Market Sell (Short)'} · ${pane.symbol} @ ${entry.toFixed(precision)}`;
  if (slEl) { slEl.value = defaultSl.toFixed(precision); slEl.dataset.entry = String(entry); }
  if (tpEl) tpEl.value = defaultTp.toFixed(precision);

  updateOrderModalPreview();
  document.getElementById('modal-order')?.classList.add('open');
}

function updateOrderModalPreview() {
  const side = state.trading.pendingOrderSide || 'LONG';
  const slEl = document.getElementById('ord-sl');
  const tpEl = document.getElementById('ord-tp');
  const prevEl = document.getElementById('ord-preview');
  if (!slEl || !tpEl || !prevEl) return;

  const entry = parseFloat(slEl.dataset.entry || '0');
  const sl = parseFloat(slEl.value);
  const tp = parseFloat(tpEl.value);
  const riskUsd = getCurrentRiskUsd();
  const riskPct = state.trading.balance > 0 ? (riskUsd / state.trading.balance) * 100 : 0;

  const riskDist = side === 'LONG' ? (entry - sl) : (sl - entry);
  const rewardDist = side === 'LONG' ? (tp - entry) : (entry - tp);
  if (!Number.isFinite(riskDist) || riskDist <= 0 || !Number.isFinite(rewardDist) || rewardDist <= 0) {
    prevEl.textContent = `Invalid SL/TP for ${side} order`;
    return;
  }
  const rr = rewardDist / riskDist;
  const potProfit = riskUsd * rr;
  prevEl.textContent = `Risk: $${riskUsd.toFixed(0)} (${riskPct.toFixed(2)}%) · Reward: +$${potProfit.toFixed(0)} · R:R ${rr.toFixed(2)}`;
}

function confirmOrderFromModal() {
  const side = state.trading.pendingOrderSide || 'LONG';
  const slEl = document.getElementById('ord-sl');
  const tpEl = document.getElementById('ord-tp');
  const pane = getActivePane();
  const latest = getLatestPriceForSymbol(pane.symbol);
  if (!latest) return;

  const entry = latest.price;
  const sl = parseFloat(slEl?.value);
  const tp = parseFloat(tpEl?.value);
  const riskDist = side === 'LONG' ? (entry - sl) : (sl - entry);
  const rewardDist = side === 'LONG' ? (tp - entry) : (entry - tp);
  if (!Number.isFinite(riskDist) || riskDist <= 0 || !Number.isFinite(rewardDist) || rewardDist <= 0) {
    return showToast('Check SL/TP price direction');
  }

  placeSimulatedOrder(side, pane.symbol, entry, sl, tp, latest.time);
  document.getElementById('modal-order')?.classList.remove('open');
}

function placeSimulatedOrder(side, symbol, entry, sl, tp, timeSec) {
  if (state.trading.openPos) {
    const latest = getLatestPriceForSymbol(state.trading.openPos.symbol);
    closeOpenPosition(latest ? latest.price : state.trading.openPos.entry, latest ? latest.time : timeSec, 'Replaced');
  }
  const riskDist = Math.abs(entry - sl);
  if (riskDist <= 0) return;
  const riskUsd = getCurrentRiskUsd();
  const units = riskUsd / riskDist;

  state.trading.openPos = {
    id: Date.now(),
    side,
    symbol,
    entry,
    sl,
    tp,
    origSl: sl,
    riskUsd,
    units,
    entryTime: timeSec
  };
  syncOpenPositionLines();
  updateOpenPositionPill();
  showToast(`${side} ${symbol} opened @ ${formatPrice(entry, symbol, entry)} (Risk $${riskUsd.toFixed(0)})`);
}

function executeFromPositionDrawing(d) {
  if (!d || (d.type !== 'long' && d.type !== 'short')) return;
  const side = d.type === 'long' ? 'LONG' : 'SHORT';
  const pane = getActivePane();
  const latest = getLatestPriceForSymbol(pane.symbol);
  if (!latest) return;
  placeSimulatedOrder(side, pane.symbol, d.entry, d.sl, d.tp, latest.time);
}

function movePositionToBreakeven() {
  const pos = state.trading.openPos;
  if (!pos) return;
  pos.sl = pos.entry;
  syncOpenPositionLines();
  updateOpenPositionPill();
  showToast('Stop Loss moved to Breakeven (BE)');
}

function closeOpenPositionManual() {
  const pos = state.trading.openPos;
  if (!pos) return;
  const latest = getLatestPriceForSymbol(pos.symbol);
  if (!latest) return;
  closeOpenPosition(latest.price, latest.time, 'Manual');
}

function evaluateOpenPositionOnBar(bar) {
  const pos = state.trading.openPos;
  if (!pos) return;
  if (pos.side === 'LONG') {
    if (bar.low <= pos.sl) {
      closeOpenPosition(pos.sl, bar.time, pos.sl === pos.entry ? 'BE' : 'Stop Loss');
    } else if (bar.high >= pos.tp) {
      closeOpenPosition(pos.tp, bar.time, 'Take Profit');
    }
  } else {
    if (bar.high >= pos.sl) {
      closeOpenPosition(pos.sl, bar.time, pos.sl === pos.entry ? 'BE' : 'Stop Loss');
    } else if (bar.low <= pos.tp) {
      closeOpenPosition(pos.tp, bar.time, 'Take Profit');
    }
  }
}

function closeOpenPosition(exitPrice, exitTime, reason) {
  const pos = state.trading.openPos;
  if (!pos) return;
  const diff = pos.side === 'LONG' ? (exitPrice - pos.entry) : (pos.entry - exitPrice);
  const pnl = diff * pos.units;
  const rMult = pos.riskUsd > 0 ? pnl / pos.riskUsd : 0;

  state.trading.balance += pnl;
  state.trading.trades.push({
    id: pos.id,
    side: pos.side,
    symbol: pos.symbol,
    entry: pos.entry,
    exit: exitPrice,
    sl: pos.origSl,
    tp: pos.tp,
    pnl,
    r: rMult,
    reason,
    entryTime: pos.entryTime,
    exitTime,
    balanceAfter: state.trading.balance
  });
  state.trading.openPos = null;
  saveTradingState();
  syncOpenPositionLines();
  updateOpenPositionPill();
  updateTradingStatsUI();
  const sign = pnl >= 0 ? '+' : '';
  showToast(`${reason}: ${sign}$${pnl.toFixed(2)} (${sign}${rMult.toFixed(2)}R)`);
}

function syncOpenPositionLines() {
  for (const pane of panes) {
    if (!pane.series) continue;
    for (const pl of pane.priceLines) {
      try { pane.series.removePriceLine(pl); } catch (_) {}
    }
    pane.priceLines = [];
    const pos = state.trading.openPos;
    if (!pos || pos.symbol !== pane.symbol) continue;
    try {
      pane.priceLines.push(pane.series.createPriceLine({
        price: pos.entry, color: '#2962ff', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: `${pos.side} ENTRY`
      }));
      pane.priceLines.push(pane.series.createPriceLine({
        price: pos.sl, color: '#d93025', lineWidth: 1, lineStyle: 0, axisLabelVisible: true, title: 'SL'
      }));
      pane.priceLines.push(pane.series.createPriceLine({
        price: pos.tp, color: '#0f9d58', lineWidth: 1, lineStyle: 0, axisLabelVisible: true, title: 'TP'
      }));
    } catch (_) {}
  }
}

function updateOpenPositionPill() {
  const pill = document.getElementById('pos-pill');
  const pos = state.trading.openPos;
  if (!pill) return;
  if (!pos) {
    pill.classList.remove('visible');
    return;
  }
  pill.classList.add('visible');
  const latest = getLatestPriceForSymbol(pos.symbol);
  const curPx = latest ? latest.price : pos.entry;
  const diff = pos.side === 'LONG' ? (curPx - pos.entry) : (pos.entry - curPx);
  const pnl = diff * pos.units;
  const r = pos.riskUsd > 0 ? pnl / pos.riskUsd : 0;

  const badge = document.getElementById('pos-side-badge');
  const txt = document.getElementById('pos-pnl-text');
  if (badge) {
    badge.textContent = `${pos.side} ${pos.symbol}`;
    badge.style.color = pos.side === 'LONG' ? 'var(--green)' : 'var(--red)';
  }
  if (txt) {
    const sign = pnl >= 0 ? '+' : '';
    txt.textContent = `${sign}$${pnl.toFixed(2)} (${sign}${r.toFixed(2)}R)`;
    txt.className = 'pos-pnl ' + (pnl >= 0 ? 'pos' : 'neg');
  }
}

function updateTradingStatsUI() {
  const trades = state.trading.trades;
  const bal = state.trading.balance;
  const netPnl = bal - state.trading.startingBalance;
  const wins = trades.filter(t => t.pnl > 0);
  const losses = trades.filter(t => t.pnl < 0);
  const wr = trades.length ? (wins.length / trades.length) * 100 : 0;
  const grossWin = wins.reduce((a, b) => a + b.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b.pnl, 0));
  const pf = grossLoss > 0 ? (grossWin / grossLoss) : (grossWin > 0 ? 99.9 : 0);
  const totalR = trades.reduce((a, b) => a + b.r, 0);

  // Max Drawdown %
  let peak = state.trading.startingBalance;
  let maxDd = 0;
  for (const t of trades) {
    if (t.balanceAfter > peak) peak = t.balanceAfter;
    const dd = peak > 0 ? ((peak - t.balanceAfter) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  const topBal = document.getElementById('top-balance-text');
  if (topBal) {
    topBal.textContent = bal >= 1000 ? `$${(bal / 1000).toFixed(1)}k` : `$${bal.toFixed(0)}`;
  }
  const setTxt = (id, v, color) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = v;
    if (color !== undefined) el.style.color = color;
  };
  setTxt('st-balance', `$${bal.toLocaleString(undefined, { maximumFractionDigits: 2 })}`);
  setTxt('st-pnl', `${netPnl >= 0 ? '+' : ''}$${netPnl.toFixed(2)}`, netPnl >= 0 ? 'var(--green)' : 'var(--red)');
  setTxt('st-wr', `${wr.toFixed(1)}%`);
  setTxt('st-pf', pf.toFixed(2));
  setTxt('st-dd', `${maxDd.toFixed(1)}%`, maxDd > 0 ? 'var(--red)' : '');
  setTxt('st-r', `${totalR >= 0 ? '+' : ''}${totalR.toFixed(2)}R`, totalR >= 0 ? 'var(--green)' : 'var(--red)');
  setTxt('drawer-trade-count', String(trades.length));

  const tbody = document.getElementById('trade-history-tbody');
  if (tbody) {
    if (!trades.length) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text-secondary);padding:18px;">No closed trades yet. Use Replay + Buy/Sell or Execute on a Position tool.</td></tr>';
    } else {
      tbody.innerHTML = trades.slice().reverse().map((t, revIdx) => {
        const num = trades.length - revIdx;
        const c = t.pnl >= 0 ? 'var(--green)' : 'var(--red)';
        const f = (v) => formatPrice(v, t.symbol, t.entry);
        return `<tr>
          <td>${num}</td>
          <td style="font-weight:700;color:${t.side === 'LONG' ? 'var(--green)' : 'var(--red)'};">${t.side}</td>
          <td><b>${t.symbol}</b></td>
          <td>${f(t.entry)}</td>
          <td>${f(t.exit)}</td>
          <td>${f(t.sl)} / ${f(t.tp)}</td>
          <td style="font-weight:700;color:${c};">${t.pnl >= 0 ? '+' : ''}$${t.pnl.toFixed(2)}</td>
          <td style="font-weight:700;color:${c};">${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R</td>
          <td>${t.reason}</td>
        </tr>`;
      }).join('');
    }
  }
  renderEquityCurve();
}

function renderEquityCurve() {
  const cv = document.getElementById('equity-canvas');
  if (!cv) return;
  const w = cv.clientWidth || 500;
  const h = cv.clientHeight || 100;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);

  const pal = PALETTES[state.theme] || PALETTES.light;
  ctx.clearRect(0, 0, w, h);

  const pts = [state.trading.startingBalance, ...state.trading.trades.map(t => t.balanceAfter)];
  let minV = Math.min(...pts);
  let maxV = Math.max(...pts);
  if (maxV - minV < 1) { minV -= 500; maxV += 500; }
  const padY = 12;
  const plotH = Math.max(10, h - padY * 2);

  // Baseline
  const baseY = padY + (1 - (state.trading.startingBalance - minV) / (maxV - minV)) * plotH;
  ctx.strokeStyle = pal.border;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(0, baseY); ctx.lineTo(w, baseY); ctx.stroke();
  ctx.setLineDash([]);

  const up = pts[pts.length - 1] >= state.trading.startingBalance;
  const strokeCol = up ? '#0f9d58' : '#d93025';
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 2;
  ctx.beginPath();
  pts.forEach((v, idx) => {
    const x = pts.length === 1 ? w : (idx / (pts.length - 1)) * w;
    const y = padY + (1 - (v - minV) / (maxV - minV)) * plotH;
    if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function exportJournalCsv() {
  if (!state.trading.trades.length) return showToast('No closed trades to export');
  const header = 'No,Side,Symbol,EntryTimeNY,ExitTimeNY,Entry,Exit,SL,TP,PnL_USD,R_Multiple,Reason,BalanceAfter\n';
  const rows = state.trading.trades.map((t, i) => [
    i + 1, t.side, t.symbol,
    formatNyCompact(t.entryTime, false),
    formatNyCompact(t.exitTime, false),
    t.entry, t.exit, t.sl, t.tp,
    t.pnl.toFixed(2), t.r.toFixed(2), t.reason, t.balanceAfter.toFixed(2)
  ].join(',')).join('\n');
  const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `easy_backtest_journal_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function resetTradingAccount() {
  state.trading.balance = state.trading.startingBalance;
  state.trading.openPos = null;
  state.trading.trades = [];
  saveTradingState();
  syncOpenPositionLines();
  updateOpenPositionPill();
  updateTradingStatsUI();
  showToast('Backtest account reset');
}

function saveTradingState() {
  try {
    localStorage.setItem('eb_trading_v2', JSON.stringify({
      startingBalance: state.trading.startingBalance,
      balance: state.trading.balance,
      riskMode: state.trading.riskMode,
      riskPct: state.trading.riskPct,
      riskUsd: state.trading.riskUsd,
      trades: state.trading.trades
    }));
  } catch (_) {}
}

function loadTradingState() {
  try {
    const raw = JSON.parse(localStorage.getItem('eb_trading_v2') || 'null');
    if (!raw) return;
    if (Number.isFinite(raw.startingBalance)) state.trading.startingBalance = raw.startingBalance;
    if (Number.isFinite(raw.balance)) state.trading.balance = raw.balance;
    if (raw.riskMode === 'pct' || raw.riskMode === 'usd') state.trading.riskMode = raw.riskMode;
    if (Number.isFinite(raw.riskPct)) state.trading.riskPct = raw.riskPct;
    if (Number.isFinite(raw.riskUsd)) state.trading.riskUsd = raw.riskUsd;
    if (Array.isArray(raw.trades)) state.trading.trades = raw.trades;
  } catch (_) {}
  const cfgBal = document.getElementById('cfg-balance');
  const cfgMode = document.getElementById('cfg-risk-mode');
  const cfgRisk = document.getElementById('cfg-risk');
  const cfgUsd = document.getElementById('cfg-risk-usd');
  if (cfgBal) cfgBal.value = state.trading.startingBalance;
  if (cfgMode) cfgMode.value = state.trading.riskMode;
  if (cfgRisk) cfgRisk.value = state.trading.riskPct;
  if (cfgUsd) cfgUsd.value = state.trading.riskUsd;
}
