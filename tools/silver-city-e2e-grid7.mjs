/**
 * tools/silver-city-e2e-grid7.mjs — 「7×7 土地擴張 ＋ 全幅無邊框 ＋ 1.60x/3.20x 縮放 ＋ 城鎮命名」實機驗收
 * ---------------------------------------------------------------------------
 * 覆蓋：
 *   ① 375×667 手機 / 1280×800 桌機：#board-wrap 左右貼齊視口（left === 0、right ≈ innerWidth）、零頁面捲動
 *   ② 手機預設 scale = 1.60 → 放大到 3.20 → 拖移後點擊 (6,6) 角落格位放置建築
 *   ③ 修改城鎮名稱 → 重整後仍保留（存於 meta.profile.cityName）
 *   ④ 0 console.error
 *
 * 用法：node tools/silver-city-e2e-grid7.mjs > .tmp/e2e-v1-grid7.log
 * ★ 放在根目錄 tools/ → 借用兄弟專案 home/node_modules 的 playwright，
 *   silver-city/ 本體維持 100% 零 npm 相依。
 * ========================================================================= */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const require = createRequire(join(ROOT, 'home', 'tools', 'noop.js'));
const { chromium } = require('playwright');
const PROJECT = join(ROOT, 'silver-city');

let pass = 0;
let fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`[PASS] ${name}${detail ? '  ' + detail : ''}`); }
  else { fail++; console.log(`[FAIL] ${name}  ${detail}`); }
}

/* ---------------------------------------------------------------- 靜態伺服器 */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
function startServer(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      let p = decodeURIComponent(url.pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = join(root, p);
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      const s = await stat(file).catch(() => null);
      if (!s || !s.isFile()) { res.writeHead(404).end('not found'); return; }
      const buf = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(buf);
    } catch (err) { res.writeHead(500).end(String(err)); }
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/* ------------------------------------------------------------ Chromium 啟動 */
function findChromium() {
  const cacheRoot = join(homedir(), 'AppData', 'Local', 'ms-playwright');
  if (existsSync(cacheRoot)) {
    const dirs = readdirSync(cacheRoot).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
    for (const d of dirs) {
      for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
        const exe = join(cacheRoot, d, rel);
        if (existsSync(exe)) return exe;
      }
    }
  }
  for (const exe of [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ]) if (existsSync(exe)) return exe;
  return null;
}

/* ------------------------------------------------------------------- 工具 */
async function forceHideModals(page) {
  await page.evaluate(() => {
    for (const m of document.querySelectorAll('.modal')) {
      const cs = getComputedStyle(m);
      if (cs.display !== 'none' && cs.visibility !== 'hidden' && !m.hasAttribute('hidden')) {
        m.setAttribute('hidden', '');
        m.style.display = '';
      }
    }
  });
  await page.waitForTimeout(150);
}
async function waitBoard(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#board .iso-tile').length === 49,
    null, { timeout: 20000 },
  );
  await page.waitForTimeout(500);
}
async function boot(page) {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  await page.evaluate(async () => {
    try {
      const m = await import('./js/storage.js');
      if (typeof m.setMeta === 'function') await m.setMeta('onboardingDone', true);
    } catch (e) { /* 忽略 */ }
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(900);
  await forceHideModals(page);
  await waitBoard(page);
}
/** 鏡頭狀態（scale / tx / ty） */
async function cam(page) {
  return page.evaluate(() => {
    const c = document.querySelector('.iso-camera');
    const m = new DOMMatrixReadOnly(getComputedStyle(c).transform);
    return { scale: m.a, tx: m.e, ty: m.f };
  });
}
/** 版面量測（#board-wrap 是否貼齊視口 + 是否零捲動） */
async function layout(page) {
  return page.evaluate(() => {
    const wrap = document.getElementById('board-wrap');
    const r = wrap.getBoundingClientRect();
    return {
      left: r.left, right: r.right, iw: window.innerWidth, ih: window.innerHeight,
      sh: document.documentElement.scrollHeight, bsh: document.body.scrollHeight,
      tiles: document.querySelectorAll('#board .iso-tile').length,
    };
  });
}
/** 某格菱形中心的螢幕座標 */
async function tileCenter(page, row, col) {
  return page.evaluate(([r, c]) => {
    const t = document.querySelector(`#board .iso-tile[data-row="${r}"][data-col="${c}"]`);
    if (!t) return null;
    const b = t.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, [row, col]);
}
/**
 * 單指拖移棋盤（dx / dy 為螢幕像素）。
 * ★ 滑鼠無法離開視窗 → 以「多段拖曳」累積位移（等同真人拖到邊緣再重新拖）。
 * ★ 每段都避開右下角的縮放鈕（避免誤觸縮放）。
 */
async function dragBy(page, dx, dy) {
  const geo = await page.evaluate(() => {
    const w = document.getElementById('board-wrap').getBoundingClientRect();
    return { iw: window.innerWidth, ih: window.innerHeight, wt: w.top, wb: w.bottom };
  });
  const yTop = Math.max(4, geo.wt + 12);
  const yBottom = Math.min(geo.ih - 4, geo.wb - 70);   // ★ 避開右下角縮放鈕
  let movedX = 0;
  let movedY = 0;
  for (let seg = 0; seg < 16; seg++) {
    const rx = dx - movedX;
    const ry = dy - movedY;
    if (Math.abs(rx) < 2 && Math.abs(ry) < 2) break;
    // 起點：往目標方向預留足夠的位移空間
    let sx = geo.iw / 2;
    if (rx < 0) sx = Math.min(geo.iw - 4, 4 - rx);
    else if (rx > 0) sx = Math.max(4, geo.iw - 4 - rx);
    let sy = (yTop + yBottom) / 2;
    if (ry < 0) sy = Math.min(yBottom, yTop - ry);
    else if (ry > 0) sy = Math.max(yTop, yBottom - ry);
    const stepX = Math.max(-(sx - 4), Math.min(geo.iw - 4 - sx, rx));
    const stepY = Math.max(-(sy - yTop), Math.min(yBottom - sy, ry));
    if (Math.abs(stepX) < 2 && Math.abs(stepY) < 2) break;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(sx + (stepX * i) / steps, sy + (stepY * i) / steps);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    movedX += stepX;
    movedY += stepY;
    await page.waitForTimeout(520);          // ★ 等 suppressClick 的 400ms 視窗過去
  }
}
/** 把某格拖進畫面中央（受 Clamp 限制時會反覆修正；已在畫面內就停） */
async function dragTileToCenter(page, row, col) {
  for (let i = 0; i < 6; i++) {
    const box = await page.locator('#board-wrap').boundingBox();
    const target = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const cur = await tileCenter(page, row, col);
    if (!cur) return null;
    const inside = cur.x > box.x + 4 && cur.x < box.x + box.width - 4
      && cur.y > box.y + 4 && cur.y < box.y + box.height - 4;
    if (inside) return cur;
    await dragBy(page, target.x - cur.x, target.y - cur.y);
  }
  return tileCenter(page, row, col);
}
/** 記事 → 記一筆 → 先放倉庫（產生一棟可放置的建築） */
async function makeWarehouseItem(page, catText, nameText) {
  await page.click('#btn-note');
  await page.waitForSelector('#note-cats .note__cat', { state: 'visible' });
  await page.waitForTimeout(300);
  await page.locator('#note-cats .note__cat', { hasText: catText }).first().click();
  await page.waitForTimeout(500);
  const input = page.locator('#note-modal input[type="text"]:visible').first();
  if (await input.count()) { await input.fill(nameText); await page.waitForTimeout(150); }
  await page.locator('#note-modal button', { hasText: '記下來' }).first().click();
  await page.waitForTimeout(1200);
  const store = page.locator('#note-foot button', { hasText: '先放倉庫' }).first();
  const got = (await store.count()) > 0 && (await store.isVisible());
  if (got) {
    await store.click();
    await page.waitForTimeout(600);
  }
  await forceHideModals(page);
  return got;
}
/** 從倉庫取一棟建築 → 進入放置模式 */
async function enterPlacing(page) {
  await page.waitForTimeout(300);
  await page.click('#btn-left');
  await page.waitForSelector('#warehouse-list .collect-cell', { state: 'visible', timeout: 8000 });
  await page.waitForTimeout(300);
  await page.locator('#warehouse-list .collect-cell').first().click();
  await page.waitForTimeout(700);
}

/* ------------------------------------------------------------------- 主流程 */
const server = await startServer(PROJECT);
const port = server.address().port;
const BASE = `http://127.0.0.1:${port}/index.html`;
const exe = findChromium();
console.log(`伺服器：${BASE}`);
console.log(`Chromium：${exe}`);
mkdirSync(join(ROOT, '.tmp'), { recursive: true });
const browser = await chromium.launch({ executablePath: exe, args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];

try {
  /* ================= 手機 375×667 ================= */
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('M:' + m.text()); });
  page.on('pageerror', (e) => errors.push('M:pageerror: ' + e.message));

  await boot(page);

  /* ---------- ① 全幅無邊框 + 零捲動 + 49 格 ---------- */
  const lay = await layout(page);
  check('①-1 手機 #board-wrap 左右貼齊視口（left=0、right≈innerWidth）',
    lay.left === 0 && Math.abs(lay.right - lay.iw) <= 1,
    `left=${lay.left} right=${lay.right} iw=${lay.iw}`);
  check('①-2 手機零頁面捲動（scrollHeight === innerHeight）',
    lay.sh <= lay.ih + 1 && lay.bsh <= lay.ih + 1, `sh=${lay.sh} ih=${lay.ih}`);
  check('①-3 棋盤為 7×7（49 格）', lay.tiles === 49, `${lay.tiles} 格`);

  /* ---------- ② 預設 1.60x → 3.20x → (6,6) 放置 ---------- */
  let c0 = await cam(page);
  check('②-1 手機預設 scale = 1.60x', Math.abs(c0.scale - 1.6) < 0.001, `scale=${c0.scale}`);

  const gotItem = await makeWarehouseItem(page, '運動', '散步');
  check('②-2 記事產生一棟可放置建築（先放倉庫）', gotItem);

  await enterPlacing(page);
  const placing = await page.evaluate(() => document.getElementById('board').classList.contains('is-placing'));
  check('②-3 已進入放置模式', placing);

  for (let i = 0; i < 8; i++) {
    await page.click('#iso-zoom button[data-zoom="in"]');
    await page.waitForTimeout(130);
  }
  const c1 = await cam(page);
  check('②-4 可放大到 3.20x', Math.abs(c1.scale - 3.2) < 0.001, `scale=${c1.scale}`);

  // 拖移 → (6,6) 角落格位拖到視窗中央 → 點擊放置
  const at = await dragTileToCenter(page, 6, 6);
  check('②-5 (6,6) 角落格位可拖進畫面', !!at, at ? `x=${Math.round(at.x)} y=${Math.round(at.y)}` : '找不到格位');
  if (at) {
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(900);
  }
  const placed = await page.evaluate(async () => {
    const m = await import('./js/storage.js');
    const rows = await m.getGrid();
    return rows.some((g) => g.row === 6 && g.col === 6);
  });
  check('②-6 建築成功放置在 (6,6)', placed === true);

  // 拖到另外三個角落（驗證 Clamp 不會卡死、四個角落都拖得進來）
  for (const [r, c] of [[0, 0], [0, 6], [6, 0]]) {
    const p = await dragTileToCenter(page, r, c);
    const box = await page.locator('#board-wrap').boundingBox();
    const inside = p && p.x > box.x - 2 && p.x < box.x + box.width + 2
      && p.y > box.y - 2 && p.y < box.y + box.height + 2;
    check(`②-7 角落 (${r},${c}) 拖曳可進畫面（Clamp 不卡死）`, !!inside,
      p ? `x=${Math.round(p.x)} y=${Math.round(p.y)}` : 'null');
  }

  /* ---------- ③ 城鎮自訂命名 ---------- */
  await page.click('#btn-city-name');
  await page.waitForSelector('#city-name-modal:not([hidden])', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.fill('#city-name-input', '金門長者之城');
  await page.click('#city-name-save');
  await page.waitForTimeout(700);
  const name1 = ((await page.textContent('#city-name-text')) || '').trim();
  check('③-1 命名後主畫面標題即時更新', name1 === '金門長者之城', name1);

  const stored = await page.evaluate(async () => {
    const m = await import('./js/storage.js');
    return await m.getCityName();
  });
  check('③-2 名稱存於 meta.profile.cityName', stored === '金門長者之城', String(stored));

  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1600);
  const name2 = ((await page.textContent('#city-name-text')) || '').trim();
  check('③-3 重整後名稱仍保留', name2 === '金門長者之城', name2);

  // 留空儲存 → 恢復預設「我的城市」
  await page.click('#btn-city-name');
  await page.waitForSelector('#city-name-modal:not([hidden])', { timeout: 8000 });
  await page.waitForTimeout(250);
  await page.fill('#city-name-input', '   ');
  await page.click('#city-name-save');
  await page.waitForTimeout(700);
  const name3 = ((await page.textContent('#city-name-text')) || '').trim();
  check('③-4 留空儲存 → 恢復預設「我的城市」', name3 === '我的城市', name3);

  await ctx.close();

  /* ================= 桌機 1280×800 ================= */
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page2 = await ctx2.newPage();
  page2.on('console', (m) => { if (m.type() === 'error') errors.push('D:' + m.text()); });
  page2.on('pageerror', (e) => errors.push('D:pageerror: ' + e.message));

  await boot(page2);
  const lay2 = await layout(page2);
  check('①-4 桌機 #board-wrap 左右貼齊視口（left=0、right≈innerWidth）',
    lay2.left === 0 && Math.abs(lay2.right - lay2.iw) <= 1,
    `left=${lay2.left} right=${lay2.right} iw=${lay2.iw}`);
  check('①-5 桌機零頁面捲動（scrollHeight === innerHeight）',
    lay2.sh <= lay2.ih + 1 && lay2.bsh <= lay2.ih + 1, `sh=${lay2.sh} ih=${lay2.ih}`);
  check('①-6 桌機棋盤為 49 格', lay2.tiles === 49, `${lay2.tiles} 格`);
  const c2 = await cam(page2);
  check('②-8 桌機預設 scale = 1.15x', Math.abs(c2.scale - 1.15) < 0.001, `scale=${c2.scale}`);
  await ctx2.close();

  /* ================= ④ console.error ================= */
  check('④ 0 console.error / pageerror', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  fail++;
  console.log(`[FAIL] 主流程例外：${err && err.stack ? err.stack : err}`);
} finally {
  await browser.close();
  server.close();
}

console.log(`\n總計：${pass} 項通過、${fail} 項未通過`);
process.exit(fail ? 1 : 0);
