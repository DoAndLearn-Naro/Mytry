/**
 * tools/verify.mjs — 零相依驗證腳本
 * ---------------------------------------------------------------------------
 * 用法： node tools/verify.mjs
 * （不需要 npm install，不依賴任何第三方套件）
 *
 * 實作 AGENTS.md §6.1 的 V1～V15 機械驗收。全部通過才允許 commit。
 * ========================================================================= */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let pass = 0;
let fail = 0;
const failures = [];

function check(id, label, ok, detail = '') {
  if (ok) {
    pass++;
    console.log(`  \x1b[32m✓\x1b[0m ${id} ${label}${detail ? `  \x1b[90m(${detail})\x1b[0m` : ''}`);
  } else {
    fail++;
    failures.push(`${id} ${label}${detail ? ` -> ${detail}` : ''}`);
    console.log(`  \x1b[31m✗\x1b[0m ${id} ${label}${detail ? `  \x1b[31m(${detail})\x1b[0m` : ''}`);
  }
}

function section(title) {
  console.log(`\n\x1b[1m${title}\x1b[0m`);
}

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const exists = (rel) => existsSync(join(ROOT, rel));

/** 遞迴列出某目錄下的檔案（相對路徑） */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

/* =========================================================================
   載入專案原始碼
   ========================================================================= */
const config = await import(pathToFileURL(join(ROOT, 'js/config.js')).href);

const srcFiles = walk('js').filter((f) => f.endsWith('.js'));
const cssFiles = walk('css').filter((f) => f.endsWith('.css'));
const html = read('index.html');
const swSrc = read('sw.js');
const storageSrc = read('js/storage.js');
const configSrc = read('js/config.js');
const schema = read('DATA_SCHEMA.md');
const agents = read('AGENTS.md');

const allSrc = [html, swSrc, ...srcFiles.map(read), ...cssFiles.map(read)].join('\n');

console.log('\x1b[1m銀髮生活城市 — 機械驗收\x1b[0m');
console.log(`\x1b[90m專案根目錄：${ROOT}\x1b[0m`);

/* =========================================================================
   V1 — 零建置
   ========================================================================= */
section('V1 — 零建置、純靜態架構');
{
  const pkgExists = exists('package.json');
  check('V1', '沒有 package.json（不需要 npm install）', !pkgExists);
  const lockfiles = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'].filter(exists);
  check('V1', '沒有 lockfile', lockfiles.length === 0, lockfiles.join(', '));
  const nodeModules = exists('node_modules');
  check('V1', '沒有 node_modules', !nodeModules);
}

/* =========================================================================
   V2 — 單一資料存取層
   ========================================================================= */
section('V2 — 單一資料存取層');
{
  // 只看「真正的 API 使用」，不看註解裡的字樣
  const offenders = srcFiles.filter((f) => {
    if (f === 'js/storage.js') return false;
    const s = read(f);
    return /\bindexedDB\s*[.(]/.test(s) || /\bIDBKeyRange\b/.test(s)
      || /\bopenCursor\s*\(/.test(s) || /\bcreateObjectStore\s*\(/.test(s);
  });
  check('V2', 'indexedDB 只出現在 js/storage.js', offenders.length === 0, offenders.join(', '));

  const storageHasAll = /export function getDB/.test(storageSrc)
    && /export function runTx/.test(storageSrc)
    && /export async function exportAll/.test(storageSrc)
    && /export async function importAll/.test(storageSrc);
  check('V2', 'storage.js 提供 getDB / runTx / exportAll / importAll', storageHasAll);

  const localStorageUse = srcFiles.filter((f) => /\blocalStorage\b|\bsessionStorage\b|document\.cookie/.test(read(f)));
  check('V2', '沒有使用 localStorage / sessionStorage / cookie', localStorageUse.length === 0, localStorageUse.join(', '));

  // ★ IndexedDB 的 key 不能是 boolean（會丟 DataError）→ 索引欄位若是 boolean 必須用 0/1
  const boolKeyed = [];
  for (const f of srcFiles) {
    const s = read(f);
    for (const m of s.matchAll(/\.(?:getAll|get|openCursor|getKey)\(\s*(true|false)\s*\)/g)) {
      boolKeyed.push(`${f}: ${m[0]}`);
    }
  }
  check('V2', '沒有把 boolean 當成 IndexedDB 的 key（會 DataError）', boolKeyed.length === 0, boolKeyed.join(', '));
}

/* =========================================================================
   V3 / V4 — 建築目錄與 Emoji Fallback
   ========================================================================= */
section('V3 / V4 — 建築目錄與 Emoji Fallback');
{
  const buildings = config.BUILDINGS;
  check('V3', '建築總數 = 24', buildings.length === 24, `${buildings.length} 棟`);

  const types = [...new Set(buildings.map((b) => b.type))];
  check('V3', '6 個類別', types.length === 6, types.join(', '));

  let pathOk = true;
  for (const b of buildings) {
    if (b.imagePath !== `assets/buildings/${b.type}_lv${b.level}.png`) pathOk = false;
  }
  check('V3', '美術路徑符合 assets/buildings/{type}_lv{N}.png', pathOk);

  const levelsOk = types.every((t) =>
    [1, 2, 3, 4].every((lv) => buildings.some((b) => b.type === t && b.level === lv)));
  check('V3', '每個類別都有 Lv.1～Lv.4', levelsOk);

  const allEmoji = buildings.map((b) => b.emoji);
  check('V4', '24 個 Emoji 全部存在且非空', allEmoji.every((e) => typeof e === 'string' && e.trim().length > 0));
  check('V4', '24 個 Emoji 全域不重複', new Set(allEmoji).size === 24, `${new Set(allEmoji).size} 個相異`);

  const perTypeDistinct = types.every((t) => {
    const set = new Set(buildings.filter((b) => b.type === t).map((b) => b.emoji));
    return set.size === 4;
  });
  check('V4', '同類別 4 級 Emoji 互不相同', perTypeDistinct);

  const displayOk = buildings.every((b) => b.displayName === `${config.getCategory(b.type).name}(Lv.${b.level})`);
  check('V3', '顯示格式為【類別名(Lv.N)】', displayOk);
}

/* =========================================================================
   V5 — 閾值合理性
   ========================================================================= */
section('V5 — 達標閾值');
{
  const byType = Object.fromEntries(config.CATEGORIES.map((c) => [c.type, c]));
  check('V5', 'water target = 3', byType.water?.target === 3);
  check('V5', 'medicine 預設 target = 2', byType.medicine?.target === 2);
  check('V5', 'vault / garden / social / wellness target = 1',
    byType.vault?.target === 1 && byType.garden?.target === 1
    && byType.social?.target === 1 && byType.wellness?.target === 1);
  check('V5', '所有 target ≥ 1', config.CATEGORIES.every((c) => c.target >= 1));
}

/* =========================================================================
   V6 — 索引完整性
   ========================================================================= */
section('V6 — 索引完整性');
{
  // 從 DATA_SCHEMA.md §12 解析「store → 索引」
  const idxSection = schema.slice(schema.indexOf('## 12. 索引總表'), schema.indexOf('## 13.'));
  const declared = {};
  for (const line of idxSection.split('\n')) {
    const m = line.match(/^\| `([a-zA-Z]+)` \| [^|]+ \| ([^|]+) \|$/);
    if (!m) continue;
    const store = m[1];
    const idxs = m[2].split(',')
      .map((s) => s.trim().replace(/`/g, ''))
      .filter((s) => s && s !== '—' && s !== '-' && s !== '無');
    declared[store] = idxs;
  }

  // 從 storage.js 解析 STORES 常數（key → 實際 store 名稱）
  const storesConst = storageSrc.match(/export const STORES\s*=\s*\{([\s\S]*?)\};/);
  const storesMap = {};
  if (storesConst) {
    for (const m of storesConst[1].matchAll(/(\w+)\s*:\s*'([^']+)'/g)) {
      storesMap[m[1]] = m[2];
    }
  }

  // 從 storage.js 解析實際建立的索引
  // 以「ensure(STORES.X」為切分點，每段剛好是一個 store 的區塊
  const actual = {};
  const ensurePositions = [...storageSrc.matchAll(/ensure\(STORES\.(\w+)/g)];
  for (let i = 0; i < ensurePositions.length; i++) {
    const start = ensurePositions[i].index;
    const end = i + 1 < ensurePositions.length ? ensurePositions[i + 1].index : storageSrc.length;
    const block = storageSrc.slice(start, end);
    const list = [];
    for (const im of block.matchAll(/index\(\s*s\s*,\s*'([a-zA-Z_]+)'/g)) list.push(im[1]);
    const storeName = storesMap[ensurePositions[i][1]];
    if (storeName) actual[storeName] = list;
  }

  let allMatch = true;
  const details = [];
  for (const [store, idxs] of Object.entries(declared)) {
    const got = actual[store] || [];
    const missing = idxs.filter((i) => !got.includes(i));
    const extra = got.filter((i) => !idxs.includes(i));
    if (missing.length || extra.length) {
      allMatch = false;
      details.push(`${store}: 缺 [${missing.join(',')}] / 多 [${extra.join(',')}]`);
    }
  }
  check('V6', 'DATA_SCHEMA 宣告的索引與 storage.js 實際建立的一致', allMatch, details.join(' | '));
  check('V6', '8 個 store 都有宣告索引', Object.keys(declared).length === 8, `${Object.keys(declared).length} 個`);
  check('V6', 'storage.js 建立 8 個 store', Object.keys(actual).length === 8, Object.keys(actual).join(', '));

  // ★ 複合索引（多欄位 keyPath）不能用單一 key 查詢 → 必須用「範圍」
  const indexKeyPath = {};
  for (const m of storageSrc.matchAll(/index\(\s*s\s*,\s*'([a-zA-Z_]+)'\s*,\s*(\[[^\]]*\]|'[^']*')/g)) {
    indexKeyPath[m[1]] = m[2].startsWith('[') ? m[2].slice(1, -1).split(',').length : 1;
  }
  const compound = Object.entries(indexKeyPath).filter(([, n]) => n > 1).map(([k]) => k);
  const badCompound = [];
  for (const m of storageSrc.matchAll(/\.index\('([a-zA-Z_]+)'\)\.(get|getAll|getKey|count)\(\s*([^)]*)\)/g)) {
    const [, idxName, method, arg] = m;
    if (!compound.includes(idxName)) continue;
    const a = arg.trim();
    // 允許：IDBKeyRange.*、陣列（含巢狀）、變數；禁止：單純字串／數字常值
    if (/^'[^']*'$/.test(a) || /^-?\d+(\.\d+)?$/.test(a)) {
      badCompound.push(`${idxName}.${method}(${a})`);
    }
  }
  check('V6', '複合索引沒有用單一 key 查詢（必須用範圍）',
    badCompound.length === 0, `複合索引：${compound.join(',')}｜違規：${badCompound.join(', ')}`);
}

/* =========================================================================
   V7 — 匯出／匯入 schema
   ========================================================================= */
section('V7 — 匯出／匯入');
{
  const hasFormat = /format:\s*APP\.exportFormat/.test(storageSrc);
  const hasVersion = /schemaVersion:\s*APP\.schemaVersion/.test(storageSrc);
  const hasExportedAt = /exportedAt:\s*Date\.now\(\)/.test(storageSrc);
  const hasStores = /stores,/.test(storageSrc);
  check('V7', '匯出物件含 format / schemaVersion / exportedAt / stores',
    hasFormat && hasVersion && hasExportedAt && hasStores);

  const schemaHasExport = /"format":\s*"silver-hair-city"/.test(schema)
    && /"schemaVersion"/.test(schema)
    && /"exportedAt"/.test(schema)
    && /"stores"/.test(schema);
  check('V7', 'DATA_SCHEMA.md 有匯出格式定義', schemaHasExport);

  const importGuard = /data\.format !== APP\.exportFormat/.test(storageSrc);
  check('V7', '匯入會驗證 format', importGuard);
}

/* =========================================================================
   V8 — 禁用 API（拖曳等）
   ========================================================================= */
section('V8 — 禁用 API');
{
  const banned = [
    { re: /\bdraggable\b/, name: 'draggable' },
    { re: /\bdragstart\b/, name: 'dragstart' },
    { re: /\bdragover\b/, name: 'dragover' },
    { re: /\bdrop\s*=\s*["']/, name: 'ondrop' },
    { re: /\bonmouseenter\s*=\s*["']/, name: 'onmouseenter（hover-only）' },
    { re: /\bonmouseover\s*=\s*["']/, name: 'onmouseover（hover-only）' },
  ];
  for (const b of banned) {
    const hits = srcFiles.filter((f) => b.re.test(read(f)))
      .concat(html.match(b.re) ? ['index.html'] : [])
      .concat(cssFiles.filter((f) => b.re.test(read(f))));
    check('V8', `沒有使用 ${b.name}`, hits.length === 0, hits.join(', '));
  }

  // 觸控目標下限
  const cssAll = cssFiles.map(read).join('\n');
  const hasTapMin = /--tap-min:\s*48px/.test(cssAll);
  const hasPrimary = /--tap-primary:\s*56px/.test(cssAll);
  check('V8', 'CSS 定義觸控下限 48px / 主按鈕 56px', hasTapMin && hasPrimary);

  const baseCss = read('css/base.css');
  const fsOk = /--fs-body:\s*20px/.test(baseCss) && /--fs-note:\s*18px/.test(baseCss);
  check('V8', '字體階梯下限符合（body 20px / note 18px）', fsOk);

  const noVwFont = !/font-size:[^;]*\d(vw|vmin)/.test(cssAll);
  check('V8', '沒有用 vw/vmin 決定字級', noVwFont);
}

/* =========================================================================
   V9 — 無框架殘留
   ========================================================================= */
section('V9 — 無框架殘留');
{
  const frameworks = ['react', 'vue', 'svelte', 'angular', 'tailwind', 'webpack', 'vite', 'rollup', 'esbuild'];
  const offenders = [];
  for (const f of [...srcFiles, ...cssFiles, 'index.html', 'sw.js', 'manifest.json']) {
    const s = read(f).toLowerCase();
    for (const fw of frameworks) {
      if (s.includes(fw)) offenders.push(`${f}:${fw}`);
    }
  }
  check('V9', '執行期檔案沒有框架殘留', offenders.length === 0, offenders.join(', '));

  const usesModule = /<script type="module"/.test(html);
  check('V9', '使用原生 ES Module', usesModule);
}

/* =========================================================================
   V10 — SW 快取清單
   ========================================================================= */
section('V10 — Service Worker');
{
  const coreMatch = swSrc.match(/const CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  const listed = coreMatch
    ? [...coreMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1].replace(/^\.\//, ''))
    : [];
  check('V10', 'CORE_ASSETS 有定義', listed.length > 0, `${listed.length} 個`);

  const missing = listed.filter((p) => p && p !== '' && !exists(p));
  check('V10', 'CORE_ASSETS 內的檔案都存在', missing.length === 0, missing.join(', '));

  // App Shell 的 css/js 都要被快取
  const shellFiles = [...cssFiles, ...srcFiles];
  const notCached = shellFiles.filter((f) => !listed.includes(f));
  check('V10', '所有 css / js 都已列入 CORE_ASSETS', notCached.length === 0, notCached.join(', '));

  const hasIcons = listed.some((p) => p.startsWith('icons/'));
  check('V10', '圖示已列入 CORE_ASSETS', hasIcons);

  check('V10', '有 activate 階段清除舊快取', /self\.addEventListener\('activate'/.test(swSrc));
}

/* =========================================================================
   V11 — 分流防呆冷卻
   ========================================================================= */
section('V11 — 分流防呆冷卻時間');
{
  const byType = Object.fromEntries(config.CATEGORIES.map((c) => [c.type, c]));
  check('V11', '每個類別都有 cooldownMinutes', config.CATEGORIES.every((c) => Number.isFinite(c.cooldownMinutes)));
  check('V11', 'medicine = 240 分鐘', byType.medicine?.cooldownMinutes === 240, `${byType.medicine?.cooldownMinutes}`);
  const others = ['water', 'vault', 'garden', 'social', 'wellness'];
  check('V11', '其餘 5 類 = 30 分鐘',
    others.every((t) => byType[t]?.cooldownMinutes === 30),
    others.map((t) => `${t}=${byType[t]?.cooldownMinutes}`).join(', '));

  check('V11', 'dedupe.js 依類別取冷卻分鐘數', /cooldownMinutes/.test(read('js/dedupe.js')));
  check('V11', 'dedupe.js 有藥局專屬文案', /吃另一種藥/.test(read('js/dedupe.js')));
  check('V11', 'AGENTS.md 記載分流規則', /cooldownMinutes/.test(agents) && /240/.test(agents));

  // ★ 防呆後要不要計入進度：一般類別要計入、藥局不計入
  const dedupeSrc = read('js/dedupe.js');
  check('V11', '一般類別「不同的新事件」計入進度',
    /general:\s*true/.test(dedupeSrc));
  check('V11', '藥局「吃另一種藥」不計入進度',
    /medicine:\s*false/.test(dedupeSrc));
  check('V11', 'ui.js 依 shouldCountAfterDedupe 決定 counted',
    /shouldCountAfterDedupe\(/.test(read('js/ui.js')));
  check('V11', 'AGENTS.md 說明兩種視窗的差異',
    /不同的新事件.*計入|計入當日進度/.test(agents) && /同一服藥時段/.test(agents));
  check('V11', 'DATA_SCHEMA.md 說明 counted 的兩種情況',
    /同一服藥時段/.test(schema) && /避免洗建築/.test(schema));
}

/* =========================================================================
   V12 — 藥品方案欄位
   ========================================================================= */
section('V12 — 藥品方案');
{
  const presetsSrc = read('js/presets.js');
  for (const f of ['dailyCount', 'courseDays', 'startDate', 'courseEndedAt']) {
    check('V12', `presets 欄位：${f}`, presetsSrc.includes(f));
  }
  check('V12', 'DATA_SCHEMA.md 記載這些欄位',
    ['dailyCount', 'courseDays', 'startDate'].every((f) => schema.includes(`\`${f}\``)));

  const lim = config.MEDICATION_LIMITS;
  check('V12', 'dailyCount 範圍 1–4', lim?.dailyCount?.min === 1 && lim?.dailyCount?.max === 4);
  check('V12', 'courseDays 範圍 1–14', lim?.courseDays?.min === 1 && lim?.courseDays?.max === 14);

  check('V12', '有短期／長期兩種模板',
    config.MEDICATION_TEMPLATES?.short?.defaultCourseDays === 3
    && config.MEDICATION_TEMPLATES?.long?.defaultCourseDays === null);

  const bufferSrc = read('js/buffer.js');
  check('V12', 'target 動態取 max(dailyCount)', /max\(dailyCount\)|Math\.max/.test(bufferSrc));
  check('V12', 'progressBuffer 有 targetMode', bufferSrc.includes('targetMode'));
  check('V12', '沒有進行中方案時預設 2', config.getCategory('medicine').target === 2);
}

/* =========================================================================
   V13 — 金幣里程碑
   ========================================================================= */
section('V13 — 金幣里程碑');
{
  const ms = config.MILESTONES || [];
  check('V13', '里程碑至少 3 個', ms.length >= 3, `${ms.length} 個`);
  check('V13', '門檻嚴格遞增', ms.every((m, i) => i === 0 || m.at > ms[i - 1].at));
  check('V13', '門檻含 200 / 600 / 1500',
    [200, 600, 1500].every((v) => ms.some((m) => m.at === v)));
  check('V13', '每筆有 id / at / kind / name',
    ms.every((m) => m.id && m.at && m.kind && m.name));
  check('V13', '里程碑存在 meta[milestones]', schema.includes("'milestones'"));
  check('V13', '金幣只進不出（無扣幣項目）',
    !Object.values(config.COIN_RULES).some((v) => typeof v === 'number' && v < 0));
}

/* =========================================================================
   V14 — 無第三方截圖庫
   ========================================================================= */
section('V14 — 無第三方截圖／轉圖庫');
{
  const libs = ['html2canvas', 'dom-to-image', 'html2image', 'rasterizehtml', 'dom-to-pdf', 'jspdf'];
  const offenders = [];
  for (const f of [...srcFiles, ...cssFiles, 'index.html', 'sw.js']) {
    const s = read(f).toLowerCase();
    for (const lib of libs) if (s.includes(lib)) offenders.push(`${f}:${lib}`);
  }
  check('V14', '沒有引入第三方截圖／轉圖庫', offenders.length === 0, offenders.join(', '));
  check('V14', 'AGENTS.md 明令禁止截圖庫', /html2canvas/.test(agents));
}

/* =========================================================================
   V15 — 類別代號鎖定
   ========================================================================= */
section('V15 — 類別代號鎖定');
{
  const allowed = ['medicine', 'water', 'vault', 'garden', 'social', 'wellness'];
  check('V15', 'config 宣告的代號正確',
    JSON.stringify([...config.ALLOWED_TYPES].sort()) === JSON.stringify([...allowed].sort()),
    config.ALLOWED_TYPES.join(', '));
  check('V15', 'config 的 CATEGORIES 只用這些代號',
    config.CATEGORIES.every((c) => allowed.includes(c.type)));
  check('V15', 'config 的 BUILDINGS 只用這些代號',
    config.BUILDINGS.every((b) => allowed.includes(b.type)));

  const stray = srcFiles.filter((f) => /\bteahouse\b/i.test(read(f)));
  check('V15', '沒有殘留 teahouse 代號', stray.length === 0, stray.join(', '));
}

/* =========================================================================
   額外：模組與 DOM 契約
   ========================================================================= */
section('X — 模組與 DOM 契約');
{
  const imported = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map((m) => m[1]);
  const missing = imported.filter((p) => !exists(p.replace(/^\.\//, '')));
  check('X', 'index.html 引用的模組都存在', missing.length === 0, missing.join(', '));

  // ui.js 取用的 id 都要在 HTML 裡存在
  const uiSrc = read('js/ui.js');
  const ids = [...uiSrc.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]);
  const missingIds = [...new Set(ids)].filter((id) => !html.includes(`id="${id}"`));
  check('X', 'ui.js 取用的 DOM id 都存在於 index.html', missingIds.length === 0, missingIds.join(', '));

  // 每個 js 檔案都能被解析（語法檢查）
  let syntaxOk = true;
  const badFiles = [];
  for (const f of srcFiles) {
    try {
      await import(pathToFileURL(join(ROOT, f)).href);
    } catch (err) {
      // storage.js 在 Node 沒有 indexedDB → 僅在「引用時」才失敗，屬正常
      if (/indexedDB is not defined|navigator is not defined|window is not defined|document is not defined/.test(String(err))) continue;
      syntaxOk = false;
      badFiles.push(`${f}: ${err.message}`);
    }
  }
  check('X', '所有 js 模組語法正確且可載入', syntaxOk, badFiles.join(' | '));

  // 日期工具的時區正確性
  const dateMod = await import(pathToFileURL(join(ROOT, 'js/date.js')).href);
  const key = dateMod.localDateKey(new Date(2026, 10, 26, 9, 30));
  check('X', 'localDateKey 使用本地時間（不是 UTC）', key === '2026-11-26', key);
  const addDaysCheck = dateMod.addDays('2026-11-30', 3);
  check('X', 'addDays 跨月正確', addDaysCheck === '2026-12-03', addDaysCheck);
  const leap = dateMod.addDays('2028-02-28', 1);
  check('X', 'addDays 閏年正確', leap === '2028-02-29', leap);
}

/* =========================================================================
   結果
   ========================================================================= */
console.log('\n' + '─'.repeat(60));
if (fail === 0) {
  console.log(`\x1b[32m✅ 全部通過\x1b[0m  ${pass} 項檢查`);
  process.exit(0);
} else {
  console.log(`\x1b[31m❌ ${fail} 項未通過\x1b[0m  （通過 ${pass} 項）`);
  for (const f of failures) console.log(`   · ${f}`);
  process.exit(1);
}
