/*
 * Kredi ve haftalık tavan. Bir AI işlemi başlamadan önce hak düşülür (aynı anda iki istekle hakkı aşmak
 * mümkün olmasın diye işlem içinde); AI çağrısı başarısız olursa iade edilir (kullanıcı hatanın bedelini ödemez).
 * Krediler users/{uid}.credits, haftalık sayaç users/{uid}/usageWeeks/{ISO hafta}.
 */
import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { BETA } from '../config.js';
import { db } from '../lib/admin.js';

export type CreditKind = 'jobs' | 'coverLetters' | 'ats';

/** ISO 8601 hafta: "2026-W46". Hafta pazartesi başlar (UTC). */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function weeklyCap(kind: CreditKind): number | null {
  return kind === 'jobs' ? null : BETA.weeklyCap[kind];
}

export interface Spent { kind: CreditKind; week: string }

export async function spendCredit(uid: string, kind: CreditKind, now = new Date()): Promise<Spent> {
  const week = isoWeek(now);
  const userRef = db.doc(`users/${uid}`);
  const weekRef = db.doc(`users/${uid}/usageWeeks/${week}`);
  await db.runTransaction(async (tx) => {
    const [u, w] = await Promise.all([tx.get(userRef), tx.get(weekRef)]);
    if (!u.exists) throw new HttpsError('permission-denied', 'not_member');
    const left = (u.get(`credits.${kind}`) as number | undefined) ?? 0;
    if (left <= 0) throw new HttpsError('resource-exhausted', 'no_credits', { kind });
    const cap = weeklyCap(kind);
    const used = (w.get(kind) as number | undefined) ?? 0;
    if (cap !== null && used >= cap) throw new HttpsError('resource-exhausted', 'weekly_limit', { kind, cap });
    tx.update(userRef, { [`credits.${kind}`]: FieldValue.increment(-1) });
    tx.set(weekRef, { [kind]: FieldValue.increment(1), week }, { merge: true });
  });
  return { kind, week };
}

export async function refundCredit(uid: string, s: Spent) {
  const batch = db.batch();
  batch.update(db.doc(`users/${uid}`), { [`credits.${s.kind}`]: FieldValue.increment(1) });
  batch.set(db.doc(`users/${uid}/usageWeeks/${s.week}`), { [s.kind]: FieldValue.increment(-1) }, { merge: true });
  await batch.commit().catch(() => {});   // hesap silinmişse iade edilecek yer yok
}
