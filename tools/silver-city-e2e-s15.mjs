/**
 * tools/silver-city-e2e-s15.mjs — V44 實機驗收
 * ---------------------------------------------------------------------------
 * 覆蓋：
 *   ① 縮小到 0.80x → 單指左右拖移 80px → tx 確實改變（不再鎖死 0）
 *      → 大幅拖移受 hardCapX 限制，島嶼不會整座滑出畫面
 *   ② 點底部「🤝 合併」→ 開啟「選擇合併」彈窗 → 合併其中一組
 *      → 只合併該組（金幣 +20）、另一組保留 → 關彈窗後立刻拖移 tx/ty 確實變化
 *   ③ 「✨ 全部一鍵合併」→ 剩餘組別合併 → 合併後仍可拖移
 *   ④ 滿地防死鎖：49 格全滿（含 1 組可合併）＋倉庫 1 棟 → 左下顯示「🤝 合併」
 *      → 合併 1 組騰空後切回「📦 蓋房子 (1)」；49 格全滿且 0 可合併 →「📦 地已滿」＋提示
 *   ⑤ 0 console.error
 *
 * 用法：node tools/silver-city-e2e-s15.mjs > .tmp/e2e-s15.log
 * ★ 放在根目錄 tools/ → 借用兄弟專案 home/node_modules 的 playwright，
 *   silver-city/ 本體維持 100% 零 npm 相依。
 * ========================================================================= */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const require = createRequire(join(ROOT, 'home', 'tools', 'noop.js'));
const { chromium } = require('playwright');
const PROJECT = join(ROOT, 'silver-city');

let pass = 0;
let fail = 0;
const LOG = [];
function check(name, ok, detail = '') {
  const line = ok ? `[PASS] ${name}${detail ? '  ' + detail : ''}` : `[FAIL] ${name}  ${detail}`;
  LOG.push(line);
  console.log(line);
  if (ok) pass++; else fail++;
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
  await page.waitForTimeout(400);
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
/** 找一個落在棋盤視窗內、且不會壓到提醒框 / 縮放鈕的拖曳起點 */
async function pickDragStart(page) {
  return page.evaluate(() => {
    const wrap = document.getElementById('board-wrap').getBoundingClientRect();
    const cands = [];
    for (let fx = 0.15; fx <= 0.85; fx += 0.14) {
      for (let fy = 0.2; fy <= 0.8; fy += 0.2) {
        cands.push({ x: wrap.left + wrap.width * fx, y: wrap.top + wrap.height * fy });
      }
    }
    for (const c of cands) {
      const el = document.elementFromPoint(c.x, c.y);
      if (!el) continue;
      if (el.closest('.iso-remind') || el.closest('.iso-zoom')) continue;
      if (!el.closest('#board-wrap')) continue;          // ★ 必須真的落在棋盤視窗內
      return c;
    }
    return null;
  });
}
/** 單指拖移（單一手勢：down → 多步 move → up） */
async function dragOnce(page, dx, dy) {
  const s = await pickDragStart(page);
  if (!s) return null;
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(s.x + (dx * i) / steps, s.y + (dy * i) / steps);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(150);
  return s;
}
/** 關掉「選擇合併」彈窗（Esc） */
async function closeMergeModal(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const hidden = await page.evaluate(() => document.getElementById('merge-modal').hidden);
  if (!hidden) {
    await page.click('#merge-close');
    await page.waitForTimeout(300);
  }
}
/** 大幅拖移（多段累積；每段都避開縮放鈕） */
async function dragFar(page, dx, dy) {
  const geo = await page.evaluate(() => {
    const w = document.getElementById('board-wrap').getBoundingClientRect();
    return { iw: window.innerWidth, ih: window.innerHeight, wt: w.top, wb: w.bottom };
  });
  const yTop = Math.max(4, geo.wt + 12);
  const yBottom = Math.min(geo.ih - 4, geo.wb - 80);
  let movedX = 0;
  let movedY = 0;
  for (let seg = 0; seg < 12; seg++) {
    const rx = dx - movedX;
    const ry = dy - movedY;
    if (Math.abs(rx) < 2 && Math.abs(ry) < 2) break;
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
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(sx + (stepX * i) / steps, sy + (stepY * i) / steps);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    movedX += stepX;
    movedY += stepY;
    await page.waitForTimeout(120);
  }
}
/** 島嶼（.iso-camera）與棋盤視窗是否仍有交集 */
async function islandVisible(page) {
  return page.evaluate(() => {
    const cam = document.querySelector('.iso-camera').getBoundingClientRect();
    const wrap = document.getElementById('board-wrap').getBoundingClientRect();
    const overlapX = Math.min(cam.right, wrap.right) - Math.max(cam.left, wrap.left);
    const overlapY = Math.min(cam.bottom, wrap.bottom) - Math.max(cam.top, wrap.top);
    return { overlapX, overlapY, visible: overlapX > 4 && overlapY > 4 };
  });
}
/** 寫入棋盤（清空後依規格放入） */
async function seedGrid(page, cells, warehouse = 0) {
  await page.evaluate(async ([cs, wh]) => {
    const m = await import('./js/storage.js');
    const u = await import('./js/ui.js');
    const all = await m.getGrid();
    for (const g of all) await m.removeGridCell(g.row, g.col);
    let t = Date.now();
    for (const c of cs) {
      t += 10;
      await m.putGridCell({
        row: c[0], col: c[1], type: c[2], level: c[3],
        placedAt: t, mergedCount: 0, sourceLogId: null,
      });
    }
    for (let i = 0; i < wh; i++) {
      await m.addWarehouseItem({ type: 'water', level: 1, grantedAt: Date.now() });
    }
    await u.renderAll();
  }, [cells, warehouse]);
  await page.waitForTimeout(600);
}
/** 棋盤上的建築摘要 */
async function gridSummary(page) {
  return page.evaluate(async () => {
    const m = await import('./js/storage.js');
    const rows = await m.getGrid();
    const p = await m.getProfile();
    const key = {};
    for (const r of rows) {
      const k = `${r.type}_${r.level}`;
      key[k] = (key[k] || 0) + 1;
    }
    return { count: rows.length, key, coins: p.coins, totalCoins: p.totalCoins };
  });
}
/** 底部左鍵文字 */
async function leftLabel(page) {
  return ((await page.textContent('#btn-left')) || '').trim();
}

/* ------------------------------------------------------------ 產生測試棋盤 */
const TYPES = ['medicine', 'water', 'vault', 'garden', 'social', 'wellness'];
/** 49 格：6 類 × Lv.4 ×4（Lv.4 不可合併）＋ 6 類 × Lv.1/2/3 各 1 ＝ 42 格（無可合併組） */
function fullCells(extraWaterLv1) {
  const cells = [];
  let i = 0;
  const push = (t, lv) => { cells.push([i % 7, Math.floor(i / 7), t, lv]); i++; };
  for (const t of TYPES) for (let k = 0; k < 4; k++) push(t, 4);        // 24
  for (const t of TYPES) for (const lv of [1, 2, 3]) push(t, lv);       // 18 → 42
  for (let k = 0; k < (extraWaterLv1 ? 5 : 6); k++) push('medicine', 4); // → 47 / 48
  if (extraWaterLv1) push('water', 1);                                   // → 48（water Lv.1 共 2 棟 = 1 組）
  push('garden', 4);                                                     // → 49
  return cells;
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
  /* ================= ① 0.80x 拖移（不再鎖死） ================= */
  const ctxA = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const pageA = await ctxA.newPage();
  pageA.on('console', (m) => { if (m.type() === 'error') errors.push('A:' + m.text()); });
  pageA.on('pageerror', (e) => errors.push('A:pageerror: ' + e.message));
  await boot(pageA);

  for (let i = 0; i < 4; i++) {
    await pageA.click('#iso-zoom button[data-zoom="out"]');
    await pageA.waitForTimeout(120);
  }
  const c0 = await cam(pageA);
  check('①-1 可縮小到 0.80x', Math.abs(c0.scale - 0.8) < 0.001, `scale=${c0.scale}`);

  await dragOnce(pageA, 80, 0);
  const c1 = await cam(pageA);
  check('①-2 0.80x 單指拖移 80px → tx 確實改變（不再鎖死 0）',
    Math.abs(c1.tx - c0.tx) > 40, `tx ${c0.tx.toFixed(1)} → ${c1.tx.toFixed(1)}`);

  await dragFar(pageA, 900, 0);
  const c2 = await cam(pageA);
  const vis = await islandVisible(pageA);
  check('①-3 大幅拖移受 hardCapX 限制（tx 不失控）',
    c2.tx <= c1.tx + 400 && c2.tx < 900, `tx=${c2.tx.toFixed(1)}`);
  check('①-4 大幅拖移後島嶼仍在畫面內（不會拖出螢幕找不到）', vis.visible,
    `overlapX=${vis.overlapX.toFixed(0)}`);
  await ctxA.close();

  /* ================= ② 選擇合併彈窗（只合併該組） ================= */
  const ctxB = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const page = await ctxB.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('B:' + m.text()); });
  page.on('pageerror', (e) => errors.push('B:pageerror: ' + e.message));
  await boot(page);

  /* ================= ② 選擇合併彈窗（只合併該組） ================= */
  await seedGrid(page, [[0, 0, 'water', 1], [0, 1, 'water', 1], [1, 0, 'garden', 1], [1, 1, 'garden', 1]], 0);
  const before = await gridSummary(page);
  check('②-0 已放入 2 組可合併建築（water ×2、garden ×2）',
    before.count === 4 && before.key.water_1 === 2 && before.key.garden_1 === 2,
    JSON.stringify(before.key));

  await page.click('#btn-left');
  await page.waitForSelector('#merge-modal:not([hidden])', { timeout: 8000 });
  await page.waitForTimeout(400);
  const rows = await page.locator('#merge-list .merge__row').count();
  check('②-1 點「🤝 合併」開啟選擇合併彈窗（列出 2 組）', rows === 2, `${rows} 列`);
  const preview = ((await page.textContent('#merge-list')) || '').replace(/\s+/g, ' ');
  check('②-2 每列有縮圖 / 名稱 / 升級預告 / 棟數 / 金幣',
    /Lv\.1 → Lv\.2/.test(preview) && /場上 2 棟/.test(preview) && /20 🪙/.test(preview),
    preview.slice(0, 90));

  await page.locator('#merge-list .merge__row .merge__btn').first().click();
  await page.waitForTimeout(1200);
  const after1 = await gridSummary(page);
  check('②-3 只合併該組（另一組保留）',
    after1.count === 3 && (after1.key.water_1 || 0) === 0
    && after1.key.water_2 === 1 && after1.key.garden_1 === 2,
    JSON.stringify(after1.key));
  check('②-4 金幣正確增加（+20）',
    after1.coins === before.coins + 20 && after1.totalCoins === before.totalCoins + 20,
    `coins ${before.coins} → ${after1.coins}`);
  const rows2 = await page.locator('#merge-list .merge__row').count();
  check('②-5 合併後彈窗列表即時刷新（剩 1 組）', rows2 === 1, `${rows2} 列`);

  await closeMergeModal(page);
  const beforeDrag = await cam(page);
  await dragOnce(page, 90, 40);
  const afterDrag = await cam(page);
  check('②-6 ★ 合併後關彈窗立刻拖移：tx / ty 確實變化',
    Math.abs(afterDrag.tx - beforeDrag.tx) > 40 && Math.abs(afterDrag.ty - beforeDrag.ty) > 15,
    `tx ${beforeDrag.tx.toFixed(1)}→${afterDrag.tx.toFixed(1)} / ty ${beforeDrag.ty.toFixed(1)}→${afterDrag.ty.toFixed(1)}`);

  /* ================= ③ 全部一鍵合併 ================= */
  await page.click('#btn-left');
  await page.waitForSelector('#merge-modal:not([hidden])', { timeout: 8000 });
  await page.waitForTimeout(350);
  const before2 = await gridSummary(page);
  await page.click('#merge-all');
  await page.waitForTimeout(1600);
  const after2 = await gridSummary(page);
  check('③-1 ✨ 全部一鍵合併：剩餘組別也合併（金幣再 +20）',
    after2.count === 2 && after2.key.garden_2 === 1 && after2.coins === before2.coins + 20,
    `count=${after2.count} coins ${before2.coins}→${after2.coins}`);
  const modalClosed = await page.evaluate(() => document.getElementById('merge-modal').hidden);
  check('③-2 全部合併後彈窗自動關閉', modalClosed === true);
  const beforeDrag2 = await cam(page);
  await dragOnce(page, 70, 30);
  const afterDrag2 = await cam(page);
  check('③-3 ★ 全部合併後仍可拖移',
    Math.abs(afterDrag2.tx - beforeDrag2.tx) > 30 && Math.abs(afterDrag2.ty - beforeDrag2.ty) > 12,
    `tx ${beforeDrag2.tx.toFixed(1)}→${afterDrag2.tx.toFixed(1)}`);
  await ctxB.close();

  /* ================= ④ 滿地防死鎖 ================= */
  const ctxC = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const pageC = await ctxC.newPage();
  pageC.on('console', (m) => { if (m.type() === 'error') errors.push('C:' + m.text()); });
  pageC.on('pageerror', (e) => errors.push('C:pageerror: ' + e.message));
  await boot(pageC);

  await seedGrid(pageC, fullCells(true), 1);
  const label1 = await leftLabel(pageC);
  check('④-1 49 格全滿（含 1 組可合併）＋倉庫 1 棟 → 左下顯示「🤝 合併」而非「蓋房子」',
    /🤝 合併/.test(label1) && !/蓋房子/.test(label1), label1);

  await pageC.click('#btn-left');
  await pageC.waitForSelector('#merge-modal:not([hidden])', { timeout: 8000 });
  await pageC.waitForTimeout(350);
  await pageC.locator('#merge-list .merge__row .merge__btn').first().click();
  await pageC.waitForTimeout(1400);
  await closeMergeModal(pageC);
  const label2 = await leftLabel(pageC);
  check('④-2 合併 1 組騰出空位 → 左下自動切回「📦 蓋房子 (1)」',
    /蓋房子 \(1\)/.test(label2), label2);

  await seedGrid(pageC, fullCells(false), 0);
  await closeMergeModal(pageC);
  const label3 = await leftLabel(pageC);
  check('④-3 49 格全滿且 0 可合併＋倉庫 1 棟 → 顯示「📦 地已滿」',
    /地已滿/.test(label3), label3);
  await pageC.click('#btn-left');
  await pageC.waitForTimeout(700);
  const toastText = ((await pageC.textContent('#toast')) || '').trim();
  check('④-4 點「📦 地已滿」有溫和提示（教怎麼騰空位）',
    /49 格都蓋滿囉/.test(toastText), toastText.slice(0, 40));
  const modalOpen = await pageC.evaluate(() => !document.getElementById('merge-modal').hidden);
  check('④-5 沒有可合併時不會開空視窗', modalOpen === false);
  await ctxC.close();

  /* ================= ⑤ console.error ================= */
  check('⑤-1 0 console.error', errors.length === 0, errors.slice(0, 4).join(' | '));
} catch (err) {
  fail++;
  const msg = `[FAIL] 例外：${err && err.message}`;
  LOG.push(msg);
  console.log(msg);
} finally {
  await browser.close();
  server.close();
  LOG.push('');
  LOG.push(`總計：${pass} 通過 / ${fail} 未通過`);
  console.log(`\n總計：${pass} 通過 / ${fail} 未通過`);
  mkdirSync(join(ROOT, '.tmp'), { recursive: true });
  writeFileSync(join(ROOT, '.tmp', 'e2e-s15.log'), LOG.join('\n'), 'utf8');
}

process.exit(fail > 0 ? 1 : 0);
