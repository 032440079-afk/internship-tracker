/*
 * Admin: AI bağlantısını dener (anahtar doğru mu, model yanıt veriyor mu, kayıt düşüyor mu).
 * Tek kısa Haiku çağrısı; maliyeti aiUsage'e "selfTest" olarak düşer.
 */
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { ANTHROPIC_API_KEY, AiError, runTask } from '../ai/index.js';
import { requireAdmin } from '../lib/guard.js';

const Reply = z.object({ ok: z.boolean(), language: z.string() });

export const aiSelfTest = onCall({ secrets: [ANTHROPIC_API_KEY] }, async (req) => {
  const { uid } = requireAdmin(req);
  try {
    const out = await runTask({
      uid, task: 'selfTest',
      system: 'You are a health check. Reply only with the requested JSON.',
      input: 'Return {"ok": true, "language": "<ISO 639-1 code of this sentence>"} for: "Staj ilanı arıyorum."',
      schema: Reply,
    });
    return { ok: out.ok, language: out.language };
  } catch (e) {
    throw new HttpsError('unavailable', e instanceof AiError ? `ai_${e.reason}` : 'ai_api_error');
  }
});
