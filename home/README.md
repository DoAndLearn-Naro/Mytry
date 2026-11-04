# 溫馨小宅 · 長者日常任務與房間佈置 PWA

給長者設計的「日常任務 + 房間佈置」互動網頁應用。完成健康任務（澆花、運動、曬太陽…）
拿經驗值，解鎖家具、佈置房間。**零建置工具**（Zero-build）：純 Vanilla HTML5 + CSS3 +
原生 ES6 JavaScript，可直接部署到 GitHub Pages。

---

## 快速開始

### 1. 本機預覽

> ⚠️ **必須透過 HTTP 伺服器開啟**，不能直接雙擊 `index.html`。
> 因為本專案使用原生 ES Module（`<script type="module">` + `import`），
> 瀏覽器在 `file://` 協定下會以 CORS 阻擋模組載入。

```bash
# 任選一種
npm run dev                 # python -m http.server 8765
npx serve .
php -S localhost:8765
```

然後開啟 <http://127.0.0.1:8765/index.html>

### 2. 部署到 GitHub Pages

> **本專案已經接在母專案的 GitHub Actions 部署流程裡**，不需要另外設定。
> 每次 push 到 `main`，`.github/workflows/deploy.yml` 會把本資料夾複製到 `dist/home/`
> 並一起部署到 GitHub Pages。

```bash
git add .
git commit -m "feat: 溫馨小宅 PWA 初版"
git push
```

線上網址：

```
https://<帳號>.github.io/<repo>/home/
```

| 項目 | 值 |
|---|---|
| 部署位置 | `dist/home/`（隨母專案的 Actions 一起發佈） |
| Pages Source | **GitHub Actions**（不是 `Deploy from a branch`） |
| SW 註冊路徑 | `home/sw.js`，scope 自動落在 `/home/` |

> `manifest.json` 與 `sw.js` 都用相對路徑，所以放在子目錄（`/<repo>/home/`）也能正常運作。
> 專案已附帶 `.nojekyll`，避免 GitHub Pages 的 Jekyll 把點開頭的檔案忽略掉。

> **想獨立用這個專案開新的 repo？** 把 `home/` 搬到新 repo 的根目錄，
> 再到 **Settings → Pages → Source: Deploy from a branch → main / (root)** 即可，
> 網址會變成 `https://<帳號>.github.io/<新repo>/`。

---

## 檔案結構

```
.
├── index.html              主畫面：狀態列 / 房間畫布 / 底部抽屜 / 三個 Modal
├── style.css               全部樣式（座標系統、灰階濾鏡、氣泡動畫、大字體 UI）
├── app.js                  核心狀態機（localStorage、冷卻、升級、解鎖、計時器）
├── data/
│   └── catalog.js          ★ 唯一資料來源：場景 / 插槽座標 / 家具款式 / 任務參數
├── manifest.json           PWA 設定（加入主畫面）
├── sw.js                   Service Worker（離線快取）
├── icons/                  App 圖示（192 / 512 / maskable / SVG）
├── tools/                  開發用工具（不影響部署）
│   ├── make_icons.py       產生 PNG 圖示
│   ├── verify-layout.mjs   ★ 佈局驗證：重疊遮擋 / 觸控尺寸 / 資料完整性
│   ├── e2e.mjs             端對端測試（Playwright，39 項）
│   ├── shot-states.mjs     補拍各種狀態截圖
│   └── debug-*.mjs         疑難排解用
└── shots/                  測試產出（已 gitignore）
```

**執行期只用到 `index.html` / `style.css` / `app.js` / `data/catalog.js` /
`manifest.json` / `sw.js` / `icons/`。** `tools/`、`node_modules/` 與執行期無關，
不上傳也不影響執行。

---

## 核心機制

### 1. 固定插槽與換裝系統（Slot-based Room System）

房間是固定視角的角落（**鎖定 4:3 長寬比、最大寬度 540px、水平置中**），
每個場景有數個**固定座標的家具插槽**。

| 狀態 | 表現 | 操作 |
|---|---|---|
| **未解鎖** | 圖片灰階 + 半透明 + 右下角小價籤（🔒 金額） | 點擊 → 花金幣解鎖 |
| **已解鎖** | 正常彩色顯示 | 點擊 → 開啟底部抽屜切換款式 |
| **任務可做** | 家具上方浮現「任務氣泡」大圖示 | 點氣泡 → 任務視窗 |
| **任務冷卻中** | 只掛一個小巧半透明的「⏳」圖示 | 點家具 → 下方抽屜顯示剩餘時間 |

#### 座標與尺寸系統（`style.css` 統一）

```css
.room {
  aspect-ratio: 4 / 3;          /* 房間長寬比鎖定 */
  max-width: 540px;             /* 房間最大寬度 */
  margin: 0 auto;               /* 水平置中 */
  container-type: inline-size;  /* ★ 讓家具能用 cqw 算尺寸 */
}

.slot {
  left: var(--x);               /* 插槽 position.x (%) */
  top:  var(--y);               /* 插槽 position.y (%) */
  width: calc(var(--wn) * 1%);  /* 房間寬度百分比 */
  transform: translate(-50%, -100%);   /* 錨點＝圖片「底部中心」 */
  z-index: var(--z);            /* 插槽 position.zIndex */
  min-width: 56px;              /* 觸控熱區下限（隱形） */
  min-height: 56px;
}

.slot__img {
  width: calc(var(--wn) * 1cqw); /* ★ 相對於「房間」寬度，與視窗無關 */
  aspect-ratio: var(--ar);
}
```

**為什麼用 `cqw`？**
`cqw` = 房間（容器）寬度的 1%。家具圖片自己算尺寸，所以：

- 不論視窗多大，**家具與房間的比例完全一致**（整體等比例縮放，不會變形）
- 按鈕盒子仍保有 `min 56px` 的觸控下限（隱形），長者一定按得到
- 兩者分離 → 窄螢幕時不會因為「為了按得到」而把家具放大、破壞比例

> `calc()` 不允許「百分比 × 長度」相乘，所以 `--wn` 存的是**無單位數字**（例如 `15`），
> 不是 `"15%"`。

> **牆面層**（`layer: 'wall'`）改用中心錨點 `translate(-50%, -50%)`。
> **滿版材質層**（`fill: true`）由 CSS 鋪滿牆面區（上半）或地板區（下半）。

#### 房間空間規則（`verify-layout.mjs` 會自動把關）

| 規則 | 範圍 | 原因 |
|---|---|---|
| 插槽 x 座標 | `18% ~ 82%` | 太靠邊會讓冷卻標籤 / 價格標被裁切 |
| 落地家具底部錨點 y | `58% ~ 92%` | 必須確實踩在地板上，不可卡在牆地交界線（50%） |
| 牆面裝飾 y | `< 40%` | 掛在牆上，不會掉到地板 |
| 觸控目標 | `≥ 56×56 px` | 最窄視窗（320px）下仍然成立 |

### 2. 立體房間角落與接地（Corner View）

房間背景由多層 CSS 畫出**有空間感的房間角落**：

```
┌──────────────────────────────┐
│  左牆  │  右牆                 │  ← 上半部：牆面
│        ┊（角落陰影 + 接縫）      │     中央 50% 處有柔和的角落陰影
│══════════════════════════════│  ← 50%：深木色踢腳板 Baseboard
│▓▓▓▓▓ 木地板（縱向拼縫）▓▓▓▓▓▓│  ← 下半部：地板 + 靠牆較暗的立體感
│  🪴      🛋️        🏃          │  ← 落地家具底部都有橢圓接地陰影
└──────────────────────────────┘
```

- 牆 / 地交界線固定在房間高度的 **50%**（驗證容許 48%~52%）
- 踢腳板高 `clamp(12px, 3.8%, 22px)`，帶上緣高光、下緣暗線與投在地板上的陰影
- 每件落地家具底部都有 `.slot__shadow`（柔和橢圓接觸陰影），看起來是「踩」在地板上
- 牆面材質（壁紙）與地板材質是獨立插槽，可分別更換；顏色由 `roomTheme` 驅動

### 3. 冷卻任務與計時器（Cooldown Tasks & Timer）

- 冷卻判定：`Date.now()` 與 `localStorage.taskLog["場景:插槽"]` 比對
- `cooldownHours >= 24` 視為「每日刷新」
- 有計時器的任務（`timerSeconds > 0`）提供 **開始計時 / 暫停 / 重新計時** 大按鈕
- 內建 **「測試用：略過計時」** 勾選框，方便驗收與教學示範
- 必須勾選 **「我已完成這項活動」**（64×64 px 超大核取方塊）才能領獎
- 領獎 → 寫入完成時間 → 進入冷卻 → 依序檢查升級

### 4. 視覺降噪：冷卻中不再塞黑底長文字

> 早期版本在冷卻中的家具下方掛一個黑底白字的「⏳ 23 小時 37 分」長膠囊。
> 四件家具一起冷卻時，房間畫面會被四個大黑標籤塞滿，家具也被遮住。

現在改成：

| 狀態 | 房間畫面上的表現 | 完整資訊在哪 |
|---|---|---|
| 任務可執行 | 醒目的**任務氣泡**（大圖示，如「💧 澆水」「🏃 運動」） | 直接點氣泡開任務視窗 |
| 任務冷卻中 | 只有一個 **28px 的小巧半透明「⏳」圖示** | **主動點擊該家具**後，顯示在下方抽屜的提示列 |

抽屜提示列的內容：

```
⏳  距離下次任務還有 12 小時 5 分
    任務：起身動一動 & 曬太陽｜完成後可得 💰 25 經驗值
```

### 5. 銀髮族友善 UI/UX

- 所有可點擊元素 **≥ 56×56 px**（`--tap-min`），由 `verify-layout.mjs` 與 E2E 自動把關
- 內文 **≥ 20 px**、標題 **≥ 26 px**、任務說明 **26 px**、倒數 **3.4 rem**
- 高對比暖色系（赤陶 `#b4653f` / 健康綠 `#2f7a3d`）
- **一律「點擊選擇」，完全沒有 Drag & Drop**（E2E 會驗證沒有 `draggable` 元素）
- 任務氣泡用「縮放脈動」而非上下飄移 → **點擊熱區中心固定**，長者不必追著移動的目標按
- 支援鍵盤操作（氣泡是真 `<button>`）、`aria-label`、焦點還原、`Esc` 關閉
- 支援 `prefers-reduced-motion`（關閉所有動畫）
- 任務視窗的「確認領取獎勵」**吸底固定**，不用捲動就能按

### 6. 下方家具抽屜可收合

抽屜**隨時可以收合**，把視覺空間還給房間畫布：

| 操作 | 結果 |
|---|---|
| 點抽屜標題列（「▼ 休息座椅區」） | 展開 ⇄ 收合（收合時同時取消選取） |
| 點右上角「✕ 收起」大按鈕 | 收合抽屜並取消選取 |
| 點房間的空白背景處 | 收合抽屜並取消選取 |
| 按 `Esc` | 收合抽屜 |

收合後底部只留一行標題列，`max-height: 0` → 物品列完全消失。

---

## 資料結構（`data/catalog.js`）

> 這個檔案是**唯一的資料來源**。之後要用 AI 擴充家具／場景，只要改這裡，
> `app.js` 與 `style.css` 完全不用動。

```javascript
export const SCENES_DATA = [
  {
    sceneId: 'living_room',        // 場景唯一 id
    name: '溫馨客廳',
    unlockLevel: 1,                // 解鎖所需等級（對應 LEVELS 的 xp 門檻）
    roomTheme: {                   // 房間配色（立體結構由 CSS 固定繪製）
      wall: '#fdfbfb',             // 牆面色
      floor: '#c9a97a',            // 地板色
      plank: 'rgba(120,88,55,.16)',// 地板拼縫色
      trim: '#b08355',             // 踢腳板色
      trimDark: '#8a6039',          // 踢腳板暗色
      shadow: 'rgba(74,54,38,.20)',// 牆角陰影色
    },
    // backgroundStyle: '...',     // （相容舊寫法）整段 CSS background
    slots: [
      {
        slotId: 'plant_spot',
        name: '角落植栽',
        position: { x: 31, y: 88, zIndex: 3 },  // %，錨點＝底部中心
        layer: 'floor',            // 'floor' | 'wall'
        widthPct: 19,              // 家具寬度（房間寬度百分比）
        fill: false,               // true＝滿版材質層（壁紙／地板）
        unlockedByDefault: true,
        unlockCostExp: 0,          // 解鎖所需金幣
        task: {                    // 綁定的日常任務（null＝純裝飾）
          title: '照顧植物與喝杯溫水',
          description: '幫家裡的花草澆水，順便喝一杯 200cc 的溫開水。',
          cooldownHours: 8,        // 冷卻小時數；>=24 顯示為「每日刷新」
          timerSeconds: 0,         // 0＝不需計時；600＝10 分鐘倒數
          expReward: 30,
        },
        variants: [
          { id: 'plant_basic', name: '迎賓小綠植', unlockExp: 0,   imageUrl: '...' },
          { id: 'plant_orchid', name: '富貴蝴蝶蘭', unlockExp: 100, imageUrl: '...' },
        ],
      },
    ],
  },
];
```

### 擴充注意事項（給未來的 AI）

1. **`slotId` 在同一場景內唯一；`variants[].id` 必須全域唯一**（`verify` 會檢查）。
2. **不要讓插槽互相遮擋。** 上層家具（`zIndex` 較大）若蓋住下層家具的中心點，
   下層就永遠點不到 —— 畫面看起來完全正常，但功能等於消失。
   改完務必跑 `npm run verify`。
3. **座標要落在安全範圍**（`verify` 會擋）：
   - `position.x` 在 **18%~82%**（太靠邊會讓標籤被裁切）
   - 落地家具（`layer:'floor'`）的 `position.y` 在 **58%~92%**
     → 必須確實踩在地板上，**不可卡在牆地交界線（50%）上**
   - 牆面裝飾（`layer:'wall'`）的 `position.y` 要 **< 40%**
4. **每個場景至少留一個 `unlockedByDefault: true` 且 `unlockCostExp: 0` 的插槽**，
   否則新玩家可能卡在「沒有家具、也拿不到第一筆經驗值」的 deadlock。
5. `cooldownHours` 與 `expReward` 必須 `> 0`，否則可以無限刷經驗值。
6. **`imageUrl` 現在是內建 SVG Data URI**（保證開箱就有畫面）。
   換成去背 PNG 時只要改 `imageUrl`，例如 `assets/furniture/plant_basic.png`，
   其他欄位不用動。把 PNG 放進 `assets/furniture/` 並記得加進 `sw.js` 的
   `CORE_ASSETS` 陣列才能離線顯示。
7. PNG 的長寬比會直接影響家具大小與遮擋（`computeSlotBox` 用 `naturalWidth/Height` 算比例），
   換圖後請再跑一次 `npm run verify`。
8. **尺寸用 `widthPct`（房間寬度百分比），不要寫 px。**
   寫 px 會讓家具在不同螢幕下比例失調。

---

## 驗證與測試

```bash
npm run verify    # 佈局驗證（純資料，不需要瀏覽器）— 重疊遮擋 / 觸控尺寸 / 資料完整性
npm run e2e       # 端對端測試（Playwright，39 項）— 需要先開著本機伺服器
npm run check     # 兩個都跑
npm run shots     # 產生各種狀態的截圖到 shots/
npm run icons     # 重新產生 PNG 圖示（需要 Pillow）
```

### `verify-layout.mjs` 檢查什麼

| 類別 | 內容 |
|---|---|
| ID 唯一性 | 場景 / 插槽 / 款式 id 不可重複 |
| 等級表 | xp 門檻必須嚴格遞增，第一級為 0 |
| 資料完整性 | position 為 0–100 的數字、variants 非空、task 參數合理 |
| **座標安全範圍** | **x ∈ 18%~82%；落地家具 y ∈ 58%~92%；牆面裝飾 y < 40%** |
| 觸控目標 | 每個插槽在**最窄視窗（320px）**下仍 **≥ 56×56 px** |
| 出界 | 家具不會被 `overflow: hidden` 裁切 |
| **遮擋** | **沒有任何插槽的中心點被上層蓋住**（最關鍵的一項） |

### `e2e.mjs` 覆蓋範圍（63 項）

啟動渲染 → **房間比例鎖定 4:3 / ≤540px / 水平置中** →
**家具與房間比例在不同螢幕（360px vs 1024px）下完全一致** →
**沒有家具超出房間左右邊界** →
**牆地交界線在 48%~52%** → **踢腳板 ≥ 12px** →
**落地家具底部都在 58%~92%** → **每件落地家具都有接地陰影** →
任務氣泡（尺寸/`<button>`/`aria-label`/reduced-motion）→ 任務 Modal
（字級、觸控尺寸）→ 未勾選拒領 → 勾選 + 略過計時 → 領獎加經驗值 → 冷卻生效 →
**冷卻標籤只是小小的 ⏳ 圖示（≤32px）、畫面無長文字標籤** →
**點冷卻中的家具 → 抽屜顯示剩餘時間** →
**抽屜可透過「✕ 收起」/ 標題列 / 點房間空白處收合** →
花金幣解鎖插槽 → 換裝 → 場景切換 → **所有可點擊元素 ≥ 56px** →
**無 draggable 元素** → localStorage 持久化 → Console 無錯誤 → Service Worker 註冊。

---

## 音效與回饋

- WebAudio 合成音效（無外部音檔），頂部 🔊 按鈕可開關，狀態存進 `localStorage`
- 任務完成／解鎖／升級都有提示音 + `navigator.vibrate()` 震動回饋
- Toast 提示訊息、`role="status"` 讓螢幕閱讀器朗讀

---

## 資料儲存

全部存在 `localStorage`，key = `warm-home:v1`：

```jsonc
{
  "version": 1,
  "xp": 900,                 // 累積經驗值（不因花費而減少）
  "coins": 900,              // 金幣（解鎖插槽會花費）
  "unlockedSlots":  { "living_room:exercise_spot": true },
  "unlockedVariants": { "plant_orchid": true },
  "equipped":       { "living_room:plant_spot": "plant_orchid" },
  "unlockedScenes": { "sunny_balcony": true },
  "taskLog":        { "living_room:plant_spot": 1730000000000 },  // 上次完成時間
  "activeSceneId": "living_room",
  "soundOn": true,
  "seenIntro": true
}
```

- 讀寫都包在 `try/catch`：無痕模式或空間不足時不會讓 App 崩潰
- 重要的動作（切場景、解鎖、領獎、換裝）**立即落盤**，其餘用 250ms debounce
- 讀取時與預設值合併，之後新增欄位不會讓舊存檔壞掉

### 清除進度

瀏覽器主控台執行：

```js
localStorage.removeItem('warm-home:v1'); location.reload();
```

---

## 已知限制

- `file://` 直接開啟無法運作（ES Module 的 CORS 限制），必須用 HTTP 伺服器。
- 倒數計時用 `setInterval`，**分頁切到背景時瀏覽器會節流**，計時可能略慢；
  冷卻判定因為是比對 `Date.now()` 時間戳，所以不受影響（這也是刻意採用的設計）。
- `prefers-reduced-motion` 下氣泡不會脈動（刻意的無障礙設計）。