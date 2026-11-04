# 暖窩主架構（改東西先看這張）

```
src/furniture/          家具三層（加家具只動這裡，另一個 opencode 負責）
  index.js                唯一出口（框架只從這裡拿，見 README 分流邊界）
  defs.js                 純資料：13 件定義（無尺寸）
  art.js                  純畫圖：DRAW＋furnitureArt＋artAspect
  rules.js                規則：ART_SCALE、footprintFor、normalize、validate
  README.md               分流邊界＋IO 契約
src/modules/
  scene.js                格線數學（格子/透視/碰撞/等級格線/搬家，DOM-free，可 node 測）
  levels.js               等級/XP/解鎖（數字草案都在這）
  db.js                   IndexedDB（v3，不動 schema 就不用升版）
  migrations.js           版本遷移（照抄格式加一筆，App 自動跑）
  tasks/interactions/     任務抽卡、隨機互動
  contentPack/camera/feedback
src/components/           畫面（RoomScene/FurnitureItem/型錄/日記…）
src/App.js                接線（啟動順序、XP 入口、預覽模式）
scripts/verify-grids.mjs  格線＋等級＋家具定義驗證（CI 在跑）
```

## 資料流（記住三句話）
1. 尺寸只有一份真相：`rules.footprintFor` 用本體比例現算，DB 裡的是快取，
   內建款每次啟動刷新（v0.6.3 事件後不再鎖死）。
2. 格子只有一套數學：`scene.js`，改格數先跑 `npm run verify`。
3. 舊資料靠 `migrations.js` 搬家：加版本號＋一筆 migrate，App 開機自動跑。

## 改動速查
| 想改 | 動哪裡 |
|---|---|
| 加家具 | defs＋art，跑 verify |
| 調整體大小 | rules.js `ART_SCALE` 一行 |
| 調格數 | scene.js `LEVEL_GRIDS`＋verify |
| 調經驗/門檻 | levels.js `XP_RULES`／`LEVELS` |
| 救舊資料 | migrations.js 加一筆 |
| 測試最大房間 | 網址 `?previewLv=3`（唯讀） |
| 對位 | 網址 `?debug=1` 截圖 |
