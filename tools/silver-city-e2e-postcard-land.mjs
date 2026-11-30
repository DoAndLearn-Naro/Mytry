/**
 * tools/silver-city-e2e-postcard-land.mjs — 橫幅 3:2 實體明信片實機驗收
 * ---------------------------------------------------------------------------
 * ★ 只驗收本輪「1500 × 1000 橫幅明信片」改版：
 *   ① 輸出 PNG 尺寸 1500 × 1000 ＋ 檔案 > 80KB（樣張 .tmp/postcard-landscape.png）
 *   ② 左側「今日生活小記」所有事項座標 x < 538（左右分界線左側）
 *   ③ 右側城市建築（drawImage）與右下角署名／日期（x = 1416）皆在 x > 538
 *   ④ 明信片文字不含花費金額與項目明細（隱私鐵律）
 *   ⑤ 左側清單不含任何 Emoji（★ 修 iOS Safari Canvas 上緣削切）＋ 用向量色點
 *   ⑥ 不再繪製 Lv.N 角標（純風景插畫感）＋ 有向量郵票與郵戳
 *   ⑦ console.error === 0
 *
 * 用法：node tools/silver-city-e2e-postcard-land.mjs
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

let pass = 0; let fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`[PASS] ${name}${detail ? '  ' + detail : ''}`); }
  else { fail++; console.log(`[FAIL] ${name}  ${detail}`); }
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
  console.log('[TIMEOUT] 整體逾時（150 秒），強制結束');
  process.exit(2);
}, 150000);

try {
  mark('開啟 App');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const boot = document.getElementById('boot-screen');
    const board = document.getElementById('board');
    return (boot && boot.classList.contains('is-hidden')) || (board && board.children.length > 0);
  }, null, { timeout: 15000 }).catch(() => console.log('[WARN] App 啟動等待逾時（明信片模組可獨立運作，繼續測試）'));

  mark('安裝 Canvas 攔截器（fillText / drawImage / arc）');
  await page.evaluate(() => {
    const P = CanvasRenderingContext2D.prototype;
    const o = { fillText: P.fillText, drawImage: P.drawImage, arc: P.arc, fill: P.fill };
    window.__ev = [];
    P.fillText = function (text, x, y) {
      const str = String(text);
      window.__ev.push({ t: 'text', text: str, x, y, font: this.font, align: this.textAlign, baseline: this.textBaseline, c: this.canvas });
      return o.fillText.apply(this, [text, x, y]);
    };
    P.drawImage = function (...a) {
      const w = a.length >= 5 ? a[3] : (a[2] && a[2].width);
      window.__ev.push({ t: 'img', x: a[1], y: a[2], w, h: a.length >= 5 ? a[4] : (a[2] && a[2].height), c: this.canvas });
      return o.drawImage.apply(this, a);
    };
    P.arc = function (x, y, r, ...rest) {
      window.__ev.push({ t: 'arc', x, y, r, c: this.canvas });
      return o.arc.apply(this, [x, y, r, ...rest]);
    };
  });

  mark('播種資料（紀錄 ＋ 建築 ＋ 里程碑）並產生橫幅明信片');
  const res = await page.evaluate(async () => {
    const storage = await import('./js/storage.js');
    const pc = await import('./js/postcard.js');
    const now = Date.now();
    const seed = [];
    try {
      await storage.addLog({ type: 'vault', itemName: '買菜', amount: 8888, time_stamp: now });
      await storage.addLog({ type: 'medicine', itemName: '降血壓藥', time_stamp: now });
      await storage.addLog({ type: 'water', itemName: '300cc', time_stamp: now });
      await storage.addLog({ type: 'garden', itemName: '散步', time_stamp: now });
      seed.push('logs');
    } catch (e) { seed.push('logs-ERR:' + e.message); }
    try {
      const cells = [
        { row: 0, col: 0, type: 'water', level: 1 },
        { row: 0, col: 1, type: 'medicine', level: 2 },
        { row: 1, col: 0, type: 'vault', level: 1 },
        { row: 1, col: 1, type: 'garden', level: 2 },
        { row: 2, col: 2, type: 'social', level: 1 },
        { row: 2, col: 3, type: 'wellness', level: 3 },
      ];
      for (const c of cells) await storage.putGridCell({ ...c, placedAt: now });
      seed.push('grid');
    } catch (e) { seed.push('grid-ERR:' + e.message); }
    try { await storage.updateProfile({ coins: 300, totalCoins: 700 }); seed.push('profile'); }
    catch (e) { seed.push('profile-ERR:' + e.message); }
    try { await storage.addWarehouseItem({ type: 'water', level: 1, grantedAt: now }); seed.push('warehouse'); }
    catch (e) { seed.push('warehouse-ERR:' + e.message); }

    const { canvas, blob, dataUrl, data } = await pc.generatePostcard();
    const ev = window.__ev.filter((e) => e.c === canvas);
    return {
      w: canvas.width, h: canvas.height, size: blob ? blob.size : 0, dataUrl,
      ev, seed, themeName: data.themeName, titleName: data.titleName,
      fullDateText: data.fullDateText, cats: (data.categories || []).map((c) => `${c.label} ${c.count}${c.unit}`),
      newBuildings: data.newBuildings, upgraded: data.upgraded, boardCount: (data.board || []).length,
    };
  });

  const evs = res.ev;
  const texts = evs.filter((e) => e.t === 'text');
  const imgs = evs.filter((e) => e.t === 'img');
  const arcs = evs.filter((e) => e.t === 'arc');
  const allText = texts.map((e) => e.text).join(' | ');
  const LEFT_ITEM = /(喝水|吃藥|記帳|運動|聊天|保健)\s*\d+\s*(次|筆)/;
  const leftItems = texts.filter((e) => LEFT_ITEM.test(e.text));
  const sumLines = texts.filter((e) => /城市稱號|目前共|新增\s*\d+\s*棟|升級\s*\d+\s*棟/.test(e.text));
  const signTexts = texts.filter((e) => /銀髮生活城市 · /.test(e.text));
  const dateTexts = texts.filter((e) => /^\d{4}年\d{1,2}月\d{1,2}日 星期[一二三四五六日]$/.test(e.text));
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

  /* ── ① 尺寸與檔案 ── */
  check('E0 ★ 明信片畫布為 1500 × 1000（3:2 橫幅）', res.w === 1500 && res.h === 1000, `${res.w}x${res.h}`);
  check('E1 ★ PNG 大於 80KB', res.size > 80 * 1024, `${(res.size / 1024).toFixed(1)}KB`);
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, 'postcard-landscape.png'), Buffer.from(String(res.dataUrl).split(',')[1] || '', 'base64'));
  mark('輸出樣張 .tmp/postcard-landscape.png');

  /* ── ② 左側事項座標 x < 538 ── */
  check('E2 ★ 左側事項文字全部位於 x < 538（分界線左側）',
    leftItems.length >= 3 && leftItems.every((e) => e.x < 538),
    `${leftItems.length} 筆：${leftItems.map((e) => `${e.text}@${e.x}`).join(', ')}`);
  check('E3 ★ 左側摘要（稱號／棟數／動態）位於 x < 538',
    sumLines.length >= 2 && sumLines.every((e) => e.x < 538),
    sumLines.map((e) => `${e.text}@${e.x}`).join(' | '));
  check('E4 ★ 左側標題「今日生活小記」位於 x < 538',
    texts.some((e) => e.text === '今日生活小記' && e.x < 538));

  /* ── ③ 右側城市與右下署名 x > 538 ── */
  check('E5 ★ 右側城市建築全部位於 x > 538',
    imgs.length >= 3 && imgs.every((e) => e.x > 538 && e.x + (e.w || 0) <= 1500),
    `${imgs.length} 棟：x=${imgs.map((e) => Math.round(e.x)).join(',')}`);
  check('E6 ★ 右下角署名右對齊於 x = 1416（> 538）',
    signTexts.length === 1 && signTexts[0].x === 1416 && signTexts[0].align === 'right',
    signTexts.map((e) => `${e.text}@${e.x}/${e.align}`).join(' | '));
  check('E7 ★ 右下角完整本地日期（單一字串）位於 x = 1416',
    dateTexts.length === 1 && dateTexts[0].x === 1416, res.fullDateText);
  check('E8 ★ 日期格式為「2026年11月30日 星期一」',
    /^\d{4}年\d{1,2}月\d{1,2}日 星期[一二三四五六日]$/.test(res.fullDateText || ''), res.fullDateText);

  /* ── ④ 隱私鐵律 ── */
  check('E9 ★ 明信片文字不含花費金額（8888）', !allText.includes('8888'), allText.slice(0, 100));
  check('E10 ★ 明信片文字不含項目明細（買菜／降血壓藥／散步）',
    !allText.includes('買菜') && !allText.includes('降血壓藥') && !allText.includes('散步'));
  check('E11 ★ 記帳以「筆」呈現', /記帳\s*\d+\s*筆/.test(allText), res.cats.join(', '));

  /* ── ⑤ Emoji 削切修正 ＋ 向量色點 ── */
  check('E12 ★ 左側列表文字不含任何 Emoji（修 iOS 上緣削切）',
    leftItems.every((e) => !EMOJI.test(e.text)) && !EMOJI.test(allText),
    leftItems.map((e) => e.text).join(', '));
  const dots = arcs.filter((e) => Math.abs(e.r - 10) < 0.01 && e.x < 538);
  check('E13 ★ 左側每個事項都有向量色點圓標',
    dots.length >= 3, `${dots.length} 顆圓點（r=10, x<538）`);

  /* ── ⑥ 角標移除 ＋ 郵票郵戳 ── */
  check('E14 ★ 明信片已無 Lv.N 角標', !/Lv\./.test(allText), allText.match(/Lv\.\d/g)?.join(',') || '無');
  const stampTexts = texts.filter((e) => /金門|風華/.test(e.text));
  check('E15 ★ 右上角郵票印有主題簡稱', stampTexts.length >= 1,
    stampTexts.map((e) => `${e.text}@${e.x},${e.y}`).join(' | '));
  const postmark = arcs.filter((e) => Math.abs(e.r - 39) < 0.01);
  check('E16 ★ 右上角有向量郵戳（圓形 r=39）', postmark.length >= 1, `${postmark.length} 圈`);

  /* ── ⑦ 今日建築動態只顯示大於 0 ── */
  check('E17 ★ 今日建築動態不印「升級 0 棟」', !/升級\s*0\s*棟/.test(allText));
  check('E18 ★ 今日建築動態與資料一致（>0 才顯示）',
    (res.newBuildings > 0) === new RegExp(`新增\\s*${res.newBuildings}\\s*棟`).test(allText)
    && (res.upgraded > 0) === new RegExp(`升級\\s*${res.upgraded}\\s*棟`).test(allText),
    `新增 ${res.newBuildings}／升級 ${res.upgraded}／棟數 ${res.boardCount}`);

  /* ── ⑧ 無主控台錯誤 ── */
  check('E19 ★ console.error 為 0', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' / '));

  console.log(`[SUMMARY] PASS=${pass} FAIL=${fail} seed=${res.seed.join(',')} theme=${res.themeName} title=${res.titleName} board=${res.boardCount}`);
} catch (err) {
  console.log(`[FATAL] ${err && err.stack ? err.stack : err}`);
  fail++;
} finally {
  clearTimeout(watchdog);
  await browser.close().catch(() => {});
  server.close();
}
process.exit(fail > 0 ? 1 : 0);
