/**
 * 家具規則（尺寸＋檢查）— src/furniture 三層之一
 * ───────────────────────────────────────────
 * footprint 不用手填：w = (gw+gh) × ART_SCALE，h = w ÷ 本體實測比例。
 * 新增家具流程：defs.js 加一筆 → art.js 畫一張 → verify 自動檢查。
 */

import { artAspect, furnitureArt } from './art.js';

/** 顯示係數：覺得整體大/小，調這一行即可（舊機自動刷新） */
export const ART_SCALE = 22.4;

export function footprintFor(id, gridSize) {
  const gw = gridSize?.w || 1;
  const gh = gridSize?.h || 1;
  const w = Math.round((gw + gh) * ART_SCALE);
  const h = Math.round(w / artAspect(id));
  return { w, h };
}

export function withFootprint(def) {
  return { ...def, footprint: footprintFor(def.id, def.gridSize) };
}

/** 後期內容包格式檢查（給 AdminPanel / contentPack 用） */
export function normalizeFurniture(raw) {
  if (!raw || !raw.id || !raw.label) return null;
  const gridSize = raw.gridSize || { w: 1, h: 1 };
  return {
    id: String(raw.id),
    label: String(raw.label),
    emoji: raw.emoji || '🪑',
    category: raw.category || 'living',
    placement: raw.placement === 'wall' ? 'wall' : 'floor',
    footprint: raw.footprint || footprintFor(String(raw.id), gridSize),
    gridSize,
    unlockLevel: raw.unlockLevel || 1,
    tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    chatter: Array.isArray(raw.chatter) ? raw.chatter : [],
    builtin: false,
  };
}

/**
 * 定義檢查：回傳錯誤字串陣列（空＝通過）。
 * verify 會對每件跑一次；管理員 JSON 也可先跑再上傳。
 */
export function validateFurniture(def, maxGrid) {
  const errs = [];
  if (!def || typeof def !== 'object') return ['不是物件'];
  if (!def.id || !/^[a-z0-9-]+$/.test(String(def.id))) errs.push('id 需為英文/數字/連字號');
  if (!def.label) errs.push('缺少 label');
  if (def.placement !== 'floor' && def.placement !== 'wall') errs.push('placement 只能 floor/wall');
  const gs = def.gridSize || {};
  if (!Number.isInteger(gs.w) || !Number.isInteger(gs.h) || gs.w < 1 || gs.h < 1) {
    errs.push('gridSize 需為正整數');
  } else if (maxGrid) {
    const cap = def.placement === 'floor' ? maxGrid.floor : { cols: Math.max(maxGrid.leftWall.cols, maxGrid.rightWall.cols), rows: Math.max(maxGrid.leftWall.rows, maxGrid.rightWall.rows) };
    if (gs.w > cap.cols || gs.h > cap.rows) errs.push(`gridSize 超出最大格 ${cap.cols}×${cap.rows}`);
  }
  const ul = def.unlockLevel ?? 1;
  if (!Number.isInteger(ul) || ul < 1) errs.push('unlockLevel 需為 ≥1 整數');
  if (!Array.isArray(def.tasks) || !def.tasks.length) {
    errs.push('至少 1 個 tasks');
  } else {
    for (const t of def.tasks) {
      if (!t.id || !t.title) errs.push(`task 缺 id/title（${def.id}）`);
    }
  }
  if (!Array.isArray(def.chatter) || !def.chatter.length) errs.push('建議加 chatter（點家具才會說話）');
  try {
    const s = furnitureArt(def.id);
    if (!s.startsWith('<svg') || !s.endsWith('</svg>') || /NaN/.test(s)) {
      errs.push('3D 圖壞掉（art.js 缺 DRAW 或有 NaN）');
    }
  } catch (e) {
    errs.push(`3D 圖例外：${e.message}`);
  }
  return errs;
}
