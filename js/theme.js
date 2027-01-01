// js/theme.js — Điều khiển 5 Theme, Kệ ngôn ngữ tùy chỉnh, Header kính mờ & SW Update
import {
  THEMES,
  getState,
  setTheme,
  isThemeUnlocked,
  getLanguages,
  addLanguage,
  deleteLanguage
} from './store.js';
import { initSpeechVoices } from './lookup.js';

const THEME_COLOR_MAP = Object.fromEntries(THEMES.map((t) => [t.id, t.themeColor]));

function safeStore(fn, fallback = null) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

// ---------- 1. Bộ đổi 5 Theme & Meta theme-color ----------
function applyThemeToDOM(themeId) {
  const validId = THEME_COLOR_MAP[themeId] ? themeId : 'y2k-pastel';
  document.documentElement.dataset.theme = validId;
  // Gỡ data-theme cũ trên body (nếu app.js v1.0 có gán 'vermilion') để khỏi lệch CSS
  if (document.body?.dataset?.theme) {
    delete document.body.dataset.theme;
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR_MAP[validId]);
  try {
    localStorage.setItem('noteka_theme', validId);
  } catch { /* bỏ qua nếu bị chặn */ }
  syncThemeButtons(validId);
}

function syncThemeButtons(activeId) {
  const arcadeUnlocked = safeStore(() => isThemeUnlocked('arcade-secret'), false);
  document.querySelectorAll('#theme-switcher [data-theme-pick]').forEach((btn) => {
    const id = btn.dataset.themePick;
    const locked = id === 'arcade-secret' && !arcadeUnlocked;
    btn.classList.toggle('is-locked', locked);
    btn.setAttribute('aria-pressed', String(id === activeId));
  });
}

function initThemeSwitcher() {
  const bar = document.getElementById('theme-switcher');
  if (!bar) return;

  const current = document.documentElement.dataset.theme || 'y2k-pastel';
  syncThemeButtons(current);

  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-pick]');
    if (!btn) return;
    const targetId = btn.dataset.themePick;
    const result = safeStore(() => setTheme(targetId), { ok: targetId !== 'arcade-secret', theme: targetId });
    if (result?.ok) {
      applyThemeToDOM(result.theme);
    } else if (result?.reason === 'LOCKED') {
      btn.classList.add('is-locked');
      showBriefNotice('Arcade Secret mở khóa khi đạt chuỗi 5 ngày hoặc 100 từ tự thêm.');
    }
  });
}

function showBriefNotice(message) {
  const toast = document.getElementById('undo-toast');
  if (!toast || !toast.hidden) return;
  toast.textContent = message;
  toast.hidden = false;
  setTimeout(() => {
    if (toast.textContent === message) toast.hidden = true;
  }, 2600);
}

// ---------- 2. Quản lý & Thêm kệ ngôn ngữ tùy chỉnh ----------
function syncLanguageSelects() {
  const languages = safeStore(() => getLanguages(), null);
  if (!languages) return;

  const filterSelect = document.getElementById('lang-select');
  if (filterSelect) {
    const prev = filterSelect.value;
    filterSelect.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Tất cả kệ';
    filterSelect.appendChild(allOpt);
    for (const lang of languages) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = `${lang.emoji || '🏷️'} ${lang.name}`;
      filterSelect.appendChild(opt);
    }
    if ([...filterSelect.options].some((o) => o.value === prev)) {
      filterSelect.value = prev;
    }
  }

  const lookupSelect = document.getElementById('lookup-lang');
  if (lookupSelect) {
    const prev = lookupSelect.value;
    lookupSelect.replaceChildren();
    for (const lang of languages) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.label || lang.code.toUpperCase();
      lookupSelect.appendChild(opt);
    }
    if ([...lookupSelect.options].some((o) => o.value === prev)) {
      lookupSelect.value = prev;
    }
  }
}

function renderManageLanguageList() {
  const list = document.getElementById('custom-lang-list');
  const languages = safeStore(() => getLanguages(), []);
  if (!list) return;

  list.replaceChildren();
  for (const lang of languages) {
    const li = document.createElement('li');
    li.className = 'lang-manage-item';

    const meta = document.createElement('div');
    meta.className = 'lang-manage-meta';

    const nameEl = document.createElement('span');
    nameEl.className = 'lang-manage-name';
    nameEl.textContent = `${lang.emoji || '🏷️'} ${lang.name}`;

    const subEl = document.createElement('span');
    subEl.className = 'lang-manage-sub';
    const lookupLabel = lang.enableLookup ? 'Tra tự động' : 'Nhập tay';
    subEl.textContent = `${lang.code.toUpperCase()} · ${lookupLabel}${lang.speech ? ` · ${lang.speech}` : ''}`;

    meta.append(nameEl, subEl);
    li.appendChild(meta);

    if (!lang.isSystem && lang.code !== 'general') {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-del-lang';
      delBtn.dataset.delLang = lang.code;
      delBtn.textContent = 'Xóa kệ';
      li.appendChild(delBtn);
    }
    list.appendChild(li);
  }
}

function initLanguageModal() {
  const openBtn = document.getElementById('btn-add-lang');
  const dialog = document.getElementById('lang-modal');
  const form = document.getElementById('custom-lang-form');
  const list = document.getElementById('custom-lang-list');
  const statusEl = document.getElementById('lang-modal-status');
  if (!openBtn || !dialog || !form) return;

  openBtn.addEventListener('click', () => {
    if (statusEl) statusEl.textContent = '';
    renderManageLanguageList();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });

  // Chạm vào nền mờ để đóng Bottom Sheet
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('new-lang-name')?.value || '';
    const code = document.getElementById('new-lang-code')?.value || '';
    const emoji = document.getElementById('new-lang-emoji')?.value || '🏷️';
    const speech = document.getElementById('new-lang-speech')?.value || '';
    const enableLookup = !!document.getElementById('new-lang-lookup')?.checked;

    try {
      const created = addLanguage({ code, label: name, name, emoji, speech, enableLookup });
      form.reset();
      const emojiInput = document.getElementById('new-lang-emoji');
      if (emojiInput) emojiInput.value = '🏷️';
      syncLanguageSelects();
      renderManageLanguageList();
      const filterSelect = document.getElementById('lang-select');
      if (filterSelect) {
        filterSelect.value = created.code;
        filterSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (statusEl) statusEl.textContent = `Đã tạo kệ "${created.name}".`;
    } catch (error) {
      if (statusEl) statusEl.textContent = error?.message || 'Không tạo được kệ mới.';
    }
  });

  list?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-del-lang]');
    if (!btn) return;
    const code = btn.dataset.delLang;
    try {
      const res = deleteLanguage(code, { deleteCards: false });
      syncLanguageSelects();
      renderManageLanguageList();
      const filterSelect = document.getElementById('lang-select');
      if (filterSelect && res?.activeLang) {
        filterSelect.value = res.activeLang;
        filterSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (statusEl) {
        statusEl.textContent = res?.movedWords
          ? `Đã xóa kệ và chuyển ${res.movedWords} từ sang kệ Chung.`
          : 'Đã xóa kệ ngôn ngữ.';
      }
    } catch (error) {
      if (statusEl) statusEl.textContent = error?.message || 'Không xóa được kệ này.';
    }
  });
}

// ---------- 3. Header kính mờ khi cuộn trang ----------
function initStickyHeader() {
  const bar = document.getElementById('top-bar');
  if (!bar) return;
  let ticking = false;
  const update = () => {
    ticking = false;
    bar.classList.toggle('is-scrolled', window.scrollY > 12);
  };
  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
}

// ---------- 4. Đăng ký Service Worker & Thanh báo có bản mới ----------
function registerSWUpdate() {
  if (!('serviceWorker' in navigator)) return;
  const banner = document.getElementById('sw-update-banner');
  const reloadBtn = document.getElementById('btn-sw-reload');
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;

  const offerReload = (worker) => {
    if (!banner || !reloadBtn || !worker) return;
    banner.hidden = false;
    reloadBtn.onclick = () => {
      reloadBtn.disabled = true;
      worker.postMessage('SKIP_WAITING');
    };
  };

  sw.register('./sw.js').then((reg) => {
    if (reg.waiting && hadController) offerReload(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && sw.controller) {
          offerReload(installing);
        }
      });
    });
  }).catch((error) => {
    console.warn('[sw] Đăng ký thất bại:', error);
  });

  let reloading = false;
  sw.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });
}

// ---------- Khởi chạy ----------
function syncAfterAuth() {
  const st = safeStore(() => getState(), null);
  if (!st) return;
  applyThemeToDOM(st.library.settings.theme);
  syncLanguageSelects();
}

initSpeechVoices();
initThemeSwitcher();
initLanguageModal();
initStickyHeader();
registerSWUpdate();

window.addEventListener('auth:ready', (e) => {
  if (e.detail?.allowed) {
    // Chờ app.js chạy initStore(uid) xong 1 nhịp microtask rồi đồng bộ UI
    setTimeout(syncAfterAuth, 0);
  }
});
window.addEventListener('noteka:state-changed', syncAfterAuth);
window.addEventListener('noteka:theme-changed', (e) => {
  if (e.detail?.theme) applyThemeToDOM(e.detail.theme);
});
window.addEventListener('noteka:language-changed', syncLanguageSelects);
