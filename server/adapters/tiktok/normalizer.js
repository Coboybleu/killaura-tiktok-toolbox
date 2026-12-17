import crypto from 'node:crypto';

export class Deduplicator {
  constructor(ttlMs = 15000, maxEntries = 2000) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.seen = new Map();
  }

  isDuplicate(key) {
    if (!key) return false;
    const now = Date.now();
    const prev = this.seen.get(key);
    if (prev && now - prev < this.ttlMs) return true;
    this.seen.set(key, now);
    if (this.seen.size > this.maxEntries) {
      for (const [k, ts] of this.seen.entries()) {
        if (now - ts >= this.ttlMs || this.seen.size > this.maxEntries) {
          this.seen.delete(k);
        } else {
          break;
        }
      }
    }
    return false;
  }
}

function pickUser(raw) {
  return String(raw?.uniqueId || raw?.nickname || raw?.user?.uniqueId || raw?.user || 'Anonymous').slice(0, 64);
}

export function normalizeChat(raw) {
  return {
    id: String(raw?.msgId || crypto.randomUUID()),
    user: pickUser(raw),
    nickname: String(raw?.nickname || pickUser(raw)).slice(0, 64),
    message: String(raw?.comment ?? raw?.message ?? '').slice(0, 400),
    isMod: Boolean(raw?.isModerator ?? raw?.isMod),
    isSub: Boolean(raw?.isSubscriber ?? raw?.isSub),
    isVip: Boolean(raw?.isVip),
    avatarUrl: raw?.profilePictureUrl || '',
    simulated: Boolean(raw?.simulated)
  };
}

export function normalizeGift(raw) {
  const giftId = Number(raw?.giftId ?? 0);
  const giftName = String(raw?.giftName || `Gift #${giftId}`).slice(0, 80);
  const coins = Number(raw?.diamondCount ?? raw?.coins ?? 0);
  const repeatCount = Math.max(1, Number(raw?.repeatCount ?? 1));
  const giftType = Number(raw?.giftType ?? 0);
  const repeatEnd = raw?.repeatEnd !== undefined
    ? Boolean(raw.repeatEnd)
    : (giftType !== 1);

  return {
    id: String(raw?.msgId || `${pickUser(raw)}-${giftId}-${repeatCount}-${repeatEnd}-${Date.now()}`),
    user: pickUser(raw),
    giftId,
    giftName,
    coins: Number.isFinite(coins) ? coins : 0,
    repeatCount,
    repeatEnd,
    giftPictureUrl: raw?.giftPictureUrl || '',
    simulated: Boolean(raw?.simulated)
  };
}

export function normalizeLike(raw) {
  return {
    id: String(raw?.msgId || crypto.randomUUID()),
    user: pickUser(raw),
    likeCount: Math.max(1, Number(raw?.likeCount ?? 1)),
    totalLikes: typeof raw?.totalLikeCount === 'number'
      ? raw.totalLikeCount
      : (typeof raw?.totalLikes === 'number' ? raw.totalLikes : null),
    simulated: Boolean(raw?.simulated)
  };
}

export function normalizeFollow(raw) {
  return {
    id: String(raw?.msgId || `follow-${pickUser(raw)}-${Date.now()}`),
    user: pickUser(raw),
    simulated: Boolean(raw?.simulated)
  };
}

export function normalizeShare(raw) {
  return {
    id: String(raw?.msgId || `share-${pickUser(raw)}-${Date.now()}`),
    user: pickUser(raw),
    simulated: Boolean(raw?.simulated)
  };
}

export function normalizeViewers(raw) {
  const count = Number(raw?.viewerCount ?? 0);
  return {
    viewerCount: Number.isFinite(count) ? Math.max(0, count) : 0,
    simulated: Boolean(raw?.simulated)
  };
}
