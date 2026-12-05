import type { Ctx } from '../lib/context.js';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireMember } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';

// İstemcinin kaydedebileceği olaylar. Liste dışı ad kabul edilmez (Firestore'u çöplüğe çevirmesin).
const CLIENT_EVENTS = new Set(['page_view', 'invite_link_copied', 'cover_letter_copied', 'job_apply_clicked', 'filter_used']);

export async function track(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = await requireMember(ctx);
  await rateLimit(ctx, uid, 'track');
  const name = String(data.name ?? '');
  if (!CLIENT_EVENTS.has(name)) throw new ApiError('invalid-argument', 'event_unknown');
  const raw = data.props && typeof data.props === 'object' ? (data.props as Record<string, unknown>) : {};
  // Yalnızca kısa düz değerler: kişisel veri ya da büyük yük taşınmasın
  const props = Object.fromEntries(Object.entries(raw).slice(0, 10)
    .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => [k.slice(0, 40), typeof v === 'string' ? v.slice(0, 200) : v]));
  logEvent(ctx, uid, name, props);
  return { ok: true };
}
