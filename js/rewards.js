// ==========================================================================
// NOTEKA — Reward Engine (rương, pity, outfit, chuỗi ngày, bestiary, boss)
// Đọc/ghi qua getState()/saveState() của store.js. Không đụng DOM.
// ==========================================================================
import { getState, saveState } from './store.js';
import { dayKey as studyDayKey, addDays } from './logic.js';
import {
  OUTFIT_TIERS, SHARD_COST, STREAK_BONE_INTERVAL, MAX_STREAK_BONES,
  PLUSHIE_UNLOCK_KILLS, BOSS_WEEKLY_MIN_REVIEWS, PITY_LIMITS, STREAK_DOGS,
  getDogById, getDogsByTier, getMonsterById
} from './catalog.js';

const STUBBORN_MIN_WRONG = 3;
const STUBBORN_HITS_NEEDED = 2;

const CHEST_ODDS = Object.freeze({
  legendary: { chance: 0.25, high: 'legendary', low: 'epic', pityKey: 'leg', bonusShards: 1 },
  epic: { chance: 0.35, high: 'epic', low: 'rare', pityKey: 'epic', bonusShards: 0 },
  rare: { chance: 0.20, high: 'epic', low: 'rare', pityKey: null, bonusShards: 0 },
  common: { chance: 0.25, high: 'rare', low: 'common', pityKey: null, bonusShards: 0 }
});

// ---------- Tiện ích ----------
// Ngày học reset lúc 04:00 giờ địa phương, đồng bộ 100% với store.js & logic.js
function dayKey(ts = Date.now(), offsetDays = 0) {
  const base = studyDayKey(new Date(ts));
  return offsetDays ? addDays(base, offsetDays) : base;
}

// Tuần lịch bắt đầu từ Thứ Hai (theo mốc 04:00 sáng)
function weekStartKey(now = Date.now()) {
  const shifted = new Date(now - 4 * 3600 * 1000);
  return dayKey(now, -((shifted.getDay() + 6) % 7));
}

// Ngày đầu tiên của chuỗi, dùng để phân biệt chuỗi cũ / chuỗi mới
function streakStartKey(lastActiveDate, length) {
  if (!lastActiveDate || length < 1) return 'none';
  return addDays(lastActiveDate, -(length - 1));
}

function emit(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

// Luôn lấy state mới (import/reset sẽ thay object) và bổ sung trường còn thiếu
function context() {
  const state = getState();
  const c = (state.collection ||= {});
  c.dogs ||= ['corgi'];
  c.outfits ||= {};
  c.shards ??= 0;
  c.wishlistDogId ??= null;
  c.pity ||= {};
  c.pity.epic ??= 0;
  c.pity.leg ??= 0;
  c.bestiary ||= {};
  c.stubbornProgress ||= {};
  c.streakSnapshot ??= null;
  c.boneStreakStart ??= null;
  c.lastBoneMilestone ??= 0;
  c.lastRewardedWeek ??= null;
  state.activePartner ||= { dogId: 'corgi', outfitTier: 'common', accessoryId: null };
  state.streak.streakBones ??= 0;
  return { state, c };
}

// Sở hữu giống nào thì mặc định có bộ common của giống đó
function ownedOutfits(c, dogId) {
  if (!c.dogs.includes(dogId)) return [];
  const saved = c.outfits[dogId] || [];
  return OUTFIT_TIERS.filter((tier) => tier === 'common' || saved.includes(tier));
}

const isComplete = (c, dogId) => ownedOutfits(c, dogId).length === OUTFIT_TIERS.length;

export function getOwnedOutfits(dogId) {
  return ownedOutfits(context().c, dogId);
}

// ---------- Rương ----------
// Xét từ trên xuống, khớp nhánh nào dừng ở đó
export function evaluateChest(oldCorrect, newCorrect) {
  const oldScore = Number(oldCorrect) || 0;
  const newScore = Number(newCorrect) || 0;
  let chestTier = null;
  if (oldScore === 10 && newScore === 10) chestTier = 'legendary';
  else if (oldScore >= 8 && newScore >= 4) chestTier = 'epic';
  else if (oldScore === 10) chestTier = 'rare';
  else if (oldScore >= 7 && newScore >= 8) chestTier = 'rare';
  else if (oldScore >= 7) chestTier = 'common';
  return { chestTier, retryAllowed: chestTier === null };
}

// Giống mới → bộ common; đã có → mở bậc kế tiếp; đủ 4 bộ → 1 Mảnh Vương Miện
function grantDog(c, dogId) {
  if (!c.dogs.includes(dogId)) {
    c.dogs.push(dogId);
    c.outfits[dogId] = ['common'];
    return { kind: 'new_dog', outfitTier: 'common' };
  }
  const owned = ownedOutfits(c, dogId);
  const next = OUTFIT_TIERS.find((tier) => !owned.includes(tier));
  if (next) {
    c.outfits[dogId] = [...owned, next];
    return { kind: 'new_outfit', outfitTier: next };
  }
  c.shards += 1;
  return { kind: 'shard', outfitTier: null };
}

export function rollChestReward(chestTier, { rng = Math.random, oldScore = 0, newScore = 0 } = {}) {
  const table = CHEST_ODDS[chestTier];
  if (!table) return { ok: false, reason: 'NO_CHEST' };
  const { c } = context();

  let pityTriggered = false;
  if (table.pityKey) {
    c.pity[table.pityKey] += 1;
    pityTriggered = c.pity[table.pityKey] >= PITY_LIMITS[table.pityKey];
  }
  const rewardTier = pityTriggered || rng() < table.chance ? table.high : table.low;
  if (rewardTier === 'epic') c.pity.epic = 0;
  if (rewardTier === 'legendary') c.pity.leg = 0;

  const wish = getDogById(c.wishlistDogId);
  const wishlistHit = pityTriggered && wish?.tier === rewardTier && !isComplete(c, wish.id);
  const pool = getDogsByTier(rewardTier);
  const dog = wishlistHit ? wish : pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];

  const shardsBefore = c.shards;
  const grant = grantDog(c, dog.id);
  c.shards += table.bonusShards;
  const saved = saveState();
  emit('boss:finished', { oldScore, newScore, chestTier });

  return {
    ok: true,
    chestTier,
    rewardTier,
    dogId: dog.id,
    dogName: dog.name,
    ...grant,
    shardsGained: c.shards - shardsBefore,
    shards: c.shards,
    pityTriggered,
    wishlistHit,
    pity: { ...c.pity },
    saved
  };
}

export function buyOutfitWithShards(dogId, tier) {
  if (!getDogById(dogId)?.outfitLabels) return { ok: false, reason: 'NO_OUTFITS' };
  const cost = SHARD_COST[tier];
  if (!cost) return { ok: false, reason: 'BAD_TIER' };

  const { c } = context();
  if (!c.dogs.includes(dogId)) return { ok: false, reason: 'DOG_NOT_OWNED' };
  const owned = ownedOutfits(c, dogId);
  if (owned.includes(tier)) return { ok: false, reason: 'ALREADY_OWNED' };
  if (c.shards < cost) return { ok: false, reason: 'NOT_ENOUGH_SHARDS', cost, shards: c.shards };

  c.shards -= cost;
  c.outfits[dogId] = [...owned, tier];
  return { ok: true, dogId, tier, cost, shards: c.shards, saved: saveState() };
}

// ---------- Linh vật ----------
export function setActivePartner({ dogId, outfitTier, accessoryId } = {}) {
  const { state, c } = context();
  const current = state.activePartner;
  const id = dogId ?? current.dogId;
  const owned = ownedOutfits(c, id);
  if (!owned.length) return { ok: false, reason: 'DOG_NOT_OWNED' };

  const tier = outfitTier ?? (owned.includes(current.outfitTier) ? current.outfitTier : 'common');
  if (!owned.includes(tier)) return { ok: false, reason: 'OUTFIT_NOT_OWNED' };

  state.activePartner = {
    dogId: id,
    outfitTier: tier,
    accessoryId: accessoryId === undefined ? current.accessoryId : accessoryId
  };
  const saved = saveState();
  emit('partner:changed', { ...state.activePartner });
  return { ok: true, partner: { ...state.activePartner }, saved };
}

// Wishlist là bé CHƯA sưu tập đủ (chưa có giống cũng được). Truyền null để bỏ chọn.
export function setWishlistDog(dogId) {
  const { state, c } = context();
  const id = dogId ?? null;
  if (id !== null) {
    if (!getDogById(id)?.outfitLabels) return { ok: false, reason: 'NOT_WISHABLE' };
    if (isComplete(c, id)) return { ok: false, reason: 'ALREADY_COMPLETE' };
  }
  c.wishlistDogId = id;
  const saved = saveState();
  emit('partner:changed', { ...state.activePartner });
  return { ok: true, wishlistDogId: id, saved };
}

// ---------- Chuỗi ngày & Xương Đóng Băng ----------
// store.js đưa streak.current về 0 khi lỡ ngày, nên phải tự giữ bản chụp để cứu
function isRescuable(state, c, now) {
  const snap = c.streakSnapshot;
  return state.streak.streakBones > 0
    && snap?.lastActiveDate === dayKey(now, -2)
    && snap.current > state.streak.current;
}

function syncStreakSnapshot(state, c, now = Date.now()) {
  const { current, lastActiveDate } = state.streak;
  if (!current || !lastActiveDate || isRescuable(state, c, now)) return false;
  const snap = c.streakSnapshot;
  if (snap?.current === current && snap.lastActiveDate === lastActiveDate) return false;
  c.streakSnapshot = { current, lastActiveDate };
  return true;
}

export function claimStreakRewards(now = Date.now()) {
  const { state, c } = context();
  const { streak } = state;
  const current = Math.max(0, Math.trunc(streak.current || 0));
  let changed = syncStreakSnapshot(state, c, now);

  const unlockedDogs = STREAK_DOGS
    .filter((d) => current >= d.days && !c.dogs.includes(d.id))
    .map((d) => d.id);
  if (unlockedDogs.length) {
    c.dogs.push(...unlockedDogs);
    changed = true;
  }

  let bonesAdded = 0;
  if (current > 0 && !isRescuable(state, c, now)) {
    const start = streakStartKey(streak.lastActiveDate, current);
    if (c.boneStreakStart !== start) {
      c.boneStreakStart = start;
      c.lastBoneMilestone = 0;
      changed = true;
    }
    const milestone = current - (current % STREAK_BONE_INTERVAL);
    const earned = (milestone - c.lastBoneMilestone) / STREAK_BONE_INTERVAL;
    if (earned > 0) {
      bonesAdded = Math.max(0, Math.min(earned, MAX_STREAK_BONES - streak.streakBones));
      streak.streakBones += bonesAdded;
      c.lastBoneMilestone = milestone; // kho đầy thì mốc này coi như đã nhận
      changed = true;
    }
  }

  const saved = changed ? saveState() : true;
  return { unlockedDogs, bonesAdded, streakBones: streak.streakBones, current, saved };
}

// Cứu đúng 1 ngày bị lỡ. Gọi ngay sau initStore(), trước claimStreakRewards().
export function useStreakBoneIfNeeded(previousStreak, now = Date.now()) {
  const { state, c } = context();
  const { streak } = state;
  const snap = c.streakSnapshot;
  const last = streak.lastActiveDate;
  const twoDaysAgo = dayKey(now, -2);
  const fail = (reason) => ({ used: false, reason, current: streak.current, streakBones: streak.streakBones });

  const beforeReview = last === twoDaysAgo;
  // Đã lỡ ôn 1 thẻ hôm nay trước khi gọi hàm (store đã đặt current = 1)
  const afterReview = last === dayKey(now) && streak.current === 1 && snap?.lastActiveDate === twoDaysAgo;
  if (!beforeReview && !afterReview) return fail(last && last < twoDaysAgo ? 'GAP_TOO_LARGE' : 'NOT_NEEDED');

  const saved = snap?.lastActiveDate === twoDaysAgo ? snap.current : streak.current;
  const previous = Math.trunc(Number(previousStreak ?? saved)) || 0;
  if (previous < 1) return fail('UNKNOWN_PREVIOUS_STREAK');
  if (streak.streakBones < 1) return fail('NO_BONE');

  if (c.boneStreakStart !== streakStartKey(twoDaysAgo, previous)) c.lastBoneMilestone = 0;
  streak.streakBones -= 1;
  streak.current = afterReview ? previous + 1 : previous;
  streak.lastActiveDate = afterReview ? dayKey(now) : dayKey(now, -1);
  streak.best = Math.max(streak.best || 0, streak.current);
  c.boneStreakStart = streakStartKey(streak.lastActiveDate, streak.current);
  c.streakSnapshot = { current: streak.current, lastActiveDate: streak.lastActiveDate };

  return { used: true, current: streak.current, streakBones: streak.streakBones, saved: saveState() };
}

// Tự chụp lại chuỗi sau mỗi lần ôn / hoàn tác
function onStreakActivity(event) {
  if (event.type === 'card:updated' && event.detail?.field !== 'review') return;
  try {
    const { state, c } = context();
    if (syncStreakSnapshot(state, c)) saveState();
  } catch (error) {
    console.warn('[rewards] Không chụp được chuỗi ngày:', error);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('card:reviewed', onStreakActivity);
  window.addEventListener('card:updated', onStreakActivity);
}

// ---------- Sổ Quái Vật ----------
export function recordMonsterVictory(monsterId, now = Date.now()) {
  if (!getMonsterById(monsterId)) return { ok: false, reason: 'UNKNOWN_MONSTER' };
  const { c } = context();
  const previous = c.bestiary[monsterId];
  const kills = (previous?.kills ?? 0) + 1;
  const entry = {
    kills,
    firstWinAt: previous?.firstWinAt ?? now,
    plushieUnlocked: kills >= PLUSHIE_UNLOCK_KILLS
  };
  c.bestiary[monsterId] = entry;
  return {
    ok: true,
    monsterId,
    ...entry,
    justUnlockedPlushie: kills === PLUSHIE_UNLOCK_KILLS,
    saved: saveState()
  };
}

// ---------- Trùm "Từ Cứng Đầu" ----------
export function getStubbornWords() {
  return context().state.cards
    .filter((card) => !card.deletedAt && card.wrongCount >= STUBBORN_MIN_WRONG)
    .sort((a, b) => b.wrongCount - a.wrongCount);
}

// Chỉ gọi khi người chơi trả lời ĐÚNG
export function recordStubbornHit(cardId, now = Date.now()) {
  const { state, c } = context();
  const card = state.cards.find((item) => !item.deletedAt && item.id === cardId);
  if (!card) return { ok: false, reason: 'NOT_FOUND' };
  if (card.wrongCount < STUBBORN_MIN_WRONG) return { ok: false, reason: 'NOT_STUBBORN' };

  const days = c.stubbornProgress[cardId]?.days ?? [];
  const today = dayKey(now);
  if (days.includes(today)) return { ok: false, reason: 'SAME_DAY', hits: days.length, defeated: false };

  const nextDays = [...days, today];
  const defeated = nextDays.length >= STUBBORN_HITS_NEEDED;
  if (defeated) {
    card.wrongCount = 0;
    card.updatedAt = Date.now();
    delete c.stubbornProgress[cardId];
  } else {
    c.stubbornProgress[cardId] = { days: nextDays };
  }
  const saved = saveState();
  if (defeated) emit('card:updated', { cardId, field: 'wrongCount' });
  return { ok: true, hits: nextDays.length, defeated, saved };
}

// ---------- Boss Tuần ----------
// Dùng lastReviewedDate: ext.lastReviewedAt còn được gán khi import/thêm tay
export function canStartRewardedBoss(now = Date.now()) {
  const { state, c } = context();
  const weekKey = weekStartKey(now);
  const today = dayKey(now);
  const reviewed = state.cards.filter((card) => !card.deletedAt && card.lastReviewedDate
    && card.lastReviewedDate >= weekKey && card.lastReviewedDate <= today).length;

  let reason = null;
  if (c.lastRewardedWeek && c.lastRewardedWeek >= weekKey) reason = 'ALREADY_REWARDED';
  else if (reviewed < BOSS_WEEKLY_MIN_REVIEWS) reason = 'NOT_ENOUGH_REVIEWS';

  return { ok: reason === null, reason, reviewed, required: BOSS_WEEKLY_MIN_REVIEWS, weekKey };
}

export function markWeeklyBossRewarded(now = Date.now()) {
  const { c } = context();
  c.lastRewardedWeek = weekStartKey(now);
  return { weekKey: c.lastRewardedWeek, saved: saveState() };
}
