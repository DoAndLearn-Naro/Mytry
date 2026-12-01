/**
 * tools/silver-city-e2e-v15.mjs — 期末 Demo 精進包實機驗收（V15）
 * ---------------------------------------------------------------------------
 * 覆蓋：
 *   ① NPC 氣泡塞入 24 字長句 → scrollWidth <= clientWidth（零水平溢出）
 *   ② 「資料備份」→ 連點標題 3 次 → 錯密碼被拒 → admin 載入 18 棟建築、
 *      城鎮名「金門示範小鎮」、歷史頁本月月曆 ＋ 連續天數 ≥ 5
 *   ③ 🔍 特大字體 → html.is-large-text 生效、重整保留、375×667 零頁面捲動
 *   ④ body 掛對應時段 time-* class；非 Standalone 顯示「加到手機桌面」＋點擊開引導卡
 *   ⑤ 0 console.error
 *
 * 用法：node tools/silver-city-e2e-v15.mjs > .tmp/e2e-v15-final.log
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
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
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
      if (!m.hasAttribute('hidden')) m.setAttribute('hidden', '');
    }
  });
  await page.waitForTimeout(120);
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

/* ==================================================================== 主流程 */
const server = await startServer(PROJECT);
const port = server.address().port;
const BASE = `http://127.0.0.1:${port}/index.html`;
const exe = findChromium();
console.log(`伺服器：${BASE}`);
console.log(`Chromium：${exe}`);
mkdirSync(join(ROOT, '.tmp'), { recursive: true });
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const errors = [];

try {
  /* ================= ① NPC 氣泡長句零水平溢出 ================= */
  const ctxA = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const pageA = await ctxA.newPage();
  pageA.on('console', (m) => { if (m.type() === 'error') errors.push('A:' + m.text()); });
  pageA.on('pageerror', (e) => errors.push('A:pageerror: ' + e.message));
  await boot(pageA);

  // 塞入 24 字長句的 NPC 氣泡
  const bubble = await pageA.evaluate(() => {
    const host = document.querySelector('#friends .friend') || document.querySelector('#friends');
    if (!host) return { ok: false, reason: 'no-host' };
    const el = document.createElement('span');
    el.className = 'friend__bubble';
    el.textContent = '今天也記得喝很多水還有吃藥跟散步跟買菜跟量血壓喔';
    host.appendChild(el);
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const out = {
      ok: true,
      len: el.textContent.length,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      left: r.left,
      right: r.right,
      innerWidth: window.innerWidth,
      whiteSpace: cs.whiteSpace,
      lineClamp: cs.webkitLineClamp,
    };
    el.remove();
    return out;
  });
  check('①-1 氣泡可容納 24 字長句', bubble.ok && bubble.len >= 24, `len=${bubble.len}`);
  check('①-2 ★ 氣泡零水平溢出（scrollWidth <= clientWidth）',
    bubble.ok && bubble.scrollWidth <= bubble.clientWidth,
    `scroll=${bubble.scrollWidth} client=${bubble.clientWidth}`);
  check('①-3 氣泡 white-space: normal（長句可折行）',
    bubble.ok && bubble.whiteSpace === 'normal', bubble.whiteSpace);
  check('①-4 氣泡最多 2 行（-webkit-line-clamp: 2）',
    bubble.ok && bubble.lineClamp === '2', bubble.lineClamp);
  check('①-5 氣泡不超出視口左右邊界',
    bubble.ok && bubble.left >= -1 && bubble.right <= bubble.innerWidth + 1,
    `left=${bubble.left?.toFixed(0)} right=${bubble.right?.toFixed(0)}`);
  await ctxA.close();

  /* ================= ② 隱藏彩蛋：示範範例城市 ================= */
  const ctxB = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const pageB = await ctxB.newPage();
  pageB.on('console', (m) => { if (m.type() === 'error') errors.push('B:' + m.text()); });
  pageB.on('pageerror', (e) => errors.push('B:pageerror: ' + e.message));
  await boot(pageB);

  // 開啟「☰ 選單」→「💾 資料備份」
  await pageB.click('#btn-menu');
  await pageB.waitForSelector('#menu-modal:not([hidden])', { timeout: 8000 });
  await pageB.waitForTimeout(300);
  await pageB.locator('#menu-list .menu__item', { hasText: '資料備份' }).first().click();
  await pageB.waitForSelector('#backup-modal:not([hidden])', { timeout: 8000 });
  await pageB.waitForTimeout(300);
  check('②-0 資料備份彈窗可開啟', await pageB.isVisible('#backup-modal'));

  // 標題文字「資料備份」2 秒內連點 3 次 → 密碼框出現
  const title = pageB.locator('#backup-title-text');
  await title.click();
  await title.click();
  await title.click();
  await pageB.waitForTimeout(400);
  const passBoxVisible = await pageB.isVisible('#demo-pass-box');
  check('②-1 ★ 標題連點 3 次開啟密碼輸入框', passBoxVisible, `visible=${passBoxVisible}`);

  // 錯誤密碼 → 溫和提示、不執行
  await pageB.fill('#demo-pass-input', 'wrongpass');
  await pageB.click('#demo-pass-ok');
  await pageB.waitForTimeout(500);
  const hintVisible = await pageB.isVisible('#demo-pass-hint');
  const hintText = ((await pageB.textContent('#demo-pass-hint')) || '').trim();
  const cityBefore = await pageB.textContent('#city-name-text');
  check('②-2 ★ 錯誤密碼被拒（溫和提示）',
    hintVisible && /密碼/.test(hintText), hintText.slice(0, 30));
  check('②-3 錯誤密碼未載入範例（城鎮名不變）',
    (cityBefore || '').trim() !== '金門示範小鎮', `city=${(cityBefore || '').trim()}`);

  // 正確密碼 admin → 載入範例城市
  await pageB.fill('#demo-pass-input', '  admin  ');
  await pageB.click('#demo-pass-ok');
  await pageB.waitForTimeout(1500);
  const city = ((await pageB.textContent('#city-name-text')) || '').trim();
  check('②-4 ★ 正確密碼載入示範城市（城鎮名「金門示範小鎮」）',
    city === '金門示範小鎮', `city=${city}`);

  const demo = await pageB.evaluate(async () => {
    const m = await import('./js/storage.js');
    const grid = await m.getGrid();
    const logs = await m.getAllLogs();
    const profile = await m.getProfile();
    const keys = {};
    for (const c of grid) {
      const k = `${c.type}_${c.level}`;
      keys[k] = (keys[k] || 0) + 1;
    }
    const days = new Set(logs.map((l) => l.dateKey));
    return {
      gridCount: grid.length,
      keys,
      logCount: logs.length,
      days: days.size,
      coins: profile.coins,
      totalCoins: profile.totalCoins,
      cityName: profile.cityName,
    };
  });
  check('②-5 ★ 載入 18 棟建築', demo.gridCount === 18, `grid=${demo.gridCount}`);
  check('②-6 ★ 涵蓋 6 大類與 Lv.1–Lv.4',
    new Set(Object.keys(demo.keys).map((k) => k.split('_')[0])).size === 6
    && new Set(Object.keys(demo.keys).map((k) => Number(k.split('_')[1]))).size === 4,
    JSON.stringify(demo.keys));
  const groups = Object.entries(demo.keys).filter(([k, n]) => n >= 2 && Number(k.split('_')[1]) < 4);
  check('②-7 ★ 含 2 組可立即合併的同類同級建築',
    groups.length === 2, groups.map(([k, n]) => `${k}×${n}`).join(','));
  check('②-8 ★ 5 天生活紀錄（金幣 320 / 累計 860）',
    demo.days >= 5 && demo.coins === 320 && demo.totalCoins === 860,
    `days=${demo.days} coins=${demo.coins} total=${demo.totalCoins}`);

  // 歷史頁：月曆 + 連續天數
  await pageB.click('#btn-menu');
  await pageB.waitForSelector('#menu-modal:not([hidden])', { timeout: 8000 });
  await pageB.waitForTimeout(250);
  await pageB.locator('#menu-list .menu__item', { hasText: '生活紀錄' }).first().click();
  await pageB.waitForSelector('#history-modal:not([hidden])', { timeout: 8000 });
  await pageB.waitForTimeout(700);
  const checkin = await pageB.evaluate(() => {
    const box = document.getElementById('history-checkin');
    if (!box) return { ok: false };
    const title = box.querySelector('.checkin__title');
    const days = box.querySelectorAll('.checkin__day:not(.is-blank)');
    const cols = box.querySelector('.checkin__grid')
      ? getComputedStyle(box.querySelector('.checkin__grid')).gridTemplateColumns.split(' ').length : 0;
    const m = /(\d+)/.exec(title ? title.textContent : '');
    // 每個有圓點的格子：核對「≥3 類別 → 暖金、否則 → 暖綠」
    let mismatch = 0;
    for (const cell of box.querySelectorAll('.checkin__day.has-log')) {
      const dot = cell.querySelector('.checkin__dot');
      if (!dot) continue;
      const n = Number((cell.getAttribute('aria-label') || '').match(/(\d+) 類別/)?.[1] || 0);
      const gold = dot.classList.contains('is-gold');
      if (gold !== (n >= 3)) mismatch += 1;
    }
    return {
      ok: true,
      title: title ? title.textContent.trim() : '',
      streak: m ? Number(m[1]) : 0,
      dayCells: days.length,
      cols,
      dots: box.querySelectorAll('.checkin__dot').length,
      gold: box.querySelectorAll('.checkin__dot.is-gold').length,
      green: box.querySelectorAll('.checkin__dot:not(.is-gold)').length,
      mismatch,
    };
  });
  check('②-9 ★ 歷史頁顯示本月打卡月曆（7 欄）',
    checkin.ok && checkin.cols === 7 && checkin.dayCells >= 28,
    `cols=${checkin.cols} cells=${checkin.dayCells}`);
  check('②-10 ★ 連續紀錄天數 ≥ 5 天',
    checkin.ok && checkin.streak >= 5, `streak=${checkin.streak} (${checkin.title})`);
  check('②-11 ★ 月曆圓點正確（≥3 類別→暖金，其餘→暖綠）',
    checkin.ok && checkin.dots >= 1 && checkin.mismatch === 0,
    `dots=${checkin.dots} green=${checkin.green} gold=${checkin.gold} mismatch=${checkin.mismatch}`);
  await ctxB.close();

  /* ================= ③ 特大字體開關 ================= */
  const ctxC = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const pageC = await ctxC.newPage();
  pageC.on('console', (m) => { if (m.type() === 'error') errors.push('C:' + m.text()); });
  pageC.on('pageerror', (e) => errors.push('C:pageerror: ' + e.message));
  await boot(pageC);

  await pageC.click('#btn-menu');
  await pageC.waitForSelector('#menu-modal:not([hidden])', { timeout: 8000 });
  await pageC.waitForTimeout(250);
  await pageC.locator('#menu-list .menu__item', { hasText: '特大字體' }).first().click();
  await pageC.waitForTimeout(700);
  const largeOn = await pageC.evaluate(() => document.documentElement.classList.contains('is-large-text'));
  check('③-1 ★ 選單切換後 html.is-large-text 生效', largeOn, `on=${largeOn}`);

  const fsBefore = await pageC.evaluate(() => ({
    scrollH: document.documentElement.scrollHeight,
    innerH: window.innerHeight,
    scale: getComputedStyle(document.documentElement).getPropertyValue('--font-scale').trim(),
  }));
  check('③-2 --font-scale = 1.18', fsBefore.scale === '1.18', `scale=${fsBefore.scale}`);
  check('③-3 ★ 375×667 主畫面零頁面捲動',
    fsBefore.scrollH <= fsBefore.innerH + 1,
    `scrollH=${fsBefore.scrollH} innerH=${fsBefore.innerH}`);

  // 重整後仍保留
  await pageC.reload({ waitUntil: 'load' });
  await pageC.waitForTimeout(1100);
  await forceHideModals(pageC);
  const largeAfter = await pageC.evaluate(() => document.documentElement.classList.contains('is-large-text'));
  check('③-4 ★ 重整後特大字體仍保留', largeAfter, `on=${largeAfter}`);

  // 關閉後再重整 → 應為關閉
  await pageC.click('#btn-menu');
  await pageC.waitForSelector('#menu-modal:not([hidden])', { timeout: 8000 });
  await pageC.waitForTimeout(250);
  await pageC.locator('#menu-list .menu__item', { hasText: '特大字體' }).first().click();
  await pageC.waitForTimeout(600);
  await pageC.reload({ waitUntil: 'load' });
  await pageC.waitForTimeout(1000);
  const largeOff = await pageC.evaluate(() => document.documentElement.classList.contains('is-large-text'));
  check('③-5 ★ 關閉後重整不殘留', !largeOff, `on=${largeOff}`);
  await ctxC.close();

  /* ================= ④ 日夜背景 + PWA 安裝 ================= */
  const ctxD = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const pageD = await ctxD.newPage();
  pageD.on('console', (m) => { if (m.type() === 'error') errors.push('D:' + m.text()); });
  pageD.on('pageerror', (e) => errors.push('D:pageerror: ' + e.message));
  await boot(pageD);

  const timeInfo = await pageD.evaluate(() => {
    const h = new Date().getHours();
    const expect = (h >= 5 && h <= 10) ? 'time-morning'
      : (h >= 11 && h <= 16) ? 'time-day'
        : (h >= 17 && h <= 19) ? 'time-evening' : 'time-night';
    const body = document.body;
    return {
      hour: h,
      expect,
      hasExpect: body.classList.contains(expect),
      all: ['time-morning', 'time-day', 'time-evening', 'time-night'].filter((c) => body.classList.contains(c)),
      bg: getComputedStyle(body).backgroundImage,
    };
  });
  check('④-1 ★ body 掛對應時段 time-* class',
    timeInfo.hasExpect && timeInfo.all.length === 1,
    `hour=${timeInfo.hour} class=${timeInfo.all.join(',')}`);
  check('④-2 ★ 時段背景為漸層（非純色）',
    /gradient/.test(timeInfo.bg), timeInfo.bg.slice(0, 40));

  // 非 Standalone → 選單顯示「加到手機桌面」
  await pageD.click('#btn-menu');
  await pageD.waitForSelector('#menu-modal:not([hidden])', { timeout: 8000 });
  await pageD.waitForTimeout(300);
  const installVisible = await pageD.isVisible('#install-btn');
  check('④-3 ★ 非 Standalone 模式顯示「加到手機桌面」', installVisible, `visible=${installVisible}`);
  const installFirst = await pageD.evaluate(() => {
    const btn = document.getElementById('install-btn');
    const list = document.getElementById('menu-list');
    if (!btn || !list) return false;
    const bt = btn.getBoundingClientRect();
    const lt = list.getBoundingClientRect();
    return bt.top <= lt.top + 1;
  });
  check('④-4 ★ 安裝按鈕位於選單最上方', installFirst);

  await pageD.click('#install-btn');
  await pageD.waitForTimeout(400);
  const guideVisible = await pageD.isVisible('#install-guide');
  const guideText = ((await pageD.textContent('#install-guide')) || '').replace(/\s+/g, ' ').trim();
  check('④-5 ★ 點擊可開啟 2 步驟安裝引導卡', guideVisible, `visible=${guideVisible}`);
  check('④-6 ★ 引導卡含「分享」與「加入主畫面」',
    /分享/.test(guideText) && /加入主畫面/.test(guideText), guideText.slice(0, 40));
  await ctxD.close();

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
  writeFileSync(join(ROOT, '.tmp', 'e2e-v15-final.log'), LOG.join('\n'), 'utf8');
}

process.exit(fail > 0 ? 1 : 0);
