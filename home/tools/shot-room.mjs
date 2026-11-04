/**
 * tools/shot-room.mjs — 只截房間畫布（放大檢視角落立體感與接地陰影）
 * 執行： node tools/shot-room.mjs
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

async function shotRoom(name, { width, height }, sceneId, seed = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  await page.addInitScript((s) => {
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('__seeded', '1');
      localStorage.setItem('warm-home:v1', JSON.stringify(s));
    }
  }, { version: 1, xp: 900, coins: 900, unlockedSlots: {}, unlockedVariants: {},
       equipped: {}, unlockedScenes: { sunny_balcony: true }, taskLog: {},
       activeSceneId: sceneId, soundOn: false, seenIntro: true, ...seed });

  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.locator('#room').screenshot({ path: join(SHOTS, name) });
  await ctx.close();
  console.log('  shot:', name);
}

// 客廳（正常尺寸）
await shotRoom('20-room-living.png', { width: 430, height: 932 }, 'living_room');
// 客廳（平板 → 房間鎖在 540px 上限）
await shotRoom('21-room-living-wide.png', { width: 1024, height: 768 }, 'living_room');
// 陽台
await shotRoom('22-room-balcony.png', { width: 430, height: 932 }, 'sunny_balcony');
// 冷卻中：所有任務都在冷卻 → 檢查畫面是否乾淨
await shotRoom('23-room-all-cooling.png', { width: 430, height: 932 }, 'living_room', {
  taskLog: {
    'living_room:plant_spot': Date.now(),
    'living_room:sofa_spot': Date.now(),
    'living_room:table_spot': Date.now(),
    'living_room:lamp_spot': Date.now(),
    'living_room:exercise_spot': Date.now(),
  },
});

await browser.close();
console.log('done');