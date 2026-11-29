/**
 * voice.js — 語音快速記事（Phase 3 上半）
 * ---------------------------------------------------------------------------
 * 三個職責：
 *   1. 收音：Web Speech API（SpeechRecognition / webkitSpeechRecognition），
 *      lang = 'zh-TW'；**使用者主動點擊才啟動**（不自動開麥克風）。
 *   2. ★ 純前端確定性解析：Keyword + Regex 判別 6 大類、帶出項目名稱與金額。
 *      **嚴禁** fetch / XHR / 任何外部 API（辨識完全在本機瀏覽器完成）。
 *   3. 渲染「大字體確認卡片」→ 使用者確認後，才交給 ui.js 的 submitNote()，
 *      與手動點擊走**同一條** 30 分／4 小時冷卻 → 進度緩衝 → 原子交易。
 *
 * ★ 相容性：不支援 Web Speech API 的瀏覽器**不隱藏、不報錯**，
 *   只在槽位顯示柔和提示「此瀏覽器不支援語音，請直接點選下方分類」。
 * ========================================================================= */

import { CATEGORIES, getCategory, VOICE_RULES, VOICE_NAME_MAP, VOICE_DEFAULT_NAMES } from './config.js';

/** 不支援語音時的柔和提示（★ 不隱藏按鈕、不丟錯誤） */
export const VOICE_UNSUPPORTED_TEXT = '此瀏覽器不支援語音，請直接點選下方分類';
/** 收音中的狀態文案 */
export const VOICE_LISTENING_TEXT = '🎤 正在聽您說話，請慢慢說…';
/** 聽不清楚時的提示 */
export const VOICE_NOT_CLEAR_TEXT = '沒聽清楚，請再說一次';
/** 麥克風被拒絕時的提示 */
export const VOICE_DENIED_TEXT = '麥克風沒有開啟，請允許錄音，或直接點下方分類。';

/* ---------------------------------------------------------------------------
   環境偵測
   ------------------------------------------------------------------------- */

/**
 * 瀏覽器是否支援 Web Speech API。
 * @returns {boolean}
 */
export function isVoiceSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/**
 * 取 SpeechRecognition 建構子（相容 webkit 前綴）。
 * @returns {Function|null}
 */
export function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/* ---------------------------------------------------------------------------
   ★ 純函式：解析
   ------------------------------------------------------------------------- */

/** 比對前先去掉空白與常見標點（中英文皆可） */
export function normalizeForMatch(text) {
  return String(text ?? '')
    .replace(/[\s，。！？、,.!?;；:：""''「」『』（）()【】\[\]]/g, '');
}

/** 金額擷取規則（依類別） */
const AMOUNT_RULES = {
  vault: { re: /(\d+(?:\.\d+)?)\s*(?:元|圓|塊|塊錢|台幣|新台幣|\$)/, unit: '元' },
  water: { re: /(\d+(?:\.\d+)?)\s*(?:cc|CC|毫升|ml|ML)/, unit: 'cc' },
};

/**
 * ★ 從原文抓金額（純函式）。
 * @param {string} text 原始辨識文字
 * @param {string} [type] 已判定的類別（只抓該類的金額單位）
 * @returns {{value:number, unit:string}|null}
 */
export function extractAmount(text, type = null) {
  const s = String(text ?? '');
  const types = type ? [type] : Object.keys(AMOUNT_RULES);
  for (const t of types) {
    const rule = AMOUNT_RULES[t];
    if (!rule) continue;
    const m = s.match(rule.re);
    if (m) {
      const value = Number(m[1]);
      if (Number.isFinite(value)) return { value, unit: rule.unit };
    }
  }
  return null;
}

/**
 * ★ 語音文字 → 類別 / 名稱 / 金額（純函式、無副作用、無網路）。
 *
 * 規則：
 *   · 命中關鍵字者取「最長命中」；同長度依 `priority`（藥局優先）。
 *   · 正則規則視為極長命中（優先於一般關鍵字）。
 *   · 比對 `friends` 姓名 → 一律判為 social（姓名比關鍵字更明確）。
 *
 * @param {string} text 辨識到的原文
 * @param {{friends?: Array<{name?:string}>}} [options]
 * @returns {{
 *   ok:boolean, raw:string, type:string|null, itemName:string,
 *   amount:number|null, unit:string, keyword:string, reason:string|null
 * }}
 */
export function parseVoiceText(text, options = {}) {
  const raw = String(text ?? '').trim();
  const friends = Array.isArray(options.friends) ? options.friends : [];
  const hay = normalizeForMatch(raw);

  const fail = (reason) => ({
    ok: false, raw, type: null, itemName: '', amount: null, unit: '',
    keyword: '', reason,
  });
  if (!hay) return fail('empty');

  /** 候選：{ type, keyword, len, source } */
  const candidates = [];

  // ① 朋友姓名（比對 friends 名單）→ 一律 social
  for (const f of friends) {
    const name = normalizeForMatch(f?.name || '');
    if (name.length >= 2 && hay.includes(name)) {
      candidates.push({ type: 'social', keyword: String(f.name), len: name.length, source: 'friend' });
    }
  }

  // ② 類別關鍵字（最長命中；同長度依 priority）
  for (const cat of CATEGORIES) {
    const rule = VOICE_RULES[cat.type];
    if (!rule) continue;
    for (const w of rule.words || []) {
      const key = normalizeForMatch(w);
      if (key && hay.includes(key)) {
        candidates.push({ type: cat.type, keyword: w, len: key.length, source: 'literal' });
      }
    }
  }

  // ③ 正則規則（比關鍵字更明確 → 視為極長命中）
  for (const cat of CATEGORIES) {
    const rule = VOICE_RULES[cat.type];
    if (!rule) continue;
    for (const p of rule.patterns || []) {
      if (p.re.test(hay)) {
        candidates.push({ type: cat.type, keyword: p.name || cat.actionLabel, len: 50, source: 'pattern' });
      }
    }
  }

  if (!candidates.length) return fail('no-match');

  // 勝出者：命中字數長者先贏；同長度 → priority 小的先贏（藥局優先）
  candidates.sort((a, b) => {
    if (b.len !== a.len) return b.len - a.len;
    return (VOICE_RULES[a.type]?.priority ?? 99) - (VOICE_RULES[b.type]?.priority ?? 99);
  });
  const win = candidates[0];

  // ★ 名稱：命中關鍵字 → 建議名稱；
  //   正則命中時，優先用「同類別中最長的字面關鍵字」當名稱（「花了50元買菜」→ 買菜）
  let itemName = '';
  if (win.source === 'friend') {
    itemName = win.keyword;
  } else {
    let literal = '';
    for (const w of VOICE_RULES[win.type]?.words || []) {
      const key = normalizeForMatch(w);
      if (key && hay.includes(key) && key.length > literal.length) literal = w;
    }
    const nameKey = literal || win.keyword;
    itemName = VOICE_NAME_MAP[nameKey] || nameKey || getCategory(win.type).actionLabel;
  }

  const amount = extractAmount(raw, win.type);
  return {
    ok: true,
    raw,
    type: win.type,
    itemName,
    amount: amount ? amount.value : null,
    unit: amount ? amount.unit : '',
    keyword: win.keyword,
    reason: null,
  };
}

/* ---------------------------------------------------------------------------
   ★ 語音槽位控制器（渲染 + 收音 + 確認卡片）
   ------------------------------------------------------------------------- */

/**
 * 在「記事 Step 1」最上方的槽位掛上語音快速記事。
 *
 * @param {HTMLElement} container 槽位容器（index.html 的 #note-voice-slot）
 * @param {{
 *   onConfirm?: (payload:{type:string,itemName:string,amount:number|null,unit:string,raw:string}) => void,
 *   onStatus?: (status:string) => void,
 *   getFriends?: () => Promise<Array<object>>,
 * }} [handlers]
 * @returns {{destroy:()=>void, reset:()=>void, getState:()=>string}}
 */
export function mountVoiceSlot(container, handlers = {}) {
  const {
    onConfirm = () => {},
    onStatus = () => {},
    getFriends = async () => [],
  } = handlers;

  let recognition = null;
  let state = 'idle';
  let gotResult = false;
  let destroyed = false;

  const root = document.createElement('div');
  root.className = 'voice';
  root.id = 'voice-root';
  container.innerHTML = '';
  container.appendChild(root);

  const clear = () => { root.innerHTML = ''; };
  const setState = (s) => { state = s; onStatus(s); };

  /* ---------------- 不支援語音（柔和提示，不隱藏、不報錯） ---------------- */
  function renderUnsupported() {
    clear();
    setState('unsupported');
    const p = document.createElement('p');
    p.className = 'voice__unsupported';
    p.id = 'voice-unsupported';
    p.textContent = VOICE_UNSUPPORTED_TEXT;
    root.appendChild(p);
  }

  /* ---------------- 待機：大按鈕 ---------------- */
  function renderIdle() {
    clear();
    setState('idle');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--voice';
    btn.id = 'voice-start-btn';
    btn.textContent = '🎤 按一下，用說的記';
    btn.addEventListener('click', () => { start(); });
    root.appendChild(btn);

    const tip = document.createElement('p');
    tip.className = 'voice__tip';
    tip.textContent = '不會打字也沒關係，按一下就好。';
    root.appendChild(tip);
  }

  /* ---------------- 收音中 ---------------- */
  function renderListening() {
    clear();
    setState('listening');
    const status = document.createElement('p');
    status.className = 'voice__status is-listening';
    status.id = 'voice-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = VOICE_LISTENING_TEXT;
    root.appendChild(status);

    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'btn btn--soft btn--block';
    stop.id = 'voice-stop-btn';
    stop.textContent = '⏹ 停止';
    stop.addEventListener('click', () => { stopListening(); });
    root.appendChild(stop);
  }

  /* ---------------- 聽不清楚 ---------------- */
  function renderError(message) {
    clear();
    setState('error');
    const p = document.createElement('p');
    p.className = 'voice__error';
    p.id = 'voice-error';
    p.setAttribute('role', 'alert');
    p.textContent = message;
    root.appendChild(p);

    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'btn btn--primary btn--block';
    again.id = 'voice-again-btn';
    again.textContent = '🔁 再說一次';
    again.addEventListener('click', () => { start(); });
    root.appendChild(again);

    const manual = document.createElement('button');
    manual.type = 'button';
    manual.className = 'btn btn--ghost btn--block';
    manual.id = 'voice-manual-btn';
    manual.textContent = '✏️ 我自己選類別';
    manual.addEventListener('click', () => { renderIdle(); });
    root.appendChild(manual);
  }

  /* ---------------- ★ 大字體確認卡片 ---------------- */
  function renderConfirm(parse) {
    clear();
    setState('confirm');
    const card = document.createElement('div');
    card.className = 'voice__card';
    card.id = 'voice-confirm-card';

    const title = document.createElement('p');
    title.className = 'voice__card-title';
    title.textContent = '我這樣聽對了嗎？';
    card.appendChild(title);

    const raw = document.createElement('p');
    raw.className = 'voice__raw';
    raw.id = 'voice-raw';
    raw.textContent = `「${parse.raw}」`;
    card.appendChild(raw);

    if (!parse.type) {
      const hint = document.createElement('p');
      hint.className = 'voice__error';
      hint.id = 'voice-nomatch';
      hint.setAttribute('role', 'alert');
      hint.textContent = '沒聽懂這是哪一類，請點一個類別。';
      card.appendChild(hint);
    }

    // ── 類別（可微調） ──
    let currentType = parse.type || null;
    const catWrap = document.createElement('div');
    catWrap.className = 'voice__cats';
    catWrap.setAttribute('role', 'group');
    catWrap.setAttribute('aria-label', '選擇類別');
    const catButtons = new Map();

    for (const cat of CATEGORIES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn--step voice__cat' + (cat.type === currentType ? ' is-on' : '');
      b.dataset.type = cat.type;
      b.textContent = `${cat.emoji} ${cat.actionLabel}`;
      b.setAttribute('aria-pressed', cat.type === currentType ? 'true' : 'false');
      catButtons.set(cat.type, b);
      catWrap.appendChild(b);
    }
    card.appendChild(catWrap);

    // ── 名稱（可微調） ──
    const nameField = document.createElement('div');
    nameField.className = 'field';
    const nameLabel = document.createElement('label');
    nameLabel.className = 'field__label';
    nameLabel.setAttribute('for', 'voice-name');
    nameLabel.textContent = '記什麼？（可以自己改）';
    const nameInput = document.createElement('input');
    nameInput.className = 'field__input';
    nameInput.id = 'voice-name';
    nameInput.type = 'text';
    nameInput.autocomplete = 'off';
    nameInput.enterkeyhint = 'done';
    nameInput.value = parse.itemName || (currentType ? (VOICE_DEFAULT_NAMES[currentType] || '') : '');
    nameField.append(nameLabel, nameInput);
    card.appendChild(nameField);

    let nameTouched = false;
    nameInput.addEventListener('input', () => { nameTouched = true; });

    // ── 金額（選填；只有金庫 / 喝水需要） ──
    const amountField = document.createElement('div');
    amountField.className = 'field';
    const amountLabel = document.createElement('label');
    amountLabel.className = 'field__label';
    amountLabel.setAttribute('for', 'voice-amount');
    const amountInput = document.createElement('input');
    amountInput.className = 'field__input';
    amountInput.id = 'voice-amount';
    amountInput.type = 'number';
    amountInput.inputMode = 'numeric';
    amountInput.min = '0';
    if (parse.amount != null) amountInput.value = String(parse.amount);
    amountField.append(amountLabel, amountInput);
    card.appendChild(amountField);

    const unitOf = (type) => (type === 'water' ? 'cc' : '元');

    const syncAmountField = () => {
      const t = currentType;
      const need = t === 'vault' || t === 'water';
      amountField.hidden = !need;
      if (need) amountLabel.textContent = t === 'water' ? '幾 cc？（可以不填）' : '多少錢？（可以不填）';
    };
    syncAmountField();

    const syncNameWithType = () => {
      if (nameTouched) return;
      const def = currentType ? (VOICE_DEFAULT_NAMES[currentType] || '') : '';
      if (def) nameInput.value = def;
    };

    for (const [type, b] of catButtons) {
      b.addEventListener('click', () => {
        currentType = type;
        for (const [t, btn2] of catButtons) {
          btn2.classList.toggle('is-on', t === currentType);
          btn2.setAttribute('aria-pressed', t === currentType ? 'true' : 'false');
        }
        syncNameWithType();
        syncAmountField();
      });
    }

    // ── 動作 ──
    const actions = document.createElement('div');
    actions.className = 'voice__actions';

    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'btn btn--primary btn--block';
    ok.id = 'voice-ok-btn';
    ok.textContent = '✅ 確認記下來';
    ok.addEventListener('click', () => {
      if (!currentType) {
        const hint = document.getElementById('voice-nomatch');
        if (hint) {
          hint.textContent = '請先點一個類別喔。';
          hint.focus?.();
        }
        return;
      }
      const name = nameInput.value.trim();
      if (!name) {
        nameInput.focus();
        return;
      }
      const rawAmount = Number(amountInput.value || 0);
      const useAmount = !amountField.hidden && Number.isFinite(rawAmount) && rawAmount > 0;
      onConfirm({
        type: currentType,
        itemName: name,
        amount: useAmount ? rawAmount : null,
        unit: useAmount ? unitOf(currentType) : '',
        raw: parse.raw,
      });
    });
    actions.appendChild(ok);

    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'btn btn--soft btn--block';
    again.id = 'voice-again-btn';
    again.textContent = '🔁 再說一次';
    again.addEventListener('click', () => { start(); });
    actions.appendChild(again);

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn--ghost btn--block';
    cancel.id = 'voice-cancel-btn';
    cancel.textContent = '✕ 取消';
    cancel.addEventListener('click', () => { renderIdle(); });
    actions.appendChild(cancel);

    card.appendChild(actions);
    root.appendChild(card);
  }

  /* ---------------- 收音流程 ---------------- */
  function handleText(text) {
    Promise.resolve(getFriends())
      .then((friends) => {
        if (destroyed) return;
        renderConfirm(parseVoiceText(text, { friends }));
      })
      .catch(() => {
        if (destroyed) return;
        renderConfirm(parseVoiceText(text, { friends: [] }));
      });
  }

  function start() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      renderUnsupported();
      return;
    }
    try {
      recognition = new Ctor();
    } catch {
      renderUnsupported();
      return;
    }
    gotResult = false;
    recognition.lang = 'zh-TW';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const results = event?.results || [];
      let text = '';
      for (let i = 0; i < results.length; i++) {
        const alt = results[i]?.[0];
        if (alt?.transcript) text += alt.transcript;
      }
      text = text.trim();
      gotResult = true;
      if (!text) {
        renderError(VOICE_NOT_CLEAR_TEXT);
        return;
      }
      handleText(text);
    };

    recognition.onerror = (event) => {
      const err = String(event?.error || '');
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        renderError(VOICE_DENIED_TEXT);
      } else if (!gotResult) {
        renderError(VOICE_NOT_CLEAR_TEXT);
      }
    };

    recognition.onend = () => {
      if (destroyed) return;
      // 沒有任何結果就結束 → 視為沒聽清楚
      if (!gotResult && state === 'listening') renderError(VOICE_NOT_CLEAR_TEXT);
    };

    try {
      recognition.start();
      renderListening();
    } catch {
      renderError(VOICE_NOT_CLEAR_TEXT);
    }
  }

  function stopListening() {
    try { recognition?.stop(); } catch { /* 已停止 */ }
    if (state === 'listening') renderIdle();
  }

  function reset() {
    try { recognition?.abort(); } catch { /* 已停止 */ }
    recognition = null;
    gotResult = false;
    if (!destroyed) renderIdle();
  }

  function destroy() {
    destroyed = true;
    try { recognition?.abort(); } catch { /* 已停止 */ }
    recognition = null;
    clear();
  }

  // 初始狀態
  if (isVoiceSupported()) renderIdle();
  else renderUnsupported();

  return {
    destroy,
    reset,
    getState: () => state,
  };
}
