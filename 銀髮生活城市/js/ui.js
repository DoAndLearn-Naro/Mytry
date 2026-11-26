/**
 * ui.js — 渲染層（Phase 1）
 * ---------------------------------------------------------------------------
 * 只負責畫面：渲染按鈕 / 進度 / 快捷列 / Modal / Toast / announce。
 * ★ 不直接碰資料庫，一律呼叫 storage / buffer / presets / dedupe。
 * ========================================================================= */

import { CATEGORIES, getCategory, getBuilding, CHEERS, MEDICATION_TEMPLATES, MEDICATION_LIMITS } from './config.js';
import { formatHeaderDate, formatClock, localDateKey } from './date.js';
import {
  getProfile, getSettings, updateSettings, getPendingWarehouse, getLogsByType,
} from './storage.js';
import {
  getTodayProgress, ensureToday, commitRecord, refreshMedicineTarget, setManualTarget,
} from './buffer.js';
import { checkDuplicate, buildDedupeCopy, shouldCountAfterDedupe } from './dedupe.js';
import { getTopPresets, getMedicationList, saveRegimen } from './presets.js';
import {
  sfxTap, sfxRecord, sfxReward, sfxError, vibrate, setSoundOn,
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

  toast: $('toast'),
  live: $('live-region'),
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

  const category = getCategory(result.log.type);
  if (result.granted && result.building) {
    pendingBuilding = result.building;
    const building = getBuilding(result.building.type, result.building.level);
    el.rewardIcon.textContent = building.emoji;
    el.rewardTitle.textContent = `獲得【${building.displayName}】！`;
    el.rewardText.textContent =
      `太棒了！${category.name}的目標達成，城市又多了一棟建築。\n` +
      `（Phase 1 先放進倉庫，Phase 2 就能放進城市囉）`;
    sfxReward();
    vibrate([60, 40, 60]);
    openModal(el.rewardModal, null);
    announce(`恭喜！獲得${building.displayName}`);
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
  el.rewardBtnOk.addEventListener('click', () => {
    closeModal(el.rewardModal);
    pendingBuilding = null;
    renderTopbar();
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

  // 背景點擊關閉（只對「一般」Modal；防呆視窗不允許背景關閉＝等同「按錯了」）
  for (const modal of [el.recordModal, el.medPickModal, el.medSetupModal, el.rewardModal]) {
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
    if (!el.medPickModal.hidden) { closeModal(el.medPickModal); return; }
    if (!el.medSetupModal.hidden) { closeModal(el.medSetupModal); return; }
    if (!el.rewardModal.hidden) { closeModal(el.rewardModal); return; }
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
}

/* ---------------------------------------------------------------------------
   對外 API
   ------------------------------------------------------------------------- */
export async function renderAll() {
  await renderTopbar();
  await renderCategories();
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

  const info = await ensureToday();
  if (info.expiredCourses.length) {
    toast(`「${info.expiredCourses.map((c) => c.itemName).join('、')}」的療程結束囉`, 'good');
  }

  bindEvents();
  await renderAll();

  el.boot.classList.add('is-hidden');
}
