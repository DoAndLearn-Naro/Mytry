/**
 * tools/silver-city-e2e-postcard.mjs — 今日明信片版面實機驗收（排版重疊修補）
 * ---------------------------------------------------------------------------
 * ★ 只驗證本輪修補的明信片版面（禁止重跑歷史舊 E2E 迴圈）：
 *   ① 頂部標題與日期 X 軸零重疊（間距 ≥ 40px）
 *   ② 中段標題完全落在中央卡片內，且繪製順序在白卡底框之後
 *   ③ ctx.font 不含前置 Emoji 字型（修正 iOS 數字下沉／字距炸開）
 *   ④ 明信片文字不含花費金額與項目明細（隱私鐵律）
 *   ⑤ 今日生活改用行為名稱（喝水 / 吃藥 / 記帳 X 筆 …）
 *   ⑥ Lv.N 角標最後統一繪製（不被建築遮擋）
 *   ⑦ 建築群自動置中放大（單棟 ≤ 240px、全在繪圖區內）
 *   ⑧ 輸出測試圖 .tmp/postcard-check.png（> 80KB）＋ console.error === 0
 *
 * 用法：node tools/silver-city-e2e-postcard.mjs
 * ★ 放在「根目錄 tools/」：silver-city 是零建置專案（不得引入 npm 相依）。
 * ========================================================================= */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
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
    const board = document.getElementById('board');
    return (boot && boot.classList.contains('is-hidden')) || (board && board.children.length > 0);
  }, null, { timeout: 15000 }).catch(() => console.log('[WARN] App 啟動等待逾時（明信片模組可獨立運作，繼續測試）'));

  mark('安裝 Canvas 攔截器（攔截 fillText / drawImage / fill 座標）');
  await page.evaluate(() => {
    const P = CanvasRenderingContext2D.prototype;
    const o = {
      fillText: P.fillText, drawImage: P.drawImage, fill: P.fill, stroke: P.stroke,
      beginPath: P.beginPath, moveTo: P.moveTo, arcTo: P.arcTo,
    };
    window.__ev = [];
    let pts = [];
    P.beginPath = function (...a) { pts = []; return o.beginPath.apply(this, a); };
    P.moveTo = function (x, y) { pts.push([x, y]); return o.moveTo.apply(this, [x, y]); };
    P.arcTo = function (x1, y1, x2, y2, r) { pts.push([x1, y1], [x2, y2]); return o.arcTo.apply(this, [x1, y1, x2, y2, r]); };
    const bbox = () => {
      if (!pts.length) return null;
      const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    };
    P.fill = function (...a) { window.__ev.push({ t: 'fill', bbox: bbox(), c: this.canvas }); return o.fill.apply(this, a); };
    P.stroke = function (...a) { window.__ev.push({ t: 'stroke', bbox: bbox(), c: this.canvas }); return o.stroke.apply(this, a); };
    P.fillText = function (text, x, y) {
      const str = String(text);
      window.__ev.push({
        t: 'text', text: str, x, y, font: this.font, align: this.textAlign,
        baseline: this.textBaseline, w: this.measureText(str).width, c: this.canvas,
      });
      return o.fillText.apply(this, [text, x, y]);
    };
    P.drawImage = function (...a) {
      const w = a.length >= 5 ? a[3] : (a[2] && a[2].width);
      const h = a.length >= 5 ? a[4] : (a[2] && a[2].height);
      window.__ev.push({ t: 'img', x: a[1], y: a[2], w, h, c: this.canvas });
      return o.drawImage.apply(this, a);
    };
  });

  /* ── ① 真實資料路徑（含隱私鐵律） ───────────────────────────────── */
  mark('產生真實明信片（seed 記帳 8888 元）');
  const real = await page.evaluate(async () => {
    const { storage, pc } = { storage: await import('./js/storage.js'), pc: await import('./js/postcard.js') };
    await storage.addLog({ type: 'vault', itemName: '買菜', amount: 8888, time_stamp: Date.now() });
    await storage.addLog({ type: 'medicine', itemName: '降血壓藥', time_stamp: Date.now() });
    await storage.addLog({ type: 'water', itemName: '300cc', time_stamp: Date.now() });
    await storage.addLog({ type: 'garden', itemName: '散步', time_stamp: Date.now() });
    const { canvas, blob, data } = await pc.generatePostcard();
    const ev = window.__ev.filter((e) => e.c === canvas);
    return {
      size: blob ? blob.size : 0, w: canvas.width, h: canvas.height,
      dateText: data.dateText, titleName: data.titleName, themeName: data.themeName,
      categories: data.categories, ev, dataUrl: canvas.toDataURL('image/png'),
    };
  });
  const evs = real.ev;
  const texts = evs.filter((e) => e.t === 'text');
  const allText = texts.map((e) => e.text).join(' | ');

  check('E0 明信片為 1080 × 1350', real.w === 1080 && real.h === 1350, `${real.w}x${real.h}`);
  check('E1 ★ 明信片文字不含花費金額（8888）', !allText.includes('8888'), allText.slice(0, 120));
  check('E1 ★ 明信片文字不含記帳項目明細（買菜）', !allText.includes('買菜'));
  check('E1 ★ 明信片文字不含項目名稱（降血壓藥／散步）', !allText.includes('降血壓藥') && !allText.includes('散步'));
  check('E2 ★ ctx.font 不含前置 Emoji 字型',
    texts.every((e) => !/Emoji/i.test(e.font)), texts.map((e) => e.font).join(' / ').slice(0, 120));
  check('E2 ★ 所有繪字皆為 textBaseline=middle',
    texts.every((e) => e.baseline === 'middle'), texts.filter((e) => e.baseline !== 'middle').length + ' 筆例外');
  check('E3 ★ 日期格式為「11月30日 星期一」', /^\d{1,2}月\d{1,2}日 星期[一二三四五六日]$/.test(real.dateText), real.dateText);
  check('E4 ★ 頂部標題與日期同一列且間距 ≥ 40px',
    (() => {
      const left = texts.find((e) => /銀髮生活城市/.test(e.text));
      const right = texts.find((e) => /月.*日 星期/.test(e.text));
      if (!left || !right || Math.abs(left.y - right.y) > 2) return false;
      const gap = (right.x - right.w) - (left.x + left.w);
      check('   ↳ 標題列實際間距', gap >= 40, `${gap.toFixed(1)}px`);
      return gap >= 40;
    })());
  check('E5 ★ 第 2 列稱號與主題同一列且間距 ≥ 40px',
    (() => {
      const left = texts.find((e) => /^🏅/.test(e.text));
      const right = texts.find((e) => /^🎨/.test(e.text));
      if (!left || !right || Math.abs(left.y - right.y) > 2) return false;
      const gap = (right.x - right.w) - (left.x + left.w);
      check('   ↳ 第 2 列實際間距', gap >= 40, `${gap.toFixed(1)}px`);
      return gap >= 40;
    })());
  check('E6 ★ 中央城市標題完全落在中央卡片內（x 60..1020 / y 268..928）',
    (() => {
      const t = texts.find((e) => /我的生活城市/.test(e.text));
      if (!t) return false;
      return t.x >= 60 && t.x + t.w <= 1020 && t.y >= 268 && t.y <= 928;
    })());
  check('E7 ★ 中央標題繪製順序在白卡底框之後（不會被蓋住）',
    (() => {
      const t = texts.find((e) => /我的生活城市/.test(e.text));
      if (!t) return false;
      const idx = evs.indexOf(t);
      const fills = evs.slice(0, idx).filter((e) => e.t === 'fill' && e.bbox);
      const last = fills[fills.length - 1];
      if (!last) return false;
      const b = last.bbox;
      const ok = Math.abs(b.x - 60) < 2 && Math.abs(b.y - 268) < 2 && Math.abs(b.w - 960) < 2 && Math.abs(b.h - 660) < 2;
      check('   ↳ 底框座標', ok, `x=${b.x} y=${b.y} w=${b.w} h=${b.h}`);
      return ok;
    })());
  check('E8 ★ 底部統計卡同樣有白色圓角卡片包覆',
    (() => {
      const t = texts.find((e) => /今日完成的生活/.test(e.text));
      if (!t) return false;
      const idx = evs.indexOf(t);
      const fills = evs.slice(0, idx).filter((e) => e.t === 'fill' && e.bbox);
      const b = fills[fills.length - 1]?.bbox;
      return Boolean(b) && Math.abs(b.x - 60) < 2 && Math.abs(b.y - 956) < 2 && Math.abs(b.h - 340) < 2;
    })());
  check('E9 ★ 今日生活改用行為名稱 + 筆數',
    /喝水 \d+ 次/.test(allText) && /吃藥 \d+ 次/.test(allText) && /運動 \d+ 次/.test(allText) && /記帳 \d+ 筆/.test(allText),
    allText.match(/(喝水|吃藥|運動|記帳|聊天|保健)[^|]*/g)?.join(', '));
  check('E9 ★ 記帳只顯示筆數（無金額）', /記帳 1 筆/.test(allText), allText.match(/記帳[^|]*/)?.[0]);
  check('E9 ★ 底部 2 欄整齊網格（x = 100 / 540）',
    (() => {
      const items = texts.filter((e) => /(喝水|吃藥|運動|記帳|聊天|保健) \d+ (次|筆)/.test(e.text));
      if (!items.length) return false;
      return items.every((e) => e.x === 100 || e.x === 540);
    })());
  check('E10 ★ 明信片 PNG 非空白（> 15KB）', real.size > 15 * 1024, `${(real.size / 1024).toFixed(1)}KB`);

  /* ── ② 合成場景：0 / 1 / 4 / 25 棟 ─────────────────────────────── */
  mark('合成場景驗收（0 / 1 / 4 / 25 棟）');
  const scenes = await page.evaluate(async () => {
    const pc = await import('./js/postcard.js');
    const types = ['water', 'medicine', 'vault', 'garden', 'social', 'wellness'];
    const mk = (n) => {
      const board = [];
      for (let i = 0; i < n; i++) {
        board.push({
          row: Math.floor(i / 5), col: i % 5, type: types[i % 6], level: (i % 4) + 1,
        });
      }
      return {
        dateKey: '2026-11-30', dateText: '11月30日 星期一',
        categories: [
          { type: 'water', emoji: '💧', name: '水源', label: '喝水', unit: '次', count: 3 },
          { type: 'medicine', emoji: '💊', name: '藥局', label: '吃藥', unit: '次', count: 2 },
          { type: 'vault', emoji: '💰', name: '金庫', label: '記帳', unit: '筆', count: 1 },
        ],
        newBuildings: 2, upgraded: 1, themeId: 'kinmen', themeName: '金門風華',
        titleName: '城市新手', board,
      };
    };
    const out = {};
    for (const n of [0, 1, 4, 25]) {
      const canvas = document.createElement('canvas');
      await pc.drawPostcard(canvas, mk(n));
      const ev = window.__ev.filter((e) => e.c === canvas);
      out[n] = {
        ev,
        dataUrl: n === 25 ? canvas.toDataURL('image/png') : null,
      };
    }
    return out;
  });

  const analyze = (n) => {
    const ev = scenes[n].ev;
    const texts = ev.filter((e) => e.t === 'text');
    const imgs = ev.filter((e) => e.t === 'img');
    const badges = texts.filter((e) => /^Lv\.\d+$/.test(e.text));
    const bbox = imgs.length ? {
      x0: Math.min(...imgs.map((e) => e.x)), x1: Math.max(...imgs.map((e) => e.x + e.w)),
      y0: Math.min(...imgs.map((e) => e.y)), y1: Math.max(...imgs.map((e) => e.y + e.h)),
      maxW: Math.max(...imgs.map((e) => e.w)),
    } : null;
    return { ev, texts, imgs, badges, bbox };
  };

  for (const n of [0, 1, 4, 25]) {
    const { ev, texts, imgs, badges, bbox } = analyze(n);
    if (n === 0) {
      check('E11 ★ 0 棟時顯示溫和引導文字',
        texts.some((e) => /今天開始蓋出第一棟建築吧/.test(e.text)), texts.map((e) => e.text).join(' | ').slice(0, 160));
      continue;
    }
    check(`E12 [${n} 棟] 建築圖全部落在繪圖區內（x 90..990 / y 340..900）`,
      bbox.x0 >= 90 && bbox.x1 <= 990 && bbox.y0 >= 340 && bbox.y1 <= 900,
      `x ${bbox.x0.toFixed(0)}..${bbox.x1.toFixed(0)} / y ${bbox.y0.toFixed(0)}..${bbox.y1.toFixed(0)}`);
    check(`E13 [${n} 棟] 單棟寬度 ≤ 240px（避免放大過頭模糊）`, bbox.maxW <= 240, `${bbox.maxW.toFixed(0)}px`);
    check(`E14 [${n} 棟] 建築群自動置中（中心 ≈ 540 / 620）`,
      Math.abs((bbox.x0 + bbox.x1) / 2 - 540) <= 3 && Math.abs((bbox.y0 + bbox.y1) / 2 - 620) <= 3,
      `中心 ${((bbox.x0 + bbox.x1) / 2).toFixed(1)} / ${((bbox.y0 + bbox.y1) / 2).toFixed(1)}`);
    check(`E15 [${n} 棟] Lv.N 角標齊全且最後繪製（不被建築遮擋）`,
      badges.length === n && imgs.every((im) => badges.every((b) => ev.indexOf(b) > ev.indexOf(im))),
      `${badges.length}/${n} 個角標`);
  }

  /* ── ③ 輸出測試圖 ───────────────────────────────────────────────── */
  mark('輸出測試圖 .tmp/postcard-check.png');
  await mkdir(OUT, { recursive: true });
  const b64 = scenes[25].dataUrl.split(',')[1];
  const png = Buffer.from(b64, 'base64');
  await writeFile(join(OUT, 'postcard-check.png'), png);
  check('E16 ★ 測試圖 > 80KB', png.length > 80 * 1024, `${(png.length / 1024).toFixed(1)}KB → .tmp/postcard-check.png`);

  check('E17 ★ console.error === 0', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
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
