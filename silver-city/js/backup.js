/**
 * backup.js — JSON 備份匯出與還原（Phase 3 下半）
 * ---------------------------------------------------------------------------
 * 【流程】匯出：storage.exportAll() → 8 個 store 打包成 JSON（含 schemaVersion
 *   與本地日期）→ 下載 `silver-city-backup-YYYYMMDD.json`。
 *   匯入：讀檔 → **先驗證**（JSON 結構 / format / schemaVersion / 8 個 store）
 *   → 驗證不過：**只提示，絕不改動既有資料** → 驗證通過：大字體二次確認
 *   → storage.importAll（單一交易覆蓋）→ 通知畫面重繪。
 * 【零相依】純原生 Blob + URL.createObjectURL，零根路徑資源引用。
 * ========================================================================= */

import { APP } from './config.js';
import { localDateKey } from './date.js';
import { STORE_ORDER, exportAll, importAll } from './storage.js';

/** 由 ui.js 注入的依賴（showToast / confirm / onRestored …） */
let ctxApi = null;
/** 備份頁面 Modal */
let backupModal = null;

/** 初始化（由 ui.js 接線呼叫） */
export function initBackup(ctx = {}) {
  ctxApi = ctx;
  return { exportBackup, importBackupFile, validateBackup };
}

/** toast（優先用注入的） */
function toast(message, kind = '') {
  if (typeof ctxApi?.showToast === 'function') { ctxApi.showToast(message, kind); return; }
  const node = document.getElementById('toast');
  if (!node) return;
  node.textContent = message;
  node.className = 'toast' + (kind ? ` is-${kind}` : '');
  node.hidden = false;
}

/** 資料存取層（可由 ctx.storage 覆寫） */
function store() {
  return ctxApi?.storage || { exportAll, importAll };
}

/** 備份檔名：`silver-city-backup-YYYYMMDD.json` */
export function backupFilename(dateKey = localDateKey()) {
  return `silver-city-backup-${String(dateKey).replace(/-/g, '')}.json`;
}

/** 產生備份內容（8 個 store + schemaVersion + 本地日期） */
export async function buildBackup() {
  const data = await store().exportAll();
  return {
    ...data,
    dateKey: localDateKey(),
    schemaVersion: data.schemaVersion ?? APP.schemaVersion,
    format: data.format ?? APP.exportFormat,
  };
}

/** 觸發瀏覽器下載（純前端） */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 一鍵匯出（下載 .json 備份檔） */
export async function exportBackup() {
  try {
    const payload = await buildBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)],
      { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, backupFilename(payload.dateKey));
    toast('備份檔已經下載好了！', 'good');
    return payload;
  } catch (err) {
    toast('備份失敗了，請再試一次', 'bad');
    return null;
  }
}

/**
 * ★ 驗證備份檔（**在任何寫入之前**）。
 * @param {object} data 解析後的 JSON
 * @returns {{ok:boolean, error:string}}
 */
export function validateBackup(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: '這不是有效的備份檔案喔。' };
  }
  if (data.format !== APP.exportFormat) {
    return { ok: false, error: '這不是「銀髮生活城市」的備份檔案。' };
  }
  if (!Number.isFinite(Number(data.schemaVersion))) {
    return { ok: false, error: '備份檔缺少版本資訊，無法還原。' };
  }
  if (Number(data.schemaVersion) > Number(APP.schemaVersion)) {
    return { ok: false, error: '這個備份檔是新版建立的，請先更新 App 再還原。' };
  }
  if (!data.stores || typeof data.stores !== 'object' || Array.isArray(data.stores)) {
    return { ok: false, error: '備份檔內容不完整（缺少 stores）。' };
  }
  for (const name of STORE_ORDER) {
    if (!Array.isArray(data.stores[name])) {
      return { ok: false, error: `備份檔內容不完整（缺少 ${name} 資料）。` };
    }
  }
  return { ok: true, error: '' };
}

/** ★ 覆蓋寫入（單一交易）＋ 通知畫面重繪 */
export async function applyBackup(data) {
  await store().importAll(data, 'replace');
  if (typeof ctxApi?.onRestored === 'function') await ctxApi.onRestored();
  return true;
}

/** 大字體二次確認 → 使用者是否確定還原 */
function confirmOverwrite() {
  return new Promise((resolve) => {
    const confirm = ctxApi?.confirm;
    if (typeof confirm !== 'function') { resolve(true); return; }
    confirm({
      title: '確定要還原嗎？',
      text: '匯入會覆蓋目前所有紀錄與城市，確定要還原嗎？',
      okLabel: '✅ 確定還原',
      cancelLabel: '❌ 先不要',
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
}

/**
 * 讀取備份檔 → 驗證 → 二次確認 → 還原。
 * ★ 驗證失敗時**絕不動到既有資料**。
 * @param {File|Blob} file 使用者選的 .json 檔
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
export async function importBackupFile(file) {
  if (!file) { toast('沒有選到檔案喔。', 'bad'); return { ok: false, error: 'no-file' }; }
  let raw = '';
  try {
    raw = await file.text();
  } catch (err) {
    toast('檔案讀取失敗了，請再試一次', 'bad');
    return { ok: false, error: 'read-failed' };
  }
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    toast('檔案格式不正確，資料完全沒有變動喔。', 'bad');
    return { ok: false, error: 'bad-json' };
  }
  const check = validateBackup(data);
  if (!check.ok) {
    toast(`${check.error}（資料完全沒有變動）`, 'bad');
    return { ok: false, error: check.error };
  }
  const yes = await confirmOverwrite();
  if (!yes) {
    toast('好喔，沒有變動任何資料。', 'good');
    return { ok: false, error: 'cancelled' };
  }
  try {
    await applyBackup(data);
    toast('資料已經還原好了！', 'good');
    return { ok: true };
  } catch (err) {
    toast('還原失敗了，請再試一次。', 'bad');
    return { ok: false, error: 'apply-failed' };
  }
}

/* ---------------------------------------------------------------------------
   備份頁面 Modal（兩個大按鈕：匯出 / 還原）
   ------------------------------------------------------------------------- */
/** 關閉備份頁面 */
function closeBackupPage() {
  if (!backupModal) return;
  backupModal.hidden = true;
  if (!document.querySelector('.modal:not([hidden])')) document.body.style.overflow = '';
}

/** 開啟「💾 資料備份」頁面 */
export function openBackupPage() {
  if (!backupModal) {
    backupModal = document.createElement('div');
    backupModal.className = 'modal';
    backupModal.id = 'backup-modal';
    backupModal.setAttribute('role', 'dialog');
    backupModal.setAttribute('aria-modal', 'true');
    backupModal.setAttribute('aria-labelledby', 'backup-title');
    backupModal.hidden = true;
    backupModal.innerHTML = `
      <div class="modal__backdrop"></div>
      <div class="modal__panel">
        <header class="modal__head">
          <h2 class="modal__title" id="backup-title">💾 資料備份</h2>
          <button class="modal__close" type="button" id="backup-close"
                  aria-label="關閉資料備份">✕</button>
        </header>
        <div class="modal__body">
          <p class="empty">把整座城市與所有紀錄存成一個檔案，可以放在手機裡或傳給家人。</p>
          <input type="file" id="backup-file" accept="application/json,.json" hidden />
        </div>
        <footer class="modal__foot">
          <button class="btn btn--primary btn--block" id="backup-export" type="button">
            ⬇️ 匯出備份檔
          </button>
          <button class="btn btn--soft btn--block" id="backup-import" type="button">
            ⬆️ 還原備份檔
          </button>
        </footer>
      </div>`;
    document.body.appendChild(backupModal);
    const q = (id) => backupModal.querySelector(`#${id}`);
    q('backup-close').addEventListener('click', closeBackupPage);
    q('backup-export').addEventListener('click', () => { exportBackup(); });
    q('backup-import').addEventListener('click', () => q('backup-file').click());
    q('backup-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) importBackupFile(file);
    });
    backupModal.querySelector('.modal__backdrop').addEventListener('click', closeBackupPage);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backupModal && !backupModal.hidden) {
        e.stopPropagation();
        closeBackupPage();
      }
    }, true);
  }
  backupModal.hidden = false;
  backupModal.style.zIndex = '55';   // ★ 低於 ui.js 的 Modal（60+）→ 確認視窗會疊在上面
  document.body.style.overflow = 'hidden';
  backupModal.querySelector('#backup-export').focus({ preventScroll: true });
}
