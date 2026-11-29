/**
 * main.js — 啟動流程
 * ---------------------------------------------------------------------------
 * 銀髮生活城市：純本地、離線優先、零建置。
 * 啟動順序：
 *   1. 開啟 IndexedDB（storage.js 內部處理升級）
 *   2. 請求持久化儲存權限
 *   3. 跨日重置 + 藥品療程到期檢查
 *   4. 渲染畫面、綁定事件
 *   5. 註冊 Service Worker（離線可用）
 * ========================================================================= */

import { init, renderAll } from './ui.js';
import { getDB, requestPersistence } from './storage.js';

async function boot() {
  try {
    await getDB();
  } catch (err) {
    console.error('[silver-city] 資料庫開啟失敗：', err);
    const bootText = document.getElementById('boot-text');
    if (bootText) {
      bootText.textContent = '資料庫開不起來，請重新整理看看。';
    }
    return;
  }

  // 請求持久化（避免瀏覽器空間不足時自動清除資料）
  requestPersistence().catch(() => {});

  try {
    await init();
  } catch (err) {
    console.error('[silver-city] 啟動失敗：', err);
    const bootText = document.getElementById('boot-text');
    if (bootText) bootText.textContent = '啟動時出了點問題，請重新整理。';
    return;
  }

  // 回到前景時重新檢查跨日（ui.js 內也有 visibilitychange 處理，這裡是備援）
  window.addEventListener('focus', () => {
    renderAll().catch(() => {});
  });
}

/* -------------------------------------------------------------------------
   Service Worker（離線快取）
   ------------------------------------------------------------------------- */
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (!location.protocol.startsWith('http')) return;   // file:// 不能註冊
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('[silver-city] Service Worker 註冊失敗：', err);
    });
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

registerSW();
