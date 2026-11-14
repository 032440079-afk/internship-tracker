import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { db } from '../lib/admin.js';
import { newInviteCode, normalizeCode } from '../lib/codes.js';
import { ipKey, rateLimit, requireAdmin } from '../lib/guard.js';

// Davet sayfası kodun geçerli olup olmadığını gösterir. Sahibi ya da başka bilgi sızdırılmaz.
export const checkInvite = onCall(async (req) => {
  await rateLimit(req.auth?.uid ?? ipKey(req), 'invites', !!req.auth);
  const code = normalizeCode(req.data?.code);
  if (!code) return { valid: false };
  const s = await db.doc(`invites/${code}`).get();
  const d = s.data();
  const expired = d?.expiresAt && (d.expiresAt as Timestamp).toMillis() < Date.now();
  return { valid: !!d && !d.disabled && d.usesLeft > 0 && !expired };
});

// Admin: ilk halka ve okul dışı kişiler için kod üretir.
export const createInvites = onCall(async (req) => {
  const { uid } = requireAdmin(req);
  const count = Math.min(Math.max(Number(req.data?.count) || 1, 1), 100);
  const uses = Math.min(Math.max(Number(req.data?.uses) || 1, 1), 1000);
  const allowNonSchool = req.data?.allowNonSchool === true;
  const note = String(req.data?.note ?? '').slice(0, 200);
  const days = Number(req.data?.expiresInDays) || 0;
  const codes: string[] = [];
  const batch = db.batch();
  for (let i = 0; i < count; i++) {
    const code = newInviteCode();
    codes.push(code);
    batch.create(db.doc(`invites/${code}`), {
      ownerUid: null, createdBy: uid, usesLeft: uses, used: 0, allowNonSchool, disabled: false, note,
      expiresAt: days > 0 ? Timestamp.fromMillis(Date.now() + days * 86400_000) : null,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
  return { codes };
});

export const disableInvite = onCall(async (req) => {
  requireAdmin(req);
  const code = normalizeCode(req.data?.code);
  if (!code) throw new HttpsError('invalid-argument', 'invite_invalid');
  await db.doc(`invites/${code}`).update({ disabled: true });
  return { ok: true };
});
