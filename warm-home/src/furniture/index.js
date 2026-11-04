/**
 * 家具模塊公開 API（唯一出口）
 * ──────────────────────────
 * IO 原則：
 *   - 框架端（App/components/modules/scripts）只能從這裡 import，
 *     不直引 defs/art/rules 深層檔。
 *   - 本模塊內三檔只可互相引用，不可 import 框架任何東西
 *     （scene/db/App 都不行）。依賴單向：框架 → 家具。
 * 分流規則見 README.md。
 */
export { DEFAULT_FURNITURE, getFurnitureItem } from './defs.js';
export { furnitureArt, artAspect, furnitureColor, Z_SCALE } from './art.js';
export {
  ART_SCALE,
  footprintFor,
  withFootprint,
  normalizeFurniture,
  validateFurniture,
} from './rules.js';
