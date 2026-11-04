/**
 * data/catalog.js — 資料驅動核心（家具與場景）
 * ---------------------------------------------------------------------------
 * 這是「長者日常任務與房間佈置互動 PWA」唯一的場景／家具／任務設定來源。
 * 後續擴充家具、場景、去背圖，只需要修改本檔案，無需改動 app.js / style.css。
 *
 * 【技術提醒】
 *   本檔使用原生 ES Module（export），瀏覽器需透過 HTTP(S) 載入（GitHub Pages 符合）。
 *   直接用 file:// 開啟會因 CORS 被瀏覽器阻擋，請用本機伺服器或部署後再開啟。
 *
 * 【座位座標系統】
 *   每個 slot 的 position 以「百分比」表示房間畫布上的固定位置，
 *   錨點為圖片「底部中心」：
 *       left: x%;  top: y%;  transform: translate(-50%, -100%);
 *   zIndex 用於決定前後遮擋關係（數字越大越靠前）。
 *
 * 【imageUrl 欄位】
 *   正式上線時請改為去背 PNG 路徑，例如 "assets/furniture/plant_basic.png"。
 *   本檔預設使用「內建 SVG Data URI」作為優雅降級／佔位圖，
 *   確保專案一打開就有完整視覺畫面，不會出現破圖。
 * ---------------------------------------------------------------------------
 */

/** 把一段 SVG 轉成可直接放進 <img src> 的 data URI（佔位圖用）。 */
const svg = (markup) =>
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(markup.replace(/\s{2,}/g, ' ').trim());

/**
 * 共用的內建 SVG 素材（Data URI）。
 * 之後有真實去背 PNG 時，把對應 furniture_variant 的 imageUrl 換掉即可，
 * 不需要動到這些 SVG，也不需要動到任何程式邏輯。
 */
const ART = {
  // —— 植物 ——
  plantBasic: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 260">
      <ellipse cx="100" cy="246" rx="52" ry="10" fill="rgba(0,0,0,.10)"/>
      <path d="M78 150h44l-8 92a8 8 0 0 1-8 7H94a8 8 0 0 1-8-7z" fill="#b06b4a"/>
      <rect x="70" y="140" width="60" height="18" rx="6" fill="#c9805c"/>
      <path d="M100 140c-2-40 4-72 22-96" stroke="#2f7a3d" stroke-width="8" fill="none" stroke-linecap="round"/>
      <path d="M100 140c0-32-6-58-22-78" stroke="#3a8f49" stroke-width="8" fill="none" stroke-linecap="round"/>
      <ellipse cx="122" cy="48" rx="34" ry="16" fill="#4caf50" transform="rotate(-24 122 48)"/>
      <ellipse cx="78" cy="62" rx="32" ry="15" fill="#43a047" transform="rotate(22 78 62)"/>
      <ellipse cx="102" cy="96" rx="30" ry="14" fill="#57b45c" transform="rotate(-8 102 96)"/>
    </svg>`),

  plantOrchid: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 260">
      <ellipse cx="110" cy="246" rx="56" ry="10" fill="rgba(0,0,0,.10)"/>
      <path d="M88 150h44l-8 92a8 8 0 0 1-8 7H96a8 8 0 0 1-8-7z" fill="#8e8e93"/>
      <rect x="78" y="138" width="64" height="18" rx="6" fill="#c9c9cf"/>
      <path d="M110 138c-4-46 6-84 30-108" stroke="#2e7d32" stroke-width="7" fill="none" stroke-linecap="round"/>
      <circle cx="140" cy="34" r="9" fill="#d81b60"/>
      <circle cx="152" cy="52" r="8" fill="#e91e63"/>
      <circle cx="132" cy="58" r="8" fill="#d81b60"/>
      <circle cx="140" cy="76" r="7" fill="#ec407a"/>
      <ellipse cx="106" cy="84" rx="30" ry="14" fill="#4caf50" transform="rotate(-14 106 84)"/>
      <ellipse cx="86" cy="110" rx="28" ry="13" fill="#43a047" transform="rotate(18 86 110)"/>
    </svg>`),

  // —— 運動 ——
  treadmill: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 260">
      <ellipse cx="120" cy="246" rx="70" ry="10" fill="rgba(0,0,0,.10)"/>
      <rect x="58" y="150" width="124" height="18" rx="8" fill="#37474f"/>
      <rect x="70" y="60" width="10" height="100" fill="#546e7a"/>
      <rect x="160" y="60" width="10" height="100" fill="#546e7a"/>
      <rect x="70" y="54" width="100" height="10" rx="5" fill="#78909c"/>
      <rect x="86" y="120" width="68" height="34" rx="6" fill="#263238"/>
      <rect x="94" y="128" width="52" height="18" rx="4" fill="#4fc3f7"/>
      <circle cx="76" cy="176" r="12" fill="#455a64"/>
      <circle cx="164" cy="176" r="12" fill="#455a64"/>
    </svg>`),

  treadmillPro: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 260">
      <ellipse cx="120" cy="246" rx="74" ry="10" fill="rgba(0,0,0,.12)"/>
      <rect x="52" y="146" width="136" height="22" rx="10" fill="#1a2332"/>
      <rect x="66" y="46" width="12" height="112" rx="6" fill="#37474f"/>
      <rect x="162" y="46" width="12" height="112" rx="6" fill="#37474f"/>
      <rect x="60" y="40" width="120" height="12" rx="6" fill="#546e7a"/>
      <rect x="88" y="112" width="64" height="32" rx="6" fill="#0f1620"/>
      <rect x="95" y="120" width="50" height="17" rx="4" fill="#81c784"/>
      <circle cx="70" cy="180" r="14" fill="#263238"/>
      <circle cx="170" cy="180" r="14" fill="#263238"/>
      <circle cx="120" cy="122" r="5" fill="#ffd54f"/>
    </svg>`),

  // —— 座椅 ——
  sofa: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 220">
      <ellipse cx="150" cy="206" rx="120" ry="12" fill="rgba(0,0,0,.10)"/>
      <rect x="40" y="96" width="220" height="96" rx="22" fill="#8d6e63"/>
      <rect x="40" y="60" width="42" height="132" rx="20" fill="#795548"/>
      <rect x="218" y="60" width="42" height="132" rx="20" fill="#795548"/>
      <rect x="86" y="72" width="128" height="66" rx="18" fill="#a1887f"/>
      <rect x="60" y="120" width="180" height="24" rx="12" fill="#6d4c41"/>
      <rect x="70" y="192" width="18" height="14" rx="6" fill="#5d4037"/>
      <rect x="212" y="192" width="18" height="14" rx="6" fill="#5d4037"/>
    </svg>`),

  sofaClassic: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 220">
      <ellipse cx="150" cy="206" rx="124" ry="12" fill="rgba(0,0,0,.10)"/>
      <rect x="36" y="92" width="228" height="100" rx="20" fill="#6d4c41"/>
      <rect x="36" y="52" width="46" height="140" rx="22" fill="#5d4037"/>
      <rect x="218" y="52" width="46" height="140" rx="22" fill="#5d4037"/>
      <rect x="84" y="66" width="132" height="70" rx="16" fill="#8d6e63"/>
      <rect x="58" y="118" width="184" height="26" rx="13" fill="#4e342e"/>
      <rect x="66" y="192" width="20" height="16" rx="7" fill="#3e2723"/>
      <rect x="214" y="192" width="20" height="16" rx="7" fill="#3e2723"/>
    </svg>`),

  chairRocking: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 260">
      <ellipse cx="110" cy="244" rx="80" ry="10" fill="rgba(0,0,0,.10)"/>
      <path d="M50 200c0 20 120 20 120 0" stroke="#8d6e63" stroke-width="14" fill="none" stroke-linecap="round"/>
      <rect x="76" y="96" width="12" height="104" rx="6" fill="#a1887f"/>
      <rect x="132" y="96" width="12" height="104" rx="6" fill="#a1887f"/>
      <rect x="70" y="58" width="80" height="76" rx="16" fill="#8d6e63"/>
      <rect x="70" y="118" width="80" height="30" rx="14" fill="#6d4c41"/>
    </svg>`),

  // —— 裝飾 ——
  painting: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 200">
      <rect x="14" y="14" width="212" height="172" rx="12" fill="#8d6e63"/>
      <rect x="28" y="28" width="184" height="144" rx="6" fill="#fff8e1"/>
      <circle cx="86" cy="82" r="26" fill="#ffb74d"/>
      <path d="M40 160c26-40 48-46 74-20s46 14 88-14v46H40z" fill="#81c784"/>
      <path d="M40 168c30-30 52-32 76-10s52 12 88-8v22H40z" fill="#4caf50"/>
    </svg>`),

  clock: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <circle cx="80" cy="80" r="72" fill="#fff" stroke="#8d6e63" stroke-width="10"/>
      <circle cx="80" cy="80" r="3" fill="#5d4037"/>
      <line x1="80" y1="80" x2="80" y2="42" stroke="#5d4037" stroke-width="7" stroke-linecap="round"/>
      <line x1="80" y1="80" x2="106" y2="96" stroke="#5d4037" stroke-width="7" stroke-linecap="round"/>
      <circle cx="80" cy="80" r="60" fill="none" stroke="#efebe9" stroke-width="3"/>
    </svg>`),

  lamp: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 260">
      <ellipse cx="80" cy="244" rx="46" ry="10" fill="rgba(0,0,0,.12)"/>
      <rect x="70" y="120" width="20" height="112" rx="8" fill="#8d6e63"/>
      <ellipse cx="80" cy="120" rx="40" ry="12" fill="#6d4c41"/>
      <path d="M46 96c0-30 15-52 34-52s34 22 34 52z" fill="#ffb74d"/>
      <ellipse cx="80" cy="96" rx="34" ry="10" fill="#ffcc80"/>
    </svg>`),

  // —— 桌面小擺 ——
  radio: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 160">
      <ellipse cx="100" cy="148" rx="70" ry="8" fill="rgba(0,0,0,.10)"/>
      <rect x="26" y="40" width="148" height="100" rx="14" fill="#6d4c41"/>
      <circle cx="72" cy="90" r="30" fill="#4e342e"/>
      <circle cx="72" cy="90" r="16" fill="#8d6e63"/>
      <rect x="118" y="60" width="42" height="14" rx="6" fill="#a1887f"/>
      <rect x="118" y="82" width="42" height="10" rx="5" fill="#a1887f"/>
      <circle cx="52" cy="56" r="6" fill="#ffab91"/>
      <circle cx="70" cy="56" r="6" fill="#ffcc80"/>
    </svg>`),

  teapot: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 160">
      <ellipse cx="100" cy="146" rx="62" ry="8" fill="rgba(0,0,0,.10)"/>
      <ellipse cx="96" cy="96" rx="52" ry="44" fill="#eceff1"/>
      <path d="M144 78c22 2 26 30 6 36" stroke="#cfd8dc" stroke-width="10" fill="none" stroke-linecap="round"/>
      <path d="M48 84c-20 0-24 24-6 30" stroke="#cfd8dc" stroke-width="10" fill="none" stroke-linecap="round"/>
      <path d="M80 56c0-14 8-22 20-24" stroke="#b0bec5" stroke-width="8" fill="none" stroke-linecap="round"/>
      <ellipse cx="100" cy="52" rx="12" ry="6" fill="#b0bec5"/>
    </svg>`),

  // —— 牆面裝飾（背景層，無錨點概念但同樣使用）——
  wallpaperWarm: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" preserveAspectRatio="none">
      <rect width="120" height="120" fill="#efebe9"/>
      <path d="M0 60h120" stroke="#e0d6d2" stroke-width="2"/>
      <circle cx="60" cy="30" r="10" fill="#e8ddd8"/>
      <circle cx="0" cy="90" r="10" fill="#e8ddd8"/>
      <circle cx="120" cy="90" r="10" fill="#e8ddd8"/>
    </svg>`),

  wallpaperMint: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" preserveAspectRatio="none">
      <rect width="120" height="120" fill="#e8f5e9"/>
      <path d="M0 40h120M0 80h120" stroke="#dcedc8" stroke-width="3"/>
      <circle cx="30" cy="60" r="12" fill="#c8e6c9"/>
      <circle cx="90" cy="20" r="12" fill="#c8e6c9"/>
    </svg>`),

  wallpaperSky: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" preserveAspectRatio="none">
      <rect width="120" height="120" fill="#e3f2fd"/>
      <circle cx="30" cy="30" r="14" fill="#bbdefb"/>
      <circle cx="90" cy="70" r="18" fill="#b3e5fc"/>
      <circle cx="50" cy="95" r="10" fill="#bbdefb"/>
    </svg>`),

  // —— 地板 ——
  floorWood: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" preserveAspectRatio="none">
      <rect width="120" height="120" fill="#c9a97a"/>
      <rect y="0" width="120" height="40" fill="#cfae80"/>
      <rect y="40" width="120" height="40" fill="#c3a274"/>
      <rect y="80" width="120" height="40" fill="#cfae80"/>
      <line x1="40" y1="0" x2="40" y2="40" stroke="#b8946a" stroke-width="3"/>
      <line x1="80" y1="40" x2="80" y2="80" stroke="#b8946a" stroke-width="3"/>
      <line x1="30" y1="80" x2="30" y2="120" stroke="#b8946a" stroke-width="3"/>
    </svg>`),

  floorTile: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" preserveAspectRatio="none">
      <rect width="120" height="120" fill="#e0e0e0"/>
      <rect width="60" height="60" fill="#ececec"/>
      <rect x="60" y="60" width="60" height="60" fill="#ececec"/>
      <path d="M0 0h120v120H0z" stroke="#cfcfcf" stroke-width="3" fill="none"/>
      <path d="M60 0v120M0 60h120" stroke="#cfcfcf" stroke-width="3"/>
    </svg>`),

  floorCarpet: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" preserveAspectRatio="none">
      <rect width="120" height="120" fill="#d7ccc8"/>
      <rect x="10" y="10" width="100" height="100" rx="16" fill="#a1887f"/>
      <rect x="24" y="24" width="72" height="72" rx="10" fill="#8d6e63"/>
      <circle cx="60" cy="60" r="16" fill="#a1887f"/>
    </svg>`),

  // —— 場景專屬：陽台 ——
  laundry: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
      <ellipse cx="100" cy="192" rx="70" ry="8" fill="rgba(0,0,0,.10)"/>
      <rect x="30" y="120" width="140" height="16" rx="6" fill="#90a4ae"/>
      <rect x="40" y="136" width="10" height="44" fill="#78909c"/>
      <rect x="150" y="136" width="10" height="44" fill="#78909c"/>
      <path d="M46 120V76a6 6 0 0 1 6-6h96a6 6 0 0 1 6 6v44" stroke="#607d8b" stroke-width="8" fill="none"/>
      <rect x="58" y="80" width="34" height="40" rx="6" fill="#e3f2fd"/>
      <rect x="104" y="80" width="34" height="40" rx="6" fill="#fff3e0"/>
      <circle cx="86" cy="76" r="3" fill="#90a4ae"/>
      <circle cx="112" cy="76" r="3" fill="#90a4ae"/>
    </svg>`),

  birdcage: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 220">
      <ellipse cx="80" cy="208" rx="46" ry="8" fill="rgba(0,0,0,.10)"/>
      <rect x="52" y="176" width="56" height="30" rx="8" fill="#8d6e63"/>
      <path d="M80 176V64" stroke="#a1887f" stroke-width="8"/>
      <path d="M44 88c0 34 16 88 36 88s36-54 36-88" stroke="#b0bec5" stroke-width="7" fill="none"/>
      <ellipse cx="80" cy="88" rx="36" ry="10" fill="#cfd8dc"/>
      <circle cx="80" cy="120" r="12" fill="#ffcc80"/>
      <path d="M92 120l10 4-10 4z" fill="#ffb74d"/>
      <path d="M46 88c0-14 16-22 34-22s34 8 34 22" stroke="#cfd8dc" stroke-width="7" fill="none"/>
    </svg>`),

  wateringCan: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">
      <ellipse cx="90" cy="168" rx="54" ry="8" fill="rgba(0,0,0,.10)"/>
      <rect x="52" y="60" width="72" height="100" rx="14" fill="#4fc3f7"/>
      <path d="M124 88c26 0 30 16 30 22" stroke="#29b6f6" stroke-width="12" fill="none" stroke-linecap="round"/>
      <circle cx="154" cy="112" r="14" fill="#29b6f6"/>
      <path d="M72 60c0-16 10-24 22-24s22 8 22 24" stroke="#29b6f6" stroke-width="10" fill="none" stroke-linecap="round"/>
    </svg>`),

  sunHat: svg(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 140">
      <ellipse cx="100" cy="122" rx="76" ry="12" fill="rgba(0,0,0,.08)"/>
      <ellipse cx="100" cy="92" rx="82" ry="26" fill="#ffe082"/>
      <path d="M64 92a36 34 0 0 1 72 0z" fill="#ffd54f"/>
      <path d="M64 84h72v10H64z" fill="#ffca28"/>
    </svg>`),
};

/**
 * 場景資料主體。
 *
 * 欄位說明（嚴格遵循此結構，後續擴充請照此格式）：
 *   sceneId            場景唯一 id
 *   name               場景顯示名稱
 *   unlockLevel        解鎖此場景所需等級
 *   roomTheme          房間配色（牆面 / 地板 / 踢腳板）。
 *                      立體結構（牆角陰影、踢腳板、接地陰影）由 CSS 固定繪製，
 *                      這裡只負責「顏色」，換色即可得到不同氣氛的房間。
 *   backgroundStyle    （相容舊寫法）整段 CSS background；若同時有 roomTheme 則以此為準
 *   slots[]            該場景的固定家具插槽
 *
 * slot 欄位：
 *   slotId             插槽唯一 id（場景內唯一）
 *   name               插槽顯示名稱
 *   position           { x, y, zIndex }
 *                       · x：房間寬度百分比，建議 18% ~ 82%
 *                         （太靠邊會讓冷卻標籤 / 價格標被裁切）
 *                       · y：房間高度百分比。
 *                         落地家具（layer:'floor'）必須落在 58% ~ 92%，
 *                         也就是「確實踩在地板上」，不可卡在牆地交界線（50%）上。
 *                         牆面裝飾（layer:'wall'）建議 y < 40%。
 *                       · zIndex：數字越大越靠前；必���避免上層家具遮住下層的中心點
 *   layer              'floor' | 'wall'；決定定位基準（底部中心 / 中心）與是否畫接地陰影
 *   widthPct           家具寬度（房間寬度百分比）。預設：落地家具 26、牆面裝飾 18。
 *                      家具與房間永遠等比例縮放，所以寬度用百分比而不是 px。
 *   fill               true 表示這是「滿版材質層」（壁紙／地板），
 *                      會鋪滿房間的牆面區或地板區。預設 false。
 *   unlockedByDefault  是否預設解鎖
 *   unlockCostExp      解鎖此插槽所需金幣（花費）
 *   task               綁定的日常任務（可為 null 表示純裝飾）
 *   variants[]         此插槽可替換的家具款式
 *
 * task 欄位：
 *   title              任務標題
 *   description        任務說明（超大字體顯示）
 *   cooldownHours      冷卻小時數（>=24 視為每日刷新）
 *   timerSeconds       計時器秒數；0 代表不需計時，只需打勾確認
 *   expReward          完成後獲得的經驗值
 *
 * variant 欄位：
 *   id                 款式唯一 id（全域唯一）
 *   name               款式名稱
 *   unlockExp          解鎖此款式所需累積經驗值（門檻）
 *   imageUrl           去背 PNG 路徑；此處預設為內建 SVG Data URI
 */
export const SCENES_DATA = [
  {
    sceneId: 'living_room',
    name: '溫馨客廳',
    unlockLevel: 1,
    roomTheme: {
      wall: '#fdfbfb',
      wall2: '#f4efeb',
      floor: '#c9a97a',
      plank: 'rgba(120, 88, 55, 0.16)',
      trim: '#b08355',
      trimDark: '#8a6039',
      shadow: 'rgba(74, 54, 38, 0.20)',
    },
    slots: [
      // ── 落地家具：底部錨點 y 一律落在 58% ~ 92%，確實踩在地板上 ──
      {
        slotId: 'lamp_spot',
        name: '落地燈',
        position: { x: 19, y: 90, zIndex: 2 },
        layer: 'floor',
        widthPct: 15,
        unlockedByDefault: false,
        unlockCostExp: 30,
        task: {
          title: '睡前放鬆',
          description: '晚上把燈調暗，做 10 分鐘深呼吸，準備就寢。',
          cooldownHours: 24,
          timerSeconds: 600,
          expReward: 20,
        },
        variants: [{ id: 'lamp_floor', name: '暖黃落地燈', unlockExp: 30, imageUrl: ART.lamp }],
      },
      {
        slotId: 'plant_spot',
        name: '角落植栽',
        position: { x: 31, y: 88, zIndex: 3 },
        layer: 'floor',
        widthPct: 19,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: {
          title: '照顧植物與喝杯溫水',
          description: '幫家裡的花草澆水，順便讓自己喝一杯 200cc 的溫開水。',
          cooldownHours: 8,
          timerSeconds: 0,
          expReward: 30,
        },
        variants: [
          { id: 'plant_basic', name: '迎賓小綠植', unlockExp: 0, imageUrl: ART.plantBasic },
          { id: 'plant_orchid', name: '富貴蝴蝶蘭', unlockExp: 100, imageUrl: ART.plantOrchid },
        ],
      },
      {
        slotId: 'table_spot',
        name: '茶點小桌',
        position: { x: 44, y: 91, zIndex: 4 },
        layer: 'floor',
        widthPct: 17,
        unlockedByDefault: false,
        unlockCostExp: 40,
        task: {
          title: '好好吃一頓早餐',
          description: '吃一份有蛋白質的早餐，例如水煮蛋、豆漿或優格。',
          cooldownHours: 24,
          timerSeconds: 0,
          expReward: 40,
        },
        variants: [
          { id: 'radio_old', name: '骨董收音機', unlockExp: 40, imageUrl: ART.radio },
          { id: 'teapot_set', name: '整套茶具組', unlockExp: 150, imageUrl: ART.teapot },
        ],
      },
      {
        slotId: 'sofa_spot',
        name: '休息座椅區',
        position: { x: 57, y: 86, zIndex: 2 },
        layer: 'floor',
        widthPct: 25,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: {
          title: '起身動一動 & 曬太陽',
          description: '坐一會兒後站起來伸展筋骨，走到窗邊曬 5 分鐘太陽。',
          cooldownHours: 12,
          timerSeconds: 0,
          expReward: 25,
        },
        variants: [
          { id: 'sofa_modern', name: '舒適雙人沙發', unlockExp: 0, imageUrl: ART.sofa },
          { id: 'sofa_classic', name: '古樺木沙發', unlockExp: 120, imageUrl: ART.sofaClassic },
          { id: 'chair_rocking', name: '搖椅', unlockExp: 180, imageUrl: ART.chairRocking },
        ],
      },
      {
        slotId: 'exercise_spot',
        name: '健康運動角',
        position: { x: 79, y: 84, zIndex: 5 },
        layer: 'floor',
        widthPct: 21,
        unlockedByDefault: false,
        unlockCostExp: 50,
        task: {
          title: '健走或跑步機運動',
          description: '在跑步機上慢走 10 分鐘，或在客廳原地踏步，活動一下手腳關節。',
          cooldownHours: 8,
          timerSeconds: 600,
          expReward: 80,
        },
        variants: [
          { id: 'treadmill_01', name: '輕便健走機', unlockExp: 50, imageUrl: ART.treadmill },
          { id: 'treadmill_pro', name: '高級扶手跑步機', unlockExp: 200, imageUrl: ART.treadmillPro },
        ],
      },

      // ── 牆面裝飾：y < 40%，掛在牆上（左右牆在中央 50% 交會） ──
      {
        slotId: 'wall_clock_spot',
        name: '掛鐘',
        position: { x: 28, y: 24, zIndex: 1 },
        layer: 'wall',
        widthPct: 14,
        unlockedByDefault: false,
        unlockCostExp: 20,
        task: null,
        variants: [{ id: 'clock_wood', name: '木質掛鐘', unlockExp: 20, imageUrl: ART.clock }],
      },
      {
        slotId: 'wall_art_spot',
        name: '牆面裝飾',
        position: { x: 72, y: 28, zIndex: 1 },
        layer: 'wall',
        widthPct: 18,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: null,
        variants: [
          { id: 'painting_sunset', name: '風景畫', unlockExp: 0, imageUrl: ART.painting },
        ],
      },

      // ── 滿版材質層 ──
      {
        slotId: 'wallpaper_spot',
        name: '牆面壁紙',
        position: { x: 50, y: 50, zIndex: 0 },
        layer: 'wall',
        fill: true,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: null,
        variants: [
          { id: 'wallpaper_warm', name: '米白溫暖紋', unlockExp: 0, imageUrl: ART.wallpaperWarm },
          { id: 'wallpaper_mint', name: '嫩綠清涼紋', unlockExp: 90, imageUrl: ART.wallpaperMint },
          { id: 'wallpaper_sky', name: '天空藍紋', unlockExp: 160, imageUrl: ART.wallpaperSky },
        ],
      },
      {
        slotId: 'floor_spot',
        name: '地板材質',
        position: { x: 50, y: 100, zIndex: -1 },
        layer: 'floor',
        fill: true,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: null,
        variants: [
          { id: 'floor_wood', name: '實木地板', unlockExp: 0, imageUrl: ART.floorWood },
          { id: 'floor_tile', name: '防滑磁磚', unlockExp: 110, imageUrl: ART.floorTile },
          { id: 'floor_carpet', name: '軟木地毯', unlockExp: 190, imageUrl: ART.floorCarpet },
        ],
      },
    ],
  },

  {
    sceneId: 'sunny_balcony',
    name: '陽光陽台',
    unlockLevel: 3,
    roomTheme: {
      wall: '#e8f4fd',
      wall2: '#d9ecfa',
      floor: '#cfd8dc',
      plank: 'rgba(96, 116, 128, 0.20)',
      trim: '#9fb3bd',
      trimDark: '#7d939e',
      shadow: 'rgba(60, 80, 96, 0.18)',
    },
    slots: [
      // ── 落地家具：底部錨點 y 一律落在 58% ~ 92% ──
      {
        slotId: 'balcony_plant',
        name: '陽台植栽',
        position: { x: 22, y: 88, zIndex: 3 },
        layer: 'floor',
        widthPct: 19,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: {
          title: '去陽台澆花',
          description: '走到陽台，幫花盆澆水並曬太陽 10 分鐘，曬曬背對太陽。',
          cooldownHours: 8,
          timerSeconds: 0,
          expReward: 40,
        },
        variants: [
          { id: 'balcony_orchid', name: '蝴蝶蘭', unlockExp: 0, imageUrl: ART.plantOrchid },
          { id: 'balcony_palm', name: '散尾棕櫚', unlockExp: 140, imageUrl: ART.plantBasic },
        ],
      },
      {
        slotId: 'water_can_spot',
        name: '澆水壺',
        position: { x: 36, y: 90, zIndex: 5 },
        layer: 'floor',
        widthPct: 15,
        unlockedByDefault: false,
        unlockCostExp: 30,
        task: null,
        variants: [{ id: 'can_blue', name: '藍色澆水壺', unlockExp: 30, imageUrl: ART.wateringCan }],
      },
      {
        slotId: 'laundry_spot',
        name: '曬衣區',
        position: { x: 52, y: 78, zIndex: 2 },
        layer: 'floor',
        widthPct: 24,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: {
          title: '曬衣服、抖一抖',
          description: '把衣服拿到陽台曬太陽，抖一抖幫助血液循環。',
          cooldownHours: 24,
          timerSeconds: 0,
          expReward: 30,
        },
        variants: [{ id: 'laundry_rack', name: '摺疊曬衣架', unlockExp: 0, imageUrl: ART.laundry }],
      },
      {
        slotId: 'hat_spot',
        name: '遮陽帽',
        position: { x: 68, y: 91, zIndex: 6 },
        layer: 'floor',
        widthPct: 20,
        unlockedByDefault: false,
        unlockCostExp: 45,
        task: null,
        variants: [{ id: 'hat_straw', name: '草編遮陽帽', unlockExp: 45, imageUrl: ART.sunHat }],
      },
      {
        slotId: 'birdcage_spot',
        name: '鳥籠擺位',
        position: { x: 81, y: 76, zIndex: 4 },
        layer: 'floor',
        widthPct: 17,
        unlockedByDefault: false,
        unlockCostExp: 60,
        task: {
          title: '跟小鳥說早安',
          description: '看看鳥兒、餵點穀物，跟牠說說今天的心情。',
          cooldownHours: 24,
          timerSeconds: 0,
          expReward: 25,
        },
        variants: [{ id: 'cage_bird', name: '繡眼鳥籠', unlockExp: 60, imageUrl: ART.birdcage }],
      },

      // ── 滿版材質層 ──
      {
        slotId: 'balcony_wall',
        name: '陽台牆面',
        position: { x: 50, y: 50, zIndex: 0 },
        layer: 'wall',
        fill: true,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: null,
        variants: [
          { id: 'balcony_wall_sky', name: '天空藍紋', unlockExp: 0, imageUrl: ART.wallpaperSky },
          { id: 'balcony_wall_mint', name: '嫩綠清涼紋', unlockExp: 0, imageUrl: ART.wallpaperMint },
        ],
      },
      {
        slotId: 'balcony_floor',
        name: '陽台地板',
        position: { x: 50, y: 100, zIndex: -1 },
        layer: 'floor',
        fill: true,
        unlockedByDefault: true,
        unlockCostExp: 0,
        task: null,
        variants: [
          { id: 'balcony_floor_tile', name: '防滑磁磚', unlockExp: 0, imageUrl: ART.floorTile },
          { id: 'balcony_floor_mat', name: '戶外地毯', unlockExp: 0, imageUrl: ART.floorCarpet },
        ],
      },
    ],
  },
];

/**
 * 等級與經驗值規則（可在 catalog.js 頂部集中調整）。
 * xp ＝ 升到該等級所需的「累積」經驗值門檻。
 */
export const LEVELS = [
  { level: 1, name: '新手長者', xp: 0 },
  { level: 2, name: '健康達人', xp: 120 },
  { level: 3, name: '活力爺爺', xp: 320 },
  { level: 4, name: '活力奶奶', xp: 620 },
  { level: 5, name: '銀髮之星', xp: 1000 },
  { level: 6, name: '長者傳奇', xp: 1500 },
];

export const MAX_LEVEL = LEVELS[LEVELS.length - 1].level;

/** 房間比例（等比例畫布容器，index.html 用 CSS aspect-ratio 鎖定）。 */
export const ROOM_ASPECT = 4 / 3;