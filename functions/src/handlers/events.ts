import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireMember } from '../lib/guard.js';

// İstemcinin kaydedebileceği olaylar. Liste dışı ad kabul edilmez (Firestore'u çöplüğe çevirmesin).
const CLIENT_EVENTS = new Set(['page_view', 'invite_link_copied', 'cover_letter_copied', 'job_apply_clicked', 'filter_used']);

export const track = onCall(async (req) => {
  const { uid } = await requireMember(req);
  await rateLimit(uid, 'track');
  const name = String(req.data?.name ?? '');
  if (!CLIENT_EVENTS.has(name)) throw new HttpsError('invalid-argument', 'event_unknown');
  const raw = req.data?.props && typeof req.data.props === 'object' ? req.data.props : {};
  // Yalnızca kısa düz değerler: kişisel veri ya da büyük yük taşınmasın
  const props = Object.fromEntries(Object.entries(raw).slice(0, 10)
    .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => [k.slice(0, 40), typeof v === 'string' ? v.slice(0, 200) : v]));
  await logEvent(uid, name, props);
  return { ok: true };
});
