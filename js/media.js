// NOTEKA — Kho ảnh IndexedDB `noteka_media_v2` / store `images`
// Khi IndexedDB không dùng được (Private Mode, bị chặn, đầy bộ nhớ) → giữ tạm trong RAM.
const DB_NAME = 'noteka_media_v2';
const STORE = 'images';
const DEFAULT_SIZE = 320;
const TARGET_BYTES = 30 * 1024;
const MAX_INPUT_BYTES = 15 * 1024 * 1024; // chặn ảnh 48MP làm tràn RAM iOS Safari
const OPEN_TIMEOUT_MS = 4000;

const memory = new Map(); // id -> Blob (chỉ dùng khi ghi IndexedDB thất bại)
const urls = new Map();   // id -> ObjectURL đã cấp
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    let settled = false;
    const done = (db) => {
      if (settled) { db?.close(); return; }
      settled = true;
      clearTimeout(timer);
      if (!db) dbPromise = null;
      resolve(db);
    };
    const timer = setTimeout(() => done(null), OPEN_TIMEOUT_MS);
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        db.onclose = () => { dbPromise = null; };
        done(db);
      };
      request.onerror = () => done(null);
    } catch (error) {
      console.warn('[media] IndexedDB không khả dụng:', error);
      done(null);
    }
  });
  return dbPromise;
}

async function run(mode, work) {
  const db = await openDb();
  if (!db) throw new Error('IndexedDB không khả dụng.');
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction bị hủy.'));
  });
}

export async function initMedia() {
  if (!(await openDb())) console.warn('[media] Ảnh chỉ được giữ tạm trong phiên này.');
}

function forgetUrl(id) {
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
}

async function putBlob(id, blob) {
  try {
    await run('readwrite', (store) => store.put(blob, id));
    memory.delete(id);
  } catch (error) {
    console.warn('[media] Không ghi được IndexedDB, giữ ảnh trong RAM:', error);
    memory.set(id, blob);
  }
  forgetUrl(id);
}

async function getBlob(id) {
  if (memory.has(id)) return memory.get(id);
  try {
    const request = await run('readonly', (store) => store.get(id));
    return request.result || null;
  } catch {
    return null;
  }
}

// Giải mã ảnh, tôn trọng hướng xoay EXIF; fallback <img> cho trình duyệt cũ.
async function decodeImage(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch { /* thử cách <img> bên dưới */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error('Không đọc được ảnh (định dạng không được hỗ trợ hoặc file hỏng).');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawSquare(source, size, background) {
  const width = source.naturalWidth || source.width;
  const height = source.naturalHeight || source.height;
  if (!width || !height) throw new Error('Ảnh có kích thước không hợp lệ.');
  const side = Math.min(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không tạo được canvas.');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);
  return canvas;
}

const toBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// WebP 0.78; Safari không xuất được WebP (trả về PNG) → tự đổi sang JPEG 0.80 nền trắng.
async function compress(source, size) {
  let type = 'image/webp';
  let quality = 0.78;
  let canvas = drawSquare(source, size);
  let blob = await toBlob(canvas, type, quality);
  if (!blob || blob.type !== type) {
    type = 'image/jpeg';
    quality = 0.8;
    canvas = drawSquare(source, size, '#ffffff');
    blob = await toBlob(canvas, type, quality);
  }
  while (blob && blob.size > TARGET_BYTES && quality > 0.35) {
    quality -= 0.1;
    blob = await toBlob(canvas, type, quality);
  }
  if (!blob) throw new Error('Không nén được ảnh.');
  return blob;
}

export async function saveImageFile(id, fileOrBlob, { size = DEFAULT_SIZE } = {}) {
  if (!id) throw new Error('Thiếu id ảnh.');
  if (!(fileOrBlob instanceof Blob)) throw new Error('Dữ liệu ảnh phải là File hoặc Blob.');
  if (fileOrBlob.size > MAX_INPUT_BYTES) {
    throw new Error('Ảnh vượt quá giới hạn 15MB. Hãy chọn ảnh nhẹ hơn.');
  }
  const targetSize = Math.max(64, Math.min(512, Math.trunc(Number(size)) || DEFAULT_SIZE));
  const source = await decodeImage(fileOrBlob);
  try {
    const blob = await compress(source, targetSize);
    await putBlob(id, blob);
    return { id, sizeBytes: blob.size, width: targetSize, height: targetSize };
  } finally {
    source.close?.();
  }
}

export async function getImageUrl(id) {
  if (!id) return null;
  if (urls.has(id)) return urls.get(id);
  const blob = await getBlob(id);
  if (!blob) return null;
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  return urls.get(id);
}

export async function deleteImage(id) {
  memory.delete(id);
  forgetUrl(id);
  try {
    await run('readwrite', (store) => store.delete(id));
  } catch (error) {
    console.warn('[media] Không xóa được ảnh:', error);
  }
}

export async function clearAllImages() {
  memory.clear();
  [...urls.keys()].forEach(forgetUrl);
  try {
    await run('readwrite', (store) => store.clear());
  } catch (error) {
    console.warn('[media] Không xóa được kho ảnh:', error);
  }
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

function dataUrlToBlob(dataUrl) {
  const match = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) return null;
  try {
    const bytes = Uint8Array.from(atob(match[2].replace(/\s+/g, '')), (ch) => ch.charCodeAt(0));
    return new Blob([bytes], { type: match[1] });
  } catch {
    return null;
  }
}

export async function exportAllImagesBase64(allowedIds) {
  const allowed = allowedIds ? new Set(allowedIds) : null;
  const blobs = new Map();
  try {
    const [keys, values] = await run('readonly', (store) => [store.getAllKeys(), store.getAll()]);
    keys.result.forEach((key, i) => blobs.set(String(key), values.result[i]));
  } catch (error) {
    if (await openDb()) throw error;
  }
  memory.forEach((blob, id) => blobs.set(id, blob));

  const result = {};
  for (const [id, blob] of blobs) {
    if (!allowed || allowed.has(id)) result[id] = await blobToDataUrl(blob);
  }
  return result;
}

export async function importAllImagesBase64(map) {
  let count = 0;
  for (const [id, dataUrl] of Object.entries(map || {})) {
    const blob = typeof dataUrl === 'string' ? dataUrlToBlob(dataUrl) : null;
    if (!blob) continue;
    await putBlob(id, blob);
    count += 1;
  }
  return count;
}
