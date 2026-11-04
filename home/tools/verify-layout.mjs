/**
 * tools/verify-layout.mjs — 房間佈局驗證（不需瀏覽器，純資料 + 幾何計算）
 *
 * 為什麼需要這個？
 *   插槽是「固定座標」，家具又有高度，很容易不小心排到重疊。
 *   一旦重疊，z-index 較高的家具會蓋住較低的，導致下層家具「點不到」——
 *   對長者來說等於功能消失，但畫面看起來完全正常，極難靠肉眼發現。
 *
 *   本腳本檢查：
 *     1. 座標是否在安全範圍（x 18%~82%；落地家具 y 58%~92%；牆面裝飾 y < 40%）
 *     2. 每個插槽在 4:3 房間下的實際顯示框（百分比 → px）
 *     3. 兩兩比對「可互動插槽」是否重疊，且上層是否遮住下層
 *     4. 觸控目標在最窄視窗下是否仍 ≥ 56px
 *     5. 資料完整性（id 唯一、task 參數合理、variants 非空…）
 *
 * 執行： node tools/verify-layout.mjs
 * 退出碼 0 = 通過，1 = 有問題。
 */

import { SCENES_DATA, LEVELS } from '../data/catalog.js';

/* ---------- 基準尺寸 ---------- */
const ROOM_MAX_W = 540;      // 房間最大寬度（style.css .room max-width）
const ROOM_MIN_W = 296;      // 最窄視窗(320px)下的房間寬度
const ROOM_ASPECT = 4 / 3;
const MIN_TAP = 56;

/* ---------- 安全範圍（需求定義） ---------- */
const X_MIN = 18, X_MAX = 82;         // 插槽 x 座標範圍
const FLOOR_Y_MIN = 58, FLOOR_Y_MAX = 92;   // 落地家具底部錨點範圍
const WALL_Y_MAX = 40;                // 牆面裝飾 y 上限

/**
 * 取得圖片的 viewBox 尺寸。
 * 純 Node 環境沒有 DOM，所以對 SVG Data URI 直接用 regex 抓 viewBox；
 * 對一般檔案路徑（PNG）回傳 null，改用 3:4 估計值（保守）。
 */
function probeImage(variant) {
  const url = variant?.imageUrl || '';
  if (url.startsWith('data:image/svg+xml')) {
    const decoded = decodeURIComponent(url.replace(/^data:image\/svg\+xml[^,]*,/, ''));
    const m = decoded.match(/viewBox\s*=\s*"[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/i);
    if (m) return { w: parseFloat(m[1]), h: parseFloat(m[2]) };
    const wm = decoded.match(/\bwidth\s*=\s*"([\d.]+)"/i);
    const hm = decoded.match(/\bheight\s*=\s*"([\d.]+)"/i);
    if (wm && hm) return { w: parseFloat(wm[1]), h: parseFloat(hm[1]) };
  }
  return null; // PNG → 用預設比例
}

/** 與 app.js computeSlotBox() 保持一致的尺寸推算（回傳百分比寬 + 長寬比） */
function computeSlotBox(slot, layer, img) {
  const nw = img?.w || 0, nh = img?.h || 0;
  const ar = nw > 0 && nh > 0 ? nw / nh : 0.75;
  if (slot.fill) return { wPct: 100, ar, fill: true };

  const fallback = layer === 'wall' ? 18 : 26;
  const wPct = Number(slot.widthPct) > 0 ? Number(slot.widthPct) : fallback;
  return { wPct, ar };
}

/** 計算插槽在房間中的絕對矩形（roomW 單位：px） */
function rectOf(slot, roomW) {
  const layer = slot.layer || (slot.position.zIndex <= 0 ? 'wall' : 'floor');
  const img = probeImage(slot.variants?.[0]);
  const { wPct, ar, fill } = computeSlotBox(slot, layer, img);

  const roomH = roomW / ROOM_ASPECT;

  if (fill) {
    // 滿版層：wall 覆蓋上半部、floor 覆蓋下半部
    if (layer === 'wall') {
      return { left: 0, top: 0, right: roomW, bottom: roomH * 0.5, w: roomW, h: roomH * 0.5, layer, fill: true };
    }
    return { left: 0, top: roomH * 0.5, right: roomW, bottom: roomH, w: roomW, h: roomH * 0.5, layer, fill: true };
  }

  let w = (wPct / 100) * roomW;
  let h = w / ar;
  // CSS 的 min-width / min-height: 56px 會把盒子撐大
  w = Math.max(w, MIN_TAP);
  h = Math.max(h, MIN_TAP);

  const cx = (slot.position.x / 100) * roomW;
  const cy = (slot.position.y / 100) * roomH;

  // 錨點：floor = 底部中心，wall = 中心
  const left = cx - w / 2;
  const top = layer === 'wall' ? cy - h / 2 : cy - h;

  return { left, top, right: left + w, bottom: top + h, w, h, layer };
}

function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return (w > 0 && h > 0) ? w * h : 0;
}

function contains(r, x, y) {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

let errors = 0;
let warnings = 0;
const lines = [];
const say = (s = '') => lines.push(s);

say('='.repeat(64));
say('  房間佈局驗證 (verify-layout)');
say(`  房間基準：${ROOM_MIN_W}~${ROOM_MAX_W} px 寬，長寬比 ${ROOM_ASPECT}`);
say('='.repeat(64));

/* ---------- 全域：id 唯一性 ---------- */
say('\n[全域] ID 唯一性檢查');
const sceneIds = new Set();
const slotIds = new Set();
const variantIds = new Map();
let idOk = true;

for (const scene of SCENES_DATA) {
  if (sceneIds.has(scene.sceneId)) { say(`  [FAIL] 場景 id 重複：${scene.sceneId}`); errors++; idOk = false; }
  sceneIds.add(scene.sceneId);

  for (const slot of scene.slots) {
    const key = `${scene.sceneId}:${slot.slotId}`;
    if (slotIds.has(key)) { say(`  [FAIL] 插槽 id 在同一場景重複：${key}`); errors++; idOk = false; }
    slotIds.add(key);

    for (const v of slot.variants) {
      if (variantIds.has(v.id)) {
        say(`  [FAIL] 款式 id 全域重複：${v.id}（${variantIds.get(v.id)} 與 ${key}）`);
        errors++; idOk = false;
      }
      variantIds.set(v.id, key);
    }
  }
}
if (idOk) say(`  [PASS] 場景 ${sceneIds.size} 個、插槽 ${slotIds.size} 個、款式 ${variantIds.size} 個，id 皆唯一`);

/* ---------- 等級表 ---------- */
say('\n[全域] 等級表');
{
  let ok = true;
  for (let i = 1; i < LEVELS.length; i++) {
    if (LEVELS[i].xp <= LEVELS[i - 1].xp) { ok = false; say(`  [FAIL] 等級 xp 未遞增：${LEVELS[i].level}`); errors++; }
  }
  if (LEVELS[0].xp !== 0) { ok = false; say('  [FAIL] 第一級 xp 應為 0'); errors++; }
  if (ok) say(`  [PASS] ${LEVELS.length} 級，門檻遞增正確`);
}

/* ---------- 逐場景檢查 ---------- */
for (const scene of SCENES_DATA) {
  say(`\n[場景] ${scene.name}  (${scene.sceneId})`);

  if (!scene.roomTheme && !scene.backgroundStyle) {
    say('  [FAIL] 缺少 roomTheme（房間配色）'); errors++;
  } else if (scene.roomTheme) {
    const need = ['wall', 'floor', 'trim'];
    const miss = need.filter((k) => !scene.roomTheme[k]);
    if (miss.length) { say(`  [WARN] roomTheme 缺少：${miss.join(', ')}（會用 CSS 預設值）`); warnings++; }
    else say('  [PASS] roomTheme 完整');
  }

  const boxes = [];
  let dataOk = true;

  for (const slot of scene.slots) {
    const tag = `slot:${slot.slotId}`;
    const layer = slot.layer || (slot.position.zIndex <= 0 ? 'wall' : 'floor');

    if (!slot.position || typeof slot.position.x !== 'number' || typeof slot.position.y !== 'number') {
      say(`  [FAIL] ${tag} position.x/y 必須是數字`); errors++; dataOk = false; continue;
    }

    // ── 座標安全範圍 ──
    const { x, y } = slot.position;
    if (!slot.fill) {
      if (x < X_MIN || x > X_MAX) {
        say(`  [FAIL] ${tag} position.x=${x} 超出 ${X_MIN}%~${X_MAX}%（標籤會被裁切）`);
        errors++; dataOk = false;
      }
      if (layer === 'floor') {
        if (y < FLOOR_Y_MIN || y > FLOOR_Y_MAX) {
          say(`  [FAIL] ${tag} 落地家具 position.y=${y} 超出 ${FLOOR_Y_MIN}%~${FLOOR_Y_MAX}%`);
          say(`         落地家具必須確實踩在地板上，不可卡在牆地交界線(50%)`);
          errors++; dataOk = false;
        }
      } else if (y > WALL_Y_MAX) {
        say(`  [FAIL] ${tag} 牆面裝飾 position.y=${y} > ${WALL_Y_MAX}%（會掉到地板上）`);
        errors++; dataOk = false;
      }
    }

    // ── 資料完整性 ──
    if (!Array.isArray(slot.variants) || slot.variants.length === 0) {
      say(`  [FAIL] ${tag} variants 不可為空`); errors++; dataOk = false; continue;
    }
    for (const v of slot.variants) {
      if (!v.id) { say(`  [FAIL] ${tag} 有款式缺少 id`); errors++; dataOk = false; }
      if (!v.imageUrl) { say(`  [FAIL] ${tag}/${v.id} 缺少 imageUrl`); errors++; dataOk = false; }
    }

    if (slot.task) {
      const t = slot.task;
      if (!t.title) { say(`  [FAIL] ${tag} task.title 不可為空`); errors++; dataOk = false; }
      if (!t.description) { say(`  [WARN] ${tag} task.description 為空，長者會看不懂要做什麼`); warnings++; }
      if (!(Number(t.cooldownHours) > 0)) { say(`  [FAIL] ${tag} task.cooldownHours 必須 > 0（否則可無限刷經驗）`); errors++; dataOk = false; }
      if (!(Number(t.expReward) > 0)) { say(`  [FAIL] ${tag} task.expReward 必須 > 0`); errors++; dataOk = false; }
      if (!(Number(t.timerSeconds) >= 0)) { say(`  [FAIL] ${tag} task.timerSeconds 必須 >= 0`); errors++; dataOk = false; }
      if (Number(t.timerSeconds) > 0 && Number(t.timerSeconds) < 60) {
        say(`  [WARN] ${tag} timerSeconds=${t.timerSeconds} 低於 60 秒，對長者可能太短`); warnings++;
      }
    }

    if (!slot.unlockedByDefault && !(slot.unlockCostExp > 0)) {
      say(`  [WARN] ${tag} 預設未解鎖但 unlockCostExp=${slot.unlockCostExp}（可能卡住玩家）`); warnings++;
    }

    if (slot.fill) continue;   // 背景層不參與重疊與觸控檢查

    boxes.push({ slot, tag, r: rectOf(slot, ROOM_MAX_W), rMin: rectOf(slot, ROOM_MIN_W) });
  }
  if (dataOk) say('  [PASS] 資料完整性與座標範圍 OK');

  // ── 觸控目標尺寸（以最窄視窗為準）──
  let tapOk = true;
  for (const b of boxes) {
    if (b.rMin.w < MIN_TAP - 0.5 || b.rMin.h < MIN_TAP - 0.5) {
      say(`  [FAIL] ${b.tag} 在最窄視窗(${ROOM_MIN_W}px)下觸控目標只有 ${Math.round(b.rMin.w)}x${Math.round(b.rMin.h)}px`);
      errors++; tapOk = false;
    }
  }
  if (tapOk) say(`  [PASS] 觸控目標在最窄視窗下仍 ≥ ${MIN_TAP}px`);

  // ── 出界檢���（最大寬度）──
  let inBounds = true;
  for (const b of boxes) {
    const r = b.r;
    const overflow = Math.max(-r.left, r.right - ROOM_MAX_W, -r.top, r.bottom - (ROOM_MAX_W / ROOM_ASPECT));
    if (overflow > 2) {
      say(`  [WARN] ${b.tag} 超出房間邊界 ${Math.round(overflow)}px（會被 overflow:hidden 裁切）`);
      warnings++; inBounds = false;
    }
  }
  if (inBounds) say('  [PASS] 所有插槽都在房間邊界內');

  // ── 重疊 / 遮擋檢查（核心）──
  let overlapOk = true;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const area = overlapArea(a.r, b.r);
      if (area <= 0) continue;

      const smaller = Math.min(a.r.w * a.r.h, b.r.w * b.r.h);
      const ratio = area / smaller;

      const za = a.slot.position.zIndex ?? 1;
      const zb = b.slot.position.zIndex ?? 1;
      const lower = za < zb ? a : b;
      const upper = za < zb ? b : a;

      const cx = (lower.r.left + lower.r.right) / 2;
      const cy = (lower.r.top + lower.r.bottom) / 2;
      const blocked = contains(upper.r, cx, cy);

      if (blocked) {
        say(`  [FAIL] ${lower.tag} 被 ${upper.tag} 完全遮住 → 使用者點不到！`);
        say(`         下層 z=${za}，上層 z=${zb}，重疊 ${(ratio * 100).toFixed(0)}%`);
        say(`         建議：把 ${lower.tag} 的 position 移開，或降低 ${upper.tag} 的 widthPct`);
        errors++; overlapOk = false;
      } else if (ratio > 0.35) {
        say(`  [WARN] ${a.tag} 與 ${b.tag} 重疊 ${(ratio * 100).toFixed(0)}%（中心仍可點，但視覺擁擠）`);
        warnings++;
      }
    }
  }
  if (overlapOk) say('  [PASS] 無致命遮擋（每個可互動插槽都點得到）');
}

/* ---------- 結果 ---------- */
say('\n' + '='.repeat(64));
say(`  結果：${errors} 個錯誤 / ${warnings} 個警告`);
say('='.repeat(64));

console.log(lines.join('\n'));
process.exit(errors > 0 ? 1 : 0);