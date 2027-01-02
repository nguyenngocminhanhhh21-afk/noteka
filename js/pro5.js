// js/pro5.js — Thẻ Cư Dân Pro5, Avatar 256x256px, Sân Pet (nối sprite-loader & rewards), Cửa hàng 2.500 Xu & Hóa đơn Canvas
import {
  getState, saveState, getDailyProgress, getDynamicTitles,
  purchaseShopItem, equipShopItem, setAvatarImageId, commitPendingUndo
} from './store.js';
import { saveImageFile, getImageUrl } from './media.js';
import {
  FRAME_CATALOG, DECOR_CATALOG, getFrameMeta, getDogById,
  createPetStageSvg, createDecorSvg, drawPetOnCanvas
} from './catalog.js';
import { loadOutfitAtlas, applyOutfitCss, drawOutfitOnCanvas } from './sprite-loader.js';
import { claimStreakRewards, useStreakBoneIfNeeded, setActivePartner } from './rewards.js';

const PET_STATUS_COPY = {
  sleep: 'Đang ngủ gật (Zzz) · Ôn 1 từ để đánh thức bé nhé.',
  walk: 'Đang đi dạo vui vẻ · Chạm mục tiêu ngày để bé nhảy mừng!',
  party: 'Nhảy tung tăng! Hôm nay hoàn thành xuất sắc rồi ✨'
};

let shopDialog = null;
let avatarFileInput = null;
let renderQueued = false;
let atlasLoaded = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function safeState() {
  try { return getState(); } catch { return null; }
}

function formatBackupReminder(lastBackupAt) {
  if (!lastBackupAt) return 'Dữ liệu chỉ ở máy này. Chưa sao lưu lần nào.';
  const days = Math.max(0, Math.floor((Date.now() - Number(lastBackupAt)) / 86400000));
  if (days === 0) return 'Dữ liệu chỉ ở máy này. Đã sao lưu hôm nay.';
  return `Dữ liệu chỉ ở máy này. Backup gần nhất: ${days} ngày trước.`;
}

// Nạp atlas sprite cún 1 lần (không bao giờ throw)
void loadOutfitAtlas().then((res) => {
  atlasLoaded = !!res?.ok;
  if (atlasLoaded) queuePro5Render();
});

// ---------- 1. Sân chơi Pet Pixel (#miniroom-slot) ----------
function renderPetStage() {
  const slot = document.getElementById('miniroom-slot');
  const st = safeState();
  if (!slot || !st) return;

  const progress = getDailyProgress();
  const partner = st.activePartner || { dogId: 'corgi', outfitTier: 'common' };
  const dogMeta = getDogById(partner.dogId) || { id: 'corgi', name: 'Corgi', bio: '' };
  const equippedDecor = st.inventory?.equipped?.decor || [];

  const stage = el('section', `pet-stage is-${progress.petMood}`);
  stage.setAttribute('aria-label', 'Sân chơi Pet Pixel');

  const top = el('div', 'pet-stage-head');
  top.append(
    el('span', 'pet-stage-title', `🐾 ${dogMeta.name}`),
    el('span', 'pet-stage-kpi pixel-num', `${progress.count}/${progress.target || 12}`)
  );

  const arena = el('div', 'pet-arena');
  const petWrap = el('div', `pet-actor is-${progress.petMood}`);

  // Ưu tiên sprite thật từ assets/outfits_sprites.json; rơi về SVG pixel nếu fallback
  const spriteBox = el('div', `pet-sprite-box is-${progress.petMood}`);
  const drewAtlas = atlasLoaded && applyOutfitCss(spriteBox, partner.dogId, partner.outfitTier || 'common', 64);
  if (drewAtlas) {
    petWrap.append(spriteBox);
  } else {
    petWrap.append(createPetStageSvg(progress.petMood, 64));
  }
  arena.append(petWrap);

  const decorTray = el('div', 'pet-decor-tray');
  for (let i = 0; i < 3; i += 1) {
    const decorId = equippedDecor[i];
    const spot = el('div', `pet-decor-spot${decorId ? ' is-filled' : ''}`);
    if (decorId) spot.append(createDecorSvg(decorId, 32));
    else spot.append(el('span', 'pet-decor-empty', '·'));
    decorTray.append(spot);
  }
  arena.append(decorTray);

  const caption = el('p', 'pet-stage-caption', PET_STATUS_COPY[progress.petMood]);
  stage.append(top, arena, caption);
  slot.replaceChildren(stage);
}

// ---------- 2. Avatar tự tải ảnh 256x256px & Thẻ Cư Dân Pro5 (#pro5-card) ----------
function ensureAvatarInput() {
  if (avatarFileInput) return avatarFileInput;
  avatarFileInput = el('input', 'avatar-file-input');
  avatarFileInput.type = 'file';
  avatarFileInput.accept = 'image/*';
  avatarFileInput.hidden = true;
  avatarFileInput.addEventListener('change', async () => {
    const file = avatarFileInput.files?.[0];
    avatarFileInput.value = '';
    const st = safeState();
    if (!file || !st) return;
    if (file.type && !file.type.startsWith('image/')) {
      setPro5Notice('Hãy chọn một file ảnh hợp lệ.');
      return;
    }
    setPro5Notice('Đang cắt vuông & nén ảnh 256×256px…');
    try {
      const id = `avatar_${st.uid}_${Date.now()}`;
      await saveImageFile(id, file, { size: 256 });
      setAvatarImageId(id);
      setPro5Notice('Đã cập nhật ảnh đại diện!');
    } catch (error) {
      console.warn('[pro5] Lỗi lưu Avatar:', error);
      setPro5Notice(error?.message || 'Không lưu được ảnh đại diện.');
    }
  });
  document.body.append(avatarFileInput);
  return avatarFileInput;
}

function setPro5Notice(text) {
  const note = document.getElementById('pro5-feedback');
  if (note) note.textContent = text;
}

async function fillAvatarVisual(frameEl, avatarImageId, fallbackLetter) {
  frameEl.dataset.avatarId = avatarImageId || '';
  if (!avatarImageId) {
    frameEl.replaceChildren(el('span', 'avatar-initial pixel-num', fallbackLetter));
    return;
  }
  const url = await getImageUrl(avatarImageId);
  if (!url || frameEl.dataset.avatarId !== avatarImageId) {
    if (!url) frameEl.replaceChildren(el('span', 'avatar-initial pixel-num', fallbackLetter));
    return;
  }
  const img = el('img', 'pro5-avatar-img');
  img.src = url;
  img.alt = 'Ảnh đại diện cư dân NOTEKA';
  frameEl.replaceChildren(img);
}

function renderPro5Card() {
  const card = document.getElementById('pro5-card');
  const st = safeState();
  if (!card || !st) return;

  const progress = getDailyProgress();
  const titles = getDynamicTitles();
  const equippedFrame = st.inventory?.equipped?.frame || 'default-1';
  const displayName = st.profile.displayName || 'Cư dân NOTEKA';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'N';
  const bones = Number(st.streak?.streakBones) || 0;

  const avatarBtn = el('button', `avatar-frame-wrap frame-${equippedFrame}`);
  avatarBtn.type = 'button';
  avatarBtn.title = 'Chạm để chọn ảnh đại diện cá nhân (256×256px)';
  avatarBtn.setAttribute('aria-label', 'Đổi ảnh đại diện cá nhân');
  const avatarInner = el('span', 'avatar-inner');
  void fillAvatarVisual(avatarInner, st.profile.avatarImageId, initial);
  const camBadge = el('span', 'avatar-cam-badge', '📷');
  camBadge.setAttribute('aria-hidden', 'true');
  avatarBtn.append(avatarInner, camBadge);
  avatarBtn.addEventListener('click', () => ensureAvatarInput().click());

  const nameRow = el('div', 'pro5-name-row');
  const nameEl = el('p', 'profile-name', displayName);
  nameEl.id = 'profile-name';
  const editNameBtn = el('button', 'btn-edit-name', '✎');
  editNameBtn.type = 'button';
  editNameBtn.title = 'Đổi tên hiển thị';
  editNameBtn.setAttribute('aria-label', 'Đổi tên hiển thị');
  editNameBtn.addEventListener('click', () => {
    const next = window.prompt('Tên hiển thị trên Thẻ Cư Dân & Hóa đơn (tối đa 24 ký tự):', st.profile.displayName || '');
    if (next === null) return;
    st.profile.displayName = next.trim().slice(0, 24);
    saveState();
    window.dispatchEvent(new CustomEvent('noteka:state-changed', { detail: { uid: st.uid, reason: 'profile-name' } }));
  });
  nameRow.append(nameEl, editNameBtn);

  const handleEl = el('p', 'profile-handle', st.profile.handle ? `@${st.profile.handle.replace(/^@/, '')}` : '');
  handleEl.id = 'profile-handle';

  const titleBadge = el('p', 'pro5-title-badge', `✦ ${titles[0].label}${bones ? ` · 🦴×${bones}` : ''}`);

  const metrics = el('dl', 'pro5-metrics');
  const addMetric = (val, label) => {
    const box = el('div', 'pro5-metric');
    box.append(el('dd', 'pixel-num', String(val)), el('dt', '', label));
    metrics.append(box);
  };
  addMetric(progress.streak, 'chuỗi');
  addMetric(progress.totalActive, 'từ');
  addMetric(progress.coins, 'Xu');

  const statusEl = el('p', 'profile-status', progress.count
    ? `Hôm nay đã ôn ${progress.count}/${progress.target || 12} từ.`
    : 'Hôm nay chưa ôn từ nào.');
  statusEl.id = 'profile-status';

  const actions = el('div', 'pro5-actions');
  const shopBtn = el('button', 'pro5-action-btn is-primary', '🛍️ Cửa hàng khung, đồ Pet & Cún ›');
  shopBtn.type = 'button';
  shopBtn.addEventListener('click', openShopModal);

  const backupBtn = el('button', 'pro5-action-btn', '💾 Xuất / Nhập Backup JSON ›');
  backupBtn.type = 'button';
  backupBtn.addEventListener('click', () => {
    document.getElementById('btn-open-data')?.click();
  });
  actions.append(shopBtn, backupBtn);

  const daysSinceBackup = st.profile.lastBackupAt
    ? Math.floor((Date.now() - Number(st.profile.lastBackupAt)) / 86400000)
    : 999;
  const localNote = el(
    'p',
    `profile-local-note${daysSinceBackup >= 7 ? ' is-overdue' : ''}`,
    formatBackupReminder(st.profile.lastBackupAt)
  );

  const feedback = el('p', 'pro5-feedback', '');
  feedback.id = 'pro5-feedback';
  feedback.setAttribute('role', 'status');

  card.replaceChildren(
    avatarBtn,
    nameRow,
    handleEl,
    titleBadge,
    metrics,
    statusEl,
    actions,
    localNote,
    feedback
  );
}

// ---------- 3. Cửa hàng 2.500 Xu & Đổi Cún Đồng Hành (Bottom Sheet) ----------
function ensureShopModal() {
  if (shopDialog) return shopDialog;
  shopDialog = el('dialog', 'window-card bottom-sheet');
  shopDialog.id = 'shop-modal';
  shopDialog.setAttribute('aria-labelledby', 'shop-modal-title');
  shopDialog.addEventListener('click', (e) => {
    if (e.target === shopDialog) shopDialog.close();
  });
  document.body.append(shopDialog);
  return shopDialog;
}

function renderShopContents() {
  const modal = ensureShopModal();
  const st = safeState();
  if (!st) return;

  const coins = Number(st.stats?.coins) || 0;
  const ownedFrames = new Set(st.inventory?.frames || ['default-1', 'default-2']);
  const ownedDecor = new Set(st.inventory?.decor || []);
  const activeFrame = st.inventory?.equipped?.frame || 'default-1';
  const activeDecor = new Set(st.inventory?.equipped?.decor || []);
  const ownedDogs = st.collection?.dogs || ['corgi'];
  const activeDogId = st.activePartner?.dogId || 'corgi';

  const head = el('div', 'modal-head');
  const title = el('h2', 'panel-title', 'Cửa hàng NOTEKA');
  title.id = 'shop-modal-title';
  const closeBtn = el('button', 'btn-dismiss', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Đóng cửa hàng');
  closeBtn.addEventListener('click', () => modal.close());
  head.append(title, closeBtn);

  const wallet = el('div', 'shop-wallet');
  wallet.append(
    el('span', '', 'Số dư hiện tại:'),
    el('strong', 'coin-pill pixel-num', `🪙 ${coins} Xu`)
  );

  const statusMsg = el('p', 'shop-status', '');
  statusMsg.setAttribute('role', 'status');

  // Mục 1: Khung Pro5
  const frameSection = el('section', 'modal-section');
  frameSection.append(el('h3', '', 'Khung Pro5 Pixel'));
  const frameGrid = el('div', 'shop-grid');

  for (const item of FRAME_CATALOG) {
    const owned = ownedFrames.has(item.id);
    const equipped = activeFrame === item.id;
    const card = el('div', `shop-item${equipped ? ' is-equipped' : ''}`);

    const preview = el('div', `shop-preview avatar-frame-wrap frame-${item.id}`);
    const inner = el('span', 'avatar-inner');
    inner.append(el('span', 'avatar-initial pixel-num', 'A'));
    preview.append(inner);

    const btn = el('button', 'shop-item-btn');
    btn.type = 'button';
    if (equipped) {
      btn.textContent = 'Đang dùng ✓';
      btn.disabled = true;
    } else if (owned) {
      btn.textContent = 'Trang bị';
      btn.classList.add('is-owned');
      btn.addEventListener('click', () => {
        equipShopItem('frame', item.id);
        renderShopContents();
        statusMsg.textContent = `Đã trang bị ${item.name}.`;
      });
    } else if (coins >= item.price) {
      btn.textContent = `Mua · ${item.price} Xu`;
      btn.classList.add('is-buyable');
      btn.addEventListener('click', () => {
        const res = purchaseShopItem({ id: item.id, category: 'frames', price: item.price });
        if (res.ok) {
          equipShopItem('frame', item.id);
          renderShopContents();
          statusMsg.textContent = `Đã mở khóa và trang bị ${item.name}!`;
        }
      });
    } else {
      btn.textContent = `Còn thiếu ${item.price - coins} Xu`;
      btn.disabled = true;
    }

    card.append(preview, el('strong', 'shop-item-name', item.name), el('p', 'shop-item-desc', item.desc), btn);
    frameGrid.append(card);
  }
  frameSection.append(frameGrid);

  // Mục 2: Đồ trang trí góc Pet
  const decorSection = el('section', 'modal-section');
  decorSection.append(el('h3', '', 'Đồ trang trí góc Pet (bày tối đa 3 món)'));
  const decorGrid = el('div', 'shop-grid');

  for (const item of DECOR_CATALOG) {
    const owned = ownedDecor.has(item.id);
    const equipped = activeDecor.has(item.id);
    const card = el('div', `shop-item${equipped ? ' is-equipped' : ''}`);

    const preview = el('div', 'shop-decor-preview');
    preview.append(createDecorSvg(item.id, 48));

    const btn = el('button', 'shop-item-btn');
    btn.type = 'button';
    if (equipped) {
      btn.textContent = 'Đang bày · Gỡ';
      btn.classList.add('is-owned');
      btn.addEventListener('click', () => {
        equipShopItem('decor', item.id);
        renderShopContents();
        statusMsg.textContent = `Đã cất ${item.name} vào kho.`;
      });
    } else if (owned) {
      btn.textContent = 'Bày lên sân';
      btn.classList.add('is-owned');
      btn.addEventListener('click', () => {
        const res = equipShopItem('decor', item.id);
        renderShopContents();
        statusMsg.textContent = res.ok
          ? `Đã bày ${item.name} lên góc Pet!`
          : 'Góc Pet đã đủ 3 món, hãy gỡ 1 món trước.';
      });
    } else if (coins >= item.price) {
      btn.textContent = `Mua · ${item.price} Xu`;
      btn.classList.add('is-buyable');
      btn.addEventListener('click', () => {
        const res = purchaseShopItem({ id: item.id, category: 'decor', price: item.price });
        if (res.ok) {
          equipShopItem('decor', item.id);
          renderShopContents();
          statusMsg.textContent = `Đã mua và bày ${item.name}!`;
        }
      });
    } else {
      btn.textContent = `Còn thiếu ${item.price - coins} Xu`;
      btn.disabled = true;
    }

    card.append(preview, el('strong', 'shop-item-name', item.name), el('p', 'shop-item-desc', item.desc), btn);
    decorGrid.append(card);
  }
  decorSection.append(decorGrid);

  // Mục 3: Cún đồng hành đã mở khóa (nối catalog.js + rewards.js)
  const dogSection = el('section', 'modal-section');
  dogSection.append(
    el('h3', '', `Cún đồng hành đang sở hữu (${ownedDogs.length})`),
    el('p', 'modal-hint-soft', 'Giữ chuỗi 3 / 7 / 14 / 30 / 60 / 100 ngày sẽ tự động mở khóa thêm cún mới!')
  );
  const dogList = el('div', 'dog-picker-list');
  for (const dogId of ownedDogs) {
    const info = getDogById(dogId) || { id: dogId, name: dogId, bio: '' };
    const isCurrent = dogId === activeDogId;
    const chip = el('button', `dog-picker-chip${isCurrent ? ' is-active' : ''}`);
    chip.type = 'button';
    chip.textContent = isCurrent ? `🐾 ${info.name} ✓` : `🐾 ${info.name}`;
    chip.title = info.bio || info.name;
    chip.disabled = isCurrent;
    chip.addEventListener('click', () => {
      setActivePartner({ dogId });
      renderShopContents();
      statusMsg.textContent = `Đã đổi bạn đồng hành sang ${info.name}!`;
    });
    dogList.append(chip);
  }
  dogSection.append(dogList);

  modal.replaceChildren(head, wallet, statusMsg, frameSection, decorSection, dogSection);
}

export function openShopModal() {
  commitPendingUndo();
  const toast = document.getElementById('undo-toast');
  if (toast) {
    toast.hidden = true;
    toast.replaceChildren();
  }
  renderShopContents();
  const modal = ensureShopModal();
  if (typeof modal.showModal === 'function') {
    if (!modal.open) modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}

// ---------- 4. Xuất ảnh Hóa đơn lướt từ bằng Canvas thuần ----------
function readCssVar(name, fallback) {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

function loadImageSafe(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function wrapLines(ctx, text, maxWidth, maxLines = 3) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

export async function shareReceiptImage({
  scoredCount = 0,
  totalInSession = 12,
  rememberedCount = 0,
  againCount = 0,
  sessionCoins = 0,
  featuredQuote = '',
  hideQuote = false
} = {}) {
  const st = safeState();
  if (!st) return { ok: false };

  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch { /* bỏ qua */ }

  const progress = getDailyProgress();
  const titles = getDynamicTitles();
  const frameMeta = getFrameMeta(st.inventory?.equipped?.frame);
  const partner = st.activePartner || { dogId: 'corgi', outfitTier: 'common' };
  const displayName = st.profile.displayName || 'Cư dân NOTEKA';

  const bg = readCssVar('--bg', '#FFF1F6');
  const surface = readCssVar('--surface', '#FFFFFF');
  const textCol = readCssVar('--text', '#3A1D2E');
  const mutedCol = readCssVar('--muted', '#7A5268');
  const accentCol = readCssVar('--accent', '#C2286B');
  const borderCol = readCssVar('--border-strong', '#D4ABC2');
  const warnSoft = readCssVar('--warn-soft', '#FCF5BF');

  const W = 720;
  const H = featuredQuote && !hideQuote ? 930 : 820;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ok: false };

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = surface;
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 8]);
  ctx.fillRect(42, 42, W - 84, H - 84);
  ctx.strokeRect(42, 42, W - 84, H - 84);
  ctx.setLineDash([]);

  // Khung Avatar + Ảnh Avatar cá nhân
  const avSize = 112;
  const avX = (W - avSize) / 2;
  const avY = 78;
  ctx.fillStyle = frameMeta.colors[1];
  ctx.fillRect(avX - 8, avY - 8, avSize + 16, avSize + 16);
  ctx.strokeStyle = frameMeta.colors[0];
  ctx.lineWidth = 6;
  ctx.strokeRect(avX - 8, avY - 8, avSize + 16, avSize + 16);

  const avatarUrl = st.profile.avatarImageId ? await getImageUrl(st.profile.avatarImageId) : null;
  const avatarImg = await loadImageSafe(avatarUrl);
  if (avatarImg) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(avatarImg, avX, avY, avSize, avSize);
  } else {
    ctx.fillStyle = frameMeta.colors[0];
    ctx.font = '700 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(displayName.charAt(0).toUpperCase() || 'N', W / 2, avY + avSize / 2);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = accentCol;
  ctx.font = '700 32px system-ui, sans-serif';
  ctx.fillText('HÓA ĐƠN LƯỚT TỪ · NOTEKA', W / 2, 246);

  ctx.fillStyle = textCol;
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText(displayName, W / 2, 282);

  ctx.fillStyle = mutedCol;
  ctx.font = '500 18px system-ui, sans-serif';
  const dateStr = new Date().toLocaleDateString('vi-VN');
  ctx.fillText(`${titles[0].label}  ·  ${dateStr}`, W / 2, 312);

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(86, 342);
  ctx.lineTo(W - 86, 342);
  ctx.stroke();
  ctx.setLineDash([]);

  const rows = [
    ['Đã chấm phiên này', `${scoredCount} / ${totalInSession} thẻ`],
    ['Đã nhớ / Ôn lại', `${rememberedCount} / ${againCount}`],
    ['Chuỗi giữ lửa', `${progress.streak} ngày`],
    ['Xu phiên này', `+${sessionCoins} Xu`],
    ['Tổng kho từ', `${progress.totalActive} từ`]
  ];

  let y = 394;
  rows.forEach(([label, val]) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = mutedCol;
    ctx.font = '500 22px system-ui, sans-serif';
    ctx.fillText(label, 92, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = textCol;
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText(val, W - 92, y);
    y += 50;
  });

  // Ưu tiên vẽ sprite cún thật từ sprite-loader; fallback sang cún pixel Canvas
  const spriteRes = drawOutfitOnCanvas(ctx, partner.dogId, partner.outfitTier || 'common', W / 2, y + 76, 0.85);
  if (!spriteRes.drawn) {
    drawPetOnCanvas(ctx, progress.petMood, W / 2 - 32, y + 8, 4);
  }
  y += 94;

  if (featuredQuote && !hideQuote) {
    ctx.fillStyle = warnSoft;
    ctx.fillRect(86, y, W - 172, 102);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 2;
    ctx.strokeRect(86, y, W - 172, 102);

    ctx.textAlign = 'left';
    ctx.fillStyle = textCol;
    ctx.font = '600 19px system-ui, sans-serif';
    const lines = wrapLines(ctx, featuredQuote, W - 212, 3);
    lines.forEach((line, i) => {
      ctx.fillText(line, 106, y + 34 + i * 28);
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = mutedCol;
  ctx.font = '500 16px monospace';
  ctx.fillText('NOTEKA v1.5 · Lướt nhẹ mỗi ngày', W / 2, H - 72);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return { ok: false };

  const fileName = `noteka-receipt-${new Date().toLocaleDateString('sv-SE')}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ title: 'Hóa đơn lướt từ NOTEKA', files: [file] });
      return { ok: true, method: 'share' };
    } catch (error) {
      if (error?.name === 'AbortError') return { ok: true, method: 'cancelled' };
    }
  }

  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return { ok: true, method: 'download' };
}

// ---------- 5. Tự động đồng bộ theo vòng đời app ----------
function syncRewardsAndRender() {
  const st = safeState();
  if (!st) return;
  try {
    useStreakBoneIfNeeded();
    claimStreakRewards();
  } catch (error) {
    console.warn('[pro5] Lỗi kiểm tra phần thưởng chuỗi:', error);
  }
  renderPetStage();
  renderPro5Card();
  if (shopDialog?.open) renderShopContents();
}

function queuePro5Render() {
  if (renderQueued) return;
  renderQueued = true;
  queueMicrotask(() => {
    renderQueued = false;
    renderPetStage();
    renderPro5Card();
    if (shopDialog?.open) renderShopContents();
  });
}

window.addEventListener('auth:ready', (e) => {
  if (e.detail?.allowed) setTimeout(syncRewardsAndRender, 0);
});
window.addEventListener('card:reviewed', () => {
  try { claimStreakRewards(); } catch { /* bỏ qua */ }
  queuePro5Render();
});
window.addEventListener('card:updated', queuePro5Render);
window.addEventListener('partner:changed', queuePro5Render);
window.addEventListener('noteka:state-changed', queuePro5Render);
window.addEventListener('noteka:theme-changed', queuePro5Render);
