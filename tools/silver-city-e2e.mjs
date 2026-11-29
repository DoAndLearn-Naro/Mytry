/**
 * silver-city Phase 3 上半 — Chromium 實機驗收
 * ---------------------------------------------------------------------------
 * 覆蓋：
 *   A49 語音按鈕主動顯示（大按鈕、≥56px）
 *   A50 不支援語音的瀏覽器 → 柔和提示（不隱藏、不報錯）
 *   A51 語音確認卡片（原文／類別／名稱／金額／可微調）
 *   A52 語音走防呆（30 分冷卻 → 防呆視窗 → 新的事件／按錯了；藥局 4 小時專屬視窗）
 *   A53 語音金額（50 元）
 *   A54 生活紀錄時間軸（分組、今日展開、時間/圖示/名稱/金額、統計）
 *   A55 時間軸與 logs 一致
 *   console.error === 0
 *
 * 用法：node tools/silver-city-e2e.mjs
 *
 * ★ 為什麼放在「根目錄 tools/」而不是 silver-city/tools/？
 *   silver-city 是 **零建置**專案（`tools/verify.mjs` 只能用 Node 內建模組，
 *   不得引入任何 npm 相依）。本檔需要瀏覽器自動化，因此放在根目錄，
 *   借用兄弟專案 `home/` 的 playwright（`home/node_modules`）。
 *   `silver-city/` 本體維持 100% 零相依、零 npm 安裝。
 */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { existsSync, readdirSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');                 // 專案根目錄（silver-city 的上一層）
const BASE_DIR = ROOT;
const require = createRequire(join(BASE_DIR, 'home', 'tools', 'noop.js'));
const { chromium } = require('playwright');

const PROJECT = join(BASE_DIR, 'silver-city');

let pass = 0;
let fail = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`[PASS] ${name}${detail ? '  ' + detail : ''}`); }
  else { fail++; failures.push(`${name} ${detail}`); console.log(`[FAIL] ${name}  ${detail}`); }
}

/* ---------------------------------------------------------------- 靜態伺服器 */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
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
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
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

/* ------------------------------------------------------------- Mock 語音 API */
const MOCK_SPEECH = `
class MockSpeechRecognition {
  constructor() {
    this.lang = ''; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
  }
  start() {
    const text = (window.__MOCK_SPEECH__ || '').trim();
    this.onstart && this.onstart();
    setTimeout(() => {
      const alt = { transcript: text, confidence: 0.95 };
      const r0 = [alt]; r0.isFinal = true; r0.length = 1;
      this.onresult && this.onresult({ results: [r0], resultIndex: 0 });
      this.onend && this.onend();
    }, 20);
  }
  stop() { this.onend && this.onend(); }
  abort() {}
}
window.SpeechRecognition = MockSpeechRecognition;
window.webkitSpeechRecognition = MockSpeechRecognition;
`;

const NO_SPEECH = `
try { delete window.SpeechRecognition; } catch (e) { window.SpeechRecognition = undefined; }
try { delete window.webkitSpeechRecognition; } catch (e) { window.webkitSpeechRecognition = undefined; }
`;

/* ------------------------------------------------------------------- 工具 */
const readLogs = (page) => page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('silver-city-db');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const rows = await new Promise((res, rej) => {
    const rq = db.transaction('logs', 'readonly').objectStore('logs').getAll();
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
  const prog = await new Promise((res, rej) => {
    const rq = db.transaction('progressBuffer', 'readonly').objectStore('progressBuffer').getAll();
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
  db.close();
  return { logs: rows, progress: prog };
});

/** 等 App 開機完成（棋盤 25 格都畫好） */
async function waitBoot(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#board .cell').length === 25,
    null, { timeout: 20000 },
  );
}

async function openNote(page) {
  const alreadyOpen = await page.locator('#note-modal:not([hidden])').count() === 1;
  if (alreadyOpen) return;
  await page.click('#btn-note');
  await page.waitForSelector('#note-cats .note__cat', { state: 'visible' });
  await page.waitForTimeout(200);
}

/**
 * 說一句話 → 等到確認卡片出現。
 * 若確認卡片還在畫面上（上一輪被防呆擋下），按「再說一次」重新收音。
 */
async function speak(page, text) {
  await page.evaluate((t) => { window.__MOCK_SPEECH__ = t; }, text);
  if (await page.locator('#voice-confirm-card').count() === 1) {
    await page.click('#voice-again-btn');
  } else {
    await page.click('#voice-start-btn');
  }
  await page.waitForSelector('#voice-confirm-card', { state: 'visible', timeout: 5000 });
}

/** 診斷：目前開著的 Modal */
async function dumpState(page, tag) {
  const s = await page.evaluate(() => ({
    openModals: [...document.querySelectorAll('.modal:not([hidden])')].map((m) => m.id),
    dedupeHidden: document.getElementById('dedupe-modal')?.hasAttribute('hidden'),
    card: !!document.getElementById('voice-confirm-card'),
  }));
  console.log('   [state]', tag, JSON.stringify(s));
}

/* ------------------------------------------------------------------- 主流程 */
const server = await startServer(PROJECT);
const port = server.address().port;
const BASE = `http://127.0.0.1:${port}/index.html`;
console.log(`伺服器：${BASE}`);

const exe = findChromium();
console.log(`Chromium：${exe}`);
const browser = await chromium.launch({ executablePath: exe, args: ['--autoplay-policy=no-user-gesture-required'] });

const consoleErrors = [];

try {
  /* ============================ 情境 1：支援語音 ============================ */
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(MOCK_SPEECH);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await waitBoot(page);

  // ── A49 語音按鈕主動顯示 ──
  await openNote(page);
  const voiceBtn = page.locator('#voice-start-btn');
  check('A49 語音按鈕主動顯示於 Step 1', await voiceBtn.count() === 1);
  check('A49 語音按鈕文案正確', (await voiceBtn.textContent()).includes('🎤 按一下，用說的記'));
  const box = await voiceBtn.boundingBox();
  check('A49 語音按鈕高度 >= 56px', !!box && box.height >= 56, `${box && Math.round(box.height)}px`);
  const slotFirst = await page.evaluate(() => {
    const slot = document.getElementById('note-voice-slot');
    const cats = document.getElementById('note-cats');
    return !!(slot.compareDocumentPosition(cats) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  check('A49 語音槽位在分類按鈕之前（最上方）', slotFirst === true);

  // ── A51 語音確認卡片（藥局）──
  await speak(page, '我剛剛吃了降血壓藥');
  check('A51 出現大字體確認卡片', await page.locator('#voice-confirm-card').count() === 1);
  check('A51 卡片顯示原文', (await page.locator('#voice-raw').textContent()).includes('我剛剛吃了降血壓藥'));
  const medOn = await page.locator('#voice-confirm-card .voice__cat[data-type="medicine"]').getAttribute('aria-pressed');
  check('A51 類別自動帶入「吃藥」', medOn === 'true');
  check('A51 名稱自動帶入', (await page.inputValue('#voice-name')).length > 0, await page.inputValue('#voice-name'));
  check('A51 可微調類別（6 大類按鈕）', await page.locator('#voice-confirm-card .voice__cat').count() === 6);
  check('A51 確認前尚未寫入資料', (await readLogs(page)).logs.length === 0);

  // ── 確認送出（走既有流程）──
  await page.click('#voice-ok-btn');
  await page.waitForTimeout(500);
  let data = await readLogs(page);
  check('A51 確認後寫入 logs 且 source=voice',
    data.logs.length === 1 && data.logs[0].source === 'voice',
    `logs=${data.logs.length} source=${data.logs[0] && data.logs[0].source}`);
  check('A51 寫入的類別為 medicine', !!(data.logs[0] && data.logs[0].type === 'medicine'));

  // ── A52 語音走防呆（喝水 30 分冷卻）──
  await openNote(page);
  await speak(page, '我剛剛喝了水');
  await page.click('#voice-ok-btn');
  await page.waitForTimeout(500);
  data = await readLogs(page);
  check('A52 第一次喝水已寫入', data.logs.length === 2 && data.logs.some((l) => l.type === 'water'),
    `logs=${data.logs.length}`);

  await openNote(page);
  await speak(page, '我又喝水了');
  await dumpState(page, '2nd water confirm');
  await page.click('#voice-ok-btn');
  await page.waitForTimeout(600);
  await dumpState(page, 'after 2nd water ok');
  const dedupeShown = await page.locator('#dedupe-modal:not([hidden])').count() === 1;
  check('A52 30 分內第二次喝水彈出防呆視窗', dedupeShown);
  if (dedupeShown) {
    check('A52 防呆視窗文案正確', (await page.locator('#dedupe-text').textContent()).includes('剛才記過'));

    // 選「不小心按錯了」→ 不寫入（記事視窗仍在，確認卡片還在）
    const before = (await readLogs(page)).logs.length;
    await page.click('#dedupe-cancel');
    await page.waitForTimeout(400);
    check('A52 選「按錯了」不寫入', (await readLogs(page)).logs.length === before);

    // 再語音一次 → 選「不同的新事件」→ 寫入且計入進度
    await speak(page, '我又喝水了');
    await page.click('#voice-ok-btn');
    await page.waitForSelector('#dedupe-modal:not([hidden])', { timeout: 8000 });
    await page.click('#dedupe-primary');
    await page.waitForTimeout(500);
    data = await readLogs(page);
    check('A52 選「新的事件」有寫入', data.logs.length === before + 1, `logs=${data.logs.length}`);
    const waterProg = data.progress.find((p) => p.type === 'water');
    check('A52 「新的事件」計入當日進度', !!waterProg && waterProg.current_count === 2,
      `current_count=${waterProg && waterProg.current_count}`);
  }

  // ── A53 語音金額 ──
  await page.keyboard.press('Escape');   // 關掉還開著的記事視窗
  await page.waitForTimeout(300);
  await openNote(page);
  await speak(page, '我花了50元買菜');
  const amountVal = await page.inputValue('#voice-amount');
  check('A53 金額自動帶入 50', amountVal === '50', amountVal);
  const vaultOn = await page.locator('#voice-confirm-card .voice__cat[data-type="vault"]').getAttribute('aria-pressed');
  check('A53 類別自動帶入「記帳」', vaultOn === 'true');
  check('A53 名稱自動帶入「買菜」', (await page.inputValue('#voice-name')) === '買菜', await page.inputValue('#voice-name'));
  await page.click('#voice-ok-btn');
  await page.waitForTimeout(500);
  data = await readLogs(page);
  const vaultLog = data.logs.find((l) => l.type === 'vault');
  check('A53 紀錄含金額 50', !!vaultLog && vaultLog.amount === 50, `amount=${vaultLog && vaultLog.amount}`);

  // 金庫當日達標 → 出現「零斷點蓋房」→ 先放倉庫（關閉記事視窗）
  const footVisible = await page.locator('#note-foot:not([hidden])').count() === 1;
  check('A53 達標後出現零斷點蓋房按鈕', footVisible);
  if (footVisible) {
    await page.click('#note-btn-warehouse');
    await page.waitForTimeout(400);
  }

  // ── A52-2 藥局 4 小時專屬防呆 ──
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await openNote(page);
  await speak(page, '我剛剛又吃藥了');
  await page.click('#voice-ok-btn');
  await page.waitForTimeout(600);
  const medDedupe = await page.locator('#dedupe-modal:not([hidden])').count() === 1;
  check('A52 藥局 4 小時內語音記藥彈防呆視窗', medDedupe);
  if (medDedupe) {
    check('A52 藥局防呆是專屬文案（吃另一種藥）',
      (await page.locator('#dedupe-primary').textContent()).includes('吃另一種藥'));
    check('A52 藥局防呆提供「延後 30 分鐘再提醒」',
      await page.locator('#dedupe-snooze:not([hidden])').count() === 1);
    const beforeMed = (await readLogs(page)).logs.length;
    await page.click('#dedupe-cancel');
    await page.waitForTimeout(400);
    check('A52 藥局按「按錯了」不寫入', (await readLogs(page)).logs.length === beforeMed);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ── A54 生活紀錄時間軸 ──
  await page.click('#btn-menu');
  await page.waitForSelector('#menu-modal:not([hidden])');
  await page.click('#menu-list button:has-text("生活紀錄")');
  await page.waitForSelector('#history-modal:not([hidden])', { timeout: 5000 });
  check('A54 生活紀錄視窗開啟', await page.locator('#history-modal:not([hidden])').count() === 1);

  const statCount = await page.locator('#history-stats .timeline__stat').count();
  check('A54 頂部有 3 個統計（完成／新增／升級）', statCount === 3, `${statCount}`);
  const statText = await page.locator('#history-stats').textContent();
  check('A54 統計含「今日完成事項」', statText.includes('今日完成事項'));
  check('A54 統計含「今日新增建築」', statText.includes('今日新增建築'));
  check('A54 統計含「今日升級建築」', statText.includes('今日升級建築'));

  const todayKey = data.logs[0].dateKey;
  const todayCount = data.logs.filter((l) => l.dateKey === todayKey).length;
  const statNum = await page.locator('#history-stats .timeline__stat').first().locator('.timeline__stat-num').textContent();
  check('A55 今日完成事項數與 logs 一致', Number(statNum) === todayCount, `${statNum} vs ${todayCount}`);

  const dayOpen = await page.locator('#history-list details.timeline__day[open]').count();
  check('A54 今日預設展開', dayOpen === 1, `${dayOpen}`);

  const itemCount = await page.locator('#history-list .timeline__item').count();
  check('A54 時間軸列出今日全部紀錄', itemCount === todayCount, `${itemCount} vs ${todayCount}`);
  const firstItem = await page.locator('#history-list .timeline__item').first().textContent();
  check('A54 每筆含時間', /\d{2}:\d{2}/.test(firstItem), firstItem.trim());
  check('A54 每筆含類別圖示', /[💧💊💰🌱🍵🏥]/u.test(firstItem), firstItem.trim());
  const amountItem = await page.locator('#history-list .timeline__item', { hasText: '買菜' }).first().textContent();
  check('A54 金額有顯示', amountItem.includes('50'), amountItem.trim());

  // ── A55 關閉再開資料不變 ──
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ── A54 分組：塞一筆「昨天」的紀錄 → 應該多出一組（收合）──
  await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('silver-city-db'); r.onsuccess = () => res(r.result);
    });
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const pad = (n) => String(n).padStart(2, '0');
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const ts = d.getTime();
    await new Promise((res) => {
      const rq = db.transaction('logs', 'readwrite').objectStore('logs').add({
        type: 'wellness', itemName: '昨天的散步', normalizedName: '昨天的散步',
        amount: null, note: '', time_stamp: ts, dateKey: key, source: 'manual',
        counted: true, isDuplicateGuard: false, createdAt: ts,
      });
      rq.onsuccess = () => res();
    });
    db.close();
  });

  await page.click('#btn-menu');
  await page.click('#menu-list button:has-text("生活紀錄")');
  await page.waitForSelector('#history-modal:not([hidden])');
  const groups = await page.locator('#history-list details.timeline__day').count();
  check('A54 依日期分組（今天 + 昨天 = 2 組）', groups === 2, `${groups}`);
  const openGroups = await page.locator('#history-list details.timeline__day[open]').count();
  check('A54 只有今日展開（昨天收合）', openGroups === 1, `${openGroups}`);
  const dayLabels = await page.locator('#history-list .timeline__daylabel').allTextContents();
  check('A54 日期標籤含「今天」「昨天」',
    dayLabels.includes('今天') && dayLabels.includes('昨天'), dayLabels.join('/'));
  // 點標題列可展開昨天
  await page.locator('#history-list .timeline__day').nth(1).locator('summary').click();
  await page.waitForTimeout(300);
  check('A54 點標題列可展開其他日期',
    await page.locator('#history-list details.timeline__day[open]').count() === 2);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.click('#btn-menu');
  await page.click('#menu-list button:has-text("生活紀錄")');
  await page.waitForSelector('#history-modal:not([hidden])');
  check('A55 重開時間軸筆數一致（含昨天那筆）',
    await page.locator('#history-list .timeline__item').count() === todayCount + 1,
    `${await page.locator('#history-list .timeline__item').count()} vs ${todayCount + 1}`);
  await page.keyboard.press('Escape');

  await ctx.close();

  /* ======================= 情境 2：不支援語音的瀏覽器 ======================= */
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx2.addInitScript(NO_SPEECH);
  const page2 = await ctx2.newPage();
  page2.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('ctx2: ' + m.text()); });
  page2.on('pageerror', (e) => consoleErrors.push('ctx2 pageerror: ' + e.message));
  await page2.goto(BASE, { waitUntil: 'networkidle' });
  await waitBoot(page2);

  await openNote(page2);
  check('A50 不支援時顯示柔和提示', await page2.locator('#voice-unsupported').count() === 1);
  check('A50 提示文案正確',
    (await page2.locator('#voice-unsupported').textContent()).includes('此瀏覽器不支援語音'));
  check('A50 沒有隱藏語音槽位', await page2.locator('#note-voice-slot').isVisible());
  check('A50 語音按鈕不存在但未報錯', await page2.locator('#voice-start-btn').count() === 0);
  check('A50 6 大類按鈕仍可正常使用', await page2.locator('#note-cats .note__cat').count() === 6);

  // 仍可正常記事
  await page2.click('#note-cats .note__cat[data-type="water"]');
  await page2.waitForSelector('#note-step2:not([hidden])');
  await page2.fill('#note-custom-water', '喝水');
  await page2.click('#note-submit-water');
  await page2.waitForTimeout(600);
  const d2 = await readLogs(page2);
  check('A50 手動記事仍正常', d2.logs.length === 1 && d2.logs[0].type === 'water',
    `logs=${d2.logs.length}`);
  await ctx2.close();

  /* ============================== console 檢查 ============================== */
  check('主控台無 console.error / 未捕捉錯誤', consoleErrors.length === 0, consoleErrors.join(' | '));
} catch (err) {
  fail++;
  failures.push('執行例外：' + err.message);
  console.log('[ERROR] ' + err.stack);
} finally {
  await browser.close();
  server.close();
}

console.log('\n' + '─'.repeat(56));
console.log(`通過 ${pass} 項 / 失敗 ${fail} 項`);
if (fail) {
  for (const f of failures) console.log('  · ' + f);
  process.exit(1);
}
console.log('✅ Chromium 實機驗收全數通過');
