// ==========================================================================
// NOTEKA — Store v2 (schemaVersion 2 · Leitner · Migration · Backup)
// Phần cuối file giữ nguyên tên export v1 (word/sense) chạy trên mảng cards v2.
// ==========================================================================
import { getCurrentUser, DEV_BYPASS_AUTH } from './auth.js';
import { exportAllImagesBase64, importAllImagesBase64, deleteImage } from './media.js';

const V1_KEY = 'noteka_zine_v1';
const V1_SNAPSHOT_KEY = 'noteka_v1_backup_snapshot';
const V1_OWNER_KEY = 'noteka_v1_migrated_to';
const v2Key = (uid) => `noteka_v2_${uid}`;

const DAY_MS = 86400000;
const INTERVAL_DAYS = [1, 3, 7, 14]; // Box 1..4
const LOG_LIMIT = 30;
const DEFAULT_TOPIC = 'Chưa phân loại';
const DEFAULT_POS = 'Từ vựng';
const COMMON_SUBTOPIC = 'Chung';

export const AI_IMPORT_PROMPT = `Hãy đọc tài liệu từ vựng tôi gửi bên dưới và trích xuất thành một mảng JSON chuẩn (chỉ trả về JSON, không giải thích thêm) theo cấu trúc sau:
[
  {
    "term": "từ vựng gốc",
    "phonetic": "phiên âm IPA / Hiragana / Romaji",
    "extra": "giống từ (n.m./n.f.) hoặc lượng từ (nếu có, không thì để rỗng)",
    "pos": "loại từ (Danh từ / Động từ / Tính từ...)",
    "topic": "Chủ đề lớn (VD: Kinh tế, Động vật, Gia đình, Đời sống, Thiên nhiên)",
    "subtopic": "Nhánh con nếu có (VD: Dưới nước, Thú cưng, Tài chính; không có để rỗng)",
    "meaning": "Nghĩa tiếng Việt ngắn gọn 1 dòng cho mặt Flashcard",
    "nuance": "Sắc thái dùng / phân biệt trang trọng hay suồng sã",
    "collocations": ["cụm từ hay đi kèm 1", "cụm từ 2"],
    "examples": ["Câu ví dụ ngắn chứa chính từ vựng đó."],
    "related": ["từ liên quan 1", "từ liên quan 2"]
  }
]`;

export const SAMPLE_IMPORT_JSON = [
  {
    term: 'inflation',
    phonetic: '/ɪnˈfleɪ.ʃən/',
    pos: 'Danh từ',
    topic: 'Kinh tế',
    subtopic: 'Vĩ mô',
    meaning: 'Lạm phát, mức giá chung tăng cao',
    nuance: 'Từ trùng lặp để kiểm tra bộ lọc tự gắn thêm nhãn nguồn.',
    collocations: ['curb inflation'],
    examples: ['Rising inflation reduces household purchasing power.'],
    related: ['dividend', 'bank']
  },
  {
    term: 'bank',
    phonetic: '/bæŋk/',
    pos: 'Động từ',
    topic: 'Đời sống',
    subtopic: 'Giao tiếp',
    meaning: 'Tin cậy hoàn toàn, trông cậy vào ai/điều gì (bank on)',
    nuance: 'Đa nghĩa mới của từ bank — sẽ gộp vào trang Từ điển cũ nhưng tách thẻ Flashcard mới.',
    collocations: ['bank on someone', 'you can bank on it'],
    examples: ['You can always bank on her when a deadline gets tight.'],
    related: ['resilient']
  },
  {
    term: 'otter',
    phonetic: '/ˈɒt.ər/',
    pos: 'Danh từ',
    topic: 'Động vật',
    subtopic: 'Dưới nước',
    meaning: 'Rái cá (hay nắm tay nhau khi ngủ trôi trên mặt nước)',
    nuance: 'Tự động gom thẳng vào nhánh con Động vật → Dưới nước.',
    collocations: ['sea otter', 'river otter'],
    examples: ['A sea otter floated calmly on its back near the pier.'],
    related: ['narwhal', 'capybara']
  }
];

const DEFAULT_LANGUAGES = [
  { code: 'en', label: 'EN', name: 'English', speech: 'en-US', schema: 'standard' },
  { code: 'fr', label: 'FR', name: 'Français', speech: 'fr-FR', schema: 'gendered' },
  { code: 'ko', label: 'KO', name: '한국어', speech: 'ko-KR', schema: 'cjk' },
  { code: 'jp', label: 'JP', name: '日本語', speech: 'ja-JP', schema: 'cjk' }
];

// [lang, word, phonetic, meaning, example, topic]
const STARTER_CARDS = [
  ['en', 'apple', '/ˈæp.əl/', 'Quả táo', 'I eat an apple every morning.', 'Ẩm thực'],
  ['en', 'water', '/ˈwɔː.tər/', 'Nước', 'Please drink more water.', 'Ẩm thực'],
  ['en', 'family', '/ˈfæm.əl.i/', 'Gia đình', 'My family has dinner together.', 'Gia đình'],
  ['en', 'friend', '/frend/', 'Bạn bè', 'She is my best friend.', 'Quan hệ'],
  ['en', 'house', '/haʊs/', 'Ngôi nhà', 'Their house has a small garden.', 'Đời sống'],
  ['en', 'book', '/bʊk/', 'Quyển sách', 'I borrowed a book from the library.', 'Học tập'],
  ['en', 'school', '/skuːl/', 'Trường học', 'The school is near the station.', 'Học tập'],
  ['en', 'morning', '/ˈmɔː.nɪŋ/', 'Buổi sáng', 'I run in the morning.', 'Thời gian'],
  ['en', 'work', '/wɜːk/', 'Làm việc, công việc', 'I work from home on Fridays.', 'Đời sống'],
  ['en', 'happy', '/ˈhæp.i/', 'Vui vẻ, hạnh phúc', 'The good news made him happy.', 'Cảm xúc'],
  ['jp', '水', 'みず · mizu', 'Nước', '毎朝水を飲みます。', 'Ẩm thực'],
  ['jp', '食べる', 'たべる · taberu', 'Ăn', '朝ご飯を食べます。', 'Ẩm thực'],
  ['jp', '飲む', 'のむ · nomu', 'Uống', 'お茶を飲みます。', 'Ẩm thực'],
  ['jp', '行く', 'いく · iku', 'Đi', '明日、学校へ行きます。', 'Đời sống'],
  ['jp', '見る', 'みる · miru', 'Xem, nhìn', '週末に映画を見ます。', 'Đời sống'],
  ['jp', '本', 'ほん · hon', 'Sách', 'これは日本語の本です。', 'Học tập'],
  ['jp', '学校', 'がっこう · gakkō', 'Trường học', '学校は駅の近くです。', 'Học tập'],
  ['jp', '先生', 'せんせい · sensei', 'Thầy giáo, cô giáo', '先生は親切です。', 'Học tập'],
  ['jp', '友達', 'ともだち · tomodachi', 'Bạn bè', '友達と公園で遊びます。', 'Quan hệ'],
  ['jp', '今日', 'きょう · kyō', 'Hôm nay', '今日はいい天気です。', 'Thời gian']
];

let state = null;
let persist = true;
let storageIssue = null;
let lastUndo = null; // snapshot 1 bước, chỉ nằm trong RAM

// ---------- Tiện ích ----------
function cleanText(value) {
  return String(value ?? '').trim().normalize('NFC');
}

function compareKey(value) {
  return cleanText(value).toLowerCase();
}

function toList(value, splitter = /[,;\n]+/) {
  const items = Array.isArray(value) ? value : String(value ?? '').split(splitter);
  return items.map(cleanText).filter(Boolean);
}

function mergeLists(current, incoming) {
  const result = [...(current || [])];
  const seen = new Set(result.map(compareKey));
  for (const item of incoming) {
    if (!seen.has(compareKey(item))) {
      seen.add(compareKey(item));
      result.push(item);
    }
  }
  return result;
}

function createId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

const clampBox = (box) => Math.min(4, Math.max(1, Math.trunc(Number(box)) || 1));
const wordIdOf = (card) => card.id.split('::')[0];
const senseIdOf = (card) => card.id.split('::')[1] ?? card.id;
const isV1 = (data) => !!data && Array.isArray(data.languages) && Array.isArray(data.words);

// Ngày theo giờ địa phương (v1 dùng UTC nên ở VN ngày mới bắt đầu lúc 07:00)
function dateKey(ts = Date.now()) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function yesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return dateKey(d.getTime());
}

function readKey(key) {
  try {
    return { ok: true, value: localStorage.getItem(key) };
  } catch {
    return { ok: false, value: null };
  }
}

function writeKey(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.warn(`[store] Không ghi được "${key}":`, error);
    return false;
  }
}

function emit(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

// ---------- Dựng card & state ----------
function buildCard(raw = {}) {
  const now = Date.now();
  const card = {
    id: '', word: '', phonetic: '', meaning: '', example: '', lang: 'en', topic: DEFAULT_TOPIC,
    box: 1, dueAt: now, wrongCount: 0, lastReviewedDate: null, createdAt: now, updatedAt: now,
    stampImageId: null, personalNote: '', dogEared: false,
    ...raw,
    // ext: trường v1 không có trong Contract, giữ lại để không mất dữ liệu
    ext: {
      pos: DEFAULT_POS, subtopic: '', extra: '', nuance: '', collocations: [], examples: [],
      related: [], sourceIds: [], lastReviewedAt: null, ...(raw.ext || {})
    }
  };
  card.id ||= `${createId('w')}::${createId('s')}`;
  card.box = clampBox(card.box);
  for (const key of ['word', 'phonetic', 'meaning', 'example', 'personalNote']) card[key] = String(card[key] ?? '');
  for (const key of ['collocations', 'examples', 'related', 'sourceIds']) {
    if (!Array.isArray(card.ext[key])) card.ext[key] = [];
  }
  return card;
}

function createState(uid) {
  return {
    schemaVersion: 2,
    uid,
    profile: { displayName: '', handle: '', avatarImageId: null, dailyGoal: 15, languages: DEFAULT_LANGUAGES.map((l) => l.code) },
    streak: { current: 0, best: 0, lastActiveDate: null, streakBones: 0 },
    today: { date: dateKey(), reviewedCount: 0, addedCount: 0 },
    activePartner: { dogId: 'corgi', outfitTier: 'common', accessoryId: null },
    cards: [],
    pollStats: {},
    activityLog: [],
    collection: { dogs: ['corgi'], outfits: {}, shards: 0, wishlistDogId: null, pity: { epic: 0, leg: 0 }, bestiary: {} },
    library: {
      settings: { theme: 'vermilion', sound: true, flipMode: 'cardstock', activeLang: 'en' },
      languages: DEFAULT_LANGUAGES.map((l) => ({ ...l })),
      sources: []
    }
  };
}

function seededState(uid) {
  const next = createState(uid);
  next.cards = STARTER_CARDS.map(([lang, word, phonetic, meaning, example, topic], i) => buildCard({
    id: `w-starter-${lang}-${i + 1}::s-1`,
    lang, word, phonetic, meaning, example, topic,
    ext: { examples: [example] }
  }));
  return next;
}

function reviveState(data, uid) {
  if (data?.schemaVersion !== 2 || !Array.isArray(data.cards)) {
    throw new Error('Dữ liệu không đúng schemaVersion 2.');
  }
  const base = createState(uid);
  const merge = (key) => ({ ...base[key], ...(data[key] || {}) });
  const next = {
    ...base,
    ...data,
    uid,
    profile: merge('profile'),
    streak: merge('streak'),
    today: merge('today'),
    activePartner: merge('activePartner'),
    collection: merge('collection'),
    library: merge('library'),
    pollStats: data.pollStats || {},
    activityLog: Array.isArray(data.activityLog) ? data.activityLog.slice(0, LOG_LIMIT) : [],
    cards: data.cards.filter((c) => c && typeof c === 'object').map(buildCard)
  };
  if (!next.library.languages?.length) next.library.languages = base.library.languages;
  if (!Array.isArray(next.library.sources)) next.library.sources = [];
  return next;
}

// ---------- Migration v1 → v2 ----------
function cardFromSense(id, word, sense, sourceTimes) {
  const box = clampBox(sense.box);
  const nextReview = Number(sense.nextReview) || 0; // 0 = chưa ôn lần nào
  const lastReviewed = Number(sense.lastReviewed) || null;
  const times = (sense.sourceIds || []).map((sid) => sourceTimes.get(sid)).filter(Number.isFinite);
  const createdAt = times.length ? Math.min(...times) : lastReviewed || Date.now();
  return buildCard({
    id,
    word: word.term,
    phonetic: word.phonetic,
    meaning: sense.meaning,
    example: sense.examples?.[0] || '',
    lang: word.lang,
    topic: sense.topic || DEFAULT_TOPIC,
    box,
    dueAt: box === 1 ? Math.min(nextReview, Date.now()) : nextReview, // v1: ngăn 1 luôn đến hạn
    lastReviewedDate: nextReview && lastReviewed ? dateKey(lastReviewed) : null,
    createdAt,
    updatedAt: lastReviewed || createdAt,
    personalNote: word.personalNote || '',
    dogEared: !!word.dogEared,
    ext: {
      pos: sense.pos || DEFAULT_POS,
      subtopic: sense.subtopic || '',
      extra: word.extra || '',
      nuance: sense.nuance || '',
      collocations: sense.collocations,
      examples: sense.examples,
      related: word.related,
      sourceIds: sense.sourceIds,
      lastReviewedAt: lastReviewed
    }
  });
}

function convertV1(v1, uid) {
  const next = createState(uid);
  const { todayReviewed, todayDate, ...settings } = v1.settings || {};
  next.library = {
    settings: { ...next.library.settings, ...settings },
    languages: v1.languages.length ? v1.languages : next.library.languages,
    sources: Array.isArray(v1.sources) ? v1.sources : []
  };
  next.profile.languages = next.library.languages.map((l) => l.code);
  if (todayDate === new Date().toISOString().slice(0, 10)) next.today.reviewedCount = Number(todayReviewed) || 0;

  const sourceTimes = new Map(next.library.sources.map((s) => [s.id, s.createdAt]));
  const used = new Set();
  for (const word of v1.words.filter(Boolean)) {
    const wordId = word.id || createId(`w-${word.lang}`);
    for (const sense of word.senses?.length ? word.senses : [{}]) {
      let id = `${wordId}::${sense.id || createId('s')}`;
      if (used.has(id)) id = `${id}-${createId('dup')}`;
      used.add(id);
      next.cards.push(cardFromSense(id, word, sense, sourceTimes));
    }
  }
  return next;
}

// Trả null nếu không có gì để migrate. Không bao giờ sửa/xóa key v1.
export function migrate(uid) {
  const current = readKey(v2Key(uid)).value;
  if (current) {
    try {
      reviveState(JSON.parse(current), uid);
      return null; // đã có v2 hợp lệ → không ghi đè
    } catch { /* v2 hỏng → khôi phục từ v1 */ }
  }
  const raw = readKey(V1_KEY).value;
  if (raw === null) return null;
  const owner = readKey(V1_OWNER_KEY).value;
  if (owner && owner !== uid) return null; // dữ liệu v1 đã thuộc về tài khoản khác

  let next;
  try {
    const v1 = JSON.parse(raw);
    if (!isV1(v1)) throw new Error('Cấu trúc v1 không hợp lệ.');
    next = convertV1(v1, uid);
  } catch (error) {
    console.warn('[store] Dữ liệu v1 bị lỗi, giữ nguyên key gốc:', error);
    storageIssue = 'corrupt_v1';
    if (readKey(V1_SNAPSHOT_KEY).value === null) writeKey(V1_SNAPSHOT_KEY, raw);
    return createState(uid);
  }

  // Snapshot TRƯỚC, ghi v2 SAU
  if (!writeKey(V1_SNAPSHOT_KEY, raw)) {
    persist = false;
    storageIssue = 'snapshot_failed';
    return next;
  }
  if (!persist) return next; // bản v2 hỏng chưa sao lưu được → không ghi đè
  if (!writeKey(v2Key(uid), JSON.stringify(next))) storageIssue = 'v2_write_failed';
  else if (uid !== 'local_dev') writeKey(V1_OWNER_KEY, uid); // local_dev không "giữ chỗ" dữ liệu
  return next;
}

// ---------- Vòng đời store ----------
export function initStore(uid) {
  const id = cleanText(uid);
  if (!id) throw new Error('initStore: thiếu uid.');
  persist = true;
  storageIssue = null;
  lastUndo = null;

  const stored = readKey(v2Key(id));
  let next = null;
  if (!stored.ok) {
    persist = false;
    storageIssue = 'storage_unavailable';
    next = seededState(id);
  } else if (stored.value) {
    try {
      next = reviveState(JSON.parse(stored.value), id);
    } catch (error) {
      console.warn('[store] Dữ liệu v2 bị lỗi:', error);
      storageIssue = 'corrupt_v2';
      // Không sao lưu được bản hỏng thì tuyệt đối không ghi đè
      if (!writeKey(`${v2Key(id)}_corrupt`, stored.value)) persist = false;
    }
  }
  next ||= migrate(id);
  // Chỉ nạp 20 từ mẫu khi thật sự mới tinh
  next ||= storageIssue === 'corrupt_v2' ? createState(id) : seededState(id);

  state = next;
  rollDay();
  saveState();
  try {
    navigator.storage?.persist?.().catch(() => {});
  } catch { /* trình duyệt không hỗ trợ */ }
  return state;
}

function rollDay() {
  const today = dateKey();
  if (state.today.date !== today) state.today = { date: today, reviewedCount: 0, addedCount: 0 };
  const last = state.streak.lastActiveDate;
  if (last && last < yesterdayKey()) state.streak.current = 0;
}

function ensure() {
  if (!state) {
    const uid = getCurrentUser()?.uid || (DEV_BYPASS_AUTH ? 'local_dev' : null);
    if (!uid) throw new Error('Store chưa khởi tạo: gọi initStore(uid) sau khi đăng nhập.');
    initStore(uid);
  }
  rollDay();
  return state;
}

export function saveState() {
  const current = ensure();
  if (!persist) return false;
  const ok = writeKey(v2Key(current.uid), JSON.stringify(current));
  if (!ok) storageIssue = 'write_failed';
  else if (storageIssue === 'write_failed') storageIssue = null;
  return ok;
}

export function getState() {
  return ensure();
}

// UI dùng để cảnh báo "dữ liệu sẽ không được lưu"
export function getStorageStatus() {
  return { persistent: persist && storageIssue !== 'write_failed', issue: storageIssue };
}

// ---------- Nội bộ: card, log, commit ----------
const findCard = (cardId) => ensure().cards.find((c) => c.id === cardId) || null;
const cardsOfWord = (wordId) => ensure().cards.filter((c) => wordIdOf(c) === wordId);
const cardOfSense = (wordId, senseId) => cardsOfWord(wordId).find((c) => senseIdOf(c) === senseId) || null;

function addLog(type, text) {
  const entry = { ts: Date.now(), type, text };
  state.activityLog = [entry, ...state.activityLog].slice(0, LOG_LIMIT);
  return entry;
}

function commitCards(cards, field) {
  cards.forEach((card) => { card.updatedAt = Date.now(); });
  const saved = saveState();
  cards.forEach((card) => emit('card:updated', { cardId: card.id, field }));
  return saved;
}

// ---------- Dọn ảnh ----------
const imageIdsOf = (s) => new Set([s.profile.avatarImageId, ...s.cards.map((c) => c.stampImageId)].filter(Boolean));

// Kho ảnh dùng chung cho mọi tài khoản trên máy: ảnh còn được key khác nhắc tới thì giữ
function usedByOtherAccount(imageId) {
  const needle = JSON.stringify(imageId);
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key.startsWith('noteka_v2_') && key !== v2Key(state.uid) && localStorage.getItem(key).includes(needle)) return true;
    }
    return false;
  } catch {
    return true; // không kiểm tra được thì không xóa
  }
}

// Chỉ xét các ảnh vừa bị gỡ, không quét toàn kho. Gọi SAU khi state đã ghi thành công.
async function dropUnusedImages(candidates) {
  for (const id of new Set(candidates.filter(Boolean))) {
    if (!imageIdsOf(state).has(id) && !usedByOtherAccount(id)) await deleteImage(id);
  }
}

function applySchedule(card, box) {
  const now = Date.now();
  card.box = box;
  const due = new Date(now);
  due.setHours(0, 0, 0, 0);
  due.setDate(due.getDate() + INTERVAL_DAYS[box - 1]);
  card.dueAt = due.getTime(); // 00:00 giờ địa phương
  card.lastReviewedDate = dateKey(now);
  card.ext.lastReviewedAt = now;
  card.updatedAt = now;
}

function registerReview(card) {
  const today = dateKey();
  const { streak } = state;
  if (streak.lastActiveDate !== today) {
    streak.current = streak.lastActiveDate === yesterdayKey() ? streak.current + 1 : 1;
    streak.best = Math.max(streak.best, streak.current);
    streak.lastActiveDate = today;
  }
  state.today.reviewedCount += 1;
  return addLog('review', `Ôn "${card.word}" → ngăn ${card.box}`);
}

// ==========================================================================
// API v2 (Contract mục 3)
// ==========================================================================
export function getDueCards(topic, lang) {
  const now = Date.now();
  const code = compareKey(lang);
  return ensure().cards
    .filter((c) => c.dueAt <= now && (!topic || topic === 'all' || c.topic === topic)
      && (!code || code === 'all' || c.lang === code))
    .sort((a, b) => a.dueAt - b.dueAt);
}

export function getOnThisDayCards() {
  const startOfDay = (ts) => new Date(ts).setHours(0, 0, 0, 0);
  const today = startOfDay(Date.now());
  return ensure().cards.filter((c) => {
    const age = Math.round((today - startOfDay(c.createdAt)) / DAY_MS);
    return age >= 28 && age <= 32;
  });
}

export function canBoxUp(cardId, revealed) {
  const card = findCard(cardId);
  if (!card) return { ok: false, reason: 'NOT_FOUND' };
  if (revealed !== true) return { ok: false, reason: 'NOT_REVEALED' };
  if (card.lastReviewedDate === dateKey()) return { ok: false, reason: 'ALREADY_REVIEWED_TODAY' };
  if (card.dueAt > Date.now()) return { ok: false, reason: 'NOT_DUE' };
  return { ok: true };
}

export function reviewCard(cardId, action, opts = {}) {
  const card = findCard(cardId);
  if (!card) return { ok: false, reason: 'NOT_FOUND' };
  if (action !== 'up' && action !== 'again') return { ok: false, reason: 'BAD_ACTION' };
  if (action === 'up') {
    const gate = canBoxUp(cardId, opts?.revealed);
    if (!gate.ok) return { ok: false, reason: gate.reason, card };
  }

  const { box, dueAt, wrongCount, lastReviewedDate, updatedAt } = card;
  const undo = {
    token: createId('undo'),
    cardId,
    fields: { box, dueAt, wrongCount, lastReviewedDate, updatedAt },
    lastReviewedAt: card.ext.lastReviewedAt,
    streak: { ...state.streak },
    date: state.today.date
  };

  applySchedule(card, action === 'up' ? Math.min(4, box + 1) : 1);
  if (action === 'again') card.wrongCount += 1;
  undo.entry = registerReview(card);
  lastUndo = undo;
  saveState();

  emit('card:reviewed', { cardId, action, box: card.box, todayCount: state.today.reviewedCount, undoToken: undo.token });
  return { ok: true, undoToken: undo.token, card };
}

export function undoLastReview(undoToken) {
  if (!lastUndo || lastUndo.token !== undoToken) return false;
  const undo = lastUndo;
  lastUndo = null;
  const card = findCard(undo.cardId);
  if (!card) return false;

  Object.assign(card, undo.fields);
  card.ext.lastReviewedAt = undo.lastReviewedAt;
  state.streak = undo.streak;
  if (state.today.date === undo.date) state.today.reviewedCount = Math.max(0, state.today.reviewedCount - 1);
  state.activityLog = state.activityLog.filter((e) => e !== undo.entry);
  saveState();
  emit('card:updated', { cardId: card.id, field: 'review' });
  return true;
}

// Nhận cardId (v2) hoặc wordId (v1: áp cho mọi lớp nghĩa)
export function updatePersonalNote(cardId, note) {
  const card = findCard(cardId);
  const targets = card ? [card] : cardsOfWord(cardId);
  if (!targets.length) return null;
  targets.forEach((c) => { c.personalNote = cleanText(note); });
  commitCards(targets, 'personalNote');
  return targets[0];
}

// cardId → trả Card (v2); wordId → trả boolean như v1
export function toggleDogEar(cardId) {
  const card = findCard(cardId);
  const targets = card ? [card] : cardsOfWord(cardId);
  if (!targets.length) return null;
  const next = !targets.some((c) => c.dogEared);
  targets.forEach((c) => { c.dogEared = next; });
  commitCards(targets, 'dogEared');
  return card || next;
}

export function setCardStamp(cardId, stampImageId) {
  const card = findCard(cardId);
  if (!card) return null;
  const previous = card.stampImageId;
  card.stampImageId = stampImageId || null;
  if (commitCards([card], 'stampImageId')) void dropUnusedImages([previous]);
  return card;
}

export function recordPollAnswer(cardId, isCorrect) {
  if (!findCard(cardId)) return { correct: 0, total: 0 };
  const stat = state.pollStats[cardId] || { correct: 0, total: 0 };
  state.pollStats[cardId] = { correct: stat.correct + (isCorrect ? 1 : 0), total: stat.total + 1 };
  saveState();
  emit('card:updated', { cardId, field: 'pollStats' });
  return { ...state.pollStats[cardId] };
}

function ensureShelf(code) {
  const { languages } = state.library;
  if (!languages.some((l) => l.code === code)) {
    languages.push({ code, label: code.toUpperCase(), name: code.toUpperCase(), speech: 'en-US', schema: 'standard' });
  }
  if (!state.profile.languages.includes(code)) state.profile.languages.push(code);
}

// Trùng = cùng ngôn ngữ + cùng từ. Thêm nghĩa mới cho từ cũ: dùng addManualEntry().
export function addCard(payload = {}) {
  ensure();
  const word = cleanText(payload.word);
  const meaning = cleanText(payload.meaning);
  if (!word || !meaning) return { ok: false };
  const lang = compareKey(payload.lang || state.library.settings.activeLang);
  const existing = state.cards.find((c) => c.lang === lang && compareKey(c.word) === compareKey(word));
  if (existing) return { ok: false, duplicate: true, card: existing };

  const example = cleanText(payload.example);
  const card = buildCard({
    word, meaning, example, lang,
    phonetic: cleanText(payload.phonetic),
    topic: cleanText(payload.topic) || DEFAULT_TOPIC,
    personalNote: cleanText(payload.personalNote),
    stampImageId: payload.stampImageId || null,
    dogEared: !!payload.dogEared,
    ext: { ...(payload.ext || {}), examples: example ? [example] : [] }
  });
  ensureShelf(lang);
  state.cards.unshift(card);
  state.today.addedCount += 1;
  addLog('add', `Thêm "${word}"`);
  saveState();
  emit('card:updated', { cardId: card.id, field: 'created' });
  return { ok: true, card };
}

// ---------- Sao lưu / khôi phục ----------
function stateFromBackup(data, uid) {
  const payload = data?.state ?? data;
  if (payload?.schemaVersion === 2) return reviveState(payload, uid);
  if (isV1(payload)) return convertV1(payload, uid);
  throw new Error('File JSON không đúng định dạng tủ Noteka.');
}

function replaceState(next) {
  if (persist && !writeKey(v2Key(next.uid), JSON.stringify(next))) {
    throw new Error('Không đủ dung lượng để khôi phục. Dữ liệu cũ được giữ nguyên.');
  }
  state = next;
  lastUndo = null;
  rollDay();
  emit('card:updated', { cardId: null, field: 'all' });
}

export async function exportFullBackup() {
  const current = ensure();
  const images = await exportAllImagesBase64([...imageIdsOf(current)]); // chỉ ảnh của tài khoản này
  return JSON.stringify({ format: 'noteka-full-backup', exportedAt: Date.now(), state: current, images });
}

export async function importFullBackup(jsonString) {
  const { uid } = ensure();
  const data = JSON.parse(jsonString);
  const oldImageIds = [...imageIdsOf(state)];
  replaceState(stateFromBackup(data, uid)); // validate xong mới đụng tới dữ liệu
  const imagesCount = await importAllImagesBase64(data.images);
  if (persist) await dropUnusedImages(oldImageIds); // persist=true ⇒ replaceState đã ghi được
  emit('card:updated', { cardId: null, field: 'images' });
  return { cardsCount: state.cards.length, imagesCount };
}

// ==========================================================================
// TƯƠNG THÍCH v1 — word/sense là "view" dựng từ cards (sửa view không tự lưu)
// ==========================================================================
function toSense(c) {
  const { pos, subtopic, nuance, collocations, examples, sourceIds, lastReviewedAt } = c.ext;
  return {
    id: senseIdOf(c), pos, topic: c.topic, subtopic, meaning: c.meaning, nuance,
    collocations: [...collocations],
    examples: examples.length ? [...examples] : [c.example].filter(Boolean),
    sourceIds: [...sourceIds],
    box: c.box, lastReviewed: lastReviewedAt ?? c.createdAt, nextReview: c.dueAt
  };
}

function toWord(group) {
  const [first] = group;
  return {
    id: wordIdOf(first),
    lang: first.lang,
    term: first.word,
    phonetic: first.phonetic,
    extra: first.ext.extra,
    dogEared: group.some((c) => c.dogEared),
    personalNote: [...new Set(group.map((c) => c.personalNote).filter(Boolean))].join('\n'),
    senses: group.map(toSense),
    related: [...new Set(group.flatMap((c) => c.ext.related))]
  };
}

function groupWords(cards) {
  const groups = new Map();
  for (const card of cards) {
    const key = wordIdOf(card);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  return [...groups.values()].map(toWord);
}

function legacyView() {
  const { library, cards } = ensure();
  return { settings: getSettings(), languages: library.languages, sources: library.sources, words: groupWords(cards) };
}

export function loadState() {
  // Chế độ RAM: đọc lại sẽ mất dữ liệu trong phiên nên giữ nguyên
  if (state && getStorageStatus().persistent) initStore(state.uid);
  return legacyView();
}

export function resetState() {
  const { uid } = ensure();
  state = seededState(uid);
  lastUndo = null;
  saveState();
  emit('card:updated', { cardId: null, field: 'all' });
  return legacyView();
}

export function getSettings() {
  const { library, today } = ensure();
  return { ...library.settings, todayReviewed: today.reviewedCount, todayDate: today.date };
}

export function updateSettings(patch) {
  const { todayReviewed, todayDate, ...rest } = patch || {};
  Object.assign(ensure().library.settings, rest);
  if (todayReviewed !== undefined) state.today.reviewedCount = Number(todayReviewed) || 0;
  saveState();
  return getSettings();
}

export function getLanguages() {
  return ensure().library.languages;
}

export function getLanguageMeta(code) {
  return getLanguages().find((l) => l.code === code) || getLanguages()[0];
}

export function addLanguage({ code, name, speech, schema }) {
  const cleanCode = compareKey(code).replace(/[^a-z0-9]/g, '').slice(0, 4);
  if (!cleanCode) throw new Error('Mã ngôn ngữ không hợp lệ.');
  if (getLanguages().some((l) => l.code === cleanCode)) {
    throw new Error(`Kệ ngôn ngữ "${cleanCode.toUpperCase()}" đã tồn tại.`);
  }
  const newLang = {
    code: cleanCode,
    label: cleanCode.toUpperCase(),
    name: cleanText(name) || cleanCode.toUpperCase(),
    speech: cleanText(speech) || 'en-US',
    schema: schema || 'standard'
  };
  state.library.languages.push(newLang);
  ensureShelf(cleanCode);
  state.library.settings.activeLang = cleanCode;
  saveState();
  return newLang;
}

export function getSources(lang) {
  return ensure().library.sources.filter((s) => s.lang === lang);
}

export function getSourceName(sourceId) {
  return ensure().library.sources.find((s) => s.id === sourceId)?.name || 'Tự thêm';
}

export function getWords(lang) {
  return groupWords(ensure().cards.filter((c) => c.lang === lang));
}

export function getWordById(id) {
  const group = cardsOfWord(id);
  return group.length ? toWord(group) : null;
}

export function computeInkState(lastReviewed, box = 1) {
  const days = Math.max(0, Math.floor((Date.now() - (lastReviewed || Date.now())) / DAY_MS));
  const halfLife = [5, 10, 18, 35][Math.min(3, Math.max(0, box - 1))];
  const percent = Math.max(22, Math.min(100, Math.round(100 - (days / halfLife) * 65)));
  let level = 'fresh';
  if (percent < 40) level = 'ghost';
  else if (percent < 62) level = 'fading';
  else if (percent < 84) level = 'soft';
  return { percent, level, daysAgo: days };
}

export function getWordInkState(word) {
  // Lấy độ mực phai thấp nhất trong các lớp nghĩa để dễ nhận ra cần cứu
  const states = word.senses.map((s) => computeInkState(s.lastReviewed, s.box));
  return states.reduce((min, cur) => (cur.percent < min.percent ? cur : min), states[0]);
}

export function isSenseDue(sense) {
  return (sense.nextReview ?? sense.dueAt ?? 0) <= Date.now();
}

export function getCardsForLang(lang) {
  const cards = [];
  for (const w of getWords(lang)) {
    for (const s of w.senses) {
      cards.push({
        cardId: `${w.id}::${s.id}`,
        wordId: w.id,
        senseId: s.id,
        lang: w.lang,
        term: w.term,
        phonetic: w.phonetic,
        extra: w.extra || '',
        dogEared: !!w.dogEared,
        personalNote: w.personalNote || '',
        pos: s.pos || 'Từ vựng',
        topic: s.topic || 'Chưa phân loại',
        subtopic: s.subtopic || '',
        meaning: s.meaning,
        example: (s.examples && s.examples[0]) || '',
        sourceIds: s.sourceIds || [],
        box: s.box || 1,
        lastReviewed: s.lastReviewed || Date.now(),
        nextReview: s.nextReview || 0,
        ink: computeInkState(s.lastReviewed, s.box),
        isDue: isSenseDue(s)
      });
    }
  }
  return cards;
}

// grade: 1 quên · 2 khó (giữ ngăn) · 3 thuộc (chịu cùng luật chống thả tim lậu)
export function gradeCard(wordId, senseId, grade) {
  const card = cardOfSense(wordId, senseId);
  if (!card) return null;
  const oldBox = card.box;
  let reason;
  if (grade === 1) {
    reason = reviewCard(card.id, 'again').reason;
  } else if (grade === 3) {
    reason = reviewCard(card.id, 'up', { revealed: true }).reason;
  } else {
    applySchedule(card, oldBox);
    registerReview(card);
    lastUndo = null;
    saveState();
    emit('card:updated', { cardId: card.id, field: 'review' });
  }
  return { oldBox, newBox: card.box, todayReviewed: state.today.reviewedCount, ...(reason && { reason }) };
}

export function buildTopicTree(lang, { minSubtopicCount = 1 } = {}) {
  const map = new Map();
  for (const w of getWords(lang)) {
    for (const s of w.senses) {
      const topic = s.topic || 'Chưa phân loại';
      const sub = (s.subtopic || '').trim();
      if (!map.has(topic)) {
        map.set(topic, { name: topic, count: 0, subs: new Map(), wordIds: new Set(), noSubIds: new Set() });
      }
      const node = map.get(topic);
      if (!node.wordIds.has(w.id)) {
        node.wordIds.add(w.id);
        node.count += 1;
      }
      if (sub) {
        if (!node.subs.has(sub)) node.subs.set(sub, new Set());
        node.subs.get(sub).add(w.id);
      } else {
        node.noSubIds.add(w.id);
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .map((node) => ({
      name: node.name,
      count: node.count,
      subtopics: buildSubtopics(node, minSubtopicCount)
    }));
}

function buildSubtopics(node, minSubtopicCount) {
  const entries = Array.from(node.subs.entries());
  const toItem = ([name, set]) => ({ name, count: set.size });

  if (!(minSubtopicCount > 1)) {
    return entries.map(toItem).sort((a, b) => b.count - a.count);
  }

  const big = [];
  const commonIds = new Set(node.noSubIds);
  for (const [name, set] of entries) {
    if (name !== COMMON_SUBTOPIC && set.size >= minSubtopicCount) {
      big.push([name, set]);
    } else {
      set.forEach((id) => commonIds.add(id));
    }
  }

  const result = big.map(toItem).sort((a, b) => b.count - a.count);
  if (commonIds.size) result.push({ name: COMMON_SUBTOPIC, count: commonIds.size });
  return result;
}

// ---------- TRẠM KIỂM DUYỆT (SOI TRÙNG & ĐA NGHĨA) ----------
export function analyzeImportPayload(rawItems, lang) {
  const existingWords = getWords(lang);
  return rawItems.map((item, idx) => {
    const term = String(item.term || '').trim();
    const topic = String(item.topic || 'Chưa phân loại').trim();
    const subtopic = String(item.subtopic || '').trim();
    const meaning = String(item.meaning || '').trim();

    const matchedWord = existingWords.find(
      (w) => w.term.toLowerCase() === term.toLowerCase()
    );

    let status = 'new';
    let note = 'Từ mới tinh · Sẽ tạo thẻ & mục từ điển mới';
    let checked = true;

    if (matchedWord) {
      const sameSense = matchedWord.senses.find(
        (s) =>
          s.topic.toLowerCase() === topic.toLowerCase() ||
          s.meaning.toLowerCase().slice(0, 12) === meaning.toLowerCase().slice(0, 12)
      );
      if (sameSense) {
        status = 'duplicate';
        note = `Đã có trong "${sameSense.topic}" · Chỉ gắn thêm nhãn nguồn nếu chọn`;
        checked = false;
      } else {
        status = 'polysemy';
        note = `Trùng chữ "${matchedWord.term}" nhưng khác ngữ cảnh · Gộp từ điển, tách thẻ mới`;
        checked = true;
      }
    }

    return {
      idx,
      checked,
      status,
      note,
      matchedWordId: matchedWord ? matchedWord.id : null,
      term,
      phonetic: String(item.phonetic || '').trim(),
      extra: String(item.extra || '').trim(),
      pos: String(item.pos || 'Từ vựng').trim(),
      topic,
      subtopic,
      meaning,
      nuance: String(item.nuance || '').trim(),
      collocations: Array.isArray(item.collocations) ? item.collocations : [],
      examples: Array.isArray(item.examples) ? item.examples : [],
      related: Array.isArray(item.related) ? item.related : []
    };
  });
}

export function commitImport({ sourceName, lang, reviewedItems }) {
  ensure();
  const selected = reviewedItems.filter((r) => r.checked && r.term && r.meaning);
  const sourceId = createId(`src-${lang}`);
  const cleanSourceName = cleanText(sourceName) || `File ${new Date().toLocaleDateString('vi-VN')}`;
  state.library.sources.unshift({ id: sourceId, lang, name: cleanSourceName, createdAt: Date.now() });
  ensureShelf(lang);

  let addedNew = 0;
  let mergedPoly = 0;
  let taggedDup = 0;

  for (const r of selected) {
    const group = state.cards.filter((c) => c.lang === lang && compareKey(c.word) === compareKey(r.term));
    // Cùng tiêu chí "trùng" với analyzeImportPayload (chủ đề HOẶC 12 ký tự đầu của nghĩa)
    const same = group.find((c) => compareKey(c.topic) === compareKey(r.topic) ||
      compareKey(c.meaning).slice(0, 12) === compareKey(r.meaning).slice(0, 12));
    if (r.status === 'duplicate' && same) {
      same.ext.sourceIds = mergeLists(same.ext.sourceIds, [sourceId]);
      same.updatedAt = Date.now();
      taggedDup += 1;
      continue;
    }
    const [head] = group;
    const card = buildCard({
      id: head ? `${wordIdOf(head)}::${createId('s')}` : `${createId(`w-${lang}`)}::${createId('s')}`,
      lang,
      word: head ? head.word : r.term,
      phonetic: head ? head.phonetic : r.phonetic,
      meaning: r.meaning,
      example: r.examples?.[0] || '',
      topic: r.topic || DEFAULT_TOPIC,
      personalNote: head?.personalNote || '',
      dogEared: !!head?.dogEared,
      ext: {
        pos: r.pos, subtopic: r.subtopic, extra: head ? head.ext.extra : r.extra, nuance: r.nuance,
        collocations: r.collocations, examples: r.examples,
        related: head ? [...head.ext.related] : r.related, sourceIds: [sourceId], lastReviewedAt: Date.now()
      }
    });
    if (head) {
      state.cards.push(card);
      mergedPoly += 1;
    } else {
      state.cards.unshift(card);
      addedNew += 1;
    }
  }

  state.today.addedCount += addedNew + mergedPoly;
  addLog('import', `Nhập "${cleanSourceName}": ${addedNew + mergedPoly} thẻ mới`);
  saveState();
  emit('card:updated', { cardId: null, field: 'all' });
  return { addedNew, mergedPoly, taggedDup, sourceName: cleanSourceName };
}

// Đồng bộ, KHÔNG kèm ảnh. Bản đầy đủ: exportFullBackup()
export function exportBackupJSON() {
  return JSON.stringify(ensure(), null, 2);
}

export function importBackupJSON(rawText) {
  const { uid } = ensure();
  replaceState(stateFromBackup(JSON.parse(rawText), uid));
  return legacyView();
}

export function addManualEntry(payload = {}) {
  ensure();
  const lang = compareKey(payload.lang || state.library.settings.activeLang);
  const term = cleanText(payload.term);
  const meaning = cleanText(payload.meaning);
  const sourceId = cleanText(payload.sourceId);

  if (!getLanguages().some((l) => l.code === lang)) throw new Error('Kệ ngôn ngữ không tồn tại.');
  if (!term) throw new Error('Từ vựng không được để trống.');
  if (!meaning) throw new Error('Nghĩa không được để trống.');
  if (sourceId && !state.library.sources.some((s) => s.id === sourceId && s.lang === lang)) {
    throw new Error('File nguồn không tồn tại trong kệ ngôn ngữ này.');
  }

  const examples = toList(payload.examples, /\n+/);
  const fresh = buildCard({
    lang,
    word: term,
    meaning,
    example: examples[0] || '',
    topic: cleanText(payload.topic) || DEFAULT_TOPIC,
    phonetic: cleanText(payload.phonetic),
    personalNote: cleanText(payload.personalNote),
    ext: {
      pos: cleanText(payload.pos) || DEFAULT_POS,
      subtopic: cleanText(payload.subtopic),
      extra: cleanText(payload.extra),
      nuance: cleanText(payload.nuance),
      collocations: toList(payload.collocations),
      examples,
      related: toList(payload.related),
      sourceIds: sourceId ? [sourceId] : [],
      lastReviewedAt: Date.now()
    }
  });

  const group = state.cards.filter((c) => c.lang === lang && compareKey(c.word) === compareKey(term));
  let target = fresh;
  let mode = 'created';

  if (!group.length) {
    state.cards.unshift(fresh);
  } else {
    mode = 'merged';
    const note = fresh.personalNote;
    group.forEach((c) => {
      c.phonetic ||= fresh.phonetic;
      c.ext.extra ||= fresh.ext.extra;
      c.ext.related = mergeLists(c.ext.related, fresh.ext.related);
      if (note && !c.personalNote.includes(note)) c.personalNote = [c.personalNote, note].filter(Boolean).join('\n');
    });
    // Trùng hệt (nghĩa + chủ đề + loại từ) → bổ sung thẻ cũ, không sinh thẻ đôi
    const twin = group.find((c) => compareKey(c.meaning) === compareKey(meaning) &&
      compareKey(c.topic) === compareKey(fresh.topic) && compareKey(c.ext.pos) === compareKey(fresh.ext.pos));
    if (twin) {
      twin.ext.subtopic ||= fresh.ext.subtopic;
      twin.ext.nuance ||= fresh.ext.nuance;
      for (const key of ['collocations', 'examples', 'sourceIds']) {
        twin.ext[key] = mergeLists(twin.ext[key], fresh.ext[key]);
      }
      twin.example ||= twin.ext.examples[0] || '';
      target = twin;
    } else {
      const [head] = group;
      Object.assign(fresh, {
        id: `${wordIdOf(head)}::${senseIdOf(fresh)}`,
        word: head.word, phonetic: head.phonetic, personalNote: head.personalNote, dogEared: head.dogEared
      });
      fresh.ext.extra = head.ext.extra;
      fresh.ext.related = [...head.ext.related];
      state.cards.push(fresh);
    }
  }

  if (target === fresh) state.today.addedCount += 1;
  addLog('add', `Thêm "${term}"`);
  target.updatedAt = Date.now();
  saveState();
  emit('card:updated', { cardId: target.id, field: mode });
  return { mode, word: getWordById(wordIdOf(target)), sense: toSense(target) };
}

export function updateWordMeta(wordId, { term, phonetic, extra, related, personalNote } = {}) {
  const group = cardsOfWord(wordId);
  if (!group.length) return null;

  // Kiểm tra term trước khi sửa bất kỳ trường nào
  let nextTerm;
  if (term !== undefined) {
    nextTerm = cleanText(term);
    if (!nextTerm) throw new Error('Từ vựng không được để trống.');
    const clash = state.cards.some((c) => c.lang === group[0].lang && wordIdOf(c) !== wordId &&
      compareKey(c.word) === compareKey(nextTerm));
    if (clash) throw new Error(`Từ "${nextTerm}" đã có trong kệ ngôn ngữ này.`);
  }
  group.forEach((c) => {
    if (nextTerm !== undefined) c.word = nextTerm;
    if (phonetic !== undefined) c.phonetic = cleanText(phonetic);
    if (extra !== undefined) c.ext.extra = cleanText(extra);
    if (related !== undefined) c.ext.related = toList(related);
    if (personalNote !== undefined) c.personalNote = cleanText(personalNote);
  });
  commitCards(group, 'meta');
  return getWordById(wordId);
}

export function updateSense(wordId, senseId, patch = {}) {
  const card = cardOfSense(wordId, senseId);
  if (!card) return null;

  const meaning = patch.meaning === undefined ? card.meaning : cleanText(patch.meaning);
  if (!meaning) throw new Error('Nghĩa không được để trống.');
  card.meaning = meaning;
  if (patch.pos !== undefined) card.ext.pos = cleanText(patch.pos) || DEFAULT_POS;
  if (patch.topic !== undefined) card.topic = cleanText(patch.topic) || DEFAULT_TOPIC;
  if (patch.subtopic !== undefined) card.ext.subtopic = cleanText(patch.subtopic);
  if (patch.nuance !== undefined) card.ext.nuance = cleanText(patch.nuance);
  if (patch.collocations !== undefined) card.ext.collocations = toList(patch.collocations);
  if (patch.examples !== undefined) {
    card.ext.examples = toList(patch.examples, /\n+/);
    card.example = card.ext.examples[0] || '';
  }
  commitCards([card], 'sense');
  return toSense(card);
}

export function renameTopic(lang, oldTopic, newTopic) {
  const oldKey = compareKey(oldTopic);
  const nextTopic = cleanText(newTopic);
  if (!nextTopic) throw new Error('Tên chủ đề mới không được để trống.');
  if (!oldKey) return 0;

  const changed = ensure().cards.filter((c) => c.lang === lang && compareKey(c.topic || DEFAULT_TOPIC) === oldKey);
  changed.forEach((c) => { c.topic = nextTopic; });
  if (changed.length) commitCards(changed, 'topic');
  return changed.length;
}

// ---------- Xóa an toàn ----------
function removeCards(shouldRemove) {
  const removed = ensure().cards.filter(shouldRemove);
  const ids = new Set(removed.map((c) => c.id));
  state.cards = state.cards.filter((c) => !ids.has(c.id));
  ids.forEach((id) => delete state.pollStats[id]);
  lastUndo = null;
  return removed;
}

function finishDelete(removed) {
  const saved = saveState();
  emit('card:updated', { cardId: null, field: 'deleted' });
  if (saved) void dropUnusedImages(removed.map((c) => c.stampImageId));
}

export function deleteSense(wordId, senseId) {
  const card = cardOfSense(wordId, senseId);
  if (!card) return null;
  finishDelete(removeCards((c) => c.id === card.id));
  return { wordId, senseId, wordDeleted: cardsOfWord(wordId).length === 0 };
}

export function deleteWord(wordId) {
  if (!cardsOfWord(wordId).length) return false;
  finishDelete(removeCards((c) => wordIdOf(c) === wordId));
  return true;
}

export function deleteSource(sourceId, removeExclusiveWords = false) {
  if (!ensure().library.sources.some((s) => s.id === sourceId)) return null;

  let untaggedSenses = 0;
  const doomed = new Set();
  for (const card of state.cards) {
    if (!card.ext.sourceIds.includes(sourceId)) continue;
    card.ext.sourceIds = card.ext.sourceIds.filter((id) => id !== sourceId);
    if (removeExclusiveWords && !card.ext.sourceIds.length) doomed.add(card.id);
    else untaggedSenses += 1;
  }
  const removed = removeCards((c) => doomed.has(c.id));
  const removedWords = [...new Set(removed.map(wordIdOf))].filter((id) => !cardsOfWord(id).length).length;
  state.library.sources = state.library.sources.filter((s) => s.id !== sourceId);
  finishDelete(removed);
  return { untaggedSenses, removedSenses: removed.length, removedWords };
}

export function deleteLanguage(langCode) {
  const code = compareKey(langCode);
  const { languages } = ensure().library;
  if (!languages.some((l) => l.code === code)) return null;
  if (languages.length <= 1) throw new Error('Phải giữ lại ít nhất 1 kệ ngôn ngữ.');

  const removedWords = getWords(code).length;
  const removedSources = getSources(code).length;
  const removed = removeCards((c) => c.lang === code);
  state.library.languages = languages.filter((l) => l.code !== code);
  state.library.sources = state.library.sources.filter((s) => s.lang !== code);
  state.profile.languages = state.profile.languages.filter((c) => c !== code);
  const { settings } = state.library;
  if (settings.activeLang === code) settings.activeLang = state.library.languages[0].code;
  finishDelete(removed);
  return { activeLang: settings.activeLang, removedWords, removedSources };
}

export function getLangStats(lang) {
  const stats = {
    totalWords: 0,
    totalCards: 0,
    dueCards: 0,
    masteredCards: 0,
    fadingWords: 0,
    dogEaredWords: 0,
    boxCounts: [0, 0, 0, 0]
  };

  for (const word of getWords(lang)) {
    stats.totalWords += 1;
    if (word.dogEared) stats.dogEaredWords += 1;

    const ink = word.senses.length ? getWordInkState(word) : null;
    if (ink && (ink.level === 'fading' || ink.level === 'ghost')) stats.fadingWords += 1;

    for (const sense of word.senses) {
      const box = Math.min(4, Math.max(1, sense.box || 1));
      stats.totalCards += 1;
      stats.boxCounts[box - 1] += 1;
      if (box === 4) stats.masteredCards += 1;
      if (isSenseDue(sense)) stats.dueCards += 1;
    }
  }
  return stats;
}

export function resetCardProgress(wordId, senseId) {
  const card = cardOfSense(wordId, senseId);
  if (!card) return null;
  card.box = 1;
  card.dueAt = Date.now();
  card.lastReviewedDate = null;
  card.ext.lastReviewedAt = Date.now();
  lastUndo = null;
  commitCards([card], 'review');
  return toSense(card);
}
