/*
 * Davet ödülü: davet edilen kişi kaydı tamamlayıp CV'sini yükleyince (Faz 5'te CV yüklemeden çağrılır)
 * davet edene küçük bir ek kullanım verilir. Her davet yalnızca bir kez ödüllendirilir.
 */
import { inc, serverTime } from '../google/firestore.js';
import type { Ctx } from './context.js';
import { logEvent } from './events.js';
import { referralReward } from './rewards.js';

export async function rewardReferral(ctx: Ctx, inviteeUid: string): Promise<boolean> {
  const refPath = `referrals/${inviteeUid}`;
  const inviterUid = await ctx.db.runTransaction(async (tx) => {
    const r = await tx.get(refPath);
    if (!r.exists || r.get('rewarded')) return null;
    const inviterPath = `users/${r.get('inviterUid')}`;
    const inviter = await tx.get(inviterPath);
    if (!inviter.exists || inviter.get('abuse.banned')) return null;
    const successful = ((inviter.get('referral.successful') as number) ?? 0) + 1;
    const reward = referralReward(successful);
    tx.update(inviterPath, {
      'referral.successful': successful,
      'credits.jobs': inc(reward.jobs),
      'credits.coverLetters': inc(reward.coverLetters),
    });
    tx.update(refPath, { rewarded: true, rewardedAt: serverTime() });
    return inviter.id;
  });
  if (inviterUid) logEvent(ctx, inviterUid, 'referral_rewarded', {});
  return inviterUid !== null;
}
