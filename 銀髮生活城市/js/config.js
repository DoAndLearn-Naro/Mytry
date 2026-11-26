/**
 * config.js — 銀髮生活城市：唯一設定來源
 * ---------------------------------------------------------------------------
 * 本檔是「類別 / 閾值 / 冷卻時間 / 建築目錄 / 金幣 / 里程碑 / 朋友 / 藥品模板」
 * 的**唯一**來源。之後要調整玩法，只改這裡，不改任何邏輯程式碼。
 *
 * 【技術提醒】本檔使用原生 ES Module（export），瀏覽器需透過 HTTP(S) 載入。
 * 直接用 file:// 開啟會因 CORS 被瀏覽器阻擋，請用本機伺服器或部署後再開啟。
 * ========================================================================= */

/* ---------------------------------------------------------------------------
   App 基本資料
   ------------------------------------------------------------------------- */
export const APP = {
  name: '銀髮生活城市',
  shortName: '銀髮城市',
  version: '0.1.0',
  dbName: 'silver-city-db',
  schemaVersion: 1,
  exportFormat: 'silver-hair-city',
};

/* ---------------------------------------------------------------------------
   6 大類別
   ---------------------------------------------------------------------------
   · type          類別代號（鎖定：medicine / water / vault / garden / social / wellness）
   · name          類別名稱（用於建築名稱顯示，例如「水源(Lv.1)」）
   · actionLabel   大按鈕上的動詞（例如「喝水」）
   · target        當日達標閾值（藥局為動態計算，這裡是無方案時的預設值）
   · cooldownMinutes 防呆冷卻分鐘數（依類別分流：藥局 240、其餘 30）
   · quickNames    記錄視窗內的「一點即成」預設項目
   ------------------------------------------------------------------------- */
export const CATEGORIES = [
  {
    type: 'water',
    name: '水源',
    emoji: '💧',
    actionLabel: '喝水',
    target: 3,
    cooldownMinutes: 30,
    unit: '次',
    hint: '今天要喝幾次水呢？',
    quickNames: ['喝水', '300cc', '500cc'],
  },
  {
    type: 'medicine',
    name: '藥局',
    emoji: '💊',
    actionLabel: '吃藥',
    target: 2,
    cooldownMinutes: 240,
    unit: '次',
    hint: '今天要吃幾次藥呢？',
    quickNames: [],
    isMedicine: true,
  },
  {
    type: 'vault',
    name: '金庫',
    emoji: '💰',
    actionLabel: '記帳',
    target: 1,
    cooldownMinutes: 30,
    unit: '次',
    hint: '今天花了多少錢呢？',
    quickNames: ['買菜', '交通', '醫療費'],
  },
  {
    type: 'garden',
    name: '植物園',
    emoji: '🌱',
    actionLabel: '運動',
    target: 1,
    cooldownMinutes: 30,
    unit: '次',
    hint: '今天有運動或做園藝嗎？',
    quickNames: ['散步', '運動', '澆花'],
  },
  {
    type: 'social',
    name: '茶館',
    emoji: '🍵',
    actionLabel: '聊天',
    target: 1,
    cooldownMinutes: 30,
    unit: '次',
    hint: '今天有跟朋友聯絡嗎？',
    quickNames: ['泡茶聊天', '打電話', '拜訪朋友'],
  },
  {
    type: 'wellness',
    name: '健康站',
    emoji: '🏥',
    actionLabel: '保健',
    target: 1,
    cooldownMinutes: 30,
    unit: '次',
    hint: '今天有好好照顧自己嗎？',
    quickNames: ['洗澡', '刷牙', '量血壓'],
  },
];

/** 類別代號 → 類別設定 */
export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.type, c]));

/** 合法類別代號白名單（tools/verify.mjs V15 使用） */
export const ALLOWED_TYPES = ['medicine', 'water', 'vault', 'garden', 'social', 'wellness'];

/** 取類別設定；未知代號一律退回 water（不讓整個 App 爆掉） */
export function getCategory(type) {
  return CATEGORY_MAP[type] || CATEGORY_MAP.water;
}

/* ---------------------------------------------------------------------------
   建築目錄（6 類 × 4 級 = 24 棟）
   ---------------------------------------------------------------------------
   · emoji      Emoji Fallback 佔位（PNG 沒到位時顯示，永遠不會破圖）
   · imagePath  美術路徑：assets/buildings/{type}_lv{level}.png
   美術接入時**不需要改任何程式碼**，只要把 PNG 放進 assets/buildings/ 即可。
   ------------------------------------------------------------------------- */
const BUILDING_SEED = {
  water: {
    names: ['小水塔', '水井', '噴泉', '自來水塔'],
    emojis: ['💧', '🚰', '⛲', '🌊'],
  },
  medicine: {
    names: ['小藥房', '藥師館', '社區醫館', '生命藥典'],
    emojis: ['💊', '💉', '🏪', '⚕️'],
  },
  vault: {
    names: ['小錢包', '錢莊', '銀行', '國庫'],
    emojis: ['👛', '🏦', '💎', '👑'],
  },
  garden: {
    names: ['小苗圃', '花圃', '大植物園', '空中花園'],
    emojis: ['🌱', '🌷', '🌳', '🏵️'],
  },
  social: {
    names: ['小茶攤', '街角茶館', '茶藝館', '長者茶藝館'],
    emojis: ['🍵', '🫖', '🏮', '🎋'],
  },
  wellness: {
    names: ['保健室', '溫泉浴室', '社區診所', '長者照護中心'],
    emojis: ['🧼', '🚿', '🏥', '🫀'],
  },
};

/** 扁平化的 24 筆建築資料 */
export const BUILDINGS = Object.entries(BUILDING_SEED).flatMap(([type, seed]) =>
  seed.names.map((name, i) => {
    const level = i + 1;
    const category = getCategory(type);
    return {
      id: `${type}_lv${level}`,
      type,
      level,
      name,
      displayName: `${category.name}(Lv.${level})`,
      imagePath: `assets/buildings/${type}_lv${level}.png`,
      emoji: seed.emojis[i],
    };
  })
);

/** 建築查表：type + level → 建築資料 */
export const BUILDING_MAP = Object.fromEntries(BUILDINGS.map((b) => [`${b.type}_lv${b.level}`, b]));

/** 取建築資料；查不到就退回 Lv.1（不讓畫面開天窗） */
export function getBuilding(type, level) {
  return BUILDING_MAP[`${type}_lv${level}`] || BUILDING_MAP[`${type}_lv1`];
}

/* ---------------------------------------------------------------------------
   金幣規則（只進不出：本專案不設商店、不扣幣）
   ------------------------------------------------------------------------- */
export const COIN_RULES = {
  logPlain: 3,          // 記錄一筆（未達標）
  logAchieved: 10,      // 記錄一筆（當日達標、發出建築）
  firstOfDay: 5,        // 每日首次完成任一大類
  merge: { 1: 20, 2: 60, 3: 150 },   // 合併 Lv.1→2 / Lv.2→3 / Lv.3→4
  retire: 500,          // 退休 Lv.4
  demolish: 0,          // 拆除（不退費）
};

/* ---------------------------------------------------------------------------
   金幣里程碑（累計金幣自動解鎖裝飾性內容；不發金幣）
   ------------------------------------------------------------------------- */
export const MILESTONES = [
  { id: 'island_dawn', at: 200, kind: 'theme', name: '晨曦島', desc: '解鎖新的島嶼背景主題' },
  { id: 'island_sunset', at: 600, kind: 'theme', name: '黃昏島', desc: '解鎖新的島嶼背景主題' },
  { id: 'title_silver_hair', at: 1500, kind: 'title', name: '銀髮城市市長', desc: '解鎖城市稱號' },
];

/* ---------------------------------------------------------------------------
   朋友 NPC（累積茶館 social 紀錄解鎖）
   ------------------------------------------------------------------------- */
export const FRIENDS = [
  {
    id: 'friend_wang', name: '隔壁王阿姨', avatar: '👵', unlockAtSocialCount: 0,
    greetings: ['今天有喝水嗎？', '天氣涼了，多穿一件喔！', '有空來我家泡茶喔～'],
  },
  {
    id: 'friend_chen', name: '老陳伯伯', avatar: '👴', unlockAtSocialCount: 3,
    greetings: ['早安！今天精神好不好？', '我每天都去公園走三圈。'],
  },
  {
    id: 'friend_chenma', name: '陳媽媽', avatar: '👩', unlockAtSocialCount: 6,
    greetings: ['你今天吃藥了嗎？', '要記得量血壓喔！'],
  },
  {
    id: 'friend_li', name: '社區李伯', avatar: '🧓', unlockAtSocialCount: 10,
    greetings: ['要不要來下一盤象棋？', '保持好心情最重要。'],
  },
  {
    id: 'friend_helper', name: '志工小助手', avatar: '🤝', unlockAtSocialCount: 15,
    greetings: ['我會提醒您量血壓喔！', '有需要隨時找我。'],
  },
  {
    id: 'friend_secretary', name: '社區幹事', avatar: '🏛️', unlockAtSocialCount: 20,
    greetings: ['金門今天天氣真好。', '社區活動都在金門社區中心。'],
  },
];

/* ---------------------------------------------------------------------------
   藥品方案模板（需求修訂 2）
   ------------------------------------------------------------------------- */
export const MEDICATION_TEMPLATES = {
  short: {
    id: 'short',
    name: '短期處方',
    desc: '像感冒藥，吃幾天就好',
    defaultDailyCount: 3,      // 三餐
    defaultCourseDays: 3,
    maxDailyCount: 4,          // 開啟「含睡前」後變 4 次/日
    bedtimeAddsOne: true,
  },
  long: {
    id: 'long',
    name: '長期藥',
    desc: '像慢性病藥或保健品，天天都要吃',
    defaultDailyCount: 1,
    defaultCourseDays: null,   // null = 無期限
    maxDailyCount: 4,
    bedtimeAddsOne: false,
  },
};

export const MEDICATION_LIMITS = {
  dailyCount: { min: 1, max: 4 },
  courseDays: { min: 1, max: 14 },
};

/* ---------------------------------------------------------------------------
   語音關鍵字對應（Phase 3；順序敏感 → 藥局優先）
   ------------------------------------------------------------------------- */
export const VOICE_KEYWORDS = [
  { type: 'medicine', words: ['吃藥', '服藥', '吞藥', '藥丸', '藥水', '吃藥了', '藥'] },
  { type: 'water', words: ['喝水', '喝杯水', '喝了水', '飲水', '水'] },
  { type: 'vault', words: ['花了', '花費', '記帳', '買了', '付錢', '付款', '菜錢', '買菜', '購物'] },
  { type: 'garden', words: ['運動', '散步', '走路', '健走', '澆花', '園藝', '慢跑', '做操'] },
  { type: 'social', words: ['朋友', '聊天', '泡茶', '喝茶', '聚會', '拜訪', '打電話'] },
  { type: 'wellness', words: ['洗澡', '刷牙', '保健', '量血壓', '換藥', '擦藥', '按摩', '早睡'] },
];

/* ---------------------------------------------------------------------------
   鼓勵話語（依進度／里程碑使用）
   ------------------------------------------------------------------------- */
export const CHEERS = {
  record: ['記下來了，讚讚！', '很好很好，繼續保持！', '又完成一件好事！'],
  achieved: ['哇！城市又長大一點！', '真棒，今天也有好好照顧自己！'],
  milestone: ['解鎖新東西了，真厲害！'],
  postcard: ['今天也好好照顧自己喔！', '平凡的一天，也很珍貴。'],
};
