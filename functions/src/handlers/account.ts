/*
 * Hesabı ve tüm verileri kalıcı silme (görev tanımı + KVKK md. 7/11): kullanıcı belgesi ve alt koleksiyonları,
 * Storage'daki belgeler, AI logları, olaylar, geri bildirimler, davet kodları, davet kayıtları, sayaçlar ve
 * Auth hesabı. Bir adım başarısız olursa hata döner ve kullanıcı yeniden deneyebilir (Auth en son silinir).
 */
import { onCall } from 'firebase-functions/v2/https';
import { auth, db, storage } from '../lib/admin.js';
import { FieldValue } from 'firebase-admin/firestore';
import { requireUser } from '../lib/guard.js';
import { tombstoneId } from '../lib/tombstone.js';

async function deleteWhere(collection: string, field: string, value: string) {
  for (;;) {
    const snap = await db.collection(collection).where(field, '==', value).limit(400).get();
    if (snap.empty) return;
    const batch = db.batch();
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

async function updateWhere(collection: string, field: string, value: string, patch: Record<string, unknown>) {
  const snap = await db.collection(collection).where(field, '==', value).get();
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db.batch();
    snap.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, patch));
    await batch.commit();
  }
}

export async function deleteUserData(uid: string, email: string) {
  const user = await db.doc(`users/${uid}`).get();
  if (user.exists && email) {
    await db.doc(`deletedAccounts/${tombstoneId(email)}`).set({
      banned: user.get('abuse.banned') === true, trialUsed: true, at: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
  await db.recursiveDelete(db.doc(`users/${uid}`));
  await storage.bucket().deleteFiles({ prefix: `users/${uid}/` });
  await deleteWhere('aiUsage', 'uid', uid);
  await deleteWhere('events', 'uid', uid);
  await deleteWhere('feedback', 'uid', uid);
  await deleteWhere('invites', 'ownerUid', uid);
  await deleteWhere('referrals', 'inviterUid', uid);
  await db.doc(`referrals/${uid}`).delete();
  await deleteWhere('rateLimits', 'subject', uid);
  // Başkalarının kayıtlarında kalan kimlik izleri: davet ettiği kişilerdeki ve ürettiği admin kodlarındaki uid
  await updateWhere('users', 'referral.inviterUid', uid, { 'referral.inviterUid': null });
  await updateWhere('invites', 'createdBy', uid, { createdBy: null });
}

export const deleteAccount = onCall(async (req) => {
  const { uid, email } = requireUser(req);
  if (req.data?.confirm !== true) return { ok: false };
  await deleteUserData(uid, email);
  await auth.deleteUser(uid);
  return { ok: true };
});
