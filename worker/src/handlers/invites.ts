import { serverTime } from '../google/firestore.js';
import { newInviteCode, normalizeCode } from '../lib/codes.js';
import type { Ctx } from '../lib/context.js';
import { ipKey, rateLimit, requireAdmin } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';

// Davet sayfası kodun geçerli olup olmadığını gösterir. Sahibi ya da başka bilgi sızdırılmaz.
export async function checkInvite(ctx: Ctx, data: Record<string, unknown>) {
  await rateLimit(ctx, ctx.claims?.uid ?? (await ipKey(ctx)), 'invites', !!ctx.claims);
  const code = normalizeCode(data.code);
  if (!code) return { valid: false };
  const d = (await ctx.db.get(`invites/${code}`)).data();
  const expired = d?.expiresAt instanceof Date && d.expiresAt.getTime() < Date.now();
  return { valid: !!d && !d.disabled && (d.usesLeft as number) > 0 && !expired };
}

// Admin: ilk halka ve okul dışı kişiler için kod üretir.
export async function createInvites(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = requireAdmin(ctx);
  const count = Math.min(Math.max(Number(data.count) || 1, 1), 100);
  const uses = Math.min(Math.max(Number(data.uses) || 1, 1), 1000);
  const allowNonSchool = data.allowNonSchool === true;
  const note = String(data.note ?? '').slice(0, 200);
  const days = Number(data.expiresInDays) || 0;
  const codes: string[] = [];
  const batch = ctx.db.batch();
  for (let i = 0; i < count; i++) {
    const code = newInviteCode();
    codes.push(code);
    batch.create(`invites/${code}`, {
      ownerUid: null, createdBy: uid, usesLeft: uses, used: 0, allowNonSchool, disabled: false, note,
      expiresAt: days > 0 ? new Date(Date.now() + days * 86400_000) : null, createdAt: serverTime(),
    });
  }
  await batch.commit();
  return { codes };
}

export async function disableInvite(ctx: Ctx, data: Record<string, unknown>) {
  requireAdmin(ctx);
  const code = normalizeCode(data.code);
  if (!code) throw new ApiError('invalid-argument', 'invite_invalid');
  await ctx.db.batch().update(`invites/${code}`, { disabled: true }).commit();
  return { ok: true };
}
