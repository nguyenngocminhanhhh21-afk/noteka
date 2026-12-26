// ==========================================================================
// NOTEKA — Store & Data Engine (localStorage · Polyglot · Leitner · Ink Fade)
// ==========================================================================

const STORAGE_KEY = 'noteka_zine_v1';
const DAY_MS = 86400000;
const daysAgoTs = (days) => Date.now() - days * DAY_MS;
const todayKey = () => new Date().toISOString().slice(0, 10);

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

function createSeedState() {
  return {
    settings: {
      theme: 'vermilion',
      sound: true,
      flipMode: 'cardstock',
      activeLang: 'en',
      todayReviewed: 0,
      todayDate: todayKey()
    },
    languages: [
      { code: 'en', label: 'EN', name: 'English', speech: 'en-US', schema: 'standard' },
      { code: 'fr', label: 'FR', name: 'Français', speech: 'fr-FR', schema: 'gendered' },
      { code: 'ko', label: 'KO', name: '한국어', speech: 'ko-KR', schema: 'cjk' },
      { code: 'jp', label: 'JP', name: '日本語', speech: 'ja-JP', schema: 'cjk' }
    ],
    sources: [
      { id: 'src-en-1', lang: 'en', name: 'File 01 · Mixed Reading', createdAt: daysAgoTs(16) },
      { id: 'src-en-2', lang: 'en', name: 'File 02 · Wildlife & Essay', createdAt: daysAgoTs(5) },
      { id: 'src-fr-1', lang: 'fr', name: 'Cahier 01 · Paris Notes', createdAt: daysAgoTs(10) },
      { id: 'src-ko-1', lang: 'ko', name: 'Unit 01 · 일상 어휘', createdAt: daysAgoTs(8) },
      { id: 'src-jp-1', lang: 'jp', name: 'Minna · Bài 01–05', createdAt: daysAgoTs(12) }
    ],
    words: [
      // ==================== ENGLISH ====================
      {
        id: 'w-en-bank',
        lang: 'en',
        term: 'bank',
        phonetic: '/bæŋk/',
        extra: '',
        dogEared: true,
        personalNote: '1 chữ nhưng tách hẳn 2 thế giới: rút tiền (Kinh tế) vs ngồi hóng gió (Bờ sông).',
        senses: [
          {
            id: 's-en-bank-1',
            pos: 'Danh từ',
            topic: 'Kinh tế',
            subtopic: 'Tài chính',
            meaning: 'Ngân hàng, tổ chức tín dụng',
            nuance: 'Dùng phổ biến nhất trong bối cảnh tài chính cá nhân và doanh nghiệp.',
            collocations: ['central bank', 'bank account', 'bank transfer'],
            examples: ['She opened a savings account at a local bank.'],
            sourceIds: ['src-en-1'],
            box: 3,
            lastReviewed: daysAgoTs(2),
            nextReview: daysAgoTs(-3)
          },
          {
            id: 's-en-bank-2',
            pos: 'Danh từ',
            topic: 'Thiên nhiên',
            subtopic: 'Sông ngòi',
            meaning: 'Bờ sông, dải đất dọc mép nước',
            nuance: 'Chỉ phần đất dốc sát dòng sông hoặc kênh rạch, không dùng cho bờ biển.',
            collocations: ['river bank', 'steep bank'],
            examples: ['We sat on the grassy bank watching lanterns drift by.'],
            sourceIds: ['src-en-2'],
            box: 1,
            lastReviewed: daysAgoTs(12),
            nextReview: daysAgoTs(1)
          }
        ],
        related: ['inflation', 'dividend']
      },
      {
        id: 'w-en-inflation',
        lang: 'en',
        term: 'inflation',
        phonetic: '/ɪnˈfleɪ.ʃən/',
        extra: '',
        dogEared: false,
        personalNote: 'Nhớ chữ inflate (bơm phồng) -> giá cả bị bơm phồng lên.',
        senses: [
          {
            id: 's-en-inf-1',
            pos: 'Danh từ',
            topic: 'Kinh tế',
            subtopic: 'Vĩ mô',
            meaning: 'Lạm phát, sự tăng giá kéo dài của hàng hóa',
            nuance: 'Thuật ngữ kinh tế vĩ mô, hay xuất hiện trong báo chí và bài luận.',
            collocations: ['inflation rate', 'tame inflation', 'runaway inflation'],
            examples: ['High inflation made even a morning coffee feel pricey.'],
            sourceIds: ['src-en-1'],
            box: 2,
            lastReviewed: daysAgoTs(18),
            nextReview: daysAgoTs(4)
          }
        ],
        related: ['bank', 'dividend']
      },
      {
        id: 'w-en-dividend',
        lang: 'en',
        term: 'dividend',
        phonetic: '/ˈdɪv.ɪ.dend/',
        extra: '',
        dogEared: false,
        personalNote: '',
        senses: [
          {
            id: 's-en-div-1',
            pos: 'Danh từ',
            topic: 'Kinh tế',
            subtopic: 'Tài chính',
            meaning: 'Cổ tức, phần lợi nhuận chia cho cổ đông',
            nuance: 'Cũng hay dùng nghĩa bóng: "pay dividends" = đem lại trái ngọt lâu dài.',
            collocations: ['pay dividends', 'annual dividend'],
            examples: ['Daily reading habits pay huge dividends over a semester.'],
            sourceIds: ['src-en-1'],
            box: 2,
            lastReviewed: daysAgoTs(9),
            nextReview: daysAgoTs(1)
          }
        ],
        related: ['bank', 'inflation']
      },
      {
        id: 'w-en-narwhal',
        lang: 'en',
        term: 'narwhal',
        phonetic: '/ˈnɑː.wəl/',
        extra: '',
        dogEared: false,
        personalNote: 'Kỳ lân đại dương có cái ngà xoắn ốc siêu dài.',
        senses: [
          {
            id: 's-en-nar-1',
            pos: 'Danh từ',
            topic: 'Động vật',
            subtopic: 'Dưới nước',
            meaning: 'Cá voi kỳ lân vùng Bắc Cực',
            nuance: 'Chiếc "sừng" thực chất là răng nanh xoắn mọc xuyên qua môi trên.',
            collocations: ['narwhal tusk', 'Arctic narwhal'],
            examples: ['The narwhal surfaced silently between sheets of drifting ice.'],
            sourceIds: ['src-en-2'],
            box: 1,
            lastReviewed: daysAgoTs(21),
            nextReview: daysAgoTs(6)
          }
        ],
        related: ['capybara']
      },
      {
        id: 'w-en-capybara',
        lang: 'en',
        term: 'capybara',
        phonetic: '/ˌkæp.ɪˈbɑː.rə/',
        extra: '',
        dogEared: false,
        personalNote: 'Bộ trưởng bộ ngoại giao hệ gặm nhấm.',
        senses: [
          {
            id: 's-en-cap-1',
            pos: 'Danh từ',
            topic: 'Động vật',
            subtopic: 'Dưới nước',
            meaning: 'Chuột lang nước Nam Mỹ',
            nuance: 'Loài gặm nhấm lớn nhất thế giới, sống bán thủy sinh cực hiền.',
            collocations: ['giant capybara', 'capybara herd'],
            examples: ['A sleepy capybara soaked in the warm spring with oranges on its head.'],
            sourceIds: ['src-en-2'],
            box: 4,
            lastReviewed: daysAgoTs(1),
            nextReview: daysAgoTs(-10)
          }
        ],
        related: ['narwhal']
      },
      {
        id: 'w-en-resilient',
        lang: 'en',
        term: 'resilient',
        phonetic: '/rɪˈzɪl.jənt/',
        extra: '',
        dogEared: true,
        personalNote: 'Không phải cứng đơ mà là uốn xong bật lại được.',
        senses: [
          {
            id: 's-en-res-1',
            pos: 'Tính từ',
            topic: 'Đời sống',
            subtopic: 'Tính cách',
            meaning: 'Kiên cường, mau phục hồi sau biến cố',
            nuance: 'Sắc thái rất tích cực, dùng cho cả con người lẫn vật liệu hoặc hệ thống.',
            collocations: ['emotionally resilient', 'resilient spirit'],
            examples: ['She proved remarkably resilient after moving to a new city alone.'],
            sourceIds: ['src-en-1'],
            box: 3,
            lastReviewed: daysAgoTs(6),
            nextReview: daysAgoTs(0)
          }
        ],
        related: ['ephemeral']
      },
      {
        id: 'w-en-ephemeral',
        lang: 'en',
        term: 'ephemeral',
        phonetic: '/ɪˈfem.ər.əl/',
        extra: '',
        dogEared: false,
        personalNote: '',
        senses: [
          {
            id: 's-en-eph-1',
            pos: 'Tính từ',
            topic: 'Đời sống',
            subtopic: 'Cảm nhận',
            meaning: 'Phù du, thoáng qua trong chốc lát',
            nuance: 'Văn phong giàu chất thơ, rất hợp miêu tả hoàng hôn, ký ức hay mùa hoa.',
            collocations: ['ephemeral beauty', 'ephemeral trend'],
            examples: ['Sakura season is prized precisely because it is ephemeral.'],
            sourceIds: ['src-en-2'],
            box: 2,
            lastReviewed: daysAgoTs(14),
            nextReview: daysAgoTs(2)
          }
        ],
        related: ['resilient']
      },

      // ==================== FRANÇAIS ====================
      {
        id: 'w-fr-avocat',
        lang: 'fr',
        term: 'avocat',
        phonetic: '/a.vɔ.ka/',
        extra: 'n.m.',
        dogEared: true,
        personalNote: 'Trong tiếng Pháp, luật sư với quả bơ xài chung đúng 1 chữ!',
        senses: [
          {
            id: 's-fr-avo-1',
            pos: 'Danh từ (giống đực)',
            topic: 'Xã hội',
            subtopic: 'Nghề nghiệp',
            meaning: 'Luật sư bào chữa',
            nuance: 'Dạng giống cái là "avocate".',
            collocations: ['un avocat célèbre', 'cabinet d’avocat'],
            examples: ['Mon frère veut devenir avocat après ses études.'],
            sourceIds: ['src-fr-1'],
            box: 2,
            lastReviewed: daysAgoTs(7),
            nextReview: daysAgoTs(1)
          },
          {
            id: 's-fr-avo-2',
            pos: 'Danh từ (giống đực)',
            topic: 'Ẩm thực',
            subtopic: 'Trái cây',
            meaning: 'Quả bơ',
            nuance: 'Mượn từ tiếng Nahuatl (ahuacatl), luôn đi với mạo từ giống đực "un/l’".',
            collocations: ['salade d’avocat', 'toast à l’avocat'],
            examples: ['J’ai acheté deux avocats bien mûrs au marché.'],
            sourceIds: ['src-fr-1'],
            box: 3,
            lastReviewed: daysAgoTs(3),
            nextReview: daysAgoTs(-2)
          }
        ],
        related: ['flâner']
      },
      {
        id: 'w-fr-flaner',
        lang: 'fr',
        term: 'flâner',
        phonetic: '/flɑ.ne/',
        extra: 'v.',
        dogEared: false,
        personalNote: 'Đi dạo vô định ngắm phố chứ không phải đi vội.',
        senses: [
          {
            id: 's-fr-fla-1',
            pos: 'Động từ',
            topic: 'Đời sống',
            subtopic: 'Thói quen',
            meaning: 'Dạo bước thảnh thơi ngắm phố không cần đích đến',
            nuance: 'Từ mang đậm tinh thần Paris — đi chậm để cảm nhận thành phố.',
            collocations: ['flâner dans les rues', 'flâner au bord de la Seine'],
            examples: ['Le dimanche matin, j’aime flâner près des petites librairies.'],
            sourceIds: ['src-fr-1'],
            box: 1,
            lastReviewed: daysAgoTs(15),
            nextReview: daysAgoTs(3)
          }
        ],
        related: ['avocat', 'bibliothèque']
      },
      {
        id: 'w-fr-biblio',
        lang: 'fr',
        term: 'bibliothèque',
        phonetic: '/bi.bli.jɔ.tɛk/',
        extra: 'n.f.',
        dogEared: false,
        personalNote: '',
        senses: [
          {
            id: 's-fr-bib-1',
            pos: 'Danh từ (giống cái)',
            topic: 'Đời sống',
            subtopic: 'Không gian',
            meaning: 'Thư viện; cũng có nghĩa là kệ sách trong nhà',
            nuance: 'Đừng nhầm với "librairie" (hiệu sách để mua, không phải thư viện).',
            collocations: ['bibliothèque universitaire', 'carte de bibliothèque'],
            examples: ['Elle passe tout l’après-midi à étudier à la bibliothèque.'],
            sourceIds: ['src-fr-1'],
            box: 2,
            lastReviewed: daysAgoTs(19),
            nextReview: daysAgoTs(4)
          }
        ],
        related: ['flâner']
      },

      // ==================== KOREAN ====================
      {
        id: 'w-ko-bae',
        lang: 'ko',
        term: '배',
        phonetic: 'bae',
        extra: 'Đa nghĩa ×3',
        dogEared: true,
        personalNote: '1 âm tiết cân 3 thứ: cái bụng, quả lê, con tàu!',
        senses: [
          {
            id: 's-ko-bae-1',
            pos: 'Danh từ',
            topic: 'Cơ thể',
            subtopic: '',
            meaning: 'Cái bụng',
            nuance: 'Cụm cửa miệng kinh điển: 배가 고파요 (đói bụng quá).',
            collocations: ['배가 고프다', '배가 부르다'],
            examples: ['점심을 못 먹어서 배가 정말 고파요.'],
            sourceIds: ['src-ko-1'],
            box: 4,
            lastReviewed: daysAgoTs(1),
            nextReview: daysAgoTs(-8)
          },
          {
            id: 's-ko-bae-2',
            pos: 'Danh từ',
            topic: 'Ẩm thực',
            subtopic: 'Trái cây',
            meaning: 'Quả lê Hàn Quốc',
            nuance: 'Thường ăn tráng miệng hoặc giã ướp thịt nướng cho mềm.',
            collocations: ['배 주스', '달콤한 배'],
            examples: ['가을에 먹는 배는 아삭하고 달아요.'],
            sourceIds: ['src-ko-1'],
            box: 2,
            lastReviewed: daysAgoTs(11),
            nextReview: daysAgoTs(2)
          },
          {
            id: 's-ko-bae-3',
            pos: 'Danh từ',
            topic: 'Giao thông',
            subtopic: 'Đường thủy',
            meaning: 'Con tàu, chiếc thuyền',
            nuance: 'Động từ đi kèm là 타다 (lên tàu).',
            collocations: ['배를 타다', '여객선'],
            examples: ['주말에 배를 타고 작은 섬에 갔어요.'],
            sourceIds: ['src-ko-1'],
            box: 1,
            lastReviewed: daysAgoTs(16),
            nextReview: daysAgoTs(4)
          }
        ],
        related: ['윤슬']
      },
      {
        id: 'w-ko-yunseul',
        lang: 'ko',
        term: '윤슬',
        phonetic: 'yun-seul',
        extra: 'Thuần Hàn',
        dogEared: true,
        personalNote: 'Từ thuần Hàn siêu thơ, cực hợp viết truyện.',
        senses: [
          {
            id: 's-ko-yun-1',
            pos: 'Danh từ',
            topic: 'Thiên nhiên',
            subtopic: 'Ánh sáng',
            meaning: 'Ánh nắng hoặc ánh trăng lấp lánh trên gợn sóng mặt nước',
            nuance: 'Không có từ Hán-Hàn thay thế, hay xuất hiện trong thơ và lời bài hát.',
            collocations: ['강 위의 윤슬', '반짝이는 윤슬'],
            examples: ['노을 질 때 한강에 펼쳐진 윤슬이 너무 예뻤어요.'],
            sourceIds: ['src-ko-1'],
            box: 1,
            lastReviewed: daysAgoTs(17),
            nextReview: daysAgoTs(5)
          }
        ],
        related: ['배']
      },

      // ==================== JAPANESE ====================
      {
        id: 'w-jp-komorebi',
        lang: 'jp',
        term: '木漏れ日',
        phonetic: 'こもれび · komorebi',
        extra: 'N1 / Văn học',
        dogEared: true,
        personalNote: 'Ghép 3 chữ: 木 (cây) + 漏れる (lọt qua) + 日 (nắng).',
        senses: [
          {
            id: 's-jp-kom-1',
            pos: 'Danh từ',
            topic: 'Thiên nhiên',
            subtopic: 'Ánh sáng',
            meaning: 'Ánh nắng len lỏi qua kẽ lá cây',
            nuance: 'Từ biểu tượng của cảm mỹ học Nhật Bản, không dịch gói gọn 1 chữ sang tiếng Anh được.',
            collocations: ['柔らかな木漏れ日', '木漏れ日が差し込む'],
            examples: ['静かな森の中で木漏れ日を浴びながら歩いた。'],
            sourceIds: ['src-jp-1'],
            box: 2,
            lastReviewed: daysAgoTs(13),
            nextReview: daysAgoTs(2)
          }
        ],
        related: ['猫']
      },
      {
        id: 'w-jp-ginko',
        lang: 'jp',
        term: '銀行',
        phonetic: 'ぎんこう · ginkō',
        extra: 'N5',
        dogEared: false,
        personalNote: '銀 (bạc) + 行 (nơi giao dịch). Coi chừng nhầm trường âm こう!',
        senses: [
          {
            id: 's-jp-gin-1',
            pos: 'Danh từ',
            topic: 'Kinh tế',
            subtopic: 'Tài chính',
            meaning: 'Ngân hàng',
            nuance: 'Nhớ kéo dài âm "ō" ở cuối (ぎんこう).',
            collocations: ['銀行員 (nhân viên ngân hàng)', '銀行口座 (tài khoản)'],
            examples: ['駅の近くに新しい銀行ができました。'],
            sourceIds: ['src-jp-1'],
            box: 3,
            lastReviewed: daysAgoTs(4),
            nextReview: daysAgoTs(-1)
          }
        ],
        related: []
      },
      {
        id: 'w-jp-neko',
        lang: 'jp',
        term: '猫',
        phonetic: 'ねこ · neko',
        extra: 'Lượng từ: 匹 (ひき)',
        dogEared: false,
        personalNote: 'Đếm 1 con: いっぴき, 3 con: さんびき (biến âm!).',
        senses: [
          {
            id: 's-jp-nek-1',
            pos: 'Danh từ',
            topic: 'Động vật',
            subtopic: 'Thú cưng',
            meaning: 'Con mèo',
            nuance: 'Động vật nhỏ dùng lượng từ 匹 (hiki / piki / biki).',
            collocations: ['飼い猫 (mèo nuôi)', '野良猫 (mèo hoang)'],
            examples: ['窓のそばで白い猫が気持ちよさそうに寝ています。'],
            sourceIds: ['src-jp-1'],
            box: 2,
            lastReviewed: daysAgoTs(19),
            nextReview: daysAgoTs(5)
          }
        ],
        related: ['木漏れ日']
      }
    ]
  };
}

let state = loadState();

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (!parsed.settings || !Array.isArray(parsed.languages) || !Array.isArray(parsed.words)) {
      throw new Error('Invalid state structure');
    }
    // Reset bộ đếm ngày mới
    if (parsed.settings.todayDate !== todayKey()) {
      parsed.settings.todayDate = todayKey();
      parsed.settings.todayReviewed = 0;
    }
    return parsed;
  } catch {
    const seed = createSeedState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
}

export function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function resetState() {
  state = createSeedState();
  saveState();
  return state;
}

export function getSettings() {
  return state.settings;
}

export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  saveState();
  return state.settings;
}

export function getLanguages() {
  return state.languages;
}

export function getLanguageMeta(code) {
  return state.languages.find((l) => l.code === code) || state.languages[0];
}

export function addLanguage({ code, name, speech, schema }) {
  const cleanCode = code.trim().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4);
  if (!cleanCode) throw new Error('Mã ngôn ngữ không hợp lệ.');
  if (state.languages.some((l) => l.code === cleanCode)) {
    throw new Error(`Kệ ngôn ngữ "${cleanCode.toUpperCase()}" đã tồn tại.`);
  }
  const newLang = {
    code: cleanCode,
    label: cleanCode.toUpperCase(),
    name: name.trim() || cleanCode.toUpperCase(),
    speech: speech.trim() || 'en-US',
    schema: schema || 'standard'
  };
  state.languages.push(newLang);
  state.settings.activeLang = cleanCode;
  saveState();
  return newLang;
}

export function getSources(lang) {
  return state.sources.filter((s) => s.lang === lang);
}

export function getSourceName(sourceId) {
  return state.sources.find((s) => s.id === sourceId)?.name || 'Tự thêm';
}

export function getWords(lang) {
  return state.words.filter((w) => w.lang === lang);
}

export function getWordById(id) {
  return state.words.find((w) => w.id === id) || null;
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
  return sense.box === 1 || (sense.nextReview || 0) <= Date.now();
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
  const word = getWordById(wordId);
  if (!word) return null;
  const sense = word.senses.find((s) => s.id === senseId);
  if (!sense) return null;

  const oldBox = sense.box || 1;
  if (grade === 1) {
    sense.box = 1;
  } else if (grade === 3) {
    sense.box = Math.min(4, oldBox + 1);
  }
  // grade === 2 giữ nguyên ngăn

  const waitDays = [0, 2, 5, 14][sense.box - 1];
  sense.lastReviewed = Date.now();
  sense.nextReview = Date.now() + waitDays * DAY_MS;

  if (state.settings.todayDate !== todayKey()) {
    state.settings.todayDate = todayKey();
    state.settings.todayReviewed = 0;
  }
  state.settings.todayReviewed += 1;

  saveState();
  return { oldBox, newBox: sense.box, todayReviewed: state.settings.todayReviewed };
}

export function toggleDogEar(wordId) {
  const word = getWordById(wordId);
  if (!word) return false;
  word.dogEared = !word.dogEared;
  saveState();
  return word.dogEared;
}

export function updatePersonalNote(wordId, note) {
  const word = getWordById(wordId);
  if (!word) return;
  word.personalNote = note.trim();
  saveState();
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
  const selected = reviewedItems.filter((r) => r.checked && r.term && r.meaning);
  const sourceId = `src-${lang}-${Date.now()}`;
  const cleanSourceName = (sourceName || '').trim() || `File ${new Date().toLocaleDateString('vi-VN')}`;

  state.sources.unshift({
    id: sourceId,
    lang,
    name: cleanSourceName,
    createdAt: Date.now()
  });

  let addedNew = 0;
  let mergedPoly = 0;
  let taggedDup = 0;

  for (const r of selected) {
    const existing = state.words.find(
      (w) => w.lang === lang && w.term.toLowerCase() === r.term.toLowerCase()
    );

    if (existing) {
      const sameSense = existing.senses.find(
        (s) => s.topic.toLowerCase() === r.topic.toLowerCase()
      );
      if (r.status === 'duplicate' && sameSense) {
        if (!sameSense.sourceIds.includes(sourceId)) {
          sameSense.sourceIds.push(sourceId);
        }
        taggedDup += 1;
      } else {
        existing.senses.push({
          id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pos: r.pos,
          topic: r.topic,
          subtopic: r.subtopic,
          meaning: r.meaning,
          nuance: r.nuance,
          collocations: r.collocations,
          examples: r.examples,
          sourceIds: [sourceId],
          box: 1,
          lastReviewed: Date.now(),
          nextReview: 0
        });
        mergedPoly += 1;
      }
    } else {
      state.words.unshift({
        id: `w-${lang}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        lang,
        term: r.term,
        phonetic: r.phonetic,
        extra: r.extra,
        dogEared: false,
        personalNote: '',
        senses: [
          {
            id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            pos: r.pos,
            topic: r.topic,
            subtopic: r.subtopic,
            meaning: r.meaning,
            nuance: r.nuance,
            collocations: r.collocations,
            examples: r.examples,
            sourceIds: [sourceId],
            box: 1,
            lastReviewed: Date.now(),
            nextReview: 0
          }
        ],
        related: r.related
      });
      addedNew += 1;
    }
  }

  saveState();
  return { addedNew, mergedPoly, taggedDup, sourceName: cleanSourceName };
}

export function exportBackupJSON() {
  return JSON.stringify(state, null, 2);
}

export function importBackupJSON(rawText) {
  const parsed = JSON.parse(rawText);
  if (!parsed || !Array.isArray(parsed.languages) || !Array.isArray(parsed.words)) {
    throw new Error('File JSON không đúng định dạng tủ Noteka.');
  }
  state = {
    settings: { ...createSeedState().settings, ...(parsed.settings || {}) },
    languages: parsed.languages,
    sources: Array.isArray(parsed.sources) ? parsed.sources : [],
    words: parsed.words
  };
  saveState();
  return state;
}

// ==========================================================================
// HELPERS NỘI BỘ
// ==========================================================================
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

function findWordByTerm(lang, term, excludeId = null) {
  const key = compareKey(term);
  return state.words.find(
    (w) => w.lang === lang && w.id !== excludeId && compareKey(w.term) === key
  ) || null;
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

// ==========================================================================
// THÊM / SỬA
// ==========================================================================
export function addManualEntry(payload = {}) {
  const lang = compareKey(payload.lang || state.settings.activeLang);
  const term = cleanText(payload.term);
  const meaning = cleanText(payload.meaning);
  const sourceId = cleanText(payload.sourceId);

  if (!state.languages.some((l) => l.code === lang)) throw new Error('Kệ ngôn ngữ không tồn tại.');
  if (!term) throw new Error('Từ vựng không được để trống.');
  if (!meaning) throw new Error('Nghĩa không được để trống.');
  if (sourceId && !state.sources.some((s) => s.id === sourceId && s.lang === lang)) {
    throw new Error('File nguồn không tồn tại trong kệ ngôn ngữ này.');
  }

  const sense = {
    id: createId('s'),
    pos: cleanText(payload.pos) || DEFAULT_POS,
    topic: cleanText(payload.topic) || DEFAULT_TOPIC,
    subtopic: cleanText(payload.subtopic),
    meaning,
    nuance: cleanText(payload.nuance),
    collocations: toList(payload.collocations),
    examples: toList(payload.examples, /\n+/),
    sourceIds: sourceId ? [sourceId] : [],
    box: 1,
    lastReviewed: Date.now(),
    nextReview: 0
  };

  const phonetic = cleanText(payload.phonetic);
  const extra = cleanText(payload.extra);
  const personalNote = cleanText(payload.personalNote);
  const related = toList(payload.related);
  const existing = findWordByTerm(lang, term);

  if (!existing) {
    const word = {
      id: createId(`w-${lang}`),
      lang,
      term,
      phonetic,
      extra,
      dogEared: false,
      personalNote,
      senses: [sense],
      related
    };
    state.words.unshift(word);
    saveState();
    return { mode: 'created', word, sense };
  }

  if (!existing.phonetic) existing.phonetic = phonetic;
  if (!existing.extra) existing.extra = extra;
  existing.related = mergeLists(existing.related, related);
  if (personalNote && !(existing.personalNote || '').includes(personalNote)) {
    existing.personalNote = [existing.personalNote, personalNote].filter(Boolean).join('\n');
  }

  // Trùng hệt (chủ đề + loại từ + nghĩa) thì bổ sung vào lớp nghĩa cũ, tránh sinh 2 thẻ giống nhau
  const twin = existing.senses.find(
    (s) =>
      compareKey(s.meaning) === compareKey(sense.meaning) &&
      compareKey(s.topic) === compareKey(sense.topic) &&
      compareKey(s.pos) === compareKey(sense.pos)
  );

  if (twin) {
    if (!twin.subtopic) twin.subtopic = sense.subtopic;
    if (!twin.nuance) twin.nuance = sense.nuance;
    twin.collocations = mergeLists(twin.collocations, sense.collocations);
    twin.examples = mergeLists(twin.examples, sense.examples);
    twin.sourceIds = mergeLists(twin.sourceIds, sense.sourceIds);
  } else {
    existing.senses.push(sense);
  }

  saveState();
  return { mode: 'merged', word: existing, sense: twin || sense };
}

export function updateWordMeta(wordId, { term, phonetic, extra, related, personalNote } = {}) {
  const word = getWordById(wordId);
  if (!word) return null;

  // Kiểm tra term trước khi sửa bất kỳ trường nào
  if (term !== undefined) {
    const nextTerm = cleanText(term);
    if (!nextTerm) throw new Error('Từ vựng không được để trống.');
    if (findWordByTerm(word.lang, nextTerm, word.id)) {
      throw new Error(`Từ "${nextTerm}" đã có trong kệ ngôn ngữ này.`);
    }
    word.term = nextTerm;
  }
  if (phonetic !== undefined) word.phonetic = cleanText(phonetic);
  if (extra !== undefined) word.extra = cleanText(extra);
  if (related !== undefined) word.related = toList(related);
  if (personalNote !== undefined) word.personalNote = cleanText(personalNote);

  saveState();
  return word;
}

export function updateSense(wordId, senseId, patch = {}) {
  const sense = getWordById(wordId)?.senses.find((s) => s.id === senseId);
  if (!sense) return null;

  if (patch.meaning !== undefined) {
    const meaning = cleanText(patch.meaning);
    if (!meaning) throw new Error('Nghĩa không được để trống.');
    sense.meaning = meaning;
  }
  if (patch.pos !== undefined) sense.pos = cleanText(patch.pos) || DEFAULT_POS;
  if (patch.topic !== undefined) sense.topic = cleanText(patch.topic) || DEFAULT_TOPIC;
  if (patch.subtopic !== undefined) sense.subtopic = cleanText(patch.subtopic);
  if (patch.nuance !== undefined) sense.nuance = cleanText(patch.nuance);
  if (patch.collocations !== undefined) sense.collocations = toList(patch.collocations);
  if (patch.examples !== undefined) sense.examples = toList(patch.examples, /\n+/);

  saveState();
  return sense;
}

export function renameTopic(lang, oldTopic, newTopic) {
  const oldKey = compareKey(oldTopic);
  const nextTopic = cleanText(newTopic);
  if (!nextTopic) throw new Error('Tên chủ đề mới không được để trống.');
  if (!oldKey) return 0;

  let changed = 0;
  for (const word of getWords(lang)) {
    for (const sense of word.senses) {
      if (compareKey(sense.topic || DEFAULT_TOPIC) === oldKey) {
        sense.topic = nextTopic;
        changed += 1;
      }
    }
  }
  if (changed) saveState();
  return changed;
}

// ==========================================================================
// XÓA AN TOÀN
// ==========================================================================
export function deleteSense(wordId, senseId) {
  const word = getWordById(wordId);
  if (!word || !word.senses.some((s) => s.id === senseId)) return null;

  word.senses = word.senses.filter((s) => s.id !== senseId);
  const wordDeleted = word.senses.length === 0;
  if (wordDeleted) state.words = state.words.filter((w) => w.id !== wordId);

  saveState();
  return { wordId, senseId, wordDeleted };
}

export function deleteWord(wordId) {
  if (!getWordById(wordId)) return false;
  state.words = state.words.filter((w) => w.id !== wordId);
  saveState();
  return true;
}

export function deleteSource(sourceId, removeExclusiveWords = false) {
  if (!state.sources.some((s) => s.id === sourceId)) return null;

  let untaggedSenses = 0;
  let removedSenses = 0;
  let removedWords = 0;

  state.words = state.words.filter((word) => {
    let removedHere = 0;
    word.senses = word.senses.filter((sense) => {
      if (!sense.sourceIds?.includes(sourceId)) return true;
      sense.sourceIds = sense.sourceIds.filter((id) => id !== sourceId);
      if (removeExclusiveWords && sense.sourceIds.length === 0) {
        removedHere += 1;
        return false;
      }
      untaggedSenses += 1;
      return true;
    });

    removedSenses += removedHere;
    if (removedHere && word.senses.length === 0) {
      removedWords += 1;
      return false;
    }
    return true;
  });
  state.sources = state.sources.filter((s) => s.id !== sourceId);

  saveState();
  return { untaggedSenses, removedSenses, removedWords };
}

export function deleteLanguage(langCode) {
  const code = compareKey(langCode);
  if (!state.languages.some((l) => l.code === code)) return null;
  if (state.languages.length <= 1) throw new Error('Phải giữ lại ít nhất 1 kệ ngôn ngữ.');

  const removedWords = getWords(code).length;
  const removedSources = getSources(code).length;

  state.languages = state.languages.filter((l) => l.code !== code);
  state.words = state.words.filter((w) => w.lang !== code);
  state.sources = state.sources.filter((s) => s.lang !== code);
  if (state.settings.activeLang === code) state.settings.activeLang = state.languages[0].code;

  saveState();
  return { activeLang: state.settings.activeLang, removedWords, removedSources };
}

// ==========================================================================
// THỐNG KÊ & TIẾN ĐỘ
// ==========================================================================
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
  const sense = getWordById(wordId)?.senses.find((s) => s.id === senseId);
  if (!sense) return null;

  sense.box = 1;
  sense.lastReviewed = Date.now();
  sense.nextReview = 0;

  saveState();
  return sense;
}
