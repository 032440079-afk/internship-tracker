/*
 * Hesabı ve tüm verileri kalıcı silme (görev tanımı + KVKK md. 7/11): kullanıcı belgesi ve alt koleksiyonları,
 * AI logları, olaylar, geri bildirimler, davet kodları, davet kayıtları, sayaçlar ve Auth hesabı.
 * Belge depolama (Faz 8) eklenince onun dosyaları da burada silinecek.
 * Bir adım başarısız olursa hata döner ve kullanıcı yeniden deneyebilir (Auth en son silinir).
 */
import { disconnectUser } from '../apply/google.js';
import { serverTime } from '../google/firestore.js';
import type { Ctx } from '../lib/context.js';
import { requireUser } from '../lib/guard.js';
import { tombstoneId } from '../lib/tombstone.js';

async function deleteWhere(ctx: Ctx, collection: string, field: string, value: string) {
  for (;;) {
    const docs = await ctx.db.where(collection, field, value, 400);
    if (!docs.length) return;
    const batch = ctx.db.batch();
    docs.forEach((d) => batch.delete(d.path));
    await batch.commit();
  }
}

async function updateWhere(ctx: Ctx, collection: string, field: string, value: string, patch: Record<string, unknown>) {
  const docs = await ctx.db.where(collection, field, value, 1000);
  for (let i = 0; i < docs.length; i += 400) {
    const batch = ctx.db.batch();
    docs.slice(i, i + 400).forEach((d) => batch.update(d.path, patch));
    await batch.commit();
  }
}

export async function deleteUserData(ctx: Ctx, uid: string, email: string) {
  const user = await ctx.db.get(`users/${uid}`);
  if (user.exists && email) {
    await ctx.db.batch().set(`deletedAccounts/${await tombstoneId(email)}`, {
      banned: user.get('abuse.banned') === true, trialUsed: true, at: serverTime(),
    }, { merge: true }).commit();
  }
  // Gmail bağlantısı: Google'da izin geri alınır, token silinir
  await disconnectUser(ctx.db, uid);
  await deleteWhere(ctx, 'googleStates', 'uid', uid);
  await ctx.db.recursiveDelete(`users/${uid}`);
  await deleteWhere(ctx, 'aiUsage', 'uid', uid);
  await deleteWhere(ctx, 'events', 'uid', uid);
  await deleteWhere(ctx, 'feedback', 'uid', uid);
  await deleteWhere(ctx, 'invites', 'ownerUid', uid);
  await deleteWhere(ctx, 'referrals', 'inviterUid', uid);
  await ctx.db.batch().delete(`referrals/${uid}`).commit();
  await deleteWhere(ctx, 'rateLimits', 'subject', uid);
  // Başkalarının kayıtlarında kalan kimlik izleri: davet ettiği kişilerdeki ve ürettiği admin kodlarındaki uid
  await updateWhere(ctx, 'users', 'referral.inviterUid', uid, { 'referral.inviterUid': null });
  await updateWhere(ctx, 'invites', 'createdBy', uid, { createdBy: null });
}

export async function deleteAccount(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, email } = requireUser(ctx);
  if (data.confirm !== true) return { ok: false };
  await deleteUserData(ctx, uid, email);
  await ctx.auth.deleteUser(uid);
  return { ok: true };
}
