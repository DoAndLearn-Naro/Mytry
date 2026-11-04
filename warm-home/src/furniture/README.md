# 家具模塊（獨立作業區）

> 在此資料夾開 opencode，只看這份 README＋三個 js 檔就能開工，
> 不用讀外面。外面（大框架）有專人負責，兩邊靠 `index.js` 握手。

## 分工邊界
- 你可以動：`defs.js`、`art.js`、`rules.js` 的 `ART_SCALE`、這份 README。
- 你不可以動：`index.js` 的 export 清單、資料夾外面任何東西
 （`src/App.js`、`src/components/`、`src/modules/`、`scripts/`、格線、DB）。
  要加新出口先跟框架組說。

## IO 契約
- 本層**不 import 框架任何東西**（只可引用同層 `./` 檔）。
- 框架只從 `index.js` 拿：`DEFAULT_FURNITURE`、`furnitureArt`、`footprintFor`、
  `withFootprint`、`normalizeFurniture`、`validateFurniture`。

## 新增一件三步
1. `defs.js` 加一筆（照下面的規格表，不用寫尺寸）。
2. `art.js` 的 `DRAW` 加一個函式（第一行 `p.ground()`，光包 `ghost()`）。
3. 本資料夾跑 `node check.mjs` 全過＋`?debug=1` 藍框罩本體。

## 規格表（defs.js 每筆長這樣）
```json
{
  "id": "wardrobe",
  "label": "衣櫃",
  "emoji": "🚪",
  "category": "bedroom",
  "placement": "floor",
  "gridSize": { "w": 2, "h": 1 },
  "unlockLevel": 1,
  "tasks": [
    { "id": "wardrobe-fold", "icon": "👕", "title": "摺一件衣服", "prompt": "慢慢摺一件衣服放好。", "needsPhoto": false, "water": 1 }
  ],
  "chatter": ["衣服收好，心情也整齊"]
}
```
- `id` 英文唯一（`[a-z0-9-]`）；`placement` 只能 `floor`／`wall`。
- `gridSize` 看底座佔幾格：底座長寬（等角單位）÷ 1.33 四捨五入。
  桌類深 2 單位以上 `h` 取 2（茶几 3×2）；燈光蒸氣是空氣不算格。
- `footprint` **不用填**：`w = (gw+gh)×22.4`（`ART_SCALE`）、`h = w ÷ 本體比例` 自動算。
  整體覺得大／小隻調 `ART_SCALE` 一行。
- `unlockLevel` 缺失視為 Lv1；高等家具設 2／3，型錄自動上鎖。
- `tasks` 至少 1 個（要有 id＋title）；`chatter` 沒有的話點家具不會說話。

## 作畫規則（art.js）
- 地板件：等角方塊＋第一行 `p.ground(cx, cy, r)` 接地；底座從 z=0 起
  （離地會飄，床曾經犯過，見外面的 `docs/art-scale-log.md` v0.7.5）。
- 牆件：平面畫＋自帶框（參考 frame／clock）。
- 光暈／蒸氣包 `p.ghost(() => …)`：不計入外框，會自然溢出（參考 lamp／cup）。
- 外框留白 <10%（大了腳會飄，v0.7.2 事件）；`?debug=1` 藍框罩住本體為準。

## 獨立檢查（不用經過框架）
```sh
cd src/furniture
node check.mjs
```
檢查：定義合法、id 唯一、本體渲染正常、腳縫小且對稱、尺寸有效穩定。
全過再交件；框架端的 `npm run verify` 會再驗一次（含擺放碰撞）。
