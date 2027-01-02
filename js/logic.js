// js/logic.js — Core pure logic for NOTEKA v1.5 (Zero external dependencies)

export const DAILY_TARGET_CAP = 12;
export const DAILY_REWARD_WORD_CAP = 36;
export const BASE_REVIEW_COINS = 5;
export const CRIT_REVIEW_COINS = 10;
export const SESSION_BONUS_COINS = 20;
export const CRIT_RATE_PERCENT = 15;
export const DAY_RESET_HOUR = 4; // 04:00 AM local time

export const SRS_INTERVALS = [0, 1, 3, 7, 14]; // bậc 0 -> 4

/**
 * Khóa ngày học theo giờ địa phương, reset lúc 04:00 sáng.
 * TUYỆT ĐỐI không dùng toISOString() để tránh lệch múi giờ UTC.
 */
export function dayKey(now = new Date()) {
  const shifted = new Date(now.getTime() - DAY_RESET_HOUR * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}

/**
 * Kiểm tra khung giờ Cú Đêm: 23:00 - 03:59 giờ địa phương.
 */
export function isNightOwlHour(now = new Date()) {
  const h = now.getHours();
  return h >= 23 || h < DAY_RESET_HOUR;
}

function keyToUTC(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(key, n) {
  return new Date(keyToUTC(key) + n * 86400000).toISOString().slice(0, 10);
}

export function nextStreak(streak, lastActiveDay, today) {
  if (!lastActiveDay) return 1;
  const gap = Math.round((keyToUTC(today) - keyToUTC(lastActiveDay)) / 86400000);
  if (gap < 0) return streak; // bảo vệ nếu người dùng lùi giờ máy
  if (gap === 0) return Math.max(1, streak);
  return gap === 1 ? streak + 1 : 1;
}

/**
 * Hash FNV-1a cố định theo (uid | wordId | today):
 * Undo rồi bấm lại vẫn cho đúng kết quả Crit cũ, chống farm Crit x2.
 */
export function isCrit(seed) {
  let h = 2166136261;
  for (const ch of seed) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100 < CRIT_RATE_PERCENT;
}

/**
 * Chu kỳ SRS: 1 -> 3 -> 7 -> 14 ngày.
 * Chỉ lần chấm đầu tiên trong ngày học mới thay đổi lịch ôn.
 */
export function scheduleWord(word, remembered, today) {
  if (word.lastReviewedDate === today) return word;
  const currentLevel = Number(word.level) || 0;
  const nextLevel = remembered ? Math.min(currentLevel + 1, 4) : 1;
  return {
    ...word,
    level: nextLevel,
    lastReviewedDate: today,
    dueDate: addDays(today, SRS_INTERVALS[nextLevel]),
    updatedAt: Date.now(),
  };
}

/**
 * 4 trạng thái hiển thị rõ ràng (kèm nhãn chữ, không phụ thuộc mỗi màu sắc).
 */
export function statusOf(word, today) {
  if (!word.lastReviewedDate) return 'new';       // Mới toanh
  if (word.dueDate && word.dueDate <= today) return 'due'; // Sắp quên
  return (Number(word.level) || 0) >= 4 ? 'known' : 'learning'; // Đã thuộc / Đang học
}

export function computeDailyTarget(totalActiveWords) {
  return Math.min(DAILY_TARGET_CAP, Math.max(0, totalActiveWords));
}

/**
 * Chấm 1 thẻ từ vựng:
 * - Thưởng trung lập cho cả "Đã nhớ" và "Ôn lại sau" để giữ sạch dữ liệu SRS.
 * - Tối đa 36 từ có thưởng/ngày (đã sửa lỗi off-by-one <= 36).
 * - Trả về snapshot `undo` nguyên bản ghi word + stats để khôi phục 100%.
 */
export function applyReview({ word, stats }, remembered, today, uid, { totalActiveWords = 12, now = new Date() } = {}) {
  const undo = structuredClone({ word, stats });

  const daily = stats.daily && stats.daily.day === today
    ? structuredClone(stats.daily)
    : {
        day: today,
        ids: [],
        sessionBonus: false,
        target: computeDailyTarget(totalActiveWords),
      };

  if (daily.target == null) {
    daily.target = computeDailyTarget(totalActiveWords);
  }

  let coins = Number(stats.coins) || 0;
  let streak = Number(stats.streak) || 0;
  let lastActiveDay = stats.lastActiveDay || null;
  const nightOwlDays = Array.isArray(stats.nightOwlDays) ? [...stats.nightOwlDays] : [];

  let deltaCoins = 0;
  let crit = false;
  const alreadyCounted = daily.ids.includes(word.id);

  if (!alreadyCounted) {
    daily.ids.push(word.id);
    if (daily.ids.length <= DAILY_REWARD_WORD_CAP) {
      crit = isCrit(`${uid}|${word.id}|${today}`);
      deltaCoins = crit ? CRIT_REVIEW_COINS : BASE_REVIEW_COINS;
      coins += deltaCoins;
    }
    streak = nextStreak(streak, lastActiveDay, today);
    lastActiveDay = today;

    if (isNightOwlHour(now) && !nightOwlDays.includes(today)) {
      nightOwlDays.push(today);
    }
  }

  return {
    word: scheduleWord(word, remembered, today),
    stats: {
      ...stats,
      coins,
      streak,
      lastActiveDay,
      nightOwlDays,
      daily,
    },
    undo,
    reward: {
      coins: deltaCoins,
      isCrit: crit,
      alreadyCounted,
    },
  };
}

/**
 * Thưởng chốt phiên +20 Xu:
 * Chỉ nhận tối đa 1 lần/ngày và bắt buộc đủ 12 thẻ khác nhau trong phiên đã được chấm.
 */
export function claimSessionBonus(stats, sessionIds, today) {
  const daily = stats.daily;
  if (!daily || daily.day !== today || daily.sessionBonus) {
    return { stats, awarded: false, deltaCoins: 0 };
  }
  const uniqueScored = new Set(sessionIds.filter((id) => daily.ids.includes(id)));
  if (uniqueScored.size < DAILY_TARGET_CAP) {
    return { stats, awarded: false, deltaCoins: 0 };
  }
  return {
    stats: {
      ...stats,
      coins: (Number(stats.coins) || 0) + SESSION_BONUS_COINS,
      daily: { ...daily, sessionBonus: true },
    },
    awarded: true,
    deltaCoins: SESSION_BONUS_COINS,
  };
}

function shuffle(arr, rng = Math.random) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Trộn Feed chuẩn 6/4/2 (6 đến hạn / 4 mới & đang học / 2 đã thuộc) + Bù thác nước.
 * Đã vá lỗi: tách riêng nhóm vừa ôn trong hôm nay xuống cuối thác nước để khi bấm
 * "Xào thêm 12 từ" không bị bốc lại ngay thẻ vừa chấm 1 phút trước.
 */
export function buildFeed(words, today, { size = DAILY_TARGET_CAP, langId = null, rng = Math.random } = {}) {
  const active = words.filter((w) => {
    if (!w || w.deletedAt) return false;
    const cardLang = w.lang ?? w.langId;
    if (langId && langId !== 'all' && cardLang !== langId) return false;
    return true;
  });

  if (active.length === 0) return [];

  const targetSize = Math.min(size, active.length);
  const due = [];
  const brandNew = [];
  const learning = [];
  const known = [];
  const reviewedToday = [];

  for (const w of active) {
        const lvl = Number(w.level ?? w.box) || 0;
    if (w.lastReviewedDate === today) {
      reviewedToday.push(w);
    } else if (w.lastReviewedDate && w.dueDate && w.dueDate <= today) {
      due.push(w);
    } else if (!w.lastReviewedDate) {
      brandNew.push(w);
    } else if (lvl >= 4) {
      known.push(w);
    } else {
      learning.push(w);
    }
  }

  // Quá hạn lâu nhất lên trước
  due.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

  const freshPool = [...shuffle(brandNew, rng), ...shuffle(learning, rng)];
  const knownPool = shuffle(known, rng);
  const todayPool = shuffle(reviewedToday, rng);

  const dueQuota = Math.round(targetSize * 0.5);       // 6 khi size = 12
  const freshQuota = Math.round(targetSize * (1 / 3)); // 4 khi size = 12
  const knownQuota = Math.max(0, targetSize - dueQuota - freshQuota); // 2 khi size = 12

  const picked = [
    ...due.splice(0, dueQuota),
    ...freshPool.splice(0, freshQuota),
    ...knownPool.splice(0, knownQuota),
  ];

  // Bù thác nước: ưu tiên từ chưa ôn hôm nay trước, chỉ dùng từ đã ôn hôm nay làm phương án cuối
  if (picked.length < targetSize) {
    const fallback = [...due, ...freshPool, ...knownPool, ...todayPool];
    const seen = new Set(picked.map((w) => w.id));
    for (const w of fallback) {
      if (picked.length >= targetSize) break;
      if (!seen.has(w.id)) {
        picked.push(w);
        seen.add(w.id);
      }
    }
  }

  return shuffle(picked, rng);
}

/**
 * Máy trạng thái cử chỉ thẻ Vocab Post:
 * ĐÓNG -> VỪA MỞ (450ms guard) -> ĐÃ MỞ (nhận double-tap) -> ĐÃ CHẤM (chỉ nảy tim nhẹ, không đè Undo).
 * Trả về hàm cleanup để gỡ listener khi re-render.
 */
export function attachCardGestures(
  card,
  { reveal, remember, onAlreadyScored, isScored = () => false, now = () => performance.now(), initiallyRevealed = false }
) {
  const GUARD_MS = 450;
  const DOUBLE_TAP_WINDOW_MS = 300;
  const TAP_SLOP_PX = 24;
  const SCROLL_SLOP_PX = 10;

  let revealedAt = initiallyRevealed ? 0 : null;
  let lastTap = null;
  let pointerDownPos = null;

  const openCard = (t) => {
    revealedAt = t;
    lastTap = null;
    reveal();
  };

  const onPointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  const onPointerCancel = () => {
    pointerDownPos = null;
  };

  const onPointerUp = (e) => {
    if (!pointerDownPos) return;
    const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    pointerDownPos = null;

    if (moved > SCROLL_SLOP_PX) return; // đang cuộn Feed, không tính là chạm
    if (e.target.closest('button:not([data-reveal]), a, input, textarea, [data-no-doubletap]')) {
      return;
    }

    const t = now();
    if (revealedAt === null) {
      if (e.target.closest('[data-reveal]')) openCard(t);
      return;
    }

    if (t - revealedAt < GUARD_MS) return; // chặn double-tap xuyên lớp mờ

    if (
      lastTap &&
      t - lastTap.t < DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < TAP_SLOP_PX
    ) {
      lastTap = null;
      if (isScored()) {
        onAlreadyScored?.(e.clientX, e.clientY);
      } else {
        remember(e.clientX, e.clientY);
      }
    } else {
      lastTap = { t, x: e.clientX, y: e.clientY };
    }
  };

  // Hỗ trợ bàn phím / VoiceOver (e.detail === 0)
  const onClick = (e) => {
    if (e.detail === 0 && revealedAt === null && e.target.closest('[data-reveal]')) {
      openCard(now());
    }
  };

  card.addEventListener('pointerdown', onPointerDown);
  card.addEventListener('pointercancel', onPointerCancel);
  card.addEventListener('pointerup', onPointerUp);
  card.addEventListener('click', onClick);

  return () => {
    card.removeEventListener('pointerdown', onPointerDown);
    card.removeEventListener('pointercancel', onPointerCancel);
    card.removeEventListener('pointerup', onPointerUp);
    card.removeEventListener('click', onClick);
  };
}
