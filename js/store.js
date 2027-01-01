// ==========================================================================
// NOTEKA — Store v2.5 (schemaVersion 2 · 04:00 Reset · SRS · Economy · Backup)
// Giữ nguyên 100% export v1/v2 cũ để tương thích ngược tuyệt đối.
// ==========================================================================
import { getCurrentUser, DEV_BYPASS_AUTH } from './auth.js';
import { exportAllImagesBase64, importAllImagesBase64, deleteImage } from './media.js';
import {
  dayKey,
  addDays,
  nextStreak,
  isCrit,
  isNightOwlHour,
  computeDailyTarget,
  buildFeed,
  claimSessionBonus,
  statusOf,
  DAILY_TARGET_CAP,
  DAILY_REWARD_WORD_CAP,
  BASE_REVIEW_COINS,
  CRIT_REVIEW_COINS,
  SRS_INTERVALS
} from './logic.js';

const V1_KEY = 'noteka_zine_v1';
const V1_SNAPSHOT_KEY = 'noteka_v1_backup_snapshot';
const V1_OWNER_KEY = 'noteka_v1_migrated_to';
const THEME_LOCAL_KEY = 'noteka_theme';
const v2Key = (uid) => `noteka_v2_${uid}`;

const DAY_MS = 86400000;
const SOFT_DELETE_TTL_MS = 7 * DAY_MS;
const MAX_BACKUP_BYTES = 15 * 1024 * 1024;
const SAFE_IMAGE_DATA_URL = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=\s]+$/;
const LOG_LIMIT = 30;
const DEFAULT_TOPIC = 'Chưa phân loại';
const QUICK_INBOX_TOPIC = 'Chưa điền nghĩa';
const DEFAULT_POS = 'Từ vựng';
const COMMON_SUBTOPIC = 'Chung';

export const THEMES = Object.freeze([
  { id: 'y2k-pastel', label: 'Y2K Pastel', themeColor: '#FFF1F6', locked: false },
  { id: 'matcha-pixel', label: 'Matcha Pixel', themeColor: '#F6F1E3', locked: false },
  { id: 'midnight-ink', label: 'Midnight Ink', themeColor: '#12131C', locked: false },
  { id: 'pocket-paper', label: 'Pocket Paper', themeColor: '#E9E7DA', locked: false },
  { id: 'arcade-secret', label: 'Arcade Secret', themeColor: '#0B0B10', locked: true }
]);

const VALID_THEME_IDS = new Set(THEMES.map((t) => t.id));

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
  { code: 'en', label: 'EN', name: 'English', emoji: '🇬🇧', speech: 'en-US', schema: 'standard', enableLookup: true },
  { code: 'jp', label: 'JP', name: '日本語', emoji: '🇯🇵', speech: 'ja-JP', schema: 'cjk', enableLookup: true },
  { code: 'fr', label: 'FR', name: 'Français', emoji: '🇫🇷', speech: 'fr-FR', schema: 'gendered', enableLookup: true },
  { code: 'ko', label: 'KO', name: '한국어', emoji: '🇰🇷', speech: 'ko-KR', schema: 'cjk', enableLookup: true },
  { code: 'general', label: 'CHUNG', name: 'Chung', emoji: '🗂️', speech: '', schema: 'standard', enableLookup: false, isSystem: true }
];

// 3 Bộ mồi Cold Start (12 từ/bộ, gắn isSample: true để xóa gọn bất cứ lúc nào)
// [lang, word, phonetic, meaning, example, topic, note]
export const STARTER_PACKS = Object.freeze({
  ielts: {
    id: 'ielts',
    label: 'IELTS Cốt lõi',
    emoji: '📘',
    lang: 'en',
    cards: [
      ['en', 'resilient', '/rɪˈzɪl.jənt/', 'Kiên cường, mau phục hồi', 'She stayed resilient under exam pressure.', 'IELTS', '"re-sili" = bật lại như silicon'],
      ['en', 'ubiquitous', '/juːˈbɪk.wɪ.təs/', 'Có mặt khắp nơi', 'Smartphones have become ubiquitous in daily life.', 'IELTS', ''],
      ['en', 'mitigate', '/ˈmɪt.ɪ.ɡeɪt/', 'Giảm nhẹ, làm dịu bớt', 'Trees help mitigate urban heat.', 'IELTS', ''],
      ['en', 'pragmatic', '/præɡˈmæt.ɪk/', 'Thực tế, thực dụng', 'We need a pragmatic solution before Friday.', 'IELTS', ''],
      ['en', 'alleviate', '/əˈliː.vi.eɪt/', 'Làm giảm bớt (đau, khó khăn)', 'Short breaks can alleviate mental fatigue.', 'IELTS', ''],
      ['en', 'viable', '/ˈvaɪ.ə.bəl/', 'Khả thi, có thể thực hiện', 'Solar power is now a viable alternative.', 'IELTS', ''],
      ['en', 'detrimental', '/ˌdet.rɪˈmen.təl/', 'Có hại, gây bất lợi', 'Lack of sleep is detrimental to memory.', 'IELTS', ''],
      ['en', 'foster', '/ˈfɒs.tər/', 'Nuôi dưỡng, thúc đẩy', 'Good habits foster long-term growth.', 'IELTS', ''],
      ['en', 'inevitable', '/ɪnˈev.ɪ.tə.bəl/', 'Không thể tránh khỏi', 'Some mistakes are inevitable when learning.', 'IELTS', ''],
      ['en', 'scrutinize', '/ˈskruː.tɪ.naɪz/', 'Xem xét thật kỹ lưỡng', 'Reviewers scrutinize every detail of the plan.', 'IELTS', ''],
      ['en', 'substantiate', '/səbˈstæn.ʃi.eɪt/', 'Chứng minh bằng dẫn chứng', 'Always substantiate your essay claims.', 'IELTS', ''],
      ['en', 'catalyst', '/ˈkæt.əl.ɪst/', 'Chất xúc tác, động lực thúc đẩy', 'Curiosity is a powerful catalyst for study.', 'IELTS', '']
    ]
  },
  jp_n5: {
    id: 'jp_n5',
    label: 'Tiếng Nhật N5',
    emoji: '🌸',
    lang: 'jp',
    cards: [
      ['jp', '勉強する', 'べんきょうする · benkyō suru', 'Học tập', '毎日日本語を勉強します。', 'N5', ''],
      ['jp', '食べる', 'たべる · taberu', 'Ăn', '朝ご飯を食べます。', 'N5', ''],
      ['jp', '飲む', 'のむ · nomu', 'Uống', '抹茶ラテを飲みます。', 'N5', ''],
      ['jp', '行く', 'いく · iku', 'Đi', '明日、大学へ行きます。', 'N5', ''],
      ['jp', '見る', 'みる · miru', 'Xem, nhìn', '週末にアニメを見ます。', 'N5', ''],
      ['jp', '聞く', 'きく · kiku', 'Nghe, hỏi', '音楽を聞きながら歩きます。', 'N5', ''],
      ['jp', '書く', 'かく · kaku', 'Viết', 'ノートに新しい言葉を書きます。', 'N5', ''],
      ['jp', '読む', 'よむ · yomu', 'Đọc', '寝る前に小説を読みます。', 'N5', ''],
      ['jp', '友達', 'ともだち · tomodachi', 'Bạn bè', '友達とカフェで話します。', 'N5', ''],
      ['jp', '先生', 'せんせい · sensei', 'Thầy cô giáo', '先生はとても親切です。', 'N5', ''],
      ['jp', '今日', 'きょう · kyō', 'Hôm nay', '今日はいい天気ですね。', 'N5', ''],
      ['jp', '時間', 'じかん · jikan', 'Thời gian', '少し時間がありますか。', 'N5', '']
    ]
  },
  slang: {
    id: 'slang',
    label: 'Slang & Đời sống',
    emoji: '⚡',
    lang: 'en',
    cards: [
      ['en', 'lowkey', '/ˌləʊˈkiː/', 'Hơi hơi, kín đáo, thật lòng thì', 'I lowkey want iced matcha right now.', 'Slang', ''],
      ['en', 'no cap', '/nəʊ kæp/', 'Thật không đùa, nói nghiêm túc', 'That plot twist was wild, no cap.', 'Slang', ''],
      ['en', 'vibe check', '/vaɪb tʃek/', 'Bắt sóng năng lượng / dò thái độ', 'Quick vibe check before the group meeting.', 'Slang', ''],
      ['en', 'burnout', '/ˈbɜːn.aʊt/', 'Kiệt sức tinh thần do làm quá tải', 'Take a break before burnout hits.', 'Slang', ''],
      ['en', 'ghost', '/ɡəʊst/', 'Bỗng dưng biến mất không rep tin nhắn', 'Do not ghost the study group chat.', 'Slang', ''],
      ['en', 'binge-watch', '/ˈbɪndʒ.wɒtʃ/', 'Cày phim liên tục nhiều tập', 'We binge-watched the whole season overnight.', 'Slang', ''],
      ['en', 'legit', '/ləˈdʒɪt/', 'Xịn thật, chuẩn chỉnh, đáng tin', 'This shortcut is legit a lifesaver.', 'Slang', ''],
      ['en', 'plot twist', '/ˈplɒt twɪst/', 'Cú bẻ lái bất ngờ trong cốt truyện', 'Nobody saw that final plot twist coming.', 'Slang', ''],
      ['en', 'procrastinate', '/prəˈkræs.tɪ.neɪt/', 'Trì hoãn, nước đến chân mới nhảy', 'I always procrastinate on boring slides.', 'Slang', ''],
      ['en', 'flex', '/fleks/', 'Khoe nhẹ thành tích', 'Sharing a 7-day streak is a healthy flex.', 'Slang', ''],
      ['en', 'hang in there', '/hæŋ ɪn ðeər/', 'Cố lên, ráng trụ nha', 'Finals are almost over — hang in there!', 'Slang', ''],
      ['en', 'wing it', '/wɪŋ ɪt/', 'Ứng biến tới đâu hay tới đó', 'No script left, I will just wing it.', 'Slang', '']
    ]
  }
});

let state = null;
let persist = true;
let storageIssue = null;
let lastUndo = null; // snapshot 1 bước trong RAM, tự chốt khi đổi tab/mở shop

// ---------- Tiện ích ----------
export function getStudyDayKey(ts = Date.now()) {
  return dayKey(new Date(ts));
}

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
const clampLevel = (lvl) => Math.min(4, Math.max(0, Math.trunc(Number(lvl)) || 0));
const wordIdOf = (card) => card.id.split('::')[0];
const senseIdOf = (card) => card.id.split('::')[1] ?? card.id;
const isV1 = (data) => !!data && Array.isArray(data.languages) && Array.isArray(data.words);
const isValidDateKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

// Mốc đến hạn theo ngày học = 04:00 sáng giờ địa phương của ngày đó
function dayKeyToDueTs(key) {
  if (!isValidDateKey(key)) return Date.now();
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 4, 0, 0, 0).getTime();
}

function dateKey(ts = Date.now()) {
  return dayKey(new Date(ts));
}

function yesterdayKey() {
  return addDays(dateKey(), -1);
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

function normalizeThemeId(theme) {
  if (VALID_THEME_IDS.has(theme)) return theme;
  return 'y2k-pastel';
}

function syncThemeCache(theme) {
  writeKey(THEME_LOCAL_KEY, normalizeThemeId(theme));
}

function normalizeLanguageMeta(raw) {
  const code = compareKey(raw?.code || 'general').replace(/[^a-z0-9_-]/g, '').slice(0, 12) || 'general';
  const preset = DEFAULT_LANGUAGES.find((l) => l.code === code);
  const label = cleanText(raw?.label || preset?.label || code.toUpperCase()).slice(0, 20);
  const name = cleanText(raw?.name || preset?.name || label).slice(0, 20);
  return {
    code,
    label: label || code.toUpperCase(),
    name: name || label || code.toUpperCase(),
    emoji: cleanText(raw?.emoji || preset?.emoji || '🏷️').slice(0, 6),
    speech: raw?.speech !== undefined ? cleanText(raw.speech) : (preset?.speech ?? ''),
    schema: raw?.schema || preset?.schema || 'standard',
    enableLookup: raw?.enableLookup !== undefined ? !!raw.enableLookup : (preset ? preset.enableLookup : false),
    isSystem: !!(raw?.isSystem || preset?.isSystem)
  };
}

// ---------- Dựng card & state ----------
function buildCard(raw = {}) {
  const now = Date.now();
  const hasReviewed = !!raw.lastReviewedDate;
  const inferredLevel = Number.isFinite(raw.level)
    ? clampLevel(raw.level)
    : (hasReviewed ? clampBox(raw.box) : 0);
  const box = Math.max(1, inferredLevel || clampBox(raw.box));

  let dueDate = isValidDateKey(raw.dueDate) ? raw.dueDate : null;
  if (!dueDate && hasReviewed && Number.isFinite(raw.dueAt) && raw.dueAt > 0) {
    dueDate = dateKey(raw.dueAt);
  }
  const dueAt = dueDate ? dayKeyToDueTs(dueDate) : (Number.isFinite(raw.dueAt) ? raw.dueAt : now);

  const personalNote = String(raw.personalNote ?? '');
  let notes = Array.isArray(raw.notes)
    ? raw.notes
        .filter((n) => n && cleanText(n.text))
        .map((n) => ({ id: n.id || createId('n'), text: cleanText(n.text), pinned: !!n.pinned }))
    : [];
  if (!notes.length && cleanText(personalNote)) {
    notes = [{ id: createId('n'), text: cleanText(personalNote), pinned: false }];
  }

  const card = {
    id: '',
    word: '',
    phonetic: '',
    reading: null, // dành cho mảng [{ text, rt }] furigana tiếng Nhật
    meaning: '',
    example: '',
    lang: 'en',
    topic: DEFAULT_TOPIC,
    level: inferredLevel,
    box,
    dueDate,
    dueAt,
    wrongCount: 0,
    lastReviewedDate: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    isSample: false,
    needsMeaning: false,
    stampImageId: null,
    personalNote,
    notes,
    dogEared: false,
    ...raw,
    ext: {
      pos: DEFAULT_POS,
      subtopic: '',
      extra: '',
      nuance: '',
      collocations: [],
      examples: [],
      related: [],
      sourceIds: [],
      lastReviewedAt: null,
      ...(raw.ext || {})
    }
  };

  card.id ||= `${createId('w')}::${createId('s')}`;
  card.level = inferredLevel;
  card.box = box;
  card.dueDate = dueDate;
  card.dueAt = dueAt;
  card.deletedAt = raw.deletedAt ? Number(raw.deletedAt) : null;
  card.isSample = !!raw.isSample;
  card.notes = notes;
  card.personalNote = personalNote || notes.map((n) => n.text).join('\n');
  card.needsMeaning = raw.needsMeaning !== undefined ? !!raw.needsMeaning : !cleanText(card.meaning);

  for (const key of ['word', 'phonetic', 'meaning', 'example', 'personalNote']) {
    card[key] = String(card[key] ?? '');
  }
  for (const key of ['collocations', 'examples', 'related', 'sourceIds']) {
    if (!Array.isArray(card.ext[key])) card.ext[key] = [];
  }
  return card;
}

function createState(uid) {
  const today = dateKey();
  return {
    schemaVersion: 2,
    uid,
    migratedAt: null,
    profile: {
      displayName: '',
      handle: '',
      avatarImageId: null,
      dailyGoal: DAILY_TARGET_CAP,
      customDailyGoal: false,
      lastBackupAt: null,
      languages: DEFAULT_LANGUAGES.map((l) => l.code)
    },
    streak: { current: 0, best: 0, lastActiveDate: null, streakBones: 0 },
    today: { date: today, reviewedCount: 0, addedCount: 0 },
    stats: {
      coins: 0,
      nightOwlDays: [],
      titles: [],
      daily: { day: today, ids: [], sessionBonus: false, target: DAILY_TARGET_CAP }
    },
    inventory: {
      frames: ['default-1', 'default-2'],
      decor: [],
      themes: ['y2k-pastel', 'matcha-pixel', 'midnight-ink', 'pocket-paper'],
      equipped: { frame: 'default-1', decor: [] }
    },
    activePartner: { dogId: 'corgi', outfitTier: 'common', accessoryId: null },
    cards: [],
    pollStats: {},
    activityLog: [],
    collection: { dogs: ['corgi'], outfits: {}, shards: 0, wishlistDogId: null, pity: { epic: 0, leg: 0 }, bestiary: {} },
    library: {
      settings: { theme: 'y2k-pastel', sound: true, flipMode: 'cardstock', activeLang: 'en' },
      languages: DEFAULT_LANGUAGES.map((l) => ({ ...l })),
      sources: []
    }
  };
}

function cardsFromPack(packId) {
  const pack = STARTER_PACKS[packId] || STARTER_PACKS.ielts;
  return pack.cards.map(([lang, word, phonetic, meaning, example, topic, note], i) => buildCard({
    id: `w-sample-${pack.id}-${i + 1}::s-1`,
    lang,
    word,
    phonetic,
    meaning,
    example,
    topic,
    personalNote: note || '',
    isSample: true,
    ext: { examples: example ? [example] : [] }
  }));
}

function seededState(uid, packId = 'ielts') {
  const next = createState(uid);
  next.cards = cardsFromPack(packId);
  return next;
}

function ensureSystemLanguages(languages) {
  const list = Array.isArray(languages) && languages.length
    ? languages.map(normalizeLanguageMeta)
    : DEFAULT_LANGUAGES.map((l) => ({ ...l }));
  if (!list.some((l) => l.code === 'general')) {
    list.push({ ...DEFAULT_LANGUAGES.find((l) => l.code === 'general') });
  }
  return list;
}

function reviveState(data, uid) {
  if (data?.schemaVersion !== 2 || !Array.isArray(data.cards)) {
    throw new Error('Dữ liệu không đúng schemaVersion 2.');
  }
  const base = createState(uid);
  const merge = (key) => ({ ...base[key], ...(data[key] || {}) });
  const incomingStats = data.stats || {};
  const incomingInv = data.inventory || {};

  const next = {
    ...base,
    ...data,
    uid,
    profile: merge('profile'),
    streak: merge('streak'),
    today: merge('today'),
    stats: {
      ...base.stats,
      ...incomingStats,
      nightOwlDays: Array.isArray(incomingStats.nightOwlDays) ? [...new Set(incomingStats.nightOwlDays)] : [],
      titles: Array.isArray(incomingStats.titles) ? [...new Set(incomingStats.titles)] : [],
      daily: {
        ...base.stats.daily,
        ...(incomingStats.daily || {}),
        ids: Array.isArray(incomingStats.daily?.ids) ? [...new Set(incomingStats.daily.ids)] : []
      }
    },
    inventory: {
      ...base.inventory,
      ...incomingInv,
      frames: Array.isArray(incomingInv.frames) && incomingInv.frames.length
        ? [...new Set([...base.inventory.frames, ...incomingInv.frames])]
        : [...base.inventory.frames],
      decor: Array.isArray(incomingInv.decor) ? [...new Set(incomingInv.decor)] : [],
      themes: Array.isArray(incomingInv.themes) && incomingInv.themes.length
        ? [...new Set([...base.inventory.themes, ...incomingInv.themes])]
        : [...base.inventory.themes],
      equipped: {
        ...base.inventory.equipped,
        ...(incomingInv.equipped || {}),
        decor: Array.isArray(incomingInv.equipped?.decor) ? [...incomingInv.equipped.decor] : []
      }
    },
    activePartner: merge('activePartner'),
    collection: merge('collection'),
    library: merge('library'),
    pollStats: data.pollStats || {},
    activityLog: Array.isArray(data.activityLog) ? data.activityLog.slice(0, LOG_LIMIT) : [],
    cards: data.cards.filter((c) => c && typeof c === 'object').map(buildCard)
  };

  // Nâng cấp mặc định v1.0 → v1.5 mượt mà
  if (next.profile.dailyGoal === 15 && !next.profile.customDailyGoal) {
    next.profile.dailyGoal = DAILY_TARGET_CAP;
  }
  next.library.settings = {
    ...base.library.settings,
    ...(next.library.settings || {}),
    theme: normalizeThemeId(next.library.settings?.theme)
  };
  next.library.languages = ensureSystemLanguages(next.library.languages);
  if (!Array.isArray(next.library.sources)) next.library.sources = [];
  next.profile.languages = next.library.languages.map((l) => l.code);

  return next;
}

// ---------- Migration v1 → v2 ----------
function cardFromSense(id, word, sense, sourceTimes) {
  const box = clampBox(sense.box);
  const nextReview = Number(sense.nextReview) || 0;
  const lastReviewed = Number(sense.lastReviewed) || null;
  const hasReviewed = !!(nextReview && lastReviewed);
  const times = (sense.sourceIds || []).map((sid) => sourceTimes.get(sid)).filter(Number.isFinite);
  const createdAt = times.length ? Math.min(...times) : lastReviewed || Date.now();
  const lastReviewedDate = hasReviewed ? dateKey(lastReviewed) : null;
  const dueDate = hasReviewed ? dateKey(box === 1 ? Math.min(nextReview, Date.now()) : nextReview) : null;

  return buildCard({
    id,
    word: word.term,
    phonetic: word.phonetic,
    meaning: sense.meaning,
    example: sense.examples?.[0] || '',
    lang: word.lang,
    topic: sense.topic || DEFAULT_TOPIC,
    level: hasReviewed ? box : 0,
    box,
    dueDate,
    dueAt: dueDate ? dayKeyToDueTs(dueDate) : createdAt,
    lastReviewedDate,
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
  next.migratedAt = Date.now();
  const { todayReviewed, todayDate, ...settings } = v1.settings || {};
  next.library = {
    settings: {
      ...next.library.settings,
      ...settings,
      theme: normalizeThemeId(settings.theme)
    },
    languages: ensureSystemLanguages(v1.languages),
    sources: Array.isArray(v1.sources) ? v1.sources : []
  };
  next.profile.languages = next.library.languages.map((l) => l.code);
  if (todayDate === dateKey() || todayDate === new Date().toISOString().slice(0, 10)) {
    next.today.reviewedCount = Number(todayReviewed) || 0;
  }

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

// Idempotent: chạy lại nhiều lần không ghi đè dữ liệu v2 hợp lệ và không sửa key v1.
export function migrate(uid) {
  const current = readKey(v2Key(uid)).value;
  if (current) {
    try {
      reviveState(JSON.parse(current), uid);
      return null;
    } catch { /* v2 hỏng → thử khôi phục từ v1 */ }
  }
  const raw = readKey(V1_KEY).value;
  if (raw === null) return null;
  const owner = readKey(V1_OWNER_KEY).value;
  if (owner && owner !== uid) return null;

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

  // Snapshot chỉ ghi 1 lần TRƯỚC khi ghi v2
  if (readKey(V1_SNAPSHOT_KEY).value === null && !writeKey(V1_SNAPSHOT_KEY, raw)) {
    persist = false;
    storageIssue = 'snapshot_failed';
    return next;
  }
  if (!persist) return next;
  if (!writeKey(v2Key(uid), JSON.stringify(next))) storageIssue = 'v2_write_failed';
  else if (uid !== 'local_dev') writeKey(V1_OWNER_KEY, uid);
  return next;
}

// ---------- Vòng đời store ----------
function activeCardsList(s = state) {
  return (s?.cards || []).filter((c) => !c.deletedAt);
}

function purgeExpiredSoftDeletes() {
  if (!state) return;
  const cutoff = Date.now() - SOFT_DELETE_TTL_MS;
  const expired = state.cards.filter((c) => c.deletedAt && c.deletedAt < cutoff);
  if (!expired.length) return;
  const expiredIds = new Set(expired.map((c) => c.id));
  state.cards = state.cards.filter((c) => !expiredIds.has(c.id));
  expiredIds.forEach((id) => delete state.pollStats[id]);
  void dropUnusedImages(expired.map((c) => c.stampImageId));
}

export function initStore(uid, { seedIfEmpty = true } = {}) {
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
    next = seedIfEmpty ? seededState(id) : createState(id);
  } else if (stored.value) {
    try {
      next = reviveState(JSON.parse(stored.value), id);
    } catch (error) {
      console.warn('[store] Dữ liệu v2 bị lỗi:', error);
      storageIssue = 'corrupt_v2';
      if (!writeKey(`${v2Key(id)}_corrupt`, stored.value)) persist = false;
    }
  }
  next ||= migrate(id);
  next ||= (storageIssue === 'corrupt_v2' || !seedIfEmpty) ? createState(id) : seededState(id);

  state = next;
  purgeExpiredSoftDeletes();
  rollDay();
  syncThemeCache(state.library.settings.theme);
  saveState();
  try {
    navigator.storage?.persist?.().catch(() => {});
  } catch { /* trình duyệt không hỗ trợ */ }
  return state;
}

function rollDay() {
  const today = dateKey();
  const activeCount = activeCardsList(state).length;
  if (state.today.date !== today) {
    state.today = { date: today, reviewedCount: 0, addedCount: 0 };
  }
  if (!state.stats.daily || state.stats.daily.day !== today) {
    state.stats.daily = {
      day: today,
      ids: [],
      sessionBonus: false,
      target: computeDailyTarget(activeCount)
    };
  }
  if (state.stats.daily.target == null || (state.stats.daily.ids.length === 0 && activeCount > 0)) {
    state.stats.daily.target = computeDailyTarget(activeCount);
  }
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

export function getStorageStatus() {
  return { persistent: persist && storageIssue !== 'write_failed', issue: storageIssue };
}

export function commitPendingUndo() {
  lastUndo = null;
}

// ---------- Nội bộ: card, log, commit ----------
const findCard = (cardId, includeDeleted = false) =>
  ensure().cards.find((c) => c.id === cardId && (includeDeleted || !c.deletedAt)) || null;
const cardsOfWord = (wordId) => activeCardsList(ensure()).filter((c) => wordIdOf(c) === wordId);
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
  emit('noteka:state-changed', { uid: state.uid, reason: field });
  return saved;
}

// ---------- Dọn ảnh ----------
const imageIdsOf = (s) => new Set([s.profile.avatarImageId, ...s.cards.map((c) => c.stampImageId)].filter(Boolean));

function usedByOtherAccount(imageId) {
  const needle = JSON.stringify(imageId);
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key.startsWith('noteka_v2_') && key !== v2Key(state.uid) && localStorage.getItem(key).includes(needle)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function dropUnusedImages(candidates) {
  for (const id of new Set(candidates.filter(Boolean))) {
    if (!imageIdsOf(state).has(id) && !usedByOtherAccount(id)) await deleteImage(id);
  }
}

function applySchedule(card, level, today = dateKey()) {
  const now = Date.now();
  const nextLevel = clampLevel(level);
  const nextBox = Math.max(1, nextLevel);
  const dueDate = addDays(today, SRS_INTERVALS[nextLevel] || 1);
  card.level = nextLevel;
  card.box = nextBox;
  card.dueDate = dueDate;
  card.dueAt = dayKeyToDueTs(dueDate);
  card.lastReviewedDate = today;
  card.ext.lastReviewedAt = now;
  card.updatedAt = now;
}

function checkThemeUnlocks() {
  const nonSampleCount = activeCardsList(state).filter((c) => !c.isSample).length;
  const unlockedArcade = state.streak.current >= 5 || state.streak.best >= 5 || nonSampleCount >= 100;
  if (unlockedArcade && !state.inventory.themes.includes('arcade-secret')) {
    state.inventory.themes.push('arcade-secret');
    return 'arcade-secret';
  }
  return null;
}

// ==========================================================================
// API v1.5 — Feed, Kinh tế Xu, Theme, Pet, Starter Pack, Quick Inbox, Avatar
// ==========================================================================
export function isThemeUnlocked(themeId) {
  const current = ensure();
  checkThemeUnlocks();
  return current.inventory.themes.includes(normalizeThemeId(themeId));
}

export function setTheme(themeId) {
  const current = ensure();
  const id = normalizeThemeId(themeId);
  if (!isThemeUnlocked(id)) return { ok: false, reason: 'LOCKED' };
  current.library.settings.theme = id;
  syncThemeCache(id);
  saveState();
  emit('noteka:theme-changed', { theme: id });
  return { ok: true, theme: id };
}

export function getFeedSession({ lang = 'all', size = DAILY_TARGET_CAP } = {}) {
  const current = ensure();
  const today = dateKey();
  return buildFeed(current.cards, today, { size, langId: lang });
}

export function getDailyProgress() {
  const current = ensure();
  const today = dateKey();
  const active = activeCardsList(current);
  const count = current.stats.daily.day === today ? current.stats.daily.ids.length : 0;
  const target = Math.max(
    1,
    current.stats.daily.target ?? computeDailyTarget(active.length)
  );
  const petMood = active.length === 0 || count === 0
    ? 'sleep'
    : (count >= target ? 'party' : 'walk');

  return {
    day: today,
    count,
    target: active.length === 0 ? 0 : target,
    totalActive: active.length,
    petMood,
    sessionBonus: !!current.stats.daily.sessionBonus,
    coins: current.stats.coins,
    streak: current.streak.current,
    bestStreak: current.streak.best
  };
}

export function getDynamicTitles() {
  const current = ensure();
  const titles = [];
  const nonSample = activeCardsList(current).filter((c) => !c.isSample).length;
  if ((current.stats.nightOwlDays?.length || 0) >= 3) {
    titles.push({ id: 'night-owl', label: 'Cú Đêm Lướt Từ' });
  }
  if ((current.streak.best || 0) >= 7) {
    titles.push({ id: 'streak-7', label: 'Giữ Lửa Chăm Chỉ' });
  }
  if (nonSample >= 50) {
    titles.push({ id: 'collector-50', label: 'Người Góp Chữ' });
  }
  if (!titles.length) {
    titles.push({ id: 'newcomer', label: 'Cư Dân Mới' });
  }
  return titles;
}

export function claimTodaySessionBonus(sessionIds = []) {
  const current = ensure();
  const today = dateKey();
  const { stats, awarded, deltaCoins } = claimSessionBonus(current.stats, sessionIds, today);
  if (!awarded) return { ok: false, awarded: false, deltaCoins: 0, coins: current.stats.coins };
  current.stats = stats;
  addLog('bonus', `Chốt phiên 12 thẻ (+${deltaCoins} Xu)`);
  commitPendingUndo();
  saveState();
  emit('noteka:state-changed', { uid: current.uid, reason: 'session-bonus' });
  return { ok: true, awarded: true, deltaCoins, coins: current.stats.coins };
}

export function purchaseShopItem({ id, category, price }) {
  const current = ensure();
  const cost = Math.max(0, Math.trunc(Number(price)) || 0);
  if (!id || !['frames', 'decor'].includes(category)) return { ok: false, reason: 'INVALID_ITEM' };
  commitPendingUndo(); // khóa hoàn tác ngay khi tiêu Xu
  if (current.inventory[category].includes(id)) return { ok: false, reason: 'ALREADY_OWNED' };
  if (current.stats.coins < cost) {
    return { ok: false, reason: 'INSUFFICIENT_COINS', missing: cost - current.stats.coins };
  }
  current.stats.coins -= cost;
  current.inventory[category].push(id);
  addLog('shop', `Mở khóa vật phẩm (${cost} Xu)`);
  saveState();
  emit('noteka:state-changed', { uid: current.uid, reason: 'shop-purchase' });
  return { ok: true, coins: current.stats.coins };
}

export function equipShopItem(category, id) {
  const current = ensure();
  if (category === 'frame') {
    if (!current.inventory.frames.includes(id)) return { ok: false, reason: 'NOT_OWNED' };
    current.inventory.equipped.frame = id;
  } else if (category === 'decor') {
    if (!current.inventory.decor.includes(id)) return { ok: false, reason: 'NOT_OWNED' };
    const list = new Set(current.inventory.equipped.decor || []);
    if (list.has(id)) list.delete(id);
    else if (list.size < 3) list.add(id);
    else return { ok: false, reason: 'MAX_DECOR_REACHED' };
    current.inventory.equipped.decor = [...list];
  } else {
    return { ok: false, reason: 'INVALID_CATEGORY' };
  }
  saveState();
  emit('noteka:state-changed', { uid: current.uid, reason: 'equip' });
  return { ok: true, equipped: structuredClone(current.inventory.equipped) };
}

export function setAvatarImageId(avatarImageId) {
  const current = ensure();
  const previous = current.profile.avatarImageId;
  current.profile.avatarImageId = avatarImageId || null;
  if (saveState()) void dropUnusedImages([previous]);
  emit('noteka:state-changed', { uid: current.uid, reason: 'avatar' });
  return current.profile.avatarImageId;
}

export function hasSampleCards() {
  return activeCardsList(ensure()).some((c) => c.isSample);
}

export function installStarterPack(packId = 'ielts') {
  const current = ensure();
  const pack = STARTER_PACKS[packId];
  if (!pack) return { ok: false, reason: 'UNKNOWN_PACK' };
  ensureShelf(pack.lang);
  const existingKeys = new Set(
    activeCardsList(current).map((c) => `${c.lang}::${compareKey(c.word)}`)
  );
  const fresh = cardsFromPack(packId).filter((c) => !existingKeys.has(`${c.lang}::${compareKey(c.word)}`));
  if (fresh.length) {
    current.cards.unshift(...fresh);
    current.library.settings.activeLang = pack.lang;
    rollDay();
    saveState();
    emit('card:updated', { cardId: null, field: 'all' });
    emit('noteka:state-changed', { uid: current.uid, reason: 'starter-pack' });
  }
  return { ok: true, added: fresh.length, packId };
}

export function removeSampleCards() {
  const current = ensure();
  const removed = removeCards((c) => c.isSample);
  finishDelete(removed);
  return { removedCount: removed.length };
}

// Quick Inbox: chỉ cần gõ Từ gốc, nghĩa có thể điền sau
export function addQuickCard({ word, lang, topic, phonetic = '' } = {}) {
  ensure();
  const cleanWord = cleanText(word);
  if (!cleanWord) return { ok: false, reason: 'EMPTY_WORD' };
  const langCode = compareKey(lang || state.library.settings.activeLang || 'general');
  const existing = activeCardsList(state).find(
    (c) => c.lang === langCode && compareKey(c.word) === compareKey(cleanWord)
  );
  if (existing) return { ok: false, duplicate: true, card: existing };

  ensureShelf(langCode);
  const card = buildCard({
    word: cleanWord,
    phonetic: cleanText(phonetic),
    meaning: '',
    example: '',
    lang: langCode,
    topic: cleanText(topic) || QUICK_INBOX_TOPIC,
    needsMeaning: true
  });
  state.cards.unshift(card);
  state.today.addedCount += 1;
  addLog('add', `Bắn nhanh "${cleanWord}"`);
  checkThemeUnlocks();
  saveState();
  emit('card:updated', { cardId: card.id, field: 'created' });
  emit('noteka:state-changed', { uid: state.uid, reason: 'quick-add' });
  return { ok: true, card };
}

export function addCardNote(cardId, text, { pinned = false } = {}) {
  const card = findCard(cardId);
  const clean = cleanText(text);
  if (!card || !clean) return null;
  if (pinned) card.notes.forEach((n) => { n.pinned = false; });
  const note = { id: createId('n'), text: clean, pinned: !!pinned };
  card.notes.push(note);
  card.personalNote = card.notes.map((n) => n.text).join('\n');
  commitCards([card], 'personalNote');
  return note;
}

export function togglePinNote(cardId, noteId) {
  const card = findCard(cardId);
  if (!card) return null;
  const target = card.notes.find((n) => n.id === noteId);
  if (!target) return null;
  const nextPinned = !target.pinned;
  card.notes.forEach((n) => { n.pinned = false; });
  target.pinned = nextPinned;
  commitCards([card], 'personalNote');
  return target;
}

export function softDeleteCard(cardId) {
  const card = findCard(cardId);
  if (!card) return false;
  card.deletedAt = Date.now();
  commitPendingUndo();
  saveState();
  emit('card:updated', { cardId: card.id, field: 'deleted' });
  emit('noteka:state-changed', { uid: state.uid, reason: 'soft-delete' });
  return true;
}

export function restoreCard(cardId) {
  const card = findCard(cardId, true);
  if (!card || !card.deletedAt) return false;
  card.deletedAt = null;
  card.updatedAt = Date.now();
  saveState();
  emit('card:updated', { cardId: card.id, field: 'restored' });
  emit('noteka:state-changed', { uid: state.uid, reason: 'restore' });
  return true;
}

// ==========================================================================
// API v2 (Contract mục 3 — giữ tương thích 100%)
// ==========================================================================
export function getDueCards(topic, lang) {
  const now = Date.now();
  const code = compareKey(lang);
  return activeCardsList(ensure())
    .filter((c) => c.dueAt <= now && (!topic || topic === 'all' || c.topic === topic)
      && (!code || code === 'all' || c.lang === code))
    .sort((a, b) => a.dueAt - b.dueAt);
}

export function getOnThisDayCards() {
  const startOfDay = (ts) => new Date(ts).setHours(0, 0, 0, 0);
  const today = startOfDay(Date.now());
  return activeCardsList(ensure()).filter((c) => {
    const age = Math.round((today - startOfDay(c.createdAt)) / DAY_MS);
    return age >= 28 && age <= 32;
  });
}

export function canBoxUp(cardId, revealed, { allowEarly = false } = {}) {
  const card = findCard(cardId);
  if (!card) return { ok: false, reason: 'NOT_FOUND' };
  if (revealed !== true) return { ok: false, reason: 'NOT_REVEALED' };
  if (card.lastReviewedDate === dateKey()) return { ok: false, reason: 'ALREADY_REVIEWED_TODAY' };
  if (!allowEarly && card.dueAt > Date.now()) return { ok: false, reason: 'NOT_DUE' };
  return { ok: true };
}

export function reviewCard(cardId, action, opts = {}) {
  const card = findCard(cardId);
  if (!card) return { ok: false, reason: 'NOT_FOUND' };
  if (action !== 'up' && action !== 'again') return { ok: false, reason: 'BAD_ACTION' };

  const today = dateKey();
  if (action === 'up' && opts?.revealed !== true) {
    return { ok: false, reason: 'NOT_REVEALED', card };
  }

  // Đã chấm hôm nay: không đổi lịch SRS, không cộng thêm Xu, không đè Undo
  if (card.lastReviewedDate === today) {
    return {
      ok: true,
      alreadyReviewedToday: true,
      undoToken: null,
      reward: { coins: 0, isCrit: false },
      card
    };
  }

  const undo = {
    token: createId('undo'),
    cardId,
    cardSnapshot: structuredClone(card),
    statsSnapshot: structuredClone(state.stats),
    streakSnapshot: structuredClone(state.streak),
    todaySnapshot: structuredClone(state.today),
    inventorySnapshot: structuredClone(state.inventory),
    entry: null
  };

  const nextLevel = action === 'up' ? Math.min(4, (card.level || 0) + 1) : 1;
  applySchedule(card, nextLevel, today);
  if (action === 'again') card.wrongCount += 1;

  // Thưởng Xu trung lập cho cả hai nút, trần 36 từ/ngày, Crit cố định theo hash
  const daily = state.stats.daily;
  let deltaCoins = 0;
  let crit = false;
  if (!daily.ids.includes(card.id)) {
    daily.ids.push(card.id);
    if (daily.ids.length <= DAILY_REWARD_WORD_CAP) {
      crit = isCrit(`${state.uid}|${card.id}|${today}`);
      deltaCoins = crit ? CRIT_REVIEW_COINS : BASE_REVIEW_COINS;
      state.stats.coins += deltaCoins;
    }
    state.streak.current = nextStreak(state.streak.current, state.streak.lastActiveDate, today);
    state.streak.best = Math.max(state.streak.best, state.streak.current);
    state.streak.lastActiveDate = today;

    if (isNightOwlHour() && !state.stats.nightOwlDays.includes(today)) {
      state.stats.nightOwlDays.push(today);
    }
  }
  state.today.reviewedCount = daily.ids.length;

  const unlockedTheme = checkThemeUnlocks();
  undo.entry = addLog(
    'review',
    `Ôn "${card.word}" → bậc ${card.level}${deltaCoins ? ` (+${deltaCoins} Xu)` : ''}`
  );
  lastUndo = undo;
  saveState();

  const detail = {
    cardId,
    action,
    box: card.box,
    level: card.level,
    status: statusOf(card, today),
    todayCount: state.today.reviewedCount,
    undoToken: undo.token,
    reward: { coins: deltaCoins, isCrit: crit },
    unlockedTheme
  };
  emit('card:reviewed', detail);
  emit('noteka:state-changed', { uid: state.uid, reason: 'review' });
  return { ok: true, undoToken: undo.token, reward: detail.reward, unlockedTheme, card };
}

export function undoLastReview(undoToken) {
  if (!lastUndo || lastUndo.token !== undoToken) return false;
  const undo = lastUndo;
  lastUndo = null;
  const idx = state.cards.findIndex((c) => c.id === undo.cardId);
  if (idx === -1) return false;

  state.cards[idx] = buildCard(undo.cardSnapshot);
  state.stats = undo.statsSnapshot;
  state.streak = undo.streakSnapshot;
  state.today = undo.todaySnapshot;
  state.inventory = undo.inventorySnapshot;
  state.activityLog = state.activityLog.filter((e) => e !== undo.entry);
  saveState();

  emit('card:updated', { cardId: undo.cardId, field: 'review' });
  emit('noteka:state-changed', { uid: state.uid, reason: 'undo' });
  return true;
}

export function updatePersonalNote(cardId, note) {
  const card = findCard(cardId);
  const targets = card ? [card] : cardsOfWord(cardId);
  if (!targets.length) return null;
  const clean = cleanText(note);
  targets.forEach((c) => {
    c.personalNote = clean;
    c.notes = clean ? [{ id: c.notes[0]?.id || createId('n'), text: clean, pinned: !!c.notes[0]?.pinned }] : [];
  });
  commitCards(targets, 'personalNote');
  return targets[0];
}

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
    languages.push(normalizeLanguageMeta({ code }));
  }
  if (!state.profile.languages.includes(code)) state.profile.languages.push(code);
}

export function addCard(payload = {}) {
  ensure();
  const word = cleanText(payload.word);
  const meaning = cleanText(payload.meaning);
  if (!word) return { ok: false };
  if (!meaning && !payload.allowEmptyMeaning) return { ok: false };

  const lang = compareKey(payload.lang || state.library.settings.activeLang);
  const existing = activeCardsList(state).find((c) => c.lang === lang && compareKey(c.word) === compareKey(word));
  if (existing) return { ok: false, duplicate: true, card: existing };

  const example = cleanText(payload.example);
  const card = buildCard({
    word,
    meaning,
    example,
    lang,
    phonetic: cleanText(payload.phonetic),
    reading: Array.isArray(payload.reading) ? payload.reading : null,
    topic: cleanText(payload.topic) || (meaning ? DEFAULT_TOPIC : QUICK_INBOX_TOPIC),
    personalNote: cleanText(payload.personalNote),
    stampImageId: payload.stampImageId || null,
    dogEared: !!payload.dogEared,
    needsMeaning: !meaning,
    ext: { ...(payload.ext || {}), examples: example ? [example] : [] }
  });
  ensureShelf(lang);
  state.cards.unshift(card);
  state.today.addedCount += 1;
  addLog('add', `Thêm "${word}"`);
  checkThemeUnlocks();
  saveState();
  emit('card:updated', { cardId: card.id, field: 'created' });
  emit('noteka:state-changed', { uid: state.uid, reason: 'created' });
  return { ok: true, card };
}

// ---------- Sao lưu / khôi phục an toàn (chặn SVG/XSS + Preview + Merge/Replace) ----------
function validateBackupImages(images) {
  if (images == null) return {};
  if (typeof images !== 'object' || Array.isArray(images)) {
    throw new Error('Dữ liệu ảnh trong file backup không hợp lệ.');
  }
  const safe = {};
  for (const [id, dataUrl] of Object.entries(images)) {
    if (typeof dataUrl !== 'string' || !SAFE_IMAGE_DATA_URL.test(dataUrl)) {
      throw new Error(`Ảnh "${id}" có định dạng không an toàn (chỉ chấp nhận JPEG/PNG/WebP).`);
    }
    safe[id] = dataUrl;
  }
  return safe;
}

function parseBackupJson(jsonString) {
  if (typeof jsonString !== 'string' || jsonString.length > MAX_BACKUP_BYTES) {
    throw new Error('File backup vượt quá giới hạn 15MB hoặc không hợp lệ.');
  }
  return JSON.parse(jsonString);
}

function stateFromBackup(data, uid) {
  const payload = data?.state ?? data?.data ?? data;
  if (payload?.schemaVersion === 2) return reviveState(payload, uid);
  if (isV1(payload)) return convertV1(payload, uid);
  throw new Error('File JSON không đúng định dạng tủ Noteka.');
}

function mergeStates(current, incoming) {
  const merged = structuredClone(current);
  // Gộp ngôn ngữ
  const langMap = new Map(merged.library.languages.map((l) => [l.code, l]));
  for (const l of incoming.library.languages) {
    if (!langMap.has(l.code)) merged.library.languages.push(l);
  }
  merged.profile.languages = merged.library.languages.map((l) => l.code);

  // Gộp nguồn
  const srcIds = new Set(merged.library.sources.map((s) => s.id));
  for (const s of incoming.library.sources) {
    if (!srcIds.has(s.id)) merged.library.sources.push(s);
  }

  // Gộp thẻ (tránh trùng theo lang + word + meaning)
  const cardKeys = new Set(
    merged.cards.map((c) => `${c.lang}::${compareKey(c.word)}::${compareKey(c.meaning)}`)
  );
  for (const c of incoming.cards) {
    const k = `${c.lang}::${compareKey(c.word)}::${compareKey(c.meaning)}`;
    if (!cardKeys.has(k)) {
      cardKeys.add(k);
      merged.cards.push(c);
    }
  }

  merged.stats.coins = Math.max(merged.stats.coins, incoming.stats.coins);
  merged.streak.best = Math.max(merged.streak.best, incoming.streak.best);
  merged.inventory.frames = [...new Set([...merged.inventory.frames, ...incoming.inventory.frames])];
  merged.inventory.decor = [...new Set([...merged.inventory.decor, ...incoming.inventory.decor])];
  merged.inventory.themes = [...new Set([...merged.inventory.themes, ...incoming.inventory.themes])];
  merged.profile.avatarImageId ||= incoming.profile.avatarImageId;
  return merged;
}

function replaceState(next) {
  if (persist && !writeKey(v2Key(next.uid), JSON.stringify(next))) {
    throw new Error('Không đủ dung lượng để khôi phục. Dữ liệu cũ được giữ nguyên.');
  }
  state = next;
  lastUndo = null;
  rollDay();
  syncThemeCache(state.library.settings.theme);
  emit('card:updated', { cardId: null, field: 'all' });
  emit('noteka:state-changed', { uid: state.uid, reason: 'import' });
}

export function previewFullBackup(jsonString) {
  const { uid } = ensure();
  const data = parseBackupJson(jsonString);
  const safeImages = validateBackupImages(data.images);
  const parsedState = stateFromBackup(data, uid);
  return {
    cardsCount: activeCardsList(parsedState).length,
    coins: parsedState.stats.coins,
    streak: parsedState.streak.current,
    languagesCount: parsedState.library.languages.length,
    imagesCount: Object.keys(safeImages).length,
    exportedAt: data.exportedAt || null
  };
}

export async function exportFullBackup() {
  const current = ensure();
  current.profile.lastBackupAt = Date.now();
  saveState();
  const images = await exportAllImagesBase64([...imageIdsOf(current)]);
  return JSON.stringify({
    app: 'noteka',
    format: 'noteka-full-backup',
    schemaVersion: 2,
    exportedAt: current.profile.lastBackupAt,
    state: current,
    images
  });
}

export async function importFullBackup(jsonString, { mode = 'replace' } = {}) {
  const { uid } = ensure();
  const data = parseBackupJson(jsonString);
  const safeImages = validateBackupImages(data.images);
  const incomingState = stateFromBackup(data, uid);

  const prevSnapshot = structuredClone(state);
  const oldImageIds = [...imageIdsOf(state)];
  const nextState = mode === 'merge' ? mergeStates(state, incomingState) : incomingState;

  replaceState(nextState);
  try {
    const imagesCount = Object.keys(safeImages).length
      ? await importAllImagesBase64(safeImages)
      : 0;
    if (persist && mode === 'replace') await dropUnusedImages(oldImageIds);
    emit('card:updated', { cardId: null, field: 'images' });
    return { cardsCount: activeCardsList(state).length, imagesCount, mode };
  } catch (error) {
    // Rollback an toàn nếu nạp ảnh thất bại
    replaceState(prevSnapshot);
    throw error;
  }
}

// ==========================================================================
// TƯƠNG THÍCH v1 — word/sense là "view" dựng từ cards
// ==========================================================================
function toSense(c) {
  const { pos, subtopic, nuance, collocations, examples, sourceIds, lastReviewedAt } = c.ext;
  return {
    id: senseIdOf(c),
    pos,
    topic: c.topic,
    subtopic,
    meaning: c.meaning,
    nuance,
    collocations: [...collocations],
    examples: examples.length ? [...examples] : [c.example].filter(Boolean),
    sourceIds: [...sourceIds],
    box: c.box,
    lastReviewed: lastReviewedAt ?? c.createdAt,
    nextReview: c.dueAt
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
  const { library } = ensure();
  return {
    settings: getSettings(),
    languages: library.languages,
    sources: library.sources,
    words: groupWords(activeCardsList(state))
  };
}

export function loadState() {
  if (state && getStorageStatus().persistent) initStore(state.uid);
  return legacyView();
}

export function resetState() {
  const { uid } = ensure();
  state = seededState(uid);
  lastUndo = null;
  syncThemeCache(state.library.settings.theme);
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
  if (rest.theme !== undefined) {
    rest.theme = normalizeThemeId(rest.theme);
    syncThemeCache(rest.theme);
  }
  Object.assign(ensure().library.settings, rest);
  if (todayReviewed !== undefined) state.today.reviewedCount = Number(todayReviewed) || 0;
  saveState();
  if (rest.theme !== undefined) emit('noteka:theme-changed', { theme: rest.theme });
  if (rest.activeLang !== undefined) emit('noteka:language-changed', { lang: rest.activeLang });
  return getSettings();
}

export function getLanguages() {
  return ensure().library.languages;
}

export function getLanguageMeta(code) {
  const clean = compareKey(code);
  return getLanguages().find((l) => l.code === clean) || getLanguages()[0];
}

export function addLanguage({ code, label, name, emoji, speech, schema, enableLookup } = {}) {
  const rawSlug = compareKey(code || name || label)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 12);
  if (!rawSlug) throw new Error('Mã ngôn ngữ không hợp lệ.');
  if (getLanguages().some((l) => l.code === rawSlug)) {
    throw new Error(`Kệ ngôn ngữ "${rawSlug.toUpperCase()}" đã tồn tại.`);
  }
  const newLang = normalizeLanguageMeta({
    code: rawSlug,
    label: cleanText(label || name || rawSlug.toUpperCase()).slice(0, 20),
    name: cleanText(name || label || rawSlug.toUpperCase()).slice(0, 20),
    emoji: cleanText(emoji || '🏷️').slice(0, 6),
    speech: cleanText(speech || ''),
    schema: schema || 'standard',
    enableLookup: enableLookup === true
  });
  state.library.languages.push(newLang);
  ensureShelf(rawSlug);
  state.library.settings.activeLang = rawSlug;
  saveState();
  emit('noteka:language-changed', { lang: rawSlug });
  emit('noteka:state-changed', { uid: state.uid, reason: 'language-added' });
  return newLang;
}

export function getSources(lang) {
  return ensure().library.sources.filter((s) => s.lang === lang);
}

export function getSourceName(sourceId) {
  return ensure().library.sources.find((s) => s.id === sourceId)?.name || 'Tự thêm';
}

export function getWords(lang) {
  return groupWords(activeCardsList(ensure()).filter((c) => c.lang === lang));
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
    applySchedule(card, Math.max(1, card.level || oldBox));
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

export function analyzeImportPayload(rawItems, lang) {
  const existingWords = getWords(lang);
  return rawItems.map((item, idx) => {
    const term = String(item.term || '').trim();
    const topic = String(item.topic || 'Chưa phân loại').trim();
    const subtopic = String(item.subtopic || '').trim();
    const meaning = String(item.meaning || '').trim();

    const matchedWord = existingWords.find((w) => w.term.toLowerCase() === term.toLowerCase());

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
    const group = activeCardsList(state).filter((c) => c.lang === lang && compareKey(c.word) === compareKey(r.term));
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
        pos: r.pos,
        subtopic: r.subtopic,
        extra: head ? head.ext.extra : r.extra,
        nuance: r.nuance,
        collocations: r.collocations,
        examples: r.examples,
        related: head ? [...head.ext.related] : r.related,
        sourceIds: [sourceId],
        lastReviewedAt: Date.now()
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
  checkThemeUnlocks();
  saveState();
  emit('card:updated', { cardId: null, field: 'all' });
  return { addedNew, mergedPoly, taggedDup, sourceName: cleanSourceName };
}

export function exportBackupJSON() {
  return JSON.stringify(ensure(), null, 2);
}

export function importBackupJSON(rawText) {
  const { uid } = ensure();
  replaceState(stateFromBackup(parseBackupJson(rawText), uid));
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
  if (!meaning && !payload.allowEmptyMeaning) throw new Error('Nghĩa không được để trống.');
  if (sourceId && !state.library.sources.some((s) => s.id === sourceId && s.lang === lang)) {
    throw new Error('File nguồn không tồn tại trong kệ ngôn ngữ này.');
  }

  const examples = toList(payload.examples, /\n+/);
  const fresh = buildCard({
    lang,
    word: term,
    meaning,
    example: examples[0] || '',
    topic: cleanText(payload.topic) || (meaning ? DEFAULT_TOPIC : QUICK_INBOX_TOPIC),
    phonetic: cleanText(payload.phonetic),
    reading: Array.isArray(payload.reading) ? payload.reading : null,
    personalNote: cleanText(payload.personalNote),
    needsMeaning: !meaning,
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

  const group = activeCardsList(state).filter((c) => c.lang === lang && compareKey(c.word) === compareKey(term));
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
        word: head.word,
        phonetic: head.phonetic,
        personalNote: head.personalNote,
        dogEared: head.dogEared
      });
      fresh.ext.extra = head.ext.extra;
      fresh.ext.related = [...head.ext.related];
      state.cards.push(fresh);
    }
  }

  if (target === fresh) state.today.addedCount += 1;
  addLog('add', `Thêm "${term}"`);
  target.updatedAt = Date.now();
  checkThemeUnlocks();
  saveState();
  emit('card:updated', { cardId: target.id, field: mode });
  return { mode, word: getWordById(wordIdOf(target)), sense: toSense(target) };
}

export function updateWordMeta(wordId, { term, phonetic, extra, related, personalNote } = {}) {
  const group = cardsOfWord(wordId);
  if (!group.length) return null;

  let nextTerm;
  if (term !== undefined) {
    nextTerm = cleanText(term);
    if (!nextTerm) throw new Error('Từ vựng không được để trống.');
    const clash = activeCardsList(state).some((c) => c.lang === group[0].lang && wordIdOf(c) !== wordId &&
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
  if (!meaning && !patch.allowEmptyMeaning) throw new Error('Nghĩa không được để trống.');
  card.meaning = meaning;
  card.needsMeaning = !meaning;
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

  const changed = activeCardsList(ensure()).filter((c) => c.lang === lang && compareKey(c.topic || DEFAULT_TOPIC) === oldKey);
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
  emit('noteka:state-changed', { uid: state.uid, reason: 'deleted' });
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
  for (const card of activeCardsList(state)) {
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

// Mặc định chuyển toàn bộ từ sang kệ "Chung" (general) thay vì xóa mất từ của người học
export function deleteLanguage(langCode, { deleteCards = false } = {}) {
  const code = compareKey(langCode);
  const { languages } = ensure().library;
  const target = languages.find((l) => l.code === code);
  if (!target) return null;
  if (target.isSystem || code === 'general') throw new Error('Không thể xóa kệ hệ thống "Chung".');
  if (languages.length <= 1) throw new Error('Phải giữ lại ít nhất 1 kệ ngôn ngữ.');

  const movedOrRemovedWords = getWords(code).length;
  const removedSources = getSources(code).length;
  let removed = [];

  if (deleteCards) {
    removed = removeCards((c) => c.lang === code);
  } else {
    ensureShelf('general');
    state.cards.forEach((c) => {
      if (c.lang === code) {
        c.lang = 'general';
        c.updatedAt = Date.now();
      }
    });
  }

  state.library.languages = languages.filter((l) => l.code !== code);
  state.library.sources = state.library.sources.filter((s) => s.lang !== code);
  state.profile.languages = state.profile.languages.filter((c) => c !== code);
  const { settings } = state.library;
  if (settings.activeLang === code) settings.activeLang = state.library.languages[0].code;
  finishDelete(removed);
  emit('noteka:language-changed', { lang: settings.activeLang });
  return {
    activeLang: settings.activeLang,
    removedWords: deleteCards ? movedOrRemovedWords : 0,
    movedWords: deleteCards ? 0 : movedOrRemovedWords,
    removedSources
  };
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
  card.level = 0;
  card.box = 1;
  card.dueDate = null;
  card.dueAt = Date.now();
  card.lastReviewedDate = null;
  card.ext.lastReviewedAt = Date.now();
  lastUndo = null;
  commitCards([card], 'review');
  return toSense(card);
}
