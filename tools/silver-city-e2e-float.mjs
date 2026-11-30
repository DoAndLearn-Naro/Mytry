/**
 * tools/silver-city-e2e-float.mjs — 「透明無地板 ＋ 統一微漂浮 ＋ 編輯框線」實機驗收
 * ---------------------------------------------------------------------------
 * 覆蓋：
 *   ① 一般瀏覽模式：無實體底板、無框線；建築具同步 iso-float 動畫；熱區 100% 靜止
 *   ② 放置／搬家模式：顯示 5×5 菱形對齊框線（空地淡虛線）；漂浮暫停
 *   ③ 0 棟空城：中央有引導提示
 *   ④ 打開選單：零穿透、0 console.error
 *
 * 用法：node tools/silver-city-e2e-float.mjs > .tmp/e2e-float.log
 * ★ 放在根目錄 tools/ → 借用兄弟專案 home/node_modules 的 playwright，
 *   silver-city/ 本體維持 100% 零 npm 相依。
 * ========================================================================= */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { existsSync, readdirSync } from 'node:fs';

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
/** ★ 保險：把仍可見的 Modal（含 backdrop）直接隱藏（測試用，不影響 App 邏輯） */
async function forceHideModals(page) {
  await page.evaluate(() => {
    for (const m of document.querySelectorAll('.modal')) {
      const cs = getComputedStyle(m);
      if (cs.display !== 'none' && cs.visibility !== 'hidden' && !m.hasAttribute('hidden')) {
        m.setAttribute('hidden', '');
        m.style.display = 'none';
      }
    }
  });
  await page.waitForTimeout(150);
}
/** 開啟 App：略過首次導覽（用 App 自己的 storage API 標記 onboardingDone） */
async function boot(page) {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  await page.evaluate(async () => {
    try {
      const m = await import('./js/storage.js');
      if (typeof m.setMeta === 'function') await m.setMeta('onboardingDone', true);
    } catch (e) { /* 忽略：後續仍有 forceHideModals 兜底 */ }
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(600);
  await forceHideModals(page);
  await waitBoard(page);
}
async function waitBoard(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#board .iso-tile').length === 25,
    null, { timeout: 20000 },
  );
  await page.waitForTimeout(500);
}
/** 記事 → 運動（target=1，一筆即達標，不會觸發冷卻防呆）→ 放置建築 */
async function createBuilding(page) {
  await page.click('#btn-note');
  await page.waitForSelector('#note-cats .note__cat', { state: 'visible' });
  await page.waitForTimeout(250);
  await page.locator('#note-cats .note__cat', { hasText: '運動' }).first().click();
  await page.waitForTimeout(400);
  const next = page.locator('#note-modal button', { hasText: '下一步' });
  if (await next.count() && await next.first().isVisible()) {
    await next.first().click();
    await page.waitForTimeout(350);
  }
  const input = page.locator('#note-modal input[type="text"]:visible').first();
  await input.fill('公園散步 20 分鐘');
  await page.waitForTimeout(150);
  await page.locator('#note-modal button', { hasText: '記下來' }).first().click();
  await page.waitForTimeout(900);
  const place = page.locator('button', { hasText: '馬上蓋' }).first();
  if (await place.count() && await place.isVisible()) {
    await place.click();
    await page.waitForTimeout(400);
    const tile = page.locator('#board .iso-tile--empty').first();
    if (await tile.count()) { await tile.click(); await page.waitForTimeout(700); }
  }
}
/** 直接寫入 grid store（UI 流程失敗時的備援） */
async function seedGrid(page) {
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
      put(2, 2, 'water', 1);
      put(2, 3, 'garden', 1);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    db.close();
  });
  await page.reload({ waitUntil: 'load' });
  await forceHideModals(page);
  await waitBoard(page);
}

/* ------------------------------------------------------------------- 主流程 */
const server = await startServer(PROJECT);
const port = server.address().port;
const BASE = `http://127.0.0.1:${port}/index.html`;
const exe = findChromium();
console.log(`伺服器：${BASE}`);
console.log(`Chromium：${exe}`);
const browser = await chromium.launch({ executablePath: exe, args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];

try {
  /* ============ 情境 A：0 棟空城（引導提示 / 無底板 / 無框線） ============ */
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pageA = await ctxA.newPage();
  pageA.on('console', (m) => { if (m.type() === 'error') errors.push('A:' + m.text()); });
  pageA.on('pageerror', (e) => errors.push('A:pageerror: ' + e.message));
  await boot(pageA);

  const empty = await pageA.evaluate(() => {
    const g = document.querySelector('.iso-empty-guide');
    const grid = document.querySelector('#board .iso-grid');
    const filled = grid ? [...grid.querySelectorAll('path')].filter((p) => p.getAttribute('fill') !== 'none').length : -1;
    return {
      exists: !!g,
      visible: g ? getComputedStyle(g).display !== 'none' : false,
      text: document.querySelector('.iso-empty-guide__text')?.textContent || '',
      gridOpacity: grid ? getComputedStyle(grid).opacity : null,
      gridPaths: grid ? grid.querySelectorAll('path').length : 0,
      gridFilled: filled,
      buildings: document.querySelectorAll('#board .iso-building').length,
    };
  });
  check('③ 空城（0 棟）有引導提示', empty.exists && empty.visible && /蓋下第一棟建築/.test(empty.text), empty.text);
  check('① 一般瀏覽模式：無框線（opacity 0）', empty.gridOpacity === '0', `opacity=${empty.gridOpacity}`);
  check('① 一般瀏覽模式：無實體底板（SVG 無實心多邊形）', empty.gridFilled === 0, `filled=${empty.gridFilled}`);
  check('① 空城時熱區仍完整 25 格', empty.buildings === 0 && empty.gridPaths === 25, `paths=${empty.gridPaths}`);

  /* 編輯模式（放置）→ 框線出現 */
  await pageA.evaluate(() => document.getElementById('board').classList.add('is-placing'));
  await pageA.waitForTimeout(350);
  const editA = await pageA.evaluate(() => {
    const grid = document.querySelector('#board .iso-grid');
    return {
      opacity: grid ? getComputedStyle(grid).opacity : null,
      paths: grid ? grid.querySelectorAll('path').length : 0,
      dashed: grid ? grid.querySelectorAll('[stroke-dasharray]').length : 0,
    };
  });
  check('② 放置模式：5×5 菱形對齊框線可見', editA.opacity === '1' && editA.paths === 25, `opacity=${editA.opacity} paths=${editA.paths}`);
  check('② 放置模式：空地為淡虛線框', editA.dashed === 25, `dashed=${editA.dashed}`);
  await ctxA.close();

  /* ============ 情境 B：有建築（漂浮同步 / 熱區靜止 / 編輯暫停 / 選單） ============ */
  const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pageB = await ctxB.newPage();
  pageB.on('console', (m) => { if (m.type() === 'error') errors.push('B:' + m.text()); });
  pageB.on('pageerror', (e) => errors.push('B:pageerror: ' + e.message));
  await boot(pageB);

  try { await createBuilding(pageB); } catch (err) { console.log('  [flow] UI 流程失敗 → 改用 store 寫入：' + err.message); }
  let n = await pageB.evaluate(() => document.querySelectorAll('#board .iso-building').length);
  if (!n) { await seedGrid(pageB); n = await pageB.evaluate(() => document.querySelectorAll('#board .iso-building').length); }
  check('① 建築已放置到棋盤', n >= 1, `${n} 棟`);

  const f1 = await pageB.evaluate(() => {
    const f = document.querySelector('#board .iso-building__float');
    const tile = document.querySelector('#board .iso-tile');
    const img = document.querySelector('#board .iso-building__img');
    const cs = f ? getComputedStyle(f) : null;
    const tr = tile?.getBoundingClientRect();
    const br = f?.getBoundingClientRect();
    return {
      hasFloat: !!f, anim: cs?.animationName, dur: cs?.animationDuration, delay: cs?.animationDelay,
      filter: img ? getComputedStyle(img).filter : '',
      tile: tr ? { x: tr.x, y: tr.y } : null,
      build: br ? { x: br.x, y: br.y } : null,
    };
  });
  check('① 建築套用 iso-float 動畫（4s / delay 0）',
    f1.hasFloat && f1.anim === 'iso-float' && f1.dur === '4s' && f1.delay === '0s',
    `${f1.anim} ${f1.dur} delay=${f1.delay}`);
  check('① 建築有柔和懸空投影', /drop-shadow/.test(f1.filter || ''), f1.filter);

  await pageB.waitForTimeout(1200);
  const f2 = await pageB.evaluate(() => {
    const tile = document.querySelector('#board .iso-tile');
    const f = document.querySelector('#board .iso-building__float');
    const tr = tile?.getBoundingClientRect();
    const br = f?.getBoundingClientRect();
    return {
      tile: tr ? { x: tr.x, y: tr.y } : null,
      build: br ? { x: br.x, y: br.y } : null,
      anim: f ? getComputedStyle(f).animationName : null,
    };
  });
  const tileStill = f1.tile && f2.tile && Math.abs(f1.tile.x - f2.tile.x) < 0.5 && Math.abs(f1.tile.y - f2.tile.y) < 0.5;
  const moved = f1.build && f2.build && Math.abs(f1.build.y - f2.build.y) > 0.2;
  check('① 熱區（.iso-tile）座標 100% 靜止', !!tileStill, JSON.stringify(f2.tile));
  check('① 建築視覺持續微漂浮', !!moved, `dy=${f1.build && f2.build ? (f2.build.y - f1.build.y).toFixed(2) : 'n/a'}px`);

  /* 進入放置模式 → 框線可見 + 漂浮暫停 */
  await pageB.evaluate(() => document.getElementById('board').classList.add('is-placing'));
  await pageB.waitForTimeout(350);
  const paused = await pageB.evaluate(() => {
    const grid = document.querySelector('#board .iso-grid');
    const floats = [...document.querySelectorAll('#board .iso-float')];
    return {
      opacity: grid ? getComputedStyle(grid).opacity : null,
      paths: grid ? grid.querySelectorAll('path').length : 0,
      dashed: grid ? grid.querySelectorAll('[stroke-dasharray]').length : 0,
      anims: floats.map((f) => getComputedStyle(f).animationName),
    };
  });
  check('② 放置模式：框線可見（25 格）', paused.opacity === '1' && paused.paths === 25, `opacity=${paused.opacity}`);
  check('② 放置模式：漂浮暫停（animation:none）', paused.anims.length > 0 && paused.anims.every((a) => a === 'none'), paused.anims.join(','));
  check('② 放置模式：僅空地為虛線', paused.dashed === 25 - n, `dashed=${paused.dashed} 建築=${n}`);

  /* 退出編輯模式 → 框線立即完全隱藏 */
  await pageB.evaluate(() => document.getElementById('board').classList.remove('is-placing'));
  await pageB.waitForTimeout(300);
  const after = await pageB.evaluate(() => {
    const grid = document.querySelector('#board .iso-grid');
    const f = document.querySelector('#board .iso-building__float');
    return { opacity: grid ? getComputedStyle(grid).opacity : null, anim: f ? getComputedStyle(f).animationName : null };
  });
  check('② 退出編輯模式：框線完全隱藏', after.opacity === '0', `opacity=${after.opacity}`);
  check('② 退出編輯模式：漂浮恢復', after.anim === 'iso-float', String(after.anim));

  /* ④ 選單：零穿透 */
  const menuSel = await pageB.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /選單/.test(x.textContent || ''));
    return b ? (b.id ? `#${b.id}` : null) : null;
  });
  if (menuSel) await pageB.click(menuSel);
  else await pageB.click('#btn-menu');
  await pageB.waitForTimeout(450);
  const menuState = await pageB.evaluate(() => {
    const open = [...document.querySelectorAll('.modal:not([hidden])')];
    const modal = open[0];
    const cover = modal?.querySelector('.modal__backdrop') || modal;
    const r = cover?.getBoundingClientRect();
    const cs = cover ? getComputedStyle(cover) : null;
    const tile = document.querySelector('#board .iso-tile');
    let hit = null;
    if (tile) {
      const tr = tile.getBoundingClientRect();
      hit = document.elementFromPoint(tr.x + tr.width / 2, tr.y + tr.height / 2);
    }
    return {
      openCount: open.length,
      modalId: modal?.id || null,
      covers: r ? (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) : false,
      pointerEvents: cs?.pointerEvents || null,
      hitIsBoard: hit ? !!hit.closest('#board') : false,
    };
  });
  check('④ 選單可開啟', menuState.openCount >= 1, `modal=${menuState.modalId}`);
  check('④ 選單零穿透（遮罩覆蓋全螢幕並攔截棋盤）',
    menuState.covers && menuState.pointerEvents !== 'none' && !menuState.hitIsBoard,
    JSON.stringify(menuState));
  await ctxB.close();

  check('④ console.error 為 0', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  fail++;
  console.log(`[FAIL] 腳本例外：${err.message}\n${err.stack}`);
} finally {
  await browser.close();
  server.close();
}

console.log(`\n總計：PASS=${pass} FAIL=${fail}`);
process.exit(fail === 0 ? 0 : 1);
