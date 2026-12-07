/*
 * Intern API (Cloudflare Worker). Eskiden Firebase Cloud Functions'tı; Blaze planı açılmadığı için (2026-11-14)
 * ücretsiz Cloudflare Workers'a taşındı. Firestore ve Auth'a REST ile, servis hesabıyla gidilir.
 *
 *   POST /call/<ad>   gövde {data}, başlık Authorization: Bearer <Firebase ID token>  → {result} | {error}
 *   GET  /health      ayakta mı
 *   POST /internal/parseListing  gece hattının ilan ayrıştırması (JOB_PARSE_KEY ile)
 *   GET  /google/callback  Google izin ekranından dönüş (kişinin Gmail bağlantısı), siteye yönlendirir
 */
import type { Env } from './env.js';
import { makeCtx, type Ctx } from './lib/context.js';
import { ApiError } from './lib/http.js';
import { join } from './handlers/join.js';
import { checkInvite, createInvites, disableInvite } from './handlers/invites.js';
import { approveCodeCorrection, schoolDepartments, updateStudentInfo } from './handlers/profile.js';
import { sendFeedback } from './handlers/feedback.js';
import { track } from './handlers/events.js';
import { deleteAccount } from './handlers/account.js';
import { setUserStatus } from './handlers/admin.js';
import { aiSelfTest } from './handlers/ai.js';
import { adminTranslateGaps } from './handlers/gaps.js';
import { assistantAnalyze, assistantApprove, assistantDraft, assistantList, assistantProfileGet, assistantProfileSave, assistantSetStatus, assistantHumanize, assistantDocUpload, assistantDocGet, assistantDocDelete, googleAuthUrl, googleDisconnect, consentAccept } from './handlers/assistant.js';
import { consumeState, finishUserOAuth, siteUrl } from './apply/google.js';
import { Firestore } from './google/firestore.js';
import { parseListing } from './handlers/listings.js';

type Handler = (ctx: Ctx, data: Record<string, unknown>) => Promise<unknown>;

export const HANDLERS: Record<string, Handler> = {
  join, checkInvite, createInvites, disableInvite, schoolDepartments, updateStudentInfo, approveCodeCorrection,
  sendFeedback, track, deleteAccount, setUserStatus, aiSelfTest, adminTranslateGaps,
  assistantProfileGet, assistantProfileSave, assistantAnalyze, assistantDraft, assistantApprove, assistantSetStatus, assistantList, assistantHumanize, assistantDocUpload, assistantDocGet, assistantDocDelete,
  googleAuthUrl, googleDisconnect, consentAccept,
  ping: async (ctx) => {
    if (!ctx.claims) throw new ApiError('unauthenticated', 'not_signed_in');
    return { ok: true, uid: ctx.claims.uid };
  },
};

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

/**
 * Google'dan dönüş. Oturum token'ı burada yok (tarayıcı yönlendirmesi): kimlik, izni başlatan üyeye bağlı tek
 * kullanımlık state'ten gelir. Sonuç siteye ?google=ok|denied|scope|failed olarak döner; hata ayrıntısı verilmez.
 */
async function googleCallback(url: URL, env: Env): Promise<Response> {
  const back = (r: string) => Response.redirect(`${siteUrl(env)}/belgelerim?google=${r}`, 302);
  const db = new Firestore(env);
  const uid = await consumeState(db, url.searchParams.get('state') ?? '').catch(() => null);
  if (!uid) return back('failed');
  if (url.searchParams.get('error')) return back('denied');
  const code = url.searchParams.get('code');
  if (!code) return back('failed');
  return back(await finishUserOAuth(env, db, uid, code).catch(() => 'failed' as const));
}

function json(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

export default {
  async fetch(req: Request, env: Env, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(req.url);
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: h['Access-Control-Allow-Origin'] ? 204 : 403, headers: h });
    if (req.method === 'GET' && url.pathname === '/health') return json({ ok: true }, 200, h);
    if (req.method === 'GET' && url.pathname === '/google/callback') return googleCallback(url, env);
    // Gece hattı (sunucudan sunucuya, tarayıcı değil): CORS yok, kimlik ortak anahtar
    if (req.method === 'POST' && url.pathname === '/internal/parseListing') {
      try {
        return json({ result: await parseListing(req, env) }, 200, {});
      } catch (e) {
        if (e instanceof ApiError) return json({ error: { status: e.status.toUpperCase().replace('-', '_'), message: e.message } }, e.http, {});
        console.error('parseListing', e instanceof Error ? e.stack : String(e));
        return json({ error: { status: 'INTERNAL', message: 'generic' } }, 500, {});
      }
    }

    const m = /^\/call\/([A-Za-z]+)$/.exec(url.pathname);
    const handler = m && req.method === 'POST' ? HANDLERS[m[1]] : undefined;
    if (!handler) return json({ error: { status: 'NOT_FOUND', message: 'not_found' } }, 404, h);
    // Tarayıcıdan gelen ve izinli olmayan köken: başka sitelerin bu API'yi kullanıcı adına çağırmasını engeller
    if (req.headers.get('Origin') && !h['Access-Control-Allow-Origin']) return json({ error: { status: 'PERMISSION_DENIED', message: 'origin_not_allowed' } }, 403, {});

    const pending: Promise<unknown>[] = [];
    const waitUntil = (p: Promise<unknown>) => (ctx ? ctx.waitUntil(p) : pending.push(p));
    try {
      const body = (await req.json().catch(() => ({}))) as { data?: unknown };
      const data = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
      const c = await makeCtx(req, env, waitUntil);
      const result = await handler(c, data);
      await Promise.all(pending);
      return json({ result }, 200, h);
    } catch (e) {
      await Promise.all(pending);
      if (e instanceof ApiError) {
        return json({ error: { status: e.status.toUpperCase().replace('-', '_'), message: e.message, details: e.details } }, e.http, h);
      }
      console.error('beklenmeyen hata', m![1], e instanceof Error ? e.stack : String(e));
      return json({ error: { status: 'INTERNAL', message: 'generic' } }, 500, h);
    }
  },
};
