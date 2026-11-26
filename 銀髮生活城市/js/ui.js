/**
 * ui.js — 渲染層（Phase 1）
 * ---------------------------------------------------------------------------
 * 只負責畫面：渲染按鈕 / 進度 / 快捷列 / Modal / Toast / announce。
 * ★ 不直接碰資料庫，一律呼叫 storage / buffer / presets / dedupe。
 * ========================================================================= */

import {
  CATEGORIES, getCategory, getBuilding, getBuildingName, getBuildingImagePath,
  getTheme, getThemeList, CHEERS, MEDICATION_TEMPLATES, MEDICATION_LIMITS,
} from './config.js';
import { formatHeaderDate, formatClock, localDateKey } from './date.js';
import {
  getProfile, getSettings, updateSettings, getPendingWarehouse, getLogsByType,
  getCollection, getFriends, putFriend, markWarehousePlaced,
} from './storage.js';
import {
  getTodayProgress, ensureToday, commitRecord, refreshMedicineTarget, setManualTarget,
} from './buffer.js';
import { checkDuplicate, buildDedupeCopy, shouldCountAfterDedupe } from './dedupe.js';
import { getTopPresets, getMedicationList, saveRegimen } from './presets.js';
import {
  getBoard, placeBuilding, autoMerge, demolish, retire, boardStats,
  findMergeCandidates, isBoardFull, countEmpty, BOARD_SIZE,
} from './grid.js';
import { getThemeState, switchTheme, buyTheme, applyBoardPalette } from './theme.js';
import { checkMilestones, getCurrentTitle } from './milestones.js';
import { seedFriends, syncFriends } from './friends.js';
import {
  sfxTap, sfxRecord, sfxReward, sfxError, sfxMerge, sfxMilestone, vibrate, setSoundOn,
} from './audio.js';

/* ---------------------------------------------------------------------------
   DOM 參考
   ------------------------------------------------------------------------- */
const $ = (id) => document.getElementById(id);

const el = {
  boot: $('boot-screen'),
  bootText: $('boot-text'),
  todayLabel: $('today-label'),
  coinLabel: $('coin-label'),
  warehouseLabel: $('warehouse-label'),
  categoryList: $('category-list'),
  btnSound: $('btn-sound'),
  soundIcon: $('sound-icon'),

  recordModal: $('record-modal'),
  recordTitle: $('record-title'),
  recordProgress: $('record-progress'),
  recordQuick: $('record-quick'),
  recordHistory: $('record-history'),
  recordInput: $('record-input'),
  recordInputLabel: $('record-input-label'),
  recordBtnSave: $('record-btn-save'),
  recordBtnNewMed: $('record-btn-new-med'),
  recordBtnNewMedWrap: $('record-btn-new-med-wrap'),
  targetRow: $('target-row'),
  targetButtons: $('target-buttons'),

  dedupeModal: $('dedupe-modal'),
  dedupeTitle: $('dedupe-title'),
  dedupeText: $('dedupe-text'),
  dedupePrimary: $('dedupe-primary'),
  dedupeCancel: $('dedupe-cancel'),

  medPickModal: $('med-pick-modal'),
  medPickList: $('med-pick-list'),
  medPickNew: $('med-pick-new'),

  medSetupModal: $('med-setup-modal'),
  medSetupName: $('med-setup-name'),
  medSetupShort: $('med-setup-short'),
  medSetupLong: $('med-setup-long'),
  medSetupDaily: $('med-setup-daily'),
  medSetupCourse: $('med-setup-course'),
  medSetupBedtime: $('med-setup-bedtime'),
  medSetupCourseField: $('med-setup-course-field'),
  medSetupSave: $('med-setup-save'),

  rewardModal: $('reward-modal'),
  rewardIcon: $('reward-icon'),
  rewardTitle: $('reward-title'),
  rewardText: $('reward-text'),
  rewardBtnOk: $('reward-btn-ok'),
  rewardBtnPlace: $('reward-btn-place'),

  toast: $('toast'),
  live: $('live-region'),

  // ── 城市（Phase 2）──
  board: $('board'),
  cityMeta: $('city-meta'),
  cityBanner: $('city-banner'),
  btnMerge: $('btn-merge'),
  btnWarehouse: $('btn-warehouse'),
  btnCollection: $('btn-collection'),
  friends: $('friends'),
  cityTitle: $('city-title'),
  btnTheme: $('btn-theme'),

  // ── 建築詳情 ──
  buildingModal: $('building-modal'),
  buildingImg: $('building-img'),
  buildingEmoji: $('building-emoji'),
  buildingName: $('building-name'),
  buildingLevel: $('building-level'),
  buildingType: $('building-type'),
  buildingTheme: $('building-theme'),
  btnDemolish: $('btn-demolish'),
  btnRetire: $('btn-retire'),

  // ── 主題館 ──
  themeModal: $('theme-modal'),
  themeCoins: $('theme-coins'),
  themeList: $('theme-list'),

  // ── 通用確認 ──
  confirmModal: $('confirm-modal'),
  confirmTitle: $('confirm-title'),
  confirmText: $('confirm-text'),
  confirmOk: $('confirm-ok'),
  confirmCancel: $('confirm-cancel'),

  // ── 收藏圖鑑 ──
  collectionModal: $('collection-modal'),
  collectionList: $('collection-list'),

  // ── 倉庫 ──
  warehouseModal: $('warehouse-modal'),
  warehouseList: $('warehouse-list'),
  warehouseHint: $('warehouse-hint'),

  friendTalk: $('friend-talk'),
};

/** 目前的 Modal 焦點還原用 */
let modalReturnFocus = null;
/** 目前正在記錄的類別 */
let currentType = null;
/** 待放置的建築（Phase 1 先存倉庫） */
let pendingBuilding = null;
/** 防呆確認後要寫入的資料 */
let pendingDedupe = null;
/** 藥品方案設定的暫存狀態 */
let medDraft = null;

/* ---------------------------------------------------------------------------
   Toast / announce
   ------------------------------------------------------------------------- */
let toastTimer = null;

/** 顯示 Toast */
export function toast(message, kind = '') {
  clearTimeout(toastTimer);
  el.toast.textContent = message;
  el.toast.className = 'toast' + (kind ? ` is-${kind}` : '');
  el.toast.hidden = false;
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 2800);
}

/** 螢幕閱讀器播報 */
export function announce(message) {
  if (!el.live) return;
  el.live.textContent = '';
  // 清空後再寫入，確保重複的訊息也會被念出來
  setTimeout(() => { el.live.textContent = message; }, 60);
}

/* ---------------------------------------------------------------------------
   Modal 開關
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

/**
 * ★ 量測頂列高度並寫進 CSS 變數 → Toast 才知道要貼在哪裡。
 * （頂列會隨「城市稱號」出現／消失而改變高度）
 */
function syncTopbarHeight() {
  const bar = document.querySelector('.topbar');
  if (!bar) return;
  const h = Math.round(bar.getBoundingClientRect().height);
  if (h > 0) document.documentElement.style.setProperty('--topbar-h', `${h}px`);
}

/* ---------------------------------------------------------------------------
   頂列
   ------------------------------------------------------------------------- */
async function renderTopbar() {
  const todayKey = localDateKey();
  el.todayLabel.textContent = formatHeaderDate(todayKey);
  const profile = await getProfile();
  el.coinLabel.textContent = `🪙 ${profile.coins}`;
  const pending = await getPendingWarehouse();
  el.warehouseLabel.textContent = pending.length ? `📦 倉庫 (${pending.length})` : '';
  el.warehouseLabel.hidden = pending.length === 0;
  syncTopbarHeight();
}

/* ---------------------------------------------------------------------------
   ★ 六大類別按鈕
   ------------------------------------------------------------------------- */
async function renderCategories() {
  const todayKey = localDateKey();
  el.categoryList.innerHTML = '';

  for (const category of CATEGORIES) {
    const progress = await getTodayProgress(category.type, todayKey);
    const top = await getTopPresets(category.type, 3);

    const card = document.createElement('section');
    card.className = 'cat';
    card.dataset.type = category.type;

    // ── 大按鈕 ──
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cat__btn';
    const done = progress.granted;
    if (done) card.classList.add('is-done');
    btn.setAttribute('aria-label',
      `${category.emoji} ${category.actionLabel}，今天已完成 ${progress.current_count} 次，共 ${progress.target} 次。點一下開始記錄`);

    const label = document.createElement('span');
    label.className = 'cat__label';
    label.textContent = `${category.emoji} ${category.actionLabel}`;

    const counter = document.createElement('span');
    counter.className = 'cat__count';
    counter.textContent = done
      ? `(${progress.current_count}/${progress.target} ✓)`
      : `(${progress.current_count}/${progress.target})`;

    btn.append(label, document.createTextNode(' '), counter);
    btn.addEventListener('click', () => {
      sfxTap();
      openRecordModal(category.type, btn);
    });
    card.appendChild(btn);

    // ── 進度條 ──
    const track = document.createElement('div');
    track.className = 'bar';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', String(progress.target));
    track.setAttribute('aria-valuenow', String(progress.current_count));
    track.setAttribute('aria-label', `${category.name}今日進度`);
    const fill = document.createElement('span');
    fill.className = 'bar__fill';
    fill.style.width = `${Math.min(100, (progress.current_count / Math.max(1, progress.target)) * 100)}%`;
    track.appendChild(fill);
    card.appendChild(track);

    // ── 歷史快捷列（前 3 名）──
    const quick = document.createElement('div');
    quick.className = 'quick';
    if (top.length) {
      const quickLabel = document.createElement('span');
      quickLabel.className = 'quick__label';
      quickLabel.textContent = '常常記的：';
      quick.appendChild(quickLabel);
      for (const preset of top) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip chip--quick';
        chip.textContent = preset.itemName;
        chip.setAttribute('aria-label', `快速記錄：${preset.itemName}`);
        chip.addEventListener('click', () => {
          sfxTap();
          submitRecord(category.type, preset.itemName, 'quick');
        });
        quick.appendChild(chip);
      }
    } else {
      const hint = document.createElement('span');
      hint.className = 'quick__hint';
      hint.textContent = category.isMedicine
        ? '按上面的按鈕開始記錄，也可以登記新藥'
        : '按上面的按鈕開始記錄';
      quick.appendChild(hint);
    }
    card.appendChild(quick);

    el.categoryList.appendChild(card);
  }
}

/* ---------------------------------------------------------------------------
   記錄視窗
   ------------------------------------------------------------------------- */
async function openRecordModal(type, trigger) {
  currentType = type;
  const category = getCategory(type);
  const todayKey = localDateKey();
  const progress = await getTodayProgress(type, todayKey);

  el.recordTitle.textContent = `${category.emoji} ${category.actionLabel}`;
  el.recordProgress.textContent =
    `今天已經 ${progress.current_count} / ${progress.target} 次` +
    (progress.granted ? '　（今天的建築已經拿到囉！）' : '');

  // ── 一點即成的預設項目 ──
  el.recordQuick.innerHTML = '';
  const quickNames = category.isMedicine
    ? (await getMedicationList(todayKey)).active.map((p) => p.itemName)
    : category.quickNames;
  for (const name of quickNames) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--soft';
    btn.textContent = name;
    btn.addEventListener('click', () => {
      sfxTap();
      closeModal(el.recordModal);
      submitRecord(type, name, 'quick');
    });
    el.recordQuick.appendChild(btn);
  }

  // ── 文字輸入 ──
  el.recordInputLabel.textContent = category.isMedicine
    ? '藥品名稱'
    : `${category.name}的名稱（例如：${category.quickNames[0] || '項目名稱'}）`;
  el.recordInput.value = '';
  el.recordInput.placeholder = category.quickNames[0] || '';

  // ── 藥局專屬：登記新藥 / 手動微調次數 ──
  el.recordBtnNewMedWrap.hidden = !category.isMedicine;
  el.targetRow.hidden = !category.isMedicine;
  if (category.isMedicine) {
    renderTargetButtons(type, progress);
  }

  // ── 歷史紀錄（最近 5 筆同類）──
  el.recordHistory.innerHTML = '';
  const logs = await getLogsByType(type, 5);
  if (logs.length) {
    const title = document.createElement('span');
    title.className = 'history__title';
    title.textContent = '最近記過：';
    el.recordHistory.appendChild(title);
    for (const log of logs) {
      const item = document.createElement('span');
      item.className = 'history__item';
      item.textContent = `${formatClock(log.time_stamp)} ${log.itemName}`;
      el.recordHistory.appendChild(item);
    }
  }

  openModal(el.recordModal, trigger);
}

/** 藥局 target 手動微調按鈕 */
function renderTargetButtons(type, progress) {
  el.targetButtons.innerHTML = '';
  const { min, max } = MEDICATION_LIMITS.dailyCount;
  for (let i = min; i <= max; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--step' + (progress.target === i ? ' is-on' : '');
    btn.textContent = `${i} 次`;
    btn.setAttribute('aria-pressed', progress.target === i ? 'true' : 'false');
    btn.addEventListener('click', async () => {
      sfxTap();
      await setManualTarget(type, i);
      const updated = await getTodayProgress(type);
      renderTargetButtons(type, updated);
      el.recordProgress.textContent = `今天已經 ${updated.current_count} / ${updated.target} 次`;
      await renderCategories();
      toast(`已設定今天吃 ${i} 次藥`, 'good');
    });
    el.targetButtons.appendChild(btn);
  }
}

/* ---------------------------------------------------------------------------
   ★ 提交一筆紀錄（含防呆）
   ------------------------------------------------------------------------- */
async function submitRecord(type, itemName, source = 'manual', extra = {}) {
  const name = String(itemName || '').trim();
  if (!name) {
    sfxError();
    toast('請先輸入名稱喔！', 'bad');
    return;
  }

  // ── 防呆檢查 ──
  const info = await checkDuplicate(type);
  if (info.blocked) {
    openDedupeModal(type, name, source, info, extra);
    return;
  }

  // ── 沒有被攔 → 直接寫入 ──
  const result = await commitRecord({
    type, itemName: name, source, ...extra,
  });
  await afterRecord(result);
}

/** 寫入完成後的統一回饋 */
async function afterRecord(result) {
  sfxRecord();
  vibrate(60);
  await renderTopbar();
  await renderCategories();
  // ★ 拿到建築 → 倉庫數量／按鈕狀態要立刻更新（否則按鈕會一直是 disabled）
  await renderBoard();

  const category = getCategory(result.log.type);

  // ★ 茶館紀錄 → 可能解鎖新朋友
  if (result.log.type === 'social' && result.counted) {
    const newFriends = await syncFriends();
    if (newFriends.length) {
      toast(`🎉 ${newFriends.map((f) => f.name).join('、')} 來找你聊天了！`, 'good');
      await renderFriends();
    }
  }
  // ★ 里程碑檢查
  await afterMilestoneCheck();

  if (result.granted && result.building) {
    pendingBuilding = result.building;
    const building = getBuilding(result.building.type, result.building.level);
    el.rewardIcon.textContent = building.emoji;
    el.rewardTitle.textContent = `獲得【${getBuildingName(currentThemeId, result.building.type, result.building.level)}】！`;
    el.rewardText.textContent =
      `太棒了！${category.name}的目標達成，城市又多了一棟建築。\n` +
      `要現在放進城市嗎？還是可以先放進倉庫喔。`;
    sfxReward();
    vibrate([60, 40, 60]);
    openModal(el.rewardModal, null);
    announce(`恭喜！獲得${getBuildingName(currentThemeId, result.building.type, result.building.level)}`);
  } else {
    toast(randomCheer(CHEERS.record), 'good');
    announce(`已記錄 ${result.log.itemName}`);
  }
}

/** 隨機挑一句鼓勵話語 */
function randomCheer(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/* ---------------------------------------------------------------------------
   防呆確認視窗
   ------------------------------------------------------------------------- */
function openDedupeModal(type, itemName, source, info, extra) {
  pendingDedupe = { type, itemName, source, info, extra };
  const copy = buildDedupeCopy(info, info.lastLog.itemName);
  el.dedupeTitle.textContent = copy.title;
  el.dedupeText.textContent = copy.message;
  el.dedupePrimary.textContent = copy.primaryLabel;
  el.dedupeCancel.textContent = copy.cancelLabel;
  openModal(el.dedupeModal, null);
}

/** 防呆：選「新的事件／吃另一種藥」 */
async function onDedupePrimary() {
  const pending = pendingDedupe;
  if (!pending) return;
  closeModal(el.dedupeModal);

  if (pending.info.isMedicine) {
    // 藥局：先讓使用者從藥品清單選藥，或登記新藥
    openMedicationPicker(pending);
    return;
  }

  // 其他類別：寫入，並依規則決定要不要計入當日進度
  //   · 一般類別 → 計入（使用者已明確確認「這是另一件事」）
  //   · 藥局     → 不計入（同一服藥時段，見 §6.2 流程圖）
  const result = await commitRecord({
    type: pending.type,
    itemName: pending.itemName,
    source: pending.source,
    counted: shouldCountAfterDedupe(pending.info),
    isDuplicateGuard: true,
    ...pending.extra,
  });
  await afterRecord(result);
}

/** 防呆：選「不小心按錯了」→ 完全丟棄 */
function onDedupeCancel() {
  pendingDedupe = null;
  closeModal(el.dedupeModal);
  sfxTap();
  toast('好喔，沒有記錄。');
}

/* ---------------------------------------------------------------------------
   藥品清單視窗（「吃另一種藥」）
   ------------------------------------------------------------------------- */
async function openMedicationPicker(pending) {
  const todayKey = localDateKey();
  const { active, ended } = await getMedicationList(todayKey);
  el.medPickList.innerHTML = '';

  if (!active.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '還沒有進行中的藥品，請按下面的按鈕登記一種。';
    el.medPickList.appendChild(empty);
  }

  for (const p of active) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--soft';
    btn.textContent = `${p.itemName}（每天 ${p.dailyCount} 次）`;
    btn.addEventListener('click', async () => {
      sfxTap();
      closeModal(el.medPickModal);
      const result = await commitRecord({
        type: 'medicine',
        itemName: p.itemName,
        source: pending.source,
        counted: false,                 // ★ 同一服藥時段，不重複累加
        isDuplicateGuard: true,
        regimen: { dailyCount: p.dailyCount, courseDays: p.courseDays, startDate: p.startDate },
      });
      await afterRecord(result);
    });
    el.medPickList.appendChild(btn);
  }

  if (ended.length) {
    const note = document.createElement('p');
    note.className = 'empty';
    note.textContent = `已結束療程：${ended.map((p) => p.itemName).join('、')}（歷史紀錄仍保留）`;
    el.medPickList.appendChild(note);
  }

  el.medPickNew.onclick = () => {
    sfxTap();
    closeModal(el.medPickModal);
    openMedicationSetup(pending);
  };

  openModal(el.medPickModal, null);
}

/* ---------------------------------------------------------------------------
   藥品方案設定視窗
   ------------------------------------------------------------------------- */
function openMedicationSetup(pending = null) {
  medDraft = {
    template: 'short',
    dailyCount: MEDICATION_TEMPLATES.short.defaultDailyCount,
    courseDays: MEDICATION_TEMPLATES.short.defaultCourseDays,
    bedtime: false,
    pending,
  };
  el.medSetupName.value = '';
  el.medSetupBedtime.checked = false;
  renderMedSetup();
  openModal(el.medSetupModal, null);
}

/** 依草稿狀態重繪藥品設定視窗 */
function renderMedSetup() {
  const short = medDraft.template === 'short';
  el.medSetupShort.classList.toggle('is-on', short);
  el.medSetupLong.classList.toggle('is-on', !short);
  el.medSetupBedtime.hidden = !short;
  el.medSetupCourseField.hidden = !short;

  // 每日次數按鈕
  el.medSetupDaily.innerHTML = '';
  const maxDaily = short ? MEDICATION_TEMPLATES.short.maxDailyCount : MEDICATION_TEMPLATES.long.maxDailyCount;
  for (let i = 1; i <= maxDaily; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--step' + (medDraft.dailyCount === i ? ' is-on' : '');
    btn.textContent = `${i} 次/日`;
    btn.setAttribute('aria-pressed', medDraft.dailyCount === i ? 'true' : 'false');
    btn.addEventListener('click', () => {
      sfxTap();
      medDraft.dailyCount = i;
      renderMedSetup();
    });
    el.medSetupDaily.appendChild(btn);
  }

  // 療程天數按鈕
  el.medSetupCourse.innerHTML = '';
  if (short) {
    for (let d = 1; d <= MEDICATION_LIMITS.courseDays.max; d++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--step' + (medDraft.courseDays === d ? ' is-on' : '');
      btn.textContent = `${d} 天`;
      btn.setAttribute('aria-pressed', medDraft.courseDays === d ? 'true' : 'false');
      btn.addEventListener('click', () => {
        sfxTap();
        medDraft.courseDays = d;
        renderMedSetup();
      });
      el.medSetupCourse.appendChild(btn);
    }
  }
}

/** 儲存藥品方案 */
async function onMedSetupSave() {
  const name = el.medSetupName.value.trim();
  if (!name) {
    sfxError();
    toast('請先輸入藥品名稱喔！', 'bad');
    el.medSetupName.focus();
    return;
  }
  const short = medDraft.template === 'short';
  const dailyCount = short && medDraft.bedtime
    ? Math.min(MEDICATION_LIMITS.dailyCount.max, medDraft.dailyCount + 1)
    : medDraft.dailyCount;

  await saveRegimen({
    itemName: name,
    dailyCount,
    courseDays: short ? medDraft.courseDays : null,
    startDate: localDateKey(),
  });

  // ★ 重算藥局 target
  await refreshMedicineTarget();

  const pending = medDraft.pending;
  medDraft = null;
  closeModal(el.medSetupModal);
  sfxRecord();
  toast(`已登記「${name}」`, 'good');

  if (pending) {
    // 從「吃另一種藥」進來的 → 直接寫入這筆新藥（不計進度）
    const result = await commitRecord({
      type: 'medicine',
      itemName: name,
      source: pending.source,
      counted: false,
      isDuplicateGuard: true,
      regimen: { dailyCount, courseDays: short ? medDraft?.courseDays ?? null : null },
    });
    await afterRecord(result);
  }

  await renderCategories();
}

/* ---------------------------------------------------------------------------
   事件綁定
   ------------------------------------------------------------------------- */
export function bindEvents() {
  // 防呆視窗
  el.dedupePrimary.addEventListener('click', onDedupePrimary);
  el.dedupeCancel.addEventListener('click', onDedupeCancel);

  // 記錄視窗
  el.recordBtnSave.addEventListener('click', async () => {
    const name = el.recordInput.value.trim();
    if (!name) {
      sfxError();
      toast('請先輸入名稱喔！', 'bad');
      el.recordInput.focus();
      return;
    }
    sfxTap();
    closeModal(el.recordModal);
    await submitRecord(currentType, name, 'manual');
  });
  el.recordBtnNewMed.addEventListener('click', () => {
    sfxTap();
    closeModal(el.recordModal);
    openMedicationSetup(null);
  });

  // 藥品設定
  el.medSetupShort.addEventListener('click', () => {
    sfxTap();
    medDraft.template = 'short';
    medDraft.dailyCount = MEDICATION_TEMPLATES.short.defaultDailyCount;
    medDraft.courseDays = MEDICATION_TEMPLATES.short.defaultCourseDays;
    renderMedSetup();
  });
  el.medSetupLong.addEventListener('click', () => {
    sfxTap();
    medDraft.template = 'long';
    medDraft.dailyCount = MEDICATION_TEMPLATES.long.defaultDailyCount;
    medDraft.courseDays = null;
    renderMedSetup();
  });
  el.medSetupBedtime.addEventListener('change', () => {
    medDraft.bedtime = el.medSetupBedtime.checked;
  });
  el.medSetupSave.addEventListener('click', onMedSetupSave);

  // 獲得建築
  el.rewardBtnOk.addEventListener('click', async () => {
    closeModal(el.rewardModal);
    const item = pendingBuilding;
    pendingBuilding = null;
    await renderBoard();
    await renderTopbar();
    if (item) {
      // 「先放進倉庫」→ 留在倉庫，使用者可稍後從倉庫取出
      toast('已放進倉庫，隨時可以拿出來放喔', 'good');
    }
  });
  el.rewardBtnPlace.addEventListener('click', async () => {
    const item = pendingBuilding;
    closeModal(el.rewardModal);
    pendingBuilding = null;
    if (!item) return;
    await renderBoard();
    await renderTopbar();
    enterPlacingMode(item);
    el.board.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // 音效開關
  el.btnSound.addEventListener('click', async () => {
    const settings = await getSettings();
    const next = !settings.soundOn;
    await updateSettings({ soundOn: next });
    setSoundOn(next);
    el.soundIcon.textContent = next ? '🔊' : '🔇';
    el.btnSound.setAttribute('aria-pressed', next ? 'true' : 'false');
    if (next) sfxTap();
  });

  // 城市（Phase 2）
  el.btnMerge.addEventListener('click', onAutoMerge);
  el.btnWarehouse.addEventListener('click', async () => {
    sfxTap();
    await renderWarehouseList();
    openModal(el.warehouseModal, null);
  });
  el.btnCollection.addEventListener('click', async () => {
    sfxTap();
    await renderCollection();
    openModal(el.collectionModal, null);
  });
  el.btnTheme.addEventListener('click', async () => {
    sfxTap();
    await openThemeGallery();
  });

  // 建築詳情
  el.btnDemolish.addEventListener('click', onDemolish);
  el.btnRetire.addEventListener('click', onRetire);

  // 通用確認
  el.confirmOk.addEventListener('click', async () => {
    const action = confirmAction;
    confirmAction = null;
    closeModal(el.confirmModal);
    if (action) await action();
  });
  el.confirmCancel.addEventListener('click', () => {
    confirmAction = null;
    closeModal(el.confirmModal);
    sfxTap();
  });

  // 背景點擊關閉（只對「一般」Modal；防呆視窗不允許背景關閉＝等同「按錯了」）
  for (const modal of [
    el.recordModal, el.medPickModal, el.medSetupModal, el.rewardModal,
    el.buildingModal, el.themeModal, el.collectionModal, el.warehouseModal,
  ]) {
    const backdrop = modal.querySelector('.modal__backdrop');
    if (backdrop) backdrop.addEventListener('click', () => closeModal(modal));
  }

  // 標題列的 ✕ 關閉鈕（data-close="modal-id"）
  for (const btn of document.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => {
      const target = $(btn.dataset.close);
      if (target) closeModal(target);
    });
  }

  // Esc 關閉
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!el.dedupeModal.hidden) { onDedupeCancel(); return; }
    if (!el.confirmModal.hidden) {
      confirmAction = null;
      closeModal(el.confirmModal);
      return;
    }
    if (!el.medPickModal.hidden) { closeModal(el.medPickModal); return; }
    if (!el.medSetupModal.hidden) { closeModal(el.medSetupModal); return; }
    if (!el.rewardModal.hidden) { closeModal(el.rewardModal); return; }
    if (!el.buildingModal.hidden) { closeModal(el.buildingModal); return; }
    if (!el.themeModal.hidden) { closeModal(el.themeModal); return; }
    if (!el.collectionModal.hidden) { closeModal(el.collectionModal); return; }
    if (!el.warehouseModal.hidden) { closeModal(el.warehouseModal); return; }
    if (!el.recordModal.hidden) { closeModal(el.recordModal); return; }
  });

  // 回到前景時重算（跨日 / 療程到期）
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    const info = await ensureToday();
    if (info.rolledOver) {
      toast('新的一天開始囉！今天的進度重新計算～', 'good');
    }
    await renderAll();
  });

  // 視窗尺寸改變 → 頂列高度可能改變 → 重算 Toast 位置
  window.addEventListener('resize', () => {
    syncTopbarHeight();
  });
}

/* ---------------------------------------------------------------------------
   ★ Phase 2：城市棋盤
   ------------------------------------------------------------------------- */

/** 目前使用的主題（記憶在模組層，切換時即時更新） */
let currentThemeId = 'kinmen';
/** 目前放置模式要放的建築（warehouse 的某一筆） */
let placingItem = null;
/** 建築詳情視窗目前操作的格子 */
let detailCell = null;
/** 通用確認視窗的動作 */
let confirmAction = null;
/** 朋友對話氣泡的計時器 */
let friendTalkTimer = null;

/**
 * 建立一顆棋盤格。
 * @param {object|null} cell 棋盤資料（null = 空地）
 * @param {number} index 索引
 */
function buildCell(cell, index) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'cell';
  node.setAttribute('role', 'gridcell');

  if (!cell) {
    node.classList.add('cell--empty');
    node.dataset.index = String(index);
    const plus = document.createElement('span');
    plus.className = 'cell__plus';
    plus.textContent = '＋';
    node.appendChild(plus);
    node.setAttribute('aria-label', `空格（第 ${Math.floor(index / 5) + 1} 排 第 ${(index % 5) + 1} 格）`);
    node.addEventListener('click', () => onEmptyCellClick(index));
    return node;
  }

  const category = getCategory(cell.type);
  const name = getBuildingName(currentThemeId, cell.type, cell.level);

  node.dataset.row = String(cell.row);
  node.dataset.col = String(cell.col);

  const emoji = document.createElement('span');
  emoji.className = 'cell__emoji';
  emoji.textContent = getBuilding(cell.type, cell.level).emoji;
  node.appendChild(emoji);

  const img = document.createElement('img');
  img.className = 'cell__img';
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;
  img.src = getBuildingImagePath(currentThemeId, cell.type, cell.level);
  img.addEventListener('load', () => { emoji.style.display = 'none'; });
  img.addEventListener('error', () => { img.remove(); emoji.style.display = ''; });
  node.appendChild(img);

  const lv = document.createElement('span');
  lv.className = 'cell__lv';
  lv.textContent = `Lv.${cell.level}`;
  node.appendChild(lv);

  node.setAttribute('aria-label', `${name}，${category.name} Lv.${cell.level}。點一下查看`);
  node.addEventListener('click', () => onBuildingClick(cell));
  return node;
}

/**
 * 渲染棋盤。
 */
async function renderBoard() {
  const board = await getBoard();
  el.board.innerHTML = '';
  for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
    el.board.appendChild(buildCell(board[i], i));
  }

  const stats = boardStats(board);
  const candidates = findMergeCandidates(board);
  el.cityMeta.textContent =
    `已蓋 ${stats.filled} / ${stats.total} 棟` +
    (candidates.length ? `　·　可合併 ${candidates.length} 組` : '');

  // 合併按鈕：沒有可合併時變成提醒
  el.btnMerge.textContent = candidates.length
    ? `🤝 自動合併（${candidates.length} 組）`
    : '🤝 自動合併';
  el.btnMerge.classList.toggle('btn--primary', candidates.length > 0);
  el.btnMerge.classList.toggle('btn--soft', candidates.length === 0);

  // 倉庫數量
  const pending = await getPendingWarehouse();
  el.btnWarehouse.textContent = `📦 倉庫 (${pending.length})`;
  el.btnWarehouse.disabled = pending.length === 0;

  const collection = await getCollection();
  el.btnCollection.textContent = `🏆 收藏 (${collection.length})`;
}

/** 點擊空地 */
function onEmptyCellClick(index) {
  if (!placingItem) {
    toast('這裡還沒有建築喔～先記錄一下生活小事吧！');
    return;
  }
  const row = Math.floor(index / BOARD_SIZE);
  const col = index % BOARD_SIZE;
  doPlace(row, col);
}

/** 執行放置 */
async function doPlace(row, col) {
  const result = await placeBuilding(row, col, placingItem.type, placingItem.level);
  if (!result.ok) {
    sfxError();
    toast(result.reason === 'occupied' ? '這裡已經有建築囉，請選一個空格！' : '這個位置放不下喔');
    return;
  }
  // 從倉庫扣除
  await markWarehousePlaced(placingItem.id);

  sfxReward();
  vibrate(60);
  announce(`已放置 ${getBuildingName(currentThemeId, placingItem.type, placingItem.level)}`);
  toast('放好了！城市又長大一點～', 'good');

  placingItem = null;
  exitPlacingMode();
  await renderBoard();
  await renderTopbar();
}

/** 進入放置模式 */
function enterPlacingMode(item) {
  placingItem = item;
  el.board.classList.add('is-placing');
  el.cityBanner.hidden = false;
  el.cityBanner.innerHTML = '';

  const text = document.createElement('span');
  text.textContent = `請點一個空格，放置【${getBuildingName(currentThemeId, item.type, item.level)}】`;
  const cancel = document.createElement('button');
  cancel.className = 'btn';
  cancel.type = 'button';
  cancel.textContent = '✕ 取消';
  cancel.addEventListener('click', () => {
    placingItem = null;
    exitPlacingMode();
  });
  el.cityBanner.append(text, cancel);
}

/** 離開放置模式 */
function exitPlacingMode() {
  placingItem = null;
  el.board.classList.remove('is-placing');
  el.cityBanner.hidden = true;
  el.cityBanner.innerHTML = '';
}

/** 點擊棋盤上的建築 → 開啟放大詳情 */
function onBuildingClick(cell) {
  // ★ 放置模式下點到已佔用的格子 → 提示就好，不要開詳情視窗
  if (placingItem) {
    sfxError();
    toast('這裡已經有建築囉，請選一個空格！', 'bad');
    return;
  }
  detailCell = { row: cell.row, col: cell.col };
  const category = getCategory(cell.type);
  const name = getBuildingName(currentThemeId, cell.type, cell.level);
  const theme = getTheme(currentThemeId);

  el.buildingName.textContent = name;
  el.buildingLevel.textContent = `Lv.${cell.level}`;
  el.buildingType.textContent = `${category.emoji} ${category.name}`;
  el.buildingTheme.textContent = `🎨 ${theme.name}`;

  el.buildingEmoji.textContent = getBuilding(cell.type, cell.level).emoji;
  el.buildingImg.alt = `${name}（${theme.name}）`;
  el.buildingImg.src = getBuildingImagePath(currentThemeId, cell.type, cell.level);
  el.buildingImg.onload = () => { el.buildingEmoji.style.display = 'none'; };
  el.buildingImg.onerror = () => { el.buildingImg.style.display = 'none'; el.buildingEmoji.style.display = ''; };

  // 退休只有 Lv.4 可以
  el.btnRetire.hidden = cell.level !== 4;

  openModal(el.buildingModal, null);
}

/** 通用大字體確認視窗 */
function openConfirm({ title, text, okLabel = '✅ 確定', cancelLabel = '❌ 取消', onOk }) {
  el.confirmTitle.textContent = title;
  el.confirmText.textContent = text;
  el.confirmOk.textContent = okLabel;
  el.confirmCancel.textContent = cancelLabel;
  confirmAction = onOk;
  openModal(el.confirmModal, null);
}

/** 拆除 */
function onDemolish() {
  if (!detailCell) return;
  const { row, col } = detailCell;
  const cell = el.board.querySelector(`[data-row="${row}"][data-col="${col}"]`);
  const name = cell ? cell.getAttribute('aria-label') : '這棟建築';
  closeModal(el.buildingModal);
  openConfirm({
    title: '確定要拆除嗎？',
    text: `確定要拆除【${name}】嗎？\n拆除後就沒有了，也不會退還金幣喔。`,
    okLabel: '🧹 確定拆除',
    cancelLabel: '❌ 不要拆',
    onOk: async () => {
      const r = await demolish(row, col);
      if (r.ok) {
        sfxError();
        toast('已經拆掉了', 'good');
        announce(`已拆除 ${getBuildingName(currentThemeId, r.cell.type, r.cell.level)}`);
      }
      await renderBoard();
      await renderTopbar();
    },
  });
}

/** 退休（Lv.4 → 永久收藏） */
function onRetire() {
  if (!detailCell) return;
  const { row, col } = detailCell;
  const node = el.board.querySelector(`[data-row="${row}"][data-col="${col}"]`);
  const name = node ? node.getAttribute('aria-label') : '這棟建築';
  closeModal(el.buildingModal);
  openConfirm({
    title: '確定要退休嗎？',
    text: `確定要退休【${name}】嗎？\n退休後會得到 500 金幣，\n這棟建築會永久收藏起來喔。`,
    okLabel: '💰 確定退休',
    cancelLabel: '❌ 先不要',
    onOk: async () => {
      const r = await retire(row, col);
      if (r.ok) {
        sfxReward();
        toast(`退休成功！得到 ${r.coins} 金幣`, 'good');
        announce(`已退休，得到 ${r.coins} 金幣`);
        await afterMilestoneCheck();
      } else {
        sfxError();
        toast('只有最高等級的建築才能退休喔');
      }
      await renderBoard();
      await renderTopbar();
    },
  });
}

/** ★ 自動合併 */
async function onAutoMerge() {
  const board = await getBoard();
  const candidates = findMergeCandidates(board);
  if (!candidates.length) {
    sfxError();
    toast('現在沒有可以合併的建築喔');
    return;
  }

  // 先做一次視覺提示
  for (const c of candidates.slice(0, 4)) {
    const node = el.board.querySelector(`[data-row="${c.a.row}"][data-col="${c.a.col}"]`);
    if (node) node.classList.add('is-merging');
  }
  await new Promise((r) => setTimeout(r, 380));

  const result = await autoMerge();
  el.board.querySelectorAll('.is-merging').forEach((n) => n.classList.remove('is-merging'));

  if (result.merged > 0) {
    sfxMerge();
    vibrate([60, 40, 60]);
    const last = result.steps[result.steps.length - 1];
    announce(`合併了 ${result.merged} 次，得到 ${result.coins} 金幣`);
    toast(`合併 ${result.merged} 次！得到 ${result.coins} 金幣`, 'good');
    if (last) {
      const node = el.board.querySelector(`[data-row="${last.row}"][data-col="${last.col}"]`);
      if (node) node.classList.add('is-new');
    }
    await afterMilestoneCheck();
  } else {
    sfxError();
    toast('合併失敗了，再試一次看看');
  }

  await renderBoard();
  await renderTopbar();
}

/* ---------------------------------------------------------------------------
   ★ 主題館
   ------------------------------------------------------------------------- */
async function openThemeGallery() {
  const state = await getThemeState();
  currentThemeId = state.activeId;
  const profile = await getProfile();

  el.themeCoins.innerHTML = '';
  const coinsLine = document.createElement('span');
  coinsLine.className = 'theme__coins-line';
  coinsLine.textContent = `🪙 可花費：${profile.coins}`;
  const totalLine = document.createElement('span');
  totalLine.className = 'theme__coins-line theme__coins-line--total';
  totalLine.textContent = `🏅 累計：${profile.totalCoins}（成就依此計算）`;
  el.themeCoins.append(coinsLine, totalLine);
  el.themeList.innerHTML = '';

  for (const theme of state.list) {
    const unlocked = state.unlocked.includes(theme.id);
    const active = theme.id === state.activeId;

    const card = document.createElement('div');
    card.className = 'theme-card' + (active ? ' is-active' : '');

    const head = document.createElement('div');
    head.className = 'theme-card__head';
    const name = document.createElement('span');
    name.className = 'theme-card__name';
    name.textContent = theme.name;
    head.appendChild(name);
    if (active) {
      const badge = document.createElement('span');
      badge.className = 'theme-card__badge';
      badge.textContent = '✅ 使用中';
      head.appendChild(badge);
    }
    card.appendChild(head);

    const desc = document.createElement('p');
    desc.className = 'theme-card__desc';
    desc.textContent = theme.description;
    card.appendChild(desc);

    // 預覽（代表建築）
    const preview = document.createElement('div');
    preview.className = 'theme-card__preview';
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    img.src = getBuildingImagePath(theme.id, 'social', 2);
    const pname = document.createElement('span');
    pname.textContent = getBuildingName(theme.id, 'social', 2);
    preview.append(img, pname);
    card.appendChild(preview);

    const actions = document.createElement('div');
    actions.className = 'theme-card__actions';

    if (unlocked) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--primary';
      btn.textContent = active ? '✅ 目前使用中' : '🔄 切換成這個主題';
      btn.disabled = active;
      btn.addEventListener('click', async () => {
        sfxTap();
        const r = await switchTheme(theme.id);
        if (r.ok) {
          currentThemeId = theme.id;
          await applyThemeToAll();
          toast(`已切換成「${theme.name}」`, 'good');
          announce(`已切換主題：${theme.name}`);
          closeModal(el.themeModal);
        }
      });
      actions.appendChild(btn);
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--good';
      btn.textContent = `🛒 購買（🪙 ${theme.cost}）`;
      btn.addEventListener('click', () => onBuyTheme(theme));
      actions.appendChild(btn);
    }
    card.appendChild(actions);
    el.themeList.appendChild(card);
  }

  openModal(el.themeModal, null);
}

/** ★ 購買主題（大字體防誤觸確認） */
async function onBuyTheme(theme) {
  const profile = await getProfile();
  const after = profile.coins - theme.cost;
  openConfirm({
    title: `確定要購買【${theme.name}】嗎？`,
    text:
      `這個主題要 ${theme.cost} 金幣。\n` +
      `目前金幣：🪙 ${profile.coins}\n` +
      `購買後：🪙 ${after}\n\n` +
      `買了之後就永久擁有了，\n隨時可以切換回來，不會消失喔。`,
    okLabel: '✅ 確定購買',
    cancelLabel: '❌ 不用了',
    onOk: async () => {
      const r = await buyTheme(theme.id);
      if (!r.ok) {
        sfxError();
        toast(r.reason === 'not-enough' ? '金幣不夠囉，再記錄幾次就有了！' : '購買失敗');
        return;
      }
      sfxMilestone();
      // ★ 買了就立刻啟用（而且要「持久化」到 meta['activeTheme']，
      //   否則重整後主題會跳回去，等於白花錢）
      await switchTheme(theme.id);
      currentThemeId = theme.id;
      await applyThemeToAll();
      toast(`買到了「${theme.name}」，已經幫您換上囉！`, 'good');
      announce(`已購買並切換主題 ${theme.name}`);
      await afterMilestoneCheck();
      await renderTopbar();
      await openThemeGallery();
    },
  });
}

/** ★ 套用主題到所有畫面（即時反映，不重整頁面） */
async function applyThemeToAll() {
  const theme = getTheme(currentThemeId);
  applyBoardPalette(el.board, theme);
  await renderBoard();
  await renderWarehouseList();
  await renderCollection();
  await renderFriends();
}

/* ---------------------------------------------------------------------------
   ★ 收藏圖鑑 / 倉庫
   ------------------------------------------------------------------------- */
async function renderCollection() {
  const items = await getCollection();
  el.collectionList.innerHTML = '';
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '還沒有收藏。把最高等級的建築「退休」就會永久收藏起來喔！';
    el.collectionList.appendChild(empty);
    return;
  }
  for (const item of items) {
    el.collectionList.appendChild(buildCollectCell(item, true));
  }
}

async function renderWarehouseList() {
  const items = await getPendingWarehouse();
  el.warehouseList.innerHTML = '';
  el.warehouseHint.hidden = items.length > 0;
  for (const item of items) {
    el.warehouseList.appendChild(buildCollectCell(item, false));
  }
}

/** 倉庫／收藏的建築卡片 */
function buildCollectCell(item, isCollection) {
  const cell = document.createElement('button');
  cell.type = 'button';
  cell.className = 'collect-cell';
  const name = getBuildingName(currentThemeId, item.type, item.level);

  const emoji = document.createElement('span');
  emoji.className = 'cell__emoji';
  emoji.textContent = getBuilding(item.type, item.level).emoji;
  cell.appendChild(emoji);

  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.draggable = false;
  img.src = getBuildingImagePath(currentThemeId, item.type, item.level);
  img.addEventListener('load', () => { emoji.style.display = 'none'; });
  img.addEventListener('error', () => { img.remove(); emoji.style.display = ''; });
  cell.appendChild(img);

  const label = document.createElement('span');
  label.className = 'collect-cell__name';
  label.textContent = name;
  cell.appendChild(label);

  const lv = document.createElement('span');
  lv.className = 'collect-cell__lv';
  lv.textContent = isCollection ? `Lv.${item.level}　已永久收藏` : `Lv.${item.level}　待放置`;
  cell.appendChild(lv);

  cell.setAttribute('aria-label', isCollection ? `${name}，已永久收藏` : `${name}，點一下放進城市`);

  if (!isCollection) {
    cell.addEventListener('click', () => {
      sfxTap();
      closeModal(el.warehouseModal);
      enterPlacingMode(item);
      el.board.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  } else {
    cell.addEventListener('click', () => {
      sfxTap();
      toast(`${name}（${getTheme(currentThemeId).name}）`);
    });
  }
  return cell;
}

/* ---------------------------------------------------------------------------
   ★ 朋友 NPC
   ------------------------------------------------------------------------- */
async function renderFriends() {
  const friends = await getFriends();
  el.friends.innerHTML = '';
  const socialLogs = await getLogsByType('social', 999);
  const socialCount = socialLogs.length;

  const unlocked = friends
    .filter((f) => Number(f.unlocked) === 1 || f.unlocked === true)
    .sort((a, b) => (a.unlockAtSocialCount || 0) - (b.unlockAtSocialCount || 0));

  if (!unlocked.length) {
    const hint = document.createElement('span');
    hint.className = 'quick__hint';
    hint.textContent = `多跟朋友聯絡（${socialCount} 次），就會有朋友來找你聊天喔～`;
    el.friends.appendChild(hint);
    return;
  }

  for (const f of unlocked) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'friend';
    btn.setAttribute('aria-label', `跟${f.name}說話`);

    const avatar = document.createElement('span');
    avatar.className = 'friend__avatar';
    avatar.textContent = f.avatar;
    const label = document.createElement('span');
    label.className = 'friend__name';
    label.textContent = f.name;
    btn.append(avatar, label);

    btn.addEventListener('click', () => onFriendTalk(f));
    el.friends.appendChild(btn);
  }
}

/** 點擊朋友 → 說話 */
function onFriendTalk(friend) {
  sfxTap();
  const greetings = Array.isArray(friend.greetings) && friend.greetings.length
    ? friend.greetings
    : ['你好呀～'];
  const text = greetings[Math.floor(Math.random() * greetings.length)];

  el.friendTalk.textContent = `${friend.avatar} ${friend.name}：${text}`;
  el.friendTalk.hidden = false;
  clearTimeout(friendTalkTimer);
  friendTalkTimer = setTimeout(() => { el.friendTalk.hidden = true; }, 3200);

  // 互動計數
  const next = {
    ...friend,
    unlocked: 1,
    interactCount: (Number(friend.interactCount) || 0) + 1,
    lastInteractAt: Date.now(),
  };
  putFriend(next).then(() => renderFriends()).catch(() => {});
  announce(`${friend.name}說：${text}`);
}

/* ---------------------------------------------------------------------------
   里程碑檢查 + 稱號
   ------------------------------------------------------------------------- */
async function afterMilestoneCheck() {
  const result = await checkMilestones();
  if (result.newly.length) {
    sfxMilestone();
    const m = result.newly[result.newly.length - 1];
    toast(`🎉 解鎖「${m.name}」！`, 'good');
    announce(`解鎖 ${m.name}`);
  }
  await renderCityTitle();
}

/** 顯示城市稱號 */
async function renderCityTitle() {
  const title = await getCurrentTitle();
  if (title) {
    el.cityTitle.textContent = `🏅 ${title.name}`;
    el.cityTitle.hidden = false;
  } else {
    el.cityTitle.hidden = true;
    el.cityTitle.textContent = '';
  }
  syncTopbarHeight();
}

/* ---------------------------------------------------------------------------
   對外 API
   ------------------------------------------------------------------------- */
export async function renderAll() {
  await renderTopbar();
  await renderCategories();
  await renderBoard();
  await renderCityTitle();
  await renderFriends();
}

/**
 * 啟動流程（main.js 呼叫）。
 */
export async function init() {
  el.bootText.textContent = '正在整理今天的紀錄…';

  const settings = await getSettings();
  setSoundOn(settings.soundOn !== false);
  el.soundIcon.textContent = settings.soundOn === false ? '🔇' : '🔊';
  el.btnSound.setAttribute('aria-pressed', settings.soundOn === false ? 'false' : 'true');

  // ★ 主題狀態
  const themeState = await getThemeState();
  currentThemeId = themeState.activeId;

  // ★ 朋友 NPC：初始化 + 依累積茶館紀錄解鎖
  await seedFriends();
  const newFriends = await syncFriends();

  const info = await ensureToday();
  if (info.expiredCourses.length) {
    toast(`「${info.expiredCourses.map((c) => c.itemName).join('、')}」的療程結束囉`, 'good');
  }
  if (newFriends.length) {
    toast(`🎉 ${newFriends.map((f) => f.name).join('、')} 來找你聊天了！`, 'good');
  }

  bindEvents();
  await renderAll();

  // ★ 主題配色（棋盤底色）
  applyBoardPalette(el.board, getTheme(currentThemeId));

  // ★ 里程碑檢查（啟動時補一次）
  await afterMilestoneCheck();

  el.boot.classList.add('is-hidden');
}
