// NOTEKA — Tra từ (timeout 4s, LRU cache, tôn trọng enableLookup) + Phát âm iOS-safe.
// Mọi hàm public đều KHÔNG throw vì lỗi mạng/API. Kết quả là text thô, chỉ gán bằng textContent/value.
import { getState, getLanguageMeta } from './store.js';

const CACHE_KEY = 'noteka_lookup_cache_v2';
const CACHE_MAX = 200;
const TIMEOUT_MS = 4000;
const DICT_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const MEMORY_URL = 'https://api.mymemory.translated.net/get';
const DATAMUSE_URL = 'https://api.datamuse.com/words';
const SOURCE_CODES = { jp: 'ja' };
const KNOWN_TRANSLATION_CODES = new Set(['en', 'ja', 'fr', 'ko', 'de', 'es', 'it', 'zh', 'th', 'ru']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').normalize('NFC');
const cacheKey = (word, lang) => `${clean(lang).toLowerCase() || 'en'}:${clean(word).toLowerCase()}`;
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

function safeAudioUrl(value) {
  const url = String(value || '');
  const full = url.startsWith('//') ? `https:${url}` : url;
  return /^https:\/\//i.test(full) ? full : null;
}

// Giải mã HTML entity thủ công — tuyệt đối không dùng innerHTML
function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()];
    const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return value <= 0x10ffff ? String.fromCodePoint(value) : whole;
  });
}

// ---------- Cache LRU ----------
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

// Đọc đồng bộ để giữ user gesture trên iOS Safari
export function peekAudioUrl(word, lang = 'en') {
  return safeAudioUrl(readCache().get(cacheKey(word, lang))?.audioUrl);
}

function resolveLangConfig(lang) {
  const code = clean(lang).toLowerCase() || 'en';
  try {
    const meta = getLanguageMeta(code);
    if (meta && meta.code === code) return meta;
  } catch { /* store chưa init */ }
  const iso = SOURCE_CODES[code] || code;
  return { code, speech: '', enableLookup: KNOWN_TRANSLATION_CODES.has(iso) };
}

// ---------- Mạng (AbortController 4s) ----------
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
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDictionary(word) {
  let entries;
  try {
    entries = await fetchJson(`${DICT_URL}${encodeURIComponent(word)}`);
  } catch (error) {
    if (error.status === 404) return {};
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

async function fetchMeaning(word, source) {
  const params = new URLSearchParams({ q: word, langpair: `${source}|vi` });
  const data = await fetchJson(`${MEMORY_URL}?${params}`);
  const text = clean(decodeEntities(String(data?.responseData?.translatedText || '')));
  if (Number(data?.responseStatus) !== 200 || data?.quotaFinished || /MYMEMORY WARNING/i.test(text)) {
    throw new Error('MyMemory lỗi hoặc hết hạn mức.');
  }
  return text.toLowerCase() === word.toLowerCase() ? '' : text;
}

export async function lookupWord(query, lang = 'en') {
  const word = clean(query);
  const code = clean(lang).toLowerCase() || 'en';
  const blank = {
    word,
    phonetic: '',
    meaning: '',
    example: '',
    audioUrl: null,
    fromCache: false,
    manualRequired: false,
    reason: null
  };
  if (!word) return blank;

  const langMeta = resolveLangConfig(code);
  const source = SOURCE_CODES[code] || code;
  if (!langMeta.enableLookup || !KNOWN_TRANSLATION_CODES.has(source)) {
    return { ...blank, manualRequired: true, reason: 'lookup-disabled' };
  }

  const key = cacheKey(word, code);
  const hit = readCache().get(key);
  if (hit) {
    remember(key, hit);
    return { ...blank, ...hit, word, audioUrl: safeAudioUrl(hit.audioUrl), fromCache: true };
  }
  if (isOffline()) {
    return { ...blank, offline: true, manualRequired: true, reason: 'offline' };
  }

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

  const dictErr = dictionary.status === 'rejected' ? dictionary.reason : null;
  const transErr = translation.status === 'rejected' ? translation.reason : null;
  const failed = !!(dictErr || transErr);
  const timedOut = dictErr?.name === 'AbortError' || transErr?.name === 'AbortError';

  if (!failed && data.meaning) remember(key, data);

  return {
    ...blank,
    ...data,
    ...(failed && {
      offline: true,
      manualRequired: !data.meaning,
      reason: timedOut ? 'timeout' : 'api-error'
    })
  };
}

// ---------- Từ liên quan ----------
function boxOneWords(exclude, limit) {
  try {
    const words = getState().cards
      .filter((card) => !card.deletedAt && card.box === 1 && !exclude.has(card.word.toLowerCase()))
      .sort((a, b) => b.wrongCount - a.wrongCount)
      .map((card) => card.word);
    return [...new Set(words)].slice(0, limit);
  } catch {
    return [];
  }
}

export async function fetchRelatedWords(seedWords, limit = 10, lang = 'en') {
  const max = Math.max(0, Math.trunc(Number(limit)) || 0);
  if (!max) return [];
  const seeds = (Array.isArray(seedWords) ? seedWords : [seedWords]).map(clean).filter(Boolean);
  const exclude = new Set(seeds.map((s) => s.toLowerCase()));
  const code = clean(lang).toLowerCase() || 'en';
  const latin = code === 'en' ? seeds.filter((s) => /^[a-z][a-z' -]*$/i.test(s)).slice(0, 3) : [];
  if (!latin.length || isOffline()) return boxOneWords(exclude, max);

  const results = await Promise.allSettled(latin.map((seed) =>
    fetchJson(`${DATAMUSE_URL}?${new URLSearchParams({ ml: seed, max: String(max) })}`)));
  const lists = results.filter((r) => r.status === 'fulfilled' && Array.isArray(r.value)).map((r) => r.value);
  if (!lists.length) return boxOneWords(exclude, max);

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

// ---------- Phát âm an toàn trên iOS Safari (Web Speech API đồng bộ) ----------
let cachedVoices = [];
let voicesReady = false;

function refreshVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const list = window.speechSynthesis.getVoices();
  if (list && list.length) {
    cachedVoices = list;
    voicesReady = true;
  }
}

export function initSpeechVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  refreshVoices();
  window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
}

function resolveSpeechCode(langOrCode) {
  const raw = clean(langOrCode);
  if (!raw) return '';
  if (raw.includes('-')) return raw;
  const meta = resolveLangConfig(raw);
  return meta.speech || '';
}

function pickBestVoice(speechCode) {
  if (!speechCode) return null;
  if (!cachedVoices.length) refreshVoices();
  const target = speechCode.toLowerCase();
  const prefix = target.split('-')[0];
  return (
    cachedVoices.find((v) => v.lang?.toLowerCase() === target && v.localService) ||
    cachedVoices.find((v) => v.lang?.toLowerCase() === target) ||
    cachedVoices.find((v) => v.lang?.toLowerCase().startsWith(prefix) && v.localService) ||
    cachedVoices.find((v) => v.lang?.toLowerCase().startsWith(prefix)) ||
    null
  );
}

export function hasSpeechSupport(langOrCode) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const speechCode = resolveSpeechCode(langOrCode);
  if (!speechCode) return false;
  if (!voicesReady) return true; // iOS chưa nạp danh sách giọng vẫn có thể phát theo lang
  return !!pickBestVoice(speechCode);
}

// BẮT BUỘC gọi đồng bộ trực tiếp trong sự kiện chạm của người dùng trên iOS Safari
export function speakWord(text, langOrCode) {
  const phrase = clean(text);
  const speechCode = resolveSpeechCode(langOrCode);
  if (!phrase || !speechCode || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(phrase);
    utterance.lang = speechCode;
    const voice = pickBestVoice(speechCode);
    if (voice) utterance.voice = voice;
    utterance.rate = 0.95;
    synth.speak(utterance);
    return true;
  } catch (error) {
    console.warn('[lookup] Không phát âm được:', error);
    return false;
  }
}

// Ưu tiên link audio đã cache (đồng bộ), rơi về Web Speech API nếu không có
export function playWordAudio(word, lang = 'en', speechCode = null) {
  const url = peekAudioUrl(word, lang);
  const fallbackCode = speechCode || lang;
  if (url) {
    try {
      const audio = new Audio(url);
      audio.play().catch(() => { speakWord(word, fallbackCode); });
      return true;
    } catch {
      return speakWord(word, fallbackCode);
    }
  }
  return speakWord(word, fallbackCode);
}

// Tạo DOM furigana tiếng Nhật an toàn (không innerHTML)
// reading: [{ text: '勉強', rt: 'べんきょう' }, { text: 'する' }]
export function buildRubyFragment(reading) {
  const frag = document.createDocumentFragment();
  if (!Array.isArray(reading)) return frag;
  for (const part of reading) {
    const text = String(part?.text ?? '');
    const rt = String(part?.rt ?? '');
    if (!rt) {
      frag.append(text);
      continue;
    }
    const ruby = document.createElement('ruby');
    const top = document.createElement('rt');
    top.textContent = rt;
    ruby.append(text, top);
    frag.append(ruby);
  }
  return frag;
}
