// NOTEKA v1.5 — Vocab Post Feed · Spoiler 0fr->1fr · Double-tap Pixel · Pet Mini · Hóa đơn · Sổ tem.
// Tuyệt đối không dùng innerHTML.
import {
  getState, getLanguageMeta, getFeedSession, getDailyProgress, claimTodaySessionBonus,
  reviewCard, undoLastReview, addCardNote, togglePinNote, toggleDogEar, setCardStamp,
  softDeleteCard, restoreCard, updateSense, hasSampleCards, installStarterPack,
  removeSampleCards, STARTER_PACKS
} from './store.js';
import { dayKey, statusOf, attachCardGestures, DAILY_TARGET_CAP } from './logic.js';
import { saveImageFile, getImageUrl } from './media.js';
import { playWordAudio, hasSpeechSupport, peekAudioUrl, buildRubyFragment } from './lookup.js';
import { shareReceiptImage } from './pro5.js';

const DOGEAR_TOPIC = '__dogear__';
const QUICK_INBOX_TOPIC = '__inbox__';
const PAGE_SIZE = 40;
const TOAST_MS = 4000;
const ONBOARD_KEY = 'noteka_v15_gesture_seen';

const STATUS_META = {
  new: { label: 'Mới toanh', dot: '●', cls: 'is-new' },
  due: { label: 'Sắp quên', dot: '◆', cls: 'is-due' },
  learning: { label: 'Đang học', dot: '▲', cls: 'is-learning' },
  known: { label: 'Đã thuộc', dot: '★', cls: 'is-known' }
};

const PET_MOOD_TEXT = {
  sleep: 'Ngủ gật (Zzz)',
  walk: 'Đi dạo vui vẻ',
  party: 'Nhảy tung tăng'
};

const view = {
  feed: null, grid: null, stories: null,
  opts: { topic: 'all', lang: 'all', search: '' },
  showAll: false, limit: PAGE_SIZE, uid: '', day: ''
};

// Trạng thái phiên lướt 12 thẻ
const session = {
  lang: 'all',
  day: '',
  ids: [],          // 12 id gốc của phiên
  queue: [],        // hàng đợi hiển thị (có thể chèn lại 1 lần khi bấm "Ôn lại sau")
  requeued: new Set(),
  scored: new Map(), // cardId -> { action, coins, isCrit }
  bonusAwarded: 0,   // +Xu thưởng chốt phiên, ghi tại scoreCard()
  hideReceiptNote: false,
  finishedToday: false,
  staggerNext: true
};

const revealed = new Set();
const openComments = new Set();
const commentDrafts = new Map();
const gestureCleanups = [];

let toastTimer = 0;
let toastRemaining = TOAST_MS;
let toastStartedAt = 0;
let toastPaused = false;
let fileInput = null;
let stampTarget = null;
let bound = false;
let renderQueued = false;

// ---------- Tiện ích DOM ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, label, onClick) {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

const activeCards = () => getState().cards.filter((c) => !c.deletedAt);
const findCard = (cardId) => activeCards().find((c) => c.id === cardId) || null;
const inLang = (card) => view.opts.lang === 'all' || card.lang === view.opts.lang;
const isBrowsing = () =>
  view.showAll ||
  !!view.opts.search ||
  view.opts.topic !== 'all';

function matchesFilter(card) {
  const { topic, search } = view.opts;
  if (!inLang(card)) return false;
  if (topic === DOGEAR_TOPIC && !card.dogEared) return false;
  if (topic === QUICK_INBOX_TOPIC && !card.needsMeaning) return false;
  if (topic !== 'all' && topic !== DOGEAR_TOPIC && topic !== QUICK_INBOX_TOPIC && card.topic !== topic) {
    return false;
  }
  if (!search) return true;
  return [card.word, card.phonetic, card.meaning, card.personalNote]
    .some((v) => String(v || '').normalize('NFC').toLocaleLowerCase('vi').includes(search));
}

function shouldShowOnboardHint() {
  try { return !localStorage.getItem(ONBOARD_KEY); } catch { return false; }
}

function markOnboardSeen() {
  try { localStorage.setItem(ONBOARD_KEY, '1'); } catch { /* bỏ qua */ }
}

// ---------- Pixel Pet Mini 32x32 (SVG sắc nét, không dùng innerHTML) ----------
function createPetMiniSvg(mood) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '32');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('pixel-sprite', 'pet-mini-svg', `is-${mood}`);

  const rect = (x, y, w, h, fill) => {
    const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', String(x));
    r.setAttribute('y', String(y));
    r.setAttribute('width', String(w));
    r.setAttribute('height', String(h));
    r.setAttribute('fill', fill);
    svg.appendChild(r);
  };

  // Tai cún pixel
  rect(3, 2, 2, 3, '#D98A4E');
  rect(11, 2, 2, 3, '#D98A4E');
  // Đầu & thân
  rect(4, 4, 8, 7, '#F3B67A');
  rect(5, 7, 6, 4, '#FFF3DF'); // má trắng
  // Chân
  rect(4, 11, 2, 3, '#D98A4E');
  rect(10, 11, 2, 3, '#D98A4E');
  // Mũi
  rect(7, 8, 2, 1, '#3A1D2E');

  if (mood === 'sleep') {
    // Mắt nhắm + dấu Z
    rect(5, 6, 2, 1, '#3A1D2E');
    rect(9, 6, 2, 1, '#3A1D2E');
    rect(12, 1, 3, 1, 'currentColor');
    rect(13, 2, 1, 1, 'currentColor');
    rect(12, 3, 3, 1, 'currentColor');
  } else if (mood === 'party') {
    // Mắt cười ^^ + sao lấp lánh
    rect(5, 6, 1, 1, '#3A1D2E');
    rect(6, 5, 1, 1, '#3A1D2E');
    rect(9, 5, 1, 1, '#3A1D2E');
    rect(10, 6, 1, 1, '#3A1D2E');
    rect(7, 9, 2, 1, '#C2286B'); // miệng cười
    rect(1, 2, 1, 1, '#FFD23F');
    rect(14, 1, 1, 1, '#FFD23F');
    rect(14, 5, 1, 1, '#FFD23F');
  } else {
    // Đi dạo vui vẻ
    rect(5, 6, 1, 2, '#3A1D2E');
    rect(10, 6, 1, 2, '#3A1D2E');
    rect(6, 9, 4, 1, '#C2286B');
  }
  return svg;
}

// ---------- Hiệu ứng Tim & 5 Hạt Pixel khi Double-tap ----------
function spawnPixelHeartBurst(x, y, { isCrit = false } = {}) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const cx = Number.isFinite(x) ? x : window.innerWidth / 2;
  const cy = Number.isFinite(y) ? y : window.innerHeight / 2;

  const heart = el('span', `tap-heart${isCrit ? ' is-crit' : ''}`, isCrit ? '★x2' : '♥');
  heart.style.left = `${cx}px`;
  heart.style.top = `${cy}px`;
  document.body.append(heart);
  setTimeout(() => heart.remove(), reduced ? 200 : 520);

  if (reduced) return;
  const offsets = [
    [-26, -24], [26, -22], [-30, 6], [28, 10], [0, -34]
  ];
  offsets.forEach(([dx, dy]) => {
    const p = el('span', 'pixel-particle');
    p.style.left = `${cx}px`;
    p.style.top = `${cy}px`;
    p.style.setProperty('--dx', `${dx}px`);
    p.style.setProperty('--dy', `${dy}px`);
    document.body.append(p);
    setTimeout(() => p.remove(), 460);
  });
}

// ---------- Tem ảnh ----------
async function fillStamp(slot, card) {
  const imageId = card.stampImageId || '';
  slot.dataset.imageId = imageId;
  slot.replaceChildren(el('span', 'stamp-placeholder', '＋ Tem'));
  if (!imageId) return;
  const url = await getImageUrl(imageId);
  if (!url || slot.dataset.imageId !== imageId) return;
  const img = el('img', 'card-stamp-img');
  img.src = url;
  img.alt = `Tem của từ ${card.word}`;
  slot.replaceChildren(img);
}

async function saveStamp(cardId, file) {
  if (!file || (file.type && !file.type.startsWith('image/'))) return showToast('Hãy chọn một file ảnh.');
  const { uid } = getState();
  const imageId = `stamp_${uid}_${cardId}`;
  try {
    await saveImageFile(imageId, file);
    if (getState().uid === uid) setCardStamp(cardId, imageId);
  } catch (error) {
    console.warn('[feed] Không lưu được tem:', error);
    showToast(error?.message || 'Không lưu được ảnh.');
  }
}

function openStampPicker(cardId) {
  if (!fileInput) {
    fileInput = el('input', 'stamp-file-input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.hidden = true;
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) void saveStamp(stampTarget, file);
    });
    document.body.append(fileInput);
  }
  stampTarget = cardId;
  fileInput.click();
}

function buildStampSlot(card) {
  const slot = button('card-stamp-slot', '', () => openStampPicker(card.id));
  slot.setAttribute('aria-label', `Gắn tem ảnh cho từ ${card.word}`);
  slot.title = 'Chọn ảnh, hoặc chọn thẻ rồi nhấn Ctrl+V';
  return slot;
}

function onPaste(event) {
  const active = document.activeElement;
  if (!active || active.matches('input, textarea, [contenteditable="true"]')) return;
  const node = active.closest('[data-card-id]');
  if (!node) return;
  const file = [...(event.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
  if (!file) return;
  event.preventDefault();
  void saveStamp(node.dataset.cardId, file);
}

// ---------- Quản lý phiên 12 thẻ ----------
function startNewSession({ stagger = true } = {}) {
  const today = dayKey();
  const picked = getFeedSession({ lang: view.opts.lang, size: DAILY_TARGET_CAP });
  session.lang = view.opts.lang;
  session.day = today;
  session.ids = picked.map((c) => c.id);
  session.queue = [...session.ids];
  session.requeued.clear();
  session.scored.clear();
  session.bonusAwarded = 0;
  session.finishedToday = false;
  session.staggerNext = stagger;
  revealed.clear();
}

function ensureSession() {
  const today = dayKey();
  if (session.day !== today || session.lang !== view.opts.lang || !session.ids.length) {
    startNewSession({ stagger: true });
    return;
  }
  // Loại bỏ các thẻ vừa bị xóa khỏi hàng đợi hiện tại
  const validIds = new Set(activeCards().filter(inLang).map((c) => c.id));
  session.ids = session.ids.filter((id) => validIds.has(id));
  session.queue = session.queue.filter((id) => validIds.has(id));
  if (!session.ids.length && validIds.size > 0) {
    startNewSession({ stagger: true });
  }
}

// ---------- Thanh Tiến độ + Pet Mini đầu Feed ----------
function buildFeedProgressBar() {
  const progress = getDailyProgress();
  const bar = el('section', 'feed-progress-bar window-card');
  bar.setAttribute('aria-label', 'Tiến độ ôn từ hôm nay');

  const petBtn = el('button', 'pet-mini-btn');
  petBtn.type = 'button';
  petBtn.setAttribute('aria-label', `Pet đang ${PET_MOOD_TEXT[progress.petMood]} — Chạm để mở Pro5`);
  petBtn.title = `Pet: ${PET_MOOD_TEXT[progress.petMood]}`;
  petBtn.append(createPetMiniSvg(progress.petMood));
  petBtn.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('noteka:navigate', { detail: { tab: 'me' } }));
  });

  const info = el('div', 'feed-progress-info');
  const topRow = el('div', 'feed-progress-row');
  const target = progress.target || DAILY_TARGET_CAP;
  const countText = el('span', 'feed-progress-count', `${progress.count} / ${target} từ hôm nay`);
  const coinsBadge = el('span', 'coin-pill pixel-num', `🪙 ${progress.coins} Xu`);
  topRow.append(countText, coinsBadge);

  const track = el('div', 'progress-track');
  const fill = el('div', 'progress-fill');
  const pct = target > 0 ? Math.min(100, Math.round((progress.count / target) * 100)) : 0;
  fill.style.transform = `scaleX(${pct / 100})`;
  track.append(fill);

  info.append(topRow, track);
  bar.append(info, petBtn);

  // Nút dọn bộ từ mẫu gọn nhẹ nếu user đã dùng xong
  if (hasSampleCards()) {
    const sampleRow = el('div', 'sample-cleanup-row');
    sampleRow.append(
      el('span', 'sample-cleanup-note', 'Đang có bộ từ mẫu trong kho.'),
      button('btn-clear-sample', 'Xóa bộ từ mẫu', () => {
        if (!window.confirm('Xóa toàn bộ thẻ gắn nhãn "Mẫu"? Từ bạn tự thêm vẫn giữ nguyên.')) return;
        const { removedCount } = removeSampleCards();
        startNewSession({ stagger: true });
        showToast(`Đã dọn ${removedCount} từ mẫu.`);
        queueRender();
      })
    );
    const wrap = el('div', 'feed-top-stack');
    wrap.append(bar, sampleRow);
    return wrap;
  }

  return bar;
}

// ---------- Màn Cold Start (0 từ) ----------
function buildColdStartView() {
  const wrap = el('section', 'cold-start-card window-card');
  wrap.append(
    el('h2', 'cold-start-title', 'Chào mừng đến NOTEKA ✨'),
    el('p', 'cold-start-desc', 'Chọn nhanh 1 bộ mồi 12 từ để lướt thử cảm giác bóc spoiler, thả tim và gọi Pet dậy ngay lập tức (xóa được sau 1 chạm):')
  );

  const grid = el('div', 'starter-pack-grid');
  Object.values(STARTER_PACKS).forEach((pack) => {
    const cardBtn = el('button', 'starter-pack-btn');
    cardBtn.type = 'button';
    cardBtn.append(
      el('span', 'starter-pack-emoji', pack.emoji),
      el('strong', 'starter-pack-name', pack.label),
      el('span', 'starter-pack-sub', '12 từ mẫu · Lướt ngay')
    );
    cardBtn.addEventListener('click', () => {
      installStarterPack(pack.id);
      view.opts.lang = 'all';
      const langSelect = document.getElementById('lang-select');
      if (langSelect) langSelect.value = 'all';
      startNewSession({ stagger: true });
      render();
      drawStories();
      showToast(`Đã nạp bộ ${pack.label} — lướt thử nhé!`);
    });
    grid.append(cardBtn);
  });

  const manualBtn = button('btn-start-manual', '+ Tự thêm từ đầu tiên của riêng bạn', () => {
    window.dispatchEvent(new CustomEvent('noteka:navigate', { detail: { tab: 'lookup' } }));
  });

  wrap.append(grid, manualBtn);
  return wrap;
}

// ---------- Vocab Post (Thẻ lướt mạng xã hội) ----------
function renderCommentsList(container, card) {
  container.replaceChildren();
  const notes = Array.isArray(card.notes) ? card.notes : [];
  if (!notes.length) return;
  const list = el('ul', 'mnemonic-list');
  for (const note of notes) {
    const li = el('li', `mnemonic-item${note.pinned ? ' is-pinned' : ''}`);
    const pinBtn = button('btn-pin-note', note.pinned ? '★' : '☆', () => {
      togglePinNote(card.id, note.id);
    });
    pinBtn.title = note.pinned ? 'Đang ghim lên Hóa đơn' : 'Ghim làm câu nổi bật trên Hóa đơn';
    pinBtn.setAttribute('aria-label', pinBtn.title);
    const text = el('span', 'mnemonic-text', note.text);
    li.append(pinBtn, text);
    list.append(li);
  }
  container.append(list);
}

function setCardRevealState(node, isOpen) {
  node.classList.toggle('is-open', isOpen);
  const veil = node.querySelector('[data-reveal]');
  if (veil) veil.setAttribute('aria-expanded', String(isOpen));
  const inner = node.querySelector('.spoiler-inner');
  if (inner) inner.inert = !isOpen;
  const isScored = node.classList.contains('is-done');
  node.querySelectorAll('.btn-heart-up, .btn-again').forEach((b) => {
    b.disabled = !isOpen || isScored;
  });
}

function scoreCard(card, action, node, coords = null, isRequeueSlot = false) {
  const isOpen = revealed.has(card.id) || node.classList.contains('is-open');
  if (!isOpen) return;

  // Nếu là thẻ được chèn lại ở cuối phiên sau khi bấm "Ôn lại sau"
  if (isRequeueSlot && session.scored.has(card.id)) {
    node.classList.add('is-done');
    node.querySelectorAll('.btn-heart-up, .btn-again').forEach((b) => { b.disabled = true; });
    if (action === 'up') spawnPixelHeartBurst(coords?.x, coords?.y);
    showToast(action === 'up' ? 'Tuyệt! Đã nhắc lại xong.' : 'Đã ghi nhớ để mai ôn tiếp.');
    return;
  }

  const res = reviewCard(card.id, action, { revealed: true });
  if (!res.ok) return;

  const coins = res.reward?.coins || 0;
  const isCrit = !!res.reward?.isCrit;

  if (!isBrowsing()) {
    session.scored.set(card.id, { action, coins, isCrit });
    // Chốt thưởng +20 Xu (store chỉ cấp 1 lần/ngày) khi chấm đủ 12 thẻ khác nhau
    if (session.ids.length >= DAILY_TARGET_CAP && session.scored.size >= session.ids.length) {
      const bonusRes = claimTodaySessionBonus(session.ids);
      if (bonusRes.awarded) session.bonusAwarded = bonusRes.deltaCoins;
    }
    // Chèn lại 1 lần ở cuối phiên nếu bấm "Ôn lại sau"
    if (action === 'again' && !session.requeued.has(card.id)) {
      session.requeued.add(card.id);
      session.queue.push(card.id);
      // Gắn trực tiếp thẻ nhắc lại vào trước Hóa đơn
      const receipt = view.feed?.querySelector('.receipt-card');
      const cloneNode = buildVocabPost(card, { index: 99, isRequeueSlot: true });
      if (receipt) receipt.before(cloneNode);
      else view.feed?.append(cloneNode);
    }
  }

  if (action === 'up') {
    spawnPixelHeartBurst(coords?.x, coords?.y, { isCrit });
  }

  node.classList.add('is-done');
  node.querySelectorAll('.btn-heart-up, .btn-again').forEach((b) => { b.disabled = true; });

  const actionLabel = action === 'up' ? 'Đã nhớ ♥' : 'Ôn lại sau ↻';
  const coinText = coins > 0 ? ` · +${coins} Xu${isCrit ? ' (Crit x2!)' : ''}` : '';
  const themeNote = res.unlockedTheme ? ' · Mở khóa theme Arcade!' : '';
  showToast(`${actionLabel}${coinText}${themeNote}`, card.id, res.undoToken);

  refreshProgressAndReceipt();
}

function buildVocabPost(card, { index = 0, showOnboard = false, isRequeueSlot = false } = {}) {
  const today = dayKey();
  const st = statusOf(card, today);
  const stMeta = STATUS_META[st] || STATUS_META.new;
  const langMeta = getLanguageMeta(card.lang);
  const isJapanese = card.lang === 'jp' || (langMeta?.speech || '').startsWith('ja');

  const post = el('article', 'vocab-post');
  post.dataset.cardId = card.id;
  post.tabIndex = 0;
  post.classList.toggle('is-dogeared', !!card.dogEared);
  if (session.staggerNext && index < 6) {
    post.classList.add('is-stagger-in');
    post.style.setProperty('--stagger-i', String(index));
  }

  const alreadyScoredInSession = !isRequeueSlot && session.scored.has(card.id);
  if (alreadyScoredInSession) post.classList.add('is-done');

  // 1. Post Header
  const header = el('header', 'post-header');
  const badges = el('div', 'post-badges');
  badges.append(
    el('span', 'badge-lang', `${langMeta?.emoji || '🏷️'} ${langMeta?.label || card.lang.toUpperCase()}`),
    el('span', `badge-status ${stMeta.cls}`, `${stMeta.dot} ${stMeta.label}`)
  );
  if (card.isSample) badges.append(el('span', 'badge-sample', 'Mẫu'));
  if (card.needsMeaning) badges.append(el('span', 'badge-inbox', 'Chưa điền nghĩa'));
  if (isRequeueSlot) badges.append(el('span', 'badge-requeue', 'Nhắc lại'));

  const tools = el('div', 'post-header-tools');
  const dogBtn = button('btn-icon-mini btn-dogear', card.dogEared ? '🔖' : '📑', () => toggleDogEar(card.id));
  dogBtn.setAttribute('aria-pressed', String(!!card.dogEared));
  dogBtn.title = 'Gấp góc lưu ý';
  dogBtn.setAttribute('aria-label', 'Gấp góc thẻ này');

  const delBtn = button('btn-icon-mini btn-soft-del', '✕', () => {
    if (softDeleteCard(card.id)) {
      post.remove();
      showToast(`Đã xóa "${card.word}".`, card.id, null, () => {
        restoreCard(card.id);
        queueRender();
      });
    }
  });
  delBtn.title = 'Xóa thẻ này';
  delBtn.setAttribute('aria-label', `Xóa từ ${card.word}`);

  tools.append(dogBtn, delBtn);
  header.append(badges, tools);

  // 2. Word Stage
  const stage = el('div', 'word-stage');
  const wordWrap = el('div', 'word-stage-main');
  const wordEl = el('h3', 'card-word');
  if (isJapanese) wordEl.lang = 'ja';
  if (Array.isArray(card.reading) && card.reading.length) {
    wordEl.append(buildRubyFragment(card.reading));
  } else {
    wordEl.textContent = card.word;
  }
  wordWrap.append(wordEl);

  if (card.phonetic) {
    const phonEl = el('p', 'card-phonetic', card.phonetic);
    if (isJapanese) phonEl.lang = 'ja';
    wordWrap.append(phonEl);
  }

  const stageSide = el('div', 'word-stage-side');
  const canSpeak = !!peekAudioUrl(card.word, card.lang) || hasSpeechSupport(card.lang);
  if (canSpeak) {
    const ttsBtn = button('btn-play-tts', '🔊', () => {
      playWordAudio(card.word, card.lang, langMeta?.speech);
    });
    ttsBtn.setAttribute('aria-label', `Phát âm ${card.word}`);
    stageSide.append(ttsBtn);
  }
  const stampSlot = buildStampSlot(card);
  void fillStamp(stampSlot, card);
  stageSide.append(stampSlot);

  stage.append(wordWrap, stageSide);

  // 3. Khối Spoiler (bọc veil riêng để chỉ animate opacity + grid 0fr->1fr)
  const spoilerWrap = el('div', 'spoiler-box');
  const veilBtn = el('button', 'spoiler-veil veil');
  veilBtn.type = 'button';
  veilBtn.dataset.reveal = '1';
  veilBtn.setAttribute('aria-expanded', 'false');
  veilBtn.textContent = showOnboard ? 'Chạm để xem nghĩa ✨' : 'Chạm để xem nghĩa';

  const spoiler = el('div', 'spoiler');
  const spoilerInner = el('div', 'spoiler-inner');
  spoilerInner.inert = true;

  if (card.needsMeaning) {
    const quickForm = el('form', 'quick-meaning-form');
    quickForm.dataset.noDoubletap = '1';
    const mInput = el('input', 'quick-meaning-input');
    mInput.type = 'text';
    mInput.placeholder = 'Điền nghĩa cho từ bắn nhanh…';
    mInput.setAttribute('aria-label', `Điền nghĩa cho từ ${card.word}`);
    const mSave = el('button', 'btn-quick-meaning', 'Lưu nghĩa');
    mSave.type = 'submit';
    quickForm.append(mInput, mSave);
    quickForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = mInput.value.trim();
      if (!val) return;
      const [wordId, senseId] = card.id.split('::');
      updateSense(wordId, senseId || card.id, { meaning: val, topic: 'Chưa phân loại' });
      showToast(`Đã bổ sung nghĩa cho "${card.word}".`);
    });
    spoilerInner.append(quickForm);
  } else {
    spoilerInner.append(el('p', 'card-meaning', card.meaning));
  }

  if (card.example) {
    const ex = el('p', 'card-example', card.example);
    if (isJapanese) ex.lang = 'ja';
    spoilerInner.append(ex);
  }

  // Góc "Tự bình luận dạo" (Mnemonic Thread)
  const thread = el('div', 'mnemonic-thread');
  thread.dataset.noDoubletap = '1';
  const commentsHost = el('div', 'mnemonic-host');
  renderCommentsList(commentsHost, card);

  const cmtToggle = button('btn-cmt-toggle', '💬 Tự bình luận dạo', () => {
    const form = thread.querySelector('.mnemonic-form');
    form.hidden = !form.hidden;
    if (form.hidden) openComments.delete(card.id);
    else {
      openComments.add(card.id);
      form.querySelector('input')?.focus();
    }
  });

  const cmtForm = el('form', 'mnemonic-form');
  cmtForm.hidden = !openComments.has(card.id);
  const cmtInput = el('input', 'mnemonic-input');
  cmtInput.type = 'text';
  cmtInput.placeholder = 'Ghi mẹo nhớ hoặc câu đùa mặn mà…';
  cmtInput.value = commentDrafts.get(card.id) || '';
  cmtInput.addEventListener('input', () => commentDrafts.set(card.id, cmtInput.value));
  const cmtSubmit = el('button', 'btn-cmt-send', 'Đăng');
  cmtSubmit.type = 'submit';
  cmtForm.append(cmtInput, cmtSubmit);
  cmtForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = cmtInput.value.trim();
    if (!text) return;
    commentDrafts.delete(card.id);
    cmtInput.value = '';
    addCardNote(card.id, text);
    cmtForm.hidden = true;
    openComments.delete(card.id);
  });

  thread.append(commentsHost, cmtToggle, cmtForm);
  spoilerInner.append(thread);

  if (showOnboard) {
    spoilerInner.append(el('p', 'onboard-tip', 'Mẹo: Chạm đúp (double-tap) vào thẻ nếu bạn đã nhớ!'));
  }

  spoiler.append(spoilerInner);
  spoilerWrap.append(veilBtn, spoiler);

  // 4. Thanh đáy 2 nút lớn vừa ngón cái
  const actions = el('div', 'post-actions');
  const btnAgain = button('btn-again', '↻ Ôn lại sau', () => scoreCard(card, 'again', post, null, isRequeueSlot));
  const btnRemember = button('btn-heart-up', '♥ Đã nhớ', (e) => {
    const rect = btnRemember.getBoundingClientRect();
    scoreCard(card, 'up', post, { x: e.clientX || rect.left + rect.width / 2, y: e.clientY || rect.top }, isRequeueSlot);
  });
  actions.append(btnAgain, btnRemember);

  post.append(header, stage, spoilerWrap, actions);

  // Khôi phục trạng thái mở nếu thẻ đã được mở sẵn
  const isOpenNow = revealed.has(card.id) || alreadyScoredInSession;
  setCardRevealState(post, isOpenNow);

  // Gắn máy trạng thái 4 bước (ĐÓNG -> VỪA MỞ 450ms -> ĐÃ MỞ -> ĐÃ CHẤM)
  const cleanup = attachCardGestures(post, {
    reveal: () => {
      revealed.add(card.id);
      if (showOnboard) markOnboardSeen();
      setCardRevealState(post, true);
    },
    remember: (x, y) => {
      scoreCard(card, 'up', post, { x, y }, isRequeueSlot);
    },
    onAlreadyScored: (x, y) => {
      // Thẻ đã chấm: chỉ nảy tim nhẹ kiểu IG, không cộng thêm Xu và không đè Undo
      spawnPixelHeartBurst(x, y);
    },
    isScored: () => post.classList.contains('is-done'),
    initiallyRevealed: isOpenNow
  });
  gestureCleanups.push(cleanup);

  return post;
}

// ---------- Hóa đơn lướt từ cuối phiên (MVP chữ + thưởng phiên +20 Xu) ----------
function pickFeaturedNote(cardsInSession) {
  const allNotes = [];
  for (const c of cardsInSession) {
    for (const n of c.notes || []) {
      if (n.text) allNotes.push({ word: c.word, text: n.text, pinned: !!n.pinned });
    }
  }
  if (!allNotes.length) return null;
  const pinned = allNotes.find((n) => n.pinned);
  return pinned || allNotes[0];
}

function buildSessionReceipt() {
  const progress = getDailyProgress();
  const totalInSession = session.ids.length;
  const scoredEntries = [...session.scored.entries()];
  const scoredCount = scoredEntries.length;
  const allScored = totalInSession > 0 && scoredCount >= totalInSession;

  // Chỉ đọc số thưởng đã chốt ở scoreCard(); Hoàn tác làm phiên chưa đủ thì tạm ẩn
  const bonusAwarded = allScored ? session.bonusAwarded : 0;

  const rememberedCount = scoredEntries.filter(([, v]) => v.action === 'up').length;
  const againCount = scoredEntries.filter(([, v]) => v.action === 'again').length;
  const sessionCoins = scoredEntries.reduce((sum, [, v]) => sum + (v.coins || 0), 0) + bonusAwarded;

  const receipt = el('section', `receipt-card window-card${allScored ? ' is-complete' : ''}`);
  receipt.setAttribute('aria-label', 'Hóa đơn lướt từ phiên này');

  const todayFormatted = new Date().toLocaleDateString('vi-VN');
  const title = el('h3', 'receipt-title', allScored ? '🧾 HÓA ĐƠN LƯỚT TỪ' : '🧾 TIẾN ĐỘ PHIÊN NÀY');
  const dateEl = el('p', 'receipt-date', todayFormatted);

  const dl = el('dl', 'receipt-rows');
  const addRow = (k, v) => {
    const row = el('div', 'receipt-row');
    row.append(el('dt', '', k), el('dd', 'pixel-num', v));
    dl.append(row);
  };
  addRow('Đã chấm phiên này', `${scoredCount} / ${totalInSession} thẻ`);
  addRow('Đã nhớ / Ôn lại', `${rememberedCount} / ${againCount}`);
  addRow('Chuỗi giữ lửa', `${progress.streak} ngày`);
  addRow('Xu kiếm được', `+${sessionCoins} Xu`);
  addRow('Trạng thái Pet', PET_MOOD_TEXT[progress.petMood]);

  receipt.append(title, dateEl, dl);

  // Trích dẫn 1 câu tự bình luận dạo nổi bật + công tắc ẩn khi chia sẻ
  const sessionCards = session.ids.map(findCard).filter(Boolean);
  const featured = pickFeaturedNote(sessionCards);
  if (featured) {
    const quoteBox = el('div', 'receipt-quote-box');
    const quoteText = el('p', 'receipt-quote', `★ [${featured.word}] "${featured.text}"`);
    quoteText.hidden = session.hideReceiptNote;

    const toggleWrap = el('label', 'receipt-hide-toggle');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = session.hideReceiptNote;
    cb.addEventListener('change', () => {
      session.hideReceiptNote = cb.checked;
      quoteText.hidden = cb.checked;
    });
    toggleWrap.append(cb, el('span', '', 'Ẩn bình luận khi chia sẻ'));
    quoteBox.append(quoteText, toggleWrap);
    receipt.append(quoteBox);
  }

  if (!allScored) {
    receipt.append(
      el('p', 'receipt-hint', `Chấm hết ${totalInSession} thẻ ở trên để chốt Hóa đơn${totalInSession >= DAILY_TARGET_CAP ? ' và nhận +20 Xu thưởng phiên' : ''}.`)
    );
  }

   const btnGroup = el('div', 'receipt-actions');
  const shareBtn = button('btn-receipt-primary', '📸 Chia sẻ ảnh Hóa đơn', async () => {
    shareBtn.disabled = true;
    shareBtn.textContent = 'Đang vẽ ảnh…';
    try {
      const res = await shareReceiptImage({
        scoredCount,
        totalInSession,
        rememberedCount,
        againCount,
        sessionCoins,
        featuredQuote: featured ? `★ [${featured.word}] "${featured.text}"` : '',
        hideQuote: session.hideReceiptNote
      });
      if (res?.method === 'download') showToast('Đã tải ảnh Hóa đơn về máy!');
    } finally {
      shareBtn.disabled = false;
      shareBtn.textContent = '📸 Chia sẻ ảnh Hóa đơn';
    }
  });
  btnGroup.append(shareBtn);
  if (progress.totalActive < DAILY_TARGET_CAP) {
    btnGroup.append(button('btn-receipt-primary', `Thêm từ cho đủ bộ ${DAILY_TARGET_CAP}`, () => {
      window.dispatchEvent(new CustomEvent('noteka:navigate', { detail: { tab: 'lookup' } }));
    }));
  }
  btnGroup.append(button('btn-receipt-secondary', 'Xào thêm 12 từ nữa', () => {
    startNewSession({ stagger: true });
    render();
    view.feed?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  if (allScored) {
    btnGroup.append(button('btn-receipt-ghost', 'Xong cho hôm nay ✓', () => {
      session.finishedToday = true;
      showToast('Đã chốt sổ hôm nay — nghỉ ngơi thôi!');
      render();
    }));
  }
  receipt.append(btnGroup);
  return receipt;
}

function refreshProgressAndReceipt() {
  if (!view.feed || isBrowsing()) return;
  const oldTop = view.feed.querySelector('.feed-top-stack, .feed-progress-bar');
  if (oldTop) oldTop.replaceWith(buildFeedProgressBar());
  const oldReceipt = view.feed.querySelector('.receipt-card');
  if (oldReceipt) oldReceipt.replaceWith(buildSessionReceipt());
}

// ---------- Vẽ toàn bộ Feed ----------
function clearGestureListeners() {
  while (gestureCleanups.length) {
    const fn = gestureCleanups.pop();
    try { fn(); } catch { /* bỏ qua */ }
  }
}

function render() {
  if (!view.feed) return;
  clearGestureListeners();

  const { uid } = getState();
  const today = dayKey();
  if (uid !== view.uid || today !== view.day) {
    revealed.clear();
    openComments.clear();
    commentDrafts.clear();
    session.ids = [];
    session.queue = [];
    session.scored.clear();
    session.requeued.clear();
    session.bonusAwarded = 0;
    session.finishedToday = false;
    Object.assign(view, { uid, day: today });
  }

  const allActive = activeCards();
  const fragment = document.createDocumentFragment();

  // Case 1: Tài khoản trắng 0 từ -> Cold Start với 3 bộ Starter Pack
  if (allActive.length === 0) {
    fragment.append(buildColdStartView());
    view.feed.replaceChildren(fragment);
    return;
  }

  // Luôn có thanh tiến độ + Pet mini trên đầu Feed
  fragment.append(buildFeedProgressBar());

  const browsing = isBrowsing();

  if (browsing) {
    const backBar = el('div', 'browse-bar');
    backBar.append(button('btn-back-due', '← Quay lại Lướt 12 thẻ', () => {
      view.showAll = false;
      view.opts.topic = 'all';
      view.opts.search = '';
      const searchInput = document.getElementById('search-input');
      if (searchInput) searchInput.value = '';
      if (view.stories) view.stories.active = 'all';
      drawStories();
      render();
    }));
    fragment.append(backBar);

    const matched = allActive.filter(matchesFilter);
    if (!matched.length) {
      const empty = el('div', 'feed-empty');
      empty.append(
        el('p', '', view.opts.search
          ? `Không tìm thấy từ nào khớp "${view.opts.search}".`
          : 'Mục lọc này chưa có từ nào.'),
        button('btn-show-all', '+ Thêm từ mới', () => {
          window.dispatchEvent(new CustomEvent('noteka:navigate', { detail: { tab: 'lookup' } }));
        })
      );
      fragment.append(empty);
    } else {
      matched.slice(0, view.limit).forEach((card, i) => {
        fragment.append(buildVocabPost(card, { index: i }));
      });
      if (matched.length > view.limit) {
        fragment.append(button('btn-load-more', `Xem thêm (${matched.length - view.limit})`, () => {
          view.limit += PAGE_SIZE;
          render();
        }));
      }
    }
  } else {
    // Chế độ Lướt chính (12 thẻ + Hóa đơn)
    if (session.finishedToday) {
      const done = el('section', 'feed-done-card');
      done.append(
        el('h3', 'done-title', 'Hôm nay lướt quá mượt rồi ✨'),
        el('p', 'done-text', 'Pet đã vui và sổ từ đã được cập nhật. Hẹn gặp bạn ngày mai (hoặc lướt thêm nếu đang sung).'),
        button('btn-receipt-secondary', 'Xào thêm 12 từ nữa', () => {
          startNewSession({ stagger: true });
          render();
        }),
        button('btn-show-all', 'Xem toàn bộ kho từ', () => {
          view.showAll = true;
          render();
        })
      );
      fragment.append(done);
    } else {
      ensureSession();
      if (!session.queue.length) {
        // Kệ ngôn ngữ đang chọn bị trống
        const emptyLang = el('div', 'feed-empty');
        emptyLang.append(
          el('p', '', 'Kệ ngôn ngữ này chưa có từ nào.'),
          button('btn-show-all', '+ Thêm từ vào kệ này', () => {
            window.dispatchEvent(new CustomEvent('noteka:navigate', { detail: { tab: 'lookup' } }));
          })
        );
        fragment.append(emptyLang);
      } else {
        const showOnboard = shouldShowOnboardHint();
        const seenInQueue = new Set();
        session.queue.forEach((id, idx) => {
          const card = findCard(id);
          if (!card) return;
          const isRequeueSlot = seenInQueue.has(id);
          seenInQueue.add(id);
          fragment.append(
            buildVocabPost(card, {
              index: idx,
              showOnboard: showOnboard && idx === 0,
              isRequeueSlot
            })
          );
        });
        fragment.append(buildSessionReceipt());
      }
    }
  }

  session.staggerNext = false;
  view.feed.replaceChildren(fragment);
}

// ---------- Toast hoàn tác (4s, dừng đếm khi giữ tay hoặc focus) ----------
function hideToast() {
  clearTimeout(toastTimer);
  toastTimer = 0;
  toastPaused = false;
  const toast = document.getElementById('undo-toast');
  if (!toast) return;
  toast.hidden = true;
  toast.replaceChildren();
}

function scheduleToastHide(ms) {
  clearTimeout(toastTimer);
  toastRemaining = Math.max(400, ms);
  toastStartedAt = Date.now();
  toastTimer = setTimeout(hideToast, toastRemaining);
}

function pauseToast() {
  if (!toastTimer || toastPaused) return;
  toastPaused = true;
  toastRemaining = Math.max(400, toastRemaining - (Date.now() - toastStartedAt));
  clearTimeout(toastTimer);
  toastTimer = 0;
}

function resumeToast() {
  if (!toastPaused) return;
  toastPaused = false;
  scheduleToastHide(toastRemaining);
}

function showToast(message, cardId = null, undoToken = null, customUndoFn = null) {
  const toast = document.getElementById('undo-toast');
  if (!toast) return;
  clearTimeout(toastTimer);
  toastPaused = false;
  toast.replaceChildren(el('span', 'undo-toast-text', message));

  if (undoToken || customUndoFn) {
    toast.append(button('btn-undo', 'Hoàn tác', () => {
      hideToast();
      if (customUndoFn) {
        customUndoFn();
        return;
      }
      revealed.add(cardId);
      const ok = undoLastReview(undoToken);
      if (ok) {
        session.scored.delete(cardId);
        // Gỡ bản sao chèn cuối phiên nếu thẻ vừa Undo là "Ôn lại sau"
        if (session.requeued.has(cardId)) {
          session.requeued.delete(cardId);
          const lastIdx = session.queue.lastIndexOf(cardId);
          if (lastIdx !== session.queue.indexOf(cardId)) session.queue.splice(lastIdx, 1);
        }
        render();
      } else {
        showToast('Thao tác đã được chốt, không hoàn tác được nữa.');
      }
    }));
  }

  toast.hidden = false;
  scheduleToastHide(TOAST_MS);
}

// ---------- Sự kiện từ store ----------
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  queueMicrotask(() => {
    renderQueued = false;
    render();
    drawStories();
    void drawGrid();
  });
}

function onCardUpdated({ detail }) {
  const { cardId, field } = detail || {};
  if (field === 'pollStats') return;
  if (!cardId || field === 'all' || field === 'created' || field === 'deleted' || field === 'restored') {
    return queueRender();
  }
  const card = findCard(cardId);
  if (!card) return queueRender();

  const nodes = [...(view.feed?.querySelectorAll('[data-card-id]') || [])]
    .filter((n) => n.dataset.cardId === cardId);

  if (field === 'stampImageId') {
    nodes.forEach((n) => {
      const slot = n.querySelector('.card-stamp-slot');
      if (slot) void fillStamp(slot, card);
    });
    void drawGrid();
  } else if (field === 'personalNote') {
    nodes.forEach((n) => {
      const host = n.querySelector('.mnemonic-host');
      if (host) renderCommentsList(host, card);
    });
    refreshProgressAndReceipt();
  } else if (field === 'dogEared' && view.opts.topic !== DOGEAR_TOPIC) {
    nodes.forEach((n) => {
      n.classList.toggle('is-dogeared', !!card.dogEared);
      const btn = n.querySelector('.btn-dogear');
      if (btn) {
        btn.setAttribute('aria-pressed', String(!!card.dogEared));
        btn.textContent = card.dogEared ? '🔖' : '📑';
      }
    });
  } else {
    queueRender();
  }
}

function bindEvents() {
  if (bound) return;
  bound = true;
  window.addEventListener('card:updated', onCardUpdated);
  document.addEventListener('paste', onPaste);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && view.feed && view.day !== dayKey()) queueRender();
  });

  const toast = document.getElementById('undo-toast');
  if (toast) {
    toast.addEventListener('pointerdown', pauseToast);
    toast.addEventListener('pointerup', resumeToast);
    toast.addEventListener('mouseenter', pauseToast);
    toast.addEventListener('mouseleave', resumeToast);
    toast.addEventListener('focusin', pauseToast);
    toast.addEventListener('focusout', resumeToast);
  }
}

// ---------- Stories (Viên thuốc chủ đề + Quick Inbox + Gấp góc) ----------
function drawStories() {
  if (!view.stories) return;
  const { container, active, onSelect } = view.stories;
  const list = activeCards().filter(inLang);
  const topics = [...new Set(list
    .filter((c) => c.needsMeaning !== true)
    .map((c) => c.topic)
    .filter((t) => t && t !== 'Chưa điền nghĩa'))]
    .sort((a, b) => a.localeCompare(b, 'vi'));
  const hasInbox = list.some((c) => c.needsMeaning);

  const items = [['all', 'Lướt 12 thẻ']];
  if (hasInbox) items.push([QUICK_INBOX_TOPIC, '⚡ Chưa điền nghĩa']);
  items.push(...topics.map((t) => [t, t]), [DOGEAR_TOPIC, '🔖 Gấp góc']);

  const { scrollLeft } = container;
  const pills = items.map(([value, label]) => {
    const pill = button('story-pill', label, () => {
      view.stories.active = value;
      pills.forEach((p) => p.classList.toggle('is-active', p === pill));
      onSelect?.(value);
    });
    pill.classList.toggle('is-active', value === active);
    return pill;
  });
  container.replaceChildren(...pills);
  container.scrollLeft = scrollLeft;
}

// ---------- Sổ tem ----------
async function drawGrid() {
  if (!view.grid) return;
  const loading = [];
  const items = activeCards().filter((c) => c.box === 4 || c.stampImageId).map((card) => {
    const item = el('div', 'stamp-item');
    item.dataset.cardId = card.id;
    item.tabIndex = 0;
    const slot = buildStampSlot(card);
    loading.push(fillStamp(slot, card));
    item.append(slot, el('span', 'stamp-word', card.word));
    return item;
  });
  view.grid.replaceChildren(...(items.length
    ? items
    : [el('p', 'stamp-empty', 'Đưa một từ lên Ngăn 4 để mở khung tem đầu tiên.')]));
  await Promise.all(loading);
}

// ---------- API Public ----------
export function renderFeed(containerEl, opts = {}) {
  if (!containerEl) return;
  const next = {
    topic: opts.topic || 'all',
    lang: String(opts.lang || 'all').toLowerCase(),
    search: String(opts.search || '').trim().normalize('NFC').toLocaleLowerCase('vi')
  };
  const changed = Object.keys(next).some((key) => next[key] !== view.opts[key]);
  if (changed) {
    view.showAll = false;
    view.limit = PAGE_SIZE;
    if (next.lang !== view.opts.lang) {
      session.ids = [];
      session.queue = [];
      session.staggerNext = true;
    }
  }
  view.feed = containerEl;
  view.opts = next;
  if (view.stories) view.stories.active = next.topic;
  bindEvents();
  render();
  drawStories();
}

export function renderStories(containerEl, activeTopic, onSelect) {
  if (!containerEl) return;
  view.stories = { container: containerEl, active: activeTopic || 'all', onSelect };
  bindEvents();
  drawStories();
}

export function renderStampGrid(containerEl) {
  if (!containerEl) return Promise.resolve();
  view.grid = containerEl;
  bindEvents();
  return drawGrid();
}
