/*
 * Üyeliğe katılma. Kurallar (kullanıcı kararları, 2026-11-14):
 *  - Doğrulanmış okul e-postası (e-posta bağlantısıyla giriş doğrulamayı zaten yapar)
 *  - Mevcut bir üyenin ya da admin'in davet kodu ŞART (config/access.open = true olursa kalkar)
 *  - Okul dışı adres yalnızca allowNonSchool işaretli admin koduyla
 *  - Açık rıza metninin güncel sürümü onaylanmış olmalı
 * Katılınca: deneme kotası, kendi davet kodu (5 hak), davet zinciri kaydı, `member` claim'i.
 */
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { BETA, CONSENT_VERSION } from '../config.js';
import { auth, db } from '../lib/admin.js';
import { newInviteCode, normalizeCode } from '../lib/codes.js';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireVerified } from '../lib/guard.js';
import { parseStudentEmail, type Overrides } from '../lib/student.js';
import { tombstoneId } from '../lib/tombstone.js';
import { schoolForEmail } from '../schools/index.js';

export const join = onCall(async (req) => {
  const { uid, email } = requireVerified(req);
  await rateLimit(uid, 'join');
  const userRef = db.doc(`users/${uid}`);
  const existing = await userRef.get();
  if (existing.exists) {
    await ensureMemberClaim(uid, existing.get('abuse.banned') === true);
    return { status: 'already_member' as const };
  }
  // Hesabını silip yeniden gelen: yasaklıysa giremez, deneme kotasını ikinci kez alamaz.
  const tomb = (await db.doc(`deletedAccounts/${tombstoneId(email)}`).get()).data();
  if (tomb?.banned) throw new HttpsError('permission-denied', 'banned');

  if (req.data?.consent !== CONSENT_VERSION) throw new HttpsError('invalid-argument', 'consent_required');
  const code = normalizeCode(req.data?.code);
  const access = (await db.doc('config/access').get()).data() ?? {};
  const school = schoolForEmail(email);
  const overrides: Overrides = school ? ((await db.doc(`schools/${school.id}`).get()).get('overrides') ?? {}) : {};
  const info = school ? parseStudentEmail(email, school, new Date(), overrides) : null;
  const myCode = newInviteCode();

  const inviterUid = await db.runTransaction(async (tx) => {
    if ((await tx.get(userRef)).exists) return undefined;
    const inviteRef = code ? db.doc(`invites/${code}`) : null;
    const inviteSnap = inviteRef ? await tx.get(inviteRef) : null;
    const invite = inviteSnap?.exists ? inviteSnap.data()! : null;
    const expired = invite?.expiresAt && (invite.expiresAt as Timestamp).toMillis() < Date.now();
    const usable = invite && !invite.disabled && invite.usesLeft > 0 && !expired;

    if (access.open !== true) {
      if (!code) throw new HttpsError('failed-precondition', 'invite_required');
      if (!invite) throw new HttpsError('not-found', 'invite_invalid');
      if (!usable) throw new HttpsError('failed-precondition', 'invite_used_up');
    }
    // Okul kuralı beta herkese açılsa da geçerli: okul dışı adres yalnızca allowNonSchool işaretli kodla.
    if (!school && !(usable && invite.allowNonSchool === true)) throw new HttpsError('failed-precondition', 'school_email_required');
    if (usable) tx.update(inviteRef!, { usesLeft: FieldValue.increment(-1), used: FieldValue.increment(1) });

    const inviter = usable ? ((invite.ownerUid as string | null) ?? null) : null;
    tx.create(userRef, {
      email,
      schoolId: school?.id ?? null,
      student: info
        ? {
            studentNo: info.studentNo, unitCode: info.unitCode, unit: info.unit, deptCode: info.deptCode,
            department: info.department, entryYear: info.entryYear, classYear: info.classYear,
            parsedDeptCode: info.deptCode, source: info.known ? 'number' : 'unknown', confirmed: false,
          }
        : null,
      credits: tomb?.trialUsed ? { jobs: 0, coverLetters: 0, ats: 0 } : { ...BETA.trial },
      referral: { inviterUid: inviter, code: usable ? code : null, successful: 0 },
      myInviteCode: myCode,
      abuse: { strikes: 0, suspendedUntil: null, banned: false },
      consents: [{ version: CONSENT_VERSION, at: Timestamp.now() }],
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.create(db.doc(`invites/${myCode}`), {
      ownerUid: uid, usesLeft: BETA.invitesPerMember, used: 0, allowNonSchool: false, disabled: false,
      expiresAt: null, createdAt: FieldValue.serverTimestamp(),
    });
    if (inviter) tx.create(db.doc(`referrals/${uid}`), { inviterUid: inviter, inviteeUid: uid, code, rewarded: false, at: FieldValue.serverTimestamp() });
    return inviter;
  });
  if (inviterUid === undefined) return { status: 'already_member' as const };

  await ensureMemberClaim(uid, false);
  await logEvent(uid, 'joined', { schoolId: school?.id ?? null, viaReferral: inviterUid !== null, deptKnown: info?.known ?? false });
  return { status: 'joined' as const };
});

/*
 * Claim, işlem (transaction) bittikten sonra verilir. Arada bir hata olursa kullanıcı belgesi olup claim'siz kalabilirdi;
 * join yeniden çağrıldığında burada tamamlanır (istemci claim yoksa join'i tekrar çağırır).
 */
async function ensureMemberClaim(uid: string, banned: boolean) {
  const user = await auth.getUser(uid);
  if (banned || user.customClaims?.member === true) return;
  await auth.setCustomUserClaims(uid, { ...(user.customClaims ?? {}), member: true });
}
