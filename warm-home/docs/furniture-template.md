# 家具規格模板

> 以 `src/furniture/README.md` 為準，這裡只留框架端要知道的。

- 新增一件＝`defs.js` 加一筆＋`art.js` 畫一張，尺寸自動算。
- 管理員 JSON 內容包同格式（`unlockLevel` 缺失視為 Lv1）。
- 交件檢查：家具端 `node check.mjs`＋框架端 `npm run verify`＋`?debug=1` 藍框罩本體。
