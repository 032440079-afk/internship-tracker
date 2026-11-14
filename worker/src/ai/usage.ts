import { inc, serverTime, type Firestore } from '../google/firestore.js';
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
 * Her AI çağrısının kaydı (kullanıcı başı maliyet takibi, admin sayfası). Kullanıcının toplamı ayrıca
 * users/{uid}.aiTotals'ta: admin sayfası binlerce kaydı toplamadan kişi başı maliyeti gösterebilsin.
 * Kayıt yazılamazsa asıl işlem bozulmaz; hata loglanır.
 */
export async function writeUsage(db: Firestore, r: UsageRecord) {
  try {
    await db.batch().create(`aiUsage/${crypto.randomUUID()}`, { ...r, at: serverTime() }).commit();
    // update (set değil): hesap tam o sırada silindiyse kullanıcı belgesi yeniden oluşmasın
    if (r.uid) {
      await db.batch().update(`users/${r.uid}`, {
        'aiTotals.calls': inc(1), 'aiTotals.costUsd': inc(r.costUsd),
        'aiTotals.inputTokens': inc(r.usage.input), 'aiTotals.outputTokens': inc(r.usage.output),
        'aiTotals.cacheReadTokens': inc(r.usage.cacheRead), 'aiTotals.cacheWriteTokens': inc(r.usage.cacheWrite),
      }).commit().catch(() => {});
    }
  } catch (e) {
    console.error('aiUsage yazılamadı', r.task, String(e));
  }
}
