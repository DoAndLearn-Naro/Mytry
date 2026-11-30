/**
 * tools/silver-city-e2e-cam.mjs — 「1.22x 鏡頭拖移縮放 ＋ 逆等距精準點擊 ＋ NPC 獨立步道」實機驗收
 * ---------------------------------------------------------------------------
 * 覆蓋（375×667 手機視口）：
 *   ① 預設 scale = 1.22、scrollHeight === innerHeight（零捲動）
 *   ② 鄰居在 #npc-walkway 獨立步道；縮放／拖移時鄰居位置不動；氣泡橫向單行；點擊可關心朋友
 *   ③ ＋ 放大、單指拖移 40px 不誤觸建築、受 Clamp 限制、↺ 歸位
 *   ④ 夾心情境：(1,2)(3,2)(2,1)(2,3) 放滿 Lv.4 → 1.22x 與 1.7x＋拖移後皆 100% 點中 (2,2) 並蓋房
 *   ⑤ 開啟 ☰ 選單時全區零穿透（含縮放鈕與 #npc-walkway）；0 console.error
 *
 * 用法：node tools/silver-city-e2e-cam.mjs > .tmp/e2e-cam.log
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
        m.style.display = '';   /* ★ 清掉 inline style → 之後仍可再次開啟 */
      }
    }
  });
  await page.waitForTimeout(150);
}
async function waitBoard(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#board .iso-tile').length === 25,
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
  await page.waitForTimeout(700);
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
/** 棋盤相關幾何（用 CSS 變數推導，與 board-iso.js 同公式） */
async function geo(page) {
  return page.evaluate(() => {
    const wrap = document.getElementById('board-wrap');
    const cs = getComputedStyle(document.getElementById('board'));
    const stageW = parseFloat(cs.getPropertyValue('--iso-w')) || 0;
    const stageH = parseFloat(cs.getPropertyValue('--iso-h')) || 0;
    return { wrapW: wrap.clientWidth, wrapH: wrap.clientHeight, stageW, stageH };
  });
}
/** 某格菱形中心的螢幕座標 */
async function cellPoint(page, row, col) {
  return page.evaluate(([r, c]) => {
    const t = document.querySelector(`#board .iso-tile[data-row="${r}"][data-col="${c}"]`);
    if (!t) return null;
    const b = t.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, [row, col]);
}
/** 朋友 NPC 的螢幕座標 */
async function friendPoint(page) {
  return page.evaluate(() => {
    const f = document.querySelector('#npc-walkway .friend');
    if (!f) return null;
    const b = f.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left, top: b.top };
  });
}
/** 直接寫入 grid store（夾心情境） */
async function seedClampGrid(page) {
  await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('silver-city-db');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const info = db.transaction('grid', 'readonly').objectStore('grid');
    const keyPath = info.keyPath;
    await new Promise((res, rej) => {
      const tx = db.transaction('grid', 'readwrite');
      const st = tx.objectStore('grid');
      st.clear();
      const put = (row, col, type, level) => {
        const v = { row, col, type, level, placedAt: Date.now() };
        if (keyPath && !st.autoIncrement) v[keyPath] = `${row}-${col}`;
        st.put(v);
      };
      put(1, 2, 'garden', 4);
      put(3, 2, 'garden', 4);
      put(2, 1, 'garden', 4);
      put(2, 3, 'garden', 4);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    db.close();
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(700);
  await forceHideModals(page);
  await waitBoard(page);
}
/** 記事 → 記一筆 → 先放倉庫（產生一棟可放置的建築） */
async function makeWarehouseItem(page, catText, nameText) {
  await page.click('#btn-note');
  await page.waitForSelector('#note-cats .note__cat', { state: 'visible' });
  await page.waitForTimeout(250);
  await page.locator('#note-cats .note__cat', { hasText: catText }).first().click();
  await page.waitForTimeout(450);
  const next = page.locator('#note-modal button', { hasText: '下一步' });
  if (await next.count() && await next.first().isVisible()) {
    await next.first().click();
    await page.waitForTimeout(350);
  }
  const input = page.locator('#note-modal input[type="text"]:visible').first();
  if (await input.count()) { await input.fill(nameText); await page.waitForTimeout(150); }
  await page.locator('#note-modal button', { hasText: '記下來' }).first().click();
  await page.waitForTimeout(1000);
  const store = page.locator('#note-foot button', { hasText: '先放倉庫' }).first();
  const got = await store.count() && await store.isVisible();
  if (got) {
    await store.click();
    await page.waitForTimeout(500);
  }
  await forceHideModals(page);
  return !!got;
}
/** 從倉庫取一棟建築 → 進入放置模式 */
async function enterPlacing(page) {
  await page.waitForTimeout(400);
  await page.click('#btn-left');
  await page.waitForSelector('#warehouse-list .collect-cell', { state: 'visible', timeout: 8000 });
  await page.waitForTimeout(300);
  await page.locator('#warehouse-list .collect-cell').first().click();
  await page.waitForTimeout(600);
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
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('A:' + m.text()); });
  page.on('pageerror', (e) => errors.push('A:pageerror: ' + e.message));

  /* ============ 情境 ①：版面 + 預設 1.22x + 零捲動 ============ */
  await boot(page);
  const lay = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    ih: window.innerHeight,
    bh: document.body.scrollHeight,
  }));
  check('① 手機 375×667 零捲動（scrollHeight === innerHeight）',
    lay.sh === lay.ih && lay.bh === lay.ih, JSON.stringify(lay));

  const c0 = await cam(page);
  check('① 手機預設鏡頭 scale = 1.22', Math.abs(c0.scale - 1.22) < 0.001, `scale=${c0.scale}`);
  check('① 預設鏡頭置中（tx = ty = 0）', Math.abs(c0.tx) < 0.5 && Math.abs(c0.ty) < 0.5, `tx=${c0.tx},ty=${c0.ty}`);

  /* ============ 情境 ②：NPC 獨立步道 ============ */
  const walkInfo = await page.evaluate(() => {
    const w = document.getElementById('npc-walkway');
    const f = document.getElementById('friends');
    const cs = getComputedStyle(w);
    return {
      exists: !!w, hasFriends: !!f && w.contains(f),
      z: cs.zIndex, pos: cs.position, ov: cs.overflow, h: w.getBoundingClientRect().height,
      friendCount: document.querySelectorAll('#npc-walkway .friend').length,
    };
  });
  check('② #npc-walkway 存在且為 #friends 的父層', walkInfo.exists && walkInfo.hasFriends, JSON.stringify(walkInfo));
  check('② #npc-walkway z-index 15 / position relative / overflow visible',
    walkInfo.z === '15' && walkInfo.pos === 'relative' && walkInfo.ov === 'visible', JSON.stringify(walkInfo));
  check('② 步道高度精簡（58–66px）', walkInfo.h >= 58 && walkInfo.h <= 66, `h=${walkInfo.h}`);

  // 沒有朋友 → 新增一位（自己加的朋友立刻解鎖）
  if (walkInfo.friendCount === 0) {
    await page.click('#btn-menu');
    await page.waitForTimeout(400);
    await page.locator('#menu-list .menu__item', { hasText: '朋友名單' }).first().click();
    await page.waitForTimeout(500);
    await page.click('#friends-add');
    await page.waitForTimeout(400);
    await page.fill('#friend-name', '王阿姨');
    await page.click('#friend-save');
    await page.waitForTimeout(800);
    await forceHideModals(page);
  }
  const fp0 = await friendPoint(page);
  check('② 鄰居出現在獨立步道（#npc-walkway .friend）', !!fp0, fp0 ? `x=${fp0.x}` : 'no friend');

  // 縮放 + 拖移 → 鄰居位置不動
  await page.click('.iso-zoom__btn[data-zoom="in"]');
  await page.waitForTimeout(300);
  const c1 = await cam(page);
  const fp1 = await friendPoint(page);
  check('② ＋ 放大 0.25x（1.22 → 1.47）', Math.abs(c1.scale - 1.47) < 0.001, `scale=${c1.scale}`);
  check('② 縮放時鄰居位置完全不動',
    fp0 && fp1 && Math.abs(fp0.left - fp1.left) < 0.5 && Math.abs(fp0.top - fp1.top) < 0.5,
    fp0 && fp1 ? `${fp0.left},${fp0.top} → ${fp1.left},${fp1.top}` : 'n/a');

  /* ============ 情境 ③：拖移（不誤觸）＋ Clamp ＋ ↺ 歸位 ============ */
  const boardBox = await page.evaluate(() => {
    const b = document.getElementById('board-wrap').getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.mouse.move(boardBox.x, boardBox.y);
  await page.mouse.down();
  await page.mouse.move(boardBox.x + 40, boardBox.y + 30, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const c2 = await cam(page);
  check('③ 單指拖移 40px 生效（tx 改變）', Math.abs(c2.tx - c1.tx) > 5, `tx=${c2.tx}`);
  const bmodal = await page.evaluate(() => {
    const m = document.getElementById('building-modal');
    return m ? !m.hasAttribute('hidden') : false;
  });
  check('③ 拖移 40px 不誤觸建築（未開詳情視窗）', bmodal === false, `buildingModal=${bmodal}`);
  const fp2 = await friendPoint(page);
  check('③ 拖移時鄰居位置不動',
    fp0 && fp2 && Math.abs(fp0.left - fp2.left) < 0.5 && Math.abs(fp0.top - fp2.top) < 0.5,
    fp0 && fp2 ? `${fp0.left},${fp0.top} → ${fp2.left},${fp2.top}` : 'n/a');

  // 大幅拖移 → 受 Clamp 限制
  const g = await geo(page);
  const maxTx = Math.max(g.wrapW * 0.4, (g.stageW * c2.scale - g.wrapW) / 2 + g.wrapW * 0.5);
  const maxTy = Math.max(g.wrapH * 0.4, (g.stageH * c2.scale - g.wrapH) / 2 + g.wrapH * 0.5);
  await page.mouse.move(boardBox.x, boardBox.y);
  await page.mouse.down();
  await page.mouse.move(boardBox.x - 600, boardBox.y - 600, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const c3 = await cam(page);
  check('③ 大幅拖移受 Clamp 限制（|tx| ≤ maxTx、|ty| ≤ maxTy）',
    Math.abs(c3.tx) <= maxTx + 1 && Math.abs(c3.ty) <= maxTy + 1,
    `tx=${c3.tx.toFixed(1)}/${maxTx.toFixed(1)} ty=${c3.ty.toFixed(1)}/${maxTy.toFixed(1)}`);

  // ↺ 歸位
  await page.click('.iso-zoom__btn[data-zoom="reset"]');
  await page.waitForTimeout(300);
  const c4 = await cam(page);
  check('③ ↺ 還原預設縮放並置中（1.22 / 0 / 0）',
    Math.abs(c4.scale - 1.22) < 0.001 && Math.abs(c4.tx) < 0.5 && Math.abs(c4.ty) < 0.5,
    `scale=${c4.scale} tx=${c4.tx} ty=${c4.ty}`);

  /* ============ 情境 ④：夾心情境（1.22x 與 1.7x＋拖移）============ */
  await seedClampGrid(page);
  const clampState = await page.evaluate(() => ({
    buildings: document.querySelectorAll('#board .iso-building').length,
    empty22: !!document.querySelector('#board .iso-tile[data-row="2"][data-col="2"]'),
  }));
  check('④ 夾心佈局：4 棟 Lv.4 高樓 + (2,2) 空格', clampState.buildings === 4, JSON.stringify(clampState));

  // ── 4a：1.22x 直接點 (2,2) ──
  const gotA = await makeWarehouseItem(page, '運動', '公園散步 20 分鐘');
  check('④ 記事 → 先放倉庫（產生一棟待放置建築）', gotA === true, `got=${gotA}`);
  await enterPlacing(page);
  const placingState = await page.evaluate(() => ({
    placing: document.getElementById('board').classList.contains('is-placing'),
    muted: getComputedStyle(document.getElementById('npc-walkway')).visibility,
    sh: document.documentElement.scrollHeight, ih: window.innerHeight,
  }));
  check('④ 放置模式：步道平滑隱藏（visibility hidden）且頁面不跳動',
    placingState.muted === 'hidden' && placingState.sh === placingState.ih, JSON.stringify(placingState));

  const p22 = await cellPoint(page, 2, 2);
  check('④ 取到 (2,2) 菱形中心座標', !!p22, p22 ? JSON.stringify(p22) : 'null');
  await page.mouse.click(p22.x, p22.y);
  await page.waitForTimeout(900);
  const placed1 = await page.evaluate(() => ({
    at22: !!document.querySelector('#board .iso-building[data-brow="2"][data-bcol="2"]'),
    total: document.querySelectorAll('#board .iso-building').length,
  }));
  check('④ 1.22x：100% 精準點中 (2,2) 並成功蓋房', placed1.at22 === true && placed1.total === 5, JSON.stringify(placed1));

  // ── 4b：1.7x ＋ 拖移後再點 (2,2) ──
  await seedClampGrid(page);
  const gotB = await makeWarehouseItem(page, '保健', '量血壓');
  check('④ 第二次記事 → 先放倉庫', gotB === true, `got=${gotB}`);
  await enterPlacing(page);
  await page.click('.iso-zoom__btn[data-zoom="in"]');
  await page.click('.iso-zoom__btn[data-zoom="in"]');
  await page.waitForTimeout(300);
  const c5 = await cam(page);
  check('④ 1.7x 放大（1.22 + 2×0.25 = 1.72）', Math.abs(c5.scale - 1.72) < 0.001, `scale=${c5.scale}`);
  const bb2 = await page.evaluate(() => {
    const b = document.getElementById('board-wrap').getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.mouse.move(bb2.x, bb2.y);
  await page.mouse.down();
  await page.mouse.move(bb2.x - 55, bb2.y - 40, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const p22b = await cellPoint(page, 2, 2);
  await page.mouse.click(p22b.x, p22b.y);
  await page.waitForTimeout(900);
  const placed2 = await page.evaluate(() => ({
    at22: !!document.querySelector('#board .iso-building[data-brow="2"][data-bcol="2"]'),
    total: document.querySelectorAll('#board .iso-building').length,
  }));
  check('④ 1.7x ＋ 拖移後：100% 精準點中 (2,2) 並成功蓋房',
    placed2.at22 === true && placed2.total === 5, JSON.stringify(placed2));

  /* ============ 情境 ⑤：NPC 氣泡（橫向單行）+ 點擊關心 + 選單零穿透 ============ */
  await page.click('.iso-zoom__btn[data-zoom="reset"]');
  await page.waitForTimeout(300);
  const talk = await page.evaluate(async () => {
    const f = document.querySelector('#npc-walkway .friend');
    if (!f) return { none: true };
    const r = f.getBoundingClientRect();
    f.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    await new Promise((r2) => setTimeout(r2, 400));
    const t = document.getElementById('friend-talk');
    return { hidden: t.hasAttribute('hidden'), text: t.textContent };
  });
  check('⑤ 點擊鄰居可開啟關心視窗（單一行為）', talk.none || talk.hidden === false, JSON.stringify(talk));

  // 等 NPC 氣泡（每 8–12 秒輪流）
  let bubble = null;
  for (let i = 0; i < 30; i++) {
    bubble = await page.evaluate(() => {
      const b = document.querySelector('#npc-walkway .friend__bubble');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      return {
        ws: cs.whiteSpace, h: r.height, w: r.width,
        left: r.left, right: r.right, vw: window.innerWidth,
        pe: cs.pointerEvents, text: b.textContent,
      };
    });
    if (bubble) break;
    await page.waitForTimeout(1000);
  }
  check('⑤ NPC 氣泡出現且為橫向單行（nowrap / 單行高度）',
    !!bubble && bubble.ws === 'nowrap' && bubble.h < 46,
    bubble ? JSON.stringify(bubble) : 'no bubble');
  check('⑤ 氣泡不切出螢幕左右邊界、且不攔截點擊',
    !!bubble && bubble.left >= -1 && bubble.right <= bubble.vw + 1 && bubble.pe === 'none',
    bubble ? JSON.stringify(bubble) : 'no bubble');

  // 選單零穿透
  await page.click('#btn-menu');
  await page.waitForTimeout(600);
  const pierce = await page.evaluate(() => {
    const z = document.querySelector('.iso-zoom__btn');
    const f = document.querySelector('#npc-walkway .friend');
    const probe = (elm) => {
      if (!elm) return { none: true };
      const r = elm.getBoundingClientRect();
      const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { inMenu: !!(t && t.closest && t.closest('#menu-modal')), tag: t ? (t.id || t.className || t.tagName) : null };
    };
    return { zoom: probe(z), friend: probe(f) };
  });
  check('⑤ 開啟選單時縮放鈕零穿透（被選單蓋住）',
    pierce.zoom.none || pierce.zoom.inMenu === true, JSON.stringify(pierce.zoom));
  check('⑤ 開啟選單時 #npc-walkway 鄰居零穿透（被選單蓋住）',
    pierce.friend.none || pierce.friend.inMenu === true, JSON.stringify(pierce.friend));

  /* ============ ⑥ 0 console.error ============ */
  check('⑥ 全程 0 console.error', errors.length === 0, errors.slice(0, 5).join(' | '));

  await ctx.close();
} catch (err) {
  fail++;
  console.log(`[FAIL] 例外：${err && err.stack ? err.stack : err}`);
} finally {
  await browser.close();
  server.close();
}

console.log(`\n總計：${pass} 項通過，${fail} 項未通過`);
process.exit(fail ? 1 : 0);
