/**
 * friends.js — 朋友 NPC 的初始化與解鎖
 * ---------------------------------------------------------------------------
 * 規則（DATA_SCHEMA.md §6）：
 *   · 朋友資料存在 `friends` store（★ `unlocked` 用 0/1，boolean 不能當 IDB key）
 *   · 解鎖依據是**累積**（跨日累加）的 `social`（茶館）紀錄筆數
 *   · 首次啟動時把 config.FRIENDS 的六位朋友寫進 store
 * ========================================================================= */

import { FRIENDS } from './config.js';
import { getFriends, putFriend, getLogsByType } from './storage.js';

/**
 * ★ 把 config.FRIENDS 寫進 store（已存在的不覆蓋互動計數）。
 * @returns {Promise<Array<object>>} 目前全部的朋友
 */
export async function seedFriends() {
  const existing = await getFriends();
  const byId = new Map(existing.map((f) => [f.id, f]));

  for (const f of FRIENDS) {
    const cur = byId.get(f.id);
    if (!cur) {
      await putFriend({
        id: f.id,
        name: f.name,
        avatar: f.avatar,
        unlockAtSocialCount: f.unlockAtSocialCount,
        // ★ 0 = 未解鎖 / 1 = 已解鎖（boolean 不能當 IDB key）
        unlocked: f.unlockAtSocialCount === 0 ? 1 : 0,
        unlockedAt: f.unlockAtSocialCount === 0 ? Date.now() : null,
        interactCount: 0,
        lastInteractAt: null,
        greetings: f.greetings,
      });
    } else {
      // 名稱 / 頭像 / 台詞可能隨版本更新 → 同步回去（保留互動計數）
      const merged = {
        ...cur,
        name: f.name,
        avatar: f.avatar,
        unlockAtSocialCount: f.unlockAtSocialCount,
        greetings: f.greetings,
      };
      await putFriend(merged);
    }
  }
  return getFriends();
}

/**
 * ★ 依累積的茶館紀錄筆數解鎖朋友。
 * @param {number} [socialCount] 累積 social 紀錄筆數（不傳則自己去算）
 * @returns {Promise<Array<object>>} 本次新解鎖的朋友
 */
export async function syncFriends(socialCount = null) {
  let count = socialCount;
  if (count === null) {
    const logs = await getLogsByType('social', 9999);
    count = logs.length;
  }

  const friends = await getFriends();
  const newly = [];
  for (const f of friends) {
    if (Number(f.unlocked) === 1) continue;
    if (count >= (Number(f.unlockAtSocialCount) || 0)) {
      await putFriend({ ...f, unlocked: 1, unlockedAt: Date.now() });
      newly.push({ ...f, unlocked: 1 });
    }
  }
  return newly;
}
