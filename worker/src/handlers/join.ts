/*
 * Üyeliğe katılma. Kurallar (kullanıcı kararları, 2026-11-14):
 *  - Doğrulanmış okul e-postası (e-posta bağlantısıyla giriş doğrulamayı zaten yapar)
 *  - Mevcut bir üyenin ya da admin'in davet kodu ŞART (config/access.open = true olursa kalkar)
 *  - Okul dışı adres yalnızca allowNonSchool işaretli admin koduyla (beta açılsa da)
 *  - Açık rıza metninin güncel sürümü onaylanmış olmalı
 * Katılınca: deneme kotası, kendi davet kodu (5 hak), davet zinciri kaydı, `member` claim'i.
 */
import { BETA, CONSENT_VERSION } from '../config.js';
import { inc, serverTime } from '../google/firestore.js';
import { newInviteCode, normalizeCode } from '../lib/codes.js';
import type { Ctx } from '../lib/context.js';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireVerified } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';
import { parseStudentEmail, type Overrides } from '../lib/student.js';
import { tombstoneId } from '../lib/tombstone.js';
import { schoolForEmail } from '../schools/index.js';

export async function join(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, email } = requireVerified(ctx);
  await rateLimit(ctx, uid, 'join');
  const userPath = `users/${uid}`;
  const existing = await ctx.db.get(userPath);
  if (existing.exists) {
    await ensureMemberClaim(ctx, uid, existing.get('abuse.banned') === true);
    return { status: 'already_member' as const };
  }
  // Hesabını silip yeniden gelen: yasaklıysa giremez, deneme kotasını ikinci kez alamaz.
  const tomb = (await ctx.db.get(`deletedAccounts/${await tombstoneId(email)}`)).data();
  if (tomb?.banned) throw new ApiError('permission-denied', 'banned');

  if (data.consent !== CONSENT_VERSION) throw new ApiError('invalid-argument', 'consent_required');
  const code = normalizeCode(data.code);
  const access = (await ctx.db.get('config/access')).data() ?? {};
  const school = schoolForEmail(email);
  const overrides = (school ? (await ctx.db.get(`schools/${school.id}`)).get('overrides') ?? {} : {}) as Overrides;
  const info = school ? parseStudentEmail(email, school, new Date(), overrides) : null;
  const myCode = newInviteCode();

  const inviterUid = await ctx.db.runTransaction(async (tx) => {
    if ((await tx.get(userPath)).exists) return undefined;
    const invitePath = code ? `invites/${code}` : null;
    const invite = invitePath ? (await tx.get(invitePath)).data() ?? null : null;
    const expired = invite?.expiresAt instanceof Date && invite.expiresAt.getTime() < Date.now();
    const usable = !!invite && !invite.disabled && (invite.usesLeft as number) > 0 && !expired;

    if (access.open !== true) {
      if (!code) throw new ApiError('failed-precondition', 'invite_required');
      if (!invite) throw new ApiError('not-found', 'invite_invalid');
      if (!usable) throw new ApiError('failed-precondition', 'invite_used_up');
    }
    if (!school && !(usable && invite!.allowNonSchool === true)) throw new ApiError('failed-precondition', 'school_email_required');
    if (usable) tx.update(invitePath!, { usesLeft: inc(-1), used: inc(1) });

    const inviter = usable ? ((invite!.ownerUid as string | null) ?? null) : null;
    tx.create(userPath, {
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
      consents: [{ version: CONSENT_VERSION, at: new Date() }],
      createdAt: serverTime(),
    });
    tx.create(`invites/${myCode}`, {
      ownerUid: uid, usesLeft: BETA.invitesPerMember, used: 0, allowNonSchool: false, disabled: false,
      expiresAt: null, createdAt: serverTime(),
    });
    if (inviter) tx.create(`referrals/${uid}`, { inviterUid: inviter, inviteeUid: uid, code, rewarded: false, at: serverTime() });
    return inviter;
  });
  if (inviterUid === undefined) return { status: 'already_member' as const };

  await ensureMemberClaim(ctx, uid, false);
  logEvent(ctx, uid, 'joined', { schoolId: school?.id ?? null, viaReferral: inviterUid !== null, deptKnown: info?.known ?? false });
  return { status: 'joined' as const };
}

/*
 * Claim, işlem bittikten sonra verilir. Arada bir hata olursa kullanıcı belgesi olup claim'siz kalabilirdi;
 * join yeniden çağrıldığında burada tamamlanır (istemci claim yoksa join'i tekrar çağırır).
 */
async function ensureMemberClaim(ctx: Ctx, uid: string, banned: boolean) {
  const user = await ctx.auth.getUser(uid);
  if (!user || banned || user.customClaims.member === true) return;
  await ctx.auth.setCustomUserClaims(uid, { ...user.customClaims, member: true });
}
