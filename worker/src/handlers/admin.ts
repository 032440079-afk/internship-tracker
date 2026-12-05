import { inc } from '../google/firestore.js';
import type { Ctx } from '../lib/context.js';
import { logEvent } from '../lib/events.js';
import { closeMembership, requireAdmin } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';

// Admin: askı/yasak kaldırma ya da elle yasaklama, kredi verme.
export async function setUserStatus(ctx: Ctx, data: Record<string, unknown>) {
  const admin = requireAdmin(ctx);
  const uid = String(data.uid ?? '');
  const path = `users/${uid}`;
  if (!uid || !(await ctx.db.get(path)).exists) throw new ApiError('not-found', 'user_not_found');
  const action = String(data.action ?? '');
  if (action === 'ban') {
    await ctx.db.batch().update(path, { 'abuse.banned': true }).commit();
    await closeMembership(ctx, uid);
  } else if (action === 'restore') {
    await ctx.db.batch().update(path, { abuse: { strikes: 0, suspendedUntil: null, banned: false } }).commit();
    const u = await ctx.auth.getUser(uid);
    if (u) await ctx.auth.setCustomUserClaims(uid, { ...u.customClaims, member: true });
    const codes = await ctx.db.where('invites', 'ownerUid', uid);
    const batch = ctx.db.batch();
    codes.forEach((d) => batch.update(d.path, { disabled: false }));
    await batch.commit();
  } else if (action === 'grant') {
    const n = (v: unknown, max: number) => Math.max(0, Math.min(Number(v) || 0, max));
    await ctx.db.batch().update(path, {
      'credits.jobs': inc(n(data.jobs, 1000)), 'credits.coverLetters': inc(n(data.coverLetters, 100)), 'credits.ats': inc(n(data.ats, 100)),
    }).commit();
  } else {
    throw new ApiError('invalid-argument', 'action_invalid');
  }
  logEvent(ctx, uid, `admin_${action}`, { by: admin.uid });
  return { ok: true };
}
