import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { db } from '../lib/admin.js';
import type { TokenUsage } from './cost.js';

export interface UsageRecord {
  uid: string | null;
  task: string;
  model: string;
  usage: TokenUsage;
  costUsd: number;
  batch: boolean;
  ok: boolean;
  error?: string;
  stopReason?: string | null;
  ms?: number;
  meta: Record<string, string | number | boolean>;
}

/*
 * Her AI çağrısının kaydı (kullanıcı başı maliyet takibi, admin sayfası). Ayrıca kullanıcının toplamı
 * users/{uid}.aiTotals'ta tutulur: admin sayfası binlerce kaydı toplamadan kişi başı maliyeti gösterebilsin.
 * Kayıt yazılamazsa asıl işlem bozulmaz; hata loglanır.
 */
export async function writeUsage(r: UsageRecord) {
  try {
    await db.collection('aiUsage').add({ ...r, at: FieldValue.serverTimestamp() });
    // update (set değil): hesap tam o sırada silindiyse kullanıcı belgesi yeniden oluşmasın
    if (r.uid) {
      await db.doc(`users/${r.uid}`).update({
        'aiTotals.calls': FieldValue.increment(1), 'aiTotals.costUsd': FieldValue.increment(r.costUsd),
        'aiTotals.inputTokens': FieldValue.increment(r.usage.input), 'aiTotals.outputTokens': FieldValue.increment(r.usage.output),
        'aiTotals.cacheReadTokens': FieldValue.increment(r.usage.cacheRead), 'aiTotals.cacheWriteTokens': FieldValue.increment(r.usage.cacheWrite),
      }).catch(() => {});
    }
  } catch (e) {
    logger.error('aiUsage yazılamadı', { task: r.task, error: String(e) });
  }
}
