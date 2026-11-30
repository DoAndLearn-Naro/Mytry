/**
 * postcard.js — 今日成果明信片（純原生 <canvas>，★ 零第三方套件）
 * ---------------------------------------------------------------------------
 * 【隱私鐵律】花費記帳在明信片上**只顯示筆數**（例：💰 記帳 2 筆），嚴禁顯示
 *   金額或項目明細 → 本模組完全不讀取金額欄位。
 * 【內容】日期 / 城市稱號 / 主題名稱 / 5×5 城市縮圖（PNG 失敗降級 Emoji）
 *   / 今日完成類別 / 新增與升級建築摘要。入口：選單 → 🖼️ 分享今日明信片。
 * ========================================================================= */
import { CATEGORIES, getBuilding, getBuildingImagePath, getTheme } from './config.js';
import {
  isoMetrics, isoCellCenter, isoBuildingBox, getBaseRatio, isoPalette,
} from './board-iso.js';
import { formatHeaderDate, localDateKey } from './date.js';
import { getActiveTheme, getAllLogs, getAllWarehouse, getGrid } from './storage.js';
import { getCurrentTitle } from './milestones.js';

export const POSTCARD_W = 1080;
export const POSTCARD_H = 1350;
/** 暖色調（對應 css/base.css 的 CSS 變數） */
const COLOR = {
  bg: '#f5f1ee', card: '#fffdfb', ink: '#2f2a26', soft: '#5c524b',
  brand: '#b4653f', line: '#d9cec6', badge: 'rgba(47,42,38,0.9)', badgeText: '#fffdfb',
};
/** 字體堆疊：Emoji 字體在前、CJK 字體在後 → 瀏覽器逐字回退，兩者都正常 */
const FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",'
  + '"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';
const TYPE_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.type, c]));
let ctxApi = null;

/** 初始化（由 ui.js 接線呼叫） */
export function initPostcard(ctx = {}) {
  ctxApi = ctx;
  return { share: sharePostcard, generate: generatePostcard };
}

/** toast（優先用注入的） */
function toast(message, kind = '') {
  if (typeof ctxApi?.showToast === 'function') { ctxApi.showToast(message, kind); return; }
  const node = document.getElementById('toast');
  if (!node) return;
  node.textContent = message;
  node.className = 'toast' + (kind ? ` is-${kind}` : '');
  node.hidden = false;
}

/* ------------------------------------------------ 資料收集（★ 只統計筆數） */
/** 收集今日明信片資料 */
export async function collectPostcardData() {
  const dateKey = localDateKey();
  const counts = {};
  for (const log of await getAllLogs()) {
    const key = log?.dateKey || localDateKey(new Date(log?.time_stamp || 0));
    if (key !== dateKey) continue;
    const cat = TYPE_MAP[log?.type];
    if (!cat) continue;
    counts[cat.type] = (counts[cat.type] || 0) + 1;
  }
  const categories = CATEGORIES.filter((c) => counts[c.type] > 0)
    .map((c) => ({ type: c.type, emoji: c.emoji, name: c.name, count: counts[c.type] }));
  const isToday = (ts) => Boolean(ts) && localDateKey(new Date(ts)) === dateKey;
  const warehouse = await getAllWarehouse();
  const grid = await getGrid();
  const themeId = await getActiveTheme();
  const theme = getTheme(themeId);
  const title = await getCurrentTitle();
  return {
    dateKey, dateText: formatHeaderDate(dateKey), categories,
    newBuildings: warehouse.filter((w) => isToday(w.grantedAt)).length,
    upgraded: grid.filter((c) => (Number(c.level) || 1) >= 2 && isToday(c.placedAt)).length,
    themeId, themeName: theme.name, palette: theme.boardPalette || {},
    titleName: title?.name || '城市新手',
    board: grid.filter((c) => c && Number.isInteger(c.row) && Number.isInteger(c.col))
      .map((c) => ({ row: c.row, col: c.col, type: c.type, level: Number(c.level) || 1 })),
  };
}

/* --------------------------------------------------------------- 繪製工具 */
/** 圓角矩形 */
function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

/** 填色（＋描邊）的圓角矩形 */
function fillRound(g, x, y, w, h, r, fill, stroke, width = 3) {
  g.fillStyle = fill;
  roundRect(g, x, y, w, h, r);
  g.fill();
  if (!stroke) return;
  g.strokeStyle = stroke;
  g.lineWidth = width;
  g.stroke();
}
/** 載入圖片；失敗回傳 null（→ 自動降級畫 Emoji，不會破圖）。路徑一律相對路徑 */
function loadImage(path) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = path;
  });
}
/** ★ 畫浮空島底座（草地 + 前左／前右懸崖 + 懸空投影）—— 與棋盤同一套等距投影。 */
function drawIsoIsland(g, m, pal, ox, oy) {
  const T = { x: m.cx, y: m.topPad };
  const R = { x: m.cx + 2.5 * m.W, y: m.topPad + 2.5 * m.H };
  const B = { x: m.cx, y: m.topPad + 5 * m.H };
  const L = { x: m.cx - 2.5 * m.W, y: m.topPad + 2.5 * m.H };
  const th = m.cliff;
  const path = (a, b, c, d) => {
    g.beginPath();
    g.moveTo(ox + a.x, oy + a.y);
    g.lineTo(ox + b.x, oy + b.y);
    g.lineTo(ox + c.x, oy + c.y);
    g.lineTo(ox + d.x, oy + d.y);
    g.closePath();
  };
  // 懸空投影（柔和暗色橢圓）
  g.save();
  g.globalAlpha = 0.16;
  g.fillStyle = pal.shadow;
  g.beginPath();
  g.ellipse(ox + m.cx, oy + B.y + th + m.W * 0.1, m.W * 1.7, m.W * 0.085, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // 懸崖（左側較暗、右側較亮 → 立體感）
  g.fillStyle = pal.cliffB;
  path(L, B, { x: B.x, y: B.y + th }, { x: L.x, y: L.y + th });
  g.fill();
  g.fillStyle = pal.cliffA;
  path(B, R, { x: R.x, y: R.y + th }, { x: B.x, y: B.y + th });
  g.fill();
  // 草地（連成一整片）
  g.fillStyle = pal.grass;
  path(T, R, B, L);
  g.fill();
  // 5×5 菱形分界線
  g.globalAlpha = 0.5;
  g.strokeStyle = pal.line;
  g.lineWidth = 2;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const c = isoCellCenter(m, row, col);
      path({ x: c.cx, y: c.cy - m.H / 2 }, { x: c.cx + m.W / 2, y: c.cy },
        { x: c.cx, y: c.cy + m.H / 2 }, { x: c.cx - m.W / 2, y: c.cy });
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

/**
 * 把明信片畫到 canvas 上。
 * @param {HTMLCanvasElement} canvas
 * @param {object} data collectPostcardData() 的結果
 */
export async function drawPostcard(canvas, data) {
  const g = canvas.getContext('2d');
  canvas.width = POSTCARD_W;
  canvas.height = POSTCARD_H;
  g.fillStyle = COLOR.bg;
  g.fillRect(0, 0, POSTCARD_W, POSTCARD_H);
  g.textBaseline = 'alphabetic';

  // ── 標題卡 ──
  fillRound(g, 60, 60, 960, 210, 28, COLOR.card, COLOR.line);
  g.fillStyle = COLOR.ink; g.font = `bold 56px ${FONT}`;
  g.fillText('🏙️ 銀髮生活城市', 110, 145);
  g.fillStyle = COLOR.brand; g.font = `bold 38px ${FONT}`;
  g.fillText(`🏅 ${data.titleName}`, 110, 210);
  g.textAlign = 'right'; g.fillStyle = COLOR.soft;
  g.font = `34px ${FONT}`;
  g.fillText(`📅 ${data.dateText}`, 970, 145);
  g.fillText(`🎨 ${data.themeName}`, 970, 210);
  g.textAlign = 'left';

  // ── 棋盤標題列 ──
  g.fillStyle = COLOR.ink; g.font = `bold 34px ${FONT}`;
  g.fillText('🏙️ 我的城市', 90, 345);
  g.textAlign = 'right'; g.fillStyle = COLOR.soft;
  g.font = `30px ${FONT}`;
  g.fillText(`🏗️ 新增 ${data.newBuildings} 棟　⬆️ 升級 ${data.upgraded} 棟`, 990, 345);
  g.textAlign = 'left';

  // ── 2.5D 無縫浮空島城市縮圖（與棋盤同一套等距投影 + 底座補償） ──
  const m = isoMetrics(140);
  const OX = 190;
  const OY = 300;
  const pal = isoPalette(data.themeId);
  fillRound(g, OX - 46, OY - 30, m.stageW + 92, m.stageH + 60, 28, COLOR.card, COLOR.line);
  drawIsoIsland(g, m, pal, OX, OY);

  // ★ 圖片預載（失敗 → 降級畫 Emoji，永不破圖）
  const cells = data.board.filter((c) => c && Number.isInteger(c.row) && Number.isInteger(c.col))
    .sort((a, b) => (a.row + a.col) - (b.row + b.col));   // ★ 畫家演算法：前排遮後排
  const images = new Map();
  await Promise.all([...new Set(cells.map((c) => `${c.type}_${c.level}`))].map(async (key) => {
    const [type, level] = key.split('_');
    images.set(key, await loadImage(getBuildingImagePath(data.themeId, type, Number(level))));
  }));

  for (const cell of cells) {
    const ratio = getBaseRatio(data.themeId, cell.type, cell.level);
    const box = isoBuildingBox(m, cell.row, cell.col, ratio);
    const img = images.get(`${cell.type}_${cell.level}`);
    if (img) {
      g.drawImage(img, OX + box.left, OY + box.top, box.imgW, box.imgW);
    } else {
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.font = `${Math.round(box.imgW * 0.45)}px ${FONT}`;
      g.fillStyle = COLOR.ink;
      g.fillText(getBuilding(cell.type, cell.level)?.emoji || '', OX + box.cx, OY + box.bottom - box.imgW * 0.08);
      g.textAlign = 'left';
    }
    // ★ 等級角標（固定在該格前下緣）
    const label = `Lv.${cell.level}`;
    g.font = `bold 20px ${FONT}`;
    const tw = g.measureText(label).width;
    fillRound(g, OX + box.cx - tw / 2 - 9, OY + box.cy + m.H / 2 - 2, tw + 18, 26, 12, COLOR.badge);
    g.fillStyle = COLOR.badgeText;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, OX + box.cx, OY + box.cy + m.H / 2 + 11);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
  }

  // ── 今日完成的生活（★ 只顯示筆數） ──
  g.fillStyle = COLOR.ink; g.font = `bold 34px ${FONT}`;
  g.fillText('🌟 今日完成的生活', 90, 1160);
  if (!data.categories.length) {
    g.fillStyle = COLOR.soft; g.font = `32px ${FONT}`;
    g.fillText('今天還沒有紀錄，明天再來喔～', 90, 1225);
  } else {
    data.categories.slice(0, 6).forEach((c, i) => {
      g.fillStyle = COLOR.ink; g.font = `34px ${FONT}`;
      g.fillText(`${c.emoji} ${c.name} ${c.count} 筆`, 90 + (i % 2) * 470, 1225 + Math.floor(i / 2) * 58);
    });
  }
  return canvas;
}

/* --------------------------------------------------------- 產生 / 分享 */
/** 產生明信片（canvas + PNG blob + dataURL） */
export async function generatePostcard() {
  const data = await collectPostcardData();
  const canvas = document.createElement('canvas');
  await drawPostcard(canvas, data);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return { canvas, blob, dataUrl: canvas.toDataURL('image/png'), data };
}

/** 觸發瀏覽器下載（純前端，不需後端） */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * 分享今日明信片：優先 navigator.share，不支援則自動下載 PNG 並提示使用者。
 * @returns {Promise<Blob|null>}
 */
export async function sharePostcard() {
  try {
    const { blob, data } = await generatePostcard();
    if (!blob) { toast('明信片產生失敗了，請再試一次', 'bad'); return null; }
    const filename = `silver-city-postcard-${String(data.dateKey).replace(/-/g, '')}.png`;
    const file = typeof File === 'function'
      ? new File([blob], filename, { type: 'image/png' }) : null;
    const canShare = Boolean(file) && navigator.canShare && navigator.canShare({ files: [file] });
    if (canShare) {
      try {
        await navigator.share({ files: [file], title: '我的銀髮生活城市' });
        toast('明信片分享出去囉！', 'good');
        return blob;
      } catch (err) {
        if (err && err.name === 'AbortError') return blob;   // 使用者取消分享
      }
    }
    downloadBlob(blob, filename);
    toast('明信片已經下載好了，請從相簿分享喔～', 'good');
    return blob;
  } catch (err) {
    toast('明信片產生失敗了，請再試一次', 'bad');
    return null;
  }
}
