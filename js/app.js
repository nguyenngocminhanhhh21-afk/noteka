// NOTEKA v1.5 — Điểm khởi động: nối Auth, Media, Store, Lookup, Feed với index.html. Không dùng innerHTML.
import { initAuth, signInWithGoogle, signOutUser } from './auth.js';
import * as media from './media.js';
import {
  initStore, getState, getStorageStatus, getLanguages, getDailyProgress,
  addCard, addQuickCard, commitPendingUndo, updateSettings,
  AI_IMPORT_PROMPT, SAMPLE_IMPORT_JSON, analyzeImportPayload, commitImport,
  exportFullBackup, importFullBackup, previewFullBackup
} from './store.js';
import { lookupWord, fetchRelatedWords, peekAudioUrl, playWordAudio, initSpeechVoices } from './lookup.js';
import { renderFeed, renderStories, renderStampGrid } from './feed.js';
import { parseSmartInput } from './parser.js';

const PWA_KEY = 'noteka_pwa_banner_dismissed';
const OFFLINE_MESSAGE = 'Không có kết nối mạng. Hãy kiểm tra mạng rồi thử lại.';
const AUTH_MESSAGES = {
  'not-whitelisted': 'Email này chưa có trong danh sách mời.',
  'email-not-verified': 'Email Google chưa được xác minh. Hãy xác minh rồi đăng nhập lại.',
  'config-missing': 'Chưa cấu hình Firebase (FIREBASE_CONFIG trong js/auth.js).',
  'network-error': OFFLINE_MESSAGE,
  'auth/network-request-failed': OFFLINE_MESSAGE,
  unavailable: OFFLINE_MESSAGE,
  'permission-denied': 'Không có quyền đọc danh sách mời. Hãy báo người quản trị.',
  'popup-blocked': 'Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup rồi thử lại.',
  'auth/popup-blocked': 'Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup rồi thử lại.',
  'popup-closed': 'Bạn đã đóng cửa sổ đăng nhập trước khi hoàn tất.',
  'auth/popup-closed-by-user': 'Bạn đã đóng cửa sổ đăng nhập trước khi hoàn tất.',
  'auth/cancelled-popup-request': 'Yêu cầu đăng nhập trước đã bị hủy. Hãy bấm lại.',
  'auth/unauthorized-domain': 'Tên miền này chưa được cho phép trong Firebase Authentication.'
};

const view = { user: null, topic: 'all', statsQueued: false };
let lookupSeq = 0;
let lookupAudio = null;
let pendingImport = null;
let restoreSeq = 0;
let searchTimer = 0;

// ---------- Tiện ích ----------
const $ = (id) => document.getElementById(id);
const setText = (id, text) => { const n = $(id); if (n) n.textContent = text; };
const sameWord = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

// ---------- Vẽ giao diện & chỉ số ----------
function drawFeed() {
  if (!view.user) return;
  renderFeed($('feed-list'), {
    topic: view.topic, lang: $('lang-select').value, search: $('search-input').value
  });
}

function drawStories() {
  if (!view.user) return;
  renderStories($('stories-bar'), view.topic, (topic) => {
    view.topic = topic;
    drawFeed();
  });
}

function refreshStats() {
  if (!view.user) return;
  const { cards, activityLog } = getState();
  const active = cards.filter((c) => !c.deletedAt);
  const progress = getDailyProgress();
  const goal = progress.target || 12;

  setText('stat-today', `${progress.count}/${goal}`);
  setText('stat-total', active.length);
  setText('stat-streak', progress.streak);
  setText('stat-ink', `${progress.coins} Xu`);

  const lang = $('lang-select').value;
  const counts = [0, 0, 0, 0];
  active.forEach((card) => {
    if (lang === 'all' || card.lang === lang) counts[(card.box || 1) - 1] += 1;
  });
  document.querySelectorAll('#leitner-stats [data-box-count]').forEach((node) => {
    node.textContent = counts[Number(node.dataset.boxCount) - 1] ?? 0;
  });

  const rows = activityLog.slice(0, 15).map(({ ts, text }) => {
    const time = new Date(ts).toLocaleString('vi-VN', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
    return el('li', '', `${time} · ${text}`);
  });
  $('update-log-list').replaceChildren(...(rows.length ? rows : [el('li', '', 'Chưa có hoạt động.')]));
  $('storage-warning').hidden = getStorageStatus().persistent;
}

function queueStats() {
  if (view.statsQueued) return;
  view.statsQueued = true;
  queueMicrotask(() => {
    view.statsQueued = false;
    refreshStats();
  });
}

function renderAll() {
  drawStories();
  drawFeed();
  renderStampGrid($('stamp-book-grid')).catch((error) => console.warn('[app] Sổ tem:', error));
  refreshStats();
}

function fillLanguageSelects() {
  const languages = getLanguages();
  const filter = $('lang-select');
  const lookup = $('lookup-lang');
  const has = (code) => languages.some((l) => l.code === code);
  const savedFilter = getState().library.settings.feedLang || 'all';
  const keepFilter = filter.value || savedFilter;
  const keepLookup = lookup.value;

  filter.replaceChildren(
    new Option('Tất cả kệ', 'all'),
    ...languages.map((l) => new Option(`${l.emoji || '🏷️'} ${l.name || l.code.toUpperCase()}`, l.code))
  );
  lookup.replaceChildren(
    ...languages.map((l) => new Option(l.label || l.code.toUpperCase(), l.code))
  );
  filter.value = (keepFilter === 'all' || has(keepFilter)) ? keepFilter : 'all';
  lookup.value = [keepLookup, getState().library.settings.activeLang, languages[0].code].find(has);
}

// ---------- Điều hướng ----------
function setTab(tab) {
  // Đổi tab -> chốt ngay Undo đang chờ và ẩn toast
  commitPendingUndo();
  const toast = $('undo-toast');
  if (toast) {
    toast.hidden = true;
    toast.replaceChildren();
  }

  $('app-shell').dataset.activeTab = tab;
  document.querySelectorAll('.side-link[data-nav], #mobile-bottom-nav button[data-tab]').forEach((btn) => {
    if ((btn.dataset.nav || btn.dataset.tab) === tab) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  const boss = tab === 'boss';
  $('boss-slot').hidden = !boss;
  ['search-form', 'stories-bar', 'feed-list'].forEach((id) => { $(id).hidden = boss; });

  if (tab === 'lookup') {
    setTimeout(() => $('lookup-query')?.focus(), 60);
  }
}

// ---------- Auth ----------
function showGate(message) {
  $('app-shell').hidden = true;
  $('auth-gate').hidden = false;
  setText('auth-status', message);
}

function authMessage(code, email) {
  if (code) return AUTH_MESSAGES[code] || `Đăng nhập chưa thành công (${code}). Hãy thử lại.`;
  if (navigator.onLine === false) return OFFLINE_MESSAGE;
  if (email) return `Chưa mở được tủ cho ${email}: chưa được mời, email chưa xác minh hoặc chưa kiểm tra được danh sách.`;
  return 'Đăng nhập bằng Google để tiếp tục.';
}

function resetUI() {
  clearTimeout(searchTimer);
  view.topic = 'all';
  lookupSeq += 1;
  lookupAudio = null;
  ['search-form', 'lookup-form', 'lookup-edit-form'].forEach((id) => $(id).reset());
  $('lookup-lang').value = '';
  setText('lookup-status', '');
  $('related-words').replaceChildren();
  clearImport();
  setText('data-status', '');
  closeModal();
  $('undo-toast').hidden = true;
  $('undo-toast').replaceChildren();
}

function onAuthReady({ detail: user }) {
  if (user?.allowed !== true) {
    view.user = null;
    resetUI();
    showGate(authMessage(user?.error, user?.email));
    return;
  }
  try {
    view.user = user;
    // Cho phép tài khoản mới tinh hiện màn Cold Start chọn 1 trong 3 Starter Pack
    initStore(user.uid, { seedIfEmpty: false });
    resetUI();
    fillLanguageSelects();
    $('auth-gate').hidden = true;
    $('app-shell').hidden = false;
    setTab('feed');
    renderAll();
  } catch (error) {
    console.warn('[app] Không mở được tủ:', error);
    view.user = null;
    showGate('Không mở được tủ từ. Hãy tải lại trang.');
  }
}

async function handleSignIn() {
  const button = $('btn-google-signin');
  button.disabled = true;
  setText('auth-status', 'Đang đăng nhập…');
  try {
    const result = await signInWithGoogle();
    if (!result.allowed) showGate(authMessage(result.error, result.email));
  } catch (error) {
    console.warn('[app] Đăng nhập lỗi:', error);
    showGate(authMessage(error?.code || 'unknown'));
  } finally {
    button.disabled = false;
  }
}

async function handleSignOut() {
  const button = $('btn-google-signin');
  button.disabled = true;
  view.user = null;
  resetUI();
  showGate('Đang đăng xuất…');
  try {
    await signOutUser();
    setText('auth-status', 'Đã đăng xuất.');
  } catch (error) {
    console.warn('[app] Đăng xuất lỗi:', error);
    setText('auth-status', 'Đã thoát phiên trên máy.');
  } finally {
    button.disabled = false;
  }
}

// ---------- Banner iPhone ----------
function setupPwaBanner() {
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|FBAN|FBAV|Instagram|Zalo|Line\//.test(ua);
  const standalone = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  let dismissed = false;
  try { dismissed = !!localStorage.getItem(PWA_KEY); } catch { /* bỏ qua */ }
  $('pwa-safari-banner').hidden = !isIOS || !isSafari || standalone || dismissed;
  $('btn-pwa-dismiss').addEventListener('click', () => {
    $('pwa-safari-banner').hidden = true;
    try { localStorage.setItem(PWA_KEY, '1'); } catch { /* bỏ qua */ }
  });
}

// ---------- Tra từ & Quick Inbox ----------
function audioFor(word, lang) {
  const hit = lookupAudio && lookupAudio.lang === lang && sameWord(lookupAudio.word, word);
  return (hit && lookupAudio.url) || peekAudioUrl(word, lang);
}

function playLookup() {
  const word = $('lookup-word').value.trim() || $('lookup-query').value.trim();
  const lang = $('lookup-lang').value;
  if (!word) return;
  const ok = playWordAudio(word, lang);
  if (!ok) setText('lookup-status', 'Thiết bị chưa hỗ trợ giọng đọc cho ngôn ngữ này.');
}

async function showRelated(word, lang, seq) {
  const words = await fetchRelatedWords([word], 8, lang);
  if (seq !== lookupSeq) return;
  $('related-words').replaceChildren(...words.map((related) => {
    const chip = el('button', 'chip', related);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      const owned = getState().cards.filter((c) => !c.deletedAt && c.word === related);
      $('lookup-lang').value = !owned.length || owned.some((c) => c.lang === lang) ? lang : owned[0].lang;
      $('lookup-query').value = related;
      void runLookup();
    });
    const item = el('li');
    item.append(chip);
    return item;
  }));
}

async function runLookup(event) {
  event?.preventDefault();
  const word = $('lookup-query').value.trim();
  const lang = $('lookup-lang').value;
  if (!view.user || !word) return;
  const seq = ++lookupSeq;
  lookupAudio = null;
  const topic = $('lookup-topic').value;
  $('lookup-edit-form').reset();
  $('lookup-topic').value = topic;
  $('lookup-word').value = word;
  $('related-words').replaceChildren();
  setText('lookup-status', 'Đang tra…');
  showRelated(word, lang, seq).catch((error) => console.warn('[app] Từ liên quan:', error));

  const result = await lookupWord(word, lang);
  if (seq !== lookupSeq) return;
  lookupAudio = { word: result.word, lang, url: result.audioUrl };
  ['phonetic', 'meaning', 'example'].forEach((key) => {
    $(`lookup-${key}`).value ||= result[key] || '';
  });

  if (result.reason === 'lookup-disabled') {
    setText('lookup-status', 'Kệ này dùng chế độ tự nhập nghĩa (hoặc bấm ⚡ Bắn nhanh để điền sau).');
  } else if (result.offline || result.manualRequired) {
    setText('lookup-status', result.meaning
      ? 'Tra chưa đầy đủ, bạn kiểm tra và bổ sung nhé.'
      : 'Chưa tra được tự động (mất mạng hoặc quá 4 giây). Bạn tự nhập nghĩa hoặc bấm ⚡ Bắn nhanh nhé.');
  } else {
    setText('lookup-status', result.meaning
      ? 'Kiểm tra lại rồi bấm "Nạp vào tủ".'
      : 'Chưa tìm được nghĩa, bạn tự nhập hoặc bấm ⚡ Bắn nhanh nhé.');
  }
}

function saveLookup(event) {
  event.preventDefault();
  if (!view.user) return;
  const value = (key) => $(`lookup-${key}`).value.trim();
  const word = value('word');
  const meaning = value('meaning');
  const lang = $('lookup-lang').value;

  const result = meaning
    ? addCard({
        word, lang,
        phonetic: value('phonetic'),
        meaning,
        example: value('example'),
        topic: value('topic'),
        ext: { audioUrl: audioFor(word, lang) || '' }
      })
    : addQuickCard({
        word, lang,
        phonetic: value('phonetic'),
        topic: value('topic')
      });

  if (result.duplicate) return setText('lookup-status', `"${word}" đã có trong tủ (${lang.toUpperCase()}).`);
  if (!result.ok) return setText('lookup-status', 'Cần nhập ít nhất Từ gốc.');

  lookupSeq += 1;
  lookupAudio = null;
  $('lookup-edit-form').reset();
  $('lookup-query').value = '';
  $('related-words').replaceChildren();
  setText('lookup-status', meaning
    ? `Đã nạp "${word}" vào tủ.`
    : `⚡ Đã bắn nhanh "${word}" vào mục Chưa điền nghĩa.`);
}

function injectQuickInboxButton() {
  const form = $('lookup-edit-form');
  const actions = form?.querySelector('.form-actions');
  const meaningField = $('lookup-meaning');
  if (meaningField) meaningField.required = false; // cho phép bắn nhanh không cần nghĩa
  if (!actions || $('btn-quick-inbox')) return;

  const quickBtn = el('button', 'btn-quick-inbox', '⚡ Bắn nhanh');
  quickBtn.id = 'btn-quick-inbox';
  quickBtn.type = 'button';
  quickBtn.title = 'Lưu chỉ Từ gốc vào mục Chưa điền nghĩa để tối điền sau';
  quickBtn.addEventListener('click', () => {
    if (!view.user) return;
    const word = $('lookup-word').value.trim() || $('lookup-query').value.trim();
    if (!word) return setText('lookup-status', 'Nhập Từ gốc trước khi bấm Bắn nhanh.');
    const lang = $('lookup-lang').value;
    const res = addQuickCard({
      word,
      lang,
      phonetic: $('lookup-phonetic').value.trim(),
      topic: $('lookup-topic').value.trim()
    });
    if (res.duplicate) return setText('lookup-status', `"${word}" đã có trong tủ (${lang.toUpperCase()}).`);
    if (!res.ok) return setText('lookup-status', 'Không lưu được từ này.');
    $('lookup-edit-form').reset();
    $('lookup-query').value = '';
    $('related-words').replaceChildren();
    setText('lookup-status', `⚡ Đã bắn nhanh "${word}" — tối rảnh điền nghĩa sau nhé.`);
  });
  actions.append(quickBtn);
}

// ---------- Modal ----------
function openModal() {
  commitPendingUndo();
  const modal = $('data-modal');
  if (modal.open) return;
  setText('data-status', '');
  if (typeof modal.showModal === 'function') modal.showModal();
  else modal.open = true;
}

function closeModal() {
  const modal = $('data-modal');
  if (!modal.open) return;
  if (typeof modal.close === 'function') modal.close();
  else modal.open = false;
}

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(AI_IMPORT_PROMPT);
    setText('data-status', 'Đã chép câu lệnh cho AI.');
  } catch {
    const box = el('textarea');
    box.value = AI_IMPORT_PROMPT;
    $('data-modal').append(box);
    box.select();
    const copied = document.execCommand('copy');
    box.remove();
    setText('data-status', copied ? 'Đã chép câu lệnh cho AI.' : 'Trình duyệt không cho chép tự động.');
  }
}

// ---------- Quăng File ----------
function clearReview() {
  pendingImport = null;
  $('import-review').replaceChildren();
  $('btn-commit-import').hidden = true;
}

function clearImport() {
  ['import-text', 'import-file', 'import-source-name'].forEach((id) => { $(id).value = ''; });
  clearReview();
  clearRestorePreview();
}

async function loadImportFile() {
  const file = $('import-file').files?.[0];
  if (!file) return;
  try {
    $('import-text').value = await file.text();
  } catch {
    return setText('data-status', 'Không đọc được file.');
  }
  clearReview();
  $('import-source-name').value ||= file.name.replace(/\.[^.]+$/, '');
  setText('data-status', `Đã đọc ${file.name}. Bấm "Soi trùng".`);
}

async function parseImport(text) {
  const { items, warnings } = parseSmartInput(text);
  if (items?.length) return items;
  const reason = warnings?.slice(0, 2).map((w) => w.reason).filter(Boolean).join(' · ');
  throw new Error(reason || 'Không tìm thấy mục từ hợp lệ nào.');
}

function buildReviewRow(item) {
  const row = el('label', `import-row is-${item.status}`);
  const check = el('input');
  check.type = 'checkbox';
  const valid = !!(item.term && item.meaning);
  item.checked = valid && item.checked;
  check.checked = item.checked;
  check.disabled = !valid;
  check.addEventListener('change', () => { item.checked = check.checked; });
  const text = el('span');
  text.append(
    el('strong', '', item.term || '(thiếu từ)'),
    ` — ${item.meaning || '(thiếu nghĩa)'}`,
    el('small', '', ` · ${item.note}`)
  );
  row.append(check, text);
  return row;
}

async function analyzeImport() {
  if (!view.user) return;
  clearReview();
  const box = $('import-text');
  if (!box.value.trim()) {
    if (!window.confirm('Chưa có nội dung. Điền dữ liệu mẫu để thử?')) {
      return setText('data-status', 'Hãy chọn file hoặc dán mảng JSON từ AI.');
    }
    box.value = JSON.stringify(SAMPLE_IMPORT_JSON, null, 2);
  }
  const selected = $('lang-select').value;
  const lang = selected === 'all' ? getState().library.settings.activeLang : selected;
  try {
    const items = (await parseImport(box.value.trim())).filter((i) => i && typeof i === 'object');
    if (!items.length) throw new Error('Không tìm thấy mục từ nào.');
    pendingImport = { lang, items: analyzeImportPayload(items, lang) };
    $('import-review').replaceChildren(...pendingImport.items.map(buildReviewRow));
    $('btn-commit-import').hidden = false;
    setText('data-status', `Đã soi ${items.length} mục cho kệ ${lang.toUpperCase()}.`);
  } catch (error) {
    setText('data-status', `Chưa đọc được nội dung: ${error.message}`);
  }
}

function commitPendingImport() {
  if (!view.user || !pendingImport) return;
  if (!pendingImport.items.some((i) => i.checked)) return setText('data-status', 'Bạn chưa chọn từ nào.');
  try {
    const result = commitImport({
      sourceName: $('import-source-name').value,
      lang: pendingImport.lang,
      reviewedItems: pendingImport.items
    });
    clearImport();
    fillLanguageSelects();
    const warning = getStorageStatus().persistent ? '' : ' Chưa lưu được xuống máy, hãy sao lưu ngay.';
    setText('data-status', `Đã nạp "${result.sourceName}": ${result.addedNew} từ mới, `
      + `${result.mergedPoly} nghĩa mới, ${result.taggedDup} mục trùng được gắn nguồn.${warning}`);
  } catch (error) {
    setText('data-status', `Không nạp được: ${error.message}`);
  }
}

// ---------- Sao lưu / Khôi phục có xem trước (Gộp hoặc Thay thế) ----------
async function exportBackup() {
  if (!view.user) return;
  const button = $('btn-export-backup');
  button.disabled = true;
  setText('data-status', 'Đang gom dữ liệu…');
  try {
    const url = URL.createObjectURL(new Blob([await exportFullBackup()], { type: 'application/json' }));
    const link = el('a');
    link.href = url;
    link.download = `noteka-backup-${new Date().toLocaleDateString('sv-SE')}.json`;
    $('data-modal').append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    setText('data-status', `Đã tạo ${link.download}.`);
  } catch (error) {
    setText('data-status', `Không sao lưu được: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function clearRestorePreview() {
  restoreSeq += 1; // vô hiệu file đang đọc dở
  $('restore-preview')?.remove();
  $('restore-file').value = '';
}

function showRestorePreview(fileName, raw, info) {
  const panel = el('div', 'restore-preview');
  panel.id = 'restore-preview';

  const list = el('ul');
  list.append(
    el('li', '', `${info.cardsCount} từ`),
    el('li', '', `${info.coins} Xu`),
    el('li', '', `${info.imagesCount} ảnh`)
  );

  const actions = el('div', 'form-actions');
  const addButton = (label, className, onClick) => {
    const btn = el('button', className, label);
    btn.type = 'button';
    btn.addEventListener('click', onClick);
    actions.append(btn);
  };
  addButton('Gộp thêm vào tủ', '', () => { void applyRestore(raw, 'merge'); });
  addButton('Thay thế toàn bộ', 'btn-danger', () => { void applyRestore(raw, 'replace'); });
  addButton('Hủy', '', () => {
    clearRestorePreview();
    setText('data-status', 'Đã hủy khôi phục.');
  });

  panel.append(el('p', '', `File "${fileName}" chứa:`), list, actions);

  const input = $('restore-file');
  (input.closest('label') || input).after(panel);
}

async function restoreBackup() {
  const file = $('restore-file').files?.[0];
  if (!file || !view.user) return;

  $('restore-preview')?.remove();
  const seq = ++restoreSeq;
  setText('data-status', 'Đang kiểm tra file sao lưu…');
  try {
    const raw = await file.text();
    if (seq !== restoreSeq || !view.user) return;
    showRestorePreview(file.name, raw, previewFullBackup(raw));
    setText('data-status', 'Hãy chọn cách khôi phục.');
  } catch (error) {
    if (seq !== restoreSeq) return;
    clearRestorePreview();
    setText('data-status', `Khôi phục bị từ chối (dữ liệu cũ vẫn nguyên vẹn): ${error.message}`);
  }
}

async function applyRestore(raw, mode) {
  if (!view.user) return;
  const input = $('restore-file');
  clearRestorePreview(); // gỡ 3 nút ngay để không bấm được 2 lần
  input.disabled = true;
  setText('data-status', mode === 'merge' ? 'Đang gộp dữ liệu…' : 'Đang khôi phục toàn bộ…');
  try {
    const { cardsCount, imagesCount } = await importFullBackup(raw, { mode });
    setText('data-status', `Xong (${mode === 'merge' ? 'Gộp' : 'Thay thế'}): tủ hiện có ${cardsCount} thẻ và ${imagesCount} ảnh đã nạp.`);
  } catch (error) {
    setText('data-status', `Khôi phục bị từ chối (dữ liệu cũ vẫn nguyên vẹn): ${error.message}`);
  } finally {
    input.disabled = false;
    if (view.user) {
      view.topic = 'all';
      $('search-input').value = '';
      clearReview();
      fillLanguageSelects();
      renderAll();
    }
  }
}

// ---------- Khởi động ----------
function bindUI() {
  const on = (id, type, handler) => $(id)?.addEventListener(type, handler);

  window.addEventListener('auth:ready', onAuthReady);
  window.addEventListener('card:reviewed', queueStats);
  window.addEventListener('card:updated', queueStats);
  window.addEventListener('noteka:state-changed', queueStats);
  window.addEventListener('noteka:navigate', (e) => {
    const tab = e.detail?.tab;
    if (tab) setTab(tab);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) queueStats(); });

  on('btn-google-signin', 'click', handleSignIn);
  on('btn-signout', 'click', handleSignOut);
  document.querySelectorAll('.side-link[data-nav], #mobile-bottom-nav button[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.dataset.nav || btn.dataset.tab));
  });

  on('lang-select', 'change', () => {
    view.topic = 'all';
    if (view.user) updateSettings({ feedLang: $('lang-select').value });
    drawStories();
    drawFeed();
    refreshStats();
  });
  on('search-form', 'submit', (event) => {
    event.preventDefault();
    clearTimeout(searchTimer);
    drawFeed();
  });
  on('search-input', 'input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(drawFeed, 180);
  });

  on('lookup-form', 'submit', runLookup);
  on('lookup-edit-form', 'submit', saveLookup);
  on('btn-lookup-play', 'click', playLookup);
  injectQuickInboxButton();

  on('btn-open-data', 'click', openModal);
  on('btn-copy-ai-prompt', 'click', copyPrompt);
  on('import-file', 'change', loadImportFile);
  on('import-text', 'input', clearReview);
  on('btn-analyze-import', 'click', analyzeImport);
  on('btn-commit-import', 'click', commitPendingImport);
  on('btn-export-backup', 'click', exportBackup);
  on('restore-file', 'change', restoreBackup);
  on('data-modal', 'close', clearRestorePreview); // đóng modal = hủy khôi phục đang chờ

  // Chạm nền mờ của data-modal để đóng Bottom Sheet
  $('data-modal')?.addEventListener('click', (e) => {
    if (e.target === $('data-modal')) closeModal();
  });
}

async function boot() {
  const signIn = $('btn-google-signin');
  signIn.disabled = true;
  bindUI();
  setupPwaBanner();
  try {
    initSpeechVoices(); // iOS nạp danh sách giọng đọc bất đồng bộ
  } catch (error) {
    console.warn('[app] initSpeechVoices lỗi:', error);
  }
  try {
    await Promise.race([media.initMedia?.(), new Promise((resolve) => setTimeout(resolve, 3000))]);
  } catch (error) {
    console.warn('[app] initMedia lỗi:', error);
  }
  try {
    await initAuth();
  } catch (error) {
    console.warn('[app] initAuth lỗi:', error);
    showGate('Không khởi động được. Hãy tải lại trang.');
  } finally {
    signIn.disabled = false;
  }
}

void boot();
