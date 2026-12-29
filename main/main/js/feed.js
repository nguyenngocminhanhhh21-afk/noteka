// NOTEKA — Stories · Feed · Mini Poll · Sổ tem. Không dùng innerHTML.
// Module tự nghe `card:reviewed` / `card:updated` để cập nhật, app.js không cần gọi render lại sau khi ôn.
import {
  getState, getDueCards, getOnThisDayCards, getLanguageMeta, reviewCard, undoLastReview,
  updatePersonalNote, toggleDogEar, setCardStamp, recordPollAnswer
} from './store.js';
import { saveImageFile, getImageUrl } from './media.js';
import { peekAudioUrl } from './lookup.js';

const DOGEAR_TOPIC = '__dogear__';
const PAGE_SIZE = 60;
const TOAST_MS = 6000;
const HINTS = {
  NOT_REVEALED: 'Xem bản dịch trước rồi hãy thả tim nhé.',
  ALREADY_REVIEWED_TODAY: 'Hôm nay bạn đã ôn từ này rồi.',
  NOT_DUE: 'Từ này chưa đến hạn ôn.'
};

const view = {
  feed: null, grid: null, stories: null,
  opts: { topic: 'all', lang: 'all', search: '' },
  showAll: false, limit: PAGE_SIZE, uid: '', day: ''
};
const revealed = new Set();
const openNotes = new Set();
const noteDrafts = new Map(); // chữ đang gõ dở không mất khi vẽ lại
const polls = new Map();      // cardId -> { options, chosen }
let toastTimer = 0;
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

const findCard = (cardId) => getState().cards.find((c) => c.id === cardId) || null;
const nodesOf = (root, cardId) =>
  [...(root?.querySelectorAll('[data-card-id]') || [])].filter((n) => n.dataset.cardId === cardId);
const feedCardsOf = (cardId) => nodesOf(view.feed, cardId).filter((n) => !n.classList.contains('is-memory'));
const inLang = (card) => view.opts.lang === 'all' || card.lang === view.opts.lang;
const isBrowsing = () => view.showAll || !!view.opts.search || view.opts.topic === DOGEAR_TOPIC;

function matches(card) {
  const { topic, search } = view.opts;
  if (!inLang(card)) return false;
  if (topic === DOGEAR_TOPIC ? !card.dogEared : topic !== 'all' && card.topic !== topic) return false;
  return !search || [card.word, card.phonetic, card.meaning]
    .some((value) => String(value || '').normalize('NFC').toLocaleLowerCase('vi').includes(search));
}

function showHint(node, message) {
  const hint = node.querySelector('.card-hint');
  if (hint) hint.textContent = message;
}

// ---------- Phát âm ----------
function speak(card) {
  if (!window.speechSynthesis) {
    nodesOf(view.feed, card.id).forEach((n) => showHint(n, 'Trình duyệt này chưa hỗ trợ đọc từ.'));
    return;
  }
  const utterance = new SpeechSynthesisUtterance(card.word);
  utterance.lang = getLanguageMeta(card.lang)?.speech || 'en-US';
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

function playWord(cardId) {
  const card = findCard(cardId);
  if (!card) return;
  const own = String(card.ext?.audioUrl || '');
  const url = own.startsWith('https://') ? own : peekAudioUrl(card.word, card.lang);
  if (url) new Audio(url).play().catch(() => speak(card));
  else speak(card);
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
  const imageId = `stamp_${uid}_${cardId}`; // gắn uid để không đè ảnh giữa các tài khoản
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
      fileInput.value = ''; // cho phép chọn lại cùng một ảnh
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

// ---------- Thẻ từ ----------
function applyReveal(node, show) {
  const meaning = node.querySelector('.card-meaning');
  meaning.classList.toggle('is-hidden', !show);
  meaning.hidden = !show; // vẫn ẩn đúng khi CSS chưa tải
  node.querySelector('.btn-reveal-meaning').hidden = show;
}

function review(cardId, action, node) {
  const result = reviewCard(cardId, action, { revealed: revealed.has(cardId) });
  // Thành công: onCardReviewed lo phần giao diện
  if (!result.ok) showHint(node, HINTS[result.reason] || 'Chưa thể ôn thẻ này.');
}

function buildNoteBox(card) {
  const box = el('div', 'card-note-box');
  box.hidden = !openNotes.has(card.id);
  const input = el('textarea', 'card-note-input');
  input.value = noteDrafts.get(card.id) ?? card.personalNote;
  input.placeholder = 'Ghi chú của riêng bạn…';
  input.setAttribute('aria-label', `Ghi chú cho từ ${card.word}`);
  input.addEventListener('input', () => noteDrafts.set(card.id, input.value));
  box.append(input, button('btn-save-note', 'Lưu ghi chú', () => {
    noteDrafts.delete(card.id);
    updatePersonalNote(card.id, input.value);
    showHint(box.parentElement, 'Đã lưu ghi chú.');
  }));
  return box;
}

function buildCardNode(card, { starter = false, memory = false } = {}) {
  const node = el('article', 'feed-card');
  node.dataset.cardId = card.id;
  node.tabIndex = 0; // nhận focus để dán ảnh Ctrl+V
  node.classList.toggle('is-starter', starter);
  node.classList.toggle('is-memory', memory);
  node.classList.toggle('is-dogeared', card.dogEared);
  if (starter || memory) node.append(el('p', 'card-badge', memory ? 'Ngày này tháng trước' : 'Mở bát hôm nay'));

  const titles = el('div', 'card-titles');
  titles.append(el('h3', 'card-word', card.word), el('p', 'card-phonetic', card.phonetic));
  const tts = button('btn-play-tts', '🔊', () => playWord(card.id));
  tts.setAttribute('aria-label', `Phát âm ${card.word}`);
  const slot = buildStampSlot(card);
  const head = el('header', 'card-head');
  head.append(titles, tts, slot);
  void fillStamp(slot, card);

  node.append(head, el('p', 'card-meta', `${card.lang.toUpperCase()} · ${card.topic} · Ngăn ${card.box}`));
  if (card.example) node.append(el('p', 'card-example', card.example));
  node.append(
    button('btn-reveal-meaning', 'Xem bản dịch', () => {
      revealed.add(card.id);
      nodesOf(view.feed, card.id).forEach((n) => applyReveal(n, true));
    }),
    el('p', 'card-meaning', card.meaning)
  );

  const actions = el('div', 'card-actions');
  if (!memory) {
    actions.append(
      button('btn-heart-up', '♥ Thuộc', () => review(card.id, 'up', node)),
      button('btn-again', '↻ Ôn lại', () => review(card.id, 'again', node))
    );
  }
  const dogEar = button('btn-dogear', '🔖 Gấp góc', () => toggleDogEar(card.id));
  dogEar.setAttribute('aria-pressed', String(card.dogEared));
  actions.append(button('btn-note', '✎ Ghi chú', () => {
    const box = node.querySelector('.card-note-box');
    box.hidden = !box.hidden;
    if (box.hidden) openNotes.delete(card.id);
    else openNotes.add(card.id);
  }), dogEar);

  const hint = el('p', 'card-hint');
  hint.setAttribute('role', 'status');
  node.append(actions, hint, buildNoteBox(card));
  applyReveal(node, revealed.has(card.id));
  return node;
}

// ---------- Mini Poll ----------
function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createPoll(target, cards) {
  const used = new Set([target.meaning.trim().toLowerCase()]);
  const wrong = [];
  // Ưu tiên đáp án nhiễu cùng ngôn ngữ (sort ổn định nên vẫn ngẫu nhiên trong nhóm)
  const pool = shuffle(cards).sort((a, b) => (b.lang === target.lang) - (a.lang === target.lang));
  for (const card of pool) {
    const key = card.meaning.trim().toLowerCase();
    if (!key || used.has(key)) continue;
    used.add(key);
    wrong.push(card.meaning);
    if (wrong.length === 3) return { options: shuffle([target.meaning, ...wrong]), chosen: null };
  }
  return null; // chưa đủ 4 đáp án khác nhau
}

function showPollResult(node, cardId, meaning) {
  const { chosen } = polls.get(cardId);
  node.querySelectorAll('.poll-option').forEach((option) => {
    option.disabled = true;
    option.classList.toggle('is-correct', option.textContent === meaning);
    option.classList.toggle('is-wrong', option.textContent === chosen && chosen !== meaning);
  });
  const stat = getState().pollStats[cardId] || { correct: 0, total: 0 };
  node.querySelector('.poll-real-stat').textContent = `Bạn đã đúng ${stat.correct}/${stat.total} lần với từ này`;
}

function buildPoll(group) {
  const { cards, pollStats } = getState();
  const asked = (c) => pollStats[c.id]?.total || 0;
  const target = group.find((c) => polls.has(c.id)) || [...group].sort((a, b) => asked(a) - asked(b))[0];
  let poll = polls.get(target.id);
  if (!poll?.options.includes(target.meaning)) poll = createPoll(target, cards);
  if (!poll) return null;
  polls.set(target.id, poll);

  const node = el('section', 'poll-card');
  node.append(el('p', 'poll-question', `“${target.word}” nghĩa là gì?`));
  for (const text of poll.options) {
    node.append(button('poll-option', text, () => {
      if (poll.chosen !== null) return;
      poll.chosen = text;
      recordPollAnswer(target.id, text === target.meaning);
      showPollResult(node, target.id, target.meaning);
    }));
  }
  node.append(el('p', 'poll-real-stat'));
  if (poll.chosen !== null) showPollResult(node, target.id, target.meaning);
  return node;
}

// ---------- Vẽ Feed ----------
function syncDoneCard() {
  const list = view.feed;
  if (!list) return;
  list.querySelector('.feed-done-card')?.remove();
  const { topic, lang } = view.opts;
  if (isBrowsing() || getDueCards(topic, lang).length || !getState().cards.some(matches)) return;
  const elsewhere = topic === 'all' ? 0 : getDueCards('all', lang).length;
  const done = el('section', 'feed-done-card');
  done.append(
    el('h3', 'done-title', 'Hôm nay xong rồi 🎉'),
    el('p', 'done-text', elsewhere ? `Còn ${elsewhere} từ đến hạn ở chủ đề khác.` : 'Mai quay lại ôn tiếp nhé.'),
    button('btn-show-all', 'Xem lại toàn bộ tủ', () => { view.showAll = true; render(); })
  );
  list.append(done);
}

function render() {
  if (!view.feed) return;
  const { uid, cards: allCards } = getState();
  const day = new Date().toDateString();
  if (uid !== view.uid || day !== view.day) {
    // đổi tài khoản / sang ngày mới: bỏ trạng thái tạm
    [revealed, openNotes, noteDrafts, polls].forEach((store) => store.clear());
    Object.assign(view, { uid, day });
  }
  const browsing = isBrowsing();
  const cards = browsing ? allCards.filter(matches) : getDueCards(view.opts.topic, view.opts.lang);
  const fragment = document.createDocumentFragment();

  if (view.showAll) {
    fragment.append(button('btn-back-due', '← Về từ đến hạn', () => { view.showAll = false; render(); }));
  }
  if (!browsing) {
    const memory = getOnThisDayCards().find(matches);
    if (memory) fragment.append(buildCardNode(memory, { memory: true }));
  }
  cards.slice(0, view.limit).forEach((card, i) => {
    fragment.append(buildCardNode(card, { starter: !browsing && i === 0 }));
    if (!browsing && i % 3 === 2) {
      const poll = buildPoll(cards.slice(i - 2, i + 1));
      if (poll) fragment.append(poll);
    }
  });
  if (cards.length > view.limit) {
    fragment.append(button('btn-load-more', `Xem thêm (${cards.length - view.limit})`, () => {
      view.limit += PAGE_SIZE;
      render();
    }));
  }
  if (!cards.length && (browsing || !allCards.some(matches))) {
    fragment.append(el('p', 'feed-empty', view.opts.search
      ? 'Không tìm thấy từ nào.'
      : view.opts.topic === DOGEAR_TOPIC ? 'Chưa gấp góc thẻ nào.' : 'Kệ này chưa có từ. Tra từ để nạp tủ nhé.'));
  }
  view.feed.replaceChildren(fragment);
  syncDoneCard();
}

// ---------- Toast hoàn tác ----------
function hideToast() {
  clearTimeout(toastTimer);
  const toast = document.getElementById('undo-toast');
  if (!toast) return;
  toast.hidden = true;
  toast.replaceChildren();
}

function showToast(message, cardId, undoToken) {
  const toast = document.getElementById('undo-toast');
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.replaceChildren(el('span', 'undo-toast-text', message));
  if (undoToken) {
    toast.append(button('btn-undo', 'Hoàn tác', () => {
      hideToast();
      revealed.add(cardId); // thẻ quay lại vẫn mở nghĩa
      if (!undoLastReview(undoToken)) showToast('Không hoàn tác được nữa.');
    }));
  }
  toast.hidden = false;
  toastTimer = setTimeout(hideToast, TOAST_MS);
}

// ---------- Sự kiện từ store ----------
function onCardReviewed({ detail }) {
  const { cardId, action, box, undoToken } = detail;
  const message = action === 'up' ? `♥ Đã lên ngăn ${box}` : 'Về ngăn 1, mai gặp lại';
  revealed.delete(cardId);
  feedCardsOf(cardId).forEach((node) => {
    node.classList.add('is-done');
    node.querySelectorAll('.btn-heart-up, .btn-again').forEach((b) => { b.disabled = true; });
    showHint(node, message);
  });
  syncDoneCard();
  showToast(message, cardId, undoToken);
  void drawGrid(); // lên ngăn 4 → mở khung tem
}

function queueRender() {
  if (renderQueued) return; // gộp nhiều event liên tiếp thành 1 lần vẽ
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
  if (field === 'pollStats') return; // poll tự cập nhật tại chỗ
  const card = cardId ? findCard(cardId) : null;
  if (!card) return queueRender();
  const nodes = nodesOf(view.feed, cardId);

  if (field === 'stampImageId') {
    nodes.forEach((n) => void fillStamp(n.querySelector('.card-stamp-slot'), card));
    void drawGrid();
  } else if (field === 'personalNote') {
    nodes.forEach((n) => { n.querySelector('.card-note-input').value = card.personalNote; });
  } else if (field === 'dogEared' && view.opts.topic !== DOGEAR_TOPIC) {
    nodes.forEach((n) => {
      n.classList.toggle('is-dogeared', card.dogEared);
      n.querySelector('.btn-dogear').setAttribute('aria-pressed', String(card.dogEared));
    });
  } else if (field === 'review' && feedCardsOf(cardId).length) {
    feedCardsOf(cardId).forEach((old) => {
      old.replaceWith(buildCardNode(card, { starter: old.classList.contains('is-starter') }));
    });
    syncDoneCard();
    void drawGrid();
  } else {
    queueRender();
  }
}

function bindEvents() {
  if (bound) return;
  bound = true;
  window.addEventListener('card:reviewed', onCardReviewed);
  window.addEventListener('card:updated', onCardUpdated);
  document.addEventListener('paste', onPaste);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && view.feed && view.day !== new Date().toDateString()) queueRender();
  });
}

// ---------- Stories ----------
function drawStories() {
  if (!view.stories) return;
  const { container, active, onSelect } = view.stories;
  const topics = [...new Set(getState().cards.filter(inLang).map((c) => c.topic).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'vi'));
  const items = [['all', 'Tất cả'], ...topics.map((t) => [t, t]), [DOGEAR_TOPIC, '🔖 Gấp góc']];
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
  const items = getState().cards.filter((c) => c.box === 4 || c.stampImageId).map((card) => {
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

// ---------- API ----------
export function renderFeed(containerEl, opts = {}) {
  if (!containerEl) return;
  const next = {
    topic: opts.topic || 'all',
    lang: String(opts.lang || 'all').toLowerCase(),
    search: String(opts.search || '').trim().normalize('NFC').toLocaleLowerCase('vi')
  };
  if (Object.keys(next).some((key) => next[key] !== view.opts[key])) {
    view.showAll = false;
    view.limit = PAGE_SIZE;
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
