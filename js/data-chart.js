'use strict';

const TIMEFRAMES = [
  { id: '1m',  label: '1m',  sec: 60 },
  { id: '3m',  label: '3m',  sec: 180 },
  { id: '5m',  label: '5m',  sec: 300 },
  { id: '15m', label: '15m', sec: 900 },
  { id: '30m', label: '30m', sec: 1800 },
  { id: '1h',  label: '1h',  sec: 3600 },
  { id: '4h',  label: '4h',  sec: 14400 },
  { id: '1D',  label: '1D',  sec: 86400 }
];
const SPEEDS = [
  { label: '0.2x', ms: 2000 },
  { label: '0.5x', ms: 1100 },
  { label: '1x',   ms: 600 },
  { label: '2x',   ms: 320 },
  { label: '3x',   ms: 200 },
  { label: '5x',   ms: 120 },
  { label: '10x',  ms: 55 }
];

const state = {
  theme: 'light',
  datasets: [],
  activeDatasetId: null,
  priceMode: 'bid',
  activeTfSec: 60,
  displayedCandles: [],
  replayActive: false,
  replayIdx: 0,
  cutMode: false,
  isPlaying: false,
  speedIdx: 2,
  playTimer: null,
  activeTool: null,
  activePopover: null,
  colorTarget: 'stroke',
  magnet: 'off', // 'off' | 'weak' | 'strong'
  stayInDrawMode: false,
  drawingsHidden: false,
  snapPoint: null,
  cursor: null, // { x, y, step, totalSteps }
  cursorDrag: null,
  toolDefaults: {
    trendline: { color: '#383C4E', opacity: 1, lineWidth: 1, lineStyle: 'solid', extendRight: false, showAngle: false, fontSize: 12 },
    hray:      { color: '#383C4E', opacity: 1, lineWidth: 1, lineStyle: 'solid', fontSize: 12 },
    vline:     { color: '#383C4E', opacity: 1, lineWidth: 1, lineStyle: 'dashed', fontSize: 12 },
    rect:      { color: '#383C4E', opacity: 0.20, lineWidth: 1, lineStyle: 'solid', midline: true, fontSize: 12 },
    long:      { color: '#383C4E', profitColor: '#089981', stopColor: '#f23645', opacity: 0.22, lineWidth: 1, lineStyle: 'solid', fontSize: 12 },
    short:     { color: '#383C4E', profitColor: '#089981', stopColor: '#f23645', opacity: 0.22, lineWidth: 1, lineStyle: 'solid', fontSize: 12 }
  },
  drawings: [],
  selectedId: null,
  pendingDraw: null,
  dragState: null,
  undoStack: [],
  redoStack: [],
  startBalance: 100000,
  balance: 100000,
  riskPct: 1,
  openPosition: null,
  trades: [],
  pendingOrderSide: 'LONG',
  posLines: []
};

// =========================================================================
// Built-in Sample Datasets (FXCM Schema)
// =========================================================================
function generateDemoDataset(symbol, displayName, startPrice, volStep, spread, seed) {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const candles = [];
  const startTs = Math.floor(Date.UTC(2026, 11, 3, 8, 0, 0) / 1000);
  let price = startPrice;

  for (let i = 0; i < 510; i++) {
    const t = startTs + i * 60;
    let drift = 0, mult = 1;
    if (i < 90) { drift = 0.08 * volStep; mult = 0.85; }
    else if (i < 135) { drift = 0.35 * volStep; mult = 1.25; }
    else if (i < 175) { drift = -1.15 * volStep; mult = 1.85; }
    else if (i < 245) { drift = 0.12 * volStep; mult = 0.9; }
    else if (i < 350) { drift = 0.42 * volStep; mult = 1.15; }
    else if (i < 420) { drift = -0.18 * volStep; mult = 0.95; }
    else { drift = 0.15 * volStep; mult = 0.85; }

    const open = price;
    const body = drift + (rand() - 0.5) * 2.2 * volStep * mult;
    const close = +(open + body).toFixed(2);
    const wickUp = rand() * 1.1 * volStep * mult;
    const wickDn = rand() * 1.1 * volStep * mult;
    const high = +(Math.max(open, close) + wickUp).toFixed(2);
    const low = +(Math.min(open, close) - wickDn).toFixed(2);
    const sp = +(spread * (0.85 + rand() * 0.35)).toFixed(2);

    candles.push({
      time: t,
      bo: open, bh: high, bl: low, bc: close,
      ao: +(open + sp).toFixed(2),
      ah: +(high + sp).toFixed(2),
      al: +(low + sp).toFixed(2),
      ac: +(close + sp).toFixed(2),
      vol: Math.floor(80 + rand() * 420 * mult)
    });
    price = close;
  }

  return {
    id: 'demo-' + symbol.toLowerCase().replace(/[^a-z0-9]/g, ''),
    symbol,
    displayName,
    baseTfSec: 60,
    hasAsk: true,
    candles,
    builtIn: true
  };
}

// =========================================================================
// IndexedDB Persistence
// =========================================================================
const DB_NAME = 'easy_backtest_db_v1';
const STORE_NAME = 'datasets';
let dbInstance = null;

function openDB() {
  return new Promise((resolve) => {
    try {
      if (!window.indexedDB) { resolve(null); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = (e) => { dbInstance = e.target.result; resolve(dbInstance); };
      req.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });
}
function idbGetAll() {
  return new Promise((resolve) => {
    if (!dbInstance) { resolve([]); return; }
    try {
      const tx = dbInstance.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch (_) { resolve([]); }
  });
}
function idbPut(dataset) {
  return new Promise((resolve) => {
    if (!dbInstance) { resolve(false); return; }
    try {
      const tx = dbInstance.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataset);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) { resolve(false); }
  });
}
function idbDelete(id) {
  return new Promise((resolve) => {
    if (!dbInstance) { resolve(false); return; }
    try {
      const tx = dbInstance.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) { resolve(false); }
  });
}

// =========================================================================
// FXCM & Generic CSV / JSON Parser
// =========================================================================
function parseTimestampToPseudoUTC(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    return n > 1e12 ? Math.floor(n / 1000) : n;
  }
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) / 1000);
  m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return Math.floor(Date.UTC(+m[3], +m[1] - 1, +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) / 1000);
  const d = Date.parse(s);
  return Number.isNaN(d) ? null : Math.floor(d / 1000);
}

function detectBaseTf(candles) {
  if (candles.length < 2) return 60;
  const diffs = [];
  const lim = Math.min(candles.length - 1, 50);
  for (let i = 1; i <= lim; i++) {
    const d = candles[i].time - candles[i - 1].time;
    if (d > 0) diffs.push(d);
  }
  if (!diffs.length) return 60;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)] || 60;
}

function parseCandleText(text, filename) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('File is empty.');
  let rawRows = [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    rawRows = Array.isArray(parsed) ? parsed : (parsed.candles || parsed.data || []);
  } else {
    const lines = trimmed.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length < 2) throw new Error('CSV needs header and at least 1 row.');
    const delim = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(delim).map(h => h.trim().replace(/^"|"$/g, '').toLowerCase());
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(delim);
      if (cols.length < 5) continue;
      const obj = {};
      for (let c = 0; c < headers.length; c++) obj[headers[c]] = (cols[c] || '').trim().replace(/^"|"$/g, '');
      rawRows.push(obj);
    }
  }

  const candles = [];
  let hasAsk = false;
  for (const r of rawRows) {
    const row = {};
    for (const k in r) row[k.toLowerCase()] = r[k];
    const tRaw = row.datetime_est ?? row.datetime ?? row.timestamp_utc ?? row.timestamp ?? row.time ?? row.date;
    const time = parseTimestampToPseudoUTC(tRaw);
    if (time === null) continue;
    const bo = parseFloat(row.bid_open ?? row.bidopen ?? row.open ?? row.o);
    const bh = parseFloat(row.bid_high ?? row.bidhigh ?? row.high ?? row.h);
    const bl = parseFloat(row.bid_low ?? row.bidlow ?? row.low ?? row.l);
    const bc = parseFloat(row.bid_close ?? row.bidclose ?? row.close ?? row.c);
    if ([bo, bh, bl, bc].some(Number.isNaN)) continue;

    const ao = parseFloat(row.ask_open ?? row.askopen);
    const ah = parseFloat(row.ask_high ?? row.askhigh);
    const al = parseFloat(row.ask_low ?? row.asklow);
    const ac = parseFloat(row.ask_close ?? row.askclose);
    const rowHasAsk = ![ao, ah, al, ac].some(Number.isNaN);
    if (rowHasAsk) hasAsk = true;

    candles.push({
      time, bo, bh, bl, bc,
      ao: rowHasAsk ? ao : bo, ah: rowHasAsk ? ah : bh,
      al: rowHasAsk ? al : bl, ac: rowHasAsk ? ac : bc,
      vol: parseFloat(row.volume ?? row.vol ?? row.v ?? 0) || 0
    });
  }

  if (!candles.length) throw new Error('No valid OHLC rows found.');
  candles.sort((a, b) => a.time - b.time);
  const dedup = [];
  for (let i = 0; i < candles.length; i++) {
    if (i === 0 || candles[i].time !== candles[i - 1].time) dedup.push(candles[i]);
    else dedup[dedup.length - 1] = candles[i];
  }

  const cleanName = (filename || 'CUSTOM').replace(/\.[^.]+$/, '').toUpperCase().slice(0, 18);
  return {
    id: 'ds-' + Date.now(),
    symbol: cleanName,
    displayName: cleanName + ' (FXCM)',
    baseTfSec: detectBaseTf(dedup),
    hasAsk,
    candles: dedup,
    builtIn: false
  };
}

// =========================================================================
// Zero Look-Ahead MTF Resampling
// =========================================================================
function candleToOHLC(c, mode) {
  if (mode === 'ask') return { o: c.ao, h: c.ah, l: c.al, c: c.ac };
  if (mode === 'mid') return { o: (c.bo + c.ao) / 2, h: (c.bh + c.ah) / 2, l: (c.bl + c.al) / 2, c: (c.bc + c.ac) / 2 };
  return { o: c.bo, h: c.bh, l: c.bl, c: c.bc };
}

function resampleCandles(baseSlice, tfSec, mode) {
  if (!baseSlice.length) return [];
  const out = [];
  let curBucket = -1, bar = null;
  for (let i = 0; i < baseSlice.length; i++) {
    const c = baseSlice[i];
    const p = candleToOHLC(c, mode);
    const bucket = Math.floor(c.time / tfSec) * tfSec;
    if (bucket !== curBucket) {
      if (bar) out.push(bar);
      curBucket = bucket;
      bar = { time: bucket, open: p.o, high: p.h, low: p.l, close: p.c, volume: c.vol };
    } else {
      if (p.h > bar.high) bar.high = p.h;
      if (p.l < bar.low) bar.low = p.l;
      bar.close = p.c;
      bar.volume += c.vol;
    }
  }
  if (bar) out.push(bar);
  return out;
}

// =========================================================================
// Dual-Mode Chart Engine (LightweightCharts + Zero-Dep Native Canvas Fallback)
// =========================================================================
let useLWC = false;
let chart = null;
let candleSeries = null;
const chartContainer = document.getElementById('chart-container');
const fbCanvas = document.getElementById('fallback-canvas');
const fbCtx = fbCanvas.getContext('2d');
const drawCanvas = document.getElementById('draw-canvas');
const ctx = drawCanvas.getContext('2d');

// Native Fallback Viewport State
const fb = {
  w: 0, h: 0,
  axisW: 66, axisH: 26,
  from: 0, to: 85,
  minP: 0, maxP: 1,
  dragStart: null,
  pinchDist: null,
  hoverX: null, hoverY: null
};

function getThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  return {
    bg: cs.getPropertyValue('--bg-chart').trim(),
    purple: cs.getPropertyValue('--accent-purple').trim(),
    magenta: cs.getPropertyValue('--accent-magenta').trim(),
    upFill: cs.getPropertyValue('--candle-up-fill').trim(),
    upBorder: cs.getPropertyValue('--candle-up-border').trim(),
    dnFill: cs.getPropertyValue('--candle-down-fill').trim(),
    dnBorder: cs.getPropertyValue('--candle-down-border').trim(),
    upWick: cs.getPropertyValue('--candle-up-wick').trim(), dnWick: cs.getPropertyValue('--candle-down-wick').trim(), crosshair: cs.getPropertyValue('--crosshair').trim(), grid: cs.getPropertyValue('--grid').trim()
  };
}

function initChart() {
  if (typeof LightweightCharts !== 'undefined') {
    useLWC = true;
    const tc = getThemeColors();
    chart = LightweightCharts.createChart(chartContainer, {
      layout: {
        background: { type: 'solid', color: tc.bg },
        textColor: tc.purple,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif',
        fontSize: 11
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        vertLine: { color: 'rgba(95,44,166,0.45)', style: LightweightCharts.LineStyle.Dashed, labelBackgroundColor: tc.purple },
        horzLine: { color: 'rgba(95,44,166,0.45)', style: LightweightCharts.LineStyle.Dashed, labelBackgroundColor: tc.magenta }
      },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.16 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 45, barSpacing: 7 },
      handleScroll: { vertTouchDrag: true, horzTouchDrag: true, mouseWheel: true, pressedMouseMove: true },
      handleScale: { axisPressedMouseMove: true, pinch: true, mouseWheel: true }
    });

    candleSeries = chart.addCandlestickSeries({
      upColor: tc.upFill,
      downColor: tc.dnFill,
      borderUpColor: tc.upBorder,
      borderDownColor: tc.dnBorder,
      wickUpColor: tc.upWick,
      wickDownColor: tc.dnWick,
      priceLineColor: tc.magenta,
      priceLineStyle: LightweightCharts.LineStyle.Dotted,
      lastValueVisible: true
    });

    chart.timeScale().subscribeVisibleLogicalRangeChange(() => renderDrawings());

    // Real-time 60fps overlay sync during vertical price-scale zoom/drag, pinch, wheel & dblclick
    let syncRaf = null;
    let syncUntil = 0;
    let pointerActive = false;
    function runOverlaySync() {
      renderDrawings();
      if (pointerActive || performance.now() < syncUntil) {
        syncRaf = requestAnimationFrame(runOverlaySync);
      } else {
        syncRaf = null;
      }
    }
    function triggerOverlaySync(ms = 260) {
      syncUntil = Math.max(syncUntil, performance.now() + ms);
      if (!syncRaf) syncRaf = requestAnimationFrame(runOverlaySync);
    }
    const onChartPointerDown = () => { pointerActive = true; triggerOverlaySync(400); };
    const onChartPointerMove = () => { if (pointerActive) triggerOverlaySync(260); };
    const onChartPointerUp = () => { pointerActive = false; triggerOverlaySync(350); };
    chartContainer.addEventListener('pointerdown', onChartPointerDown, { capture: true, passive: true });
    chartContainer.addEventListener('touchstart', onChartPointerDown, { capture: true, passive: true });
    window.addEventListener('pointermove', onChartPointerMove, { capture: true, passive: true });
    window.addEventListener('touchmove', onChartPointerMove, { capture: true, passive: true });
    window.addEventListener('pointerup', onChartPointerUp, { capture: true, passive: true });
    window.addEventListener('pointercancel', onChartPointerUp, { capture: true, passive: true });
    window.addEventListener('touchend', onChartPointerUp, { capture: true, passive: true });
    chartContainer.addEventListener('wheel', () => triggerOverlaySync(350), { capture: true, passive: true });
    chartContainer.addEventListener('dblclick', () => triggerOverlaySync(350), { capture: true, passive: true });
    chart.subscribeCrosshairMove((param) => {
      if (state.cutMode && param && param.time) drawCutHover(param.point ? param.point.x : null);
    });
    chart.subscribeClick((param) => {
      if (state.cutMode && param && param.time) { cutAtTimestamp(param.time); return; }
      if (!state.activeTool && param && param.point) {
        const hit = hitTestDrawings(param.point.x, param.point.y);
        if (hit) selectDrawing(hit.drawing.id);
        else if (state.selectedId) selectDrawing(null);
      }
    });
  } else {
    useLWC = false;
    chartContainer.style.display = 'none';
    fbCanvas.style.display = 'block';
    wireFallbackInteractions();
  }

  resizeAll();
  window.addEventListener('resize', resizeAll);
}

function wireFallbackInteractions() {
  let moved = false;
  const getPt = (e) => {
    const r = fbCanvas.getBoundingClientRect();
    const t = e.touches ? e.touches[0] : e;
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  };
  fbCanvas.addEventListener('mousedown', (e) => {
    moved = false;
    fb.dragStart = { x: e.clientX, from: fb.from, to: fb.to };
  });
  window.addEventListener('mousemove', (e) => {
    if (!useLWC && fb.dragStart) {
      const dx = e.clientX - fb.dragStart.x;
      if (Math.abs(dx) > 3) moved = true;
      const plotW = Math.max(1, fb.w - fb.axisW);
      const span = fb.dragStart.to - fb.dragStart.from;
      const shift = -(dx / plotW) * span;
      fb.from = fb.dragStart.from + shift;
      fb.to = fb.dragStart.to + shift;
      renderFallbackChart();
      renderDrawings();
    } else if (!useLWC && state.cutMode) {
      const r = fbCanvas.getBoundingClientRect();
      drawCutHover(e.clientX - r.left);
    }
  });
  window.addEventListener('mouseup', () => { fb.dragStart = null; });
  fbCanvas.addEventListener('click', (e) => {
    if (moved) return;
    const pt = getPt(e);
    if (state.cutMode) {
      const ts = xToTime(pt.x);
      if (ts !== null) cutAtTimestamp(ts);
      return;
    }
    if (!state.activeTool) {
      const hit = hitTestDrawings(pt.x, pt.y);
      if (hit) selectDrawing(hit.drawing.id);
      else if (state.selectedId) selectDrawing(null);
    }
  });
  fbCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const span = fb.to - fb.from;
    const factor = e.deltaY > 0 ? 1.14 : 0.88;
    const newSpan = Math.max(12, Math.min(450, span * factor));
    const mid = (fb.from + fb.to) / 2;
    fb.from = mid - newSpan / 2;
    fb.to = mid + newSpan / 2;
    renderFallbackChart();
    renderDrawings();
  }, { passive: false });
  fbCanvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      moved = false;
      fb.dragStart = { x: e.touches[0].clientX, from: fb.from, to: fb.to };
    } else if (e.touches.length === 2) {
      fb.dragStart = null;
      fb.pinchDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
    }
  }, { passive: true });
  fbCanvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1 && fb.dragStart) {
      const dx = e.touches[0].clientX - fb.dragStart.x;
      if (Math.abs(dx) > 4) moved = true;
      const plotW = Math.max(1, fb.w - fb.axisW);
      const span = fb.dragStart.to - fb.dragStart.from;
      const shift = -(dx / plotW) * span;
      fb.from = fb.dragStart.from + shift;
      fb.to = fb.dragStart.to + shift;
      renderFallbackChart();
      renderDrawings();
    } else if (e.touches.length === 2 && fb.pinchDist) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const factor = fb.pinchDist / Math.max(10, dist);
      fb.pinchDist = dist;
      const span = fb.to - fb.from;
      const newSpan = Math.max(12, Math.min(450, span * factor));
      const mid = (fb.from + fb.to) / 2;
      fb.from = mid - newSpan / 2;
      fb.to = mid + newSpan / 2;
      renderFallbackChart();
      renderDrawings();
    }
  }, { passive: true });
  fbCanvas.addEventListener('touchend', () => { fb.dragStart = null; fb.pinchDist = null; });
}

function renderFallbackChart() {
  if (useLWC) return;
  const bars = state.displayedCandles;
  const tc = getThemeColors();
  const w = fb.w, h = fb.h;
  const plotW = Math.max(1, w - fb.axisW);
  const plotH = Math.max(1, h - fb.axisH);

  fbCtx.clearRect(0, 0, w, h);
  fbCtx.fillStyle = tc.bg;
  fbCtx.fillRect(0, 0, w, h);
  if (!bars.length) return;

  const iStart = Math.max(0, Math.floor(fb.from));
  const iEnd = Math.min(bars.length - 1, Math.ceil(fb.to));
  let minP = Infinity, maxP = -Infinity;
  for (let i = iStart; i <= iEnd; i++) {
    if (bars[i].low < minP) minP = bars[i].low;
    if (bars[i].high > maxP) maxP = bars[i].high;
  }
  if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
    minP = bars[bars.length - 1].low;
    maxP = bars[bars.length - 1].high;
  }
  const pad = Math.max((maxP - minP) * 0.14, 0.5);
  fb.minP = minP - pad;
  fb.maxP = maxP + pad;

  const yOf = (p) => plotH * (1 - (p - fb.minP) / Math.max(1e-9, fb.maxP - fb.minP));
  const xOf = (idx) => ((idx - fb.from) / Math.max(1, fb.to - fb.from)) * plotW;

  // Right Price Axis
  const steps = 7;
  fbCtx.font = '500 11px -apple-system, sans-serif';
  fbCtx.textAlign = 'left';
  for (let s = 1; s < steps; s++) {
    const p = fb.minP + (s / steps) * (fb.maxP - fb.minP);
    const y = yOf(p);
    fbCtx.fillStyle = tc.purple;
    fbCtx.fillText(formatPrice(p), plotW + 6, y + 4);
  }

  // Bottom Time Axis
  const span = Math.max(1, fb.to - fb.from);
  const labelEvery = Math.max(1, Math.round(span / 5));
  fbCtx.textAlign = 'center';
  for (let i = iStart; i <= iEnd; i++) {
    if (i % labelEvery !== 0) continue;
    const x = xOf(i);
    if (x < 24 || x > plotW - 24) continue;
    const d = new Date(bars[i].time * 1000);
    const lbl = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    fbCtx.fillStyle = tc.purple;
    fbCtx.fillText(lbl, x, h - 8);
  }

  // Candles
  const barSpacing = plotW / span;
  const bodyW = Math.max(2, Math.min(14, barSpacing * 0.66));
  for (let i = iStart; i <= iEnd; i++) {
    const b = bars[i];
    const x = xOf(i);
    const yO = yOf(b.open), yC = yOf(b.close), yH = yOf(b.high), yL = yOf(b.low);
    const isUp = b.close >= b.open;
    fbCtx.strokeStyle = isUp ? tc.upBorder : tc.dnBorder;
    fbCtx.lineWidth = 1;
    fbCtx.beginPath();
    fbCtx.moveTo(x, yH);
    fbCtx.lineTo(x, yL);
    fbCtx.stroke();

    const top = Math.min(yO, yC);
    const bh = Math.max(1.5, Math.abs(yC - yO));
    fbCtx.fillStyle = isUp ? tc.upFill : tc.dnFill;
    fbCtx.fillRect(x - bodyW / 2, top, bodyW, bh);
    fbCtx.strokeRect(x - bodyW / 2, top, bodyW, bh);
  }

  // Active Position Price Lines (Entry / SL / TP)
  if (state.openPosition) {
    const pos = state.openPosition;
    const lines = [
      { p: pos.entry, c: '#2563eb', t: pos.side },
      { p: pos.sl, c: '#d93025', t: 'SL' },
      { p: pos.tp, c: '#0f9d58', t: 'TP' }
    ];
    for (const ln of lines) {
      const y = yOf(ln.p);
      fbCtx.save();
      fbCtx.strokeStyle = ln.c;
      fbCtx.lineWidth = 1.2;
      fbCtx.setLineDash([4, 3]);
      fbCtx.beginPath();
      fbCtx.moveTo(0, y);
      fbCtx.lineTo(plotW, y);
      fbCtx.stroke();
      fbCtx.fillStyle = ln.c;
      fbCtx.fillRect(plotW + 2, y - 9, fb.axisW - 4, 18);
      fbCtx.fillStyle = '#fff';
      fbCtx.textAlign = 'left';
      fbCtx.font = '700 10px -apple-system, sans-serif';
      fbCtx.fillText(ln.t, plotW + 6, y + 3.5);
      fbCtx.restore();
    }
  }

  // Live / Replay Price Line + Badge
  const last = bars[bars.length - 1];
  const yLast = yOf(last.close);
  fbCtx.save();
  fbCtx.strokeStyle = tc.magenta;
  fbCtx.lineWidth = 1;
  fbCtx.setLineDash([2, 3]);
  fbCtx.beginPath();
  fbCtx.moveTo(0, yLast);
  fbCtx.lineTo(plotW, yLast);
  fbCtx.stroke();
  fbCtx.setLineDash([]);
  fbCtx.fillStyle = tc.magenta;
  fbCtx.beginPath();
  fbCtx.roundRect(plotW + 1, yLast - 10, fb.axisW - 3, 20, 3);
  fbCtx.fill();
  fbCtx.fillStyle = '#ffffff';
  fbCtx.font = '700 10.5px -apple-system, sans-serif';
  fbCtx.textAlign = 'left';
  fbCtx.fillText(formatPrice(last.close), plotW + 5, yLast + 3.5);
  fbCtx.restore();
}

function applyChartTheme() {
  if (useLWC && chart && candleSeries) {
    const tc = getThemeColors();
    chart.applyOptions({
      layout: { background: { type: 'solid', color: tc.bg }, textColor: tc.purple },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      crosshair: {
        vertLine: { labelBackgroundColor: tc.purple },
        horzLine: { labelBackgroundColor: tc.magenta }
      }
    });
    candleSeries.applyOptions({
      upColor: tc.upFill, downColor: tc.dnFill,
      borderUpColor: tc.upBorder, borderDownColor: tc.dnBorder,
      wickUpColor: tc.upWick, wickDownColor: tc.dnWick,
      priceLineColor: tc.magenta
    });
  } else {
    renderFallbackChart();
  }
  renderDrawings();
}

function resizeAll() {
  const wrap = document.getElementById('chart-wrap');
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (useLWC && chart && w > 0 && h > 0) {
    chart.resize(w, h);
  } else if (w > 0 && h > 0) {
    fb.w = w; fb.h = h;
    fbCanvas.width = Math.floor(w * dpr);
    fbCanvas.height = Math.floor(h * dpr);
    fbCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderFallbackChart();
  }
  drawCanvas.width = Math.max(1, Math.floor(w * dpr));
  drawCanvas.height = Math.max(1, Math.floor(h * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  renderDrawings();
}
