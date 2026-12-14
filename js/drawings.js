/* =====================================================================
   Easy Backtest — TradingView Drawing Engine (7 Tools, Magnet, Sync)
   ===================================================================== */

const TV_SWATCHES = [
  '#000000', '#383C4E', '#434651', '#787B86', '#9598A1', '#B2B5BE', '#D1D4DC', '#E0E3EB', '#F0F3FA', '#FFFFFF',
  '#F23645', '#FF5252', '#FF9800', '#FFEB3B', '#4CAF50', '#089981', '#00BCD4', '#2962FF', '#673AB7', '#E91E63',
  '#801922', '#B22833', '#E65100', '#F57F17', '#1B5E20', '#056656', '#006064', '#1848CC', '#4A148C', '#880E4F'
];

const TOOL_LABELS = {
  cursor: 'Crosshair',
  trendline: 'Trend Line',
  hray: 'Horizontal Ray',
  vline: 'Vertical Line',
  rect: 'Rectangle',
  long: 'Long Position',
  short: 'Short Position',
  measure: 'Measure'
};

function getDrawingsForSymbol(symbol) {
  if (!state.drawing.itemsBySymbol[symbol]) state.drawing.itemsBySymbol[symbol] = [];
  return state.drawing.itemsBySymbol[symbol];
}

function saveDrawingsToStorage() {
  try {
    localStorage.setItem('eb_drawings_v2', JSON.stringify(state.drawing.itemsBySymbol));
  } catch (_) {}
}

function loadDrawingsFromStorage() {
  try {
    const raw = JSON.parse(localStorage.getItem('eb_drawings_v2') || 'null');
    if (raw && typeof raw === 'object') state.drawing.itemsBySymbol = raw;
  } catch (_) {}
}

function pushDrawingUndo(symbol) {
  const snap = JSON.stringify(getDrawingsForSymbol(symbol));
  state.drawing.undoStack.push({ symbol, snap });
  if (state.drawing.undoStack.length > 50) state.drawing.undoStack.shift();
  state.drawing.redoStack = [];
  updateUndoRedoButtons();
}

function undoDrawing() {
  if (!state.drawing.undoStack.length) return;
  const top = state.drawing.undoStack.pop();
  const curSnap = JSON.stringify(getDrawingsForSymbol(top.symbol));
  state.drawing.redoStack.push({ symbol: top.symbol, snap: curSnap });
  state.drawing.itemsBySymbol[top.symbol] = JSON.parse(top.snap);
  state.drawing.selectedId = null;
  saveDrawingsToStorage();
  updateUndoRedoButtons();
  updateSelectionToolbar();
  renderAllPaneDrawings();
}

function redoDrawing() {
  if (!state.drawing.redoStack.length) return;
  const top = state.drawing.redoStack.pop();
  const curSnap = JSON.stringify(getDrawingsForSymbol(top.symbol));
  state.drawing.undoStack.push({ symbol: top.symbol, snap: curSnap });
  state.drawing.itemsBySymbol[top.symbol] = JSON.parse(top.snap);
  state.drawing.selectedId = null;
  saveDrawingsToStorage();
  updateUndoRedoButtons();
  updateSelectionToolbar();
  renderAllPaneDrawings();
}

function updateUndoRedoButtons() {
  const u = document.getElementById('btn-undo');
  const r = document.getElementById('btn-redo');
  if (u) u.disabled = state.drawing.undoStack.length === 0;
  if (r) r.disabled = state.drawing.redoStack.length === 0;
}

function hexToRgba(hex, alpha = 1) {
  let c = String(hex || '#383C4E').replace('#', '');
  if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  if (c.length !== 6) return `rgba(56, 60, 78, ${alpha})`;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function applyDashStyle(ctx, style, lineWidth) {
  const w = Math.max(1, lineWidth || 1);
  if (style === 'dashed') ctx.setLineDash([6 * w * 0.7, 4 * w * 0.7]);
  else if (style === 'dotted') ctx.setLineDash([w * 1.4, w * 2.4]);
  else ctx.setLineDash([]);
}

/* =====================================================================
   MAGNET SNAP ENGINE (Weak / Strong)
   ===================================================================== */
function applyMagnet(pane, rawCoord, pxX, pxY) {
  const mode = state.drawing.magnetMode;
  if (mode === 'off' || !pane.visibleBars.length || !rawCoord) return rawCoord;

  const bars = pane.visibleBars;
  const idx = findBarIndexAtOrBefore(bars, rawCoord.time);
  let bestBar = null;
  let bestDx = Infinity;
  const searchRadius = 2;

  for (let i = Math.max(0, idx - searchRadius); i <= Math.min(bars.length - 1, idx + searchRadius); i++) {
    const b = bars[i];
    const pt = paneCoordToPixel(pane, b.time, b.close);
    if (!pt) continue;
    const dx = Math.abs(pt.x - pxX);
    if (dx < bestDx) { bestDx = dx; bestBar = b; }
  }
  if (!bestBar) return rawCoord;

  const maxXDist = mode === 'strong' ? 50 : 22;
  const maxYDist = mode === 'strong' ? 110 : 24;
  if (bestDx > maxXDist) return rawCoord;

  const levels = [bestBar.high, bestBar.low, bestBar.open, bestBar.close];
  let bestPrice = rawCoord.price;
  let bestDy = Infinity;
  for (const lv of levels) {
    const pt = paneCoordToPixel(pane, bestBar.time, lv);
    if (!pt) continue;
    const dy = Math.abs(pt.y - pxY);
    if (dy < bestDy) { bestDy = dy; bestPrice = lv; }
  }
  if (bestDy <= maxYDist) {
    return { time: bestBar.time, price: bestPrice, snapped: true };
  }
  return rawCoord;
}

/* =====================================================================
   TOOL SELECTION & MODE SYNC
   ===================================================================== */
function setDrawingTool(tool) {
  if (!TOOL_LABELS[tool]) tool = 'cursor';
  state.drawing.tool = tool;
  state.drawing.activeDraft = null;
  state.drawing.measureDraft = null;
  state.drawing.stepPhase = 0;

  if (tool !== 'cursor') {
    state.drawing.selectedId = null;
    closeAllStylePopovers();
    updateSelectionToolbar();
  }

  // Highlight buttons in left dock & floating favorites bar
  document.getElementById('dock-cursor')?.classList.toggle('active', tool === 'cursor');
  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });

  // Update interactive canvas pointer-events
  updateCanvasPointerMode();

  // Mobile dynamic bottom nav swap
  const isDrawing = tool !== 'cursor';
  document.getElementById('nav-mode-chart')?.classList.toggle('hidden', isDrawing);
  document.getElementById('nav-mode-draw')?.classList.toggle('hidden', !isDrawing);
  const lbl = document.getElementById('draw-mode-lbl');
  if (lbl) lbl.textContent = TOOL_LABELS[tool] || 'Drawing';

  // Hide step banner unless actively placing on touch
  hideStepBanner();
  renderAllPaneDrawings();
}

function updateCanvasPointerMode() {
  const needsCanvas = state.drawing.tool !== 'cursor' || state.drawing.selectedId !== null || state.drawing.dragState !== null;
  for (const pane of panes) {
    if (!pane.drawCanvas) continue;
    // Only capture pointer events when actively drawing a new tool or dragging a selected handle/body
    const capture = state.drawing.tool !== 'cursor' || state.drawing.dragState !== null;
    pane.drawCanvas.classList.toggle('interactive', capture);
  }
}

function showStepBanner(stepNum, totalSteps, text) {
  const el = document.getElementById('step-banner');
  const pill = document.getElementById('step-pill');
  const txt = document.getElementById('step-text');
  if (!el) return;
  if (pill) pill.textContent = `${stepNum} of ${totalSteps}`;
  if (txt) txt.textContent = text;
  el.classList.add('visible');
}

function hideStepBanner() {
  document.getElementById('step-banner')?.classList.remove('visible');
}

/* =====================================================================
   DEFAULT STYLE & DRAWING FACTORY
   ===================================================================== */
function getDefaultLineColor() {
  return state.theme === 'dark' ? '#B6B6B6' : '#383C4E';
}

function createDrawingObject(tool, p1, p2, pane) {
  const id = 'drw_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  const baseColor = getDefaultLineColor();

  if (tool === 'trendline') {
    return {
      id, type: 'trendline',
      p1: { time: p1.time, price: p1.price },
      p2: { time: p2.time, price: p2.price },
      color: baseColor, opacity: 100, width: 1, style: 'solid',
      extendRight: false, locked: false,
      isHorizontal: false, prevP2Price: null,
      text: '', fontSize: 12, bold: false, italic: false, textColor: baseColor
    };
  }
  if (tool === 'hray') {
    return {
      id, type: 'hray',
      p1: { time: p1.time, price: p1.price },
      color: baseColor, opacity: 100, width: 1, style: 'solid',
      locked: false,
      text: '', fontSize: 12, bold: false, italic: false, textColor: baseColor
    };
  }
  if (tool === 'vline') {
    return {
      id, type: 'vline',
      p1: { time: p1.time, price: p1.price },
      color: baseColor, opacity: 100, width: 1, style: 'dashed',
      locked: false,
      text: '', fontSize: 12, bold: false, italic: false, textColor: baseColor
    };
  }
  if (tool === 'rect') {
    return {
      id, type: 'rect',
      p1: { time: p1.time, price: p1.price },
      p2: { time: p2.time, price: p2.price },
      color: '#5f2ca6', opacity: 85,
      fillColor: '#5f2ca6', fillOpacity: 16,
      width: 1, style: 'solid', midline: true, extendRight: false, locked: false,
      text: '', fontSize: 12, bold: false, italic: false, textColor: '#5f2ca6'
    };
  }
  if (tool === 'long' || tool === 'short') {
    const atr = estimateAtr(pane.visibleBars, 14);
    const tfSec = getPaneTfSec(pane);
    const isLong = tool === 'long';
    const entry = p1.price;
    const sl = isLong ? entry - atr * 1.4 : entry + atr * 1.4;
    const tp = isLong ? entry + atr * 2.8 : entry - atr * 2.8;
    return {
      id, type: tool,
      t1: p1.time,
      t2: p1.time + tfSec * 22,
      entry, sl, tp,
      color: '#787B86', opacity: 100,
      profitColor: '#089981', profitOpacity: 20,
      stopColor: '#f23645', stopOpacity: 20,
      width: 1, style: 'solid', locked: false,
      text: '', fontSize: 11, bold: true, italic: false, textColor: '#FFFFFF'
    };
  }
  return null;
}

/* =====================================================================
   HIT-TESTING (Handles + Bodies for Easy Selection & Dragging)
   ===================================================================== */
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function getDrawingHandlesPx(pane, d) {
  if (d.type === 'trendline') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    const b = paneCoordToPixel(pane, d.p2.time, d.p2.price);
    if (!a || !b) return [];
    return [{ id: 'p1', x: a.x, y: a.y }, { id: 'p2', x: b.x, y: b.y }];
  }
  if (d.type === 'hray') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    return a ? [{ id: 'p1', x: a.x, y: a.y }] : [];
  }
  if (d.type === 'vline') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    const h = pane.lastPlotH || (pane.drawCanvas ? Math.max(10, pane.drawCanvas.clientHeight - 26) : 300);
    return a ? [{ id: 'p1', x: a.x, y: h * 0.5 }] : [];
  }
  if (d.type === 'rect') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    const b = paneCoordToPixel(pane, d.p2.time, d.p2.price);
    if (!a || !b) return [];
    return [
      { id: 'p1', x: a.x, y: a.y },
      { id: 'p2', x: b.x, y: b.y },
      { id: 'p12', x: a.x, y: b.y },
      { id: 'p21', x: b.x, y: a.y }
    ];
  }
  if (d.type === 'long' || d.type === 'short') {
    const eL = paneCoordToPixel(pane, d.t1, d.entry);
    const eR = paneCoordToPixel(pane, d.t2, d.entry);
    const tpPt = paneCoordToPixel(pane, d.t1, d.tp);
    const slPt = paneCoordToPixel(pane, d.t1, d.sl);
    if (!eL || !eR || !tpPt || !slPt) return [];
    return [
      { id: 'entryL', x: eL.x, y: eL.y },
      { id: 'entryR', x: eR.x, y: eR.y },
      { id: 'tp', x: eL.x, y: tpPt.y },
      { id: 'sl', x: eL.x, y: slPt.y }
    ];
  }
  return [];
}

function hitTestDrawing(pane, px, py) {
  if (state.drawing.hideAll) return null;
  const list = getDrawingsForSymbol(pane.symbol);
  const w = pane.lastPlotW || (pane.drawCanvas ? Math.max(10, pane.drawCanvas.clientWidth - 64) : 800);
  const h = pane.lastPlotH || (pane.drawCanvas ? Math.max(10, pane.drawCanvas.clientHeight - 26) : 500);
  const handleTol = 12;
  const bodyTol = 9;

  // Check selected drawing handles first
  if (state.drawing.selectedId) {
    const sel = list.find(d => d.id === state.drawing.selectedId);
    if (sel) {
      const hs = getDrawingHandlesPx(pane, sel);
      for (const hd of hs) {
        if (Math.hypot(px - hd.x, py - hd.y) <= handleTol) {
          return { drawing: sel, part: 'handle', handleId: hd.id };
        }
      }
    }
  }

  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    if (d.type === 'trendline') {
      const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
      const b = paneCoordToPixel(pane, d.p2.time, d.p2.price);
      if (!a || !b) continue;
      let ex = b.x, ey = b.y;
      if (d.extendRight && Math.abs(b.x - a.x) > 0.5) {
        const slope = (b.y - a.y) / (b.x - a.x);
        const targetX = b.x >= a.x ? w : 0;
        ex = targetX; ey = a.y + slope * (targetX - a.x);
      }
      if (distToSegment(px, py, a.x, a.y, ex, ey) <= bodyTol) return { drawing: d, part: 'body' };
    } else if (d.type === 'hray') {
      const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
      if (!a) continue;
      if (px >= a.x - bodyTol && Math.abs(py - a.y) <= bodyTol) return { drawing: d, part: 'body' };
    } else if (d.type === 'vline') {
      const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
      if (!a) continue;
      if (Math.abs(px - a.x) <= bodyTol && py >= 0 && py <= h) return { drawing: d, part: 'body' };
    } else if (d.type === 'rect') {
      const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
      const b = paneCoordToPixel(pane, d.p2.time, d.p2.price);
      if (!a || !b) continue;
      const x1 = Math.min(a.x, b.x), x2 = d.extendRight ? w : Math.max(a.x, b.x);
      const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
      if (px >= x1 - 4 && px <= x2 + 4 && py >= y1 - 4 && py <= y2 + 4) return { drawing: d, part: 'body' };
    } else if (d.type === 'long' || d.type === 'short') {
      const eL = paneCoordToPixel(pane, d.t1, d.entry);
      const eR = paneCoordToPixel(pane, d.t2, d.entry);
      const tpPt = paneCoordToPixel(pane, d.t1, d.tp);
      const slPt = paneCoordToPixel(pane, d.t1, d.sl);
      if (!eL || !eR || !tpPt || !slPt) continue;
      const x1 = Math.min(eL.x, eR.x), x2 = Math.max(eL.x, eR.x);
      const y1 = Math.min(eL.y, tpPt.y, slPt.y), y2 = Math.max(eL.y, tpPt.y, slPt.y);
      if (px >= x1 - 5 && px <= x2 + 5 && py >= y1 - 5 && py <= y2 + 5) return { drawing: d, part: 'body' };
    }
  }
  return null;
}

/* =====================================================================
   POINTER INTERACTION (Drawing + Selecting + Dragging in Whitespace)
   ===================================================================== */
function bindPaneDrawingEvents(pane) {
  const paneEl = document.getElementById(`pane-${pane.index}`);
  const cv = pane.drawCanvas;
  if (!paneEl || !cv) return;

  const getLocalXY = (e) => {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Capture pointerdown on pane container when in cursor mode to select/drag drawings cleanly without blocking chart pan!
  paneEl.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (state.replay.cutMode) return;
    if (state.drawing.tool !== 'cursor') return;
    // Ignore clicks on buttons/HUD inside pane
    if (e.target.closest('button')) return;

    const { x, y } = getLocalXY(e);
    const hit = hitTestDrawing(pane, x, y);
    if (hit) {
      e.stopPropagation();
      e.preventDefault();
      state.drawing.selectedId = hit.drawing.id;
      updateSelectionToolbar();
      renderAllPaneDrawings();

      if (!state.drawing.lockAll && !hit.drawing.locked) {
        const startCoord = panePixelToCoord(pane, x, y);
        if (startCoord) {
          pushDrawingUndo(pane.symbol);
          state.drawing.dragState = {
            paneIndex: pane.index,
            symbol: pane.symbol,
            drawingId: hit.drawing.id,
            part: hit.part,
            handleId: hit.handleId || null,
            startCoord,
            orig: JSON.parse(JSON.stringify(hit.drawing))
          };
          updateCanvasPointerMode();
        }
      }
    } else if (state.drawing.selectedId) {
      state.drawing.selectedId = null;
      closeAllStylePopovers();
      updateSelectionToolbar();
      renderAllPaneDrawings();
    }
  }, true);

  // Drawing canvas events (active when a drawing tool is selected OR during drag)
  cv.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (state.drawing.tool === 'cursor') return;
    e.preventDefault();
    e.stopPropagation();
    setActivePane(pane.index);

    const { x, y } = getLocalXY(e);
    const raw = panePixelToCoord(pane, x, y);
    if (!raw) return;
    const pt = applyMagnet(pane, raw, x, y);
    const tool = state.drawing.tool;

    // 1-click tools: hray, vline, long, short
    if (tool === 'hray' || tool === 'vline' || tool === 'long' || tool === 'short') {
      pushDrawingUndo(pane.symbol);
      const obj = createDrawingObject(tool, pt, pt, pane);
      getDrawingsForSymbol(pane.symbol).push(obj);
      saveDrawingsToStorage();
      state.drawing.selectedId = obj.id;
      if (!state.drawing.stayInDraw) setDrawingTool('cursor');
      updateSelectionToolbar();
      renderAllPaneDrawings();
      return;
    }

    // Measure tool (2 clicks)
    if (tool === 'measure') {
      if (!state.drawing.measureDraft || state.drawing.measureDraft.done) {
        state.drawing.measureDraft = { paneIndex: pane.index, p1: pt, p2: pt, done: false };
      } else {
        state.drawing.measureDraft.p2 = pt;
        state.drawing.measureDraft.done = true;
        if (!state.drawing.stayInDraw) {
          state.drawing.tool = 'cursor';
          document.getElementById('dock-cursor')?.classList.add('active');
          document.querySelectorAll('[data-tool]').forEach(b => b.classList.remove('active'));
          updateCanvasPointerMode();
        }
      }
      renderAllPaneDrawings();
      return;
    }

    // 2-click tools: trendline, rect
    if (!state.drawing.activeDraft) {
      state.drawing.activeDraft = {
        paneIndex: pane.index,
        symbol: pane.symbol,
        tool,
        p1: pt,
        p2: pt
      };
      if (e.pointerType === 'touch') {
        showStepBanner(2, 2, `Tap end point for ${TOOL_LABELS[tool]}`);
      }
    } else {
      const draft = state.drawing.activeDraft;
      draft.p2 = pt;
      pushDrawingUndo(pane.symbol);
      const obj = createDrawingObject(draft.tool, draft.p1, draft.p2, pane);
      getDrawingsForSymbol(pane.symbol).push(obj);
      saveDrawingsToStorage();
      state.drawing.activeDraft = null;
      state.drawing.selectedId = obj.id;
      hideStepBanner();
      if (!state.drawing.stayInDraw) setDrawingTool('cursor');
      updateSelectionToolbar();
    }
    renderAllPaneDrawings();
  });

  window.addEventListener('pointermove', (e) => {
    // Active drag of existing drawing
    if (state.drawing.dragState && state.drawing.dragState.paneIndex === pane.index) {
      const ds = state.drawing.dragState;
      const { x, y } = getLocalXY(e);
      const raw = panePixelToCoord(pane, x, y);
      if (!raw) return;
      const list = getDrawingsForSymbol(ds.symbol);
      const d = list.find(item => item.id === ds.drawingId);
      if (!d) return;

      if (ds.part === 'handle') {
        const pt = applyMagnet(pane, raw, x, y);
        applyHandleDrag(d, ds.handleId, pt);
      } else {
        const dt = raw.time - ds.startCoord.time;
        const dp = raw.price - ds.startCoord.price;
        applyBodyDrag(d, ds.orig, dt, dp);
      }
      renderAllPaneDrawings();
      return;
    }

    // Live preview for 2-click drawing tools & measure tool
    if (state.drawing.activeDraft && state.drawing.activeDraft.paneIndex === pane.index) {
      const { x, y } = getLocalXY(e);
      const raw = panePixelToCoord(pane, x, y);
      if (!raw) return;
      state.drawing.activeDraft.p2 = applyMagnet(pane, raw, x, y);
      renderPaneDrawings(pane);
    } else if (state.drawing.measureDraft && !state.drawing.measureDraft.done && state.drawing.measureDraft.paneIndex === pane.index) {
      const { x, y } = getLocalXY(e);
      const raw = panePixelToCoord(pane, x, y);
      if (!raw) return;
      state.drawing.measureDraft.p2 = applyMagnet(pane, raw, x, y);
      renderPaneDrawings(pane);
    } else if (state.drawing.tool !== 'cursor' && state.activePane === pane.index) {
      const { x, y } = getLocalXY(e);
      const r = cv.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        const raw = panePixelToCoord(pane, x, y);
        if (raw) {
          state.drawing.hoverCoord = { paneIndex: pane.index, ...applyMagnet(pane, raw, x, y) };
          renderPaneDrawings(pane);
        }
      }
    }
  });

  window.addEventListener('pointerup', () => {
    if (state.drawing.dragState && state.drawing.dragState.paneIndex === pane.index) {
      state.drawing.dragState = null;
      saveDrawingsToStorage();
      updateCanvasPointerMode();
      renderAllPaneDrawings();
    }
  });
}

function handleChartSingleClick(pane, param) {
  if (state.drawing.measureDraft && state.drawing.measureDraft.done) {
    state.drawing.measureDraft = null;
    renderAllPaneDrawings();
  }
}

function applyHandleDrag(d, hid, pt) {
  if (d.type === 'trendline') {
    if (hid === 'p1') { d.p1 = { time: pt.time, price: pt.price }; }
    else if (hid === 'p2') { d.p2 = { time: pt.time, price: pt.price }; }
    if (Math.abs(d.p1.price - d.p2.price) > 1e-8) {
      d.isHorizontal = false;
      d.prevP2Price = null;
    }
    updateSelectionToolbar();
  } else if (d.type === 'hray' || d.type === 'vline') {
    d.p1 = { time: pt.time, price: pt.price };
  } else if (d.type === 'rect') {
    if (hid === 'p1') d.p1 = { time: pt.time, price: pt.price };
    else if (hid === 'p2') d.p2 = { time: pt.time, price: pt.price };
    else if (hid === 'p12') { d.p1.time = pt.time; d.p2.price = pt.price; }
    else if (hid === 'p21') { d.p2.time = pt.time; d.p1.price = pt.price; }
  } else if (d.type === 'long' || d.type === 'short') {
    const isLong = d.type === 'long';
    if (hid === 'entryL') {
      const diff = pt.price - d.entry;
      d.t1 = pt.time;
      d.entry = pt.price;
      d.tp += diff;
      d.sl += diff;
    } else if (hid === 'entryR') {
      d.t2 = Math.max(d.t1 + 60, pt.time);
    } else if (hid === 'tp') {
      d.tp = isLong ? Math.max(d.entry + 1e-6, pt.price) : Math.min(d.entry - 1e-6, pt.price);
    } else if (hid === 'sl') {
      d.sl = isLong ? Math.min(d.entry - 1e-6, pt.price) : Math.max(d.entry + 1e-6, pt.price);
    }
  }
}

function applyBodyDrag(d, orig, dt, dp) {
  if (d.type === 'trendline' || d.type === 'rect') {
    d.p1 = { time: Math.round(orig.p1.time + dt), price: orig.p1.price + dp };
    d.p2 = { time: Math.round(orig.p2.time + dt), price: orig.p2.price + dp };
    if (d.prevP2Price !== null && orig.prevP2Price !== null) d.prevP2Price = orig.prevP2Price + dp;
  } else if (d.type === 'hray' || d.type === 'vline') {
    d.p1 = { time: Math.round(orig.p1.time + dt), price: orig.p1.price + dp };
  } else if (d.type === 'long' || d.type === 'short') {
    d.t1 = Math.round(orig.t1 + dt);
    d.t2 = Math.round(orig.t2 + dt);
    d.entry = orig.entry + dp;
    d.tp = orig.tp + dp;
    d.sl = orig.sl + dp;
  }
}

/* =====================================================================
   CANVAS RENDERER (Pixel-Sharp 1px Hairline + Borderless Position Tool)
   ===================================================================== */
function renderAllPaneDrawings() {
  renderPaneDrawings(panes[0]);
  if (state.layout !== 'single') renderPaneDrawings(panes[1]);
}

function renderPaneDrawings(pane) {
  if (!pane) return;
  // Native Lightweight Charts ISeriesPrimitive: triggers LWC's own canvas paint
  // so drawings move 100% locked to candlesticks with zero lag!
  if (pane.drawingPrimitive) {
    if (pane.drawCanvas && pane.drawCanvas._hasDrawn) {
      const ctx = pane.drawCanvas.getContext('2d');
      ctx.clearRect(0, 0, pane.drawCanvas.width, pane.drawCanvas.height);
      pane.drawCanvas._hasDrawn = false;
    }
    pane.drawingPrimitive.requestUpdate();
    return;
  }

  // Fallback Canvas 2D overlay (when LightweightCharts CDN is unavailable)
  const cv = pane.drawCanvas;
  if (!cv) return;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (w < 10 || h < 10) return;
  resizeOverlayCanvas(cv, w, h);

  const dpr = window.devicePixelRatio || 1;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  cv._hasDrawn = true;

  const plotW = Math.max(10, w - 68);
  const plotH = Math.max(10, h - 26);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, plotW, plotH);
  ctx.clip();
  renderPaneDrawingsToContext(ctx, pane, plotW, plotH);
  ctx.restore();
}

function renderPaneDrawingsToContext(ctx, pane, plotW, plotH) {
  pane.lastPlotW = plotW;
  pane.lastPlotH = plotH;

  if (!state.drawing.hideAll) {
    const list = getDrawingsForSymbol(pane.symbol);
    for (const d of list) {
      drawSingleItem(ctx, pane, d, d.id === state.drawing.selectedId, plotW, plotH);
    }
  }

  // Active 2-click draft preview
  if (state.drawing.activeDraft && state.drawing.activeDraft.paneIndex === pane.index) {
    const dr = state.drawing.activeDraft;
    const temp = createDrawingObject(dr.tool, dr.p1, dr.p2, pane);
    if (temp) drawSingleItem(ctx, pane, temp, true, plotW, plotH);
  }

  // Magnet hover snap dot
  if (state.drawing.hoverCoord && state.drawing.hoverCoord.paneIndex === pane.index && state.drawing.hoverCoord.snapped && state.drawing.tool !== 'cursor') {
    const pt = paneCoordToPixel(pane, state.drawing.hoverCoord.time, state.drawing.hoverCoord.price);
    if (pt) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(41, 98, 255, 0.25)';
      ctx.fill();
      ctx.strokeStyle = '#2962ff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // Measure / Ruler overlay
  if (state.drawing.measureDraft && state.drawing.measureDraft.paneIndex === pane.index) {
    drawMeasureOverlay(ctx, pane, state.drawing.measureDraft, plotW, plotH);
  }
}

function drawAnchorHandle(ctx, x, y) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(x, y, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = state.theme === 'dark' ? '#242424' : '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#2962ff';
  ctx.stroke();
  ctx.restore();
}

function drawLabelText(ctx, d, x, y, align = 'left') {
  if (!d.text) return;
  ctx.save();
  const fs = d.fontSize || 12;
  ctx.font = `${d.italic ? 'italic ' : ''}${d.bold ? '700 ' : '500 '}${fs}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillStyle = d.textColor || d.color || getDefaultLineColor();
  ctx.textAlign = align;
  ctx.textBaseline = 'bottom';
  ctx.fillText(d.text, x, y);
  ctx.restore();
}

function drawSingleItem(ctx, pane, d, isSelected, plotW, plotH) {
  const alpha = (d.opacity ?? 100) / 100;
  const strokeCol = hexToRgba(d.color || getDefaultLineColor(), alpha);

  if (d.type === 'trendline') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    const b = paneCoordToPixel(pane, d.p2.time, d.p2.price);
    if (!a || !b) return;
    let ex = b.x, ey = b.y;
    if (d.extendRight && Math.abs(b.x - a.x) > 0.5) {
      const slope = (b.y - a.y) / (b.x - a.x);
      const tx = b.x >= a.x ? Math.max(plotW, b.x) : Math.min(0, b.x);
      ex = tx; ey = a.y + slope * (tx - a.x);
    }
    ctx.save();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = d.width || 1;
    applyDashStyle(ctx, d.style, d.width);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.restore();
    drawLabelText(ctx, d, (a.x + b.x) * 0.5, Math.min(a.y, b.y) - 6, 'center');
    if (isSelected) { drawAnchorHandle(ctx, a.x, a.y); drawAnchorHandle(ctx, b.x, b.y); }
    return;
  }

  if (d.type === 'hray') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    if (!a) return;
    if (a.x < plotW) {
      ctx.save();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = d.width || 1;
      applyDashStyle(ctx, d.style, d.width);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(plotW, a.y); ctx.stroke();
      ctx.restore();
      drawLabelText(ctx, d, Math.max(8, a.x + 8), a.y - 5, 'left');
    }
    if (isSelected && a.x >= -12 && a.x <= plotW + 12) drawAnchorHandle(ctx, a.x, a.y);
    return;
  }

  if (d.type === 'vline') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    if (!a) return;
    ctx.save();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = d.width || 1;
    applyDashStyle(ctx, d.style, d.width);
    ctx.beginPath(); ctx.moveTo(a.x, 0); ctx.lineTo(a.x, plotH); ctx.stroke();
    ctx.restore();
    drawLabelText(ctx, d, a.x + 6, 20, 'left');
    if (isSelected) drawAnchorHandle(ctx, a.x, plotH * 0.5);
    return;
  }

  if (d.type === 'rect') {
    const a = paneCoordToPixel(pane, d.p1.time, d.p1.price);
    const b = paneCoordToPixel(pane, d.p2.time, d.p2.price);
    if (!a || !b) return;
    const x1 = Math.min(a.x, b.x);
    const rawX2 = Math.max(a.x, b.x);
    const x2 = d.extendRight ? Math.max(plotW, rawX2) : rawX2;
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    ctx.save();
    ctx.fillStyle = hexToRgba(d.fillColor || d.color || '#5f2ca6', (d.fillOpacity ?? 16) / 100);
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = d.width || 1;
    applyDashStyle(ctx, d.style, d.width);
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    if (d.midline) {
      const midY = (y1 + y2) * 0.5;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1, midY); ctx.lineTo(x2, midY); ctx.stroke();
    }
    ctx.restore();
    drawLabelText(ctx, d, x1 + 6, y1 - 4, 'left');
    if (isSelected) {
      drawAnchorHandle(ctx, a.x, a.y);
      drawAnchorHandle(ctx, b.x, b.y);
      drawAnchorHandle(ctx, a.x, b.y);
      drawAnchorHandle(ctx, b.x, a.y);
    }
    return;
  }

  if (d.type === 'long' || d.type === 'short') {
    const eL = paneCoordToPixel(pane, d.t1, d.entry);
    const eR = paneCoordToPixel(pane, d.t2, d.entry);
    const tpPt = paneCoordToPixel(pane, d.t1, d.tp);
    const slPt = paneCoordToPixel(pane, d.t1, d.sl);
    if (!eL || !eR || !tpPt || !slPt) return;

    const x1 = Math.min(eL.x, eR.x);
    const x2 = Math.max(eL.x, eR.x);
    const bw = Math.max(8, x2 - x1);

    // Borderless translucent Profit & Stop zones (Exact TradingView Long/Short style)
    ctx.save();
    ctx.fillStyle = hexToRgba(d.profitColor || '#089981', (d.profitOpacity ?? 20) / 100);
    const tpTop = Math.min(eL.y, tpPt.y);
    ctx.fillRect(x1, tpTop, bw, Math.abs(tpPt.y - eL.y));

    ctx.fillStyle = hexToRgba(d.stopColor || '#f23645', (d.stopOpacity ?? 20) / 100);
    const slTop = Math.min(eL.y, slPt.y);
    ctx.fillRect(x1, slTop, bw, Math.abs(slPt.y - eL.y));

    // Clean Entry Line (1px default, no outer box border!)
    ctx.strokeStyle = hexToRgba(d.color || '#787B86', alpha);
    ctx.lineWidth = d.width || 1;
    applyDashStyle(ctx, d.style, d.width);
    ctx.beginPath(); ctx.moveTo(x1, eL.y); ctx.lineTo(x1 + bw, eL.y); ctx.stroke();
    ctx.restore();

    // Metric pills displayed ONLY when selected
    if (isSelected) {
      const risk = Math.abs(d.entry - d.sl);
      const reward = Math.abs(d.tp - d.entry);
      const rr = risk > 0 ? (reward / risk) : 0;
      const riskUsd = getCurrentRiskUsd();
      const profitUsd = riskUsd * rr;
      const f = (v) => formatPrice(v, pane.symbol, d.entry);
      const cx = x1 + bw * 0.5;

      drawPosPill(ctx, `Target: ${f(d.tp)} (+$${profitUsd.toFixed(0)})`, cx, tpPt.y + (d.type === 'long' ? -14 : 14), d.profitColor || '#089981');
      drawPosPill(ctx, `R:R ${rr.toFixed(2)}  |  Entry: ${f(d.entry)}`, cx, eL.y, '#434651');
      drawPosPill(ctx, `Stop: ${f(d.sl)} (-$${riskUsd.toFixed(0)})`, cx, slPt.y + (d.type === 'long' ? 14 : -14), d.stopColor || '#f23645');

      drawAnchorHandle(ctx, eL.x, eL.y);
      drawAnchorHandle(ctx, eR.x, eR.y);
      drawAnchorHandle(ctx, eL.x, tpPt.y);
      drawAnchorHandle(ctx, eL.x, slPt.y);
    }
  }
}

function drawPosPill(ctx, text, cx, cy, bgHex) {
  ctx.save();
  ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
  const tw = ctx.measureText(text).width;
  const pw = tw + 14;
  const ph = 20;
  const rx = cx - pw * 0.5;
  const ry = cy - ph * 0.5;
  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.roundRect(rx, ry, pw, ph, 4);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawMeasureOverlay(ctx, pane, m, plotW, plotH) {
  const a = paneCoordToPixel(pane, m.p1.time, m.p1.price);
  const b = paneCoordToPixel(pane, m.p2.time, m.p2.price);
  if (!a || !b) return;
  const up = m.p2.price >= m.p1.price;
  const col = up ? '#2962ff' : '#f23645';
  const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);

  ctx.save();
  ctx.fillStyle = hexToRgba(col, 0.16);
  ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
  ctx.strokeStyle = col;
  ctx.lineWidth = 1;
  ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

  // Center cross arrows
  const midX = (x1 + x2) * 0.5, midY = (y1 + y2) * 0.5;
  ctx.beginPath();
  ctx.moveTo(x1, midY); ctx.lineTo(x2, midY);
  ctx.moveTo(midX, y1); ctx.lineTo(midX, y2);
  ctx.stroke();

  const diffP = m.p2.price - m.p1.price;
  const pct = m.p1.price ? (diffP / m.p1.price) * 100 : 0;
  const tfSec = getPaneTfSec(pane);
  const barCnt = Math.round(Math.abs(m.p2.time - m.p1.time) / tfSec);
  const mins = Math.round(Math.abs(m.p2.time - m.p1.time) / 60);
  const durStr = mins >= 1440 ? `${(mins / 1440).toFixed(1)}d` : (mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`);
  const sign = diffP >= 0 ? '+' : '';
  const line1 = `${sign}${formatPrice(diffP, pane.symbol, m.p1.price)} (${sign}${pct.toFixed(2)}%)`;
  const line2 = `${barCnt} bars, ${durStr}`;

  ctx.font = '700 11px -apple-system, BlinkMacSystemFont, sans-serif';
  const bw = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 18;
  const bh = 36;
  const bx = Math.max(6, Math.min(plotW - bw - 6, midX - bw * 0.5));
  const by = up ? Math.max(6, y1 - bh - 6) : Math.min(plotH - bh - 6, y2 + 6);

  ctx.fillStyle = col;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 5); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(line1, bx + bw * 0.5, by + 14);
  ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(line2, bx + bw * 0.5, by + 28);
  ctx.restore();
}

/* =====================================================================
   SELECTED DRAWING STYLE TOOLBAR & POPOVERS
   ===================================================================== */
function getSelectedDrawing() {
  if (!state.drawing.selectedId) return null;
  const pane = getActivePane();
  const list = getDrawingsForSymbol(pane.symbol);
  let found = list.find(d => d.id === state.drawing.selectedId);
  if (!found && state.layout !== 'single') {
    const other = panes[pane.index === 0 ? 1 : 0];
    found = getDrawingsForSymbol(other.symbol).find(d => d.id === state.drawing.selectedId);
  }
  return found || null;
}

function updateSelectionToolbar() {
  const bar = document.getElementById('sel-bar');
  const d = getSelectedDrawing();
  if (!bar) return;
  if (!d) {
    bar.classList.remove('visible');
    closeAllStylePopovers();
    return;
  }
  bar.classList.add('visible');

  const isPos = d.type === 'long' || d.type === 'short';
  const isRect = d.type === 'rect';
  const isTL = d.type === 'trendline';

  document.getElementById('btn-tv-fill').style.display = isRect ? 'inline-flex' : 'none';
  document.getElementById('btn-tv-profit').style.display = isPos ? 'inline-flex' : 'none';
  document.getElementById('btn-tv-stop').style.display = isPos ? 'inline-flex' : 'none';
  document.getElementById('btn-tv-angle').style.display = isTL ? 'inline-flex' : 'none';
  document.getElementById('btn-sel-midline').style.display = isRect ? 'inline-flex' : 'none';
  document.getElementById('btn-sel-exec').style.display = isPos ? 'inline-flex' : 'none';

  document.getElementById('tv-color-bar').style.background = d.color || getDefaultLineColor();
  if (isRect) document.getElementById('tv-fill-bar').style.background = d.fillColor || d.color || '#5f2ca6';
  if (isPos) {
    document.getElementById('tv-profit-bar').style.background = d.profitColor || '#089981';
    document.getElementById('tv-stop-bar').style.background = d.stopColor || '#f23645';
  }
  document.getElementById('tv-text-bar').style.background = d.textColor || d.color || getDefaultLineColor();
  document.getElementById('tv-width-lbl').textContent = (d.width || 1) + 'px';
  document.getElementById('tv-style-lbl').textContent = d.style === 'dashed' ? '- -' : (d.style === 'dotted' ? '•••' : '—');
  document.getElementById('btn-tv-angle')?.classList.toggle('active', !!d.isHorizontal);
  document.getElementById('btn-sel-midline')?.classList.toggle('active', !!d.midline);

  const extBtn = document.getElementById('btn-tv-extend');
  if (extBtn) {
    extBtn.style.display = (isTL || isRect) ? 'inline-flex' : 'none';
    extBtn.textContent = `Extend Right: ${d.extendRight ? 'On' : 'Off'}`;
  }
  const lockBtn = document.getElementById('btn-tv-lock');
  if (lockBtn) lockBtn.textContent = `Lock Position: ${d.locked ? 'On' : 'Off'}`;
}

function closeAllStylePopovers() {
  ['pop-color', 'pop-width', 'pop-style', 'pop-text', 'pop-more'].forEach(id => {
    document.getElementById(id)?.classList.remove('open');
  });
}

function toggleStylePopover(popId) {
  const el = document.getElementById(popId);
  if (!el) return;
  const wasOpen = el.classList.contains('open');
  closeAllStylePopovers();
  if (!wasOpen) {
    el.classList.add('open');
    syncStylePopoverValues(popId);
  }
}

function syncStylePopoverValues(popId) {
  const d = getSelectedDrawing();
  if (!d) return;
  if (popId === 'pop-color') {
    const tgt = state.drawing.colorTarget;
    const col = tgt === 'fill' ? (d.fillColor || d.color) : (tgt === 'profit' ? d.profitColor : (tgt === 'stop' ? d.stopColor : d.color));
    const op = tgt === 'fill' ? (d.fillOpacity ?? 16) : (tgt === 'profit' ? (d.profitOpacity ?? 20) : (tgt === 'stop' ? (d.stopOpacity ?? 20) : (d.opacity ?? 100)));
    document.getElementById('tv-custom-color').value = col || '#383C4E';
    document.getElementById('tv-opacity-slider').value = op;
    document.getElementById('tv-opacity-val').textContent = op + '%';
    document.querySelectorAll('.tv-swatch').forEach(sw => {
      sw.classList.toggle('active', sw.dataset.col.toLowerCase() === String(col || '').toLowerCase());
    });
  } else if (popId === 'pop-width') {
    document.querySelectorAll('#tv-width-opts .tv-opt-btn').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.w) === (d.width || 1));
    });
  } else if (popId === 'pop-style') {
    document.querySelectorAll('#tv-style-opts .tv-opt-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.ls === (d.style || 'solid'));
    });
  } else if (popId === 'pop-text') {
    document.getElementById('tv-label-input').value = d.text || '';
    document.getElementById('tv-text-color').value = d.textColor || d.color || '#383C4E';
    document.getElementById('btn-tv-bold').classList.toggle('active', !!d.bold);
    document.getElementById('btn-tv-italic').classList.toggle('active', !!d.italic);
    document.querySelectorAll('#tv-fontsize-opts .tv-opt-btn').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.fs) === (d.fontSize || 12));
    });
  }
}

function initStylePopovers() {
  const grid = document.getElementById('tv-color-grid');
  if (grid) {
    grid.innerHTML = TV_SWATCHES.map(c => `<button class="tv-swatch" data-col="${c}" style="background:${c};"></button>`).join('');
    grid.addEventListener('click', (e) => {
      const btn = e.target.closest('.tv-swatch');
      if (!btn) return;
      applyColorToSelected(btn.dataset.col, null);
    });
  }

  document.getElementById('tv-custom-color')?.addEventListener('input', (e) => applyColorToSelected(e.target.value, null));
  document.getElementById('tv-opacity-slider')?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    document.getElementById('tv-opacity-val').textContent = val + '%';
    applyColorToSelected(null, val);
  });

  const openColorFor = (target) => {
    state.drawing.colorTarget = target;
    toggleStylePopover('pop-color');
  };
  document.getElementById('btn-tv-color')?.addEventListener('click', () => openColorFor('line'));
  document.getElementById('btn-tv-fill')?.addEventListener('click', () => openColorFor('fill'));
  document.getElementById('btn-tv-profit')?.addEventListener('click', () => openColorFor('profit'));
  document.getElementById('btn-tv-stop')?.addEventListener('click', () => openColorFor('stop'));
  document.getElementById('btn-tv-width')?.addEventListener('click', () => toggleStylePopover('pop-width'));
  document.getElementById('btn-tv-style')?.addEventListener('click', () => toggleStylePopover('pop-style'));
  document.getElementById('btn-tv-text')?.addEventListener('click', () => toggleStylePopover('pop-text'));
  document.getElementById('btn-tv-more')?.addEventListener('click', () => toggleStylePopover('pop-more'));

  document.getElementById('tv-width-opts')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-w]');
    const d = getSelectedDrawing();
    if (!b || !d) return;
    pushDrawingUndo(getActivePane().symbol);
    d.width = Number(b.dataset.w);
    saveDrawingsToStorage(); updateSelectionToolbar(); syncStylePopoverValues('pop-width'); renderAllPaneDrawings();
  });

  document.getElementById('tv-style-opts')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ls]');
    const d = getSelectedDrawing();
    if (!b || !d) return;
    pushDrawingUndo(getActivePane().symbol);
    d.style = b.dataset.ls;
    saveDrawingsToStorage(); updateSelectionToolbar(); syncStylePopoverValues('pop-style'); renderAllPaneDrawings();
  });

  document.getElementById('tv-label-input')?.addEventListener('input', (e) => {
    const d = getSelectedDrawing();
    if (!d) return;
    d.text = e.target.value;
    saveDrawingsToStorage(); renderAllPaneDrawings();
  });

  document.getElementById('tv-fontsize-opts')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fs]');
    const d = getSelectedDrawing();
    if (!b || !d) return;
    d.fontSize = Number(b.dataset.fs);
    saveDrawingsToStorage(); syncStylePopoverValues('pop-text'); renderAllPaneDrawings();
  });

  document.getElementById('btn-tv-bold')?.addEventListener('click', () => {
    const d = getSelectedDrawing(); if (!d) return;
    d.bold = !d.bold; saveDrawingsToStorage(); syncStylePopoverValues('pop-text'); renderAllPaneDrawings();
  });
  document.getElementById('btn-tv-italic')?.addEventListener('click', () => {
    const d = getSelectedDrawing(); if (!d) return;
    d.italic = !d.italic; saveDrawingsToStorage(); syncStylePopoverValues('pop-text'); renderAllPaneDrawings();
  });
  document.getElementById('tv-text-color')?.addEventListener('input', (e) => {
    const d = getSelectedDrawing(); if (!d) return;
    d.textColor = e.target.value; saveDrawingsToStorage(); updateSelectionToolbar(); renderAllPaneDrawings();
  });

  // Working Toggle / Untoggle Horizontal Straighten (0°) for Trend Line!
  document.getElementById('btn-tv-angle')?.addEventListener('click', () => {
    const d = getSelectedDrawing();
    if (!d || d.type !== 'trendline') return;
    pushDrawingUndo(getActivePane().symbol);
    if (!d.isHorizontal) {
      d.prevP2Price = d.p2.price;
      d.p2.price = d.p1.price;
      d.isHorizontal = true;
    } else {
      if (d.prevP2Price !== null && d.prevP2Price !== undefined) {
        d.p2.price = d.prevP2Price;
      }
      d.isHorizontal = false;
      d.prevP2Price = null;
    }
    saveDrawingsToStorage(); updateSelectionToolbar(); renderAllPaneDrawings();
  });

  document.getElementById('btn-sel-midline')?.addEventListener('click', () => {
    const d = getSelectedDrawing();
    if (!d || d.type !== 'rect') return;
    pushDrawingUndo(getActivePane().symbol);
    d.midline = !d.midline;
    saveDrawingsToStorage(); updateSelectionToolbar(); renderAllPaneDrawings();
  });

  document.getElementById('btn-sel-exec')?.addEventListener('click', () => {
    const d = getSelectedDrawing();
    if (!d) return;
    executeFromPositionDrawing(d);
  });

  document.getElementById('btn-sel-delete')?.addEventListener('click', deleteSelectedDrawing);

  document.getElementById('btn-tv-extend')?.addEventListener('click', () => {
    const d = getSelectedDrawing(); if (!d) return;
    pushDrawingUndo(getActivePane().symbol);
    d.extendRight = !d.extendRight;
    saveDrawingsToStorage(); updateSelectionToolbar(); renderAllPaneDrawings();
  });

  document.getElementById('btn-tv-lock')?.addEventListener('click', () => {
    const d = getSelectedDrawing(); if (!d) return;
    d.locked = !d.locked;
    saveDrawingsToStorage(); updateSelectionToolbar();
    showToast(d.locked ? 'Drawing locked' : 'Drawing unlocked');
  });

  document.getElementById('btn-tv-clone')?.addEventListener('click', () => {
    const d = getSelectedDrawing(); if (!d) return;
    const pane = getActivePane();
    pushDrawingUndo(pane.symbol);
    const clone = JSON.parse(JSON.stringify(d));
    clone.id = 'drw_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const dt = getPaneTfSec(pane) * 5;
    if (clone.p1) clone.p1.time += dt;
    if (clone.p2) clone.p2.time += dt;
    if (clone.t1 !== undefined) { clone.t1 += dt; clone.t2 += dt; }
    getDrawingsForSymbol(pane.symbol).push(clone);
    state.drawing.selectedId = clone.id;
    saveDrawingsToStorage(); updateSelectionToolbar(); closeAllStylePopovers(); renderAllPaneDrawings();
  });

  document.getElementById('btn-tv-close-sel')?.addEventListener('click', () => {
    state.drawing.selectedId = null;
    closeAllStylePopovers();
    updateSelectionToolbar();
    renderAllPaneDrawings();
  });
}

function applyColorToSelected(hex, opacity) {
  const d = getSelectedDrawing();
  if (!d) return;
  const tgt = state.drawing.colorTarget;
  if (tgt === 'fill') {
    if (hex) d.fillColor = hex;
    if (opacity !== null) d.fillOpacity = opacity;
  } else if (tgt === 'profit') {
    if (hex) d.profitColor = hex;
    if (opacity !== null) d.profitOpacity = opacity;
  } else if (tgt === 'stop') {
    if (hex) d.stopColor = hex;
    if (opacity !== null) d.stopOpacity = opacity;
  } else {
    if (hex) d.color = hex;
    if (opacity !== null) d.opacity = opacity;
  }
  saveDrawingsToStorage();
  updateSelectionToolbar();
  syncStylePopoverValues('pop-color');
  renderAllPaneDrawings();
}

function deleteSelectedDrawing() {
  const d = getSelectedDrawing();
  if (!d) return;
  for (const sym of Object.keys(state.drawing.itemsBySymbol)) {
    const arr = state.drawing.itemsBySymbol[sym];
    const idx = arr.findIndex(x => x.id === d.id);
    if (idx >= 0) {
      pushDrawingUndo(sym);
      arr.splice(idx, 1);
      break;
    }
  }
  state.drawing.selectedId = null;
  saveDrawingsToStorage();
  updateSelectionToolbar();
  renderAllPaneDrawings();
}

function clearDrawingsForActiveSymbol() {
  const sym = getActivePane().symbol;
  const arr = getDrawingsForSymbol(sym);
  if (!arr.length) return showToast(`No drawings on ${sym}`);
  pushDrawingUndo(sym);
  state.drawing.itemsBySymbol[sym] = [];
  state.drawing.selectedId = null;
  saveDrawingsToStorage();
  updateSelectionToolbar();
  renderAllPaneDrawings();
  showToast(`Removed all drawings on ${sym}`);
}
