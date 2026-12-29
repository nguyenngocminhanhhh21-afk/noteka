// NOTEKA — Tra từ: cache localStorage → Free Dictionary + MyMemory; từ liên quan: Datamuse.
// Mọi hàm public đều KHÔNG throw vì lỗi mạng/API. Kết quả là text thô, chỉ gán bằng textContent/value.
import { getState } from './store.js';

const CACHE_KEY = 'noteka_lookup_cache_v2';
const CACHE_MAX = 200;
const TIMEOUT_MS = 6000;
const DICT_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const MEMORY_URL = 'https://api.mymemory.translated.net/get';
const DATAMUSE_URL = 'https://api.datamuse.com/words';
const SOURCE_CODES = { jp: 'ja' }; // mã kệ NOTEKA → mã ISO của MyMemory
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').normalize('NFC');
const cacheKey = (word, lang) => `${clean(lang).toLowerCase() || 'en'}:${clean(word).toLowerCase()}`;
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// Chỉ nhận link âm thanh https (dữ liệu từ API không đáng tin tuyệt đối)
function safeAudioUrl(value) {
  const url = String(value || '');
  const full = url.startsWith('//') ? `https:${url}` : url;
  return /^https:\/\//i.test(full) ? full : null;
}

// MyMemory đôi khi trả HTML entity; giải mã thủ công, không dùng innerHTML
function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()];
    const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return value <= 0x10ffff ? String.fromCodePoint(value) : whole;
  });
}

// ---------- Cache (Map giữ thứ tự: cũ nhất đứng đầu) ----------
function readCache() {
  try {
    const list = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
    return new Map(Array.isArray(list) ? list.filter((pair) => Array.isArray(pair) && pair[1]) : []);
  } catch {
    return new Map();
  }
}

function writeCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify([...cache].slice(-CACHE_MAX)));
  } catch (error) {
    console.warn('[lookup] Không ghi được cache:', error);
  }
}

function remember(key, data) {
  const cache = readCache();
  cache.delete(key);
  cache.set(key, data);
  writeCache(cache);
}

// Đọc đồng bộ để nút phát âm giữ được "user gesture" trên iOS
export function peekAudioUrl(word, lang = 'en') {
  return safeAudioUrl(readCache().get(cacheKey(word, lang))?.audioUrl);
}

// ---------- Mạng ----------
async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return await response.json(); // timeout bao luôn cả lúc đọc body
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDictionary(word) {
  let entries;
  try {
    entries = await fetchJson(`${DICT_URL}${encodeURIComponent(word)}`);
  } catch (error) {
    if (error.status === 404) return {}; // không có trong từ điển ≠ lỗi mạng
    throw error;
  }
  const list = Array.isArray(entries) ? entries : [];
  const phonetics = list.flatMap((entry) => entry.phonetics || []);
  const definitions = list.flatMap((entry) => entry.meanings || []).flatMap((m) => m.definitions || []);
  return {
    phonetic: list.find((entry) => entry.phonetic)?.phonetic || phonetics.find((p) => p.text)?.text || '',
    example: definitions.find((d) => d.example)?.example || '',
    audioUrl: safeAudioUrl(phonetics.find((p) => p.audio)?.audio)
  };
}

// Ẩn danh: KHÔNG gửi tham số `de` (email)
async function fetchMeaning(word, source) {
  const params = new URLSearchParams({ q: word, langpair: `${source}|vi` });
  const data = await fetchJson(`${MEMORY_URL}?${params}`);
  const text = clean(decodeEntities(String(data?.responseData?.translatedText || '')));
  // Hết hạn mức: MyMemory có thể vẫn trả HTTP 200
  if (Number(data?.responseStatus) !== 200 || data?.quotaFinished || /MYMEMORY WARNING/i.test(text)) {
    throw new Error('MyMemory lỗi hoặc hết hạn mức.');
  }
  return text.toLowerCase() === word.toLowerCase() ? '' : text; // trả lại nguyên từ = chưa dịch được
}

export async function lookupWord(query, lang = 'en') {
  const word = clean(query);
  const code = clean(lang).toLowerCase() || 'en';
  const blank = { word, phonetic: '', meaning: '', example: '', audioUrl: null, fromCache: false };
  if (!word) return blank;

  const key = cacheKey(word, code);
  const hit = readCache().get(key);
  if (hit) {
    remember(key, hit); // đẩy lên cuối hàng (LRU)
    return { ...blank, ...hit, word, audioUrl: safeAudioUrl(hit.audioUrl), fromCache: true };
  }
  if (isOffline()) return { ...blank, offline: true };

  const source = SOURCE_CODES[code] || code;
  const [dictionary, translation] = await Promise.allSettled([
    source === 'en' ? fetchDictionary(word) : Promise.resolve({}),
    fetchMeaning(word, source)
  ]);
  const info = dictionary.status === 'fulfilled' ? dictionary.value : {};
  const data = {
    phonetic: info.phonetic || '',
    meaning: translation.status === 'fulfilled' ? translation.value : '',
    example: info.example || '',
    audioUrl: info.audioUrl || null
  };
  const failed = dictionary.status === 'rejected' || translation.status === 'rejected';
  if (!failed && data.meaning) remember(key, data); // không cache kết quả thiếu
  // Một API lỗi: vẫn giữ phần lấy được, gắn offline để UI mời nhập tay
  return { ...blank, ...data, ...(failed && { offline: true }) };
}

// ---------- Từ liên quan ----------
function boxOneWords(exclude, limit) {
  try {
    const words = getState().cards
      .filter((card) => card.box === 1 && !exclude.has(card.word.toLowerCase()))
      .sort((a, b) => b.wrongCount - a.wrongCount)
      .map((card) => card.word);
    return [...new Set(words)].slice(0, limit);
  } catch {
    return []; // store chưa khởi tạo
  }
}

export async function fetchRelatedWords(seedWords, limit = 10, lang = 'en') {
  const max = Math.max(0, Math.trunc(Number(limit)) || 0);
  if (!max) return [];
  const seeds = (Array.isArray(seedWords) ? seedWords : [seedWords]).map(clean).filter(Boolean);
  const exclude = new Set(seeds.map((s) => s.toLowerCase()));
  // Datamuse chỉ hiểu tiếng Anh
  const code = clean(lang).toLowerCase() || 'en';
  const latin = code === 'en' ? seeds.filter((s) => /^[a-z][a-z' -]*$/i.test(s)).slice(0, 3) : [];
  if (!latin.length || isOffline()) return boxOneWords(exclude, max);

  const results = await Promise.allSettled(latin.map((seed) =>
    fetchJson(`${DATAMUSE_URL}?${new URLSearchParams({ ml: seed, max: String(max) })}`)));
  const lists = results.filter((r) => r.status === 'fulfilled' && Array.isArray(r.value)).map((r) => r.value);
  if (!lists.length) return boxOneWords(exclude, max);

  // Trộn xen kẽ để mỗi từ gốc đều có đại diện
  const merged = new Set();
  const longest = Math.max(...lists.map((list) => list.length));
  for (let i = 0; i < longest && merged.size < max; i += 1) {
    for (const list of lists) {
      const word = clean(list[i]?.word);
      if (word && !exclude.has(word.toLowerCase()) && merged.size < max) merged.add(word);
    }
  }
  return [...merged];
}
