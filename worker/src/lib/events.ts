import { serverTime } from '../google/firestore.js';
import type { Ctx } from './context.js';

/*
 * Ürün içi olaylar (çerezsiz analitik). Canlıya geçiş kararı bunlara bakarak verilecek.
 * Yanıtı bekletmemek için arka planda yazılır; yazılamazsa asıl işlem bozulmaz.
 */
export function logEvent(ctx: Ctx, uid: string | null, name: string, props: Record<string, unknown> = {}) {
  const id = crypto.randomUUID();
  ctx.waitUntil(ctx.db.batch().create(`events/${id}`, { uid, name, props, at: serverTime() }).commit()
    .catch((e) => console.warn('olay yazılamadı', name, String(e))));
}
