import { serverTime } from '../google/firestore.js';
import type { Ctx } from '../lib/context.js';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireVerified } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';

// Doğrulanmış her hesap gönderebilir; yasaklanan kişi de (yasak mesajı "yanlışlık varsa geri bildirim gönder" diyor).
export async function sendFeedback(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, email } = requireVerified(ctx);
  await rateLimit(ctx, uid, 'feedback');
  const text = String(data.text ?? '').trim();
  const page = String(data.page ?? '').slice(0, 200);
  if (text.length < 3 || text.length > 4000) throw new ApiError('invalid-argument', 'feedback_length');
  await ctx.db.batch().create(`feedback/${crypto.randomUUID()}`, { uid, email, text, page, status: 'new', at: serverTime() }).commit();
  logEvent(ctx, uid, 'feedback_sent', { page });
  return { ok: true };
}
