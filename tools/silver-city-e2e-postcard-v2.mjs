/**
 * tools/silver-city-e2e-postcard-v2.mjs — 明信片 v2 實機驗收
 * ---------------------------------------------------------------------------
 * ★ 只驗證本輪升級（禁止重跑歷史舊 E2E 迴圈）：
 *   ① ☰ 選單 → 🖼️ 分享今日明信片 → 開啟「明信片預覽確認彈窗」，預覽圖 1500 × 1000
 *   ② 🗺️ 依照擺設 ↔ 🧩 集中排列 ↔ 🔀 換個排法：皆正常重繪，
 *      且 IndexedDB 內建築原座標 **完全未變**
 *   ③ 自訂城鎮名正確渲染（{cityName} · {themeName}），且不含花費金額（隱私鐵律）
 *   ④ console.error === 0
 *
 * 用法：node tools/silver-city-e2e-postcard-v2.mjs
 * ★ 放在「根目錄 tools/」：silver-city 是零建置專案（不得引入 npm 相依）。
 * ========================================================================= */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { existsSync, readdirSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const require = createRequire(join(ROOT, 'home', 'tools', 'noop.js'));
const { chromium } = require('playwright');
const PROJECT = join(ROOT, 'silver-city');
const OUT = join(ROOT, '.tmp');

let pass = 0;
let fail = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`[PASS] ${name}${detail ? '  ' + detail : ''}`); }
  else { fail++; failures.push(`${name} ${detail}`); console.log(`[FAIL] ${name}  ${detail}`); }
}
const mark = (m) => console.log(`[STEP] ${m}`);

/** ★ 以 DOM 層級點擊（避開測試環境的開機遮罩／導覽遮罩攔截命中測試） */
async function clickSel(sel) {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error(`找不到元素：${s}`);
    el.click();
  }, sel);
}

/** ★ 以文字點擊（找得到就點，讀不到就明確報錯） */
async function clickText(scope, text) {
  await page.evaluate(({ s, t }) => {
    const el = [...document.querySelectorAll(s)].find((n) => (n.textContent || '').includes(t));
    if (!el) throw new Error(`找不到「${t}」`);
    el.click();
  }, { s: scope, t: text });
}

/* ---------------------------------------------------------------- 靜態伺服器 */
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
  return null;
}

/* -------------------------------------------------------------------- 主流程 */
mark('啟動靜態伺服器');
const server = await startServer(PROJECT);
const base = `http://127.0.0.1:${server.address().port}/`;
const exe = findChromium();
const browser = await chromium.launch({ executablePath: exe || undefined });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-TW' });
const page = await context.newPage();
page.setDefaultTimeout(20000);

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

const watchdog = setTimeout(() => {
  console.log('[TIMEOUT] 整體逾時（180 秒），強制結束');
  process.exit(2);
}, 180000);

try {
  mark('開啟 App');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const boot = document.getElementById('boot-screen');
    return boot && boot.classList.contains('is-hidden');
  }, null, { timeout: 15000 }).catch(() => console.log('[WARN] App 啟動等待逾時（繼續測試）'));

  /* ── ① 種資料（城鎮自訂名 + 紀錄 + 12 棟散落建築） ───────────────── */
  mark('種入測試資料（城鎮名「阿公的金門小鎮」＋ 記帳 8888 元 ＋ 12 棟建築）');
  await page.evaluate(async () => {
    const storage = await import('./js/storage.js');
    await storage.setMeta('onboardingDone', true);   // ★ 略過首次導覽（避免遮罩攔截）
    await storage.setCityName('阿公的金門小鎮');
    await storage.addLog({ type: 'vault', itemName: '買菜', amount: 8888, time_stamp: Date.now() });
    await storage.addLog({ type: 'medicine', itemName: '降血壓藥', time_stamp: Date.now() });
    await storage.addLog({ type: 'water', itemName: '300cc', time_stamp: Date.now() });
    await storage.addLog({ type: 'garden', itemName: '散步', time_stamp: Date.now() });
    const spots = [[0, 0], [0, 3], [1, 1], [2, 4], [3, 2], [4, 5], [5, 0], [5, 3], [6, 6], [2, 0], [4, 2], [1, 5]];
    const types = ['water', 'medicine', 'vault', 'garden', 'social', 'wellness'];
    for (let i = 0; i < spots.length; i++) {
      await storage.putGridCell({
        row: spots[i][0], col: spots[i][1], type: types[i % 6],
        level: (i % 4) + 1, placedAt: Date.now(),
      });
    }
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const boot = document.getElementById('boot-screen');
    return boot && boot.classList.contains('is-hidden');
  }, null, { timeout: 15000 }).catch(() => {});

  mark('安裝 Canvas 文字攔截器（擷取明信片上的所有文字）');
  await page.evaluate(() => {
    const P = CanvasRenderingContext2D.prototype;
    const o = P.fillText;
    window.__texts = [];
    P.fillText = function (text, x, y) {
      window.__texts.push(String(text));
      return o.apply(this, [text, x, y]);
    };
  });

  const gridSnapshot = async () => page.evaluate(async () => {
    const storage = await import('./js/storage.js');
    const g = await storage.getGrid();
    return g.map((c) => `${c.row},${c.col},${c.type},${c.level}`).sort().join('|');
  });

  /* ── ② 開啟預覽確認彈窗 ─────────────────────────────────────────── */
  mark('☰ 選單 → 🖼️ 分享今日明信片');
  const before = await gridSnapshot();
  await clickSel('#btn-menu');
  await page.waitForSelector('#menu-list .menu__item', { timeout: 10000 });
  await clickText('#menu-list .menu__item', '分享今日明信片');
  await page.waitForSelector('#postcard-modal:not([hidden])', { timeout: 15000 });
  check('P1 ★ 明信片預覽確認彈窗已開啟', await page.isVisible('#postcard-modal'));

  await page.waitForFunction(() => {
    const img = document.getElementById('postcard-preview');
    return img && img.src && img.src.startsWith('data:image/png') && img.naturalWidth > 0;
  }, null, { timeout: 20000 });

  const previewSize = await page.evaluate(() => {
    const img = document.getElementById('postcard-preview');
    return { w: img.naturalWidth, h: img.naturalHeight, len: img.src.length };
  });
  check('P2 ★ 預覽圖為 1500 × 1000（經典 3:2 橫幅）',
    previewSize.w === 1500 && previewSize.h === 1000, `${previewSize.w}x${previewSize.h}`);
  check('P3 ★ 預覽圖有實際內容（非空白）', previewSize.len > 20000, `${(previewSize.len / 1024).toFixed(0)}KB base64`);

  const cssPreview = await page.evaluate(() => {
    const img = document.getElementById('postcard-preview');
    const cs = getComputedStyle(img);
    return { width: cs.width, ratio: cs.aspectRatio };
  });
  check('P4 ★ 預覽圖等比顯示（width:100% ＋ aspect-ratio 3/2）',
    /3\s*\/\s*2/.test(cssPreview.ratio) && cssPreview.width !== '0px',
    `width=${cssPreview.width} aspect-ratio=${cssPreview.ratio}`);

  /* ── ③ 城鎮名 ＋ 隱私鐵律 ───────────────────────────────────────── */
  const texts = await page.evaluate(() => window.__texts.slice());
  const allText = texts.join(' | ');
  check('P5 ★ 明信片帶入城鎮自訂名稱（{cityName} · {themeName}）',
    allText.includes('阿公的金門小鎮 · 金門風華'),
    texts.filter((t) => t.includes('阿公的金門小鎮')).join(' / ') || allText.slice(0, 160));
  check('P6 ★ 明信片不含花費金額（8888）', !allText.includes('8888'));
  check('P7 ★ 明信片不含記帳項目明細（買菜）', !allText.includes('買菜'));

  /* ── ④ 雙模式排版 ＋ 換個排法 ＋ IndexedDB 座標不變 ───────────────── */
  mark('切換 🧩 集中排列');
  const actualSrc = await page.getAttribute('#postcard-preview', 'src');
  const shuffleHiddenInActual = await page.isHidden('#postcard-shuffle');
  check('P8 ★ 預設為 🗺️ 依照擺設（換個排法鈕隱藏）',
    shuffleHiddenInActual && await page.evaluate(() => document.getElementById('postcard-mode-actual').classList.contains('is-on')));

  await clickSel('#postcard-mode-compact');
  await page.waitForFunction((old) => {
    const img = document.getElementById('postcard-preview');
    return img && img.src && img.src !== old;
  }, actualSrc, { timeout: 20000 });
  const compactSrc = await page.getAttribute('#postcard-preview', 'src');
  check('P9 ★ 切到 🧩 集中排列有重繪', compactSrc !== actualSrc);
  check('P10 ★ 集中排列時顯示 🔀 換個排法', await page.isVisible('#postcard-shuffle'));

  mark('點擊 🔀 換個排法');
  await clickSel('#postcard-shuffle');
  await page.waitForFunction((old) => {
    const img = document.getElementById('postcard-preview');
    return img && img.src && img.src !== old;
  }, compactSrc, { timeout: 20000 });
  const shuffleSrc = await page.getAttribute('#postcard-preview', 'src');
  check('P11 ★ 換個排法有重繪（洗牌結果不同）', shuffleSrc !== compactSrc);

  mark('切回 🗺️ 依照擺設');
  await clickSel('#postcard-mode-actual');
  await page.waitForFunction((old) => {
    const img = document.getElementById('postcard-preview');
    return img && img.src && img.src !== old;
  }, shuffleSrc, { timeout: 20000 });
  const backSrc = await page.getAttribute('#postcard-preview', 'src');
  check('P12 ★ 切回依照擺設有重繪', backSrc !== shuffleSrc);

  const after = await gridSnapshot();
  check('P13 ★ IndexedDB 內建築原座標完全未變（★ 集中排列只是預覽計算）',
    before === after, before === after ? `${before.split('|').length} 棟不變` : '座標被改動！');

  /* ── ⑤ 集中排列演算法（純函式） ─────────────────────────────────── */
  const pack = await page.evaluate(async () => {
    const pc = await import('./js/postcard.js');
    const src = [[0, 0], [0, 3], [1, 1], [2, 4], [3, 2], [4, 5], [5, 0], [5, 3], [6, 6], [2, 0], [4, 2], [1, 5]]
      .map(([row, col], i) => ({ row, col, type: 'water', level: (i % 4) + 1 }));
    const before = src.map((b) => `${b.row},${b.col}`).join(' ');
    const out = pc.packBuildingsCompact(src);
    const after = src.map((b) => `${b.row},${b.col}`).join(' ');
    const mid = 3;
    const dist = out.map((b) => (b.row - mid) ** 2 + (b.col - mid) ** 2);
    const sorted = dist.every((d, i) => i === 0 || d >= dist[i - 1]);
    return { n: out.length, sorted, unchanged: before === after, rows: out.map((b) => `${b.row},${b.col}`).join(' ') };
  });
  check('P14 ★ packBuildingsCompact 回傳相同棟數', pack.n === 12, `${pack.n} 棟`);
  check('P15 ★ 集中排列由中心向外（距離平方遞增）', pack.sorted, pack.rows);
  check('P16 ★ 集中排列不修改原陣列（淺拷貝純函式）', pack.unchanged);

  /* ── ⑥ 分享／關閉鍵 ────────────────────────────────────────────── */
  check('P17 ★ 彈窗有「📤 分享／儲存明信片」與關閉鍵',
    await page.isVisible('#postcard-share') && await page.isVisible('#postcard-close'));
  await clickSel('#postcard-close');
  await page.waitForFunction(() => document.getElementById('postcard-modal').hidden === true, null, { timeout: 10000 });
  check('P18 ★ 關閉鍵可關閉預覽彈窗', await page.evaluate(() => document.getElementById('postcard-modal').hidden === true));

  check('P19 ★ console.error === 0', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (err) {
  fail++;
  failures.push(`執行例外：${err.message}`);
  console.log(`[FAIL] 執行例外  ${err.stack || err.message}`);
} finally {
  clearTimeout(watchdog);
  try { await browser.close(); } catch { /* 已關閉 */ }
  server.close();
}

console.log('─'.repeat(50));
console.log(`通過 ${pass} 項，未通過 ${fail} 項`);
for (const f of failures) console.log(`   · ${f}`);
process.exit(fail === 0 ? 0 : 1);
