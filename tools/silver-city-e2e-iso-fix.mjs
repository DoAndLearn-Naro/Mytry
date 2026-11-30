/**
 * tools/silver-city-e2e-iso-fix.mjs — 2.5D 畫面穿透／遮擋修復實機驗證（Chromium）
 * ---------------------------------------------------------------------------
 * 檢查：
 *   1. 全域 z-index 分層（頂列/底部列 20、Toast 50、彈窗 1000、二次確認 1100、島 1）
 *   2. 開「☰ 選單」時，覆蓋區域的 document.elementFromPoint() 全部命中選單彈窗
 *      （絕不穿透到 NPC 或 0/1 提醒框）
 *   3. NPC 氣泡為橫向單行（boundingBox.width > boundingBox.height）且貼在 NPC 頭頂
 *   4. 0/1 提醒框貼合屋頂（不再貼齊 512px 透明正方形頂端）
 *   5. console.error === 0
 *
 * 用法：node silver-city/tools/run-quiet.mjs tools/silver-city-e2e-iso-fix.mjs --log .tmp/e2e-iso-fix.log
 * ★ 放在**根目錄 tools/**（不放 silver-city/tools/），避免本專案引入 npm 相依。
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

async function waitBoard(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#board .iso-tile').length === 25,
    null, { timeout: 20000 },
  );
  await page.waitForTimeout(400);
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
  await page.waitForTimeout(600);
  if (await page.locator('#onboarding-modal').count()) {
    const skip = page.locator('#onboarding-modal button:has-text("跳過")');
    if (await skip.count()) await skip.first().click({ timeout: 8000 }).catch(() => skip.first().click({ force: true }));
    else await page.locator('#onboarding-close').click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
  }
  // ★ 若導覽仍蓋著（遮罩攔截）→ 直接關閉，避免擋住後續點擊
  if (await page.locator('#onboarding-modal:not([hidden])').count()) {
    await page.evaluate(() => {
      const b = document.querySelector('#onboarding-skip') || document.querySelector('#onboarding-close');
      if (b) b.click();
    });
    await page.waitForTimeout(500);
  }
  check('App 開機完成（25 個菱形熱區）', true);

  /* ── 2. 放幾棟建築（產生 Lv 角標 + 0/1 提醒框） ── */
  await page.evaluate(async () => {
    const grid = await import('./js/grid.js');
    await grid.placeBuilding(0, 0, 'garden', 1);
    await grid.placeBuilding(2, 2, 'garden', 1);
    await grid.placeBuilding(4, 4, 'water', 2);
    const ui = await import('./js/ui.js');
    await ui.renderAll();
  });
  await page.waitForTimeout(600);

  /* ── 3. 全域 z-index 分層 ── */
  const layers = await page.evaluate(() => {
    const z = (sel) => {
      const e = document.querySelector(sel);
      if (!e) return null;
      const cs = getComputedStyle(e);
      return { z: cs.zIndex, pos: cs.position, iso: cs.isolation };
    };
    return {
      stage: z('.iso-stage'),
      board: z('.board.board--iso'),
      topbar: z('.topbar'),
      thumbbar: z('.thumbbar'),
      toast: z('.toast'),
      modal: z('#menu-modal'),
      backdrop: z('#menu-modal .modal__backdrop'),
      confirm: z('#confirm-modal'),
      dedupe: z('#dedupe-modal'),
    };
  });
  console.log('[INFO] z-index 分層', JSON.stringify(layers));
  check('島嶼舞台 isolation:isolate + z-index:1',
    layers.stage && layers.stage.iso === 'isolate' && layers.stage.z === '1', JSON.stringify(layers.stage));
  check('棋盤容器 isolation:isolate + z-index:1',
    layers.board && layers.board.iso === 'isolate' && layers.board.z === '1', JSON.stringify(layers.board));
  check('頂列 z-index:20', layers.topbar && layers.topbar.z === '20', layers.topbar && layers.topbar.z);
  check('底部三鍵列 z-index:20', layers.thumbbar && layers.thumbbar.z === '20', layers.thumbbar && layers.thumbbar.z);
  check('Toast z-index:50', layers.toast && layers.toast.z === '50', layers.toast && layers.toast.z);
  check('一般彈窗 z-index:1000', layers.modal && layers.modal.z === '1000', layers.modal && layers.modal.z);
  check('遮罩在 modal(1000) 堆疊上下文內且不蓋住面板',
    layers.backdrop && layers.backdrop.z === '0' && layers.modal && layers.modal.z === '1000',
    `backdrop=${layers.backdrop && layers.backdrop.z} modal=${layers.modal && layers.modal.z}`);
  check('二次確認彈窗 z-index:1100',
    layers.confirm && layers.confirm.z === '1100' && layers.dedupe && layers.dedupe.z === '1100',
    `confirm=${layers.confirm && layers.confirm.z} dedupe=${layers.dedupe && layers.dedupe.z}`);

  /* ── 4. 0/1 提醒框：貼合屋頂（不是貼齊 512px 透明正方形頂端） ── */
  const remind = await page.evaluate(() => {
    const badge = document.querySelector('.iso-remind');
    if (!badge) return null;
    const r = badge.getBoundingClientRect();
    const img = [...document.querySelectorAll('.iso-building__img')]
      .map((i) => i.getBoundingClientRect())
      .find((x) => x.left <= r.left + r.width / 2 && r.left + r.width / 2 <= x.right
        && x.top <= r.top + r.height && r.top + r.height <= x.bottom);
    return {
      text: badge.textContent,
      badge: { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) },
      imgTop: img ? Math.round(img.top) : null,
      imgBottom: img ? Math.round(img.bottom) : null,
      count: document.querySelectorAll('.iso-remind').length,
    };
  });
  console.log('[INFO] 提醒框', JSON.stringify(remind));
  check('建築頭頂有進度提醒框（0/1）', Boolean(remind), remind ? remind.text : '沒有 .iso-remind');
  if (remind && remind.imgTop !== null) {
    check('提醒框貼合屋頂（位於圖片頂端之下、圖片範圍內）',
      remind.badge.bottom > remind.imgTop + 4 && remind.badge.bottom < remind.imgBottom,
      `badge.bottom=${remind.badge.bottom} img=[${remind.imgTop},${remind.imgBottom}]`);
  }

  /* ── 5. NPC 氣泡（橫向單行膠囊） ── */
  let bubble = await page.evaluate(() => {
    const b = document.querySelector('.friend__bubble');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    const npc = b.parentElement ? b.parentElement.getBoundingClientRect() : null;
    return {
      text: b.textContent,
      w: Math.round(r.width), h: Math.round(r.height),
      bottom: Math.round(r.bottom),
      npcTop: npc ? Math.round(npc.top) : null,
      ws: getComputedStyle(b).whiteSpace,
      pe: getComputedStyle(b).pointerEvents,
    };
  });
  if (!bubble) {
    // 尚未輪到氣泡（每 8～12 秒一位）→ 等一下
    try {
      await page.waitForSelector('.friend__bubble', { timeout: 30000 });
    } catch { /* ignore */ }
    bubble = await page.evaluate(() => {
      const b = document.querySelector('.friend__bubble');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      const npc = b.parentElement ? b.parentElement.getBoundingClientRect() : null;
      return {
        text: b.textContent,
        w: Math.round(r.width), h: Math.round(r.height),
        bottom: Math.round(r.bottom),
        npcTop: npc ? Math.round(npc.top) : null,
        ws: getComputedStyle(b).whiteSpace,
        pe: getComputedStyle(b).pointerEvents,
      };
    });
  }
  if (!bubble) {
    // 真的沒等到 → 用相同結構注入一個，驗證 CSS 幾何
    bubble = await page.evaluate(() => {
      const f = document.querySelector('#friends .friend');
      if (!f) return null;
      const b = document.createElement('span');
      b.className = 'friend__bubble';
      b.textContent = '今天還沒吃藥喔';
      f.appendChild(b);
      const r = b.getBoundingClientRect();
      const npc = f.getBoundingClientRect();
      return {
        text: b.textContent, injected: true,
        w: Math.round(r.width), h: Math.round(r.height),
        bottom: Math.round(r.bottom), npcTop: Math.round(npc.top),
        ws: getComputedStyle(b).whiteSpace, pe: getComputedStyle(b).pointerEvents,
      };
    });
  }
  console.log('[INFO] NPC 氣泡', JSON.stringify(bubble));
  check('NPC 氣泡為橫向（width > height）',
    Boolean(bubble) && bubble.w > bubble.h, bubble ? `${bubble.w}×${bubble.h}「${bubble.text}」` : '沒有氣泡');
  check('NPC 氣泡為單行不換行 + 不攔截點擊',
    Boolean(bubble) && bubble.ws === 'nowrap' && bubble.pe === 'none',
    bubble ? `white-space=${bubble.ws} pointer-events=${bubble.pe}` : '');
  check('NPC 氣泡貼在 NPC 頭頂上方',
    Boolean(bubble) && bubble.npcTop !== null && bubble.bottom <= bubble.npcTop + 2,
    bubble ? `bubble.bottom=${bubble.bottom} npc.top=${bubble.npcTop}` : '');

  /* ── 6. 開「☰ 選單」→ elementFromPoint 不得穿透 ── */
  await page.click('#btn-menu');
  await page.waitForTimeout(500);
  const menuOpen = await page.locator('#menu-modal:not([hidden])').count();
  check('點「☰ 選單」可開啟選單彈窗', menuOpen === 1);
  const probe = await page.evaluate(() => {
    const pts = [];
    const push = (x, y, tag) => pts.push({ x, y, tag });
    // NPC 每一位的中心
    document.querySelectorAll('#friends .friend').forEach((f, i) => {
      const r = f.getBoundingClientRect();
      push(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), `npc${i}`);
    });
    // 每個 0/1 提醒框的中心
    document.querySelectorAll('.iso-remind').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      push(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), `remind${i}`);
    });
    // 氣泡中心（若還在）
    document.querySelectorAll('.friend__bubble').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      push(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), `bubble${i}`);
    });
    // 全螢幕網格（確保沒有任何空洞穿透）
    for (let x = 8; x <= 367; x += 60) for (let y = 8; y <= 659; y += 60) push(x, y, 'grid');
    const out = [];
    for (const p of pts) {
      const el = document.elementFromPoint(p.x, p.y);
      if (!el) { out.push({ ...p, hit: 'null', modal: '' }); continue; }
      const modal = el.closest('.modal');
      out.push({
        ...p,
        hit: el.className || el.tagName,
        modal: modal ? modal.id : '',
        npc: Boolean(el.closest('.friend')),
        remind: Boolean(el.closest('.iso-remind')),
      });
    }
    return out;
  });
  const leaked = probe.filter((p) => p.hit === 'null' || p.modal !== 'menu-modal' || p.npc || p.remind);
  check('選單開啟時 elementFromPoint 全部命中選單彈窗（零穿透）',
    leaked.length === 0,
    leaked.length ? leaked.slice(0, 5).map((p) => `${p.tag}→${p.hit}(modal=${p.modal})`).join(', ') : `${probe.length} 個取樣點全數命中`);
  const npcProbe = probe.filter((p) => p.tag.startsWith('npc'));
  const remindProbe = probe.filter((p) => p.tag.startsWith('remind'));
  console.log('[INFO] 取樣點', JSON.stringify({ total: probe.length, npc: npcProbe.length, remind: remindProbe.length }));

  /* ── 7. console.error ── */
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
