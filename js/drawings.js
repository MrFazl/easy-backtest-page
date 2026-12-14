'use strict';

// =========================================================================
// Drawing Tools Engine (6 Screenshot Tools)
// =========================================================================
function pushUndo() {
  state.undoStack.push(JSON.stringify(state.drawings));
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack = [];
  updateUndoRedoButtons();
}
function updateUndoRedoButtons() {
  document.getElementById('btn-undo').disabled = state.undoStack.length === 0;
  document.getElementById('btn-redo').disabled = state.redoStack.length === 0;
}
function updateStepBanner() {
  const banner = document.getElementById('step-banner');
  if (!state.activeTool || !state.cursor) {
    banner.classList.remove('visible');
    return;
  }
  const { step, totalSteps } = state.cursor;
  document.getElementById('step-pill').textContent = `${step} of ${totalSteps}`;
  const msgs = totalSteps === 4
    ? ['', 'Move cursor to start point', 'Tap to set first point', 'Move cursor to next point', 'Tap to finish up']
    : ['', 'Move cursor to target point', 'Tap to place'];
  document.getElementById('step-text').textContent = msgs[step] || '';
  banner.classList.add('visible');
}

function setActiveTool(tool) {
  state.activeTool = state.activeTool === tool ? null : tool;
  state.pendingDraw = null;
  state.snapPoint = null;
  if (state.activeTool) {
    selectDrawing(null);
    const w = drawCanvas.clientWidth || 360;
    const h = drawCanvas.clientHeight || 480;
    const is2Pt = (state.activeTool === 'trendline' || state.activeTool === 'rect');
    state.cursor = { x: w * 0.48, y: h * 0.44, step: 1, totalSteps: is2Pt ? 4 : 2 };
  } else {
    state.cursor = null;
  }
  document.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === state.activeTool));
  updateStepBanner();
  updateBottomNavMode();
  updateCanvasPointerMode();
  renderDrawings();
}
function updateBottomNavMode() {
  const inDrawMode = Boolean(state.activeTool || state.selectedId);
  const chartNav = document.getElementById('nav-mode-chart');
  const drawNav = document.getElementById('nav-mode-draw');
  if (chartNav && drawNav) {
    chartNav.classList.toggle('hidden', inDrawMode);
    drawNav.classList.toggle('hidden', !inDrawMode);
  }
  if (!inDrawMode) {
    const magPop = document.getElementById('pop-magnet');
    if (magPop) magPop.classList.remove('open');
  } else {
    const labels = { trendline: 'Trend Line', long: 'Long Pos', short: 'Short Pos', hray: 'Horz Ray', rect: 'Rectangle', vline: 'Vert Line' };
    const selD = state.drawings.find(x => x.id === state.selectedId);
    const tKey = state.activeTool || (selD ? selD.type : '');
    const lblEl = document.getElementById('draw-mode-lbl');
    if (lblEl) lblEl.textContent = labels[tKey] || 'Done';
  }
}
function updateCanvasPointerMode() {
  drawCanvas.classList.toggle('interactive', Boolean(state.activeTool || state.selectedId));
}
function closePopovers() {
  state.activePopover = null;
  document.querySelectorAll('.tv-popover').forEach(p => p.classList.remove('open'));
  ['btn-tv-color', 'btn-tv-fill', 'btn-tv-profit', 'btn-tv-stop', 'btn-tv-text', 'btn-tv-width', 'btn-tv-style', 'btn-tv-more'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('active');
  });
}

function syncStyleBar(d) {
  if (!d) return;
  const isPos = (d.type === 'long' || d.type === 'short');
  const pCol = d.profitColor || '#089981';
  const sCol = d.stopColor || '#f23645';
  document.getElementById('tv-color-bar').style.background = d.color || '#383C4E';
  document.getElementById('tv-width-lbl').textContent = `${d.lineWidth || 1}px`;
  const ls = d.lineStyle || 'solid';
  document.getElementById('tv-style-lbl').textContent = ls === 'solid' ? '—' : (ls === 'dashed' ? '- -' : '···');
  const opPct = Math.round((d.opacity !== undefined ? d.opacity : 1) * 100);
  document.getElementById('tv-opacity-slider').value = opPct;
  document.getElementById('tv-opacity-val').textContent = opPct + '%';
  const activeCol = state.colorTarget === 'fill' ? (d.fillColor || d.color || '#383C4E')
    : state.colorTarget === 'profit' ? pCol
    : state.colorTarget === 'stop' ? sCol
    : (d.color || '#383C4E');
  document.getElementById('tv-custom-color').value = activeCol.startsWith('#') ? activeCol : '#383C4E';
  document.getElementById('tv-label-input').value = d.label || '';
  document.getElementById('btn-tv-angle').classList.toggle('active', Boolean(d.snapHorz));
  document.getElementById('btn-tv-angle').style.display = d.type === 'trendline' ? 'inline-flex' : 'none';
  document.getElementById('btn-tv-fill').style.display = d.type === 'rect' ? 'inline-flex' : 'none';
  document.getElementById('tv-fill-bar').style.background = d.fillColor || d.color || '#383C4E';
  document.getElementById('btn-tv-profit').style.display = isPos ? 'inline-flex' : 'none';
  document.getElementById('btn-tv-stop').style.display = isPos ? 'inline-flex' : 'none';
  document.getElementById('tv-profit-bar').style.background = pCol;
  document.getElementById('tv-stop-bar').style.background = sCol;
  document.getElementById('btn-tv-width').style.display = isPos ? 'none' : 'inline-flex';
  document.getElementById('btn-tv-style').style.display = isPos ? 'none' : 'inline-flex';
  document.getElementById('btn-tv-bold').classList.toggle('active', d.bold !== false);
  document.getElementById('btn-tv-italic').classList.toggle('active', Boolean(d.italic));
  document.getElementById('tv-text-color').value = (d.textColor && d.textColor.startsWith('#')) ? d.textColor : (d.color && d.color.startsWith('#') ? d.color : '#383C4E');
  document.getElementById('btn-sel-midline').style.display = d.type === 'rect' ? 'inline-block' : 'none';
  document.getElementById('btn-sel-exec').style.display = isPos ? 'inline-block' : 'none';
  document.getElementById('btn-tv-extend').style.display = d.type === 'trendline' ? 'inline-flex' : 'none';
  document.getElementById('btn-tv-extend').textContent = 'Extend Right: ' + (d.extendRight ? 'On' : 'Off');
  document.getElementById('btn-tv-lock').textContent = 'Lock Position: ' + (d.locked ? 'On' : 'Off');
  document.querySelectorAll('#tv-width-opts .tv-opt-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.w) === (d.lineWidth || 1)));
  document.querySelectorAll('#tv-style-opts .tv-opt-btn').forEach(b => b.classList.toggle('active', b.dataset.ls === ls));
  document.querySelectorAll('#tv-fontsize-opts .tv-opt-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.fs) === (d.fontSize || 12)));
  document.querySelectorAll('#tv-color-grid .tv-swatch').forEach(sw => sw.classList.toggle('active', sw.dataset.c.toLowerCase() === activeCol.toLowerCase()));
}

function selectDrawing(id) {
  state.selectedId = id;
  closePopovers();
  const bar = document.getElementById('sel-bar');
  const d = state.drawings.find(x => x.id === id);
  if (!d) { bar.classList.remove('visible'); updateBottomNavMode(); updateCanvasPointerMode(); renderDrawings(); return; }
  bar.classList.add('visible');
  syncStyleBar(d);
  updateBottomNavMode();
  updateCanvasPointerMode();
  renderDrawings();
}

function getDrawingHandles(d) {
  if (d.type === 'trendline') return [{ key: 'p1', x: timeToX(d.t1), y: priceToY(d.p1) }, { key: 'p2', x: timeToX(d.t2), y: priceToY(d.p2) }];
  if (d.type === 'hray') return [{ key: 'p1', x: timeToX(d.t1), y: priceToY(d.p1) }];
  if (d.type === 'vline') return [{ key: 'p1', x: timeToX(d.t1), y: drawCanvas.clientHeight * 0.5 }];
  if (d.type === 'rect') {
    const x1 = timeToX(d.t1), y1 = priceToY(d.p1), x2 = timeToX(d.t2), y2 = priceToY(d.p2);
    const xm = (x1 !== null && x2 !== null) ? (x1 + x2) / 2 : null;
    const ym = (y1 !== null && y2 !== null) ? (y1 + y2) / 2 : null;
    return [
      { key: 'p1', x: x1, y: y1 }, { key: 'p2', x: x2, y: y2 },
      { key: 'p3', x: x2, y: y1 }, { key: 'p4', x: x1, y: y2 },
      { key: 'top', x: xm, y: y1, sq: true }, { key: 'bot', x: xm, y: y2, sq: true },
      { key: 'left', x: x1, y: ym, sq: true }, { key: 'right', x: x2, y: ym, sq: true }
    ];
  }
  if (d.type === 'long' || d.type === 'short') {
    const x1 = timeToX(d.t1), x2 = timeToX(d.t2);
    const xm = (x1 !== null && x2 !== null) ? (x1 + x2) / 2 : x1;
    return [
      { key: 'entry', x: x1, y: priceToY(d.entry) }, { key: 'tp', x: xm, y: priceToY(d.tp) },
      { key: 'sl', x: xm, y: priceToY(d.sl) }, { key: 'right', x: x2, y: priceToY(d.entry), sq: true }
    ];
  }
  return [];
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestDrawings(x, y) {
  const R = 18;
  if (state.selectedId) {
    const sel = state.drawings.find(d => d.id === state.selectedId);
    if (sel) {
      for (const h of getDrawingHandles(sel)) {
        if (h.x !== null && h.y !== null && Math.hypot(x - h.x, y - h.y) <= R) return { drawing: sel, handle: h.key };
      }
    }
  }
  for (let i = state.drawings.length - 1; i >= 0; i--) {
    const d = state.drawings[i];
    if (d.type === 'trendline') {
      const x1 = timeToX(d.t1), y1 = priceToY(d.p1), x2 = timeToX(d.t2), y2 = priceToY(d.p2);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null && distToSegment(x, y, x1, y1, x2, y2) <= R) return { drawing: d, handle: 'move' };
    } else if (d.type === 'hray') {
      const x1 = timeToX(d.t1), y1 = priceToY(d.p1);
      if (x1 !== null && y1 !== null && x >= x1 - R && Math.abs(y - y1) <= R) return { drawing: d, handle: 'move' };
    } else if (d.type === 'vline') {
      const x1 = timeToX(d.t1);
      if (x1 !== null && Math.abs(x - x1) <= R) return { drawing: d, handle: 'move' };
    } else if (d.type === 'rect') {
      const x1 = timeToX(d.t1), y1 = priceToY(d.p1), x2 = timeToX(d.t2), y2 = priceToY(d.p2);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (x >= Math.min(x1, x2) - 6 && x <= Math.max(x1, x2) + 6 && y >= Math.min(y1, y2) - 6 && y <= Math.max(y1, y2) + 6) return { drawing: d, handle: 'move' };
      }
    } else if (d.type === 'long' || d.type === 'short') {
      const x1 = timeToX(d.t1), x2 = timeToX(d.t2), yTp = priceToY(d.tp), ySl = priceToY(d.sl);
      if (x1 !== null && x2 !== null && yTp !== null && ySl !== null) {
        if (x >= Math.min(x1, x2) - 6 && x <= Math.max(x1, x2) + 6 && y >= Math.min(yTp, ySl) - 6 && y <= Math.max(yTp, ySl) + 6) return { drawing: d, handle: 'move' };
      }
    }
  }
  return null;
}

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return `rgba(95,44,166,${alpha})`;
  return `rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},${alpha})`;
}

function drawHandle(x, y) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#2962ff';
  ctx.stroke();
  ctx.restore();
}

function drawSquareHandle(x, y) {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.strokeStyle = '#2962ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - 5, y - 5, 10, 10, 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawAxisHighlights(d, w, h) {
  const plotW = w - 64, plotH = h - 26;
  const prices = [];
  const times = [];
  if (d.type === 'trendline' || d.type === 'rect') {
    prices.push(d.p1, d.p2); times.push(d.t1, d.t2);
  } else if (d.type === 'hray') {
    prices.push(d.p1); times.push(d.t1);
  } else if (d.type === 'vline') {
    times.push(d.t1);
  } else if (d.type === 'long' || d.type === 'short') {
    prices.push(d.tp, d.entry, d.sl); times.push(d.t1, d.t2);
  }
  ctx.save();
  const ys = prices.map(p => ({ p, y: priceToY(p) })).filter(o => o.y !== null);
  if (ys.length >= 2) {
    const minY = Math.min(...ys.map(o => o.y)), maxY = Math.max(...ys.map(o => o.y));
    ctx.fillStyle = 'rgba(41, 98, 255, 0.16)';
    ctx.fillRect(plotW, minY, 64, Math.max(2, maxY - minY));
  }
  ctx.font = '700 10.5px -apple-system, sans-serif';
  for (const o of ys) {
    const lbl = formatPrice(o.p);
    const tw = ctx.measureText(lbl).width + 10;
    ctx.fillStyle = '#2962ff';
    ctx.beginPath(); ctx.roundRect(w - tw - 2, o.y - 9, tw, 18, 3); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText(lbl, w - tw + 3, o.y + 3.5);
  }
  const xs = times.map(t => ({ t, x: timeToX(t) })).filter(o => o.x !== null);
  if (xs.length >= 2) {
    const minX = Math.min(...xs.map(o => o.x)), maxX = Math.max(...xs.map(o => o.x));
    ctx.fillStyle = 'rgba(41, 98, 255, 0.16)';
    ctx.fillRect(minX, plotH, Math.max(2, maxX - minX), 26);
  }
  ctx.font = '600 10px -apple-system, sans-serif';
  for (const o of xs) {
    const lbl = formatEST(o.t);
    const tw = ctx.measureText(lbl).width + 12;
    const tx = Math.max(4, Math.min(plotW - tw - 4, o.x - tw / 2));
    ctx.fillStyle = '#2962ff';
    ctx.beginPath(); ctx.roundRect(tx, plotH + 3, tw, 19, 3); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText(lbl, tx + 6, plotH + 15.5);
  }
  ctx.restore();
}

function drawCutHover(x) {
  renderDrawings();
  if (x === null) return;
  ctx.save();
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, drawCanvas.clientHeight);
  ctx.stroke();
  ctx.restore();
}

function lineDashOf(style) {
  if (style === 'dashed') return [6, 4];
  if (style === 'dotted') return [2, 3];
  return [];
}

function renderDrawings() {
  const w = drawCanvas.clientWidth, h = drawCanvas.clientHeight;
  ctx.clearRect(0, 0, w, h);
  if (state.replayActive) {
    ctx.save();
    ctx.font = '700 13px -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(41, 98, 255, 0.22)';
    ctx.fillText('« Replay', 14, h - 40);
    ctx.restore();
  }
  if (!state.displayedCandles.length) return;
  const list = state.drawingsHidden
    ? (state.pendingDraw ? [state.pendingDraw] : [])
    : (state.pendingDraw ? [...state.drawings, state.pendingDraw] : state.drawings);

  for (const d of list) {
    const isSel = d.id === state.selectedId;
    const col = d.color || '#383C4E';
    const op = d.opacity !== undefined ? d.opacity : 1;
    const lw = d.lineWidth || 1;
    const dash = lineDashOf(d.lineStyle || 'solid');
    const fs = d.fontSize || 12;

    if (d.type === 'trendline') {
      const x1 = timeToX(d.t1), y1 = priceToY(d.p1), x2 = timeToX(d.t2), y2 = priceToY(d.p2);
      if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
      ctx.save();
      ctx.strokeStyle = hexToRgba(col, op);
      ctx.lineWidth = lw;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      if (d.extendRight && x2 !== x1) {
        const slope = (y2 - y1) / (x2 - x1);
        const extX = x2 > x1 ? w - 64 : 0;
        ctx.lineTo(extX, y1 + slope * (extX - x1));
      } else {
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (d.showAngle) {
        const deg = Math.round(-Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI);
        const diff = d.p2 - d.p1;
        const info = `${deg}°  (${diff >= 0 ? '+' : ''}${formatPrice(diff)})`;
        ctx.font = `600 11px -apple-system, sans-serif`;
        ctx.fillStyle = col;
        ctx.fillText(info, (x1 + x2) / 2 + 6, (y1 + y2) / 2 + 14);
      }
      if (d.label) {
        ctx.font = `700 ${fs}px -apple-system, sans-serif`;
        ctx.fillStyle = hexToRgba(col, Math.max(0.75, op));
        ctx.textAlign = 'center';
        ctx.fillText(d.label, (x1 + x2) / 2, (y1 + y2) / 2 - 7);
        ctx.textAlign = 'left';
      }
      ctx.restore();
      if (isSel) { drawHandle(x1, y1); drawHandle(x2, y2); }
    } else if (d.type === 'hray') {
      const x1 = timeToX(d.t1), y1 = priceToY(d.p1);
      if (x1 === null || y1 === null) continue;
      ctx.save();
      ctx.strokeStyle = hexToRgba(col, op);
      ctx.lineWidth = lw;
      ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(w - 64, y1); ctx.stroke();
      ctx.setLineDash([]);
      if (d.label) {
        ctx.font = `700 ${fs}px -apple-system, sans-serif`;
        ctx.fillStyle = col;
        ctx.fillText(d.label, x1 + 8, y1 - 6);
      }
      const label = formatPrice(d.p1);
      ctx.font = '600 10.5px -apple-system, sans-serif';
      const tw = ctx.measureText(label).width + 10;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.roundRect(w - tw - 2, y1 - 9, tw, 18, 3); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillText(label, w - tw + 3, y1 + 3.5);
      ctx.restore();
      if (isSel) drawHandle(x1, y1);
    } else if (d.type === 'vline') {
      const x1 = timeToX(d.t1);
      if (x1 === null) continue;
      ctx.save();
      ctx.strokeStyle = hexToRgba(col, op);
      ctx.lineWidth = lw;
      ctx.setLineDash(dash.length ? dash : [4, 4]);
      ctx.beginPath(); ctx.moveTo(x1, 0); ctx.lineTo(x1, h - 26); ctx.stroke();
      ctx.setLineDash([]);
      if (d.label) {
        ctx.font = `700 ${fs}px -apple-system, sans-serif`;
        ctx.fillStyle = col;
        ctx.fillText(d.label, x1 + 6, 20);
      }
      ctx.restore();
      if (isSel) drawHandle(x1, h * 0.5);
    } else if (d.type === 'rect') {
      const x1 = timeToX(d.t1), y1 = priceToY(d.p1), x2 = timeToX(d.t2), y2 = priceToY(d.p2);
      if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
      const rx = Math.min(x1, x2), ry = Math.min(y1, y2), rw = Math.abs(x2 - x1), rh = Math.abs(y2 - y1);
      ctx.save();
      const fillCol = d.fillColor || col;
      ctx.fillStyle = hexToRgba(fillCol, Math.min(0.85, op * 0.35));
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = hexToRgba(col, Math.max(0.35, op));
      ctx.lineWidth = lw;
      ctx.setLineDash(dash);
      ctx.strokeRect(rx, ry, rw, rh);
      if (d.midline !== false) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = hexToRgba(col, 0.7);
        ctx.beginPath(); ctx.moveTo(rx, ry + rh / 2); ctx.lineTo(rx + rw, ry + rh / 2); ctx.stroke();
      }
      ctx.setLineDash([]);
      if (d.label) {
        ctx.font = `${d.italic ? 'italic ' : ''}${d.bold === false ? '500' : '700'} ${fs}px -apple-system, sans-serif`;
        ctx.fillStyle = d.textColor || col;
        ctx.textAlign = 'center';
        ctx.fillText(d.label, rx + rw / 2, ry + rh / 2 - 4);
        ctx.textAlign = 'left';
      }
      ctx.restore();
      if (isSel) {
        drawHandle(x1, y1); drawHandle(x2, y2); drawHandle(x2, y1); drawHandle(x1, y2);
        drawSquareHandle((x1 + x2) / 2, y1); drawSquareHandle((x1 + x2) / 2, y2);
        drawSquareHandle(x1, (y1 + y2) / 2); drawSquareHandle(x2, (y1 + y2) / 2);
      }
    } else if (d.type === 'long' || d.type === 'short') {
      const x1 = timeToX(d.t1), x2 = timeToX(d.t2), yE = priceToY(d.entry), yTp = priceToY(d.tp), ySl = priceToY(d.sl);
      if (x1 === null || x2 === null || yE === null || yTp === null || ySl === null) continue;
      const rx = Math.min(x1, x2), rw = Math.max(24, Math.abs(x2 - x1));
      const riskDist = Math.abs(d.entry - d.sl), rr = riskDist > 0 ? Math.abs(d.tp - d.entry) / riskDist : 0;
      const pCol = d.profitColor || '#089981';
      const sCol = d.stopColor || '#f23645';
      const fillOp = Math.max(0.08, Math.min(0.65, op));
      ctx.save();
      // TradingView-style clean borderless Profit & Stop zones + Entry line
      ctx.fillStyle = hexToRgba(pCol, fillOp);
      ctx.fillRect(rx, Math.min(yE, yTp), rw, Math.abs(yTp - yE));
      ctx.fillStyle = hexToRgba(sCol, fillOp);
      ctx.fillRect(rx, Math.min(yE, ySl), rw, Math.abs(ySl - yE));
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(rx, yE); ctx.lineTo(rx + rw, yE); ctx.stroke();
      // Show TradingView Target / R:R / Stop metric labels ONLY when selected
      if (isSel) {
        const riskAmt = state.balance * (state.riskPct / 100);
        const rewDist = Math.abs(d.tp - d.entry);
        const tpPct = d.entry ? ((rewDist / d.entry) * 100).toFixed(2) : '0.00';
        const slPct = d.entry ? ((riskDist / d.entry) * 100).toFixed(2) : '0.00';
        const xm = rx + rw / 2;
        ctx.font = '600 10.5px -apple-system, sans-serif';
        const tpTxt = `Target: ${formatPrice(d.tp)} (${tpPct}%)  +$${(riskAmt * rr).toFixed(0)}`;
        const tpW = ctx.measureText(tpTxt).width + 12;
        const tpY = yTp < yE ? yTp - 22 : yTp + 4;
        ctx.fillStyle = pCol;
        ctx.beginPath(); ctx.roundRect(xm - tpW / 2, tpY, tpW, 18, 4); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillText(tpTxt, xm - tpW / 2 + 6, tpY + 12.5);
        const rrTxt = `Risk/Reward: ${rr.toFixed(2)}`;
        const rrW = ctx.measureText(rrTxt).width + 12;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.roundRect(xm - rrW / 2, yE - 9, rrW, 18, 4); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillText(rrTxt, xm - rrW / 2 + 6, yE + 3.5);
        const slTxt = `Stop: ${formatPrice(d.sl)} (${slPct}%)  -$${riskAmt.toFixed(0)}`;
        const slW = ctx.measureText(slTxt).width + 12;
        const slY = ySl > yE ? ySl + 4 : ySl - 22;
        ctx.fillStyle = sCol;
        ctx.beginPath(); ctx.roundRect(xm - slW / 2, slY, slW, 18, 4); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillText(slTxt, xm - slW / 2 + 6, slY + 12.5);
      }
      if (d.label) {
        ctx.font = `${d.italic ? 'italic ' : ''}${d.bold !== false ? '700' : '400'} ${fs}px -apple-system, sans-serif`;
        ctx.fillStyle = d.textColor || col;
        ctx.fillText(d.label, rx + 6, Math.min(yE, yTp, ySl) - 5);
      }
      ctx.restore();
      if (isSel) { const xm = rx + rw / 2; drawHandle(x1, yE); drawHandle(xm, yTp); drawHandle(xm, ySl); drawSquareHandle(x2, yE); }
    }
  }
  if (state.selectedId) {
    const selD = state.drawings.find(x => x.id === state.selectedId);
    if (selD) drawAxisHighlights(selD, w, h);
  }
  if (state.activeTool && state.cursor) {
    const rawT = xToTime(state.cursor.x), rawP = yToPrice(state.cursor.y);
    let cx = state.cursor.x, cy = state.cursor.y, dispP = rawP, dispT = rawT;
    if (rawT !== null && rawP !== null) {
      const sn = snapToOHLC(rawT, rawP, state.cursor.y);
      if (sn.snapped) {
        const sx = timeToX(sn.t), sy = priceToY(sn.p);
        if (sx !== null && sy !== null) { cx = sx; cy = sy; dispP = sn.p; dispT = sn.t; }
      }
    }
    const plotW = w - 64;
    const plotH = h - 26;
    ctx.save();
    ctx.strokeStyle = 'rgba(41, 98, 255, 0.65)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, plotH); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(plotW, cy); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#2962ff'; ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke();
    if (dispP !== null) {
      const pLbl = formatPrice(dispP);
      ctx.font = '700 11px -apple-system, sans-serif';
      const tw = ctx.measureText(pLbl).width + 12;
      ctx.fillStyle = '#131722';
      ctx.beginPath(); ctx.roundRect(w - tw - 2, cy - 10, tw, 20, 3); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pLbl, w - tw + 4, cy + 4);
    }
    if (dispT !== null) {
      const tLbl = formatEST(dispT);
      ctx.font = '600 10.5px -apple-system, sans-serif';
      const tw = ctx.measureText(tLbl).width + 14;
      const tx = Math.max(4, Math.min(plotW - tw - 4, cx - tw / 2));
      ctx.fillStyle = '#131722';
      ctx.beginPath(); ctx.roundRect(tx, plotH + 2, tw, 20, 3); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tLbl, tx + 7, plotH + 15);
    }
    ctx.restore();
    if (state.pendingDraw) {
      const px1 = timeToX(state.pendingDraw.t1), py1 = priceToY(state.pendingDraw.p1);
      if (px1 !== null && py1 !== null) drawHandle(px1, py1);
    }
  }
  if (state.snapPoint && !state.activeTool) {
    const sx = timeToX(state.snapPoint.t), sy = priceToY(state.snapPoint.p);
    if (sx !== null && sy !== null) {
      ctx.save();
      ctx.beginPath(); ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(41, 98, 255, 0.25)'; ctx.fill();
      ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#2962ff'; ctx.fill();
      ctx.restore();
    }
  }
}

function getCanvasCoords(e) {
  const rect = drawCanvas.getBoundingClientRect();
  const t = e.touches ? e.touches[0] : e;
  return { x: t.clientX - rect.left, y: t.clientY - rect.top };
}

function commitCursorPoint(cx, cy) {
  const rawT = xToTime(cx), rawP = yToPrice(cy);
  if (rawT === null || rawP === null) return;
  const sn = snapToOHLC(rawT, rawP, cy);
  const t = sn.t, p = sn.p;
  const tool = state.activeTool;
  const def = state.toolDefaults[tool] || {};

  if (tool === 'hray' || tool === 'vline') {
    pushUndo();
    const d = { id: 'dr-' + Date.now(), type: tool, t1: t, p1: p, color: def.color || '#383C4E', opacity: def.opacity ?? 1, lineWidth: def.lineWidth || 1, lineStyle: def.lineStyle || (tool === 'vline' ? 'dashed' : 'solid'), fontSize: def.fontSize || 12, label: '' };
    state.drawings.push(d);
    if (state.stayInDrawMode) { state.cursor.step = 1; updateStepBanner(); renderDrawings(); }
    else { setActiveTool(null); selectDrawing(d.id); }
    return;
  }
  if (tool === 'long' || tool === 'short') {
    pushUndo();
    const recent = state.displayedCandles.slice(-20); let atr = 0; for (const b of recent) atr += (b.high - b.low);
    atr = (atr / Math.max(1, recent.length)) || (p * 0.0015);
    const d = {
      id: 'dr-' + Date.now(), type: tool, t1: t, t2: t + state.activeTfSec * 14,
      entry: p, sl: tool === 'long' ? p - atr * 1.5 : p + atr * 1.5, tp: tool === 'long' ? p + atr * 3.0 : p - atr * 3.0,
      color: def.color || '#383C4E', profitColor: def.profitColor || '#089981', stopColor: def.stopColor || '#f23645',
      opacity: def.opacity ?? 0.22, lineWidth: def.lineWidth || 1, fontSize: def.fontSize || 12, label: ''
    };
    state.drawings.push(d);
    if (state.stayInDrawMode) { state.cursor.step = 1; updateStepBanner(); renderDrawings(); }
    else { setActiveTool(null); selectDrawing(d.id); }
    showToast('Drag handles to adjust SL/TP, or tap Execute Trade'); return;
  }
  if (!state.pendingDraw) {
    state.pendingDraw = {
      id: 'dr-' + Date.now(), type: tool, t1: t, p1: p, t2: t, p2: p,
      color: def.color || '#383C4E', opacity: def.opacity ?? 1, lineWidth: def.lineWidth || 1,
      lineStyle: def.lineStyle || 'solid', extendRight: Boolean(def.extendRight),
      snapHorz: false, midline: def.midline !== false, fontSize: def.fontSize || 12, label: ''
    };
    if (state.cursor) { state.cursor.step = 3; updateStepBanner(); }
    renderDrawings();
  } else {
    pushUndo();
    state.pendingDraw.t2 = t;
    state.pendingDraw.p2 = state.pendingDraw.snapHorz ? state.pendingDraw.p1 : p;
    const finished = state.pendingDraw;
    state.pendingDraw = null;
    state.drawings.push(finished);
    if (state.stayInDrawMode) { state.cursor.step = 1; updateStepBanner(); renderDrawings(); }
    else { setActiveTool(null); selectDrawing(finished.id); }
  }
}

function onCanvasDown(e) {
  const { x, y } = getCanvasCoords(e);
  if (state.activeTool && state.cursor) {
    e.preventDefault();
    state.cursorDrag = {
      startX: x, startY: y,
      origCX: state.cursor.x, origCY: state.cursor.y,
      moved: false
    };
    return;
  }
  if (state.selectedId) {
    const hit = hitTestDrawings(x, y);
    const rawT = xToTime(x), rawP = yToPrice(y);
    if (hit && hit.drawing.id === state.selectedId && rawT !== null && rawP !== null) {
      if (hit.drawing.locked) { showToast('Drawing is locked'); return; }
      e.preventDefault(); pushUndo();
      state.dragState = { drawing: hit.drawing, handle: hit.handle, startT: rawT, startP: rawP, orig: JSON.parse(JSON.stringify(hit.drawing)) };
    } else if (hit) selectDrawing(hit.drawing.id);
    else selectDrawing(null);
  }
}

function onCanvasMove(e) {
  if (state.activeTool && state.cursor && state.cursorDrag) {
    e.preventDefault();
    const { x, y } = getCanvasCoords(e);
    const dx = x - state.cursorDrag.startX, dy = y - state.cursorDrag.startY;
    if (Math.hypot(dx, dy) > 4) state.cursorDrag.moved = true;
    if (state.cursorDrag.moved) {
      const w = drawCanvas.clientWidth - 68, h = drawCanvas.clientHeight - 30;
      state.cursor.x = Math.max(6, Math.min(w, state.cursorDrag.origCX + dx));
      state.cursor.y = Math.max(6, Math.min(h, state.cursorDrag.origCY + dy));
      if (state.cursor.step === 1) { state.cursor.step = 2; updateStepBanner(); }
      else if (state.cursor.step === 3) { state.cursor.step = 4; updateStepBanner(); }
      if (state.pendingDraw) {
        const rawT = xToTime(state.cursor.x), rawP = yToPrice(state.cursor.y);
        if (rawT !== null && rawP !== null) {
          const sn = snapToOHLC(rawT, rawP, state.cursor.y);
          state.pendingDraw.t2 = sn.t;
          state.pendingDraw.p2 = state.pendingDraw.snapHorz ? state.pendingDraw.p1 : sn.p;
        }
      }
      renderDrawings();
    }
    return;
  }
  if (!state.dragState) return;
  e.preventDefault();
  const { x, y } = getCanvasCoords(e);
  const rawT = xToTime(x), rawP = yToPrice(y);
  if (rawT === null || rawP === null) return;
  const sn = (state.dragState.handle !== 'move') ? snapToOHLC(rawT, rawP, y) : { t: rawT, p: rawP, snapped: false };
  const t = sn.t, p = sn.p;
  state.snapPoint = sn.snapped ? { t, p } : null;
  const { drawing: d, handle, startT, startP, orig } = state.dragState;
  const dt = t - startT, dp = p - startP;
  if (handle === 'move') {
    if (d.t1 !== undefined) d.t1 = orig.t1 + dt;
    if (d.t2 !== undefined) d.t2 = orig.t2 + dt;
    if (d.p1 !== undefined) d.p1 = orig.p1 + dp;
    if (d.p2 !== undefined) d.p2 = orig.p2 + dp;
    if (d.entry !== undefined) { d.entry = orig.entry + dp; d.sl = orig.sl + dp; d.tp = orig.tp + dp; }
  } else if (d.type === 'trendline' || d.type === 'rect') {
    if (handle === 'p1') { d.t1 = t; d.p1 = p; if (d.type === 'trendline' && d.snapHorz) d.p2 = p; }
    else if (handle === 'p2') { d.t2 = t; d.p2 = (d.type === 'trendline' && d.snapHorz) ? d.p1 : p; }
    else if (handle === 'p3') { d.t2 = t; d.p1 = p; } else if (handle === 'p4') { d.t1 = t; d.p2 = p; }
    else if (handle === 'top') { d.p1 = p; } else if (handle === 'bot') { d.p2 = p; }
    else if (handle === 'left') { d.t1 = t; } else if (handle === 'right') { d.t2 = t; }
  } else if (d.type === 'hray') { d.t1 = t; d.p1 = p; }
  else if (d.type === 'vline') { d.t1 = t; }
  else if (d.type === 'long' || d.type === 'short') {
    if (handle === 'entry') { d.t1 = t; d.entry = p; }
    else if (handle === 'tp') { d.tp = p; }
    else if (handle === 'sl') { d.sl = p; }
    else if (handle === 'right') { d.t2 = Math.max(d.t1 + state.activeTfSec, t); }
  }
  renderDrawings();
}

function onCanvasUp() {
  if (state.activeTool && state.cursor && state.cursorDrag) {
    const wasTap = !state.cursorDrag.moved;
    const tapX = state.cursorDrag.startX, tapY = state.cursorDrag.startY;
    state.cursorDrag = null;
    if (wasTap) {
      if (state.cursor.step === 1 || state.cursor.step === 3) {
        state.cursor.x = tapX; state.cursor.y = tapY;
      }
      commitCursorPoint(state.cursor.x, state.cursor.y);
    }
    return;
  }
  state.dragState = null; state.snapPoint = null; renderDrawings();
}

drawCanvas.addEventListener('mousedown', onCanvasDown);
window.addEventListener('mousemove', onCanvasMove);
window.addEventListener('mouseup', onCanvasUp);
drawCanvas.addEventListener('touchstart', onCanvasDown, { passive: false });
window.addEventListener('touchmove', onCanvasMove, { passive: false });
window.addEventListener('touchend', onCanvasUp);
