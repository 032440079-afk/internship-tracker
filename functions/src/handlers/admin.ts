import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { auth, db } from '../lib/admin.js';
import { closeMembership, requireAdmin } from '../lib/guard.js';
import { logEvent } from '../lib/events.js';

// Admin: askı/yasak kaldırma ya da elle yasaklama, kredi verme.
export const setUserStatus = onCall(async (req) => {
  const admin = requireAdmin(req);
  const uid = String(req.data?.uid ?? '');
  const action = String(req.data?.action ?? '');
  const ref = db.doc(`users/${uid}`);
  if (!uid || !(await ref.get()).exists) throw new HttpsError('not-found', 'user_not_found');
  if (action === 'ban') {
    await ref.update({ 'abuse.banned': true });
    await closeMembership(uid);
  } else if (action === 'restore') {
    await ref.update({ abuse: { strikes: 0, suspendedUntil: null, banned: false } });
    const u = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, { ...(u.customClaims ?? {}), member: true });
    const codes = await db.collection('invites').where('ownerUid', '==', uid).get();
    await Promise.all(codes.docs.map((d) => d.ref.update({ disabled: false })));
  } else if (action === 'grant') {
    const jobs = Math.max(0, Math.min(Number(req.data?.jobs) || 0, 1000));
    const coverLetters = Math.max(0, Math.min(Number(req.data?.coverLetters) || 0, 100));
    const ats = Math.max(0, Math.min(Number(req.data?.ats) || 0, 100));
    await ref.update({
      'credits.jobs': FieldValue.increment(jobs), 'credits.coverLetters': FieldValue.increment(coverLetters),
      'credits.ats': FieldValue.increment(ats),
    });
  } else {
    throw new HttpsError('invalid-argument', 'action_invalid');
  }
  await logEvent(uid, `admin_${action}`, { by: admin.uid });
  return { ok: true };
});
