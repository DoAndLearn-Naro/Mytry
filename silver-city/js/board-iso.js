/**
 * board-iso.js — 2.5D 等距「無縫浮空島」棋盤（純視圖層抽換，零資料層改動）
 * · 底座：內嵌 SVG（草地 + 前左／前右花崗岩懸崖 + 懸空投影）→ 零額外圖片；建築 <img> 一律 pointer-events:none
 * · 幾何：W = 單格寬、H = 0.55W；cx = 中 + (col-row)*W/2；cy = topPad + (row+col+1)*H/2；島嶼**靜態**懸浮（★ 禁漂浮動畫）
 * ========================================================================= */
import { getTheme } from './config.js';

/** 等距幾何常數（H = 0.55W 依實測 PNG 斜率定死，★ 嚴禁改成 0.50） */
export const ISO = {
  H_RATIO: 0.55,
  TOP_PAD: 0.90,     // 預留 Lv.4 高屋頂
  BOTTOM_PAD: 0.55,  // 懸崖厚度 + 懸空投影
  CLIFF: 0.36,       // 懸崖厚度
  W_FACTOR: 5.15,
  H_FACTOR: 4.25,
  MIN_W: 48,         // 每格觸控寬度下限
};

/** 未知主題的底座補償 fallback */
export const DEFAULT_BASE_RATIO = 0.86;

/** ★ 實測底座寬度補償表（每棟建築圖內「底座寬度 ÷ 圖片寬度」） */
export const BASE_RATIO = {
  kinmen: {
    garden: [0.875, 0.930, 0.902, 0.914], medicine: [0.775, 0.873, 0.773, 0.930],
    social: [0.777, 0.846, 0.928, 0.891], vault: [0.770, 0.867, 0.855, 0.928],
    water: [0.760, 0.764, 0.920, 0.912], wellness: [0.775, 0.873, 0.771, 0.926],
  },
  classic: {
    garden: [0.783, 0.895, 0.877, 0.928], medicine: [0.775, 0.873, 0.773, 0.926],
    social: [0.775, 0.803, 0.920, 0.928], vault: [0.785, 0.873, 0.922, 0.926],
    water: [0.834, 0.820, 0.801, 0.930], wellness: [0.848, 0.875, 0.850, 0.926],
  },
};

/** 取某棟建築的底座補償比例（未知主題／類別 → 0.86） */
export function getBaseRatio(themeId, type, level) {
  const v = BASE_RATIO[themeId]?.[type]?.[Number(level) - 1];
  return Number.isFinite(v) ? v : DEFAULT_BASE_RATIO;
}

/** 各主題的浮空島配色 */
const ISO_THEME = {
  kinmen: { grass: '#dde9e1', line: '#a9c3d0', cliffA: '#cbd6db', cliffB: '#93a6b0', shadow: 'rgba(30,60,80,0.22)' },
  classic: { grass: '#ebe3d2', line: '#c9b999', cliffA: '#d8c9aa', cliffB: '#a2917a', shadow: 'rgba(90,70,45,0.22)' },
};

/** 取主題配色（未知主題 → 由 boardPalette 推導） */
export function isoPalette(themeId) {
  if (ISO_THEME[themeId]) return ISO_THEME[themeId];
  const p = getTheme(themeId).boardPalette || {};
  return { grass: p['--board-cell'] || '#e6efe8', line: p['--board-line'] || '#bfd4e1', cliffA: p['--board-bg'] || '#dde4e8', cliffB: p['--board-shadow'] || '#a4b1b8', shadow: 'rgba(60,50,40,0.22)' };
}

/** 依單格寬度 W 算出整座浮空島的幾何 */
export function isoMetrics(W) {
  const H = W * ISO.H_RATIO;
  const topPad = W * ISO.TOP_PAD;
  const bottomPad = W * ISO.BOTTOM_PAD;
  const cliff = W * ISO.CLIFF;
  return { W, H, topPad, bottomPad, cliff, stageW: 5 * W, stageH: topPad + 5 * H + bottomPad, cx: (5 * W) / 2 };
}

/** 格位 (row, col) 的菱形中心點 */
export function isoCellCenter(m, row, col) {
  return {
    cx: m.cx + (col - row) * (m.W / 2),
    cy: m.topPad + (row + col + 1) * (m.H / 2),
  };
}

/** 建築圖片方塊（水平置中於 cx、底邊對齊菱形底緣） */
export function isoBuildingBox(m, row, col, ratio) {
  const { cx, cy } = isoCellCenter(m, row, col);
  const imgW = (m.W / ratio) * 1.02;          // ★ 多 2% 微疊合，消除白縫
  const bottom = cy + m.H / 2 + imgW * 0.045;  // ★ 補償 512px PNG 底部約 4.3% 留白
  return { cx, cy, imgW, bottom, left: cx - imgW / 2, top: bottom - imgW };
}

/* ===== 底座 SVG：連貫的 5×5 草地 + 前左／前右懸崖 + 懸空投影 ===== */
function islandMarkup(m, pal) {
  const T = { x: m.cx, y: m.topPad }, R = { x: m.cx + 2.5 * m.W, y: m.topPad + 2.5 * m.H };
  const B = { x: m.cx, y: m.topPad + 5 * m.H }, L = { x: m.cx - 2.5 * m.W, y: m.topPad + 2.5 * m.H };
  const th = m.cliff;
  const poly = (a, b, c, d) => `M ${a.x},${a.y} L ${b.x},${b.y} L ${c.x},${c.y} L ${d.x},${d.y} Z`;
  const sy = B.y + th + m.W * 0.09;
  const hw = m.W / 2;
  const hh = m.H / 2;
  let cells = '';
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const c = isoCellCenter(m, row, col);
      cells += `<path d="M ${c.cx},${c.cy - hh} L ${c.cx + hw},${c.cy} L ${c.cx},${c.cy + hh} L ${c.cx - hw},${c.cy} Z"/>`;
    }
  }
  const grad = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  const shadow = poly({ x: m.cx, y: sy - m.W * 0.075 }, { x: m.cx + 1.85 * m.W, y: sy },
    { x: m.cx, y: sy + m.W * 0.075 }, { x: m.cx - 1.85 * m.W, y: sy });
  return `<defs>${grad('isoCliffA', pal.cliffA, pal.cliffB)}${grad('isoCliffB', pal.cliffB, pal.cliffA)}`
    + `<filter id="isoSoft" x="-30%" y="-30%" width="160%" height="160%">`
    + `<feGaussianBlur stdDeviation="${(m.W * 0.05).toFixed(2)}"/></filter></defs>`
    + `<path d="${shadow}" fill="${pal.shadow}" filter="url(#isoSoft)"/>`
    + `<path d="${poly(L, B, { x: B.x, y: B.y + th }, { x: L.x, y: L.y + th })}" fill="url(#isoCliffB)"/>`
    + `<path d="${poly(B, R, { x: R.x, y: R.y + th }, { x: B.x, y: B.y + th })}" fill="url(#isoCliffA)"/>`
    + `<path d="${poly(T, R, B, L)}" fill="${pal.grass}"/>`
    + `<g fill="none" stroke="${pal.line}" stroke-width="1" opacity="0.5">${cells}</g>`;
}
/* ===== 渲染控制器（由 ui.js 透過 ctx 呼叫）===== */

/** 建立浮空島棋盤控制器（ctx：boardEl / getThemeId / getTileInfo / onTileClick …） */
export function initBoardIso(ctx) {
  const boardEl = ctx.boardEl;
  let W = 0;
  let cells = [];
  let reminders = [];

  const stage = document.createElement('div');
  stage.className = 'iso-stage';
  const layer = {};
  for (const key of ['island', 'tiles', 'buildings', 'badges']) {
    layer[key] = document.createElement('div');
    layer[key].className = `iso-layer iso-layer--${key}`;
    stage.appendChild(layer[key]);
  }
  boardEl.appendChild(stage);
  boardEl.classList.add('board--iso');
  // ★ 菱形熱區層 = 真正的 grid（NPC 疊層在 grid 之外 → 螢幕閱讀器不會 confusion）
  layer.tiles.setAttribute('role', 'grid');
  layer.tiles.setAttribute('aria-label', '5×5 城市棋盤');
  // ★ 朋友 NPC 疊進「舞台」→ 用舞台座標定位，不受版面位移影響
  const friendsEl = ctx.getFriendsEl && ctx.getFriendsEl();
  if (friendsEl) stage.appendChild(friendsEl);
  /** 設定資料（不畫，畫畫用 render） */
  function setData(nextCells, nextReminders) {
    cells = nextCells || [];
    reminders = nextReminders || [];
  }
  /** 絕對定位（px） */
  function place(node, x, y, w, h, z) {
    Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, zIndex: String(z) });
  }
  /** 菱形觸控熱區（點擊熱區的唯一來源） */
  function buildTile(m, row, col, cell) {
    const btn = document.createElement('button');
    Object.assign(btn, { type: 'button', className: cell ? 'iso-tile' : 'iso-tile iso-tile--empty' });
    btn.setAttribute('role', 'gridcell');
    btn.dataset.row = String(row);
    btn.dataset.col = String(col);
    const { cx, cy } = isoCellCenter(m, row, col);
    place(btn, cx - m.W / 2, cy - m.H / 2, m.W, m.H, (row + col) * 10 + 1);
    const info = ctx.getTileInfo(row, col, cell);
    btn.setAttribute('aria-label', info.label);
    if (info.name) btn.dataset.name = info.name;
    btn.addEventListener('click', () => ctx.onTileClick(row, col, cell));
    return btn;
  }
  /** 建築（容器 = 熱區：只留「身體」；圖片 pointer-events:none，往外溢出顯示） */
  function buildBuilding(m, row, col, cell) {
    const box = isoBuildingBox(m, row, col, getBaseRatio(ctx.getThemeId(), cell.type, cell.level));
    const btn = document.createElement('button');
    Object.assign(btn, { type: 'button', className: 'iso-building', tabIndex: -1 });
    btn.setAttribute('aria-hidden', 'true');
    btn.dataset.brow = String(row);
    btn.dataset.bcol = String(col);
    // ★ 熱區 = 中央 76% × 上方 95.5%（到基地線為止）→ 不會搶走鄰格的地面
    place(btn, box.left + box.imgW * 0.12, box.top + box.imgW * 0.1, box.imgW * 0.76, box.imgW * 0.855, (row + col) * 10 + 2);
    const moving = ctx.getMovingPos && ctx.getMovingPos();
    if (moving && moving.row === row && moving.col === col) btn.classList.add('is-moving');
    const img = document.createElement('img');
    Object.assign(img, { className: 'iso-building__img', alt: '', loading: 'lazy', decoding: 'async', draggable: false, src: ctx.getBuildingImagePath(cell.type, cell.level) });
    Object.assign(img.style, { left: `${-box.imgW * 0.12}px`, top: `${-box.imgW * 0.1}px`, width: `${box.imgW}px`, height: `${box.imgW}px` });
    const emoji = document.createElement('span');
    Object.assign(emoji, { className: 'iso-building__emoji', textContent: ctx.getBuildingEmoji(cell.type, cell.level) });
    img.addEventListener('load', () => { emoji.style.display = 'none'; });
    img.addEventListener('error', () => { img.remove(); emoji.style.display = ''; });
    btn.append(img, emoji);
    btn.addEventListener('click', () => ctx.onTileClick(row, col, cell));
    return btn;
  }
  /** 等級角標（固定在該格前下緣，不遮住建築主體） */
  function buildLevelBadge(m, row, col, cell) {
    const { cx, cy } = isoCellCenter(m, row, col);
    const node = document.createElement('span');
    Object.assign(node, { className: 'iso-lv', textContent: `Lv.${cell.level}` });
    node.setAttribute('aria-hidden', 'true');
    Object.assign(node.style, { left: `${cx}px`, top: `${cy + m.H / 2}px`, zIndex: String((row + col) * 10 + 4) });
    return node;
  }
  /** 建築頭頂進度提醒框（點一下開該類記事 Step 2） */
  function buildReminder(m, r) {
    const cell = cells[r.row * 5 + r.col];
    if (!cell) return null;
    const box = isoBuildingBox(m, r.row, r.col, getBaseRatio(ctx.getThemeId(), cell.type, cell.level));
    const badgeY = box.cy - m.W * (cell.level === 1 ? 0.48 : cell.level === 2 ? 0.68 : 0.78);  // ★ 貼合實際屋頂高度（0/1 不再飄太高）
    const btn = document.createElement('button');
    Object.assign(btn, { type: 'button', className: 'iso-remind', textContent: `${r.current}/${r.target}` });
    Object.assign(btn.style, { left: `${box.cx}px`, top: `${Math.max(20, badgeY)}px`, zIndex: '200' });
    btn.setAttribute('aria-label', `${r.name}今天已完成 ${r.current} 次，共 ${r.target} 次。點一下記錄`);
    btn.addEventListener('click', (e) => { e.stopPropagation(); ctx.onReminderClick(r.type); });
    return btn;
  }
  /** 重畫整座浮空島 */
  function render() {
    if (!W) return;
    const m = isoMetrics(W);
    boardEl.style.setProperty('--iso-w', `${m.stageW}px`);
    boardEl.style.setProperty('--iso-h', `${m.stageH}px`);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const attrs = { class: 'iso-island', viewBox: `0 0 ${m.stageW} ${m.stageH}`, width: m.stageW, height: m.stageH, 'aria-hidden': 'true' };
    Object.entries(attrs).forEach(([k, v]) => svg.setAttribute(k, v));
    svg.innerHTML = islandMarkup(m, isoPalette(ctx.getThemeId()));
    layer.island.replaceChildren(svg);
    ['tiles', 'buildings', 'badges'].forEach((k) => layer[k].replaceChildren());
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        const cell = cells[row * 5 + col] || null;
        layer.tiles.appendChild(buildTile(m, row, col, cell));
        if (!cell) continue;
        layer.buildings.appendChild(buildBuilding(m, row, col, cell));
        layer.badges.appendChild(buildLevelBadge(m, row, col, cell));
      }
    }
    reminders.forEach((r) => {
      const badge = buildReminder(m, r);
      if (badge) layer.badges.appendChild(badge);
    });
    layoutNpcs();
  }
  /** 朋友 NPC 漫步座標（浮空島前緣步道：整排在「島的最下緣」之下 → 絕不擋住格位） */
  function npcPoint(index, total, gap) {
    const m = isoMetrics(W);
    const tipY = m.topPad + 5 * m.H;                       // 島的最下緣（尖端）
    return {
      x: m.cx + (index - (total - 1) / 2) * (gap ?? m.W * 0.9), // 沿前緣步道橫向散開
      y: tipY + Math.max(26, m.W * 0.3),                   // 站在島外 → 不碰任何菱形
    };
  }
  /** 把朋友 NPC 擺到浮空島前緣（舞台座標 → 固定 48px 觸控圈） */
  function layoutNpcs() {
    const el2 = ctx.getFriendsEl && ctx.getFriendsEl();
    if (!el2 || el2.hidden || !W) return;
    const nodes = [...el2.querySelectorAll('.friend')];
    const m = isoMetrics(W), gap = Math.min(m.W * 0.9, Math.max(0, m.stageW - 156) / Math.max(1, nodes.length - 1));  // ★ 氣泡半寬(78) 邊界保護
    nodes.forEach((node, i) => {
      const p = npcPoint(i, nodes.length, gap);
      Object.assign(node.style, { left: `${p.x - 24}px`, top: `${p.y - 24}px` });
    });
  }
  /** 依剩餘寬高計算單格寬度並重畫 */
  function fit(availW, availH) {
    if (!availW || !availH) return;
    W = Math.max(ISO.MIN_W, Math.floor(Math.min(availW / ISO.W_FACTOR, availH / ISO.H_FACTOR) * 100) / 100);
    render();
  }

  return { setData, render, fit, layoutNpcs, get width() { return W; } };
}
