/**
 * app.js — 核心狀態機（Zero-build Vanilla ES6）
 * ---------------------------------------------------------------------------
 * 職責：
 *   1. localStorage 讀寫（經驗值、等級、花費、插槽解鎖、款式裝備、任務完成時間）
 *   2. 冷卻時間差計算（Date.now() vs lastCompletedTime）
 *   3. 升級 / 解鎖家具插槽 / 解鎖新場景
 *   4. 任務 Modal、倒數計時器、領取獎勵
 *   5. 底部款式抽屜與換裝
 *
 * 不依賴任何第三方套件；只從 ./data/catalog.js 取資料。
 * ========================================================================= */

import { SCENES_DATA, LEVELS, MAX_LEVEL } from './data/catalog.js';

/* -------------------------------------------------------------------------
   常數
   ------------------------------------------------------------------------- */
const STORAGE_KEY = 'warm-home:v1';
const SAVE_DEBOUNCE_MS = 250;
const TOAST_MS = 2600;

/** 銀髮友善的最小觸控目標尺寸（px），與 CSS --tap-min 一致 */
const MIN_TAP = 56;

/* -------------------------------------------------------------------------
   DOM 參考
   ------------------------------------------------------------------------- */
const $ = (id) => document.getElementById(id);

const el = {
  boot: $('boot-screen'),
  bootText: $('boot-text'),
  sceneName: $('scene-name'),
  levelLabel: $('level-label'),
  xpFill: $('xp-fill'),
  xpText: $('xp-text'),
  expBadge: $('exp-badge'),
  sceneTabs: $('scene-tabs'),
  room: $('room'),
  roomSlots: $('room-slots'),
  roomLayers: $('room-layers'),
  roomTrim: $('room-trim'),
  drawer: $('drawer'),
  drawerHandle: $('drawer-handle'),
  drawerClose: $('drawer-close'),
  drawerTitle: $('drawer-title'),
  drawerHint: $('drawer-hint'),
  drawerGrid: $('drawer-grid'),
  drawerNotice: $('drawer-notice'),
  drawerNoticeText: $('drawer-notice-text'),
  drawerNoticeSub: $('drawer-notice-sub'),
  taskModal: $('task-modal'),
  taskTitle: $('task-title'),
  taskDesc: $('task-desc'),
  taskReward: $('task-reward'),
  taskCooldown: $('task-cooldown'),
  taskDone: $('task-done'),
  taskMsg: $('task-msg'),
  taskClaim: $('task-claim'),
  taskClose: $('task-close'),
  timerBox: $('timer-box'),
  timerDisplay: $('timer-display'),
  timerToggle: $('timer-toggle'),
  timerToggleLabel: $('timer-toggle-label'),
  timerReset: $('timer-reset'),
  skipTimer: $('skip-timer'),
  unlockModal: $('unlock-modal'),
  unlockTitle: $('unlock-title'),
  unlockPreview: $('unlock-preview'),
  unlockDesc: $('unlock-desc'),
  unlockCost: $('unlock-cost'),
  unlockOwned: $('unlock-owned'),
  unlockMsg: $('unlock-msg'),
  unlockConfirm: $('unlock-confirm'),
  unlockClose: $('unlock-close'),
  levelupModal: $('levelup-modal'),
  levelupText: $('levelup-text'),
  levelupConfirm: $('levelup-confirm'),
  toast: $('toast'),
  btnSound: $('btn-sound'),
  soundIcon: $('sound-icon'),
};

/* -------------------------------------------------------------------------
   內部狀態
   ------------------------------------------------------------------------- */
let state = defaultState();
let selectedSlotId = null;      // 抽屜目前對應的插槽
let pendingUnlock = null;        // { type:'slot'|'scene', ... }
let modalReturnFocus = null;     // 無障礙：關閉 modal 後還原焦點

/** 任務計時器 */
let timer = {
  active: false,
  slotId: null,
  total: 0,
  remain: 0,
  running: false,
  handle: null,
  lastTick: 0,
};

/** 節省 localStorage 寫入 */
let saveTimer = null;

function defaultState() {
  return {
    version: 1,
    xp: 0,                    // 累積經驗值總量（不因花費而減少）
    coins: 0,                 // 金幣（花費後會減少）
    unlockedSlots: {},        // { 'living_room:plant_spot': true }
    unlockedVariants: {},     // { 'plant_orchid': true }
    equipped: {},             // { 'living_room:plant_spot': 'plant_basic' }
    unlockedScenes: {},       // { 'sunny_balcony': true }
    taskLog: {},              // { 'living_room:plant_spot': lastCompletedTimestamp }
    activeSceneId: null,
    soundOn: true,
    seenIntro: false,
  };
}

/* -------------------------------------------------------------------------
   Persistence
   ------------------------------------------------------------------------- */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultState();
    // 合併預設值，讓未來新增欄位不會壞掉舊存檔
    return { ...defaultState(), ...parsed };
  } catch (err) {
    console.warn('[warm-home] 存檔讀取失敗，改用新存檔。', err);
    return defaultState();
  }
}

function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('[warm-home] 存檔寫入失敗（可能是隱私模式或空間不足）。', err);
    }
  }, SAVE_DEBOUNCE_MS);
}

function saveNow() {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* 忽略 */ }
}

/* -------------------------------------------------------------------------
   等級 / 經驗值工具
   ------------------------------------------------------------------------- */
function levelInfo(xp = state.xp) {
  let current = LEVELS[0];
  for (const lv of LEVELS) if (xp >= lv.xp) current = lv;
  const idx = LEVELS.findIndex((l) => l.level === current.level);
  const next = idx >= 0 && idx < LEVELS.length - 1 ? LEVELS[idx + 1] : null;
  return { current, next };
}

/** 依 level（而非 xp）取得等級資料，供「依等級解鎖」使用 */
function levelData(level) {
  return LEVELS.find((l) => l.level === level) || LEVELS[0];
}

function slotKey(sceneId, slotId) {
  return `${sceneId}:${slotId}`;
}

function getScene(sceneId) {
  return SCENES_DATA.find((s) => s.sceneId === sceneId) || null;
}

function getSlot(sceneId, slotId) {
  const scene = getScene(sceneId);
  if (!scene) return null;
  return scene.slots.find((s) => s.slotId === slotId) || null;
}

function getVariant(variantId) {
  for (const scene of SCENES_DATA) {
    for (const slot of scene.slots) {
      const v = slot.variants.find((x) => x.id === variantId);
      if (v) return v;
    }
  }
  return null;
}

/* -------------------------------------------------------------------------
   冷卻計算
   ------------------------------------------------------------------------- */
/**
 * 回傳某插槽任務的冷卻狀態。
 * 永遠未完成 → ready
 * 已完成且未到時間 → cooling
 * 已完成且到時間 → ready
 */
function cooldownStatus(sceneId, slot) {
  const task = slot.task;
  if (!task) return { hasTask: false, ready: false, remainMs: 0, lastAt: 0 };

  const key = slotKey(sceneId, slot.slotId);
  const lastAt = Number(state.taskLog[key]) || 0;
  const cooldownMs = (Number(task.cooldownHours) || 0) * 3600 * 1000;
  const now = Date.now();

  if (!lastAt) return { hasTask: true, ready: true, remainMs: 0, lastAt: 0 };
  if (cooldownMs <= 0) return { hasTask: true, ready: true, remainMs: 0, lastAt };

  const remainMs = lastAt + cooldownMs - now;
  if (remainMs <= 0) return { hasTask: true, ready: true, remainMs: 0, lastAt };

  return { hasTask: true, ready: false, remainMs, lastAt };
}

/** 把毫秒轉成「3小時 20 分」這種中文剩餘時間 */
function humanizeRemain(ms) {
  const totalMin = Math.ceil(ms / 60000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return `${d} 天 ${h} 小時`;
  if (h > 0) return `${h} 小時 ${m} 分`;
  return `${m} 分鐘`;
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/* -------------------------------------------------------------------------
   解鎖判定
   ------------------------------------------------------------------------- */
function isSlotUnlocked(sceneId, slot) {
  const key = slotKey(sceneId, slot.slotId);
  if (slot.unlockedByDefault) return true;
  return Boolean(state.unlockedSlots[key]);
}

function isVariantOwned(variant) {
  if (!variant.unlockExp) return true;
  if (state.unlockedVariants[variant.id]) return true;
  return state.xp >= variant.unlockExp;
}

function isSceneUnlocked(scene) {
  if (!scene) return false;
  // 場景解鎖只看等級（累積經驗值門檻）；unlockLevel 1 的場景永遠可用
  const requiredXp = levelData(scene.unlockLevel)?.xp ?? 0;
  return state.xp >= requiredXp;
}

function equippedVariantId(sceneId, slot) {
  const key = slotKey(sceneId, slot.slotId);
  const saved = state.equipped[key];
  const pool = slot.variants;
  if (saved && pool.some((v) => v.id === saved && isVariantOwned(v))) return saved;
  // 退回到第一個已擁有的款式
  const fallback = pool.find((v) => isVariantOwned(v)) || pool[0];
  return fallback ? fallback.id : null;
}

/* -------------------------------------------------------------------------
   Toast
   ------------------------------------------------------------------------- */
let toastHandle = null;
function toast(message, kind = '') {
  clearTimeout(toastHandle);
  el.toast.textContent = message;
  el.toast.className = 'toast' + (kind ? ` is-${kind}` : '');
  el.toast.hidden = false;

  // 讓 Toast 停在抽屜「上方」而不是壓在抽屜內容上
  const drawerRect = el.drawer.getBoundingClientRect();
  const drawerTop = Math.max(0, drawerRect.top);
  el.toast.style.bottom = `${Math.round(window.innerHeight - drawerTop + 12)}px`;

  toastHandle = setTimeout(() => { el.toast.hidden = true; }, TOAST_MS);
}

/* -------------------------------------------------------------------------
   簡易音效（WebAudio，無外部檔案；尊重 soundOn）
   ------------------------------------------------------------------------- */
let audioCtx = null;
function beep(freq = 660, duration = 0.14, type = 'sine') {
  if (!state.soundOn) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration + 0.02);
  } catch { /* 音效失敗不影響流程 */ }
}
const sfxTap   = () => beep(520, 0.09);
const sfxWin   = () => { beep(660, 0.12); setTimeout(() => beep(880, 0.16), 110); };
const sfxLevel = () => { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.2), i * 130)); };
const sfxError = () => beep(180, 0.22, 'square');

/* -------------------------------------------------------------------------
   頂部狀態列
   ------------------------------------------------------------------------- */
function renderTopbar() {
  const { current, next } = levelInfo();
  const scene = getScene(state.activeSceneId);
  el.sceneName.textContent = scene ? scene.name : '溫馨小宅';
  el.levelLabel.textContent = `等級 ${current.level}｜${current.name}`;

  const intoLevel = state.xp - current.xp;
  const span = next ? next.xp - current.xp : 1;
  const pct = next ? Math.min(100, Math.max(0, (intoLevel / span) * 100)) : 100;
  el.xpFill.style.width = `${pct}%`;
  el.xpText.textContent = next
    ? `${state.xp} / ${next.xp} 經驗值`
    : `${state.xp} 經驗值（已達最高等級）`;
  el.expBadge.textContent = `💰 ${state.coins}`;

  // 達到等級時自動開啟相應場景（僅提示，不強制切換）
  renderSceneTabs();
}

function renderSceneTabs() {
  el.sceneTabs.innerHTML = '';
  for (const scene of SCENES_DATA) {
    const unlocked = isSceneUnlocked(scene);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sceneTab' + (scene.sceneId === state.activeSceneId ? ' is-active' : '') + (unlocked ? '' : ' is-locked');
    btn.innerHTML = unlocked
      ? `<span>${scene.name}</span>`
      : `<span>${scene.name}</span><span class="sceneTab__lock">🔒 Lv.${scene.unlockLevel}</span>`;
    btn.addEventListener('click', () => onSceneTabClick(scene, unlocked));
    el.sceneTabs.appendChild(btn);
  }
}

function onSceneTabClick(scene, unlocked) {
  if (unlocked) {
    switchScene(scene.sceneId);
  } else {
    const need = levelData(scene.unlockLevel);
    toast(`「${scene.name}」需要等級 ${scene.unlockLevel}（累積 ${need.xp} 經驗值）`, 'bad');
    sfxError();
  }
}

/* -------------------------------------------------------------------------
   房間渲染
   ------------------------------------------------------------------------- */
function switchScene(sceneId) {
  const scene = getScene(sceneId);
  if (!scene) return;
  state.activeSceneId = sceneId;
  selectedSlotId = null;
  saveNow();                 // 切換場景是重要動作，立刻落盤（避免 debounce 期間關頁遺失）
  renderAll();
  sfxTap();
}

function renderAll() {
  const scene = getScene(state.activeSceneId);
  if (!scene) return;

  // 房間配色主題（牆面 / 地板 / 踢腳板），由 catalog 的 roomTheme 驅動。
  // 立體結構（牆角陰影、踢腳板、接地陰影）一律由 CSS 負責。
  if (scene.roomTheme) {
    const theme = scene.roomTheme;
    const setVar = (name, value) => {
      if (value) el.room.style.setProperty(name, value);
      else el.room.style.removeProperty(name);
    };
    setVar('--room-wall', theme.wall);
    setVar('--room-wall-2', theme.wall2);
    setVar('--room-floor', theme.floor);
    setVar('--room-plank', theme.plank);
    setVar('--room-trim', theme.trim);
    setVar('--room-trim-dark', theme.trimDark);
    setVar('--room-shadow', theme.shadow);
    el.room.style.background = '';        // 交由 CSS 畫立體角落
  } else if (scene.backgroundStyle) {
    // 相容舊寫法：直接給整段 CSS background
    el.room.style.background = scene.backgroundStyle;
  }

  renderTopbar();
  renderRoom();
  renderDrawer();
}

/**
 * 算出插槽在房間畫布中的顯示尺寸。
 *
 * ★ 關鍵設計：回傳的是「房間寬度的百分比」而不是 px。
 *   房間本身鎖定 aspect-ratio 4:3 + max-width:540px，
 *   家具也用百分比寬 + aspect-ratio，
 *   所以不管螢幕多大，房間與家具都「整體等比例縮放」，
 *   不會變形、也不會切邊。
 *
 * @returns {{wPct:number, ar:number}} wPct=房間寬度百分比；ar=圖片長寬比
 */
function computeSlotBox(slot, layer, img) {
  // 圖片長寬比：優先用真實 naturalWidth/naturalHeight，沒有就退回 3:4
  const nw = img?.naturalWidth || 0;
  const nh = img?.naturalHeight || 0;
  const ar = nw > 0 && nh > 0 ? nw / nh : 0.75;

  // 滿版材質層由 CSS 直接用 100% × 50% 處理
  if (slot.fill) return { wPct: 100, ar };

  // 尺寸來源：catalog 的 widthPct（房間寬度百分比），未指定時依層別給預設
  const fallback = layer === 'wall' ? 18 : 26;
  const wPct = Number(slot.widthPct) > 0 ? Number(slot.widthPct) : fallback;

  return { wPct, ar };
}

function renderRoom() {
  const scene = getScene(state.activeSceneId);
  el.roomSlots.innerHTML = '';
  el.roomLayers.innerHTML = '';

  // 先畫背景層（wallpaper / floor），後畫家具，避免 z-index 混亂
  const ordered = [...scene.slots].sort((a, b) => a.position.zIndex - b.position.zIndex);

  for (const slot of ordered) {
    const unlocked = isSlotUnlocked(scene.sceneId, slot);
    const variantId = equippedVariantId(scene.sceneId, slot);
    const variant = getVariant(variantId);

    const layer = slot.layer || (slot.position.zIndex <= 0 ? 'wall' : 'floor');

    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'slot';
    node.dataset.slotId = slot.slotId;
    node.style.setProperty('--x', `${slot.position.x}%`);
    node.style.setProperty('--y', `${slot.position.y}%`);
    node.style.setProperty('--z', String(slot.position.zIndex ?? 1));
    if (layer === 'wall') node.classList.add('slot--wall');
    if (slot.fill) node.classList.add('slot--fill');

    node.setAttribute(
      'aria-label',
      unlocked
        ? `${slot.name}${variant ? `，目前是${variant.name}` : ''}${slot.task ? '，有任務可做' : ''}`
        : `${slot.name}，尚未解鎖`
    );

    if (variant) {
      const img = document.createElement('img');
      img.className = 'slot__img';
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.draggable = false;

      // 圖片載入後依 naturalWidth/Height 校正長寬比（比例會變動時才需要）
      const applyRatio = () => {
        const box = computeSlotBox(slot, layer, img);
        // --wn 是「無單位數字」（房間寬度的幾 %），
        // CSS 才能用 calc(var(--wn) * 1cqw) 算出相對房間的尺寸。
        // （calc() 不允許「百分比 × 長度」相乘，所以不能直接用 "14%"）
        node.style.setProperty('--wn', String(box.wPct));
        node.style.setProperty('--w', `${box.wPct}%`);
        node.style.setProperty('--ar', String(box.ar));
      };
      applyRatio();
      img.addEventListener('load', applyRatio, { once: true });
      img.src = variant.imageUrl;

      node.appendChild(img);
    } else {
      // 沒有可用圖（極端情況）→ 給一個保底點擊區
      const box = computeSlotBox(slot, layer, null);
      node.style.setProperty('--wn', String(box.wPct));
      node.style.setProperty('--w', `${box.wPct}%`);
      node.style.setProperty('--ar', String(box.ar));
    }

    // 接地陰影：落地家具底部加柔和橢圓陰影，看起來「踩」在地板上
    if (!slot.fill && layer !== 'wall') {
      const shadow = document.createElement('span');
      shadow.className = 'slot__shadow';
      shadow.setAttribute('aria-hidden', 'true');
      node.insertBefore(shadow, node.firstChild);
    }

    // 外框（選取中＝橘色實線）：貼在「圖片」上，用 cqw 計算，
    // 與家具等寬 → 畫面上看到的都嚴格正比於房間。
    // 未解鎖的家具不用框（改用灰階 + 鎖頭價格標），避免畫面雜亂。
    if (!slot.fill) {
      const ring = document.createElement('span');
      ring.className = 'slot__ring';
      ring.setAttribute('aria-hidden', 'true');
      ring.hidden = true;                 // 只有被選取時才顯示
      node.appendChild(ring);
    }

    // 未解鎖 → 灰階 + 虛線框 + 價格標
    if (!unlocked) {
      node.classList.add('is-locked');
      const badge = document.createElement('span');
      badge.className = 'slot__lockbadge';
      badge.innerHTML = `<span aria-hidden="true">🔒</span><span>${slot.unlockCostExp}</span>`;
      node.appendChild(badge);
      node.addEventListener('click', (e) => {
        e.stopPropagation();
        openUnlockModal('slot', scene.sceneId, slot);
      });
    } else {
      if (slot.slotId === selectedSlotId) {
        node.classList.add('is-selected');
        const ring = node.querySelector('.slot__ring');
        if (ring) ring.hidden = false;
      }

      const cd = cooldownStatus(scene.sceneId, slot);
      if (cd.hasTask) {
        if (cd.ready) {
          // 任務可執行 → 醒目的任務氣泡（大圖示 + 脈動）
          const wrap = document.createElement('span');
          wrap.className = 'bubble-wrap';

          const bubble = document.createElement('button');
          bubble.type = 'button';
          bubble.className = 'bubble';
          bubble.setAttribute('aria-label', `${slot.task.title}，任務可進行，點擊開始`);
          bubble.textContent = taskEmoji(slot.task);
          bubble.addEventListener('click', (e) => { e.stopPropagation(); openTaskModal(scene.sceneId, slot); });

          wrap.appendChild(bubble);
          node.appendChild(wrap);
        } else {
          // 冷卻中 → 視覺降噪：只放一個小巧半透明的 ⏳ 圖示
          // 完整剩餘時間改在「主動點擊家具」後顯示於下方抽屜
          const cdIcon = document.createElement('span');
          cdIcon.className = 'slot__cooldown';
          cdIcon.textContent = '⏳';
          cdIcon.setAttribute('aria-hidden', 'true');
          node.appendChild(cdIcon);
        }
      }

      node.addEventListener('click', (e) => {
        e.stopPropagation();
        onSlotClick(scene.sceneId, slot);
      });
    }

    // 滿版材質層 → 放進較低的圖層容器；家具 → 放進最上層
    (slot.fill ? el.roomLayers : el.roomSlots).appendChild(node);
  }
}

function taskEmoji(task) {
  const text = `${task.title} ${task.description}`;
  if (/澆花|植物|園藝|花/.test(text)) return '🪴';
  if (/跑步|健走|運動|踏步|伸展|關節/.test(text)) return '🏃';
  if (/曬太陽|陽台|曬衣服/.test(text)) return '☀️';
  if (/吃|早餐|蛋白質/.test(text)) return '🍳';
  if (/睡|放鬆|呼吸/.test(text)) return '🌙';
  if (/鳥/.test(text)) return '🐦';
  if (/水|喝/.test(text)) return '💧';
  return '⭐';
}

function onSlotClick(sceneId, slot) {
  sfxTap();
  const cd = cooldownStatus(sceneId, slot);

  if (slot.slotId === selectedSlotId) {
    // 再次點擊同一件家具：
    //   · 任務可執行 → 直接開任務視窗
    //   · 冷卻中     → 維持選取，抽屜顯示剩餘時間
    //   · 純裝飾     → 取消選取（收合抽屜）
    if (slot.task && cd.ready) {
      openTaskModal(sceneId, slot);
      return;
    }
    if (!slot.task) {
      collapseDrawer();
      return;
    }
  } else {
    selectedSlotId = slot.slotId;
  }

  renderRoom();
  renderDrawer();
  openDrawer();

  // 冷卻中的家具 → 下方抽屜的提示列會顯示剩餘時間（大字、看得清楚）。
  // 這裡不再額外跳 Toast，因為那會蓋住抽屜裡的提示內容。
}

/** 收合抽屜並取消選取（把視覺空間還給房間畫布） */
function collapseDrawer() {
  selectedSlotId = null;
  closeDrawer();
  renderRoom();
  renderDrawer();
}

/* -------------------------------------------------------------------------
   底部抽屜：款式切換
   ------------------------------------------------------------------------- */
function renderDrawer() {
  const scene = getScene(state.activeSceneId);
  if (!scene) return;

  const slot = selectedSlotId ? getSlot(scene.sceneId, selectedSlotId) : null;

  // 沒有選取任何家具 → 顯示快捷入口
  if (!slot) {
    el.drawerTitle.textContent = '傢俱抽屜';
    el.drawerHint.textContent = '點一下房間裡的傢俱，就能選款式。（房間裡有 ⭐ 或 🪴 圖示，代表有任務可以做）';
    el.drawerGrid.innerHTML = '';
    el.drawerNotice.hidden = true;
    // 顯示目前場景所有已解鎖插槽的快速入口
    for (const s of scene.slots) {
      if (!isSlotUnlocked(scene.sceneId, s)) continue;
      if (s.fill) continue;              // 背景材質層不需要款式切換
      const card = quickSlotCard(scene, s);
      el.drawerGrid.appendChild(card);
    }
    return;
  }

  el.drawerTitle.textContent = slot.name;
  el.drawerHint.textContent = '選一款你喜歡的傢俱，點一下就換上去。';
  el.drawerGrid.innerHTML = '';

  // ── 冷卻提示：只有被選取的家具在冷卻中才顯示完整剩餘時間 ──
  const cd = cooldownStatus(scene.sceneId, slot);
  if (cd.hasTask && !cd.ready) {
    el.drawerNotice.hidden = false;
    el.drawerNoticeText.textContent = `距離下次任務還有 ${humanizeRemain(cd.remainMs)}`;
    el.drawerNoticeSub.textContent = `任務：${slot.task.title}｜完成後可得 💰 ${slot.task.expReward} 經驗值`;
  } else if (cd.hasTask && cd.ready) {
    el.drawerNotice.hidden = false;
    el.drawerNoticeText.textContent = '現在就可以做這個任務！';
    el.drawerNoticeSub.textContent = `任務：${slot.task.title}｜完成後可得 💰 ${slot.task.expReward} 經驗值`;
  } else {
    el.drawerNotice.hidden = true;
  }

  const currentId = equippedVariantId(scene.sceneId, slot);
  for (const variant of slot.variants) {
    const owned = isVariantOwned(variant);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'vcard' + (variant.id === currentId ? ' is-equipped' : '') + (owned ? '' : ' is-locked');
    card.setAttribute('aria-pressed', variant.id === currentId ? 'true' : 'false');

    const img = document.createElement('img');
    img.className = 'vcard__img';
    img.src = variant.imageUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    card.appendChild(img);

    const name = document.createElement('span');
    name.className = 'vcard__name';
    name.textContent = variant.name;
    card.appendChild(name);

    if (variant.id === currentId) {
      const tag = document.createElement('span');
      tag.className = 'vcard__tag vcard__tag--owned';
      tag.textContent = '使用中';
      card.appendChild(tag);
    } else if (!owned) {
      const tag = document.createElement('span');
      tag.className = 'vcard__tag';
      tag.textContent = `💰 經驗 ${variant.unlockExp}`;
      card.appendChild(tag);
    }

    card.addEventListener('click', () => onVariantClick(scene, slot, variant, owned));
    el.drawerGrid.appendChild(card);
  }
}

function quickSlotCard(scene, slot) {
  const variant = getVariant(equippedVariantId(scene.sceneId, slot));
  const cd = cooldownStatus(scene.sceneId, slot);

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'vcard';
  if (variant) {
    const img = document.createElement('img');
    img.className = 'vcard__img';
    img.src = variant.imageUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    card.appendChild(img);
  }
  const name = document.createElement('span');
  name.className = 'vcard__name';
  name.textContent = slot.name;
  card.appendChild(name);

  if (cd.hasTask) {
    const tag = document.createElement('span');
    tag.className = 'vcard__tag' + (cd.ready ? ' vcard__tag--owned' : '');
    tag.textContent = cd.ready ? '可做任務' : '冷卻中';
    card.appendChild(tag);
  }

  card.addEventListener('click', () => {
    selectedSlotId = slot.slotId;
    renderRoom();
    renderDrawer();
    openDrawer();
    sfxTap();
  });
  return card;
}

function onVariantClick(scene, slot, variant, owned) {
  if (!owned) {
    // 依「累積經驗值門檻」解鎖款式
    state.unlockedVariants[variant.id] = true;
    saveNow();
    toast(`已解鎖「${variant.name}」！`, 'good');
    sfxWin();
  }
  state.equipped[slotKey(scene.sceneId, slot.slotId)] = variant.id;
  saveNow();
  renderRoom();
  renderDrawer();
  toast(`換上「${variant.name}」`, 'good');
}

function openDrawer() {
  el.drawer.classList.add('is-open');
  el.drawerHandle.setAttribute('aria-expanded', 'true');
}

function closeDrawer() {
  el.drawer.classList.remove('is-open');
  el.drawerHandle.setAttribute('aria-expanded', 'false');
}

/**
 * 抽屜標題列的行為：
 *   · 展開中 → 收合（並取消選取）
 *   · 收合中 → 展開（顯示快捷入口清單）
 */
function toggleDrawer() {
  if (el.drawer.classList.contains('is-open')) {
    collapseDrawer();
  } else {
    selectedSlotId = null;
    renderRoom();
    renderDrawer();
    openDrawer();
    sfxTap();
  }
}

/* -------------------------------------------------------------------------
   Modal 開關（統一處理 focus 還原 + Esc + 背景點擊）
   ------------------------------------------------------------------------- */
function openModal(node, trigger) {
  modalReturnFocus = trigger || document.activeElement;
  node.hidden = false;
  document.body.style.overflow = 'hidden';
  const first = node.querySelector('button, input, [tabindex]');
  if (first) first.focus({ preventScroll: true });
}

function closeModal(node) {
  node.hidden = true;
  if (!document.querySelector('.modal:not([hidden])')) document.body.style.overflow = '';
  if (modalReturnFocus && modalReturnFocus.focus) modalReturnFocus.focus({ preventScroll: true });
  modalReturnFocus = null;
}

/* -------------------------------------------------------------------------
   任務 Modal
   ------------------------------------------------------------------------- */
/** 任務 Modal 目前操作的插槽（點氣泡開啟時 selectedSlotId 可能不是它） */
let activeTaskSlot = null;

function openTaskModal(sceneId, slot) {
  const task = slot.task;
  if (!task) { selectedSlotId = slot.slotId; renderRoom(); renderDrawer(); openDrawer(); return; }

  // 記住這次任務屬於哪個插槽（不依賴 selectedSlotId）
  activeTaskSlot = { sceneId, slotId: slot.slotId };

  const cd = cooldownStatus(sceneId, slot);
  el.taskTitle.textContent = task.title;
  el.taskDesc.textContent = task.description;
  el.taskReward.textContent = `獎勵 💰 ${task.expReward} 經驗值 + 🪙 ${task.expReward}`;
  el.taskCooldown.textContent = (task.cooldownHours >= 24)
    ? `冷卻：每日刷新（${task.cooldownHours} 小時）`
    : `冷卻 ${task.cooldownHours} 小時`;

  // 重置表單
  el.taskDone.checked = false;
  el.skipTimer.checked = false;
  el.taskMsg.textContent = '';
  el.taskMsg.classList.remove('is-ok');

  const needTimer = Number(task.timerSeconds) > 0;
  el.timerBox.hidden = !needTimer;
  stopTimer();

  if (needTimer) {
    timer.total = Number(task.timerSeconds);
    timer.remain = timer.total;
    timer.slotId = slotKey(sceneId, slot.slotId);
    timer.active = true;
    timer.running = false;
    el.timerDisplay.textContent = formatClock(timer.remain);
    el.timerToggleLabel.textContent = '開始計時';
    el.timerBox.classList.remove('is-running', 'is-done');
  }

  // 若冷卻中 → 直接顯示剩餘時間並鎖住領獎
  if (!cd.ready) {
    el.taskMsg.textContent = `這項任務還在冷卻，${humanizeRemain(cd.remainMs)}後再做喔。`;
    el.taskClaim.disabled = true;
  } else {
    el.taskClaim.disabled = false;
  }

  openModal(el.taskModal, el.taskModal.querySelector('.bubble'));
  sfxTap();
}

function closeTaskModal() {
  stopTimer();
  closeModal(el.taskModal);
  activeTaskSlot = null;
}

/* ---------- 計時器控制 ---------- */
function startTimer() {
  if (!timer.active || timer.running) return;
  timer.running = true;
  timer.lastTick = Date.now();
  el.timerToggleLabel.textContent = '暫停';
  el.timerBox.classList.add('is-running');
  el.timerBox.classList.remove('is-done');
  timer.handle = setInterval(onTimerTick, 250);
  sfxTap();
}

function pauseTimer() {
  if (!timer.active) return;
  onTimerTick();
  timer.running = false;
  clearInterval(timer.handle);
  timer.handle = null;
  el.timerToggleLabel.textContent = '繼續計時';
  el.timerBox.classList.remove('is-running');
}

function stopTimer() {
  timer.running = false;
  clearInterval(timer.handle);
  timer.handle = null;
  timer.active = false;
  if (el.timerBox) el.timerBox.classList.remove('is-running', 'is-done');
}

function onTimerTick() {
  const now = Date.now();
  const delta = (now - timer.lastTick) / 1000;
  timer.lastTick = now;
  timer.remain = Math.max(0, timer.remain - delta);
  el.timerDisplay.textContent = formatClock(timer.remain);

  if (timer.remain <= 0) {
    pauseTimer();
    el.timerBox.classList.add('is-done');
    el.timerDisplay.textContent = '00:00';
    setTaskMsg('時間到！做得很好，請勾選完成後領取獎勵。', true);
    sfxWin();
    vibrate(180);
  }
}

/* ---------- 領取獎勵 ---------- */
function setTaskMsg(text, ok = false) {
  el.taskMsg.textContent = text;
  el.taskMsg.classList.toggle('is-ok', ok);
}

function claimTask() {
  // 用「任務 Modal 綁定的插槽」，而不是 selectedSlotId
  // （點氣泡開任務時，抽屜的選取可能還是上一次的家具）
  if (!activeTaskSlot) return;
  const { sceneId, slotId } = activeTaskSlot;
  const slot = getSlot(sceneId, slotId);
  if (!slot || !slot.task) return;

  const cd = cooldownStatus(sceneId, slot);
  if (!cd.ready) {
    setTaskMsg(`還在冷卻中，${humanizeRemain(cd.remainMs)}後再試。`);
    sfxError();
    return;
  }

  if (!el.taskDone.checked) {
    setTaskMsg('請先勾選「我已完成這項活動」。');
    sfxError();
    el.taskDone.focus();
    return;
  }

  const needTimer = Number(slot.task.timerSeconds) > 0;
  const skipped = el.skipTimer.checked;
  const timeUp = !needTimer || timer.remain <= 0;

  if (needTimer && !timeUp && !skipped) {
    setTaskMsg(`計時還沒結束（還剩 ${formatClock(timer.remain)}），可以繼續計時，或勾選「略過計時」。`);
    sfxError();
    return;
  }

  // 寫入任務完成時間，進入冷卻
  state.taskLog[slotKey(sceneId, slot.slotId)] = Date.now();

  const reward = Number(slot.task.expReward) || 0;
  const beforeLevel = levelInfo().current.level;
  state.xp += reward;
  state.coins += reward;
  const afterLevel = levelInfo().current.level;

  saveNow();
  sfxWin();
  vibrate([60, 40, 60]);

  setTaskMsg(`完成！獲得 💰 ${reward} 經驗值與 🪙 ${reward} 金幣。`, true);
  toast(`任務完成！+${reward} 經驗值`, 'good');

  setTimeout(() => {
    closeTaskModal();
    selectedSlotId = slot.slotId;
    renderAll();
    if (afterLevel > beforeLevel) openLevelUpModal(beforeLevel, afterLevel);
  }, 700);
}

/* -------------------------------------------------------------------------
   解鎖 Modal（插槽 / 場景）
   ------------------------------------------------------------------------- */
function openUnlockModal(type, sceneId, slotOrScene) {
  pendingUnlock = { type, id: type === 'slot' ? `${sceneId}:${slotOrScene.slotId}` : slotOrScene.sceneId };

  if (type === 'slot') {
    const variant = slotOrScene.variants[0];
    el.unlockTitle.textContent = `解鎖「${slotOrScene.name}」`;
    el.unlockDesc.textContent = slotOrScene.task
      ? `這個位置可以放：${slotOrScene.task.title}。解鎖後就能開始做任務賺經驗值。`
      : '這個位置目前是空的，解鎖後可以開始佈置。';
    el.unlockCost.textContent = `需要 💰 ${slotOrScene.unlockCostExp} 金幣`;
    el.unlockPreview.innerHTML = '';
    if (variant) {
      const img = document.createElement('img');
      img.src = variant.imageUrl;
      img.alt = '';
      el.unlockPreview.appendChild(img);
    }
  } else {
    el.unlockTitle.textContent = `解鎖場景「${slotOrScene.name}」`;
    el.unlockDesc.textContent = `這是一個新的房間角落，走到等級 ${slotOrScene.unlockLevel} 就能進去。`;
    el.unlockCost.textContent = `需要等級 ${slotOrScene.unlockLevel}（累積 ${levelData(slotOrScene.unlockLevel).xp} 經驗值）`;
    el.unlockPreview.innerHTML = '<span style="font-size:4rem">🏠</span>';
  }

  el.unlockOwned.textContent = `你目前有 💰 ${state.coins}`;
  el.unlockMsg.textContent = '';
  openModal(el.unlockModal, null);

  const canAfford = type === 'slot' ? state.coins >= slotOrScene.unlockCostExp : true;
  el.unlockConfirm.disabled = !canAfford;
  el.unlockConfirm.textContent = type === 'slot'
    ? (canAfford ? `花 💰 ${slotOrScene.unlockCostExp} 解鎖` : '金幣不足')
    : (canAfford ? '解鎖場景' : '等級不足');
}

function confirmUnlock() {
  if (!pendingUnlock) return;
  const { type, id } = pendingUnlock;

  if (type === 'slot') {
    const [sceneId, slotId] = id.split(':');
    const slot = getSlot(sceneId, slotId);
    if (!slot) return;
    const cost = slot.unlockCostExp || 0;
    if (state.coins < cost) {
      el.unlockMsg.textContent = '金幣不足，先去做任務賺金幣吧！';
      sfxError();
      return;
    }
    state.coins -= cost;
    state.unlockedSlots[id] = true;
    saveNow();
    sfxWin();
    toast(`已解鎖「${slot.name}」！`, 'good');
    closeModal(el.unlockModal);
    selectedSlotId = slotId;
    renderAll();
  } else {
    const scene = getScene(id);
    if (!scene) return;
    if (levelInfo().current.level < scene.unlockLevel) {
      el.unlockMsg.textContent = `等級不足，需要等級 ${scene.unlockLevel}。`;
      sfxError();
      return;
    }
    state.unlockedScenes[id] = true;
    saveNow();
    sfxWin();
    closeModal(el.unlockModal);
    switchScene(id);
  }
  pendingUnlock = null;
}

/* -------------------------------------------------------------------------
   升級慶祝 Modal
   ------------------------------------------------------------------------- */
function openLevelUpModal(before, after) {
  const info = levelInfo();
  el.levelupText.textContent =
    `恭喜從等級 ${before} 升到等級 ${after}！${after >= MAX_LEVEL ? '你已是長者傳奇！' : ''}` +
    `\n解鎖了新的傢俱與${SCENES_DATA.find((s) => s.unlockLevel === after)?.name || '更多場景'}喔！`;
  openModal(el.levelupModal, null);
  sfxLevel();
}

/* -------------------------------------------------------------------------
   輔助
   ------------------------------------------------------------------------- */
function vibrate(pattern) {
  try { navigator.vibrate?.(pattern); } catch { /* 忽略 */ }
}

/* -------------------------------------------------------------------------
   事件綁定
   ------------------------------------------------------------------------- */
function bindEvents() {
  el.drawerHandle.addEventListener('click', toggleDrawer);

  // 明確的「✕ 收起」大按鈕
  el.drawerClose.addEventListener('click', () => {
    collapseDrawer();
    sfxTap();
  });

  // 點擊房間的空白背景 → 收合下方的物品列，把空間還給房間畫布。
  // （家具自己的 click 事件有 stopPropagation，不會冒泡到這裡）
  el.room.addEventListener('click', () => {
    if (selectedSlotId !== null || el.drawer.classList.contains('is-open')) {
      collapseDrawer();
      sfxTap();
    }
  });

  // 任務 Modal
  el.taskClose.addEventListener('click', closeTaskModal);
  el.timerToggle.addEventListener('click', () => (timer.running ? pauseTimer() : startTimer()));
  el.timerReset.addEventListener('click', () => {
    stopTimer();
    timer.active = true;
    timer.running = false;
    timer.remain = timer.total;
    el.timerDisplay.textContent = formatClock(timer.remain);
    el.timerToggleLabel.textContent = '開始計時';
    el.timerBox.classList.remove('is-running', 'is-done');
    setTaskMsg('');
  });
  el.taskClaim.addEventListener('click', claimTask);

  // 解鎖 Modal
  el.unlockClose.addEventListener('click', () => { pendingUnlock = null; closeModal(el.unlockModal); });
  el.unlockConfirm.addEventListener('click', confirmUnlock);

  // 升級 Modal
  el.levelupConfirm.addEventListener('click', () => closeModal(el.levelupModal));

  // 背景點擊關閉
  for (const modal of [el.taskModal, el.unlockModal, el.levelupModal]) {
    modal.querySelector('.modal__backdrop').addEventListener('click', () => {
      if (modal === el.taskModal) closeTaskModal();
      else if (modal === el.unlockModal) { pendingUnlock = null; closeModal(el.unlockModal); }
      else closeModal(modal);
    });
  }

  // Esc 關閉
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!el.levelupModal.hidden) closeModal(el.levelupModal);
    else if (!el.unlockModal.hidden) { pendingUnlock = null; closeModal(el.unlockModal); }
    else if (!el.taskModal.hidden) closeTaskModal();
    else if (el.drawer.classList.contains('is-open')) collapseDrawer();
  });

  // 音效開關
  el.btnSound.addEventListener('click', () => {
    state.soundOn = !state.soundOn;
    el.soundIcon.textContent = state.soundOn ? '🔊' : '🔇';
    el.btnSound.setAttribute('aria-pressed', state.soundOn ? 'true' : 'false');
    saveState();
    if (state.soundOn) sfxTap();
  });

  // 頁面重新可見時，重算冷卻與重新渲染
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) renderRoom();
  });

  // 視窗尺寸變化 → 重新渲染（保持比例定位）
  window.addEventListener('resize', debounce(() => renderRoom(), 200));

  // 離開前立即存檔
  window.addEventListener('pagehide', saveNow);
  window.addEventListener('beforeunload', saveNow);
}

function debounce(fn, ms) {
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/* -------------------------------------------------------------------------
   啟動
   ------------------------------------------------------------------------- */
function init() {
  state = loadState();

  // 音效圖示同步
  el.soundIcon.textContent = state.soundOn ? '🔊' : '🔇';
  el.btnSound.setAttribute('aria-pressed', state.soundOn ? 'true' : 'false');

  // 初始場景
  if (!state.activeSceneId || !isSceneUnlocked(getScene(state.activeSceneId) || SCENES_DATA[0])) {
    state.activeSceneId = SCENES_DATA[0].sceneId;
  }

  bindEvents();
  renderAll();
  openDrawer();

  // 隱藏開機畫面
  setTimeout(() => {
    el.boot.classList.add('is-hidden');
    el.bootText.textContent = '準備好了！';
  }, 450);

  // 首次使用歡迎
  if (!state.seenIntro) {
    state.seenIntro = true;
    saveState();
    setTimeout(() => toast('歡迎來到溫馨小宅！點房間裡的家具來佈置與做任務。', 'good'), 900);
  }
}

/* 冷卻每分鐘自動刷新一次顯示（不重繪整房間，只更新倒數文字） */
setInterval(() => {
  if (document.hidden) return;
  const nodes = document.querySelectorAll('.slot__cooldown');
  if (!nodes.length) return;
  renderRoom();
}, 60_000);

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

/* -------------------------------------------------------------------------
   Service Worker（PWA 離線快取）
   ------------------------------------------------------------------------- */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('[warm-home] Service Worker 註冊失敗：', err);
    });
  });
}