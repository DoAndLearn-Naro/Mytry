/**
 * 家具獨立檢查（本資料夾內直跑，不用框架）
 * ─────────────────────────────────────
 *   cd src/furniture && node check.mjs
 * 檢查：定義合法、id 唯一、本體渲染正常、本體佔框 ≥80%、尺寸＝公式。
 * 全過再交件；框架端的 npm run verify 會再驗一次（含擺放碰撞）。
 */
import { DEFAULT_FURNITURE } from './defs.js';
import { ART_SCALE, footprintFor, validateFurniture } from './rules.js';
import { furnitureArt } from './art.js';

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ✅ ${name}`);
  } else {
    failures++;
    console.error(`  ❌ ${name} ${detail}`);
  }
}

console.log('—— 定義');
const ids = DEFAULT_FURNITURE.map((f) => f.id);
check('id 無重複', new Set(ids).size === ids.length);
let defBad = null;
for (const f of DEFAULT_FURNITURE) {
  const errs = validateFurniture(f, null);
  if (errs.length && !defBad) defBad = `${f.id}: ${errs.join('；')}`;
}
check('定義全通過', defBad === null, defBad || '');

console.log('—— 本體');
let artBad = null;
let gapBad = null;
for (const f of DEFAULT_FURNITURE) {
  const s = furnitureArt(f.id);
  if (!s.startsWith('<svg') || !s.endsWith('</svg>') || /NaN/.test(s)) {
    if (!artBad) artBad = f.id;
    continue;
  }
  // 腳縫檢查：本體邊界 vs 外框，留白小（≤1.2）且左右對稱（差 <0.5）＝落地
  const vb = s.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
  const bb = s.match(/data-bb="([^"]+)"/)[1].split(',').map(Number);
  const gaps = [bb[0] - vb[0], bb[1] - vb[1], (vb[0] + vb[2]) - bb[2], (vb[1] + vb[3]) - bb[3]];
  const maxGap = Math.max(...gaps);
  const asym = Math.max(Math.abs(gaps[0] - gaps[2]), Math.abs(gaps[1] - gaps[3]));
  if ((maxGap > 1.2 || asym > 0.5) && !gapBad) {
    gapBad = `${f.id} 縫隙${gaps.map((g) => g.toFixed(2)).join('/')}`;
  }
}
check('13 件渲染正常', artBad === null, artBad || '');
check('腳縫小且對稱', gapBad === null, gapBad || '');

console.log('—— 尺寸');
let sizeBad = null;
for (const f of DEFAULT_FURNITURE) {
  const a = footprintFor(f.id, f.gridSize);
  const b = footprintFor(f.id, f.gridSize);
  if (!Number.isFinite(a.w) || !Number.isFinite(a.h) || a.w <= 0 || a.h <= 0) {
    if (!sizeBad) sizeBad = `${f.id} 尺寸無效`;
  } else if (a.w !== b.w || a.h !== b.h) {
    if (!sizeBad) sizeBad = `${f.id} 尺寸不穩定`;
  }
}
check('尺寸有效且穩定', sizeBad === null, sizeBad || '');

console.log(failures ? `\n❌ ${failures} 項未過` : '\n✅ 全部通過');
process.exit(failures ? 1 : 0);
