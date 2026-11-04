import {
  GRID, CORNER, VIEW, rotatedGridSize, cornerCellToXY,
  cornerDepth, cornerPolygons, resolvePlane,
} from '../modules/scene.js';
import { FurnitureItem } from './FurnitureItem.js';

/**
 * 角落式 2.5D 房間 — Warm Home v0.6（等比格線）
 * ─────────────────────────────────────────
 * 左牆 5×2＋右牆 10×2＋地板 10×5，每格等大、共用邊對齊。
 * 一格一格框住、可拖移吸附。
 */

export function RoomScene({
  furnitureCatalog,
  furnitureMap,
  placements,
  selectedPlacementId,
  onSelect,
  onMove,
  onRotate,
  onEventTap,
  onDelete,
  onDragHint,
  draggingPlacementId,
  dropHint = null,
  previewLevel = null,
  bubbles = {},
  activeEventPlacementId = null,
}) {
  const root = document.createElement('div');
  root.className = 'room-scene room-scene--corner';

  const PG = cornerPolygons();
  const map = furnitureMap || Object.fromEntries(furnitureCatalog.map((f) => [f.id, f]));
  const debug = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
  if (debug) {
    console.log('[暖窩 debug] VIEW', VIEW);
    console.table(placements.map((p) => {
      const f = map[p.furnitureId];
      const plane = resolvePlane(p, f);
      const size = f ? rotatedGridSize(f, p.rotation || 0) : { w: 1, h: 1 };
      const pt = cornerCellToXY(plane, p.gx ?? 0, p.gy ?? 0, size.w, size.h);
      return {
        id: p.id, 家具: f ? f.label : p.furnitureId, 平面: plane,
        格: `${p.gx},${p.gy} ${size.w}×${size.h}`, 像素: `${pt.x},${pt.y}`,
        框: f ? `${f.footprint.w}×${f.footprint.h}` : '?',
      };
    }));
  }

  root.innerHTML = `
    <div class="room-scene__viewport">
      <svg class="corner-svg" viewBox="${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <linearGradient id="cw-lw" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FAF4EB"/><stop offset="100%" stop-color="#E1D3C1"/>
          </linearGradient>
          <linearGradient id="cw-rw" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FCF9F3"/><stop offset="100%" stop-color="#E9DCCC"/>
          </linearGradient>
          <linearGradient id="cw-fl" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#E0CDBC"/><stop offset="100%" stop-color="#CBB29C"/>
          </linearGradient>
          <linearGradient id="cw-corner" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="rgba(62,39,35,0.2)"/><stop offset="100%" stop-color="rgba(62,39,35,0)"/>
          </linearGradient>
        </defs>
        <!-- 3D 模型地基底座 -->
        <polygon points="${PG.baseLeft}" fill="#8D6E63" stroke="#5D4037" stroke-width="1"/>
        <polygon points="${PG.baseRight}" fill="#6D4C41" stroke="#3E2723" stroke-width="1"/>
        <polygon points="${PG.baseFront}" fill="#5D4037"/>
        <!-- 牆 + 地板本體 -->
        <polygon points="${PG.leftWall}" fill="url(#cw-lw)" stroke="#D4C4B2" stroke-width="1.5"/>
        <polygon points="${PG.rightWall}" fill="url(#cw-rw)" stroke="#D4C4B2" stroke-width="1.5"/>
        <polygon points="${PG.floor}" fill="url(#cw-fl)" stroke="#BFA894" stroke-width="1.5"/>
        <!-- 踢腳板 + 頂角線 -->
        <polygon points="${PG.skirtLeft}" fill="#8D6E63" opacity="0.85"/>
        <polygon points="${PG.skirtRight}" fill="#795548" opacity="0.85"/>
        <polygon points="${PG.trimLeft}" fill="#A1887F"/>
        <polygon points="${PG.trimRight}" fill="#8D6E63"/>
        <!-- 角落陰影 -->
        <polygon points="${PG.cornerLine.x1},${PG.cornerLine.y1} ${PG.cornerLine.x1 + 20},${PG.cornerLine.y1 + 10} ${PG.cornerLine.x1 + 20},${PG.cornerLine.y2 + 10} ${PG.cornerLine.x2},${PG.cornerLine.y2}" fill="url(#cw-corner)"/>
        <line x1="${PG.cornerLine.x1}" y1="${PG.cornerLine.y1}" x2="${PG.cornerLine.x2}" y2="${PG.cornerLine.y2}" stroke="#4E342E" stroke-width="2" opacity="0.5"/>
        <g class="corner-cells">${cellsSVG()}</g>
        <g class="corner-drop">${dropSVG(dropHint)}</g>
        ${debug ? `<g class="debug">${debugSVG(map, placements)}</g>` : ''}
      </svg>
      <div class="room__furniture-layer"></div>
      <div class="room__hint" aria-hidden="true">${previewLevel ? `測試預覽 Lv${previewLevel}（不會存檔）· 拖放已鎖定` : '拖家具到發光的格子 · 點家具會說話 · 選取後 ↻ 旋轉'}${debug ? ' · DEBUG 開啟中' : ''}</div>
    </div>
  `;

  const layer = root.querySelector('.room__furniture-layer');

  const sorted = [...placements].sort((a, b) => {
    const fa = map[a.furnitureId];
    const fb = map[b.furnitureId];
    const pa = resolvePlane(a, fa);
    const pb = resolvePlane(b, fb);
    const wallA = pa !== 'floor';
    const wallB = pb !== 'floor';
    if (wallA !== wallB) return wallA ? -1 : 1;
    const sa = fa ? rotatedGridSize(fa, a.rotation || 0) : { w: 1, h: 1 };
    const sb = fb ? rotatedGridSize(fb, b.rotation || 0) : { w: 1, h: 1 };
    return cornerDepth(pa, a.gx ?? 0, a.gy ?? 0, sa.w, sa.h)
         - cornerDepth(pb, b.gx ?? 0, b.gy ?? 0, sb.w, sb.h);
  });

  sorted.forEach((p) => {
    const furniture = map[p.furnitureId];
    if (!furniture) return;
    const plane = resolvePlane(p, furniture);
    const size = rotatedGridSize(furniture, p.rotation || 0);
    const depth = plane === 'floor'
      ? 20 + Math.round(cornerDepth('floor', p.gx ?? 0, p.gy ?? 0, size.w, size.h) * 10)
      : 5;
    const el = FurnitureItem({
      placement: p,
      furniture,
      selected: selectedPlacementId === p.id,
      dragging: draggingPlacementId === p.id,
      depth,
      bubble: bubbles[p.id] || null,
      hasEvent: activeEventPlacementId === p.id,
      onSelect: () => onSelect(p.id),
      onMove: (id, patch) => onMove(id, patch),
      onRotate: (id) => onRotate && onRotate(id),
      onDelete: (id) => onDelete && onDelete(id),
      onEventTap: (id) => onEventTap && onEventTap(id),
      onDragHint: (hint) => onDragHint && onDragHint(hint),
    });
    layer.appendChild(el);
  });

  // 精準點選：在 viewport 捕獲點擊，選「框含點擊點且中心最近」的那件，
  // 取代各家具各自搶點擊（盒子大＋重疊時容易選錯）。
  const viewport = root.querySelector('.room-scene__viewport');
  viewport.addEventListener('click', (e) => {
    if (e.target.closest('.event-badge,.mini-toolbar,.tool-btn')) return; // 專屬按鈕自己處理
    const moved = root.querySelector('.furniture[data-moved="1"]');
    if (moved) { moved.dataset.moved = ''; return; } // 剛拖完吞掉這次點擊
    e.stopPropagation();
    const rect = viewport.getBoundingClientRect();
    if (!e.clientX && e.clientX !== 0) { onSelect(null); return; }
    const sx = ((e.clientX - rect.left) / rect.width) * VIEW.w + VIEW.x;
    const sy = ((e.clientY - rect.top) / rect.height) * VIEW.h + VIEW.y;
    let best = null;
    let bestD = Infinity;
    for (const p of placements) {
      const f = map[p.furnitureId];
      if (!f) continue;
      const plane = resolvePlane(p, f);
      const size = rotatedGridSize(f, p.rotation || 0);
      const c = cornerCellToXY(plane, p.gx ?? 0, p.gy ?? 0, size.w, size.h);
      // footprint 已是格子單位：盒半徑直接用，不再除 scale
      const hw = f.footprint.w / 2;
      const hh = f.footprint.h / 2;
      // 視覺中心：地板腳落地（盒底＝格心），牆飾置中
      const cy = plane === 'floor' ? c.y - hh : c.y;
      if (Math.abs(sx - c.x) > hw || Math.abs(sy - cy) > hh) continue;
      const d = (sx - c.x) ** 2 + (sy - cy) ** 2;
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best) { onSelect(null); return; } // 點空地取消選取
    if (activeEventPlacementId === best.id) {
      if (onEventTap) onEventTap(best.id);
      return;
    }
    onSelect(best.id);
  }, true);

  return root;
}

/** 一格一格的框：地板 10×5＋左牆 5×3＋右牆 10×3 */
function cellsSVG() {
  const { O, R, L, TOP, V } = CORNER;
  const P = (x, y) => `${Math.round(x)},${Math.round(y)}`;
  let s = '';
  const fg = GRID.floor;
  for (let gy = 0; gy < fg.rows; gy++) {
    for (let gx = 0; gx < fg.cols; gx++) {
      const ax = O.x + (gx / fg.cols) * R.x + (gy / fg.rows) * L.x;
      const ay = O.y + (gx / fg.cols) * R.y + (gy / fg.rows) * L.y;
      const bx = O.x + ((gx + 1) / fg.cols) * R.x + (gy / fg.rows) * L.x;
      const by = O.y + ((gx + 1) / fg.cols) * R.y + (gy / fg.rows) * L.y;
      const cx = O.x + ((gx + 1) / fg.cols) * R.x + ((gy + 1) / fg.rows) * L.x;
      const cy = O.y + ((gx + 1) / fg.cols) * R.y + ((gy + 1) / fg.rows) * L.y;
      const dx = O.x + (gx / fg.cols) * R.x + ((gy + 1) / fg.rows) * L.x;
      const dy = O.y + (gx / fg.cols) * R.y + ((gy + 1) / fg.rows) * L.y;
      s += `<polygon points="${P(ax, ay)} ${P(bx, by)} ${P(cx, cy)} ${P(dx, dy)}" class="cell cell--floor" data-cell="floor:${gx},${gy}"/>`;
    }
  }
  for (const plane of ['leftWall', 'rightWall']) {
    const g = GRID[plane];
    for (let gy = 0; gy < g.rows; gy++) {
      for (let gx = 0; gx < g.cols; gx++) {
        s += `<polygon points="${wallQuad(plane, gx, gy)}" class="cell ${plane === 'leftWall' ? 'cell--left' : 'cell--right'}" data-cell="${plane}:${gx},${gy}"/>`;
      }
    }
  }
  return s;
}

function wallQuad(plane, gx, gy) {
  const { TOP, R, L, V } = CORNER;
  const g = GRID[plane];
  const E = plane === 'leftWall' ? L : R;
  const P = (x, y) => `${Math.round(x)},${Math.round(y)}`;
  const ax = TOP.x + (gx / g.cols) * E.x + (gy / g.rows) * V.x;
  const ay = TOP.y + (gx / g.cols) * E.y + (gy / g.rows) * V.y;
  const bx = TOP.x + ((gx + 1) / g.cols) * E.x + (gy / g.rows) * V.x;
  const by = TOP.y + ((gx + 1) / g.cols) * E.y + (gy / g.rows) * V.y;
  const cx = TOP.x + ((gx + 1) / g.cols) * E.x + ((gy + 1) / g.rows) * V.x;
  const cy = TOP.y + ((gx + 1) / g.cols) * E.y + ((gy + 1) / g.rows) * V.y;
  const dx = TOP.x + (gx / g.cols) * E.x + ((gy + 1) / g.rows) * V.x;
  const dy = TOP.y + (gx / g.cols) * E.y + ((gy + 1) / g.rows) * V.y;
  return `${P(ax, ay)} ${P(bx, by)} ${P(cx, cy)} ${P(dx, dy)}`;
}

/** 拖移中的目標格高亮（綠=可放、紅=被佔） */
function dropSVG(dropHint) {
  if (!dropHint) return '';
  const { plane, gx, gy, gw = 1, gh = 1, ok } = dropHint;
  const pts = [];
  for (let dx = 0; dx < gw; dx++) {
    for (let dy = 0; dy < gh; dy++) {
      pts.push(cornerCellToXY(plane, gx + dx, gy + dy, 1, 1));
    }
  }
  if (!pts.length) return '';
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const cls = ok ? 'drop-ok' : 'drop-bad';
  return `<g class="${cls}"><ellipse cx="${Math.round(cx)}" cy="${Math.round(cy)}" rx="52" ry="22"/><text x="${Math.round(cx)}" y="${Math.round(cy + 5)}">${ok ? '放這裡' : '被佔走了'}</text></g>`;
}

export { VIEW };

/**
 * Debug 疊層（網址加 ?debug=1）：每格中心紅點＋家具錨點藍框＋console.table。
 * 驗格子與家具相對位置用，平常不顯示。
 */
function debugSVG(furnitureMap, placements) {
  let s = '';
  for (const plane of ['floor', 'leftWall', 'rightWall']) {
    const g = GRID[plane];
    for (let gy = 0; gy < g.rows; gy++) {
      for (let gx = 0; gx < g.cols; gx++) {
        const pt = cornerCellToXY(plane, gx, gy, 1, 1);
        s += `<circle cx="${pt.x}" cy="${pt.y}" r="3" class="dbg-dot"/>`;
      }
    }
  }
  for (const p of placements) {
    const f = furnitureMap[p.furnitureId];
    if (!f) continue;
    const plane = resolvePlane(p, f);
    const size = rotatedGridSize(f, p.rotation || 0);
    const c = cornerCellToXY(plane, p.gx ?? 0, p.gy ?? 0, size.w, size.h);
    const w = f.footprint.w;
    const h = f.footprint.h;
    const top = plane === 'floor' ? c.y - h : c.y - h / 2;
    s += `<rect x="${Math.round(c.x - w / 2)}" y="${Math.round(top)}" width="${Math.round(w)}" height="${Math.round(h)}" class="dbg-box"/>`;
    s += `<line x1="${c.x - 8}" y1="${c.y}" x2="${c.x + 8}" y2="${c.y}" class="dbg-cross"/>`;
    s += `<line x1="${c.x}" y1="${c.y - 8}" x2="${c.x}" y2="${c.y + 8}" class="dbg-cross"/>`;
    // 佔位格：藍色實心（碰撞邏輯用的格子，跟藍框視覺框對照）
    for (let dx = 0; dx < size.w; dx++) {
      for (let dy = 0; dy < size.h; dy++) {
        const cc = cornerCellToXY(plane, (p.gx ?? 0) + dx, (p.gy ?? 0) + dy, 1, 1);
        s += `<rect x="${Math.round(cc.x - 7)}" y="${Math.round(cc.y - 7)}" width="14" height="14" class="dbg-occ"/>`;
      }
    }
  }
  return s;
}
