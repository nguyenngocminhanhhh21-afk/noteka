// ==========================================================================
// NOTEKA — Catalog RPG (dữ liệu tĩnh: bậc đồ, cún, quái, hằng số game)
// Không đọc/ghi state, không đụng DOM.
// ==========================================================================

// ---------- Hằng số game ----------
export const OUTFIT_TIERS = Object.freeze(['common', 'rare', 'epic', 'legendary']);
export const SHARD_COST = Object.freeze({ rare: 2, epic: 4, legendary: 8 });
export const STREAK_BONE_INTERVAL = 7;
export const MAX_STREAK_BONES = 2;
export const PLUSHIE_UNLOCK_KILLS = 2;
export const BOSS_WEEKLY_MIN_REVIEWS = 10;
export const PITY_LIMITS = Object.freeze({ epic: 3, leg: 4 });

// ---------- Bậc màu & hiệu ứng trang phục ----------
export const TIER_CONFIG = Object.freeze({
  common: Object.freeze({
    id: 'common',
    label: 'Thường',
    color: '#4A90E2',
    damageColor: '#4A90E2',
    effect: 'Hiệu ứng cơ bản, sát thương chuẩn.',
    damageMultiplier: 1,
    firstMissShield: false,
    inkBonusPct: 0,
    aura: null,
    critLines: Object.freeze([])
  }),
  rare: Object.freeze({
    id: 'rare',
    label: 'Hiếm',
    color: '#9B59B6',
    damageColor: '#9B59B6',
    effect: 'Tia sáng tím. Khiên đỡ câu sai đầu tiên, không mất combo.',
    damageMultiplier: 1,
    firstMissShield: true,
    inkBonusPct: 0,
    aura: 'violet-spark',
    critLines: Object.freeze([])
  }),
  epic: Object.freeze({
    id: 'epic',
    label: 'Sử thi',
    color: '#F1C40F',
    damageColor: '#F1C40F',
    effect: 'Sát thương vàng. Cộng thêm 15% tiến độ bình mực ngày.',
    damageMultiplier: 1,
    firstMissShield: false,
    inkBonusPct: 15,
    aura: 'gold-hit',
    critLines: Object.freeze([])
  }),
  legendary: Object.freeze({
    id: 'legendary',
    label: 'Huyền thoại',
    color: '#E74C3C',
    damageColor: '#E74C3C',
    effect: 'Hào quang và cánh bay, có câu thoại Crit riêng.',
    damageMultiplier: 1,
    firstMissShield: false,
    inkBonusPct: 0,
    aura: 'crimson-wings',
    critLines: Object.freeze([
      'Gâu! Từ này em thuộc làu làu rồi!',
      'Crit! Ngữ pháp còn phải gọi em bằng sếp!',
      'Một phát là nhớ, hai phát là thành người bản xứ!',
      'Phát âm chuẩn đến mức quái xin lại file nghe!',
      'Quái ơi, chia động từ đi rồi hãy đánh!',
      'Flashcard lật một cái, địch lật luôn cả người!',
      'Não đang full mực, viết tới đâu nổ tới đó!',
      'Sorry, ごめん, 미안, pardon… nhưng em đánh đau đấy!'
    ])
  })
});

// ---------- 31 giống cún, mỗi giống đủ 4 bộ outfit ----------
function dog(id, name, tier, bio, [common, rare, epic, legendary], starter = false) {
  return Object.freeze({
    id, name, tier, starter, bio,
    outfitLabels: Object.freeze({ common, rare, epic, legendary })
  });
}

export const DOGS = Object.freeze([
  // Common (10)
  dog('chihuahua', 'Chihuahua', 'common', 'Người bé xíu, giọng đọc từ vựng to nhất xóm.',
    ['Áo thun tí hon', 'Ninja bóng đêm', 'Vua sa mạc', 'Thần sấm mini']),
  dog('dachshund', 'Dachshund', 'common', 'Lưng dài nên chứa được thêm mấy trăm từ.',
    ['Áo len sọc', 'Thám tử xúc xích', 'Phi hành gia', 'Rồng dài muôn dặm']),
  dog('pug', 'Pug', 'common', 'Mặt nhăn vì đang cố nhớ bất quy tắc.',
    ['Yếm học sinh', 'Đầu bếp nhí', 'Hoàng đế bánh bao', 'Phật tổ thiền từ'], true),
  dog('beagle', 'Beagle', 'common', 'Đánh hơi được cả từ mới trốn trong chú thích.',
    ['Khăn quàng đỏ', 'Trinh sát rừng', 'Thuyền trưởng', 'Thợ săn huyền thoại'], true),
  dog('poodle', 'Poodle', 'common', 'Nói tiếng Pháp bằng cả bộ lông.',
    ['Nơ hồng', 'Họa sĩ Paris', 'Vũ công ballet', 'Nữ hoàng Versailles'], true),
  dog('maltese', 'Maltese', 'common', 'Trắng như trang vở chưa ghi chữ nào.',
    ['Kẹp tóc dâu', 'Y tá mây', 'Công chúa tuyết', 'Thiên thần ánh trăng']),
  dog('french-bulldog', 'French Bulldog', 'common', 'Tai dơi, nghe listening không sót âm nào.',
    ['Hoodie xám', 'Rapper đường phố', 'DJ neon', 'Dơi đêm tối thượng']),
  dog('bulldog', 'Bulldog', 'common', 'Chậm mà chắc, đã nhớ là khỏi quên.',
    ['Vòng cổ đinh', 'Võ sĩ sumo', 'Cảnh sát trưởng', 'Titan thép']),
  dog('boxer', 'Boxer', 'common', 'Đấm vỡ nỗi sợ nói tiếng Anh.',
    ['Băng đô tập gym', 'Găng đỏ', 'Nhà vô địch đai vàng', 'Chiến thần võ đài']),
  dog('boston-terrier', 'Boston Terrier', 'common', 'Lúc nào cũng mặc vest sẵn đi phỏng vấn.',
    ['Nơ cổ đen', 'Ảo thuật gia', 'Quý ông Gatsby', 'Bá tước ánh sao']),
  // Rare (8)
  dog('bichon-frise', 'Bichon Frise', 'rare', 'Cục bông biết đọc phiên âm.',
    ['Áo kẹo bông', 'Thợ làm bánh', 'Tiên mây', 'Phượng hoàng trắng']),
  dog('yorkshire', 'Yorkshire Terrier', 'rare', 'Tóc mái đẹp, trí nhớ còn đẹp hơn.',
    ['Nơ tím', 'Idol trường học', 'Phù thủy pha lê', 'Nữ thần tinh tú']),
  dog('schnauzer', 'Schnauzer', 'rare', 'Râu dài như giáo sư ngôn ngữ học.',
    ['Kính tròn', 'Giáo sư thư viện', 'Pháp sư cổ ngữ', 'Hiền triết vạn quyển']),
  dog('havanese', 'Havanese', 'rare', 'Học từ vựng theo điệu salsa.',
    ['Sơ mi hoa', 'Vũ công salsa', 'Nhạc trưởng lễ hội', 'Thần điệu nhảy']),
  dog('west-highland-terrier', 'West Highland Terrier', 'rare', 'Gan lì, sai thì làm lại ngay.',
    ['Khăn kẻ caro', 'Nhạc công kèn túi', 'Kỵ sĩ cao nguyên', 'Lãnh chúa băng giá']),
  dog('vizsla', 'Vizsla', 'rare', 'Chạy đua với lịch ôn Leitner.',
    ['Áo gió cam', 'Vận động viên marathon', 'Sứ giả hỏa tốc', 'Hỏa thần phi nước đại']),
  dog('whippet', 'Whippet', 'rare', 'Lật thẻ nhanh hơn chớp mắt.',
    ['Áo ôm thể thao', 'Tay đua xe đạp', 'Kiếm khách gió', 'Tia chớp vĩnh cửu']),
  dog('dalmatian', 'Dalmatian', 'rare', 'Mỗi đốm là một từ đã thuộc.',
    ['Vòng cổ đỏ', 'Lính cứu hỏa', 'Kỵ binh hoàng gia', 'Chúa tể đốm sao']),
  // Epic (7)
  dog('corgi', 'Corgi', 'epic', 'Chân ngắn, mông tròn, chí lớn.',
    ['Khăn yếm xanh', 'Bưu tá chăm chỉ', 'Hoàng tử bánh mì', 'Chiến thần cánh đỏ']),
  dog('shiba-inu', 'Shiba Inu', 'epic', 'Cười khẩy mỗi khi bạn quên kanji.',
    ['Khăn furoshiki', 'Ninja lá phong', 'Samurai vàng', 'Đại tướng Mặt Trời']),
  dog('pomeranian', 'Pomeranian', 'epic', 'Quả bông năng lượng, ôn bài không biết mệt.',
    ['Áo cam ấm', 'Cổ động viên', 'Tiểu thư hoàng kim', 'Thái dương thần khuyển']),
  dog('border-collie', 'Border Collie', 'epic', 'Lùa từ vựng vào đúng chủ đề.',
    ['Khăn chăn cừu', 'Nhà khoa học', 'Chỉ huy chiến thuật', 'Đại trí giả ngân hà']),
  dog('chow-chow', 'Chow Chow', 'epic', 'Lưỡi xanh, phát âm chuẩn Hán Việt.',
    ['Áo bông đỏ', 'Tiểu nhị trà quán', 'Trạng nguyên áo gấm', 'Long vương bờm lửa']),
  dog('belgian-malinois', 'Belgian Malinois', 'epic', 'Kỷ luật thép, không bỏ buổi ôn nào.',
    ['Dây đeo huấn luyện', 'Đặc nhiệm K9', 'Cận vệ giáp vàng', 'Chiến binh huyết nguyệt']),
  dog('rottweiler', 'Rottweiler', 'epic', 'Canh cửa trí nhớ, từ nào vào là ở lại.',
    ['Vòng cổ da', 'Bảo vệ ca đêm', 'Đấu sĩ La Mã', 'Hộ pháp địa ngục đỏ']),
  // Legendary (6)
  dog('samoyed', 'Samoyed', 'legendary', 'Nụ cười làm tan cả đề thi khó.',
    ['Khăn len trắng', 'Người trượt tuyết', 'Nữ vương cực quang', 'Thiên sứ sáu cánh']),
  dog('doberman', 'Doberman', 'legendary', 'Tai dựng nghe được cả âm câm.',
    ['Cà vạt đen', 'Mật vụ', 'Kỵ sĩ hắc kim', 'Quỷ vương cánh lửa']),
  dog('great-dane', 'Great Dane', 'legendary', 'Cao đến mức nhìn thấy đáp án từ trên xuống.',
    ['Áo choàng tắm', 'Cầu thủ bóng rổ', 'Người khổng lồ giáp đồng', 'Thần núi bất diệt']),
  dog('german-shepherd', 'German Shepherd', 'legendary', 'Đội trưởng đội cứu hộ từ sắp quên.',
    ['Áo phản quang', 'Thám tử trưởng', 'Đại úy cơ giáp', 'Thống soái hỏa dực']),
  dog('bernese-mountain', 'Bernese Mountain Dog', 'legendary', 'Cái ôm ấm nhất sau một bài kiểm tra.',
    ['Khăn leo núi', 'Kiểm lâm', 'Druid rừng già', 'Sơn thần cánh ngọc']),
  dog('saint-bernard', 'Saint Bernard', 'legendary', 'Mang thùng mực cứu hộ cho người lười ôn.',
    ['Thùng gỗ nhỏ', 'Bác sĩ núi tuyết', 'Thánh kỵ sĩ', 'Đại thiên sứ cứu rỗi'])
]);

// ---------- 6 giống cún quà mốc chuỗi ngày (chỉ có 1 ngoại hình) ----------
export const STREAK_DOGS = Object.freeze([
  Object.freeze({ id: 'papillon', name: 'Papillon', days: 3, bio: 'Tai bướm vẫy chào 3 ngày đầu tiên.' }),
  Object.freeze({ id: 'aussie', name: 'Australian Shepherd', days: 7, bio: 'Lùa đủ một tuần không sót ngày nào.' }),
  Object.freeze({ id: 'golden-retriever', name: 'Golden Retriever', days: 14, bio: 'Tha về cho bạn hai tuần kiên trì.' }),
  Object.freeze({ id: 'labrador', name: 'Labrador', days: 30, bio: 'Bạn đồng hành tròn một tháng.' }),
  Object.freeze({ id: 'husky', name: 'Husky', days: 60, bio: 'Hú vang mừng 60 ngày, hàng xóm đều biết.' }),
  Object.freeze({ id: 'pointer', name: 'Pointer', days: 100, bio: 'Chỉ thẳng tới huyền thoại 100 ngày.' })
]);

// ---------- 44 quái vật ----------
function monster(round, id, name, hp, atk) {
  return Object.freeze({ id, name, round, hp, atk, spriteKey: id });
}
const mob = (id, name, hp, atk) => monster(1, id, name, hp, atk);
const boss = (id, name, hp, atk) => monster(2, id, name, hp, atk);

export const MONSTERS = Object.freeze([
  // Hiệp 1: 22 quái thường
  mob('green-snail', 'Ốc sên xanh', 30, 3),
  mob('red-snail', 'Ốc sên đỏ', 34, 4),
  mob('orange-mushroom', 'Nấm cam', 38, 4),
  mob('green-slime', 'Slime xanh', 40, 4),
  mob('purple-octopus', 'Bạch tuộc tím', 44, 5),
  mob('piglet', 'Heo con', 46, 5),
  mob('ribbon-pig', 'Heo nơ', 50, 5),
  mob('iron-pig', 'Heo giáp sắt', 62, 6),
  mob('old-stump', 'Gốc cây già', 66, 6),
  mob('blue-slime', 'Slime xanh dương', 56, 6),
  mob('spiked-snail', 'Ốc sên gai', 58, 7),
  mob('green-mushroom', 'Nấm xanh', 60, 7),
  mob('ice-mushroom', 'Nấm băng', 64, 7),
  mob('honey-bee', 'Ong mật', 52, 8),
  mob('pink-butterfly', 'Bướm hồng', 54, 7),
  mob('blue-cap-mushroom', 'Nấm mũ xanh', 68, 7),
  mob('snow-fox-cub', 'Cáo tuyết nhỏ', 72, 8),
  mob('gray-boar', 'Lợn rừng xám', 78, 8),
  mob('fire-boar', 'Lợn rừng lửa', 82, 9),
  mob('armored-boar', 'Lợn rừng giáp', 96, 9),
  mob('green-snake', 'Rắn xanh', 74, 10),
  mob('white-ghost', 'Bóng ma trắng', 90, 10),
  // Hiệp 2: 22 boss cuối
  boss('witch-mushroom', 'Nấm phù thủy', 150, 11),
  boss('black-imp', 'Tiểu Quỷ đen', 165, 12),
  boss('purple-slime', 'Slime tím', 180, 12),
  boss('fire-fox', 'Cáo lửa', 195, 14),
  boss('yellow-fox', 'Cáo vàng', 205, 14),
  boss('purple-fox', 'Cáo tím', 220, 15),
  boss('pink-witch-ghost', 'Ma phù thủy hồng', 235, 16),
  boss('moon-witch-ghost', 'Ma phù thủy trăng', 250, 17),
  boss('brown-teddy', 'Gấu bông nâu', 270, 16),
  boss('pink-teddy', 'Gấu bông hồng', 280, 17),
  boss('panda-plush', 'Gấu trúc bông', 300, 18),
  boss('toy-duck-squad', 'Đàn vịt đồ chơi', 290, 19),
  boss('purple-clown-ghost', 'Ma hề tím', 320, 20),
  boss('white-mecha-mouse', 'Chuột máy trắng', 335, 21),
  boss('black-mecha-mouse', 'Chuột máy đen', 355, 22),
  boss('purple-puppet', 'Rối tím', 370, 22),
  boss('pink-puppet', 'Rối hồng', 385, 23),
  boss('baby-yeti', 'Tuyết quái con', 400, 23),
  boss('giant-yeti', 'Yeti khổng lồ', 520, 28),
  boss('penguin', 'Chim cánh cụt', 430, 24),
  boss('king-penguin', 'Vua Chim Cánh Cụt', 600, 30),
  boss('ice-seal', 'Hải cẩu băng', 480, 26)
]);

// ---------- Helper ----------
const DOG_MAP = new Map([...DOGS, ...STREAK_DOGS].map((d) => [d.id, d]));
const MONSTER_MAP = new Map(MONSTERS.map((m) => [m.id, m]));

// Tìm cả DOGS lẫn STREAK_DOGS (STREAK_DOGS không có outfitLabels/tier)
export function getDogById(id) {
  return DOG_MAP.get(id) || null;
}

export function getDogsByTier(tier) {
  return DOGS.filter((d) => d.tier === tier);
}

export function getStarterDogs() {
  return DOGS.filter((d) => d.starter);
}

export function getMonsterById(id) {
  return MONSTER_MAP.get(id) || null;
}

export function getMonstersByRound(round) {
  return MONSTERS.filter((m) => m.round === Number(round));
}

export function getTierEffect(tier) {
  return TIER_CONFIG[tier] || TIER_CONFIG.common;
}

// ==========================================================================
// NOTEKA v1.5 — Cửa hàng 2.500 Xu (Khung Pro5 + Đồ trang trí Pet) & Pixel Fallback
// ==========================================================================
export const FRAME_CATALOG = Object.freeze([
  { id: 'default-1', name: 'Khung Giấy Pastel', tier: 'free', price: 0, desc: 'Viền sổ tay bo mềm mặc định.', colors: ['#C2286B', '#FFE0EE'] },
  { id: 'default-2', name: 'Khung Chấm Pixel', tier: 'free', price: 0, desc: 'Viền pixel chấm vuông cổ điển.', colors: ['#3A1D2E', '#F3B67A'] },
  { id: 'frame-mint', name: 'Khung Trà Matcha', tier: 'common', price: 250, desc: 'Viền lá trà xanh dịu mắt kiểu góc học cozy.', colors: ['#4F6F2E', '#D8F3E7'] },
  { id: 'frame-star', name: 'Khung Sao Đêm', tier: 'common', price: 250, desc: 'Bốn góc điểm sao vàng trên nền tím đêm.', colors: ['#65509F', '#FFD23F'] },
  { id: 'frame-crown', name: 'Khung Vương Miện', tier: 'rare', price: 700, desc: 'Khung vàng hoàng kim dành cho dân cày chuỗi.', colors: ['#D99B00', '#FFF3B0'] },
  { id: 'frame-arcade', name: 'Khung Arcade Động', tier: 'animated', price: 800, desc: 'Viền neon chạy nhịp retro, nổi bật trên Hóa đơn.', colors: ['#FFD23F', '#FF5CA8'] }
]);

export const DECOR_CATALOG = Object.freeze([
  { id: 'decor-plant', name: 'Chậu Xương Rồng', price: 150, desc: 'Chậu cây pixel xanh mướt đặt góc sân Pet.' },
  { id: 'decor-matcha', name: 'Ly Matcha Đá', price: 150, desc: 'Tiếp năng lượng cho cả chủ lẫn Pet lúc lướt từ.' },
  { id: 'decor-lamp', name: 'Đèn Bàn Ấm', price: 200, desc: 'Ánh đèn vàng cho những phiên ôn bài cú đêm.' }
]);
// Tổng cửa hàng: 150 + 250 + 150 + 250 + 200 + 700 + 800 = 2.500 Xu

export function getFrameMeta(frameId) {
  return FRAME_CATALOG.find((f) => f.id === frameId) || FRAME_CATALOG[0];
}

export function getDecorMeta(decorId) {
  return DECOR_CATALOG.find((d) => d.id === decorId) || null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function makePixelSvg(size = 16, displayPx = 48, extraClass = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('width', String(displayPx));
  svg.setAttribute('height', String(displayPx));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `pixel-sprite ${extraClass}`.trim());
  return svg;
}

function addPixelRect(svg, x, y, w, h, fill) {
  const r = document.createElementNS(SVG_NS, 'rect');
  r.setAttribute('x', String(x));
  r.setAttribute('y', String(y));
  r.setAttribute('width', String(w));
  r.setAttribute('height', String(h));
  r.setAttribute('fill', fill);
  svg.appendChild(r);
}

export function createPetStageSvg(mood = 'sleep', displayPx = 64) {
  const svg = makePixelSvg(16, displayPx, `pet-stage-svg is-${mood}`);
  const p = (x, y, w, h, fill) => addPixelRect(svg, x, y, w, h, fill);

  p(3, 14, 10, 1, 'rgba(0,0,0,0.16)');
  p(12, 8, 2, 2, '#D98A4E');
  p(3, 2, 2, 3, '#D98A4E');
  p(10, 2, 2, 3, '#D98A4E');
  p(4, 4, 7, 7, '#F3B67A');
  p(5, 7, 5, 4, '#FFF3DF');
  p(4, 11, 2, 3, '#D98A4E');
  p(9, 11, 2, 3, '#D98A4E');
  p(7, 8, 1, 1, '#3A1D2E');

  if (mood === 'sleep') {
    p(5, 6, 2, 1, '#3A1D2E');
    p(9, 6, 2, 1, '#3A1D2E');
    p(12, 1, 3, 1, '#7A5268');
    p(13, 2, 1, 1, '#7A5268');
    p(12, 3, 3, 1, '#7A5268');
  } else if (mood === 'party') {
    p(5, 6, 1, 1, '#3A1D2E');
    p(6, 5, 1, 1, '#3A1D2E');
    p(9, 5, 1, 1, '#3A1D2E');
    p(10, 6, 1, 1, '#3A1D2E');
    p(6, 9, 3, 1, '#C2286B');
    p(1, 2, 1, 1, '#FFD23F');
    p(14, 1, 1, 1, '#FFD23F');
    p(14, 5, 1, 1, '#FF5CA8');
    p(1, 7, 1, 1, '#5CE6A0');
  } else {
    p(5, 6, 1, 2, '#3A1D2E');
    p(9, 6, 1, 2, '#3A1D2E');
    p(6, 9, 3, 1, '#C2286B');
  }
  return svg;
}

export function createDecorSvg(decorId, displayPx = 32) {
  const svg = makePixelSvg(16, displayPx, `decor-svg decor-${decorId}`);
  const p = (x, y, w, h, fill) => addPixelRect(svg, x, y, w, h, fill);

  if (decorId === 'decor-plant') {
    p(5, 11, 6, 4, '#C97B53');
    p(4, 10, 8, 1, '#E0976E');
    p(7, 4, 2, 6, '#4F8F46');
    p(5, 6, 2, 2, '#4F8F46');
    p(9, 5, 2, 2, '#4F8F46');
    p(7, 3, 2, 1, '#FF7EB6');
  } else if (decorId === 'decor-matcha') {
    p(9, 1, 1, 4, '#3A1D2E');
    p(5, 5, 6, 1, '#D8E8F2');
    p(5, 6, 6, 8, '#FFFDF5');
    p(5, 8, 6, 6, '#6FA34B');
    p(6, 7, 2, 2, '#CFE8F7');
  } else if (decorId === 'decor-lamp') {
    p(5, 13, 6, 2, '#5C4B6E');
    p(7, 8, 2, 5, '#7A688E');
    p(4, 3, 8, 5, '#FFD23F');
    p(5, 4, 6, 3, '#FFF6B8');
  }
  return svg;
}

export function drawPetOnCanvas(ctx, mood, x, y, scale = 3) {
  const prevSmooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  const r = (px, py, pw, ph, fill) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x + px * scale, y + py * scale, pw * scale, ph * scale);
  };
  r(12, 8, 2, 2, '#D98A4E');
  r(3, 2, 2, 3, '#D98A4E');
  r(10, 2, 2, 3, '#D98A4E');
  r(4, 4, 7, 7, '#F3B67A');
  r(5, 7, 5, 4, '#FFF3DF');
  r(4, 11, 2, 3, '#D98A4E');
  r(9, 11, 2, 3, '#D98A4E');
  r(7, 8, 1, 1, '#3A1D2E');

  if (mood === 'sleep') {
    r(5, 6, 2, 1, '#3A1D2E');
    r(9, 6, 2, 1, '#3A1D2E');
    r(12, 1, 3, 1, '#7A5268');
    r(13, 2, 1, 1, '#7A5268');
    r(12, 3, 3, 1, '#7A5268');
  } else if (mood === 'party') {
    r(5, 6, 1, 1, '#3A1D2E');
    r(6, 5, 1, 1, '#3A1D2E');
    r(9, 5, 1, 1, '#3A1D2E');
    r(10, 6, 1, 1, '#3A1D2E');
    r(6, 9, 3, 1, '#C2286B');
    r(1, 2, 1, 1, '#FFD23F');
    r(14, 1, 1, 1, '#FFD23F');
    r(14, 5, 1, 1, '#FF5CA8');
  } else {
    r(5, 6, 1, 2, '#3A1D2E');
    r(9, 6, 1, 2, '#3A1D2E');
    r(6, 9, 3, 1, '#C2286B');
  }
  ctx.imageSmoothingEnabled = prevSmooth;
}
