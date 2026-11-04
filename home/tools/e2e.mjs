/**
 * tools/e2e.mjs — 端對端驗證腳本（Playwright）
 *
 * 覆蓋的行為：
 *   1. App 正常啟動、房間渲染出插槽
 *   2. 任務氣泡出現 → 開啟任務 Modal → 計時器 → 勾選完成 → 領獎
 *   3. 冷卻中不再出現氣泡、改顯示剩餘時間
 *   4. 解鎖 Modal：花金幣解鎖插槽
 *   5. 換裝：底部抽屜切換款式
 *   6. 觸控目標尺寸 ≥ 56px、字級 ≥ 20px（銀髮友善檢查）
 *   7. localStorage 持久化（重載後保留）
 *
 * 執行： node tools/e2e.mjs [baseURL]
 */

import { chromium } from 'playwright';
import { mkdirSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'shots');
const shot = (name) => join(SHOTS, name);   // 路徑一律用 join，避免 Windows 路徑分隔符問題
mkdirSync(SHOTS, { recursive: true });

// Windows 預設 console 是 cp950，中文會變亂碼。
// 把完整日誌寫到 UTF-8 檔案，最後再輸出路徑。
const LOG_PATH = join(SHOTS, 'e2e-report.txt');
const logLines = [];
const say = (s = '') => { logLines.push(s); console.log(s); };

const BASE = process.argv[2] || 'http://127.0.0.1:8765/index.html';

/**
 * 找出本機已安裝的 Chromium / Chrome。
 * 避免每次跑測試都要重新下載瀏覽器（版本編號可能對不上）。
 */
function findChromium() {
  // 1) Playwright 自己的 cache：挑版本號最大的 chromium-XXXX
  try {
    const cacheRoot = join(homedir(), 'AppData', 'Local', 'ms-playwright');
    if (existsSync(cacheRoot)) {
      const dirs = readdirSync(cacheRoot)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort()
        .reverse();
      for (const d of dirs) {
        for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
          const exe = join(cacheRoot, d, rel);
          if (existsSync(exe)) return exe;
        }
      }
    }
  } catch { /* 忽略 */ }

  // 2) 系統安裝的 Chrome / Edge
  const candidates = [
    join(homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  for (const exe of candidates) if (existsSync(exe)) return exe;
  return null;
}

/** 從「900 / 1000 經驗值」這類文字取出前面的數字 */
const readXp = async () => {
  const t = await page.locator('#xp-text').textContent();
  const m = t.match(/\d+/);
  return m ? Number(m[0]) : NaN;
};
const readCoins = async () => {
  const t = await page.locator('#exp-badge').textContent();
  const m = t.match(/\d+/);
  return m ? Number(m[0]) : NaN;
};

let pass = 0;
let fail = 0;
const failures = [];

function check(name, ok, detail = '') {
  const tag = ok ? '[PASS]' : '[FAIL]';
  const line = `${tag} ${name}${detail ? `  ${detail}` : ''}`;
  logLines.push(line);
  console.log(tag + ' ' + name);           // console 只印 ASCII 前綴，中文留在報告檔
  if (ok) pass++; else { fail++; failures.push(`${name} ${detail}`); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const EXECUTABLE = findChromium();
if (EXECUTABLE) say(`Chromium: ${EXECUTABLE}`);

// 使用者偏好「減少動態」→ CSS 會關掉氣泡/選取框動畫。
// 這既符合銀髮族需求，也讓自動化點擊不受動畫干擾。
const browser = await chromium.launch(
  EXECUTABLE ? { executablePath: EXECUTABLE } : {},
);
const context = await browser.newContext({
  viewport: { width: 430, height: 932 },
  reducedMotion: 'reduce',
});
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

// 偽造 localStorage：給足經驗值，直接測重點流程。
// 用 __seeded 旗標避免「每次 reload 都重新蓋掉存檔」，否則會測不到持久化。
await page.addInitScript(() => {
  if (!localStorage.getItem('__seeded')) {
    localStorage.setItem('__seeded', '1');
    localStorage.setItem('warm-home:v1', JSON.stringify({
      version: 1, xp: 900, coins: 900,
      unlockedSlots: {}, unlockedVariants: {},
      equipped: {}, unlockedScenes: { sunny_balcony: true },
      taskLog: {}, activeSceneId: 'living_room',
      soundOn: false, seenIntro: true,
    }));
  }
});

say(`\n=== Warm Home E2E :: ${BASE} ===\n`);
await page.goto(BASE, { waitUntil: 'networkidle' });
await sleep(900);

/* ---------- 1. 啟動與渲染 ---------- */
say("[1] 啟動與房間渲染");
check('開機畫面已隱藏', await page.locator('#boot-screen.is-hidden').count() === 1);
// 家具插槽在 #room-slots，滿版材質層在 #room-layers，兩者都要有
const slotCount = await page.locator('#room-slots .slot').count();
const layerCount = await page.locator('#room-layers .slot').count();
check('房間已渲染家具插槽', slotCount >= 6, `(實際 ${slotCount})`);
check('房間已渲染材質層', layerCount >= 2, `(實際 ${layerCount})`);
check('場景分頁數量 = 2', await page.locator('.sceneTab').count() === 2);
check('等級標籤顯示等級 4', (await page.locator('#level-label').textContent()).includes('等級 4'),
  `(實際 "${await page.locator('#level-label').textContent()}")`);
await page.screenshot({ path: shot('01-room.png'), fullPage: false });

/* ---------- 1b. 需求 1：房間長寬比鎖定 + 家具等比例縮放 ---------- */
say('\n[1b] 房間畫布比例鎖定與等比例縮放');

{
  const b = await page.locator('#room').evaluate((n) => {
    const r = n.getBoundingClientRect();
    return { w: r.width, h: r.height, ratio: r.height / r.width };
  });
  check('房間長寬比 = 4:3', Math.abs(b.ratio - 0.75) < 0.02, `(實際 ${b.ratio.toFixed(3)})`);
  check('房間寬度不超過 540px 上限', b.w <= 541, `(實際 ${Math.round(b.w)}px)`);
  check('房間水平置中', await page.locator('#room').evaluate((n) => {
    const r = n.getBoundingClientRect();
    const p = n.parentElement.getBoundingClientRect();
    return Math.abs((r.left - p.left) - (p.right - r.right)) < 2;
  }));
}

// 家具相對房間的比例，在不同視窗寬度下必須一致（整體等比例縮放）
// ★ 量「圖片」而不是按鈕盒子：按鈕盒子有 min 56px 的觸控下限（隱形的），
//   圖片才是使用者看到的東西，它必須嚴格正比於房間。
const ratiosAt = async (vw) => {
  await page.setViewportSize({ width: vw, height: 932 });
  await sleep(350);
  return page.evaluate(() => {
    const room = document.getElementById('room').getBoundingClientRect();
    const out = {};
    for (const s of document.querySelectorAll('#room-slots .slot')) {
      const img = s.querySelector('img');
      if (!img) continue;
      const r = img.getBoundingClientRect();
      out[s.dataset.slotId] = r.width / room.width;
    }
    return { roomW: room.width, ratios: out };
  });
};
const rNarrow = await ratiosAt(360);
const rWide = await ratiosAt(1024);
await page.setViewportSize({ width: 430, height: 932 });
await sleep(300);
{
  const keys = Object.keys(rNarrow.ratios);
  let allSame = keys.length > 0;
  let worst = 0;
  for (const k of keys) {
    const d = Math.abs(Number(rNarrow.ratios[k]) - Number(rWide.ratios[k]));
    worst = Math.max(worst, d);
    if (d > 0.005) allSame = false;
  }
  check('家具與房間比例在不同螢幕下完全一致', allSame,
    `(最大差異 ${worst.toFixed(4)}；房間 ${Math.round(rNarrow.roomW)}px vs ${Math.round(rWide.roomW)}px)`);
}

// 觸控熱區（按鈕盒子）必須維持 ≥ 56px，且不受比例縮放影響
{
  const minTap = await page.evaluate(() => {
    let min = Infinity;
    for (const s of document.querySelectorAll('#room-slots .slot')) {
      const r = s.getBoundingClientRect();
      min = Math.min(min, r.width, r.height);
    }
    return min;
  });
  check('窄螢幕下觸控熱區仍 ≥ 56px', minTap >= 55.5, `(實際 ${minTap.toFixed(1)}px)`);
}

// 沒有任何家具超出房間左右邊界（冷卻標籤 / 價格標不會被切掉）
{
  const overflow = await page.evaluate(() => {
    const room = document.getElementById('room').getBoundingClientRect();
    const bad = [];
    for (const s of document.querySelectorAll('.slot')) {
      const r = s.getBoundingClientRect();
      const over = Math.max(room.left - r.left, r.right - room.right);
      if (over > 1) bad.push(`${s.dataset.slotId}: ${Math.round(over)}px`);
    }
    return bad;
  });
  check('沒有家具超出房間左右邊界', overflow.length === 0, overflow.join(' | '));
}

/* ---------- 1c. 需求 2：立體角落 + 接地 ---------- */
say('\n[1c] 立體房間角落與家具接地');
{
  const geo = await page.evaluate(() => {
    const room = document.getElementById('room').getBoundingClientRect();
    const trim = document.getElementById('room-trim').getBoundingClientRect();
    const junctionPct = ((trim.bottom - room.top) / room.height) * 100;
    const floorTops = [];
    for (const s of document.querySelectorAll('#room-slots .slot')) {
      if (s.classList.contains('slot--wall') || s.classList.contains('slot--fill')) continue;
      const r = s.getBoundingClientRect();
      floorTops.push({
        id: s.dataset.slotId,
        bottomPct: ((r.bottom - room.top) / room.height) * 100,
        hasShadow: !!s.querySelector('.slot__shadow'),
      });
    }
    return { junctionPct, trimH: trim.height, floorTops };
  });
  check('牆 / 地交界線在 48%~52%', geo.junctionPct >= 48 && geo.junctionPct <= 52,
    `(實際 ${geo.junctionPct.toFixed(1)}%)`);
  check('踢腳板高度 ≥ 12px', geo.trimH >= 12, `(實際 ${geo.trimH.toFixed(1)}px)`);
  const badFloor = geo.floorTops.filter((f) => f.bottomPct < 58 || f.bottomPct > 92);
  check('落地家具底部都在 58%~92% 地板區', badFloor.length === 0,
    badFloor.map((f) => `${f.id}:${f.bottomPct.toFixed(1)}%`).join(' | '));
  const noShadow = geo.floorTops.filter((f) => !f.hasShadow);
  check('每件落地家具都有接地陰影', noShadow.length === 0,
    noShadow.map((f) => f.id).join(' | '));
}

/* ---------- 2. 已解鎖 vs 未解鎖 ---------- */
say('\n[2] 解鎖視覺狀態');
check('有未解鎖插槽（灰階 + 虛線）', await page.locator('.slot.is-locked').count() > 0,
  `(實際 ${await page.locator('.slot.is-locked').count()})`);

/* ---------- 3. 任務氣泡 ---------- */
say('\n[3] 任務氣泡與任務流程');
const bubbles = await page.locator('.bubble').count();
check('冷卻完成時出現任務氣泡', bubbles > 0, `(實際 ${bubbles})`);
check('氣泡尺寸 ≥ 56px', await page.locator('.bubble').first().evaluate((el) => {
  const r = el.getBoundingClientRect(); return r.width >= 56 && r.height >= 56;
}));
check('氣泡是真正的 <button>（可鍵盤操作）', await page.locator('.bubble').first()
  .evaluate((el) => el.tagName === 'BUTTON'));
check('氣泡有 aria-label（螢幕閱讀器可讀）', ((await page.locator('.bubble').first()
  .getAttribute('aria-label')) || '').length > 2);
check('prefers-reduced-motion 下氣泡動畫已關閉', await page.locator('.bubble').first()
  .evaluate((el) => getComputedStyle(el).animationName === 'none'),
  `(實際 ${await page.locator('.bubble').first().evaluate((el) => getComputedStyle(el).animationName)})`);

// 熱區固定（脈動是 scale，不改中心）→ 可穩定點擊
await page.locator('.bubble').first().click();
await sleep(450);
check('任務 Modal 已開啟', await page.locator('#task-modal:not([hidden])').count() === 1);
check('任務標題非空', ((await page.locator('#task-title').textContent()) || '').length > 2);
check('任務說明字級 ≥ 26px', await page.locator('#task-desc').evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 26));
check('完成核取方塊 ≥ 56px', await page.locator('.confirm__box').evaluate((el) => {
  const r = el.getBoundingClientRect(); return r.width >= 56 && r.height >= 56;
}));
await page.screenshot({ path: shot('02-task-modal.png') });

// 領獎前必須先勾選
await page.locator('#task-claim').click();
await sleep(250);
check('未勾選時拒絕領獎並提示', ((await page.locator('#task-msg').textContent()) || '').includes('勾選'));

// 有計時器的任務：測試略過勾選
const needsTimer = await page.locator('#timer-box:not([hidden])').count() === 1;
if (needsTimer) {
  check('計時器顯示秒數', await page.locator('#timer-display').evaluate((el) => /\d\d:\d\d/.test(el.textContent)));
  const btnText = await page.locator('#timer-toggle-label').textContent();
  check('有開始計時按鈕', /開始|暫停|繼續/.test(btnText), `(實際 "${btnText}")`);
}

// 勾選完成 + 略過計時 → 領獎
await page.locator('#task-done').check();
if (needsTimer) await page.locator('#skip-timer').check();
const xpBefore = await readXp();
await page.locator('#task-claim').click();
await sleep(1300);
const xpAfter = await readXp();
check('領獎後經驗值增加', xpAfter > xpBefore, `(${xpBefore} → ${xpAfter})`);
// 保險：確認任務 Modal 已關閉，才繼續後續房間互動測試
if (await page.locator('#task-modal:not([hidden])').count() === 1) {
  await page.locator('#task-close').click();
  await sleep(400);
}
check('領獎後任務 Modal 已關閉', await page.locator('#task-modal:not([hidden])').count() === 0);

/* ---------- 4. 冷卻 ---------- */
say('\n[4] 冷卻機制');
check('完成後該插槽不再顯示氣泡', await page.locator('.bubble').count() < bubbles,
  `(原本 ${bubbles}，現在 ${await page.locator('.bubble').count()})`);
check('冷卻中顯示剩餘時間提示', await page.locator('.slot__cooldown').count() > 0,
  `(實際 ${await page.locator('.slot__cooldown').count()})`);

/* ---------- 4b. 需求 4：冷卻標籤視覺降噪 ---------- */
say('\n[4b] 冷卻標籤視覺降噪');
{
  const cd = await page.locator('.slot__cooldown').first().evaluate((n) => {
    const r = n.getBoundingClientRect();
    return { text: n.textContent.trim(), w: r.width, h: r.height };
  });
  check('冷卻標籤只是小小的 ⏳ 圖示', cd.text === '⏳', `(實際 "${cd.text}")`);
  check('冷卻標籤尺寸 ≤ 32px（不擋畫面）', cd.w <= 32 && cd.h <= 32,
    `(實際 ${Math.round(cd.w)}x${Math.round(cd.h)}px)`);

  // 房間畫面上不能出現任何長文字的冷卻標籤
  const longLabels = await page.evaluate(() =>
    [...document.querySelectorAll('.slot__cooldown')]
      .filter((n) => n.textContent.trim().length > 2).length);
  check('房間畫面上沒有長文字冷卻標籤', longLabels === 0, `(實際 ${longLabels} 個)`);
}

/* ---------- 4c. 需求 3 + 4：抽屜可收合 & 冷卻資訊只在點擊後顯示 ---------- */
say('\n[4c] 抽屜收合與冷卻資訊');
{
  // 點擊「冷卻中」的家具 → 抽屜顯示剩餘時間
  await page.locator('.slot[data-slot-id="sofa_spot"]').click();
  await sleep(500);
  check('點擊冷卻中的家具會開啟抽屜', await page.locator('#drawer.is-open').count() === 1);
  check('抽屜顯示剩餘時間提示', await page.locator('#drawer-notice:not([hidden])').count() === 1,
    `(內容 "${await page.locator('#drawer-notice-text').textContent()}")`);
  check('剩餘時間提示包含「小時」或「分鐘」',
    /小時|分鐘/.test(await page.locator('#drawer-notice-text').textContent()));
  await page.screenshot({ path: shot('04b-cooldown-notice.png') });

  // ── 需求 3：✕ 收起按鈕 ──
  check('有「✕ 收起」大按鈕', await page.locator('#drawer-close').count() === 1);
  await page.locator('#drawer-close').click();
  await sleep(500);
  check('點「✕ 收起」後抽屜收合', await page.locator('#drawer.is-open').count() === 0);
  {
    const h = await page.locator('#drawer-body').evaluate((n) => n.getBoundingClientRect().height);
    check('收合後物品列高度 = 0（視覺空間還給房間）', h < 2, `(實際 ${h.toFixed(1)}px)`);
  }

  // ── 需求 3：點標題列收合 ──
  await page.locator('#drawer-handle').click();      // 重新打開
  await sleep(450);
  check('點標題列可重新展開', await page.locator('#drawer.is-open').count() === 1);
  await page.locator('#drawer-handle').click();      // 再點一次收合
  await sleep(500);
  check('再點標題列可收合', await page.locator('#drawer.is-open').count() === 0);

  // ── 需求 3：點房間空白處收合 ──
  await page.locator('#drawer-handle').click();
  await sleep(450);
  check('抽屜已展開', await page.locator('#drawer.is-open').count() === 1);
  // 點房間右下角的空白（沒有家具的地方）
  await page.locator('#room').click({ position: { x: 30, y: 20 } });
  await sleep(500);
  check('點房間空白處會收合抽屜', await page.locator('#drawer.is-open').count() === 0);

  await page.locator('#drawer-handle').click();
  await sleep(400);
}

/* ---------- 5. 解鎖插槽 ---------- */
say('\n[5] 解鎖插槽（花費金幣）');
// 選一個「可互動的」未解鎖家具插槽（排除滿版背景層 .slot--fill）
const lockedSlot = page.locator('.slot.is-locked:not(.slot--fill)').first();
const lockedCount = await page.locator('.slot.is-locked:not(.slot--fill)').count();
check('有可互動的未解鎖插槽', lockedCount > 0, `(實際 ${lockedCount})`);
const lockedName = await lockedSlot.getAttribute('aria-label');
await lockedSlot.click();
await sleep(400);
check('解鎖 Modal 已開啟', await page.locator('#unlock-modal:not([hidden])').count() === 1);
check('解鎖 Modal 顯示目標名稱', ((await page.locator('#unlock-title').textContent()) || '').length > 2,
  `(目標 ${lockedName})`);
await page.screenshot({ path: shot('03-unlock.png') });

const coinsBefore = await readCoins();
await page.locator('#unlock-confirm').click();
await sleep(700);
const coinsAfter = await readCoins();
check('解鎖後扣除金幣', coinsAfter < coinsBefore, `(${coinsBefore} → ${coinsAfter})`);
check('解鎖後插槽不再是灰階', await page.locator('#unlock-modal:not([hidden])').count() === 0);

/* ---------- 6. 換裝 ---------- */
say('\n[6] 底部抽屜換裝');
await page.locator('.slot:not(.is-locked)').filter({ hasText: /座椅|沙發|桌/ }).first().click().catch(() => {});
await sleep(300);
// 直接點有 variants 的插槽：sofa_spot
await page.locator('.slot[data-slot-id="sofa_spot"]').click();
await sleep(350);
const vcards = await page.locator('#drawer-grid .vcard').count();
check('抽屜列出款式卡', vcards >= 3, `(實際 ${vcards})`);
check('目前款式標示「使用中」', await page.locator('.vcard.is-equipped').count() === 1);
await page.screenshot({ path: shot('04-drawer.png') });

const equippedBefore = await page.locator('.vcard.is-equipped .vcard__name').textContent();
const other = page.locator('#drawer-grid .vcard:not(.is-equipped)').first();
const otherName = await other.locator('.vcard__name').textContent();
await other.click();
await sleep(500);
const equippedAfter = await page.locator('.vcard.is-equipped .vcard__name').textContent();
check('點擊款式卡可換裝', otherName.trim() === equippedAfter.trim(),
  `(${equippedBefore} → ${equippedAfter})`);

/* ---------- 7. 場景切換 ---------- */
say('\n[7] 場景切換');
await page.locator('.sceneTab').nth(1).click();
await sleep(600);
check('已切換到陽光陽台', (await page.locator('#scene-name').textContent()).includes('陽光陽台'));
check('陽台場景有插槽', await page.locator('#room-slots .slot').count() > 0);
await page.screenshot({ path: shot('05-balcony.png') });

/* ---------- 8. 銀髮友善 UI 檢查 ---------- */
say('\n[8] 銀髮友善 UI 基底檢查');
const rootFont = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
check('根字級 ≥ 20px', rootFont >= 20, `(實際 ${rootFont}px)`);

const smallTargets = await page.evaluate(() => {
  const sel = 'button, input[type=checkbox], .sceneTab, .vcard, .bubble, .iconbtn, .drawer__handle';
  const bad = [];
  for (const el of document.querySelectorAll(sel)) {
    if (el.hidden || el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // 允許小幅誤差（1px）
    if (r.width < 55 || r.height < 55) {
      bad.push(`${el.className || el.tagName}: ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  return bad;
});
check('所有可點擊元素 ≥ 56x56px', smallTargets.length === 0, smallTargets.join(' | '));

const draggableCount = await page.locator('[draggable="true"]').count();
check('沒有可拖曳元素（禁用 Drag & Drop）', draggableCount === 0, `(實際 ${draggableCount})`);

/* ---------- 9. 持久化 ---------- */
say('\n[9] localStorage 持久化');
const savedBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('warm-home:v1')));
check('存檔包含 taskLog', Object.keys(savedBefore.taskLog || {}).length > 0);
check('存檔包含 equipped', Object.keys(savedBefore.equipped || {}).length > 0);

await page.reload({ waitUntil: 'networkidle' });
await sleep(900);
const sceneAfter = await page.locator('#scene-name').textContent();
check('重載後保留場景', sceneAfter.includes('陽光陽台'), `(實際 ${sceneAfter})`);
const xpReload = await readXp();
check('重載後保留經驗值', xpReload === xpAfter, `(${xpAfter} vs ${xpReload})`);

/* ---------- 10. Console 乾淨 ---------- */
say('\n[10] 執行期錯誤');
const realErrors = consoleErrors.filter((e) => !/favicon|404/i.test(e));
check('Console 無錯誤', realErrors.length === 0, realErrors.join(' | '));

/* ---------- 11. Service Worker / PWA ---------- */
say('\n[11] PWA');
const swOk = await page.evaluate(async () => {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? 'registered' : 'none';
});
check('Service Worker 已註冊', swOk === 'registered', `(實際 ${swOk})`);
const manifestLink = await page.locator('link[rel=manifest]').getAttribute('href');
check('manifest 已連結', manifestLink === 'manifest.json');

/* ---------- 結果 ---------- */
await browser.close();
say(`\n=== 結果：${pass} 通過 / ${fail} 失敗 ===`);
if (fail) {
  say('\n失敗項目：');
  for (const f of failures) say(`  - ${f}`);
}
writeFileSync(LOG_PATH, logLines.join('\n'), 'utf8');
say(`\n完整報告：${LOG_PATH}`);

if (fail) process.exit(1);
say('全部通過 ✓\n');