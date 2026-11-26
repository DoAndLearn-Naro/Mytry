# 銀髮生活城市 · Silver Hair Life City

給長者（65 歲以上）的**生活紀錄 + 城市養成** PWA。
完成每天的小事（喝水、吃藥、記帳、運動、聊天、保健），就會在 5×5 的城市裡養出建築。

> **零建置 · 零後端 · 零登入 · 資料不出手機**

---

## 快速開始

> ⚠️ **必須透過 HTTP 伺服器開啟**，不能直接雙擊 `index.html`。
> 因為本專案使用原生 ES Module（`<script type="module">` + `import`），
> 瀏覽器在 `file://` 協定下會以 CORS 阻擋模組載入。

```bash
# 專案根目錄執行（任選一種）
python -m http.server 8765
npx serve .
php -S localhost:8765
```

然後開啟 <http://127.0.0.1:8765/index.html>

**不需要** `npm install`、**不需要** build、**不需要** 任何後端。

---

## 檔案結構

```
銀髮生活城市/
├── index.html              主畫面：六大按鈕 + 所有 Modal 骨架
├── manifest.json           PWA 設定（加入主畫面）
├── sw.js                   Service Worker（離線快取）
├── css/
│   ├── base.css            設計 tokens、字體階梯、對比色票
│   ├── layout.css          App Shell 版面
│   └── components.css      按鈕 / 進度條 / Modal / Toast
├── js/
│   ├── main.js             啟動流程
│   ├── config.js           ★ 唯一設定來源（類別、閾值、冷卻、建築、金幣、里程碑）
│   ├── storage.js          ★ 唯一資料存取層（IndexedDB）
│   ├── date.js             本地日期工具（避開 UTC 偏移）
│   ├── buffer.js           進度緩衝：達標、跨日、動態 target
│   ├── dedupe.js           分流防呆冷卻（藥局 240 分 / 其餘 30 分）
│   ├── presets.js          歷史快捷 + 藥品方案（療程）
│   ├── audio.js            WebAudio 合成音效
│   └── ui.js               渲染層
├── assets/buildings/       ★ 美術資產包（24 張，Emoji Fallback 保底）
├── icons/                  PWA 圖示
├── tools/
│   ├── verify.mjs          ★ 零相依機械驗收（82 項）
│   └── make_icons.py       產生 PNG 圖示（需要 Pillow）
├── AGENTS.md               開發鐵律與驗收標準
├── PLAN.md                 三階段計劃 + 流程圖
└── DATA_SCHEMA.md          IndexedDB schema + 建築目錄
```

---

## 核心機制

### 1. 六大類別與達標閾值

| 類別 | 代號 | 大按鈕 | 當日達標 | 防呆冷卻 |
|---|---|---|---|---|
| 水源 | `water` | 💧 喝水 (0/3) | 3 次 | 30 分鐘 |
| 藥局 | `medicine` | 💊 吃藥 (0/2) | 動態（見下） | **240 分鐘** |
| 金庫 | `vault` | 💰 記帳 (0/1) | 1 次 | 30 分鐘 |
| 植物園 | `garden` | 🌱 運動 (0/1) | 1 次 | 30 分鐘 |
| 茶館 | `social` | 🍵 聊天 (0/1) | 1 次 | 30 分鐘 |
| 健康站 | `wellness` | 🏥 保健 (0/1) | 1 次 | 30 分鐘 |

當日達標 → 獲得一棟建築（Lv.1）。**同一大類每天最多 1 棟**（防止洗建築）。
**跨日一律重置為 0**，前一天的進度不會累積到隔天。

### 2. 分流防呆冷卻

同一大別在冷卻期內再記錄，會跳出**大字體**確認視窗：

- **一般類別**：「不同的新藥物/新事件」→ 儲存**並計入進度**；「不小心按錯了」→ 完全丟棄。
- **藥局（4 小時）**：「吃另一種藥」→ 可從**藥品清單**選取或登記新藥，
  視為**同一服藥時段**，**不**累加進度（避免同一餐吞多種藥灌水）。

### 3. 藥品方案與療程

- **短期處方**：預設「三餐（3 次/日）、3 日份」，可開「含睡前」變 4 次/日。
- **長期藥**：每日 1–4 次，無期限。
- 療程到期自動標記結束、移出今日活躍目標，**歷史紀錄保留**。
- 藥局當日次數 = 所有進行中藥品方案的 `max(dailyCount)`；沒有方案時預設 **2**。

### 4. 歷史快捷

每顆大按鈕下方直接列出該類別**前 3 個最常記錄的項目**，點一下即完成，不需要打字。

---

## 資料儲存

全部在瀏覽器的 **IndexedDB**（`silver-city-db`），**不會上傳到任何地方**。

| Store | 內容 |
|---|---|
| `logs` | 每一筆生活紀錄（含 `time_stamp`、`counted`） |
| `grid` | 5×5 棋盤上的建築（Phase 2） |
| `presets` | 歷史快捷項目 + 藥品方案 |
| `progressBuffer` | 當日進度緩衝（`current_count` / `target` / `granted`） |
| `friends` | 朋友 NPC（Phase 2） |
| `warehouse` | 待放置建築（Phase 2） |
| `collection` | 已退休的 Lv.4 永久收藏（Phase 2） |
| `meta` | 金幣、設定、里程碑 |

> 備份／還原（匯出、匯入 JSON）排入 Phase 3。

---

## 驗證

```bash
node tools/verify.mjs     # 零相依機械驗收：82 項（V1～V15 + 模組/DOM 契約）
python tools/make_icons.py   # 重新產生 PNG 圖示（需要 Pillow）
```

`verify.mjs` 會擋下：引入框架、觸控目標過小、拖曳 API、複合索引誤用、
boolean 當 IndexedDB key、第三方截圖庫、SW 快取清單不完整…等問題。

---

## 適老化設計

- 基準字體 **20px**（下限 18px）、所有可點元素 **≥ 48×48px**（主按鈕 56px）
- 內文對比 ≥ 4.5:1（WCAG AA）、焦點框明顯
- **一律點擊操作，完全沒有拖曳**、不依賴 hover／雙擊／長按
- 支援 `prefers-reduced-motion`、鍵盤操作、`aria-live` 進度播報
- 支援 `prefers-color-scheme` 之外的高對比配色

---

## 文件

| 文件 | 內容 |
|---|---|
| [`AGENTS.md`](AGENTS.md) | 開發鐵律、UI 規範、防呆邊界、驗收標準 |
| [`PLAN.md`](PLAN.md) | 目錄樹、三階段計劃、Emoji Fallback、流程圖 |
| [`DATA_SCHEMA.md`](DATA_SCHEMA.md) | IndexedDB schema、建築目錄、匯出格式 |

---

## 部署

零建置 → 原始碼就是部署檔。
本專案已可接在母專案的 GitHub Actions 流程裡（複製進 `dist/` 後一起發佈）。

---

*版本 0.1.0（Phase 1）*
*研究場域：金門社區*
