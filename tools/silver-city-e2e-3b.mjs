/**
 * tools/silver-city-e2e-3b.mjs — Phase 3 下半精簡實機驗收
 * ---------------------------------------------------------------------------
 * ★ 只驗證本輪新增的 3 項核心功能（禁止重跑歷史舊 E2E 迴圈）：
 *   ① 原生 Canvas 今日明信片：產出非空白 PNG，且**不含花費金額**（隱私鐵律）
 *   ② JSON 備份：匯出 → 改資料 → 匯入還原一致；格式錯誤檔案不得改動資料
 *   ③ 極簡首次使用導覽：關閉後重整不再彈出；選單可重新看教學
 *   ④ console.error === 0
 *
 * 用法：node tools/silver-city-e2e-3b.mjs
 *
 * ★ 放在「根目錄 tools/」：silver-city 是零建置專案（不得引入 npm 相依），
 *   本檔借用兄弟專案 home/ 的 playwright。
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

async function waitBoot(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#board .cell').length === 25
      && document.getElementById('boot-screen')?.classList.contains('is-hidden'),
    null, { timeout: 20000 },
  );
}

/* -------------------------------------------------------------------- 主流程 */
mark('啟動靜態伺服器');
const server = await startServer(PROJECT);
const base = `http://127.0.0.1:${server.address().port}/`;
mark(`伺服器：${base}`);

const exe = findChromium();
mark(`Chromium：${exe}`);
const browser = await chromium.launch({ executablePath: exe || undefined });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-TW' });
const page = await context.newPage();
page.setDefaultTimeout(15000);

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
  await waitBoot(page);

  mark('載入三個新模組到頁面');
  await page.evaluate(async () => {
    window.__t = {
      storage: await import('./js/storage.js'),
      pc: await import('./js/postcard.js'),
      bk: await import('./js/backup.js'),
      ob: await import('./js/onboarding.js'),
    };
    return Object.keys(window.__t);
  });
  mark('模組載入完成');

  /* ── ③ 首次使用導覽 ─────────────────────────────────────────────── */
  await page.waitForSelector('#onboarding-modal:not([hidden])', { timeout: 10000 });
  check('E3 首次開啟自動顯示導覽', true);
  const cardText = await page.locator('#onboarding-card-title').innerText();
  check('E3 導覽第一張卡有大字體標題', cardText.trim().length > 0, cardText.trim());
  await page.click('#onboarding-next');
  await page.click('#onboarding-next');
  const lastBtn = await page.locator('#onboarding-next').innerText();
  check('E3 最後一張卡的按鈕是「開始使用」', /開始使用/.test(lastBtn), lastBtn.trim());
  await page.click('#onboarding-next');
  await page.waitForSelector('#onboarding-modal', { state: 'hidden' });
  await page.waitForTimeout(500);
  const done = await page.evaluate(() => window.__t.storage.getMeta('onboardingDone', false));
  check('E3 完成導覽後寫入 meta.onboardingDone = true', done === true, String(done));

  /* ── 選單內容 ───────────────────────────────────────────────────── */
  await page.click('#btn-menu');
  await page.waitForSelector('#menu-list .menu__item', { state: 'visible' });
  const menuText = await page.locator('#menu-list').innerText();
  check('E3 選單含明信片／資料備份／重新看教學',
    /分享今日明信片/.test(menuText) && /資料備份/.test(menuText) && /重新看教學/.test(menuText));
  await page.click('#menu-list .menu__item:has-text("重新看教學")');
  await page.waitForSelector('#onboarding-modal:not([hidden])');
  check('E3 選單可隨時重新看教學', true);
  await page.click('#onboarding-skip');
  await page.waitForSelector('#onboarding-modal', { state: 'hidden' });

  /* ── ① 原生 Canvas 今日明信片 ───────────────────────────────────── */
  mark('產生明信片');
  const pc = await page.evaluate(async () => {
    await window.__t.storage.addLog({
      type: 'vault', itemName: '買菜', amount: 8888, time_stamp: Date.now(),
    });
    const { canvas, blob, data } = await window.__t.pc.generatePostcard();
    const g = canvas.getContext('2d');
    const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set();
    for (let i = 0; i < px.length; i += 4 * 997) colors.add(`${px[i]},${px[i+1]},${px[i+2]}`);
    return {
      w: canvas.width, h: canvas.height, blobSize: blob ? blob.size : 0,
      distinct: colors.size, data, json: JSON.stringify(data),
    };
  });
  check('E1 明信片為 1080 × 1350', pc.w === 1080 && pc.h === 1350, `${pc.w}x${pc.h}`);
  check('E1 明信片 PNG 非空白', pc.blobSize > 3000 && pc.distinct > 8,
    `blob=${pc.blobSize}B colors=${pc.distinct}`);
  check('E1 ★ 明信片不含花費金額（8888）', !pc.json.includes('8888'));
  const vaultCat = (pc.data.categories || []).find((c) => c.type === 'vault');
  check('E1 ★ 明信片只顯示記帳筆數（無金額／無項目明細）',
    Boolean(vaultCat) && vaultCat.count === 1 && !('amount' in vaultCat) && !('itemName' in vaultCat),
    JSON.stringify(vaultCat));
  check('E1 明信片資料含日期／稱號／主題',
    Boolean(pc.data.dateKey) && Boolean(pc.data.themeName) && 'titleName' in pc.data);

  /* ── ② JSON 備份：匯出 → 改資料 → 匯入還原 ─────────────────────── */
  mark('備份匯出／還原');
  const bkPrep = await page.evaluate(async () => {
    const { storage, bk: bmod } = window.__t;
    const payload = await bmod.buildBackup();
    window.__json = JSON.stringify(payload);
    const before = (await storage.getAllLogs()).length;
    await storage.addLog({ type: 'garden', itemName: '散步', time_stamp: Date.now() });
    const changed = (await storage.getAllLogs()).length;
    // ★ 格式錯誤的檔案 → 絕不改動既有資料（格式錯誤時不會跳出確認視窗）
    const bad = await bmod.importBackupFile(new File(['{ not json'], 'bad.json'));
    const afterBad = (await storage.getAllLogs()).length;
    return {
      before, changed, afterBad,
      badOk: bad.ok,
      invalid: bmod.validateBackup({ format: 'wrong', schemaVersion: 1, stores: {} }).ok,
      filename: bmod.backupFilename(),
      schemaVersion: payload.schemaVersion,
      storeCount: Object.keys(payload.stores || {}).length,
      hasDateKey: typeof payload.dateKey === 'string' && payload.dateKey.length === 10,
    };
  });
  check('E2 備份檔名為 silver-city-backup-YYYYMMDD.json',
    /^silver-city-backup-\d{8}\.json$/.test(bkPrep.filename), bkPrep.filename);
  check('E2 備份含 schemaVersion 與本地日期',
    bkPrep.schemaVersion === 1 && bkPrep.hasDateKey, `schemaVersion=${bkPrep.schemaVersion}`);
  check('E2 備份含全部 8 個 store', bkPrep.storeCount === 8, `${bkPrep.storeCount} 個`);
  check('E2 匯出後資料可被改動（測試前提）', bkPrep.changed === bkPrep.before + 1,
    `${bkPrep.before} → ${bkPrep.changed}`);
  check('E2 ★ 格式錯誤的檔案不改動既有資料',
    bkPrep.badOk === false && bkPrep.afterBad === bkPrep.changed,
    `badOk=${bkPrep.badOk} afterBad=${bkPrep.afterBad}`);
  check('E2 結構不合法時驗證失敗', bkPrep.invalid === false);

  // ★ 觸發匯入 → 應跳出大字體二次確認（evaluate 會等到使用者按下為止）
  const pendingCancel = page.evaluate(async () => {
    const r = await window.__t.bk.importBackupFile(new File([window.__json], 'silver-city-backup.json'));
    return { ok: r.ok, logs: (await window.__t.storage.getAllLogs()).length };
  }).catch((e) => ({ ok: false, err: String(e) }));
  await page.waitForSelector('#confirm-modal:not([hidden])', { timeout: 10000 });
  const confirmText = await page.locator('#confirm-text').innerText();
  check('E2 ★ 匯入前跳出大字體二次確認',
    /匯入會覆蓋目前所有紀錄與城市/.test(confirmText), confirmText.trim());
  await page.click('#confirm-cancel');
  const cancelled = await pendingCancel;
  check('E2 ★ 按「先不要」完全不改動資料',
    cancelled.ok === false && cancelled.logs === bkPrep.changed,
    `ok=${cancelled.ok} logs=${cancelled.logs}`);

  // ★ 再觸發一次 → 按「確定還原」→ 資料應與匯出時完全一致
  const pendingOk = page.evaluate(async () => {
    const r = await window.__t.bk.importBackupFile(new File([window.__json], 'silver-city-backup.json'));
    return { ok: r.ok, logs: (await window.__t.storage.getAllLogs()).length };
  }).catch((e) => ({ ok: false, err: String(e) }));
  await page.waitForSelector('#confirm-modal:not([hidden])', { timeout: 10000 });
  await page.click('#confirm-ok');
  const restored = await pendingOk;
  check('E2 匯入成功', restored.ok === true, String(restored.err || ''));
  check('E2 ★ 匯入後資料與匯出時一致', restored.logs === bkPrep.before,
    `${bkPrep.before} → ${restored.logs}`);

  /* ── ③ 重整後不再彈出導覽 ───────────────────────────────────────── */
  mark('重整驗證導覽');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitBoot(page);
  await page.waitForTimeout(1000);
  const shown = await page.locator('#onboarding-modal:not([hidden])').count();
  check('E3 ★ 導覽關閉後重整不再彈出', shown === 0, `開啟中的導覽數=${shown}`);

  /* ── 生活紀錄頁的明信片按鈕 ─────────────────────────────────────── */
  await page.click('#btn-menu');
  await page.waitForSelector('#menu-list .menu__item', { state: 'visible' });
  await page.click('#menu-list .menu__item:has-text("生活紀錄")');
  await page.waitForSelector('#history-modal:not([hidden])');
  check('E1 生活紀錄頁頂部有「分享今日明信片」按鈕',
    await page.locator('#btn-postcard').count() === 1);

  /* ── ④ console.error === 0 ─────────────────────────────────────── */
  check('E4 console.error === 0', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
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
