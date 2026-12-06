/*
 * Admin: eski hattın CV uyum kayıtlarındaki (matches) "Eksik" maddelerini Türkçe ve İngilizceye çevirir.
 * Eskiden eksikler ilanın dilinde (çoğu Almanca) yazılıyordu; artık gece hattı iki dilde yazıyor (lib/application.py),
 * bu uç önceki kayıtları bir kez düzeltmek için. Sayfa sayfa çalışır (Worker alt istek sınırı): istemci
 * nextPageToken bitene kadar çağırır. Zaten missingEn'i olan kayıtlar atlanır, yani yeniden çağırmak güvenli.
 * AI'a yalnızca ilan şartı parçaları gider (kişisel veri yok); her çağrı aiUsage'e düşer.
 */
import { z } from 'zod';
import { AiError, runTask } from '../ai/index.js';
import type { Ctx } from '../lib/context.js';
import { requireAdmin } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';
import { decodeFields, type FsValue } from '../google/firestore.js';

const PAGE = 150;
const CHUNK = 80;

const Out = z.object({
  items: z.array(z.object({ en: z.string().max(120), tr: z.string().max(120) })),
});

export const GAPS_SYSTEM = `You translate short internship requirement fragments for a bilingual (English/Turkish) job board.
Each input line is "<n>. <fragment>"; fragments may be cut off mid-word (they were truncated at 40 characters) and may be
in German, French, Italian, English or Turkish. For every line return {"en": ..., "tr": ...} in the same order and count:
"en" fully in English, "tr" fully in Turkish, both short (under 40 characters if possible). Never leave German or French
words; keep tool names as written (SAP, Excel, Power BI). If a fragment is cut off, translate what is there.`;

type Gap = { missing?: unknown; missingEn?: unknown };
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const needs = (g?: Gap) => !!g && strs(g.missing).length > 0 && !Array.isArray(g.missingEn);

export async function adminTranslateGaps(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = requireAdmin(ctx);
  const token = typeof data.pageToken === 'string' ? data.pageToken : '';
  const q = `?pageSize=${PAGE}${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
  const page = await ctx.db.request<{ documents?: { name: string; fields?: Record<string, FsValue> }[]; nextPageToken?: string }>(
    `/matches${q}`, undefined, 'GET');
  const docs = (page.documents ?? []).map((d) => ({ path: d.name.split('/documents/')[1], data: decodeFields(d.fields ?? {}) }));

  // Çevrilecek benzersiz maddeler
  const todo = docs.filter((d) => needs(d.data as Gap) || needs(d.data.p1 as Gap));
  const uniq = [...new Set(todo.flatMap((d) => [
    ...(needs(d.data as Gap) ? strs(d.data.missing) : []),
    ...(needs(d.data.p1 as Gap) ? strs((d.data.p1 as Gap).missing) : []),
  ]))];
  const map = new Map<string, { en: string; tr: string }>();
  for (let i = 0; i < uniq.length; i += CHUNK) {
    const part = uniq.slice(i, i + CHUNK);
    let out: z.infer<typeof Out>;
    try {
      out = await runTask({
        uid, task: 'translateGaps', system: GAPS_SYSTEM, schema: Out, meta: { feature: 'matches' },
        input: part.map((s, k) => `${k + 1}. ${s}`).join('\n'),
      }, { env: ctx.env, db: ctx.db });
    } catch (e) {
      throw new ApiError('unavailable', e instanceof AiError ? `ai_${e.reason}` : 'ai_api_error');
    }
    if (out.items.length !== part.length) throw new ApiError('unavailable', 'ai_count_mismatch');
    part.forEach((s, k) => map.set(s, out.items[k]));
  }

  const batch = ctx.db.batch();
  const tr = (xs: string[]) => xs.map((s) => map.get(s)?.tr || s);
  const en = (xs: string[]) => xs.map((s) => map.get(s)?.en || s);
  for (const d of todo) {
    const upd: Record<string, unknown> = {};
    if (needs(d.data as Gap)) { const m = strs(d.data.missing); upd.missing = tr(m); upd.missingEn = en(m); }
    const p1 = d.data.p1 as Gap | undefined;
    if (needs(p1)) { const m = strs(p1!.missing); upd['p1.missing'] = tr(m); upd['p1.missingEn'] = en(m); }
    batch.update(d.path, upd);
  }
  await batch.commit();
  return { scanned: docs.length, updated: todo.length, translated: uniq.length, nextPageToken: page.nextPageToken ?? null };
}
