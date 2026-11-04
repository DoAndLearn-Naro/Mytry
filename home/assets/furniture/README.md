# 家具去背 PNG 放置區

把去背 PNG 圖檔放在這裡，檔名對應 `data/catalog.js` 裡 `variants[].imageUrl`。

## 命名對照（目前 catalog.js 使用的 Data URI 對應檔名）

| slotId | variants[].id | 建議檔名 |
|---|---|---|
| `plant_spot` | `plant_basic` | `assets/furniture/plant_basic.png` |
| `plant_spot` | `plant_orchid` | `assets/furniture/plant_orchid.png` |
| `exercise_spot` | `treadmill_01` | `assets/furniture/treadmill_01.png` |
| `exercise_spot` | `treadmill_pro` | `assets/furniture/treadmill_pro.png` |
| `sofa_spot` | `sofa_modern` | `assets/furniture/sofa_modern.png` |
| `sofa_spot` | `sofa_classic` | `assets/furniture/sofa_classic.png` |
| `sofa_spot` | `chair_rocking` | `assets/furniture/chair_rocking.png` |
| `table_spot` | `radio_old` | `assets/furniture/radio_old.png` |
| `table_spot` | `teapot_set` | `assets/furniture/teapot_set.png` |
| `wall_art_spot` | `painting_sunset` | `assets/furniture/painting_sunset.png` |
| `wall_clock_spot` | `clock_wood` | `assets/furniture/clock_wood.png` |
| `lamp_spot` | `lamp_floor` | `assets/furniture/lamp_floor.png` |
| `wallpaper_spot` | `wallpaper_warm` / `_mint` / `_sky` | 牆面材質，可用 1×1 或小圖重複 |
| `floor_spot` | `floor_wood` / `_tile` / `_carpet` | 地板材質，可用 1×1 或小圖重複 |

（陽台場景的款式請對應 `data/catalog.js` 內 `sunny_balcony` 的 `variants[].id`。）

## 換成 PNG 的三步驟

1. 把 PNG 檔放進本資料夾。
2. 在 `data/catalog.js` 把對應款式的 `imageUrl` 改成 `'assets/furniture/xxx.png'`。
3. 把檔名加進 `sw.js` 的 `CORE_ASSETS` 陣列（這樣離線 / PWA 模式也能顯示）。

```js
// 原本
imageUrl: ART.plantBasic,
// 改成
imageUrl: 'assets/furniture/plant_basic.png',
```

## 建議規格

- **格式**：PNG，透明背景（去背）
- **尺寸**：長邊 600–1200 px（會依房間寬度等比縮放）
- **長寬比**：會直接影響家具在房間裡的大小與遮擋關係。
  換完圖後務必跑一次 `npm run verify` 確認沒有遮擋到別的家具。

```bash
npm run verify
```