/* =====================================================================
   Easy Backtest — Data Engine, NY Session Resampler, CSV Parser & Charts
   ===================================================================== */

const TF_CATALOG = [
  { id: '1m',  sec: 60,     group: 'MINUTES', label: '1m',  full: '1 minute' },
  { id: '2m',  sec: 120,    group: 'MINUTES', label: '2m',  full: '2 minutes' },
  { id: '3m',  sec: 180,    group: 'MINUTES', label: '3m',  full: '3 minutes' },
  { id: '5m',  sec: 300,    group: 'MINUTES', label: '5m',  full: '5 minutes' },
  { id: '10m', sec: 600,    group: 'MINUTES', label: '10m', full: '10 minutes' },
  { id: '15m', sec: 900,    group: 'MINUTES', label: '15m', full: '15 minutes' },
  { id: '30m', sec: 1800,   group: 'MINUTES', label: '30m', full: '30 minutes' },
  { id: '45m', sec: 2700,   group: 'MINUTES', label: '45m', full: '45 minutes' },
  { id: '1h',  sec: 3600,   group: 'HOURS',   label: '1h',  full: '1 hour' },
  { id: '2h',  sec: 7200,   group: 'HOURS',   label: '2h',  full: '2 hours' },
  { id: '3h',  sec: 10800,  group: 'HOURS',   label: '3h',  full: '3 hours' },
  { id: '4h',  sec: 14400,  group: 'HOURS',   label: '4h',  full: '4 hours' },
  { id: 'D',   sec: 86400,  group: 'DAYS',    label: 'D',   full: '1 day' },
  { id: 'W',   sec: 604800, group: 'DAYS',    label: 'W',   full: '1 week' }
];

const TF_BY_ID = Object.fromEntries(TF_CATALOG.map(t => [t.id, t]));
const DEFAULT_FAV_TFS = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', 'D'];

const PALETTES = {
  light: {
    bgChart: '#E1E7E7',
    bgSurface: '#F4F7F7',
    textPrimary: '#000000',
    textSecondary: '#434651',
    border: '#C3CDCD',
    upFill: '#CED2DD',
    upBorder: '#383C4E',
    upWick: '#434651',
    downFill: '#383C4E',
    downBorder: '#383C4E',
    downWick: '#434651',
    crosshair: 'rgba(120, 123, 134, 0.55)',
    grid: 'rgba(67, 70, 81, 0.08)',
    labelBg: '#383C4E',
    labelText: '#FFFFFF'
  },
  dark: {
    bgChart: '#242424',
    bgSurface: '#2B2B2B',
    textPrimary: '#B6B6B6',
    textSecondary: '#81838B',
    border: '#3A3A3A',
    upFill: '#242424',
    upBorder: '#6A6A6A',
    upWick: '#6A6A6A',
    downFill: '#5E636F',
    downBorder: '#5E636F',
    downWick: '#5E636F',
    crosshair: 'rgba(129, 131, 139, 0.55)',
    grid: 'rgba(182, 182, 182, 0.06)',
    labelBg: '#3A3A3A',
    labelText: '#E6E6E6'
  }
};

const SPEEDS = [0.5, 1, 2, 4, 8, 10];
const SPEED_MS = [1500, 850, 450, 220, 110, 55];

const state = {
  theme: localStorage.getItem('eb_theme') || 'light',
  layout: localStorage.getItem('eb_layout') || 'single',
  splitRatio: parseFloat(localStorage.getItem('eb_split_ratio') || '0.5') || 0.5,
  activePane: 0,
  sync: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('eb_sync') || 'null');
      if (saved && typeof saved === 'object') {
        return {
          symbol: !!saved.symbol,
          interval: saved.interval !== undefined ? !!saved.interval : true,
          crosshair: saved.crosshair !== undefined ? !!saved.crosshair : true,
          time: saved.time !== undefined ? !!saved.time : true,
          priceScale: saved.priceScale !== undefined ? !!saved.priceScale : true
        };
      }
    } catch (_) {}
    return { symbol: false, interval: true, crosshair: true, time: true, priceScale: true };
  })(),
  favTimeframes: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('eb_fav_tfs') || 'null');
      if (Array.isArray(saved) && saved.length) {
        const valid = saved.filter(id => TF_BY_ID[id]);
        if (valid.length) return valid;
      }
    } catch (_) {}
    return [...DEFAULT_FAV_TFS];
  })(),
  priceMode: 'bid',
  datasets: [],
  replay: {
    active: false,
    cutMode: false,
    playing: false,
    cursorTime: null,
    speedIdx: 1,
    timer: null
  },
  trading: {
    startingBalance: 100000,
    balance: 100000,
    riskMode: 'pct',
    riskPct: 1,
    riskUsd: 1000,
    openPos: null,
    trades: [],
    pendingOrderSide: null
  },
  drawing: {
    tool: 'cursor',
    magnetMode: 'off',
    stayInDraw: false,
    lockAll: false,
    hideAll: false,
    favBarVisible: localStorage.getItem('eb_favbar') !== '0',
    selectedId: null,
    itemsBySymbol: {},
    undoStack: [],
    redoStack: [],
    activeDraft: null,
    measureDraft: null,
    stepMode: false,
    stepPhase: 0,
    hoverCoord: null,
    dragState: null,
    colorTarget: 'line'
  },
  drawerOpen: false
};

const panes = [0, 1].map(idx => ({
  index: idx,
  datasetId: 'sample_nas100',
  symbol: 'NAS100',
  tf: idx === 0 ? '1m' : '5m',
  baseTfSec: 60,
  visibleBars: [],
  chart: null,
  series: null,
  containerEl: null,
  fallbackCanvas: null,
  drawCanvas: null,
  fallbackState: { startIdx: 0, count: 90, autoY: true, minP: 0, maxP: 100, hoverX: -1, hoverY: -1 },
  autoScale: true,
  logScale: false,
  priceLines: [],
  isProgrammaticRange: false,
  isProgrammaticCrosshair: false,
  lastUserInteractionAt: 0,
  lastCrosshairTime: null,
  rafRedraw: 0,
  drawingPrimitive: null,
  lastPlotW: 0,
  lastPlotH: 0
}));

let toastTimer = null;
function showToast(msg, ms = 2400) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/* =====================================================================
   NEW YORK TIMEZONE ENGINE (America/New_York, Auto EST/EDT)
   Exact port of Android Antigravity CandleResampler & chart-controller
   ===================================================================== */
const NY_PARTS_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  weekday: 'short', hourCycle: 'h23'
});

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function getNyParts(epochSec) {
  const ms = Math.round(Number(epochSec) * 1000);
  const parts = NY_PARTS_FMT.formatToParts(new Date(ms));
  const map = {};
  for (let i = 0; i < parts.length; i++) map[parts[i].type] = parts[i].value;
  let hour = parseInt(map.hour, 10);
  if (hour === 24) hour = 0;
  return {
    year: parseInt(map.year, 10),
    month: parseInt(map.month, 10),
    day: parseInt(map.day, 10),
    hour,
    minute: parseInt(map.minute, 10),
    second: parseInt(map.second, 10),
    weekdayStr: map.weekday || 'Mon',
    weekdayNum: WEEKDAY_MAP[map.weekday] ?? 1
  };
}

function getDisplayNyParts(epochSec, forDaily) {
  const raw = getNyParts(epochSec);
  if (forDaily && raw.hour >= 17) {
    // 17:00 or 18:00 NY session open belongs to the NEXT calendar business day
    return getNyParts(epochSec + 7 * 3600);
  }
  return raw;
}

function nyLocalToEpoch(year, month, day, hour, minute = 0) {
  // Exact 2-pass DST-safe NY wall-clock -> UTC epoch seconds
  let guess = Math.floor(Date.UTC(year, month - 1, day, hour + 5, minute, 0) / 1000);
  for (let pass = 0; pass < 3; pass++) {
    const p = getNyParts(guess);
    const desired = Date.UTC(year, month - 1, day, hour, minute, 0);
    const actual = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
    const diffSec = Math.round((desired - actual) / 1000);
    if (diffSec === 0) break;
    guess += diffSec;
  }
  return guess;
}

function getNyOffsetHours(epochSec) {
  const p = getNyParts(epochSec);
  const nyAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
  return Math.round((nyAsUtc - epochSec) / 3600);
}

function pad2(n) { return n < 10 ? '0' + n : '' + n; }

function formatNyCrosshair(epochSec, isDaily) {
  const p = getDisplayNyParts(epochSec, isDaily);
  const mon = MONTHS_SHORT[p.month - 1] || 'Jan';
  if (isDaily) {
    return `${p.weekdayStr} ${pad2(p.day)} ${mon} '${String(p.year).slice(-2)}`;
  }
  return `${p.weekdayStr} ${pad2(p.day)} ${mon} '${String(p.year).slice(-2)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

function formatNyTick(epochSec, tickMarkType, isDaily) {
  const p = getDisplayNyParts(epochSec, isDaily);
  const mon = MONTHS_SHORT[p.month - 1] || 'Jan';
  if (tickMarkType === 0) return String(p.year);
  if (tickMarkType === 1) return mon;
  if (tickMarkType === 2 || isDaily) return `${p.day} ${mon}`;
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

function formatNyCompact(epochSec, isDaily) {
  const p = getDisplayNyParts(epochSec, isDaily);
  const mon = MONTHS_SHORT[p.month - 1] || 'Jan';
  if (isDaily) return `${pad2(p.day)} ${mon} ${p.year}`;
  return `${pad2(p.day)} ${mon} ${pad2(p.hour)}:${pad2(p.minute)} NY`;
}

/* =====================================================================
   SESSION PROFILES & NY-ANCHORED RESAMPLING (Exact CandleResampler.kt)
   ===================================================================== */
const CRYPTO_ROOTS = new Set([
  'BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'ADA', 'LTC', 'BNB', 'AVAX',
  'LINK', 'DOT', 'MATIC', 'SHIB', 'TON', 'TRX', 'UNI', 'BCH'
]);

const NY18_EXACT = new Set([
  'GOLD', 'SILVER', 'COPPER', 'PLATINUM', 'PALLADIUM',
  'NAS100', 'US100', 'NDX', 'NASDAQ', 'US30', 'DJI', 'DOW',
  'SPX500', 'SPX', 'US500', 'SP500', 'US2000',
  'GER30', 'GER40', 'DE40', 'DAX', 'UK100', 'JPN225',
  'USOIL', 'UKOIL', 'WTI', 'BRENT', 'CRUDE', 'NGAS', 'OIL',
  'NQ', 'ES', 'MNQ', 'MES', 'YM', 'MYM', 'RTY', 'M2K', 'GC', 'MGC', 'CL', 'MCL', 'SI', 'NG'
]);

const CME_FUTURES_RE = /^(M?NQ|M?ES|M?YM|RTY|M2K|M?GC|M?CL|SI|NG)([FGHJKMNQUVXZ]\d{1,2}|1)?$/;

function normalizeSymbolCode(symbol) {
  let s = String(symbol || '').toUpperCase().trim();
  if (s.includes(':')) s = s.split(':').pop();
  s = s.replace(/[^A-Z0-9]/g, '');
  return s;
}

function getSessionProfile(symbol) {
  const s = normalizeSymbolCode(symbol);
  if (!s) return 'NY_17';
  if (s.endsWith('USDT') || s.endsWith('USDC') || s.endsWith('BUSD')) return 'UTC_00';
  for (const root of CRYPTO_ROOTS) {
    if (s === root || s.startsWith(root + 'USD')) return 'UTC_00';
  }
  if (NY18_EXACT.has(s) || CME_FUTURES_RE.test(s)) return 'NY_18';
  if (/^(XAU|XAG|XPT|XPD)/.test(s)) return 'NY_18';
  if (/^(NAS|SPX|US30|US100|US500|GER|DE40|UK100|JPN225|WTI|BRENT|USOIL|UKOIL)/.test(s)) return 'NY_18';
  return 'NY_17';
}

function getPricePrecision(symbol, refPrice) {
  const s = normalizeSymbolCode(symbol);
  if (s.includes('JPY')) return { precision: 3, minMove: 0.001 };
  if (
    CME_FUTURES_RE.test(s) ||
    /^(XAU|GOLD|XAG|SILVER|BTC|ETH|SOL|BNB|US30|NAS|SPX|US100|US500|GER|DAX|DE40|UK100|JPN225|OIL|WTI|BRENT|USOIL|UKOIL)/.test(s) ||
    (Number.isFinite(refPrice) && Math.abs(refPrice) >= 50)
  ) {
    return { precision: 2, minMove: 0.01 };
  }
  return { precision: 5, minMove: 0.00001 };
}

function formatPrice(val, symbol, refPrice) {
  if (!Number.isFinite(val)) return '-';
  const { precision } = getPricePrecision(symbol, Number.isFinite(refPrice) ? refPrice : val);
  return val.toFixed(precision);
}

function shiftDateDays(year, month, day, deltaDays) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function getSessionAnchorBucket(epochSec, tfSec, profile) {
  if (tfSec < 14400) {
    return Math.floor(epochSec / tfSec) * tfSec;
  }
  if (profile === 'UTC_00') {
    if (tfSec === 14400 || tfSec === 86400) return Math.floor(epochSec / tfSec) * tfSec;
    // Weekly Monday 00:00 UTC
    const d = new Date(epochSec * 1000);
    const dow = (d.getUTCDay() + 6) % 7; // Mon=0
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) / 1000);
  }
  const anchorHour = profile === 'NY_18' ? 18 : 17;
  const p = getNyParts(epochSec);
  if (tfSec === 14400) {
    // 4H blocks anchored at anchorHour NY (e.g. 17, 21, 01, 05, 09, 13 or 18, 22, 02, 06, 10, 14)
    const offset = (p.hour - anchorHour + 24) % 24;
    const blockIdx = Math.floor(offset / 4);
    const startHourMod = (anchorHour + blockIdx * 4) % 24;
    let dayShift = 0;
    if (p.hour < startHourMod) dayShift = -1;
    const dt = shiftDateDays(p.year, p.month, p.day, dayShift);
    return nyLocalToEpoch(dt.year, dt.month, dt.day, startHourMod, 0);
  }
  if (tfSec === 86400) {
    // Daily bar opens at anchorHour NY
    const dayShift = p.hour < anchorHour ? -1 : 0;
    const dt = shiftDateDays(p.year, p.month, p.day, dayShift);
    return nyLocalToEpoch(dt.year, dt.month, dt.day, anchorHour, 0);
  }
  // Weekly bar opens Sunday at anchorHour NY
  const daysSinceSun = p.weekdayNum;
  let dayShift = -daysSinceSun;
  if (daysSinceSun === 0 && p.hour < anchorHour) dayShift = -7;
  const dt = shiftDateDays(p.year, p.month, p.day, dayShift);
  return nyLocalToEpoch(dt.year, dt.month, dt.day, anchorHour, 0);
}

function isWeekendDailyBar(bucketEpochSec, profile) {
  if (profile === 'UTC_00') return false;
  const disp = getDisplayNyParts(bucketEpochSec, true);
  return disp.weekdayNum === 0 || disp.weekdayNum === 6;
}

function extractBarOHLC(bar, priceMode) {
  if (priceMode === 'ask' && bar.ao !== undefined) {
    return { o: bar.ao, h: bar.ah, l: bar.al, c: bar.ac };
  }
  if (priceMode === 'mid' && bar.ao !== undefined) {
    return {
      o: (bar.open + bar.ao) * 0.5,
      h: (bar.high + bar.ah) * 0.5,
      l: (bar.low + bar.al) * 0.5,
      c: (bar.close + bar.ac) * 0.5
    };
  }
  return { o: bar.open, h: bar.high, l: bar.low, c: bar.close };
}

function resampleCandles(baseBars, targetTfSec, baseTfSec, symbol, priceMode, cutoffEpoch) {
  if (!baseBars || !baseBars.length) return [];
  const profile = getSessionProfile(symbol);
  const isDaily = targetTfSec === 86400;
  const out = [];
  let cur = null;

  for (let i = 0; i < baseBars.length; i++) {
    const b = baseBars[i];
    if (cutoffEpoch !== null && cutoffEpoch !== undefined && b.time > cutoffEpoch) break;
    const px = extractBarOHLC(b, priceMode);

    if (targetTfSec <= baseTfSec) {
      out.push({
        time: b.time,
        open: px.o,
        high: px.h,
        low: px.l,
        close: px.c,
        volume: b.volume || 0
      });
      continue;
    }

    const bucket = getSessionAnchorBucket(b.time, targetTfSec, profile);
    if (isDaily && isWeekendDailyBar(bucket, profile)) continue;

    if (!cur || cur.time !== bucket) {
      if (cur) out.push(cur);
      cur = {
        time: bucket,
        open: px.o,
        high: px.h,
        low: px.l,
        close: px.c,
        volume: b.volume || 0
      };
    } else {
      if (px.h > cur.high) cur.high = px.h;
      if (px.l < cur.low) cur.low = px.l;
      cur.close = px.c;
      cur.volume += (b.volume || 0);
    }
  }
  if (cur) out.push(cur);
  return out;
}

/* =====================================================================
   CSV / TSV / JSON PARSER (Exact Mt5CsvParser.kt Port)
   ===================================================================== */
function detectBaseTfSec(bars) {
  if (!bars || bars.length < 2) return 60;
  const deltas = [];
  const limit = Math.min(bars.length - 1, 250);
  for (let i = 0; i < limit; i++) {
    const d = bars[i + 1].time - bars[i].time;
    if (d > 0) deltas.push(d);
  }
  if (!deltas.length) return 60;
  deltas.sort((a, b) => a - b);
  const p35 = deltas[Math.floor(deltas.length * 0.35)] || deltas[0];
  let best = 60;
  let bestDiff = Infinity;
  for (const tf of TF_CATALOG) {
    const diff = Math.abs(tf.sec - p35);
    if (diff < bestDiff) { bestDiff = diff; best = tf.sec; }
  }
  return best;
}

function parseTimestampToken(dateStr, timeStr) {
  let raw = (dateStr || '').trim().replace(/^["']|["']$/g, '');
  const tRaw = (timeStr || '').trim().replace(/^["']|["']$/g, '');
  if (!raw) return NaN;

  // Numeric epoch (s, ms, us, ns)
  if (!tRaw && /^\d+(\.\d+)?$/.test(raw)) {
    let n = Number(raw);
    if (n > 1e16) n = Math.floor(n / 1e9);      // nanoseconds (Databento)
    else if (n > 1e13) n = Math.floor(n / 1e6); // microseconds
    else if (n > 1e11) n = Math.floor(n / 1e3); // milliseconds
    else n = Math.floor(n);
    if (n > 100000000 && n < 4102444800) return n;
  }

  // Combine separate date & time columns (MT5 <DATE> <TIME>)
  if (tRaw) raw = raw + ' ' + tRaw;

  // ISO-8601 with explicit Z or timezone offset
  if (/[Zz]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const ms = Date.parse(raw.replace(' ', 'T'));
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }

  // Compact YYYYMMDD [HHMMSS]
  const mCompact = raw.match(/^(\d{4})(\d{2})(\d{2})(?:[\sT_]?(\d{2}):?(\d{2})(?::?(\d{2}))?)?$/);
  if (mCompact) {
    return Math.floor(Date.UTC(
      +mCompact[1], +mCompact[2] - 1, +mCompact[3],
      +(mCompact[4] || 0), +(mCompact[5] || 0), +(mCompact[6] || 0)
    ) / 1000);
  }

  // YYYY.MM.DD / YYYY-MM-DD / YYYY/MM/DD [HH:MM[:SS]]
  const mYmd = raw.match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (mYmd) {
    return Math.floor(Date.UTC(
      +mYmd[1], +mYmd[2] - 1, +mYmd[3],
      +(mYmd[4] || 0), +(mYmd[5] || 0), +(mYmd[6] || 0)
    ) / 1000);
  }

  // MM/DD/YYYY [HH:MM[:SS]]
  const mMdy = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (mMdy) {
    return Math.floor(Date.UTC(
      +mMdy[3], +mMdy[1] - 1, +mMdy[2],
      +(mMdy[4] || 0), +(mMdy[5] || 0), +(mMdy[6] || 0)
    ) / 1000);
  }

  const fallback = Date.parse(raw);
  return Number.isFinite(fallback) ? Math.floor(fallback / 1000) : NaN;
}

function guessSymbolFromFilename(filename) {
  const base = String(filename || 'CUSTOM').replace(/\.[^.]+$/, '');
  const clean = base.replace(/[_\-\s]+(M1|M5|M15|M30|H1|H4|D1|1M|5M|15M|1H|4H|1D|\d{4}.*)$/i, '').trim();
  const token = clean.split(/[_\s]+/)[0] || base;
  return token.toUpperCase().slice(0, 16) || 'CUSTOM';
}

async function parseDatasetFile(file, customSymbol, onProgress) {
  const text = (await file.text()).replace(/^\uFEFF/, '');
  const symbol = (customSymbol || '').trim().toUpperCase() || guessSymbolFromFilename(file.name);

  // JSON support
  if (file.name.toLowerCase().endsWith('.json') || text.trim().startsWith('[') || text.trim().startsWith('{')) {
    if (onProgress) onProgress(30, 'Parsing JSON...');
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed) ? parsed : (parsed.bars || parsed.candles || parsed.data || []);
    const bars = [];
    for (let i = 0; i < arr.length; i++) {
      const r = arr[i];
      const t = parseTimestampToken(String(r.time ?? r.timestamp ?? r.t ?? r.date ?? r.datetime ?? r.ts_event ?? ''), '');
      const o = Number(r.open ?? r.o ?? r.bid_open);
      const h = Number(r.high ?? r.h ?? r.bid_high);
      const l = Number(r.low ?? r.l ?? r.bid_low);
      const c = Number(r.close ?? r.c ?? r.bid_close);
      if (Number.isFinite(t) && Number.isFinite(o) && Number.isFinite(h) && Number.isFinite(l) && Number.isFinite(c)) {
        const bar = { time: t, open: o, high: h, low: l, close: c, volume: Number(r.volume ?? r.v ?? 0) || 0 };
        if (r.ask_open !== undefined) {
          bar.ao = Number(r.ask_open); bar.ah = Number(r.ask_high);
          bar.al = Number(r.ask_low); bar.ac = Number(r.ask_close);
        }
        bars.push(bar);
      }
    }
    bars.sort((a, b) => a.time - b.time);
    const dedup = dedupeBars(bars);
    if (onProgress) onProgress(100, 'Done');
    return buildDatasetObj(symbol, file.name, dedup);
  }

  // CSV / TSV streaming chunk parse
  const lines = text.split(/\r?\n/);
  const totalLines = lines.length;
  let firstNonEmpty = '';
  let startIdx = 0;
  for (let i = 0; i < totalLines; i++) {
    if (lines[i].trim()) { firstNonEmpty = lines[i].trim(); startIdx = i; break; }
  }
  if (!firstNonEmpty) throw new Error('File is empty.');

  const tabCount = (firstNonEmpty.match(/\t/g) || []).length;
  const semiCount = (firstNonEmpty.match(/;/g) || []).length;
  const commaCount = (firstNonEmpty.match(/,/g) || []).length;
  const delim = tabCount >= semiCount && tabCount >= commaCount && tabCount > 0 ? '\t'
    : (semiCount > commaCount ? ';' : ',');

  const firstCols = firstNonEmpty.split(delim).map(s => s.trim().replace(/^["'<]+|["'>]+$/g, '').toLowerCase());
  const hasHeader = firstCols.some(c => /date|time|open|close|ts_event|bid_open/.test(c));

  let colDate = 0, colTime = -1, colO = 1, colH = 2, colL = 3, colC = 4, colV = 5;
  let colAO = -1, colAH = -1, colAL = -1, colAC = -1;

  if (hasHeader) {
    startIdx++;
    const idxOf = (names) => firstCols.findIndex(c => names.includes(c));
    const idxDate = idxOf(['datetime', 'timestamp', 'ts_event', 'ts', 'time_utc', 'time_ny', 'date', 'time']);
    colDate = idxDate >= 0 ? idxDate : 0;
    const idxSepTime = firstCols.findIndex((c, idx) => idx !== colDate && (c === 'time' || c === 'time_only'));
    if (idxSepTime >= 0 && firstCols[colDate] === 'date') colTime = idxSepTime;

    colO = idxOf(['open', 'bid_open', 'bidopen', 'o']);
    colH = idxOf(['high', 'bid_high', 'bidhigh', 'h']);
    colL = idxOf(['low', 'bid_low', 'bidlow', 'l']);
    colC = idxOf(['close', 'bid_close', 'bidclose', 'c']);
    colV = idxOf(['volume', 'tickvol', 'vol', 'v', 'tick_volume']);
    colAO = idxOf(['ask_open', 'askopen']);
    colAH = idxOf(['ask_high', 'askhigh']);
    colAL = idxOf(['ask_low', 'asklow']);
    colAC = idxOf(['ask_close', 'askclose']);
    if (colO < 0) colO = colTime >= 0 ? 2 : 1;
    if (colH < 0) colH = colO + 1;
    if (colL < 0) colL = colO + 2;
    if (colC < 0) colC = colO + 3;
  } else {
    // Headerless MT5 format check: 2025.01.02,09:30,open,high,low,close
    if (firstCols.length >= 6 && /^\d{1,2}:\d{2}/.test(firstCols[1])) {
      colDate = 0; colTime = 1; colO = 2; colH = 3; colL = 4; colC = 5; colV = 6;
    }
  }

  const bars = [];
  const hasAsk = colAO >= 0 && colAH >= 0 && colAL >= 0 && colAC >= 0;
  const CHUNK = 4500;

  for (let i = startIdx; i < totalLines; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(delim);
    const t = parseTimestampToken(cols[colDate], colTime >= 0 ? cols[colTime] : '');
    const o = parseFloat(cols[colO]);
    const h = parseFloat(cols[colH]);
    const l = parseFloat(cols[colL]);
    const c = parseFloat(cols[colC]);
    if (Number.isFinite(t) && Number.isFinite(o) && Number.isFinite(h) && Number.isFinite(l) && Number.isFinite(c)) {
      const bar = { time: t, open: o, high: h, low: l, close: c, volume: colV >= 0 ? (parseFloat(cols[colV]) || 0) : 0 };
      if (hasAsk) {
        const ao = parseFloat(cols[colAO]), ah = parseFloat(cols[colAH]), al = parseFloat(cols[colAL]), ac = parseFloat(cols[colAC]);
        if (Number.isFinite(ao) && Number.isFinite(ah) && Number.isFinite(al) && Number.isFinite(ac)) {
          bar.ao = ao; bar.ah = ah; bar.al = al; bar.ac = ac;
        }
      }
      bars.push(bar);
    }
    if ((i - startIdx) % CHUNK === 0 && i > startIdx) {
      if (onProgress) onProgress(Math.min(92, Math.round((i / totalLines) * 90)), `Parsed ${bars.length.toLocaleString()} bars...`);
      await new Promise(r => setTimeout(r, 0));
    }
  }

  if (!bars.length) throw new Error('No valid OHLC rows found. Check CSV columns.');
  if (onProgress) onProgress(96, 'Sorting & indexing...');
  bars.sort((a, b) => a.time - b.time);
  const dedup = dedupeBars(bars);
  if (onProgress) onProgress(100, `Loaded ${dedup.length.toLocaleString()} bars`);
  return buildDatasetObj(symbol, file.name, dedup);
}

function dedupeBars(sorted) {
  const out = [];
  let prevT = -1;
  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i];
    if (b.time === prevT) out[out.length - 1] = b;
    else { out.push(b); prevT = b.time; }
  }
  return out;
}

function buildDatasetObj(symbol, fileName, bars) {
  const baseTfSec = detectBaseTfSec(bars);
  const hasAsk = bars.some(b => b.ao !== undefined);
  return {
    id: 'csv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    symbol,
    name: fileName || symbol,
    isSample: false,
    baseTfSec,
    hasAsk,
    barCount: bars.length,
    startTime: bars[0].time,
    endTime: bars[bars.length - 1].time,
    bars
  };
}

/* =====================================================================
   INDEXEDDB STORAGE FOR OFFLINE SAVED CSV DATASETS
   ===================================================================== */
const DB_NAME = 'easy_backtest_db_v2';
const DB_STORE = 'datasets';

function openDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function loadSavedDatasetsFromDb() {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch (_) { resolve([]); }
  });
}

async function saveDatasetToDb(ds) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(ds);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (_) { resolve(); }
  });
}

async function deleteDatasetFromDb(id) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (_) { resolve(); }
  });
}

/* =====================================================================
   DETERMINISTIC REALISTIC SAMPLE DATASETS (ICT NY Killzone Structure)
   ===================================================================== */
function generateSampleBars({ seed, startPrice, stepSec, count, baseVol, spread, precision }) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const round = (v) => Number(v.toFixed(precision));
  const bars = [];
  // Anchor cleanly on a Monday morning in recent NY trading week
  let t = nyLocalToEpoch(2026, 2, 2, 0, 0);
  let price = startPrice;
  let trend = 0;

  for (let i = 0; i < count; i++) {
    // Skip Saturday / Sunday afternoon gap cleanly
    const p = getNyParts(t);
    if (p.weekdayNum === 6 || (p.weekdayNum === 5 && p.hour >= 17) || (p.weekdayNum === 0 && p.hour < 18)) {
      t += stepSec;
      i--;
      continue;
    }
    // Session volatility profile (NY AM 08:30-11:30 & London 02:00-05:00)
    const isNyKillzone = (p.hour === 8 && p.minute >= 30) || (p.hour >= 9 && p.hour <= 11);
    const isLondon = p.hour >= 2 && p.hour <= 5;
    const volMult = isNyKillzone ? 1.85 : (isLondon ? 1.3 : 0.65);

    if (i % 45 === 0) trend = (rand() - 0.48) * baseVol * 0.42;
    const shock = (rand() + rand() + rand() - 1.5) * baseVol * volMult;
    const open = price;
    const close = open + trend + shock;
    const wickUp = rand() * baseVol * volMult * 0.9;
    const wickDn = rand() * baseVol * volMult * 0.9;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDn;
    const sp = spread * (0.8 + rand() * 0.4);

    bars.push({
      time: t,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      ao: round(open + sp),
      ah: round(high + sp),
      al: round(low + sp),
      ac: round(close + sp),
      volume: Math.round((80 + rand() * 420) * volMult)
    });
    price = close;
    t += stepSec;
  }
  return bars;
}

function createBuiltInSamples() {
  const specs = [
    { id: 'sample_nas100', symbol: 'NAS100', name: 'NAS100 · Sample M1 (NY Session)', seed: 104729, startPrice: 21420.50, stepSec: 60,  count: 4200, baseVol: 6.8,   spread: 1.25,    precision: 2 },
    { id: 'sample_xauusd', symbol: 'XAUUSD', name: 'XAUUSD · Sample M1 (Gold NY)',    seed: 209317, startPrice: 2682.40,  stepSec: 60,  count: 4200, baseVol: 0.95,  spread: 0.25,    precision: 2 },
    { id: 'sample_nq1',    symbol: 'NQ1!',   name: 'NQ1! · Sample M1 (CME Futures)',  seed: 319993, startPrice: 21510.25, stepSec: 60,  count: 4200, baseVol: 7.2,   spread: 0.50,    precision: 2 },
    { id: 'sample_eurusd', symbol: 'EURUSD', name: 'EURUSD · Sample M5 (Forex NY)',   seed: 441107, startPrice: 1.08420,  stepSec: 300, count: 2800, baseVol: 0.00045, spread: 0.00010, precision: 5 }
  ];
  return specs.map(sp => {
    const bars = generateSampleBars(sp);
    return {
      id: sp.id,
      symbol: sp.symbol,
      name: sp.name,
      isSample: true,
      baseTfSec: sp.stepSec,
      hasAsk: true,
      barCount: bars.length,
      startTime: bars[0].time,
      endTime: bars[bars.length - 1].time,
      bars
    };
  });
}

function getDatasetById(id) {
  return state.datasets.find(d => d.id === id) || state.datasets[0] || null;
}

function getActivePane() {
  return panes[state.activePane] || panes[0];
}

/* =====================================================================
   CHART ENGINE (Lightweight Charts v4.2.1 + Fallback Canvas)
   ===================================================================== */
function getLwcChartOptions(theme, isDaily) {
  const p = PALETTES[theme] || PALETTES.light;
  return {
    layout: {
      background: { type: 'solid', color: p.bgChart },
      textColor: p.textSecondary,
      fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Inter, sans-serif',
      fontSize: 11
    },
    grid: {
      vertLines: { color: p.grid, visible: false },
      horzLines: { color: p.grid, visible: false }
    },
    crosshair: {
      mode: 0,
      vertLine: { color: p.crosshair, width: 1, style: 3, labelBackgroundColor: p.labelBg },
      horzLine: { color: p.crosshair, width: 1, style: 3, labelBackgroundColor: p.labelBg }
    },
    rightPriceScale: {
      borderColor: p.border,
      scaleMargins: { top: 0.08, bottom: 0.08 }
    },
    timeScale: {
      borderColor: p.border,
      timeVisible: !isDaily,
      secondsVisible: false,
      rightOffset: 45,
      barSpacing: 8,
      minBarSpacing: 1.5,
      tickMarkFormatter: (time, tickMarkType) => formatNyTick(time, tickMarkType, isDaily)
    },
    localization: {
      timeFormatter: (time) => formatNyCrosshair(time, isDaily)
    },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
    handleScale: { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true }
  };
}

function getLwcSeriesOptions(theme, symbol, refPrice) {
  const p = PALETTES[theme] || PALETTES.light;
  const pf = getPricePrecision(symbol, refPrice);
  return {
    upColor: p.upFill,
    downColor: p.downFill,
    borderUpColor: p.upBorder,
    borderDownColor: p.downBorder,
    wickUpColor: p.upWick,
    wickDownColor: p.downWick,
    borderVisible: true,
    wickVisible: true,
    priceFormat: { type: 'price', precision: pf.precision, minMove: pf.minMove }
  };
}

function createDrawingOverlayPrimitive(pane) {
  let requestUpdateFn = null;
  const renderer = {
    draw(target) {
      if (typeof renderPaneDrawingsToContext !== 'function') return;
      target.useMediaCoordinateSpace((scope) => {
        const ctx = scope.context;
        const plotW = scope.mediaSize.width;
        const plotH = scope.mediaSize.height;
        if (plotW < 10 || plotH < 10) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, plotW, plotH);
        ctx.clip();
        renderPaneDrawingsToContext(ctx, pane, plotW, plotH);
        ctx.restore();
      });
    }
  };
  const paneView = {
    zOrder() { return 'normal'; },
    renderer() { return renderer; }
  };
  const views = [paneView];
  return {
    attached({ requestUpdate }) {
      requestUpdateFn = requestUpdate;
    },
    detached() {
      requestUpdateFn = null;
    },
    updateAllViews() {},
    paneViews() {
      return views;
    },
    requestUpdate() {
      if (requestUpdateFn) requestUpdateFn();
    }
  };
}

function initPaneChart(pane) {
  pane.containerEl = document.getElementById(`chart-container-${pane.index}`);
  pane.fallbackCanvas = document.getElementById(`fallback-canvas-${pane.index}`);
  pane.drawCanvas = document.getElementById(`draw-canvas-${pane.index}`);

  const paneEl = document.getElementById(`pane-${pane.index}`);
  const markUserActive = () => {
    pane.lastUserInteractionAt = performance.now();
    if (state.activePane !== pane.index) setActivePane(pane.index);
  };
  paneEl.addEventListener('pointerdown', markUserActive, { passive: true });
  paneEl.addEventListener('wheel', () => {
    pane.lastUserInteractionAt = performance.now();
    if (!pane.drawingPrimitive) schedulePaneOverlayRedraw(pane);
  }, { passive: true });

  // Fallback 60fps overlay sync only when native LWC ISeriesPrimitive is unavailable
  let dragPumpActive = false;
  paneEl.addEventListener('pointerdown', () => {
    if (pane.drawingPrimitive) return;
    dragPumpActive = true;
    const pump = () => {
      if (!dragPumpActive) return;
      if (typeof renderPaneDrawings === 'function') renderPaneDrawings(pane);
      requestAnimationFrame(pump);
    };
    requestAnimationFrame(pump);
  }, { passive: true });
  window.addEventListener('pointerup', () => { dragPumpActive = false; }, { passive: true });

  if (typeof LightweightCharts !== 'undefined' && LightweightCharts.createChart) {
    const isDaily = (TF_BY_ID[pane.tf]?.sec || 60) >= 86400;
    pane.chart = LightweightCharts.createChart(pane.containerEl, {
      ...getLwcChartOptions(state.theme, isDaily),
      width: pane.containerEl.clientWidth || 640,
      height: pane.containerEl.clientHeight || 420
    });
    pane.series = pane.chart.addCandlestickSeries(getLwcSeriesOptions(state.theme, pane.symbol, 100));

    // Attach native ISeriesPrimitive so drawings paint inside LWC's exact same
    // candlestick canvas frame (zero lag during horizontal/vertical pan, zoom, inertia, auto-scale)
    if (typeof pane.series.attachPrimitive === 'function') {
      pane.drawingPrimitive = createDrawingOverlayPrimitive(pane);
      pane.series.attachPrimitive(pane.drawingPrimitive);
    }

    pane.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (!pane.drawingPrimitive) schedulePaneOverlayRedraw(pane);
      if (pane.isProgrammaticRange || !range) return;
      if (state.layout !== 'single' && state.sync.time && (performance.now() - pane.lastUserInteractionAt < 1800)) {
        syncTimeFromPane(pane);
      }
    });

    pane.chart.subscribeCrosshairMove((param) => {
      const bars = pane.visibleBars;
      let bar = null;
      if (param && param.time !== undefined) {
        pane.lastCrosshairTime = param.time;
        bar = param.seriesData ? param.seriesData.get(pane.series) : null;
      } else {
        pane.lastCrosshairTime = null;
      }
      if (!bar && bars.length) bar = bars[bars.length - 1];
      updatePaneHudOHLC(pane, bar);

      if (!pane.isProgrammaticCrosshair && state.layout !== 'single' && state.sync.crosshair) {
        syncCrosshairFromPane(pane, param);
      }
    });

    pane.chart.subscribeClick((param) => {
      if (state.replay.cutMode && param && param.time !== undefined) {
        if (typeof applyReplayCutAtTime === 'function') applyReplayCutAtTime(param.time);
        return;
      }
      if (typeof handleChartSingleClick === 'function') handleChartSingleClick(pane, param);
    });
  } else {
    pane.fallbackCanvas.style.display = 'block';
    initFallbackInteractions(pane);
  }
}

function schedulePaneOverlayRedraw(pane) {
  if (pane.rafRedraw) return;
  pane.rafRedraw = requestAnimationFrame(() => {
    pane.rafRedraw = 0;
    if (typeof renderPaneDrawings === 'function') renderPaneDrawings(pane);
  });
}

function syncTimeFromPane(srcPane) {
  const dst = panes[srcPane.index === 0 ? 1 : 0];
  if (!dst || !dst.chart || !srcPane.chart || !srcPane.visibleBars.length || !dst.visibleBars.length) return;
  const vr = srcPane.chart.timeScale().getVisibleRange();
  if (!vr || vr.from === undefined || vr.to === undefined) return;
  dst.isProgrammaticRange = true;
  try {
    dst.chart.timeScale().setVisibleRange({ from: vr.from, to: vr.to });
  } catch (_) {}
  setTimeout(() => { dst.isProgrammaticRange = false; }, 40);
}

function syncCrosshairFromPane(srcPane, param) {
  const dst = panes[srcPane.index === 0 ? 1 : 0];
  if (!dst || !dst.chart || !dst.series || !dst.visibleBars.length) return;
  dst.isProgrammaticCrosshair = true;
  try {
    if (!param || param.time === undefined) {
      dst.chart.clearCrosshairPosition();
    } else {
      const targetBar = findBarAtOrBefore(dst.visibleBars, param.time);
      if (targetBar) {
        const px = param.seriesData?.get(srcPane.series)?.close ?? targetBar.close;
        dst.chart.setCrosshairPosition(px, targetBar.time, dst.series);
      }
    }
  } catch (_) {}
  setTimeout(() => { dst.isProgrammaticCrosshair = false; }, 16);
}

function findBarAtOrBefore(bars, epochSec) {
  if (!bars.length) return null;
  let lo = 0, hi = bars.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= epochSec) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return bars[ans];
}

function renderPaneData(pane, preserveRange = false) {
  const ds = getDatasetById(pane.datasetId);
  if (!ds) return;
  pane.symbol = ds.symbol;
  pane.baseTfSec = ds.baseTfSec;

  // Ensure selected TF >= baseTfSec
  let tfObj = TF_BY_ID[pane.tf] || TF_CATALOG[0];
  if (tfObj.sec < ds.baseTfSec) {
    tfObj = TF_CATALOG.find(t => t.sec >= ds.baseTfSec) || TF_CATALOG[TF_CATALOG.length - 1];
    pane.tf = tfObj.id;
  }

  const cutoff = state.replay.active ? state.replay.cursorTime : null;
  const bars = resampleCandles(ds.bars, tfObj.sec, ds.baseTfSec, ds.symbol, state.priceMode, cutoff);
  pane.visibleBars = bars;

  const isDaily = tfObj.sec >= 86400;
  const refPrice = bars.length ? bars[bars.length - 1].close : 100;

  if (pane.chart && pane.series) {
    let savedTimeRange = null;
    if (preserveRange) {
      try { savedTimeRange = pane.chart.timeScale().getVisibleRange(); } catch (_) {}
    }

    pane.chart.applyOptions(getLwcChartOptions(state.theme, isDaily));
    pane.series.applyOptions(getLwcSeriesOptions(state.theme, ds.symbol, refPrice));
    pane.chart.priceScale('right').applyOptions({
      autoScale: pane.autoScale,
      mode: pane.logScale ? 1 : 0
    });
    pane.series.setData(bars);

    if (preserveRange && savedTimeRange && savedTimeRange.from && savedTimeRange.to) {
      pane.isProgrammaticRange = true;
      try { pane.chart.timeScale().setVisibleRange(savedTimeRange); } catch (_) {}
      setTimeout(() => { pane.isProgrammaticRange = false; }, 40);
    } else if (!preserveRange && bars.length) {
      const visibleCount = Math.min(bars.length, 130);
      pane.isProgrammaticRange = true;
      try {
        pane.chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, bars.length - visibleCount),
          to: bars.length + 14
        });
      } catch (_) {}
      setTimeout(() => { pane.isProgrammaticRange = false; }, 40);
    }
  } else {
    pane.fallbackState.count = Math.min(Math.max(pane.fallbackState.count, 40), Math.max(40, bars.length));
    if (!preserveRange) {
      pane.fallbackState.startIdx = Math.max(0, bars.length - 90);
    }
    drawFallbackChart(pane);
  }

  updatePaneHudMeta(pane);
  updatePaneHudOHLC(pane, bars[bars.length - 1] || null);
  updatePaneScaleButtons(pane);
  if (typeof syncOpenPositionLines === 'function') syncOpenPositionLines();
  if (typeof renderPaneDrawings === 'function') renderPaneDrawings(pane);
}

function renderAllVisiblePanes(preserveRange = false) {
  renderPaneData(panes[0], preserveRange);
  if (state.layout !== 'single') renderPaneData(panes[1], preserveRange);
  updatePriceModeButton();
}

function resizeAllCharts() {
  const list = state.layout === 'single' ? [panes[0]] : panes;
  for (const pane of list) {
    if (!pane.containerEl) continue;
    const w = pane.containerEl.clientWidth;
    const h = pane.containerEl.clientHeight;
    if (w < 10 || h < 10) continue;
    if (pane.chart) pane.chart.resize(w, h);
    else drawFallbackChart(pane);
    resizeOverlayCanvas(pane.drawCanvas, w, h);
    if (typeof renderPaneDrawings === 'function') renderPaneDrawings(pane);
  }
}

function resizeOverlayCanvas(canvas, w, h) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const tw = Math.round(w * dpr);
  const th = Math.round(h * dpr);
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }
}

/* =====================================================================
   COORDINATE BRIDGE (Supports Future Whitespace Beyond Last Bar!)
   ===================================================================== */
function getPaneTfSec(pane) {
  return TF_BY_ID[pane.tf]?.sec || 60;
}

function paneCoordToPixel(pane, timeSec, price) {
  const bars = pane.visibleBars;
  if (!bars.length) return null;
  if (pane.chart && pane.series) {
    const y = pane.series.priceToCoordinate(price);
    if (y === null || y === undefined || !Number.isFinite(y)) return null;
    const ts = pane.chart.timeScale();
    let x = ts.timeToCoordinate(timeSec);
    if (x === null || x === undefined) {
      // Extrapolate smoothly into future whitespace OR left edge using logical coordinates!
      const tfSec = getPaneTfSec(pane);
      const last = bars[bars.length - 1];
      const first = bars[0];
      if (timeSec > last.time) {
        const deltaBars = (timeSec - last.time) / tfSec;
        x = ts.logicalToCoordinate((bars.length - 1) + deltaBars);
      } else if (timeSec < first.time) {
        const deltaBars = (timeSec - first.time) / tfSec;
        x = ts.logicalToCoordinate(deltaBars);
      } else {
        // Interpolate between bracketing bars (handles cross-TF drawings cleanly!)
        const idx = findInsertIndex(bars, timeSec);
        const i0 = Math.max(0, idx - 1);
        const i1 = Math.min(bars.length - 1, idx);
        const b0 = bars[i0], b1 = bars[i1];
        const frac = b1.time > b0.time ? (timeSec - b0.time) / (b1.time - b0.time) : 0;
        x = ts.logicalToCoordinate(i0 + frac);
      }
    }
    if (x === null || x === undefined || !Number.isFinite(x)) return null;
    return { x, y };
  }
  // Fallback canvas mapping
  const st = pane.fallbackState;
  const w = pane.fallbackCanvas.clientWidth || 600;
  const h = pane.fallbackCanvas.clientHeight || 400;
  const plotW = Math.max(10, w - 68);
  const plotH = Math.max(10, h - 26);
  const tfSec = getPaneTfSec(pane);
  let logicalIdx = findInsertIndex(bars, timeSec);
  if (timeSec > bars[bars.length - 1].time) {
    logicalIdx = (bars.length - 1) + (timeSec - bars[bars.length - 1].time) / tfSec;
  }
  const x = ((logicalIdx - st.startIdx) / Math.max(1, st.count)) * plotW;
  const y = (1 - (price - st.minP) / Math.max(1e-9, st.maxP - st.minP)) * plotH;
  return { x, y };
}

function panePixelToCoord(pane, x, y) {
  const bars = pane.visibleBars;
  if (!bars.length) return null;
  const tfSec = getPaneTfSec(pane);
  if (pane.chart && pane.series) {
    const price = pane.series.coordinateToPrice(y);
    if (price === null || price === undefined || !Number.isFinite(price)) return null;
    const ts = pane.chart.timeScale();
    const logical = ts.coordinateToLogical(x);
    if (logical === null || logical === undefined || !Number.isFinite(logical)) return null;
    let timeSec;
    if (logical >= bars.length - 1) {
      const extraBars = logical - (bars.length - 1);
      timeSec = Math.round(bars[bars.length - 1].time + extraBars * tfSec);
    } else if (logical <= 0) {
      timeSec = Math.round(bars[0].time + logical * tfSec);
    } else {
      const i0 = Math.floor(logical);
      const i1 = Math.min(bars.length - 1, i0 + 1);
      const frac = logical - i0;
      timeSec = Math.round(bars[i0].time + frac * (bars[i1].time - bars[i0].time));
    }
    return { time: timeSec, price, logical };
  }
  // Fallback canvas inverse
  const st = pane.fallbackState;
  const w = pane.fallbackCanvas.clientWidth || 600;
  const h = pane.fallbackCanvas.clientHeight || 400;
  const plotW = Math.max(10, w - 68);
  const plotH = Math.max(10, h - 26);
  const logical = st.startIdx + (x / plotW) * st.count;
  const price = st.maxP - (y / plotH) * (st.maxP - st.minP);
  const clamped = Math.max(0, Math.min(bars.length - 1, Math.round(logical)));
  const time = logical > bars.length - 1
    ? Math.round(bars[bars.length - 1].time + (logical - (bars.length - 1)) * tfSec)
    : bars[clamped].time;
  return { time, price, logical };
}

function findInsertIndex(bars, epochSec) {
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time < epochSec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/* =====================================================================
   HUD, SCALE BUTTONS, LAYOUT & THEME HELPERS
   ===================================================================== */
function updatePaneHudMeta(pane) {
  const symEl = document.getElementById(`hud-sym-${pane.index}`);
  const tfEl = document.getElementById(`hud-tf-${pane.index}`);
  if (symEl) symEl.textContent = pane.symbol;
  if (tfEl) tfEl.textContent = pane.tf;
  if (pane.index === state.activePane) {
    const topSym = document.getElementById('top-symbol-label');
    if (topSym) topSym.textContent = pane.symbol;
    const navSym = document.getElementById('nav-symbol');
    const navSub = document.getElementById('nav-symbol-sub');
    const navTf = document.getElementById('nav-tf');
    const ds = getDatasetById(pane.datasetId);
    if (navSym) navSym.textContent = pane.symbol;
    if (navSub) navSub.textContent = ds ? (ds.isSample ? 'Sample' : 'CSV') + ' ' + tfSecToLabel(ds.baseTfSec) : '';
    if (navTf) navTf.textContent = pane.tf;
    const mobPill = document.getElementById('btn-tf-mobile-pill');
    if (mobPill) mobPill.textContent = pane.tf;
  }
}

function tfSecToLabel(sec) {
  const f = TF_CATALOG.find(t => t.sec === sec);
  return f ? f.label : (Math.round(sec / 60) + 'm');
}

function updatePaneHudOHLC(pane, bar) {
  const el = document.getElementById(`hud-ohlc-${pane.index}`);
  if (!el) return;
  if (!bar) {
    el.innerHTML = 'O <b>-</b> H <b>-</b> L <b>-</b> C <b>-</b>';
    return;
  }
  const cls = bar.close >= bar.open ? 'up' : 'dn';
  const f = (v) => formatPrice(v, pane.symbol, bar.close);
  el.innerHTML = `O <b class="${cls}">${f(bar.open)}</b> H <b class="${cls}">${f(bar.high)}</b> L <b class="${cls}">${f(bar.low)}</b> C <b class="${cls}">${f(bar.close)}</b>`;
}

function updatePaneScaleButtons(pane) {
  const btnA = document.querySelector(`[data-pane-auto="${pane.index}"]`);
  const btnL = document.querySelector(`[data-pane-log="${pane.index}"]`);
  if (btnA) btnA.classList.toggle('active', pane.autoScale);
  if (btnL) btnL.classList.toggle('active', pane.logScale);
}

function togglePaneAutoScale(paneIdx) {
  const pane = panes[paneIdx];
  pane.autoScale = !pane.autoScale;
  applyPaneScale(pane);
  if (state.layout !== 'single' && state.sync.priceScale) {
    const peer = panes[paneIdx === 0 ? 1 : 0];
    peer.autoScale = pane.autoScale;
    applyPaneScale(peer);
  }
}

function togglePaneLogScale(paneIdx) {
  const pane = panes[paneIdx];
  pane.logScale = !pane.logScale;
  applyPaneScale(pane);
  if (state.layout !== 'single' && state.sync.priceScale) {
    const peer = panes[paneIdx === 0 ? 1 : 0];
    peer.logScale = pane.logScale;
    applyPaneScale(peer);
  }
}

function applyPaneScale(pane) {
  if (pane.chart) {
    pane.chart.priceScale('right').applyOptions({
      autoScale: pane.autoScale,
      mode: pane.logScale ? 1 : 0
    });
  }
  updatePaneScaleButtons(pane);
  schedulePaneOverlayRedraw(pane);
}

function setActivePane(idx) {
  state.activePane = idx === 1 && state.layout !== 'single' ? 1 : 0;
  document.getElementById('pane-0')?.classList.toggle('active-pane', state.activePane === 0);
  document.getElementById('pane-1')?.classList.toggle('active-pane', state.activePane === 1);
  const lbl = document.getElementById('modal-active-pane-lbl');
  if (lbl) lbl.textContent = state.activePane === 0 ? 'P1' : 'P2';
  updatePaneHudMeta(getActivePane());
  if (typeof renderTopTimeframeStrip === 'function') renderTopTimeframeStrip();
  if (typeof renderIntervalDropdown === 'function') renderIntervalDropdown();
}

function applyTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  localStorage.setItem('eb_theme', state.theme);
  if (state.theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', state.theme === 'dark' ? '#242424' : '#E1E7E7');
  renderAllVisiblePanes(true);
  if (typeof renderEquityCurve === 'function') renderEquityCurve();
}

function setLayoutMode(mode) {
  state.layout = ['single', 'split-h', 'split-v'].includes(mode) ? mode : 'single';
  localStorage.setItem('eb_layout', state.layout);
  const stage = document.getElementById('tv-panes-stage');
  const pane0 = document.getElementById('pane-0');
  const pane1 = document.getElementById('pane-1');
  if (!stage || !pane0 || !pane1) return;

  stage.classList.toggle('is-split', state.layout !== 'single');
  stage.classList.toggle('split-vertical', state.layout === 'split-v');
  pane1.classList.toggle('hidden', state.layout === 'single');

  if (state.layout === 'single') {
    pane0.style.flex = '1 1 100%';
    pane1.style.flex = '';
    setActivePane(0);
  } else {
    const pct = Math.max(20, Math.min(80, state.splitRatio * 100));
    pane0.style.flex = `0 0 ${pct}%`;
    pane1.style.flex = '1 1 0%';
    if (state.sync.symbol) panes[1].datasetId = panes[0].datasetId;
    if (state.sync.interval) panes[1].tf = panes[0].tf;
    renderPaneData(panes[1], false);
  }

  document.querySelectorAll('.layout-opt').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.layout === state.layout);
  });
  setTimeout(resizeAllCharts, 20);
}

function setPaneDataset(paneIdx, datasetId) {
  const ds = getDatasetById(datasetId);
  if (!ds) return;
  const targets = (state.layout !== 'single' && state.sync.symbol) ? [panes[0], panes[1]] : [panes[paneIdx]];
  for (const p of targets) {
    p.datasetId = ds.id;
    renderPaneData(p, false);
  }
  updatePriceModeButton();
  if (typeof renderTopTimeframeStrip === 'function') renderTopTimeframeStrip();
  if (typeof renderIntervalDropdown === 'function') renderIntervalDropdown();
  if (typeof renderDatasetList === 'function') renderDatasetList();
}

function setPaneTimeframe(paneIdx, tfId) {
  const tfObj = TF_BY_ID[tfId];
  if (!tfObj) return;
  const targets = (state.layout !== 'single' && state.sync.interval) ? [panes[0], panes[1]] : [panes[paneIdx]];
  for (const p of targets) {
    const ds = getDatasetById(p.datasetId);
    if (ds && tfObj.sec < ds.baseTfSec) {
      showToast(`Dataset base timeframe is ${tfSecToLabel(ds.baseTfSec)} (cannot go lower)`);
      continue;
    }
    p.tf = tfObj.id;
    renderPaneData(p, true);
  }
  if (typeof renderTopTimeframeStrip === 'function') renderTopTimeframeStrip();
  if (typeof renderIntervalDropdown === 'function') renderIntervalDropdown();
}

function updatePriceModeButton() {
  const btn = document.getElementById('btn-price-mode');
  if (!btn) return;
  const ds = getDatasetById(getActivePane().datasetId);
  const hasAsk = ds && ds.hasAsk;
  btn.style.display = hasAsk ? 'inline-flex' : 'none';
  btn.textContent = state.priceMode === 'bid' ? 'Bid' : (state.priceMode === 'ask' ? 'Ask' : 'Mid');
}

function applyQuickDateRange(rangeKey) {
  const pane = getActivePane();
  const bars = pane.visibleBars;
  if (!bars.length || !pane.chart) return;
  if (rangeKey === 'ALL') {
    pane.chart.timeScale().fitContent();
    return;
  }
  const daySec = 86400;
  const spanMap = { '1D': daySec, '5D': 5 * daySec, '1M': 30 * daySec, '3M': 90 * daySec };
  const span = spanMap[rangeKey] || daySec;
  const endT = bars[bars.length - 1].time;
  const startT = Math.max(bars[0].time, endT - span);
  try {
    pane.chart.timeScale().setVisibleRange({ from: startT, to: endT + getPaneTfSec(pane) * 12 });
  } catch (_) {
    pane.chart.timeScale().fitContent();
  }
}

/* =====================================================================
   FALLBACK CANVAS CHART (When CDN is Offline)
   ===================================================================== */
function initFallbackInteractions(pane) {
  const cv = pane.fallbackCanvas;
  let dragging = false, startX = 0, origStart = 0;
  cv.addEventListener('pointerdown', (e) => {
    dragging = true; startX = e.clientX; origStart = pane.fallbackState.startIdx;
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const barsPerPx = pane.fallbackState.count / Math.max(100, cv.clientWidth - 68);
    pane.fallbackState.startIdx = Math.max(0, Math.min(Math.max(0, pane.visibleBars.length - 10), Math.round(origStart - dx * barsPerPx)));
    drawFallbackChart(pane);
    if (typeof renderPaneDrawings === 'function') renderPaneDrawings(pane);
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.15 : 0.87;
    pane.fallbackState.count = Math.max(20, Math.min(pane.visibleBars.length || 200, Math.round(pane.fallbackState.count * factor)));
    drawFallbackChart(pane);
    if (typeof renderPaneDrawings === 'function') renderPaneDrawings(pane);
  }, { passive: false });
}

function drawFallbackChart(pane) {
  const cv = pane.fallbackCanvas;
  if (!cv || cv.style.display === 'none') return;
  const w = cv.clientWidth || 600;
  const h = cv.clientHeight || 400;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);

  const pal = PALETTES[state.theme] || PALETTES.light;
  ctx.fillStyle = pal.bgChart;
  ctx.fillRect(0, 0, w, h);

  const bars = pane.visibleBars;
  if (!bars.length) return;
  const st = pane.fallbackState;
  const slice = bars.slice(st.startIdx, st.startIdx + st.count);
  if (!slice.length) return;

  let minP = Infinity, maxP = -Infinity;
  for (const b of slice) {
    if (b.low < minP) minP = b.low;
    if (b.high > maxP) maxP = b.high;
  }
  const pad = (maxP - minP) * 0.08 || 1;
  st.minP = minP - pad;
  st.maxP = maxP + pad;

  const plotW = w - 68;
  const plotH = h - 26;
  const step = plotW / Math.max(1, st.count);
  const bodyW = Math.max(2, step * 0.65);

  for (let i = 0; i < slice.length; i++) {
    const b = slice[i];
    const x = i * step + step * 0.5;
    const yH = (1 - (b.high - st.minP) / (st.maxP - st.minP)) * plotH;
    const yL = (1 - (b.low - st.minP) / (st.maxP - st.minP)) * plotH;
    const yO = (1 - (b.open - st.minP) / (st.maxP - st.minP)) * plotH;
    const yC = (1 - (b.close - st.minP) / (st.maxP - st.minP)) * plotH;
    const up = b.close >= b.open;
    ctx.strokeStyle = up ? pal.upWick : pal.downWick;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, yH); ctx.lineTo(x, yL); ctx.stroke();

    ctx.fillStyle = up ? pal.upFill : pal.downFill;
    ctx.strokeStyle = up ? pal.upBorder : pal.downBorder;
    const top = Math.min(yO, yC);
    const bh = Math.max(1, Math.abs(yC - yO));
    ctx.fillRect(x - bodyW / 2, top, bodyW, bh);
    ctx.strokeRect(x - bodyW / 2, top, bodyW, bh);
  }

  // Right price axis
  ctx.strokeStyle = pal.border;
  ctx.beginPath(); ctx.moveTo(plotW, 0); ctx.lineTo(plotW, plotH); ctx.moveTo(0, plotH); ctx.lineTo(w, plotH); ctx.stroke();
  ctx.fillStyle = pal.textSecondary;
  ctx.font = '11px -apple-system, sans-serif';
  for (let i = 0; i <= 5; i++) {
    const frac = i / 5;
    const price = st.maxP - frac * (st.maxP - st.minP);
    const y = frac * plotH;
    ctx.fillText(formatPrice(price, pane.symbol, price), plotW + 6, Math.max(12, Math.min(plotH - 4, y + 4)));
  }
  // Bottom NY time axis ticks
  const isDaily = getPaneTfSec(pane) >= 86400;
  const tickCount = Math.max(4, Math.floor(plotW / 120));
  ctx.textAlign = 'center';
  for (let k = 0; k < tickCount; k++) {
    const idx = Math.min(slice.length - 1, Math.round((k + 0.5) * (slice.length / tickCount)));
    const b = slice[idx];
    if (!b) continue;
    const x = idx * step + step * 0.5;
    const lbl = formatNyTick(b.time, isDaily ? 2 : 3, isDaily);
    ctx.fillText(lbl, x, plotH + 17);
  }
  ctx.textAlign = 'left';
}
