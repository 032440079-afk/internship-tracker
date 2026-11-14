import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../lib/admin.js';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireVerified } from '../lib/guard.js';

// Doğrulanmış her hesap gönderebilir; yasaklanan kişi de (yasak mesajı "yanlışlık varsa geri bildirim gönder" diyor).
export const sendFeedback = onCall(async (req) => {
  const { uid, email } = requireVerified(req);
  await rateLimit(uid, 'feedback');
  const text = String(req.data?.text ?? '').trim();
  const page = String(req.data?.page ?? '').slice(0, 200);
  if (text.length < 3 || text.length > 4000) throw new HttpsError('invalid-argument', 'feedback_length');
  await db.collection('feedback').add({ uid, email, text, page, status: 'new', at: FieldValue.serverTimestamp() });
  await logEvent(uid, 'feedback_sent', { page });
  return { ok: true };
});
