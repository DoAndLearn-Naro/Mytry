/**
 * tools/silver-city-e2e-iso.mjs — 2.5D「無縫浮空島」棋盤實機驗證（Chromium）
 * ---------------------------------------------------------------------------
 * 檢查：
 *   1. 375×667 / 390×844 / 320×568 零捲動、零水平溢位
 *   2. 25 個菱形觸控熱區（每格寬度 ≥ 48px、clip-path 精準對齊）
 *   3. 熱區命中正確（不會被鄰格／高樓搶走）
 *   4. 浮空島底座 = 內嵌 SVG（草地 + 懸崖 + 懸空投影）
 *   5. 合併：兩棟同類同級 → 升一級
 *   6. 搬家／互換：點另一棟直接換位置
 *   7. 雙主題（kinmen / classic）即時切換、無破圖
 *   8. 明信片 PNG 非空白
 *   9. console.error === 0
 *
 * 用法：node tools/run-quiet.mjs tools/silver-city-e2e-iso.mjs --log .tmp/e2e-iso.log
 * ★ 本檔放在**根目錄 tools/**（不放 silver-city/tools/），避免本專案引入 npm 相依；
 *   只借用兄弟專案 home/node_modules 的 playwright。
 * ========================================================================= */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const require = createRequire(join(ROOT, 'home', 'tools', 'noop.js'));
const { chromium } = require('playwright');
const PROJECT = join(ROOT, 'silver-city');

let pass = 0;
let fail = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`[PASS] ${name}${detail ? '  ' + detail : ''}`); }
  else { fail++; failures.push(`${name} ${detail}`); console.log(`[FAIL] ${name}  ${detail}`); }
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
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
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/** 找不到 playwright 自帶 chromium 時，改用系統 Chrome / Edge */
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

/** 等 App 開機完成（25 個菱形熱區都畫好） */
async function waitBoard(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#board .iso-tile').length === 25,
    null, { timeout: 20000 },
  );
  await page.waitForTimeout(400);
}

/** 點一棟建築（先試真實點擊，失敗則直接派發 click） */
async function clickBuilding(page, row, col) {
  const loc = page.locator(`.iso-building[data-brow="${row}"][data-bcol="${col}"]`);
  try { await loc.click({ timeout: 3000 }); }
  catch { await loc.dispatchEvent('click'); }
}

/** 讀棋盤內容 */
function boardState(page) {
  return page.evaluate(async () => {
    const grid = await import('./js/grid.js');
    const b = await grid.getBoard();
    return b.map((c, i) => (c ? { i, row: c.row, col: c.col, type: c.type, level: c.level } : null));
  });
}

async function main() {
  const server = await startServer(PROJECT);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/index.html`;

  let browser = null;
  try { browser = await chromium.launch(); }
  catch (e) {
    const exe = findChromium();
    if (!exe) throw e;
    browser = await chromium.launch({ executablePath: exe });
  }

  const errors = [];
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  /* ── 1. 開機 ── */
  await page.goto(base, { waitUntil: 'load' });
  await waitBoard(page);

  // ★ 首次使用導覽會擋住畫面 → 先跳過
  await page.waitForTimeout(600);
  if (await page.locator('#onboarding-modal').count()) {
    const skip = page.locator('#onboarding-modal button:has-text("跳過")');
    if (await skip.count()) await skip.first().click();
    else await page.locator('#onboarding-close').click();
    await page.waitForTimeout(400);
  }
  check('App 開機完成（25 個菱形熱區）', true);

  /* ── 2. 375×667 零捲動 ── */
  const m375 = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    bh: document.body.scrollHeight,
    ih: window.innerHeight,
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  }));
  check('375×667 主畫面零捲動', m375.sh === m375.ih && m375.bh <= m375.ih, JSON.stringify(m375));
  check('375×667 零水平溢位', m375.sw <= m375.iw, `scrollW=${m375.sw}`);

  /* ── 3. 棋盤結構 ── */
  const struct = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('#board .iso-tile')];
    const rects = tiles.map((t) => t.getBoundingClientRect());
    const svg = document.querySelector('#board .iso-island');
    return {
      n: tiles.length,
      minW: rects.length ? Math.min(...rects.map((r) => r.width)) : 0,
      maxH: rects.length ? Math.max(...rects.map((r) => r.height)) : 0,
      clip: tiles.length ? getComputedStyle(tiles[0]).clipPath : '',
      label: tiles.length ? tiles[0].getAttribute('aria-label') : '',
      svgPaths: svg ? svg.querySelectorAll('path').length : 0,
      svgW: svg ? svg.getAttribute('width') : '',
      gridRows: new Set(tiles.map((t) => t.dataset.row)).size,
    };
  });
  check('25 個菱形觸控熱區', struct.n === 25, `${struct.n} 個`);
  check('每格觸控寬度 ≥ 48px', struct.minW >= 48, `最小寬度 ${struct.minW.toFixed(1)}px`);
  check('熱區為菱形 clip-path', /polygon/.test(struct.clip), struct.clip.slice(0, 46));
  check('底座為內嵌 SVG（草地 + 懸崖 + 投影）', struct.svgPaths >= 28, `${struct.svgPaths} 個 path，寬 ${struct.svgW}`);
  check('熱區有 aria-label', /空格/.test(struct.label || ''), struct.label || '');

  /* ── 4. 熱區命中（全部空格時，每格中心都命中自己） ── */
  const hits = await page.evaluate(() => {
    const out = [];
    for (const t of document.querySelectorAll('#board .iso-tile')) {
      const b = t.getBoundingClientRect();
      const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      out.push({
        want: `${t.dataset.row},${t.dataset.col}`,
        got: el ? `${el.dataset?.row},${el.dataset?.col}` : 'none',
        cls: el ? String(el.className) : '',
        npc: Boolean(el && el.closest && el.closest('.friend')),
      });
    }
    return out;
  });
  const badHits = hits.filter((h) => !h.npc && h.got !== h.want);
  const npcCovered = hits.filter((h) => h.npc);
  check('菱形熱區命中正確', badHits.length === 0,
    badHits.length ? badHits.slice(0, 3).map((h) => `${h.want}→${h.got}(${h.cls})`).join(', ') : '25/25 全部命中自己');
  const npcInfo = await page.evaluate(() => {
    const box = document.querySelector('#friends');
    const npc = document.querySelector('#friends .friend');
    const bd = document.querySelector('#board').getBoundingClientRect();
    const r = (e) => (e ? { x: Math.round(e.getBoundingClientRect().left), y: Math.round(e.getBoundingClientRect().top), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) } : null);
    return {
      board: { x: Math.round(bd.left), y: Math.round(bd.top), w: Math.round(bd.width), h: Math.round(bd.height) },
      friends: r(box), npc: r(npc),
      friendsPos: box ? getComputedStyle(box).position : '',
      npcPos: npc ? getComputedStyle(npc).position : '',
      npcStyle: npc ? npc.getAttribute('style') : '',
      npcCount: document.querySelectorAll('#friends .friend').length,
    };
  });
  console.log('[INFO] NPC 位置', JSON.stringify(npcInfo));
  console.log('[INFO] 被 NPC 遮住的格位', npcCovered.map((h) => h.want).join(','));
  check('朋友 NPC 不擋住格位', npcCovered.length === 0, `被 NPC 遮住 ${npcCovered.length} 格`);

  /* ── 5. 放三棟建築（用 App 自己的資料層 API） ── */
  await page.evaluate(async () => {
    const grid = await import('./js/grid.js');
    await grid.placeBuilding(0, 0, 'garden', 1);
    await grid.placeBuilding(2, 2, 'garden', 1);
    await grid.placeBuilding(4, 4, 'water', 2);
    const ui = await import('./js/ui.js');
    await ui.renderAll();
  });
  await page.waitForTimeout(500);
  const imgState = await page.evaluate(() => {
    const list = [...document.querySelectorAll('#board .iso-building__img')];
    return {
      n: list.length,
      broken: list.filter((i) => i.complete && i.naturalWidth === 0).length,
      pending: list.filter((i) => !i.complete).length,
      badges: document.querySelectorAll('#board .iso-lv').length,
    };
  });
  check('建築圖已載入且無破圖', imgState.n === 3 && imgState.broken === 0,
    `${imgState.n} 張，壞圖 ${imgState.broken}，未載完 ${imgState.pending}`);
  check('等級角標已產生（Lv.N）', imgState.badges === 3, `${imgState.badges} 個`);

  /* ── 6. 點建築 → 放大詳情 → 搬家／互換 ── */
  await clickBuilding(page, 0, 0);
  const detailOpen = await page.locator('#building-modal:not([hidden])').count();
  check('點建築可開放大詳情', detailOpen === 1);
  if (detailOpen) {
    const name = await page.locator('#building-name').textContent();
    check('詳情顯示主題化名稱', Boolean(name && name.trim().length > 1), (name || '').trim());
    await page.click('#btn-move');
    await page.waitForTimeout(300);
    await clickBuilding(page, 4, 4);
    await page.waitForTimeout(900);
    const st = await boardState(page);
    check('搬家／互換：兩棟直接換位置',
      st[0]?.type === 'water' && st[24]?.type === 'garden',
      `00=${st[0]?.type} 44=${st[24]?.type}`);
  }

  /* ── 7. 合併 ── */
  await page.click('#btn-left');
  await page.waitForTimeout(1600);
  const st2 = await boardState(page);
  const gardens = st2.filter((c) => c && c.type === 'garden');
  check('合併：兩棟同類同級 → 升一級',
    gardens.length === 1 && gardens[0].level === 2,
    `garden=${gardens.map((g) => `Lv.${g.level}`).join(',') || '無'}`);

  /* ── 8. 雙主題切換（classic） ── */
  const patched = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('silver-city-db');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const tx = db.transaction('meta', 'readwrite');
    const store = tx.objectStore('meta');
    const rows = await new Promise((res) => { const r = store.getAll(); r.onsuccess = () => res(r.result); });
    let n = 0;
    for (const row of rows) {
      const v = row && typeof row.value === 'object' && row.value ? row.value : null;
      if (v && typeof v.coins === 'number') { v.coins = 500; store.put(row); n++; }
      else if (row && typeof row.coins === 'number') { row.coins = 500; store.put(row); n++; }
      if (row && row.key === 'unlockedThemes' && Array.isArray(row.value) && !row.value.includes('classic')) {
        row.value.push('classic'); store.put(row);
      }
    }
    await new Promise((res) => { tx.oncomplete = res; });
    db.close();
    return n;
  });
  const buy = await page.evaluate(async () => {
    const theme = await import('./js/theme.js');
    const r = await theme.buyTheme('classic');
    if (r && r.ok) await theme.switchTheme('classic');
    return r;
  });
  check('金幣已備妥（可購買 classic）', patched > 0 && buy && buy.ok === true,
    `patched=${patched} buy=${JSON.stringify(buy)}`);

  await page.reload({ waitUntil: 'load' });
  await waitBoard(page);
  const themeState = await page.evaluate(() => {
    const svg = document.querySelector('#board .iso-island');
    const list = [...document.querySelectorAll('#board .iso-building__img')];
    return {
      markup: svg ? svg.innerHTML : '',
      n: list.length,
      broken: list.filter((i) => i.complete && i.naturalWidth === 0).length,
      src: list[0] ? list[0].getAttribute('src') : '',
    };
  });
  check('切到 classic 主題（底座配色即時換）', themeState.markup.includes('#ebe3d2'),
    themeState.markup.includes('#ebe3d2') ? 'classic 草地色' : '仍是舊配色');
  check('classic 建築圖無破圖', themeState.n > 0 && themeState.broken === 0,
    `${themeState.n} 張，壞圖 ${themeState.broken}，src=${themeState.src}`);

  /* ── 9. 明信片 PNG 非空白 ── */
  const pc = await page.evaluate(async () => {
    const mod = await import('./js/postcard.js');
    const { blob, dataUrl } = await mod.generatePostcard();
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
    const c = document.createElement('canvas');
    c.width = 216; c.height = 270;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 216, 270);
    const d = g.getImageData(0, 0, 216, 270).data;
    const bg = [d[0], d[1], d[2]];
    let diff = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 24) diff++;
    }
    return { size: blob.size, ratio: diff / (216 * 270) };
  });
  check('明信片 PNG 非空白', pc.size > 20000 && pc.ratio > 0.05,
    `size=${pc.size}B 非背景像素=${(pc.ratio * 100).toFixed(1)}%`);

  /* ── 10. 其他視口零捲動 ── */
  for (const [w, h] of [[390, 844], [320, 568]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => ({
      sh: document.documentElement.scrollHeight,
      bh: document.body.scrollHeight,
      ih: window.innerHeight,
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
      minW: Math.min(...[...document.querySelectorAll('#board .iso-tile')]
        .map((t) => t.getBoundingClientRect().width)),
    }));
    check(`${w}×${h} 主畫面零捲動`, m.sh === m.ih && m.bh <= m.ih && m.sw <= m.iw, JSON.stringify(m));
    check(`${w}×${h} 每格觸控寬度 ≥ 48px`, m.minW >= 48, `${m.minW.toFixed(1)}px`);
  }

  /* ── 11. console.error ── */
  check('0 個 console.error / pageerror', errors.length === 0, errors.slice(0, 4).join(' | '));

  await browser.close();
  server.close();

  console.log(`\n總計：${pass + fail} 項，${pass} 通過，${fail} 未通過`);
  if (failures.length) {
    console.log('失敗項目：');
    failures.forEach((f) => console.log('  ✗ ' + f));
  }
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[FAIL] e2e 例外：', err);
  process.exit(1);
});
