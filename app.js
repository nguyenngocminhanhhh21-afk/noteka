// ==========================================================================
// NOTEKA — App Controller (Stack Physics · Foley SFX · Redaction · Zine UI)
// ==========================================================================

import {
  AI_IMPORT_PROMPT,
  SAMPLE_IMPORT_JSON,
  addLanguage,
  addManualEntry,
  analyzeImportPayload,
  buildTopicTree,
  commitImport,
  deleteLanguage,
  deleteSense,
  deleteSource,
  deleteWord,
  exportBackupJSON,
  getCardsForLang,
  getLangStats,
  getLanguageMeta,
  getLanguages,
  getSettings,
  getSourceName,
  getSources,
  getWordById,
  getWordInkState,
  getWords,
  gradeCard,
  importBackupJSON,
  renameTopic,
  resetCardProgress,
  resetState,
  toggleDogEar,
  updatePersonalNote,
  updateSense,
  updateSettings,
  updateWordMeta
} from './store.js';
import { parseSmartInput } from './parser.js';

// ---------- Tactile Foley Sound Engine (Web Audio API) ----------
class FoleySFX {
  constructor() {
    this.ctx = null;
  }

  _ensure() {
    if (!getSettings().sound) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  // Tiếng sột soạt giấy dày
  playFlip() {
    const ctx = this._ensure();
    if (!ctx) return;
    const len = Math.floor(ctx.sampleRate * 0.075);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.075);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
  }

  // Tiếng đóng dấu Hanko trầm
  playStamp() {
    const ctx = this._ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(130, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(44, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  }

  // Tiếng tách cơ học nhẹ
  playTick() {
    const ctx = this._ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, ctx.currentTime);
    gain.gain.setValueAtTime(0.035, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.022);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.025);
  }
}

const sfx = new FoleySFX();

// ---------- Helpers ----------
const $ = (id) => document.getElementById(id);

const CRUD_MODALS = ['modal-manual', 'modal-edit-word', 'modal-edit-sense'];

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function highlightTerm(example, term) {
  const safe = escapeHtml(example);
  if (!term) return safe;
  const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(`(${escapedTerm})`, 'gi'), '<mark>$1</mark>');
}

function showToast(msg) {
  const box = $('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function speakText(text, langCode) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = getLanguageMeta(langCode).speech || 'en-US';
  u.rate = 0.94;
  window.speechSynthesis.speak(u);
}

function errorMessage(err) {
  if (err?.name === 'QuotaExceededError') {
    return 'Bộ nhớ trình duyệt đã đầy — hãy xuất sao lưu rồi xóa bớt.';
  }
  return err?.message || 'Có lỗi xảy ra.';
}

// Chạy một thao tác dữ liệu, lỗi thì báo toast
function attempt(action) {
  try {
    action();
    return true;
  } catch (err) {
    console.error(err);
    showToast(errorMessage(err));
    return false;
  }
}

function showError(el, message) {
  el.textContent = message;
  el.classList.remove('is-hidden');
}

function hideError(el) {
  el.textContent = '';
  el.classList.add('is-hidden');
}

function openModal(id) {
  $(id).classList.remove('is-hidden');
}

function closeModal(id) {
  $(id).classList.add('is-hidden');
}

// Đổ dữ liệu vào form và nhớ giá trị ban đầu để chỉ lưu trường đã đổi
function fillField(id, value) {
  const el = $(id);
  el.value = value ?? '';
  el.dataset.initial = el.value;
}

function changedFields(fieldMap) {
  const patch = {};
  for (const [key, id] of Object.entries(fieldMap)) {
    const el = $(id);
    if (el.value !== el.dataset.initial) patch[key] = el.value;
  }
  return patch;
}

// ---------- UI State ----------
const ui = {
  tab: 'flashcard',
  deckMode: 'topic',
  showPhonetic: true,
  expressOffset: 0,

  // Study session
  studyQueue: [],
  studyIndex: 0,
  studyTitle: '',
  missedCards: [],
  isFlipped: false,
  isAnimatingCard: false,

  // Dictionary
  dictFilter: 'all',
  dictSearch: '',
  dictSelection: { type: 'all', topic: null, subtopic: null, sourceId: null },
  dictActiveWordId: null,
  redacted: false,

  // Import review
  reviewItems: [],
  reviewFilter: 'all',
  importWarnings: [],

  // CRUD
  manualLang: null,
  editWordId: null,
  editSense: null,
  drawerWordId: null
};

// ---------- Apply Settings (Theme, SFX, Odometer) ----------
function syncSettingsUI() {
  const s = getSettings();
  document.body.dataset.theme = s.theme || 'vermilion';

  document.querySelectorAll('.riso-dot').forEach((dot) => {
    dot.classList.toggle('is-active', dot.dataset.theme === s.theme);
  });

  const soundBtn = $('btn-sound-toggle');
  soundBtn.setAttribute('aria-pressed', String(!!s.sound));
  $('mobile-sound-toggle').textContent = s.sound ? 'Đang bật' : 'Đang tắt';

  const cardEl = $('flashcard-el');
  cardEl.classList.toggle('mode-shutter', s.flipMode === 'shutter');
  $('btn-flip-mode').textContent = s.flipMode === 'shutter' ? 'Lật: Màn mực' : 'Lật: Giấy';

  renderOdometer(s.todayReviewed || 0, false);
}

function renderOdometer(count, animate = true) {
  const el = $('today-counter');
  el.textContent = String(count).padStart(2, '0');
  if (animate) {
    el.classList.remove('is-ticking');
    void el.offsetWidth;
    el.classList.add('is-ticking');
  }
}

// ---------- Render Language Shelf ----------
function renderLanguages() {
  const active = getSettings().activeLang;
  const langs = getLanguages();
  $('lang-strip').innerHTML = langs
    .map(
      (l) => `
      <button type="button" class="lang-pill ${l.code === active ? 'is-active' : ''}" data-lang="${escapeHtml(l.code)}">
        ${escapeHtml(l.label)} · ${escapeHtml(l.name)}
      </button>
    `
    )
    .join('');

  $('import-lang').innerHTML = langs
    .map(
      (l) =>
        `<option value="${escapeHtml(l.code)}" ${l.code === active ? 'selected' : ''}>${escapeHtml(l.label)} · ${escapeHtml(l.name)}</option>`
    )
    .join('');
}

// ---------- Switch Tabs ----------
function switchTab(tabName) {
  ui.tab = tabName;
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tabName);
  });
  $('view-flashcard').classList.toggle('is-active', tabName === 'flashcard');
  $('view-dictionary').classList.toggle('is-active', tabName === 'dictionary');
  sfx.playTick();

  if (tabName === 'flashcard') {
    if ($('fc-stage').classList.contains('is-hidden')) renderFlashcardHub();
  } else {
    renderDictionary();
  }
}

// ==========================================================================
// TAB 1: FLASHCARD HUB & EXPRESS STRIP
// ==========================================================================
function renderFlashcardHub() {
  const lang = getSettings().activeLang;
  const cards = getCardsForLang(lang);

  // 4 hộp Leitner
  for (let b = 1; b <= 4; b++) {
    const cnt = cards.filter((c) => c.box === b).length;
    $(`count-box-${b}`).textContent = String(cnt).padStart(2, '0');
  }

  // Express Strip: 5 từ mực phai nhất
  renderExpressStrip(cards);

  // Lưới bộ thẻ theo Chủ đề hoặc File gốc
  const grid = $('deck-grid');
  if (!cards.length) {
    grid.innerHTML = `<div class="empty-box">Kệ ngôn ngữ này chưa có thẻ nào. Bấm <strong>+ QUĂNG FILE</strong> để bắt đầu nạp từ nhé!</div>`;
    return;
  }

  let decks = [];
  if (ui.deckMode === 'topic') {
    $('deck-grid-heading').textContent = 'Mục lục bộ thẻ theo chủ đề';
    const byTopic = new Map();
    for (const c of cards) {
      if (!byTopic.has(c.topic)) byTopic.set(c.topic, []);
      byTopic.get(c.topic).push(c);
    }
    decks = Array.from(byTopic.entries()).map(([name, list]) => {
      const subs = [...new Set(list.map((x) => x.subtopic).filter(Boolean))];
      return {
        key: name,
        title: name,
        sub: subs.length ? subs.join(' · ') : 'Nhóm tổng hợp',
        cards: list
      };
    });
  } else {
    $('deck-grid-heading').textContent = 'Mục lục bộ thẻ theo File nguồn';
    const sources = getSources(lang);
    decks = sources
      .map((src) => ({
        key: src.id,
        title: src.name,
        sub: `Nạp ngày ${new Date(src.createdAt).toLocaleDateString('vi-VN')}`,
        cards: cards.filter((c) => c.sourceIds.includes(src.id))
      }))
      .filter((d) => d.cards.length > 0);
  }

  if (!decks.length) {
    grid.innerHTML = `<div class="empty-box">Chưa có thẻ nào gắn với file nguồn. Từ thêm tay nằm ở chế độ "Theo Chủ đề".</div>`;
    return;
  }

  grid.innerHTML = decks
    .map((d) => {
      const due = d.cards.filter((c) => c.isDue).length;
      const mastered = d.cards.filter((c) => c.box >= 3).length;
      const pct = Math.round((mastered / d.cards.length) * 100);
      return `
        <button type="button" class="deck-item" data-deck-key="${escapeHtml(d.key)}">
          <div class="deck-item__top">
            <div>
              <h3 class="deck-item__title">${escapeHtml(d.title)}</h3>
              <span class="mono-xs muted">${escapeHtml(d.sub)}</span>
            </div>
            <span class="deck-item__due ${due === 0 ? 'is-done' : ''}">
              ${due > 0 ? `${due} ĐẾN HẠN` : 'ỔN ÁP'}
            </span>
          </div>
          <div class="deck-item__meter"><span style="width:${pct}%"></span></div>
          <div style="display:flex;justify-content:space-between" class="mono-xs muted">
            <span>${d.cards.length} THẺ</span>
            <span>${pct}% THẤM</span>
          </div>
        </button>
      `;
    })
    .join('');

  grid.querySelectorAll('.deck-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = decks.find((d) => d.key === btn.dataset.deckKey);
      if (found) startStudySession(found.cards, found.title);
    });
  });
}

function renderExpressStrip(cards) {
  const sorted = [...cards].sort((a, b) => a.ink.percent - b.ink.percent);
  const el = $('express-strip');
  if (!sorted.length) {
    el.innerHTML = `<p class="muted" style="margin:0">Chưa có từ nào trong kệ này.</p>`;
    return;
  }
  const start = (ui.expressOffset * 5) % sorted.length;
  const slice = [];
  for (let i = 0; i < Math.min(5, sorted.length); i++) {
    slice.push(sorted[(start + i) % sorted.length]);
  }
  el.innerHTML = slice
    .map(
      (c) => `
      <div class="express-row">
        <div class="express-row__left">
          <span class="express-row__term" style="opacity:${Math.max(0.36, c.ink.percent / 100)}">${escapeHtml(c.term)}</span>
          <span class="mono-xs muted">INK ${c.ink.percent}%</span>
        </div>
        <span class="redact-bar" title="Chạm để bóc vạch đen">${escapeHtml(c.meaning)}</span>
      </div>
    `
    )
    .join('');
}

// ==========================================================================
// TAB 1: STUDY STAGE (CARD STACK + SWIPE + FLIP MODES + HANKO STAMP)
// ==========================================================================
function startStudySession(cards, title) {
  if (!cards.length) {
    showToast('Bộ này hiện chưa có thẻ nào để ôn.');
    return;
  }
  // Ưu tiên thẻ đến hạn & mực phai lên trước
  ui.studyQueue = [...cards].sort((a, b) => Number(b.isDue) - Number(a.isDue) || a.ink.percent - b.ink.percent);
  ui.studyIndex = 0;
  ui.studyTitle = title;
  ui.missedCards = [];
  ui.isFlipped = false;

  $('fc-hub').classList.add('is-hidden');
  $('fc-complete').classList.add('is-hidden');
  $('fc-stage').classList.remove('is-hidden');
  $('study-deck-title').textContent = title;

  renderCurrentCard(false);
}

function renderCurrentCard(animateEnter = true) {
  const card = ui.studyQueue[ui.studyIndex];
  if (!card) {
    showStudyComplete();
    return;
  }

  // Đồng bộ dogEar mới nhất từ store
  const freshWord = getWordById(card.wordId);
  card.dogEared = freshWord ? !!freshWord.dogEared : card.dogEared;
  card.personalNote = freshWord ? freshWord.personalNote || '' : card.personalNote;

  const total = ui.studyQueue.length;
  $('study-progress').textContent = `${String(ui.studyIndex + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  $('study-progress-bar').style.width = `${((ui.studyIndex + 1) / total) * 100}%`;

  const cardEl = $('flashcard-el');
  ui.isFlipped = false;
  cardEl.classList.remove('is-flipped', 'is-fly-good', 'is-tuck-forgot', 'is-enter-next');
  cardEl.style.transform = '';
  if (animateEnter) {
    void cardEl.offsetWidth;
    cardEl.classList.add('is-enter-next');
  }

  // Gấp góc trang
  const dogBtn = $('btn-dogear');
  dogBtn.classList.toggle('is-folded', card.dogEared);
  dogBtn.setAttribute('aria-pressed', String(card.dogEared));

  // Front
  const topicText = card.subtopic ? `${card.topic} · ${card.subtopic}` : card.topic;
  $('card-topic-badge').textContent = topicText;
  $('card-box-badge').textContent = `BOX 0${card.box}`;

  const extraEl = $('card-extra-badge');
  if (card.extra) {
    extraEl.textContent = card.extra;
    extraEl.classList.remove('is-hidden');
  } else {
    extraEl.classList.add('is-hidden');
  }

  $('card-term').textContent = card.term;
  const phonEl = $('card-phonetic');
  phonEl.textContent = card.phonetic || '';
  phonEl.classList.toggle('is-hidden', !ui.showPhonetic || !card.phonetic);
  $('card-example').innerHTML = card.example
    ? highlightTerm(card.example, card.term)
    : '<span class="muted">Chưa có câu ví dụ — mở Từ điển để thêm ghi chú.</span>';

  // Corner Peek Hint (Loại từ + vài chữ đầu nghĩa)
  const previewHint = `${card.pos} · "${card.meaning.slice(0, 14)}${card.meaning.length > 14 ? '…' : ''}"`;
  $('peek-hint').textContent = previewHint;
  $('corner-peek').classList.remove('is-peeking');

  // Back
  $('card-pos').textContent = card.pos;
  const firstSource = card.sourceIds[0] ? getSourceName(card.sourceIds[0]) : 'Tự thêm';
  $('card-source-badge').textContent = firstSource;
  $('card-meaning').textContent = card.meaning;

  const noteWrap = $('card-personal-note');
  if (card.personalNote) {
    $('card-personal-note-text').textContent = card.personalNote;
    noteWrap.classList.remove('is-hidden');
  } else {
    noteWrap.classList.add('is-hidden');
  }

  $('card-recall-input').value = '';
}

function flipCurrentCard() {
  if (ui.isAnimatingCard) return;
  ui.isFlipped = !ui.isFlipped;
  $('flashcard-el').classList.toggle('is-flipped', ui.isFlipped);
  sfx.playFlip();
}

function triggerHankoStamp(text) {
  const el = $('hanko-stamp');
  el.textContent = text;
  el.classList.remove('is-slam');
  void el.offsetWidth;
  el.classList.add('is-slam');
}

function handleGrade(grade) {
  if (ui.isAnimatingCard) return;
  const card = ui.studyQueue[ui.studyIndex];
  if (!card) return;

  const cardEl = $('flashcard-el');
  let res = null;
  if (!attempt(() => { res = gradeCard(card.wordId, card.senseId, grade); })) {
    cardEl.style.transform = '';
    return;
  }

  ui.isAnimatingCard = true;
  if (res) renderOdometer(res.todayReviewed, true);

  if (grade === 1) {
    // Luồn xuống đáy xấp thẻ
    if (!ui.missedCards.some((c) => c.cardId === card.cardId)) {
      ui.missedCards.push({ ...card, box: 1 });
    }
    sfx.playFlip();
    triggerHankoStamp('BOX 01 · RETRY');
    cardEl.classList.add('is-tuck-forgot');
  } else if (grade === 3) {
    sfx.playStamp();
    triggerHankoStamp(`BOX 0${res ? res.newBox : card.box} · CLEAR`);
    cardEl.classList.add('is-fly-good');
  } else {
    sfx.playTick();
    triggerHankoStamp(`KEEP BOX 0${card.box}`);
    cardEl.classList.add('is-fly-good');
  }

  setTimeout(() => {
    ui.studyIndex += 1;
    ui.isAnimatingCard = false;
    renderCurrentCard(true);
  }, 310);
}

function showStudyComplete() {
  $('fc-stage').classList.add('is-hidden');
  $('fc-complete').classList.remove('is-hidden');
  sfx.playStamp();

  const total = ui.studyQueue.length;
  const missed = ui.missedCards.length;
  $('complete-title').textContent = missed === 0 ? 'Sạch bong không sót từ nào!' : 'Xong một lượt ôn!';
  $('complete-stats').textContent = `Đã đi qua ${total} thẻ trong "${ui.studyTitle}" (${missed} từ cần cứu thêm).`;
  $('btn-retry-missed').classList.toggle('is-hidden', missed === 0);
}

function exitStudyToHub() {
  $('fc-stage').classList.add('is-hidden');
  $('fc-complete').classList.add('is-hidden');
  $('fc-hub').classList.remove('is-hidden');
  renderFlashcardHub();
}

// ---------- Touch / Pointer Swipe on Flashcard ----------
function setupCardSwipe() {
  const cardEl = $('flashcard-el');
  const stampGood = cardEl.querySelector('.swipe-stamp--good');
  const stampForgot = cardEl.querySelector('.swipe-stamp--forgot');

  let startX = 0;
  let startY = 0;
  let dx = 0;
  let dragging = false;

  cardEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    if (ui.isAnimatingCard) return;
    startX = e.clientX;
    startY = e.clientY;
    dx = 0;
    dragging = true;
    cardEl.style.transition = 'none';
  });

  cardEl.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const moveX = e.clientX - startX;
    const moveY = e.clientY - startY;
    if (Math.abs(moveY) > Math.abs(moveX) && Math.abs(dx) < 12) return;
    dx = moveX;
    const rot = dx * 0.045;
    const flipPart = ui.isFlipped && !cardEl.classList.contains('mode-shutter') ? ' rotateY(180deg)' : '';
    cardEl.style.transform = `translateX(${dx}px) rotate(${rot}deg)${flipPart}`;

    const ratio = Math.min(1, Math.abs(dx) / 95);
    stampGood.style.opacity = dx > 16 ? String(ratio) : '0';
    stampForgot.style.opacity = dx < -16 ? String(ratio) : '0';
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    cardEl.style.transition = '';
    stampGood.style.opacity = '0';
    stampForgot.style.opacity = '0';

    if (dx > 92) {
      handleGrade(3);
    } else if (dx < -92) {
      handleGrade(1);
    } else {
      cardEl.style.transform = '';
      if (Math.abs(dx) < 10) {
        flipCurrentCard();
      }
    }
    dx = 0;
  };

  cardEl.addEventListener('pointerup', endDrag);
  cardEl.addEventListener('pointercancel', endDrag);
}

// ==========================================================================
// TAB 2: TỪ ĐIỂN (2-TIER TREE + REDACTION + INK FADE + DETAIL)
// ==========================================================================
function getFilteredDictWords() {
  const lang = getSettings().activeLang;
  let list = getWords(lang);

  // Lọc theo mục lục đang chọn
  const sel = ui.dictSelection;
  if (sel.type === 'topic') {
    list = list.filter((w) =>
      w.senses.some((s) => s.topic === sel.topic && (!sel.subtopic || s.subtopic === sel.subtopic))
    );
  } else if (sel.type === 'source') {
    list = list.filter((w) => w.senses.some((s) => s.sourceIds.includes(sel.sourceId)));
  }

  // Lọc theo chip
  if (ui.dictFilter === 'weak') {
    list = list.filter((w) => w.senses.some((s) => s.box <= 2));
  } else if (ui.dictFilter === 'polysemy') {
    list = list.filter((w) => w.senses.length > 1);
  } else if (ui.dictFilter === 'fading') {
    list = list.filter((w) => getWordInkState(w).percent < 65);
  } else if (ui.dictFilter === 'dogear') {
    list = list.filter((w) => w.dogEared);
  }

  // Tìm kiếm
  const q = ui.dictSearch.trim().toLowerCase();
  if (q) {
    list = list.filter((w) => {
      const inWord =
        w.term.toLowerCase().includes(q) ||
        (w.phonetic || '').toLowerCase().includes(q) ||
        (w.personalNote || '').toLowerCase().includes(q);
      const inSense = w.senses.some(
        (s) =>
          s.meaning.toLowerCase().includes(q) ||
          s.topic.toLowerCase().includes(q) ||
          (s.subtopic || '').toLowerCase().includes(q) ||
          s.sourceIds.some((id) => getSourceName(id).toLowerCase().includes(q))
      );
      return inWord || inSense;
    });
  }

  return list;
}

// Bộ lọc trỏ tới chủ đề/file không còn tồn tại thì lùi về mức hợp lệ
function normalizeDictSelection(tree, sources) {
  const sel = ui.dictSelection;
  const all = { type: 'all', topic: null, subtopic: null, sourceId: null };

  if (sel.type === 'topic') {
    const node = tree.find((n) => n.name === sel.topic);
    if (!node) ui.dictSelection = all;
    else if (sel.subtopic && !node.subtopics.some((s) => s.name === sel.subtopic)) sel.subtopic = null;
  } else if (sel.type === 'source' && !sources.some((s) => s.id === sel.sourceId)) {
    ui.dictSelection = all;
  }
}

function renderDictionary() {
  const lang = getSettings().activeLang;
  const allWords = getWords(lang);
  const tree = buildTopicTree(lang);
  const sources = getSources(lang);
  normalizeDictSelection(tree, sources);

  // 1. Vẽ cây chủ đề 2 tầng
  const sel = ui.dictSelection;
  $('btn-rename-topic').classList.toggle('is-hidden', !(sel.type === 'topic' && !sel.subtopic));

  let treeHtml = `
    <button type="button" class="tree-btn ${sel.type === 'all' ? 'is-active' : ''}" data-tree-all="1">
      <span>Tất cả từ vựng</span>
      <span class="mono-xs">${allWords.length}</span>
    </button>
  `;

  for (const node of tree) {
    const isParentActive = sel.type === 'topic' && sel.topic === node.name && !sel.subtopic;
    treeHtml += `
      <button type="button" class="tree-btn ${isParentActive ? 'is-active' : ''}" data-tree-topic="${escapeHtml(node.name)}">
        <span>${escapeHtml(node.name)}</span>
        <span class="mono-xs">${node.count}</span>
      </button>
    `;
    if (node.subtopics.length) {
      treeHtml += `<div class="tree-sub">`;
      for (const sub of node.subtopics) {
        const isSubActive = sel.type === 'topic' && sel.topic === node.name && sel.subtopic === sub.name;
        treeHtml += `
          <button type="button" class="tree-btn tree-btn--sub ${isSubActive ? 'is-active' : ''}"
            data-tree-topic="${escapeHtml(node.name)}" data-tree-sub="${escapeHtml(sub.name)}">
            <span>↳ ${escapeHtml(sub.name)}</span>
            <span class="mono-xs">${sub.count}</span>
          </button>
        `;
      }
      treeHtml += `</div>`;
    }
  }
  $('topic-tree').innerHTML = treeHtml;

  // 2. Vẽ kệ nguồn file
  $('source-list').innerHTML = sources.length
    ? sources
        .map((src) => {
          const cnt = allWords.filter((w) => w.senses.some((s) => s.sourceIds.includes(src.id))).length;
          const active = sel.type === 'source' && sel.sourceId === src.id;
          return `
            <div style="display:flex;align-items:center;gap:6px">
              <button type="button" class="tree-btn ${active ? 'is-active' : ''}" style="flex:1;min-width:0" data-tree-source="${escapeHtml(src.id)}">
                <span>${escapeHtml(src.name)}</span>
                <span class="mono-xs">${cnt}</span>
              </button>
              <button type="button" class="zine-btn zine-btn--ghost zine-btn--sm" style="flex:none"
                data-delete-source="${escapeHtml(src.id)}" title="Xóa file nguồn này" aria-label="Xóa file nguồn ${escapeHtml(src.name)}">✕</button>
            </div>
          `;
        })
        .join('')
    : `<p class="muted" style="margin:0;font-size:0.82rem">Chưa có file nguồn nào.</p>`;

  // 3. Danh sách từ bên cột phải
  const filtered = getFilteredDictWords();
  let heading = 'Tất cả từ vựng';
  if (sel.type === 'topic') heading = sel.subtopic ? `${sel.topic} › ${sel.subtopic}` : sel.topic;
  else if (sel.type === 'source') heading = getSourceName(sel.sourceId);

  $('dict-list-title').textContent = heading;
  $('dict-list-count').textContent = `${filtered.length} MỤC TỪ`;

  const listEl = $('dict-word-list');
  listEl.classList.toggle('is-redacted', ui.redacted);

  if (!filtered.length) {
    listEl.innerHTML = `<div class="empty-box">Không có từ nào khớp bộ lọc hiện tại.</div>`;
  } else {
    listEl.innerHTML = filtered
      .map((w) => {
        const ink = getWordInkState(w);
        const firstMeaning = w.senses.map((s) => s.meaning).join(' · ');
        return `
          <div class="lex-row ink-${ink.level}" data-word-id="${escapeHtml(w.id)}">
            <div class="lex-row__main">
              <div class="lex-row__top">
                <span class="lex-row__term">${escapeHtml(w.term)}</span>
                ${w.phonetic ? `<span class="mono-xs muted">${escapeHtml(w.phonetic)}</span>` : ''}
                ${w.extra ? `<span class="tag tag--soft">${escapeHtml(w.extra)}</span>` : ''}
                ${w.senses.length > 1 ? `<span class="tag tag--accent">${w.senses.length} NGHĨA</span>` : ''}
              </div>
              <p class="lex-row__meaning">
                <span class="redact-bar">${escapeHtml(firstMeaning)}</span>
              </p>
            </div>
            <div class="lex-row__right">
              <div class="ink-meter" title="Độ đậm mực theo trí nhớ">
                <span>INK ${ink.percent}%</span>
                <div class="ink-meter__bar"><span style="width:${ink.percent}%"></span></div>
              </div>
              ${w.dogEared ? `<span class="dogear-mini">▲ GẤP GÓC</span>` : ''}
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Nếu đang mở trang chi tiết thì cập nhật lại
  if (ui.dictActiveWordId) {
    const w = getWordById(ui.dictActiveWordId);
    if (w && w.lang === lang) renderWordDetailInto($('dict-detail-body'), w);
    else closeDictDetail();
  }
}

function renderWordDetailInto(container, word) {
  const ink = getWordInkState(word);
  const allLangWords = getWords(word.lang);
  const uniqueSources = [...new Set(word.senses.flatMap((s) => s.sourceIds))];
  if (container === $('drawer-body')) ui.drawerWordId = word.id;

  container.innerHTML = `
    <div class="lex-detail__head">
      <div class="lex-detail__term-row">
        <h2 class="lex-detail__term">${escapeHtml(word.term)}</h2>
        <button type="button" class="speak-btn" data-detail-speak="${escapeHtml(word.term)}" title="Nghe phát âm">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          </svg>
        </button>
      </div>
      ${word.phonetic ? `<p class="card-phonetic" style="margin:4px 0 10px">${escapeHtml(word.phonetic)}</p>` : ''}
      <div class="card-tags">
        ${word.extra ? `<span class="tag tag--accent">${escapeHtml(word.extra)}</span>` : ''}
        <span class="tag">INK ${ink.percent}%</span>
        ${uniqueSources.map((id) => `<span class="tag tag--soft">${escapeHtml(getSourceName(id))}</span>`).join('')}
      </div>
      <div class="card-tags" style="margin-top:12px">
        <button type="button" class="zine-btn zine-btn--accent zine-btn--sm" data-word-action="add-sense">+ Thêm nghĩa</button>
        <button type="button" class="zine-btn zine-btn--ghost zine-btn--sm" data-word-action="edit">Sửa từ</button>
        <button type="button" class="zine-btn zine-btn--danger zine-btn--sm" data-word-action="delete">Xóa từ</button>
      </div>
    </div>

    <div class="detail-block">
      <p class="detail-block__title">CÁC LỚP NGHĨA (${word.senses.length})</p>
      ${word.senses
        .map(
          (s, i) => `
          <div class="sense-box">
            <div class="sense-box__head">
              <span class="tag tag--accent">NGHĨA 0${i + 1}</span>
              <span class="tag">${escapeHtml(s.topic)}${s.subtopic ? ` › ${escapeHtml(s.subtopic)}` : ''}</span>
              <span class="tag tag--soft">${escapeHtml(s.pos)} · BOX 0${s.box}</span>
            </div>
            <p class="sense-box__meaning">${escapeHtml(s.meaning)}</p>
            ${s.nuance ? `<p class="sense-box__meta">${escapeHtml(s.nuance)}</p>` : ''}
            ${
              s.collocations && s.collocations.length
                ? `<div class="card-tags" style="margin-top:8px">${s.collocations
                    .map((c) => `<span class="tag tag--soft">${escapeHtml(c)}</span>`)
                    .join('')}</div>`
                : ''
            }
            ${
              s.examples && s.examples.length
                ? `<ul class="sense-box__examples">${s.examples
                    .map((ex) => `<li>${highlightTerm(ex, word.term)}</li>`)
                    .join('')}</ul>`
                : ''
            }
            <div class="card-tags" style="margin-top:10px">
              <button type="button" class="zine-btn zine-btn--ghost zine-btn--sm" data-sense-action="edit" data-sense-id="${escapeHtml(s.id)}">Sửa</button>
              <button type="button" class="zine-btn zine-btn--ghost zine-btn--sm" data-sense-action="reset" data-sense-id="${escapeHtml(s.id)}">Về Box 1</button>
              <button type="button" class="zine-btn zine-btn--danger zine-btn--sm" data-sense-action="delete" data-sense-id="${escapeHtml(s.id)}">Xóa</button>
            </div>
          </div>
        `
        )
        .join('')}
    </div>

    ${
      word.related && word.related.length
        ? `
        <div class="detail-block">
          <p class="detail-block__title">MẠNG LƯỚI HỌ HÀNG (WORD CLUSTER)</p>
          <div class="related-row">
            ${word.related
              .map((rel) => {
                const target = allLangWords.find((x) => x.term.toLowerCase() === rel.toLowerCase());
                return `<button type="button" class="zine-chip" data-jump-word="${target ? escapeHtml(target.id) : ''}" data-jump-term="${escapeHtml(rel)}">${escapeHtml(rel)}${target ? ' ↗' : ''}</button>`;
              })
              .join('')}
          </div>
        </div>
      `
        : ''
    }

    <div class="detail-block">
      <p class="detail-block__title">GHI CHÚ KIỂU CỦA TUI (ĐỒNG BỘ THẲNG SANG FLASHCARD)</p>
      <div class="note-box">
        <textarea class="zine-textarea" rows="3" data-note-input="${escapeHtml(word.id)}" placeholder="Viết mẹo nhớ riêng, liên tưởng nhảm nhí hoặc câu tự chế...">${escapeHtml(word.personalNote || '')}</textarea>
        <div class="note-box__foot">
          <span class="mono-xs muted">AUTO-SYNC VỚI MẶT SAU THẺ</span>
          <button type="button" class="zine-btn zine-btn--ink zine-btn--sm" data-save-note="${escapeHtml(word.id)}">Lưu ghi chú</button>
        </div>
      </div>
    </div>
  `;

  // Gắn sự kiện trong container chi tiết
  container.querySelector('[data-detail-speak]')?.addEventListener('click', (e) => {
    speakText(e.currentTarget.dataset.detailSpeak, word.lang);
  });

  container.querySelector('[data-save-note]')?.addEventListener('click', () => {
    const val = container.querySelector('[data-note-input]').value;
    if (!attempt(() => updatePersonalNote(word.id, val))) return;
    sfx.playStamp();
    showToast('Đã lưu ghi chú & đồng bộ sang Flashcard!');
    if (!$('fc-stage').classList.contains('is-hidden')) {
      const cur = ui.studyQueue[ui.studyIndex];
      if (cur && cur.wordId === word.id) {
        const noteWrap = $('card-personal-note');
        $('card-personal-note-text').textContent = val.trim();
        noteWrap.classList.toggle('is-hidden', !val.trim());
      }
    }
  });

  container.querySelectorAll('[data-word-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.wordAction;
      if (action === 'add-sense') openManualModal(getWordById(word.id));
      else if (action === 'edit') openEditWordModal(word.id);
      else handleDeleteWord(word.id);
    });
  });

  container.querySelectorAll('[data-sense-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { senseAction, senseId } = btn.dataset;
      if (senseAction === 'edit') openEditSenseModal(word.id, senseId);
      else if (senseAction === 'reset') handleResetSense(word.id, senseId);
      else handleDeleteSense(word.id, senseId);
    });
  });

  container.querySelectorAll('[data-jump-word]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.jumpWord;
      if (targetId) {
        if (container === $('drawer-body')) {
          renderWordDetailInto($('drawer-body'), getWordById(targetId));
        } else {
          openDictDetail(targetId);
        }
      } else {
        showToast(`Từ "${btn.dataset.jumpTerm}" chưa có trong tủ hiện tại.`);
      }
    });
  });
}

function openDictDetail(wordId) {
  const word = getWordById(wordId);
  if (!word) return;
  ui.dictActiveWordId = wordId;
  $('dict-word-list-panel').classList.add('is-hidden');
  $('dict-detail-panel').classList.remove('is-hidden');
  $('dict-layout').classList.add('is-mobile-content');
  $('btn-detail-dogear').textContent = word.dogEared ? '▲ Đã gấp góc' : 'Gấp góc';
  renderWordDetailInto($('dict-detail-body'), word);
}

function closeDictDetail() {
  ui.dictActiveWordId = null;
  $('dict-detail-panel').classList.add('is-hidden');
  $('dict-word-list-panel').classList.remove('is-hidden');
}

// ==========================================================================
// ĐỒNG BỘ GIAO DIỆN SAU KHI DỮ LIỆU ĐỔI
// ==========================================================================
function syncStudySession() {
  const inStage = !$('fc-stage').classList.contains('is-hidden');
  const inComplete = !$('fc-complete').classList.contains('is-hidden');
  if (!inStage && !inComplete) return;

  const fresh = new Map(getCardsForLang(getSettings().activeLang).map((c) => [c.cardId, c]));
  const refresh = (list) => list.filter((c) => fresh.has(c.cardId)).map((c) => fresh.get(c.cardId));
  const current = ui.studyQueue[ui.studyIndex];
  const removedBefore = ui.studyQueue.slice(0, ui.studyIndex).filter((c) => !fresh.has(c.cardId)).length;

  ui.studyQueue = refresh(ui.studyQueue);
  ui.missedCards = refresh(ui.missedCards);
  ui.studyIndex -= removedBefore;

  if (inComplete) {
    $('btn-retry-missed').classList.toggle('is-hidden', !ui.missedCards.length);
    return;
  }
  if (!ui.studyQueue.length) {
    exitStudyToHub();
    return;
  }

  const wasFlipped = ui.isFlipped;
  const draft = $('card-recall-input').value;
  renderCurrentCard(false);

  // Vẫn là thẻ cũ thì giữ nguyên mặt đang xem và phần đang gõ nháp
  const next = ui.studyQueue[ui.studyIndex];
  if (current && next && next.cardId === current.cardId) {
    $('card-recall-input').value = draft;
    if (wasFlipped) {
      ui.isFlipped = true;
      $('flashcard-el').classList.add('is-flipped');
    }
  }
}

function syncDrawer() {
  if ($('dict-drawer').classList.contains('is-hidden')) return;
  const word = getWordById(ui.drawerWordId);
  if (word) renderWordDetailInto($('drawer-body'), word);
  else $('dict-drawer').classList.add('is-hidden');
}

function syncAfterDataChange() {
  syncStudySession();
  syncDrawer();
  renderFlashcardHub();
  renderDictionary();
}

// ==========================================================================
// CRUD: THÊM · SỬA · XÓA · ĐỔI TÊN · HỌC LẠI
// ==========================================================================
function openManualModal(word = null) {
  $('manual-form').reset();
  hideError($('manual-error'));
  ui.manualLang = word ? word.lang : getSettings().activeLang;

  // Khi thêm nghĩa cho từ đã có: khóa các trường chung đã có dữ liệu
  const shared = {
    'manual-term': word?.term,
    'manual-phonetic': word?.phonetic,
    'manual-extra': word?.extra
  };
  for (const [id, value] of Object.entries(shared)) {
    $(id).value = value || '';
    $(id).readOnly = !!value;
  }

  const sel = ui.dictSelection;
  if (ui.tab === 'dictionary' && sel.type === 'topic') {
    $('manual-topic').value = sel.topic;
    $('manual-subtopic').value = sel.subtopic || '';
  }

  openModal('modal-manual');
  $(word ? 'manual-meaning' : 'manual-term').focus();
}

function submitManualEntry(e) {
  e.preventDefault();
  const errEl = $('manual-error');
  hideError(errEl);

  try {
    const lang = ui.manualLang;
    const knownSenseIds = new Set(getWords(lang).flatMap((w) => w.senses.map((s) => s.id)));
    const { mode, word, sense } = addManualEntry({
      lang,
      term: $('manual-term').value,
      meaning: $('manual-meaning').value,
      phonetic: $('manual-phonetic').value,
      extra: $('manual-extra').value,
      pos: $('manual-pos').value,
      nuance: $('manual-nuance').value,
      topic: $('manual-topic').value,
      subtopic: $('manual-subtopic').value,
      collocations: $('manual-collocations').value,
      examples: $('manual-examples').value,
      related: $('manual-related').value,
      personalNote: $('manual-personal-note').value
    });

    closeModal('modal-manual');
    syncAfterDataChange();
    sfx.playStamp();

    if (mode === 'created') showToast(`Đã thêm từ mới "${word.term}"`);
    else if (knownSenseIds.has(sense.id)) showToast(`Nghĩa này đã có, đã cập nhật vào "${word.term}"`);
    else showToast(`Đã gộp thêm nghĩa mới vào "${word.term}"`);
  } catch (err) {
    showError(errEl, errorMessage(err));
  }
}

function openEditWordModal(wordId) {
  const word = getWordById(wordId);
  if (!word) return;
  ui.editWordId = wordId;
  fillField('edit-word-term', word.term);
  fillField('edit-word-phonetic', word.phonetic);
  fillField('edit-word-extra', word.extra);
  fillField('edit-word-related', (word.related || []).join(', '));
  hideError($('edit-word-error'));
  openModal('modal-edit-word');
  $('edit-word-term').focus();
}

function submitEditWord(e) {
  e.preventDefault();
  const errEl = $('edit-word-error');
  hideError(errEl);

  try {
    const patch = changedFields({
      term: 'edit-word-term',
      phonetic: 'edit-word-phonetic',
      extra: 'edit-word-extra',
      related: 'edit-word-related'
    });
    if (!updateWordMeta(ui.editWordId, patch)) throw new Error('Không tìm thấy mục từ này.');

    closeModal('modal-edit-word');
    syncAfterDataChange();
    sfx.playStamp();
    showToast('Đã lưu thông tin từ');
  } catch (err) {
    showError(errEl, errorMessage(err));
  }
}

function openEditSenseModal(wordId, senseId) {
  const sense = getWordById(wordId)?.senses.find((s) => s.id === senseId);
  if (!sense) return;
  ui.editSense = { wordId, senseId };
  fillField('edit-sense-meaning', sense.meaning);
  fillField('edit-sense-pos', sense.pos);
  fillField('edit-sense-nuance', sense.nuance);
  fillField('edit-sense-topic', sense.topic);
  fillField('edit-sense-subtopic', sense.subtopic);
  fillField('edit-sense-collocations', (sense.collocations || []).join(', '));
  fillField('edit-sense-examples', (sense.examples || []).join('\n'));
  hideError($('edit-sense-error'));
  openModal('modal-edit-sense');
  $('edit-sense-meaning').focus();
}

function submitEditSense(e) {
  e.preventDefault();
  const errEl = $('edit-sense-error');
  hideError(errEl);

  try {
    const patch = changedFields({
      meaning: 'edit-sense-meaning',
      pos: 'edit-sense-pos',
      nuance: 'edit-sense-nuance',
      topic: 'edit-sense-topic',
      subtopic: 'edit-sense-subtopic',
      collocations: 'edit-sense-collocations',
      examples: 'edit-sense-examples'
    });
    const { wordId, senseId } = ui.editSense;
    if (!updateSense(wordId, senseId, patch)) throw new Error('Không tìm thấy lớp nghĩa này.');

    closeModal('modal-edit-sense');
    syncAfterDataChange();
    sfx.playStamp();
    showToast('Đã lưu lớp nghĩa');
  } catch (err) {
    showError(errEl, errorMessage(err));
  }
}

function handleDeleteWord(wordId) {
  const word = getWordById(wordId);
  if (!word) return;
  if (!confirm(`Xóa hẳn từ "${word.term}" cùng ${word.senses.length} lớp nghĩa? Không thể hoàn tác.`)) return;

  attempt(() => {
    deleteWord(wordId);
    syncAfterDataChange();
    showToast(`Đã xóa từ "${word.term}"`);
  });
}

function handleDeleteSense(wordId, senseId) {
  const word = getWordById(wordId);
  const sense = word?.senses.find((s) => s.id === senseId);
  if (!sense) return;
  const lastNote = word.senses.length === 1 ? '\nĐây là nghĩa cuối cùng nên cả từ cũng sẽ bị xóa.' : '';
  if (!confirm(`Xóa nghĩa "${sense.meaning}" của từ "${word.term}"?${lastNote}`)) return;

  attempt(() => {
    const res = deleteSense(wordId, senseId);
    if (!res) throw new Error('Không tìm thấy lớp nghĩa này.');
    syncAfterDataChange();
    showToast(res.wordDeleted ? `Đã xóa từ "${word.term}"` : 'Đã xóa lớp nghĩa');
  });
}

function handleResetSense(wordId, senseId) {
  attempt(() => {
    if (!resetCardProgress(wordId, senseId)) throw new Error('Không tìm thấy thẻ này.');
    syncAfterDataChange();
    sfx.playFlip();
    showToast('Đã đưa thẻ về Box 1');
  });
}

function handleDeleteSource(sourceId) {
  const lang = getSettings().activeLang;
  const name = getSourceName(sourceId);
  if (!confirm(`Xóa file nguồn "${name}" khỏi kệ?`)) return;

  const exclusive = getWords(lang)
    .flatMap((w) => w.senses)
    .filter((s) => s.sourceIds.length === 1 && s.sourceIds[0] === sourceId).length;

  const removeExclusive =
    exclusive > 0 &&
    confirm(
      `Có ${exclusive} lớp nghĩa chỉ thuộc duy nhất file này.\n\nOK: xóa luôn các nghĩa đó (từ hết nghĩa cũng bị xóa).\nHủy: giữ lại toàn bộ từ, chỉ gỡ file nguồn.`
    );

  attempt(() => {
    const res = deleteSource(sourceId, removeExclusive);
    if (!res) throw new Error('Không tìm thấy file nguồn này.');
    syncAfterDataChange();
    showToast(
      removeExclusive
        ? `Đã xóa file, ${res.removedSenses} nghĩa và ${res.removedWords} từ`
        : `Đã xóa file nguồn "${name}"`
    );
  });
}

function handleDeleteLanguage() {
  const code = getSettings().activeLang;
  const meta = getLanguageMeta(code);
  if (getLanguages().length <= 1) {
    showToast('Phải giữ lại ít nhất 1 kệ ngôn ngữ.');
    return;
  }

  const stats = getLangStats(code);
  const ok = confirm(
    `⚠ XÓA KỆ ${meta.label} · ${meta.name}?\n\nSẽ mất vĩnh viễn ${stats.totalWords} từ, ${stats.totalCards} thẻ (kèm tiến độ ôn) và ${getSources(code).length} file nguồn.\nKhông thể hoàn tác. Nên bấm "Xuất toàn bộ tủ" trước.`
  );
  if (!ok) return;

  attempt(() => {
    if (!deleteLanguage(code)) throw new Error('Không tìm thấy kệ ngôn ngữ này.');
    ui.dictSelection = { type: 'all', topic: null, subtopic: null, sourceId: null };
    ui.expressOffset = 0;
    closeDictDetail();
    closeModal('dict-drawer');
    closeModal('backup-modal');
    renderLanguages();
    exitStudyToHub();
    renderDictionary();
    sfx.playStamp();
    showToast(`Đã xóa kệ ${meta.label} · ${meta.name}`);
  });
}

function handleRenameTopic() {
  const sel = ui.dictSelection;
  if (sel.type !== 'topic' || sel.subtopic) return;

  const oldTopic = sel.topic;
  const input = prompt(`Đổi tên chủ đề "${oldTopic}" thành:`, oldTopic);
  if (input === null) return;

  let nextTopic = input.trim().normalize('NFC');
  if (nextTopic === oldTopic) return;

  const lang = getSettings().activeLang;
  const twin = buildTopicTree(lang).find(
    (n) => n.name !== oldTopic && n.name.toLowerCase() === nextTopic.toLowerCase()
  );
  if (twin) {
    if (!confirm(`Chủ đề "${twin.name}" đã tồn tại. Gộp "${oldTopic}" vào đó?`)) return;
    nextTopic = twin.name;
  }

  attempt(() => {
    const changed = renameTopic(lang, oldTopic, nextTopic);
    ui.dictSelection = { ...sel, topic: nextTopic };
    syncAfterDataChange();
    showToast(`Đã đổi chủ đề cho ${changed} lớp nghĩa`);
  });
}

// ==========================================================================
// IMPORT MODAL & TRẠM KIỂM DUYỆT
// ==========================================================================
function openImportModal() {
  renderLanguages();
  $('import-step-input').classList.remove('is-hidden');
  $('import-step-review').classList.add('is-hidden');
  $('import-error').classList.add('is-hidden');
  $('import-modal').classList.remove('is-hidden');
}

function closeImportModal() {
  $('import-modal').classList.add('is-hidden');
}

function formatWarning({ line, reason, raw }) {
  return `${line ? `Dòng ${line}: ` : ''}${reason}${raw ? ` (${raw.slice(0, 60)})` : ''}`;
}

function importWarningsHtml() {
  const warnings = ui.importWarnings;
  if (!warnings.length) return '';
  const rows = warnings
    .slice(0, 5)
    .map((w) => `<div class="mono-xs">${escapeHtml(formatWarning(w))}</div>`)
    .join('');
  const more = warnings.length > 5 ? `<div class="mono-xs">… và ${warnings.length - 5} cảnh báo khác</div>` : '';
  return `<details class="error-box"><summary>⚠ ${warnings.length} cảnh báo khi đọc dữ liệu</summary>${rows}${more}</details>`;
}

function renderReviewList() {
  const all = ui.reviewItems;
  const attention = all.filter((i) => i.status === 'polysemy');
  const dups = all.filter((i) => i.status === 'duplicate');

  $('rev-count-all').textContent = all.length;
  $('rev-count-attention').textContent = attention.length;
  $('rev-count-dup').textContent = dups.length;

  const selectedCount = all.filter((i) => i.checked).length;
  $('rev-selected-summary').textContent = `ĐANG CHỌN ${selectedCount} / ${all.length}`;

  let visible = all;
  if (ui.reviewFilter === 'attention') visible = attention;
  else if (ui.reviewFilter === 'duplicate') visible = dups;

  const list = $('import-review-list');
  if (!visible.length) {
    list.innerHTML = `${importWarningsHtml()}<div class="empty-box">Không có mục nào trong bộ lọc này.</div>`;
    return;
  }

  list.innerHTML = importWarningsHtml() + visible
    .map((item) => {
      const badgeLabel =
        item.status === 'new' ? 'MỚI TINH' : item.status === 'polysemy' ? 'ĐA NGHĨA · GỘP TỪ ĐIỂN' : 'TRÙNG LẶP';
      return `
        <div class="rev-item ${item.checked ? '' : 'is-off'}" data-rev-idx="${item.idx}">
          <input type="checkbox" class="rev-check" ${item.checked ? 'checked' : ''} />
          <div class="rev-item__body">
            <div class="rev-item__top">
              <strong>${escapeHtml(item.term)} <span class="mono-xs muted">${escapeHtml(item.phonetic)}</span></strong>
              <span class="tag ${item.status === 'polysemy' ? 'tag--accent' : ''}">${badgeLabel}</span>
            </div>
            <div class="muted" style="font-size:0.84rem">${escapeHtml(item.meaning)}</div>
            <div class="mono-xs muted">${escapeHtml(item.note)}</div>
            <div class="rev-item__inputs">
              <input type="text" class="zine-input rev-topic" value="${escapeHtml(item.topic)}" placeholder="Chủ đề lớn" />
              <input type="text" class="zine-input rev-subtopic" value="${escapeHtml(item.subtopic)}" placeholder="Nhánh con (tùy chọn)" />
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('.rev-item').forEach((row) => {
    const idx = Number(row.dataset.revIdx);
    const target = ui.reviewItems[idx];
    row.querySelector('.rev-check').addEventListener('change', (e) => {
      target.checked = e.target.checked;
      renderReviewList();
    });
    row.querySelector('.rev-topic').addEventListener('input', (e) => {
      target.topic = e.target.value;
    });
    row.querySelector('.rev-subtopic').addEventListener('input', (e) => {
      target.subtopic = e.target.value;
    });
  });
}

// ==========================================================================
// PRINT ZINE 2 CỘT (@media print)
// ==========================================================================
function printCurrentZine() {
  const lang = getSettings().activeLang;
  const meta = getLanguageMeta(lang);
  const words = ui.tab === 'dictionary' ? getFilteredDictWords() : getWords(lang);

  $('print-sheet').innerHTML = `
    <div class="print-head">
      <h1>NOTEKA · ${escapeHtml(meta.label)} ${escapeHtml(meta.name)}</h1>
      <span>${words.length} mục từ · In ngày ${new Date().toLocaleDateString('vi-VN')}</span>
    </div>
    <div class="print-cols">
      ${words
        .map(
          (w) => `
          <div class="print-card">
            <strong>${escapeHtml(w.term)}</strong>
            ${w.phonetic ? ` <em>${escapeHtml(w.phonetic)}</em>` : ''}
            ${w.extra ? ` [${escapeHtml(w.extra)}]` : ''}
            <div>${w.senses.map((s) => `• <b>(${escapeHtml(s.topic)})</b> ${escapeHtml(s.meaning)}`).join('<br/>')}</div>
          </div>
        `
        )
        .join('')}
    </div>
  `;
  window.print();
}

// ==========================================================================
// BIND ALL EVENTS & BOOTSTRAP
// ==========================================================================
function bindEvents() {
  // Chuyển Tab (Spine + Bottom Nav)
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Đổi màu mực Risograph
  document.querySelectorAll('.riso-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      attempt(() => updateSettings({ theme: dot.dataset.theme }));
      syncSettingsUI();
      sfx.playTick();
    });
  });

  // Bật / tắt âm thanh SFX
  const toggleSound = () => {
    const next = !getSettings().sound;
    if (!attempt(() => updateSettings({ sound: next }))) return;
    syncSettingsUI();
    if (next) sfx.playTick();
    showToast(next ? 'Đã bật âm thanh giấy & con dấu' : 'Đã tắt âm thanh');
  };
  $('btn-sound-toggle').addEventListener('click', toggleSound);
  $('mobile-sound-toggle').addEventListener('click', toggleSound);

  // In Zine
  $('btn-print-zine').addEventListener('click', printCurrentZine);
  $('btn-print-dict').addEventListener('click', printCurrentZine);
  $('btn-mobile-print').addEventListener('click', () => {
    $('backup-modal').classList.add('is-hidden');
    printCurrentZine();
  });

  // Chọn kệ ngôn ngữ
  $('lang-strip').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lang]');
    if (!btn) return;
    if (!attempt(() => updateSettings({ activeLang: btn.dataset.lang }))) return;
    ui.dictSelection = { type: 'all', topic: null, subtopic: null, sourceId: null };
    closeDictDetail();
    ui.expressOffset = 0;
    renderLanguages();
    exitStudyToHub();
    renderDictionary();
    sfx.playTick();
  });

  // Mở modal Thêm ngôn ngữ
  $('btn-add-lang').addEventListener('click', () => $('lang-modal').classList.remove('is-hidden'));
  $('btn-close-lang').addEventListener('click', () => $('lang-modal').classList.add('is-hidden'));
  $('btn-cancel-lang').addEventListener('click', () => $('lang-modal').classList.add('is-hidden'));

  $('lang-form').addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      const schema = document.querySelector('input[name="lang-schema"]:checked')?.value || 'standard';
      const added = addLanguage({
        code: $('new-lang-code').value,
        name: $('new-lang-name').value,
        speech: $('new-lang-speech').value,
        schema
      });
      $('lang-form').reset();
      $('lang-modal').classList.add('is-hidden');
      renderLanguages();
      exitStudyToHub();
      renderDictionary();
      sfx.playStamp();
      showToast(`Đã mở kệ ${added.label} · ${added.name}!`);
    } catch (err) {
      showToast(errorMessage(err));
    }
  });

  // Thêm / sửa từ thủ công
  $('btn-open-manual').addEventListener('click', () => openManualModal());
  $('manual-form').addEventListener('submit', submitManualEntry);
  $('edit-word-form').addEventListener('submit', submitEditWord);
  $('edit-sense-form').addEventListener('submit', submitEditSense);

  [
    ['btn-close-manual', 'modal-manual'],
    ['btn-cancel-manual', 'modal-manual'],
    ['btn-close-edit-word', 'modal-edit-word'],
    ['btn-cancel-edit-word', 'modal-edit-word'],
    ['btn-close-edit-sense', 'modal-edit-sense'],
    ['btn-cancel-edit-sense', 'modal-edit-sense']
  ].forEach(([buttonId, modalId]) => {
    $(buttonId).addEventListener('click', () => closeModal(modalId));
  });

  // Đổi tên chủ đề & xóa kệ
  $('btn-rename-topic').addEventListener('click', handleRenameTopic);
  $('btn-delete-lang').addEventListener('click', handleDeleteLanguage);

  // Flashcard Hub Controls
  document.querySelectorAll('[data-deck-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.deckMode = btn.dataset.deckMode;
      document.querySelectorAll('[data-deck-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderFlashcardHub();
    });
  });

  $('btn-study-due').addEventListener('click', () => {
    const cards = getCardsForLang(getSettings().activeLang);
    const due = cards.filter((c) => c.isDue);
    startStudySession(due.length ? due : cards, due.length ? 'Tất cả thẻ đến hạn' : 'Ôn tổng hợp toàn kệ');
  });

  $('leitner-strip').addEventListener('click', (e) => {
    const boxBtn = e.target.closest('[data-box]');
    if (!boxBtn) return;
    const b = Number(boxBtn.dataset.box);
    const cards = getCardsForLang(getSettings().activeLang).filter((c) => c.box === b);
    startStudySession(cards, `Ngăn Leitner 0${b}`);
  });

  // Express Strip redaction click & refresh
  $('express-strip').addEventListener('click', (e) => {
    const bar = e.target.closest('.redact-bar');
    if (bar) {
      bar.classList.toggle('is-revealed');
      sfx.playTick();
    }
  });

  $('btn-refresh-express').addEventListener('click', () => {
    ui.expressOffset += 1;
    renderExpressStrip(getCardsForLang(getSettings().activeLang));
    sfx.playTick();
  });

  // Study Stage Controls
  setupCardSwipe();
  $('btn-exit-study').addEventListener('click', exitStudyToHub);
  $('btn-back-to-hub').addEventListener('click', exitStudyToHub);
  $('btn-retry-missed').addEventListener('click', () => {
    startStudySession(ui.missedCards, `Cứu từ quên · ${ui.studyTitle}`);
  });

  $('btn-flip-mode').addEventListener('click', () => {
    const next = getSettings().flipMode === 'shutter' ? 'cardstock' : 'shutter';
    if (!attempt(() => updateSettings({ flipMode: next }))) return;
    syncSettingsUI();
    sfx.playTick();
  });

  $('btn-toggle-phonetic').addEventListener('click', () => {
    ui.showPhonetic = !ui.showPhonetic;
    $('btn-toggle-phonetic').textContent = ui.showPhonetic ? 'Âm: Bật' : 'Âm: Tắt';
    $('btn-toggle-phonetic').setAttribute('aria-pressed', String(ui.showPhonetic));
    const card = ui.studyQueue[ui.studyIndex];
    if (card) $('card-phonetic').classList.toggle('is-hidden', !ui.showPhonetic || !card.phonetic);
  });

  $('btn-speak-word').addEventListener('click', (e) => {
    e.stopPropagation();
    const card = ui.studyQueue[ui.studyIndex];
    if (card) speakText(card.term, card.lang);
  });

  $('btn-dogear').addEventListener('click', (e) => {
    e.stopPropagation();
    const card = ui.studyQueue[ui.studyIndex];
    if (!card) return;
    attempt(() => {
      const folded = toggleDogEar(card.wordId);
      card.dogEared = folded;
      $('btn-dogear').classList.toggle('is-folded', folded);
      $('btn-dogear').setAttribute('aria-pressed', String(folded));
      sfx.playFlip();
      showToast(folded ? 'Đã gấp góc đánh dấu từ khó' : 'Đã mở phẳng góc thẻ');
    });
  });

  $('corner-peek').addEventListener('click', (e) => {
    e.stopPropagation();
    $('corner-peek').classList.toggle('is-peeking');
    sfx.playTick();
  });

  $('card-recall-input').addEventListener('input', () => sfx.playTick());

  document.querySelectorAll('[data-grade]').forEach((btn) => {
    btn.addEventListener('click', () => handleGrade(Number(btn.dataset.grade)));
  });

  // Ngăn kéo Từ điển nhanh từ mặt sau Flashcard
  $('btn-open-dict-drawer').addEventListener('click', (e) => {
    e.stopPropagation();
    const card = ui.studyQueue[ui.studyIndex];
    if (!card) return;
    const word = getWordById(card.wordId);
    if (!word) return;
    renderWordDetailInto($('drawer-body'), word);
    $('dict-drawer').classList.remove('is-hidden');
  });

  $('btn-close-drawer').addEventListener('click', () => $('dict-drawer').classList.add('is-hidden'));
  $('dict-drawer').addEventListener('click', (e) => {
    if (e.target === $('dict-drawer')) $('dict-drawer').classList.add('is-hidden');
  });

  // Dictionary Controls
  $('dict-search').addEventListener('input', (e) => {
    ui.dictSearch = e.target.value;
    $('btn-clear-search').classList.toggle('is-hidden', !ui.dictSearch);
    renderDictionary();
  });

  $('btn-clear-search').addEventListener('click', () => {
    ui.dictSearch = '';
    $('dict-search').value = '';
    $('btn-clear-search').classList.add('is-hidden');
    renderDictionary();
  });

  document.querySelectorAll('[data-dict-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      ui.dictFilter = chip.dataset.dictFilter;
      document.querySelectorAll('[data-dict-filter]').forEach((c) => c.classList.toggle('is-active', c === chip));
      closeDictDetail();
      renderDictionary();
    });
  });

  // Bôi đen kiểm duyệt (Redaction Mode + Domino Reveal)
  $('btn-toggle-redaction').addEventListener('click', () => {
    ui.redacted = !ui.redacted;
    const btn = $('btn-toggle-redaction');
    btn.textContent = ui.redacted ? 'Bôi đen dò bài: Bật' : 'Bôi đen dò bài: Tắt';
    btn.setAttribute('aria-pressed', String(ui.redacted));
    $('btn-reveal-all-redaction').classList.toggle('is-hidden', !ui.redacted);
    $('dict-word-list').classList.toggle('is-redacted', ui.redacted);
    $('dict-word-list').querySelectorAll('.redact-bar').forEach((b) => b.classList.remove('is-revealed'));
    sfx.playTick();
  });

  $('btn-reveal-all-redaction').addEventListener('click', () => {
    const bars = $('dict-word-list').querySelectorAll('.redact-bar:not(.is-revealed)');
    bars.forEach((bar, i) => {
      setTimeout(() => {
        bar.classList.add('is-revealed');
        if (i % 3 === 0) sfx.playTick();
      }, i * 38);
    });
  });

  // Cây chủ đề & kệ nguồn
  $('dict-sidebar').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.deleteSource) {
      handleDeleteSource(btn.dataset.deleteSource);
      return;
    }
    if (btn.dataset.treeAll) {
      ui.dictSelection = { type: 'all', topic: null, subtopic: null, sourceId: null };
    } else if (btn.dataset.treeTopic) {
      ui.dictSelection = {
        type: 'topic',
        topic: btn.dataset.treeTopic,
        subtopic: btn.dataset.treeSub || null,
        sourceId: null
      };
    } else if (btn.dataset.treeSource) {
      ui.dictSelection = { type: 'source', topic: null, subtopic: null, sourceId: btn.dataset.treeSource };
    }
    closeDictDetail();
    $('dict-layout').classList.add('is-mobile-content');
    renderDictionary();
  });

  $('btn-mobile-back-tree').addEventListener('click', () => {
    $('dict-layout').classList.remove('is-mobile-content');
  });

  $('dict-word-list').addEventListener('click', (e) => {
    if (ui.redacted) {
      const bar = e.target.closest('.redact-bar');
      if (bar) {
        bar.classList.toggle('is-revealed');
        sfx.playTick();
        return;
      }
    }
    const row = e.target.closest('.lex-row');
    if (row) openDictDetail(row.dataset.wordId);
  });

  $('btn-detail-back').addEventListener('click', closeDictDetail);

  $('btn-detail-dogear').addEventListener('click', () => {
    if (!ui.dictActiveWordId) return;
    attempt(() => {
      const folded = toggleDogEar(ui.dictActiveWordId);
      $('btn-detail-dogear').textContent = folded ? '▲ Đã gấp góc' : 'Gấp góc';
      sfx.playFlip();
      renderDictionary();
    });
  });

  $('btn-detail-study-one').addEventListener('click', () => {
    if (!ui.dictActiveWordId) return;
    const cards = getCardsForLang(getSettings().activeLang).filter((c) => c.wordId === ui.dictActiveWordId);
    switchTab('flashcard');
    startStudySession(cards, cards[0]?.term || 'Ôn nhanh');
  });

  $('btn-study-branch').addEventListener('click', () => {
    const words = getFilteredDictWords();
    const wordIds = new Set(words.map((w) => w.id));
    const cards = getCardsForLang(getSettings().activeLang).filter((c) => wordIds.has(c.wordId));
    switchTab('flashcard');
    startStudySession(cards, $('dict-list-title').textContent);
  });

  // Import Modal & Trạm kiểm duyệt
  $('btn-open-import').addEventListener('click', openImportModal);
  $('btn-mobile-import').addEventListener('click', openImportModal);
  $('btn-close-import').addEventListener('click', closeImportModal);
  $('btn-cancel-import').addEventListener('click', closeImportModal);

  $('btn-fill-sample-json').addEventListener('click', () => {
    $('import-source-name').value = 'File 03 · Gói thử đa nghĩa & Động vật';
    if (getLanguages().some((l) => l.code === 'en')) $('import-lang').value = 'en';
    $('import-json-input').value = JSON.stringify(SAMPLE_IMPORT_JSON, null, 2);
    $('import-error').classList.add('is-hidden');
  });

  $('btn-copy-ai-prompt').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(AI_IMPORT_PROMPT);
      showToast('Đã copy Prompt bóc file cho AI!');
    } catch {
      showToast('Trình duyệt chặn clipboard — hãy cho phép quyền copy.');
    }
  });

  const handleFileLoad = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      $('import-json-input').value = String(reader.result || '');
      if (!$('import-source-name').value) {
        $('import-source-name').value = file.name.replace(/\.[^.]+$/, '');
      }
      showToast(`Đã đọc file "${file.name}"`);
    };
    reader.readAsText(file);
  };

  $('import-file-input').addEventListener('change', (e) => handleFileLoad(e.target.files[0]));

  const dz = $('import-dropzone');
  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('is-dragover');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('is-dragover');
    handleFileLoad(e.dataTransfer.files[0]);
  });

  $('btn-parse-import').addEventListener('click', () => {
    const errEl = $('import-error');
    hideError(errEl);
    try {
      const { items, warnings } = parseSmartInput($('import-json-input').value);
      if (!items.length) {
        const detail = warnings.slice(0, 3).map(formatWarning).join(' · ');
        throw new Error(`Không đọc được từ nào. ${detail}`);
      }
      ui.importWarnings = warnings;
      ui.reviewItems = analyzeImportPayload(items, $('import-lang').value);
      ui.reviewFilter = 'all';
      document.querySelectorAll('[data-review-filter]').forEach((c) =>
        c.classList.toggle('is-active', c.dataset.reviewFilter === 'all')
      );
      $('import-step-input').classList.add('is-hidden');
      $('import-step-review').classList.remove('is-hidden');
      renderReviewList();
    } catch (err) {
      showError(errEl, errorMessage(err));
    }
  });

  document.querySelectorAll('[data-review-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      ui.reviewFilter = chip.dataset.reviewFilter;
      document.querySelectorAll('[data-review-filter]').forEach((c) => c.classList.toggle('is-active', c === chip));
      renderReviewList();
    });
  });

  $('btn-import-back').addEventListener('click', () => {
    $('import-step-review').classList.add('is-hidden');
    $('import-step-input').classList.remove('is-hidden');
  });

  $('btn-commit-import').addEventListener('click', () => {
    attempt(() => {
      const lang = $('import-lang').value;
      const res = commitImport({
        sourceName: $('import-source-name').value,
        lang,
        reviewedItems: ui.reviewItems.map((item) => ({
          ...item,
          topic: item.topic.trim() || 'Chưa phân loại',
          subtopic: item.subtopic.trim()
        }))
      });
      updateSettings({ activeLang: lang });
      closeImportModal();
      renderLanguages();
      exitStudyToHub();
      renderDictionary();
      sfx.playStamp();
      showToast(`Đã chốt: +${res.addedNew} mới · ${res.mergedPoly} gộp đa nghĩa · ${res.taggedDup} gắn nhãn nguồn`);
    });
  });

  // Backup / Mobile Menu Modal
  const openBackup = () => $('backup-modal').classList.remove('is-hidden');
  $('btn-open-backup').addEventListener('click', openBackup);
  $('btn-mobile-menu').addEventListener('click', openBackup);
  $('btn-close-backup').addEventListener('click', () => $('backup-modal').classList.add('is-hidden'));

  $('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([exportBackupJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noteka-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Đã xuất file sao lưu tủ Noteka (.json)');
  });

  $('import-backup-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importBackupJSON(String(reader.result || ''));
        $('backup-modal').classList.add('is-hidden');
        syncSettingsUI();
        renderLanguages();
        exitStudyToHub();
        renderDictionary();
        sfx.playStamp();
        showToast('Đã khôi phục toàn bộ tủ dữ liệu!');
      } catch (err) {
        showToast(errorMessage(err));
      }
    };
    reader.readAsText(file);
  });

  $('btn-reset-data').addEventListener('click', () => {
    if (!confirm('Khôi phục lại toàn bộ dữ liệu mẫu ban đầu của Noteka?')) return;
    attempt(() => {
      resetState();
      $('backup-modal').classList.add('is-hidden');
      syncSettingsUI();
      renderLanguages();
      exitStudyToHub();
      renderDictionary();
      showToast('Đã khôi phục dữ liệu mẫu!');
    });
  });

  // Phím tắt bàn phím khi đang học Flashcard
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      // Đang mở modal thêm/sửa thì chỉ đóng modal đó, giữ nguyên ngăn kéo phía sau
      const openCrud = CRUD_MODALS.find((id) => !$(id).classList.contains('is-hidden'));
      if (openCrud) {
        closeModal(openCrud);
        return;
      }
      $('dict-drawer').classList.add('is-hidden');
      $('import-modal').classList.add('is-hidden');
      $('lang-modal').classList.add('is-hidden');
      $('backup-modal').classList.add('is-hidden');
      return;
    }

    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (document.querySelector('.backdrop:not(.is-hidden)')) return;
    if (ui.tab !== 'flashcard' || $('fc-stage').classList.contains('is-hidden')) return;

    if (e.code === 'Space') {
      e.preventDefault();
      flipCurrentCard();
    } else if (e.key === '1' || e.key === '2' || e.key === '3') {
      handleGrade(Number(e.key));
    } else if (e.key.toLowerCase() === 'd') {
      $('btn-dogear').click();
    } else if (e.key.toLowerCase() === 's') {
      $('btn-speak-word').click();
    }
  });
}

// ---------- Init ----------
syncSettingsUI();
renderLanguages();
bindEvents();
renderFlashcardHub();
renderDictionary();
