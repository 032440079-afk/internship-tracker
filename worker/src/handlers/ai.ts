/*
 * Admin: AI bağlantısını dener (anahtar doğru mu, model yanıt veriyor mu, kayıt düşüyor mu).
 * Tek kısa çağrı; aiUsage'e "selfTest" olarak düşer. Hangi modelin yanıt verdiğini de döndürür.
 */
import { z } from 'zod';
import { AiError, runTask } from '../ai/index.js';
import type { Ctx } from '../lib/context.js';
import { requireAdmin } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';

const Reply = z.object({ ok: z.boolean(), language: z.string() });

export async function aiSelfTest(ctx: Ctx) {
  const { uid } = requireAdmin(ctx);
  try {
    const out = await runTask({
      uid, task: 'selfTest',
      system: 'You are a health check. Reply only with the requested JSON.',
      input: 'Return {"ok": true, "language": "<ISO 639-1 code of this sentence>"} for: "Staj ilanı arıyorum."',
      schema: Reply,
    }, { env: ctx.env, db: ctx.db });
    return { ok: out.ok, language: out.language };
  } catch (e) {
    throw new ApiError('unavailable', e instanceof AiError ? `ai_${e.reason}` : 'ai_api_error');
  }
}
