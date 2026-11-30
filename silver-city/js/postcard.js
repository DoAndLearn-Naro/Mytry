/**
 * postcard.js — 今日成果明信片（純原生 <canvas>，★ 零第三方套件）
 * 【隱私鐵律】記帳只顯示筆數（例：💰 記帳 2 筆），嚴禁顯示花費數字。
 * 【版面】三段卡片嚴格對齊（cardX=60, cardW=960）；【字型】★ 統一字型堆疊（★ 嚴禁把 Emoji 字型排在最前）。
 * 【繪字】★ 文字與數字一律拼成完整單一字串一次 fillText，不拆段落拼 X 座標。
 * ========================================================================= */
import { CATEGORIES, getBuilding, getBuildingImagePath, getTheme } from './config.js';
import { isoMetrics, isoBuildingBox, getBaseRatio } from './board-iso.js';
import { localDateKey } from './date.js';
import { getActiveTheme, getAllLogs, getAllWarehouse, getGrid } from './storage.js';
import { getCurrentTitle } from './milestones.js';

export const POSTCARD_W = 1080;
export const POSTCARD_H = 1350;
/** 暖色調（對應 css/base.css 的 CSS 變數） */
const COLOR = {
  bg: '#f5f1ee', card: '#fffdfb', ink: '#2f2a26', soft: '#5c524b',
  brand: '#b4653f', line: '#d9cec6', badge: 'rgba(47,42,38,0.9)', badgeText: '#fffdfb',
};
/** ★ 共用字型堆疊（★ 不含任何 Emoji 字型，避免 iOS 數字下沉／字距炸開） */
const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
/** ★ 三段卡片左右邊界（三段嚴格對齊） */
const CARD_X = 60;
const CARD_W = 960;
const LEFT_X = CARD_X + 40;           // 100（卡片內縮）
const RIGHT_X = CARD_X + CARD_W - 40; // 980
const TOP_CARD = { y: 48, h: 192 };
const CITY_CARD = { y: 268, h: 660 };
const STAT_CARD = { y: 956, h: 340 };
/** 建築群繪圖區（x 90..990 / y 340..900） */
const SCENE = { x: 90, y: 340, w: 900, h: 560 };
/** 單棟建築最大寬度（避免少數建築放大過頭而模糊） */
const MAX_BUILDING_W = 240;
const TYPE_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.type, c]));
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];   // 星期（本地時間）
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
export async function collectPostcardData() {
  const dateKey = localDateKey();
  const counts = {};
  for (const log of await getAllLogs()) {
    const key = log?.dateKey || localDateKey(new Date(log?.time_stamp || 0));
    if (key !== dateKey) continue;
    if (!TYPE_MAP[log?.type]) continue;
    counts[log.type] = (counts[log.type] || 0) + 1;
  }
  const categories = CATEGORIES.filter((c) => counts[c.type] > 0).map((c) => ({
    type: c.type, emoji: c.emoji, name: c.name,
    label: c.actionLabel,                    // ★ 日常行為簡稱（喝水 / 吃藥 / 記帳 / 運動 / 聊天 / 保健）
    unit: c.type === 'vault' ? '筆' : '次',   // ★ 記帳只顯示筆數，絕不顯示花費
    count: counts[c.type],
  }));
  const isToday = (ts) => Boolean(ts) && localDateKey(new Date(ts)) === dateKey;
  const warehouse = await getAllWarehouse(); const grid = await getGrid();
  const themeId = await getActiveTheme(); const theme = getTheme(themeId);
  const title = await getCurrentTitle();
  return {
    dateKey, dateText: formatPostcardDate(dateKey), categories,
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
  const rr = Math.min(r, w / 2, h / 2); g.beginPath();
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
  roundRect(g, x, y, w, h, r); g.fill();
  if (!stroke) return;
  g.strokeStyle = stroke;
  g.lineWidth = width;
  g.stroke();
}
/** 載入圖片；失敗回傳 null（→ 自動降級畫 Emoji，不會破圖）。路徑一律相對路徑 */
function loadImage(path) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img); img.onerror = () => resolve(null);
    img.src = path;
  });
}
/** ★ 畫建築底部的柔和陰影（★ 無底板：每棟建築各自懸空，只留柔和落影） */
function drawBuildingShadow(g, box, ox, oy) {
  g.save(); g.globalAlpha = 0.16;
  g.fillStyle = 'rgba(45, 36, 28, 1)';
  g.beginPath();
  g.ellipse(ox + box.cx, oy + box.bottom - box.imgW * 0.02, box.imgW * 0.30, box.imgW * 0.055, 0, 0, Math.PI * 2);
  g.fill(); g.restore();
}
/** ★ 組出 ctx.font 字串（★ 永不含前置 Emoji 字型） */
function fontOf(weight, size) { return `${weight} ${Math.round(size)}px ${FONT_FAMILY}`; }
/** ★ 明信片精簡日期：11月30日 星期一（依裝置本地時間） */
function formatPostcardDate(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!m) return '';  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${Number(m[2])}月${Number(m[3])}日 星期${WEEKDAYS[d.getDay()]}`;
}
/** ★ 左右兩段文字：完整單一字串各一次 fillText；間距不足自動縮小 → 零重疊（≥40px） */
function drawPair(g, y, left, leftSize, leftColor, right, rightSize, rightColor) {
  let ls = leftSize; let rs = rightSize;
  for (let i = 0; i < 12; i++) {
    g.font = fontOf('bold', ls); const lw = g.measureText(left).width;
    g.font = fontOf('normal', rs); const rw = g.measureText(right).width;
    if ((RIGHT_X - rw) - (LEFT_X + lw) >= 40) break;
    ls = Math.max(20, ls - 2); rs = Math.max(18, rs - 1);
  }
  g.textAlign = 'left'; g.font = fontOf('bold', ls); g.fillStyle = leftColor;
  g.fillText(left, LEFT_X, y);
  g.textAlign = 'right'; g.font = fontOf('normal', rs); g.fillStyle = rightColor;
  g.fillText(right, RIGHT_X, y);
  g.textAlign = 'left';
}
/** ★ 依「實際已放置建築群的 Bounding Box」自動適中放大並置中（0 棟 → null） */
function computeSceneLayout(cells, themeId) {
  if (!cells.length) return null;
  const measure = (size) => {
    const m = isoMetrics(size);
    const items = cells.map((cell) => ({
      cell, box: isoBuildingBox(m, cell.row, cell.col, getBaseRatio(themeId, cell.type, cell.level)),
    }));
    const xs = items.map((it) => it.box.left); const ys = items.map((it) => it.box.top);
    const minX = Math.min(...xs); const minY = Math.min(...ys);
    const maxX = Math.max(...items.map((it) => it.box.left + it.box.imgW));
    const maxY = Math.max(...items.map((it) => it.box.top + it.box.imgW));
    const maxW = Math.max(...items.map((it) => it.box.imgW));
    return { m, items, minX, minY, w: maxX - minX, h: maxY - minY, maxW };
  };
  const fits = (r) => r.w <= SCENE.w - 40 && r.h <= SCENE.h - 80 && r.maxW <= MAX_BUILDING_W;
  let lo = 40; let hi = 1400; let best = measure(lo);
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2; const cand = measure(mid);
    if (fits(cand)) { best = cand; lo = mid; } else hi = mid;
  }
  return {
    m: best.m, items: best.items,
    dx: SCENE.x + (SCENE.w - best.w) / 2 - best.minX,
    dy: SCENE.y + (SCENE.h - best.h) / 2 - best.minY,
  };
}
/** ★ Lv.N 等級角標：★ 兩階段繪製（所有建築畫完後統一在最上層）→ 100% 不被遮擋 */
function drawLevelBadges(g, layout) {
  const placed = [];
  for (const { cell, box } of layout.items) {
    const label = `Lv.${cell.level}`;
    g.font = fontOf('bold', 20);
    const w = g.measureText(label).width + 18; const h = 26;
    const cx = layout.dx + box.cx;
    let cy = layout.dy + box.cy + layout.m.H / 2 + 10;
    for (let i = 0; i < 4; i++) {
      const hit = placed.find((p) => Math.abs(p.cx - cx) < (p.w + w) / 2 && Math.abs(p.cy - cy) < (p.h + h) / 2);
      if (!hit) break;
      cy = hit.cy - h - 6;   // ★ 與鄰棟角標太近 → 往上微調
    }
    placed.push({ cx, cy, w, h });
    fillRound(g, cx - w / 2, cy - h / 2, w, h, 12, COLOR.badge);
    g.fillStyle = COLOR.badgeText; g.textAlign = 'center';
    g.fillText(label, cx, cy);
    g.textAlign = 'left';
  }
}

/* ---------------------------------------------- 主繪製（三段卡片嚴格對齊） */
/** 把明信片畫到 canvas 上（輸入：canvas + collectPostcardData() 結果；輸出：canvas；副作用：繪圖） */
export async function drawPostcard(canvas, data) {
  const g = canvas.getContext('2d');
  canvas.width = POSTCARD_W; canvas.height = POSTCARD_H;
  g.fillStyle = COLOR.bg; g.fillRect(0, 0, POSTCARD_W, POSTCARD_H);
  g.textBaseline = 'middle';   // ★ 統一垂直對齊（修正 iOS 數字下沉）
  g.textAlign = 'left';
  /* ── ① 頂部標題卡（★ 拆成兩列：標題與日期零重疊） ── */
  fillRound(g, CARD_X, TOP_CARD.y, CARD_W, TOP_CARD.h, 28, COLOR.card, COLOR.line);
  drawPair(g, TOP_CARD.y + 74, '🏙️ 銀髮生活城市', 44, COLOR.ink, data.dateText, 30, COLOR.soft);
  drawPair(g, TOP_CARD.y + 148, `🏅 ${data.titleName}`, 34, COLOR.brand, `🎨 ${data.themeName}`, 30, COLOR.soft);
  /* ── ② 中央城市卡（★ 先畫白卡底框，再把文字畫在卡片內部 → 不會被蓋住） ── */
  fillRound(g, CARD_X, CITY_CARD.y, CARD_W, CITY_CARD.h, 28, COLOR.card, COLOR.line);
  drawPair(g, CITY_CARD.y + 52, '🏡 我的生活城市', 36, COLOR.ink, `共 ${(data.board || []).length} 棟建築`, 30, COLOR.soft);
  /* ── 2.5D 浮空建築群（★ 無底板：每棟懸空 + 柔和落影） ── */
  const cells = (data.board || []).filter((c) => c && Number.isInteger(c.row) && Number.isInteger(c.col))
    .sort((a, b) => (a.row + a.col) - (b.row + b.col));   // ★ 畫家演算法：前排遮後排
  const images = new Map();
  await Promise.all([...new Set(cells.map((c) => `${c.type}_${c.level}`))].map(async (key) => {
    const [type, level] = key.split('_');
    images.set(key, await loadImage(getBuildingImagePath(data.themeId, type, Number(level))));
  }));
  const layout = computeSceneLayout(cells, data.themeId);
  if (!layout) {
    g.textAlign = 'center'; g.font = fontOf('normal', 34); g.fillStyle = COLOR.soft;
    g.fillText('今天開始蓋出第一棟建築吧！', SCENE.x + SCENE.w / 2, SCENE.y + SCENE.h / 2);
    g.textAlign = 'left';
  } else {
    // ★ 第一階段：依 row + col 畫完所有建築圖片（圖片 + 落影）
    for (const { cell, box } of layout.items) {
      const img = images.get(`${cell.type}_${cell.level}`);
      drawBuildingShadow(g, box, layout.dx, layout.dy);
      if (img) {
        g.drawImage(img, layout.dx + box.left, layout.dy + box.top, box.imgW, box.imgW);
      } else {
        g.textAlign = 'center'; g.font = fontOf('normal', Math.round(box.imgW * 0.45)); g.fillStyle = COLOR.ink;
        g.fillText(getBuilding(cell.type, cell.level)?.emoji || '', layout.dx + box.cx, layout.dy + box.bottom - box.imgW * 0.08);
        g.textAlign = 'left';
      }
    }
    // ★ 第二階段：所有 Lv.N 角標最後統一繪製（100% 完整、不被建築遮擋）
    drawLevelBadges(g, layout);
  }
  /* ── ③ 底部統計卡（★ 補上同款白色圓角卡片 → 視覺對稱） ── */
  fillRound(g, CARD_X, STAT_CARD.y, CARD_W, STAT_CARD.h, 28, COLOR.card, COLOR.line);
  drawPair(g, STAT_CARD.y + 54, '🌟 今日完成的生活', 34, COLOR.ink,
    `🏗 新增 ${data.newBuildings} 棟　⬆ 升級 ${data.upgraded} 棟`, 26, COLOR.soft);
  const list = (data.categories || []).slice(0, 6);
  if (!list.length) {
    g.font = fontOf('normal', 30); g.fillStyle = COLOR.soft;
    g.fillText('今天還沒有完成的生活紀錄，明天再來喔～', LEFT_X, STAT_CARD.y + 132);
  } else {
    list.forEach((c, i) => {
      g.font = fontOf('normal', 32); g.fillStyle = COLOR.ink;
      const label = c.label || c.name || '';
      g.fillText(`${c.emoji} ${label} ${c.count} ${c.unit}`, LEFT_X + (i % 2) * 440, STAT_CARD.y + 116 + Math.floor(i / 2) * 68);
    });
  }
  return canvas;
}

/* --------------------------------------------------------- 產生 / 分享 */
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
/** 分享今日明信片：優先 navigator.share，不支援則自動下載 PNG（輸入：無；輸出：Blob|null） */
export async function sharePostcard() {
  try {
    const { blob, data } = await generatePostcard();
    if (!blob) { toast('明信片產生失敗了，請再試一次', 'bad'); return null; }
    const filename = `silver-city-postcard-${String(data.dateKey).replace(/-/g, '')}.png`;
    const file = typeof File === 'function' ? new File([blob], filename, { type: 'image/png' }) : null;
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
