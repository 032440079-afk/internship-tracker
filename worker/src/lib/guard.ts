/*
 * Her işlemin başındaki ortak kontroller: giriş, doğrulanmış e-posta, üyelik, askı/yasak ve hız sınırı.
 * İstemciye hiçbir konuda güvenilmez; kimlik imzalı token'dan, durum Firestore'dan okunur.
 */
import { ABUSE_FACTOR, RATE_LIMITS, type RateKey } from '../config.js';
import { sha256Hex } from '../google/b64.js';
import { arrayUnion } from '../google/firestore.js';
import type { Ctx } from './context.js';
import { logEvent } from './events.js';
import { ApiError } from './http.js';
import { applyStrike, blockedReason, rateDecision, type AbuseState } from './limits.js';

export interface Caller { uid: string; email: string }

export function requireUser(ctx: Ctx): Caller {
  if (!ctx.claims) throw new ApiError('unauthenticated', 'not_signed_in');
  return { uid: ctx.claims.uid, email: String(ctx.claims.email ?? '').toLowerCase() };
}

export function requireVerified(ctx: Ctx): Caller {
  const c = requireUser(ctx);
  if (!c.email || ctx.claims!.email_verified !== true) throw new ApiError('failed-precondition', 'email_not_verified');
  return c;
}

/** Üye mi ve askıda/yasaklı değil mi? Kullanıcı belgesini döndürür. */
export async function requireMember(ctx: Ctx) {
  const c = requireVerified(ctx);
  const snap = await ctx.db.get(`users/${c.uid}`);
  if (!snap.exists) throw new ApiError('permission-denied', 'not_member');
  assertNotBlocked(snap.get('abuse') as Partial<AbuseState> | undefined);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { ...c, user: snap.data()! as Record<string, any> };
}

export function assertNotBlocked(abuse: Partial<AbuseState> | undefined) {
  const r = blockedReason(abuse, Date.now());
  if (r === 'banned') throw new ApiError('permission-denied', 'banned');
  if (r === 'suspended') throw new ApiError('permission-denied', 'suspended', { until: abuse!.suspendedUntil });
}

export function requireAdmin(ctx: Ctx): Caller {
  const c = requireVerified(ctx);
  if (ctx.claims!.admin !== true) throw new ApiError('permission-denied', 'admin_only');
  return c;
}

/** Giriş yapmamış istekler için IP'nin özeti (IP'nin kendisi saklanmaz). */
export async function ipKey(ctx: Ctx): Promise<string> {
  return 'ip_' + (await sha256Hex(ctx.ip)).slice(0, 16);
}

/**
 * Sabit pencereli sayaç. Sınır aşılırsa resource-exhausted; sınırın ABUSE_FACTOR katına çıkılırsa (aşırı kullanım)
 * hesap askıya alınır ya da yasaklanır. `subject` giriş yapmış kullanıcı için uid, değilse ipKey().
 */
export async function rateLimit(ctx: Ctx, subject: string, key: RateKey, isUser = true) {
  const { limit, windowSec } = RATE_LIMITS[key];
  const now = Date.now();
  const window = Math.floor(now / (windowSec * 1000));
  const path = `rateLimits/${subject}_${key}`;
  const count = await ctx.db.runTransaction(async (tx) => {
    const s = await tx.get(path);
    const n = s.exists && s.get('window') === window ? (s.get('count') as number) + 1 : 1;
    tx.set(path, { subject, key, window, count: n, expiresAt: new Date(now + windowSec * 2000) });
    return n;
  });
  const d = rateDecision(count, limit);
  if (d === 'ok') return;
  if (d === 'abuse' && isUser && count === limit * ABUSE_FACTOR) await strike(ctx, subject, key);
  throw new ApiError('resource-exhausted', 'rate_limited');
}

/** Aşırı kullanım: ilkinde 24 saat askı, tekrarında yasak. Yasakta üyelik claim'i ve davet kodları kapanır. */
export async function strike(ctx: Ctx, uid: string, reason: string) {
  const path = `users/${uid}`;
  const next = await ctx.db.runTransaction(async (tx) => {
    const s = await tx.get(path);
    if (!s.exists) return null;
    const prev: AbuseState = { strikes: 0, suspendedUntil: null, banned: false, ...((s.get('abuse') as object) ?? {}) };
    const n = applyStrike(prev, Date.now());
    tx.update(path, { abuse: n, abuseLog: arrayUnion({ reason, at: Date.now() }) });
    return n;
  });
  if (!next) return;
  logEvent(ctx, uid, next.banned ? 'banned' : 'suspended', { reason });
  if (next.banned) await closeMembership(ctx, uid);
}

export async function closeMembership(ctx: Ctx, uid: string) {
  const user = await ctx.auth.getUser(uid).catch(() => null);
  if (user) {
    await ctx.auth.setCustomUserClaims(uid, { ...user.customClaims, member: false });
    await ctx.auth.revokeRefreshTokens(uid);
  }
  const codes = await ctx.db.where('invites', 'ownerUid', uid);
  const batch = ctx.db.batch();
  codes.forEach((d) => batch.update(d.path, { disabled: true }));
  await batch.commit();
}
