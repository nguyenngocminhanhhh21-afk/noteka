// ==========================================================================
// NOTEKA — Sprite Loader cho assets/outfits_sprites.json
// footAnchor / headAnchor là tọa độ TƯƠNG ĐỐI trong ô sprite (không phải trên sheet).
// Đường dẫn "sheet" trong JSON được hiểu theo trang HTML (document), không theo JSON.
// ==========================================================================

const DEFAULT_JSON_URL = './assets/outfits_sprites.json';

let atlas = null;      // kết quả lần tải gần nhất
let pending = null;    // cache Promise
let pendingUrl = null;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Không tải được ảnh: ${url}`));
    image.src = url;
  });
}

async function fetchAtlas(jsonUrl) {
  let data = null;
  try {
    const response = await fetch(jsonUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status} khi tải ${jsonUrl}`);
    const json = await response.json();
    if (!json?.sheet || !json?.sprites) throw new Error('outfits_sprites.json thiếu "sheet" hoặc "sprites".');
    data = json;
    const sheetUrl = new URL(data.sheet, document.baseURI).href;
    const image = await loadImage(sheetUrl);
    return { ok: true, fallback: false, data, image, sheetUrl, error: null };
  } catch (error) {
    console.warn('[sprite-loader] Dùng chế độ fallback:', error);
    // Giữ lại data (nếu JSON đã đọc được) để vẫn tra được metadata
    return { ok: false, fallback: true, data, image: null, sheetUrl: null, error: String(error?.message || error) };
  }
}

// Không bao giờ reject. Lỗi thì xóa cache để lần gọi sau được thử lại.
export function loadOutfitAtlas(jsonUrl = DEFAULT_JSON_URL) {
  if (pending && pendingUrl === jsonUrl) return pending;
  pendingUrl = jsonUrl;
  const request = fetchAtlas(jsonUrl).then((result) => {
    if (pending === request) {
      atlas = result;
      if (!result.ok) pending = null;
    }
    return result;
  });
  pending = request;
  return request;
}

// Trả null nếu atlas chưa tải hoặc không có giống cún này (VD: STREAK_DOGS)
export function getOutfitSprite(dogId, tier = 'common') {
  const sprites = atlas?.data?.sprites;
  if (!sprites) return null;
  return sprites[`${dogId}:${tier}`] || sprites[`${dogId}:common`] || null;
}

// (footX, footY) là điểm chân trên canvas. Luôn trả { headX, headY, drawn }.
export function drawOutfitOnCanvas(ctx, dogId, tier, footX, footY, scale = 1, opts = { flipX: false }) {
  ctx.imageSmoothingEnabled = false;
  const sprite = getOutfitSprite(dogId, tier);
  const flip = opts?.flipX ? -1 : 1;
  const foot = sprite?.footAnchor || { x: 48, y: 92 };
  const head = sprite?.headAnchor || { x: 48, y: 12 };
  const result = {
    headX: footX + (head.x - foot.x) * scale * flip,
    headY: footY + (head.y - foot.y) * scale,
    drawn: false
  };
  if (!sprite || !atlas?.image) return result;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(Math.round(footX), Math.round(footY));
  ctx.scale(flip, 1);
  ctx.drawImage(
    atlas.image,
    sprite.x, sprite.y, sprite.w, sprite.h,
    Math.round(-foot.x * scale), Math.round(-foot.y * scale),
    sprite.w * scale, sprite.h * scale
  );
  ctx.restore();
  result.drawn = true;
  return result;
}

// Gọi sau khi await loadOutfitAtlas(). Trả false nếu đang fallback.
export function applyOutfitCss(el, dogId, tier, displaySize = 96) {
  if (!el) return false;
  const sprite = getOutfitSprite(dogId, tier);
  if (!sprite || !atlas?.image) {
    el.style.backgroundImage = '';
    el.dataset.sprite = 'fallback';
    return false;
  }
  const { cellWidth, cellHeight, cols, rows } = atlas.data;
  const scale = displaySize / cellWidth;

  el.style.width = `${displaySize}px`;
  el.style.height = `${cellHeight * scale}px`;
  el.style.backgroundImage = `url("${atlas.sheetUrl}")`;
  el.style.backgroundRepeat = 'no-repeat';
  el.style.backgroundSize = `${cols * cellWidth * scale}px ${rows * cellHeight * scale}px`;
  el.style.backgroundPosition = `${-sprite.x * scale}px ${-sprite.y * scale}px`;
  el.style.imageRendering = 'pixelated';
  el.dataset.sprite = 'ready';
  return true;
}
