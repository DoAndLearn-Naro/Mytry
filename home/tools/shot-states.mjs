/**
 * tools/shot-states.mjs — 補拍各狀態截圖（任務計時器、解鎖、抽屜換裝、窄螢幕）
 * 執行： node tools/shot-states.mjs
 */
import { chromium } from 'playwright';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });

function findChromium() {
  const cacheRoot = join(homedir(), 'AppData', 'Local', 'ms-playwright');
  if (existsSync(cacheRoot)) {
    for (const d of readdirSync(cacheRoot).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
      for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
        const exe = join(cacheRoot, d, rel);
        if (existsSync(exe)) return exe;
      }
    }
  }
  return null;
}

const browser = await chromium.launch({ executablePath: findChromium() });

async function shoot(name, { width, height }, fn, seed = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.addInitScript((s) => {
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('__seeded', '1');
      localStorage.setItem('warm-home:v1', JSON.stringify(s));
    }
  }, { version: 1, xp: 900, coins: 900, unlockedSlots: {}, unlockedVariants: {},
       equipped: {}, unlockedScenes: { sunny_balcony: true }, taskLog: {},
       activeSceneId: 'living_room', soundOn: false, seenIntro: true, ...seed });

  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  if (fn) await fn(page);
  await page.screenshot({ path: join(SHOTS, name), fullPage: false });
  await ctx.close();
  console.log('  shot:', name);
}

// 1. 任務計時器（運動任務有 timerSeconds=600）
await shoot('10-timer.png', { width: 430, height: 932 }, async (page) => {
  // exercise_spot 在 x=78% y=84%，先解鎖才能點
  await page.locator('.slot[data-slot-id="exercise_spot"]').click();
  await page.waitForTimeout(400);
  await page.locator('#unlock-confirm').click();
  await page.waitForTimeout(700);
  await page.locator('.slot[data-slot-id="exercise_spot"] .bubble').click();
  await page.waitForTimeout(400);
  await page.locator('#timer-toggle').click();      // 開始計時
  await page.waitForTimeout(1200);
});

// 2. 計時結束 + 已勾選完成
await shoot('11-timer-done.png', { width: 430, height: 932 }, async (page) => {
  await page.locator('.slot[data-slot-id="exercise_spot"]').click();
  await page.waitForTimeout(400);
  await page.locator('#unlock-confirm').click();
  await page.waitForTimeout(700);
  await page.locator('.slot[data-slot-id="exercise_spot"] .bubble').click();
  await page.waitForTimeout(400);
  await page.locator('#skip-timer').check();
  await page.locator('#task-done').check();
  await page.waitForTimeout(300);
});

// 3. 解鎖 Modal
await shoot('12-unlock.png', { width: 430, height: 932 }, async (page) => {
  await page.locator('.slot.is-locked:not(.slot--fill)').first().click();
  await page.waitForTimeout(500);
});

// 4. 抽屜款式切換
await shoot('13-drawer.png', { width: 430, height: 932 }, async (page) => {
  await page.locator('.slot[data-slot-id="sofa_spot"]').click();
  await page.waitForTimeout(600);
});

// 5. 窄螢幕（小螢幕手機）
await shoot('14-narrow.png', { width: 320, height: 640 }, null);

// 6. 平板 / 大螢幕
await shoot('15-wide.png', { width: 1024, height: 768 }, null);

// 7. 陽台場景
await shoot('16-balcony.png', { width: 430, height: 932 }, async (page) => {
  await page.locator('.sceneTab').nth(1).click();
  await page.waitForTimeout(700);
});

// 8. 冷卻中狀態（做完一個任務後）
await shoot('17-cooldown.png', { width: 430, height: 932 }, async (page) => {
  await page.locator('.bubble').first().click();
  await page.waitForTimeout(400);
  await page.locator('#task-done').check();
  await page.locator('#task-claim').click();
  await page.waitForTimeout(1400);
});

// 9. 抽屜收合後（視覺空間還給房間）
await shoot('18-drawer-collapsed.png', { width: 430, height: 932 }, async (page) => {
  await page.locator('.slot[data-slot-id="sofa_spot"]').click();
  await page.waitForTimeout(500);
  await page.locator('#drawer-close').click();      // 收合
  await page.waitForTimeout(600);
});

// 10. 冷卻中的家具 + 抽屜提示（顯示剩餘時間）
await shoot('19-cooling-notice.png', { width: 430, height: 932 }, async (page) => {
  // 點任務氣泡才會開任務視窗（點家具本身只是「選取」）
  await page.locator('.slot[data-slot-id="sofa_spot"] .bubble').click();
  await page.waitForTimeout(500);
  await page.locator('#task-done').check();
  await page.locator('#task-claim').click();
  await page.waitForTimeout(1500);
  await page.locator('.slot[data-slot-id="sofa_spot"]').click();   // 再點一次看冷卻提示
  await page.waitForTimeout(600);
});

await browser.close();
console.log('done');