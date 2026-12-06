/*
 * Başvuru asistanının Google tarafı. Eskiden yalnızca kurucunun hesabı vardı (env'deki yenileme token'ı); artık her
 * üye kendi Google hesabını OAuth ile bağlar (kullanıcı kararı 2026-12-06) ve taslak KENDİ Gmail'inde açılır.
 * İstenen tek Gmail izni gmail.compose (taslak oluşturma); gönderme, okuma, silme yok: son "Gönder" kişinin elinde.
 * Kişinin yenileme token'ı yalnızca sunucunun okuduğu googleTokens/{uid} belgesinde durur (kurallarda istemciye kapalı).
 * Kurucunun env token'ı (gmail.compose + drive.readonly, worker/scripts/google-oauth.mjs) yalnızca admin için yedek.
 */
import type { Env } from '../env.js';
import { b64url } from '../google/b64.js';
import type { Firestore } from '../google/firestore.js';
import { ApiError } from '../lib/http.js';

export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/gmail.compose', 'https://www.googleapis.com/auth/drive.readonly'];
/** Üyelerden istenen izinler: taslak oluşturma + hangi hesabın bağlandığını göstermek için e-posta adresi */
export const USER_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/gmail.compose'];
const COMPOSE = 'https://www.googleapis.com/auth/gmail.compose';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const STATE_TTL_MS = 10 * 60 * 1000;
export const tokenPath = (uid: string) => `googleTokens/${uid}`;
const statePath = (state: string) => `googleStates/${state}`;

let cached: { token: string; exp: number } | null = null;

/** Kurucunun (env) erişim token'ı: yalnızca admin yedeği ve Drive'daki CV için */
export async function googleToken(env: Env, f: typeof fetch = fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REFRESH_TOKEN) {
    throw new ApiError('failed-precondition', 'gmail_not_configured');
  }
  const res = await f(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET, refresh_token: env.GOOGLE_OAUTH_REFRESH_TOKEN,
    }),
  });
  if (!res.ok) throw new ApiError('unavailable', 'gmail_auth_failed');
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, exp: now + j.expires_in };
  return j.access_token;
}

export const userOAuthConfigured = (env: Env) => !!(env.GOOGLE_WEB_CLIENT_ID && env.GOOGLE_WEB_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI);
/** Google'dan dönüşte yönlendirilecek site: SITE_URL, yoksa izinli ilk köken */
export const siteUrl = (env: Env) => (env.SITE_URL || env.ALLOWED_ORIGINS.split(',')[0] || '').trim().replace(/\/$/, '');

/** İzin ekranının adresi. state tek kullanımlık, 10 dakika geçerli ve uid'e bağlı (CSRF ve hesap karışmasına karşı). */
export async function startUserOAuth(env: Env, db: Firestore, uid: string, email: string, now = Date.now()): Promise<string> {
  if (!userOAuthConfigured(env)) throw new ApiError('failed-precondition', 'google_not_configured');
  const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
  await db.batch().create(statePath(state), { uid, expiresAt: new Date(now + STATE_TTL_MS) }).commit();
  const q = new URLSearchParams({
    client_id: env.GOOGLE_WEB_CLIENT_ID!, redirect_uri: env.GOOGLE_REDIRECT_URI!, response_type: 'code',
    scope: USER_SCOPES.join(' '), access_type: 'offline', prompt: 'consent', state,
    ...(email ? { login_hint: email } : {}),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** state'i tüketir (bir kez kullanılır) ve sahibinin uid'ini döndürür; geçersiz ya da süresi dolmuşsa null */
export async function consumeState(db: Firestore, state: string, now = Date.now()): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(state)) return null;
  return db.runTransaction(async (tx) => {
    const s = await tx.get(statePath(state));
    if (!s.exists) return null;
    tx.delete(statePath(state));
    const exp = s.get('expiresAt');
    const t = exp instanceof Date ? exp.getTime() : typeof exp === 'string' ? Date.parse(exp) : 0;
    return t > now ? String(s.get('uid') ?? '') || null : null;
  });
}

/** id_token'daki e-posta: token doğrudan Google'dan TLS ile geldi, imza yeniden doğrulanmaz; yalnızca gösterim için */
export function emailFromIdToken(idToken: string | undefined): string | null {
  try {
    const p = JSON.parse(atob((idToken ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { email?: string };
    return typeof p.email === 'string' ? p.email : null;
  } catch { return null; }
}

/**
 * Google'dan dönen kodu token'a çevirir ve yenileme token'ını saklar. Kişi izin ekranında gmail.compose kutusunu
 * kaldırdıysa bağlantı kurulmaz ('scope').
 */
export async function finishUserOAuth(env: Env, db: Firestore, uid: string, code: string, f: typeof fetch = fetch): Promise<'ok' | 'scope' | 'failed'> {
  const res = await f(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, client_id: env.GOOGLE_WEB_CLIENT_ID!,
      client_secret: env.GOOGLE_WEB_CLIENT_SECRET!, redirect_uri: env.GOOGLE_REDIRECT_URI!,
    }),
  });
  if (!res.ok) return 'failed';
  const j = (await res.json()) as { refresh_token?: string; scope?: string; id_token?: string };
  if (!String(j.scope ?? '').split(' ').includes(COMPOSE)) return 'scope';
  if (!j.refresh_token) return 'failed';
  await db.batch().set(tokenPath(uid), {
    uid, refreshToken: j.refresh_token, scope: j.scope, email: emailFromIdToken(j.id_token), connectedAt: new Date(),
  }).commit();
  return 'ok';
}

/** Bağlı hesabın e-postası (profil ekranı için); bağlı değilse null */
export async function userGoogle(db: Firestore, uid: string): Promise<{ connected: boolean; email: string | null }> {
  const s = await db.get(tokenPath(uid));
  return { connected: s.exists, email: s.exists ? ((s.get('email') as string | null) ?? null) : null };
}

/** Kişinin erişim token'ı. İzin Google tarafında geri alınmışsa kayıt silinir ve yeniden bağlanması istenir. */
export async function userAccessToken(env: Env, db: Firestore, uid: string, f: typeof fetch = fetch): Promise<string | null> {
  const s = await db.get(tokenPath(uid));
  if (!s.exists) return null;
  const res = await f(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: env.GOOGLE_WEB_CLIENT_ID ?? '',
      client_secret: env.GOOGLE_WEB_CLIENT_SECRET ?? '', refresh_token: String(s.get('refreshToken') ?? ''),
    }),
  });
  if (res.status === 400 || res.status === 401) {
    await db.batch().delete(tokenPath(uid)).commit();
    throw new ApiError('failed-precondition', 'google_reconnect');
  }
  if (!res.ok) throw new ApiError('unavailable', 'gmail_auth_failed');
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Bağlantıyı keser: Google'da izni geri alır (başarısız olsa da) ve token'ı siler */
export async function disconnectUser(db: Firestore, uid: string, f: typeof fetch = fetch) {
  const s = await db.get(tokenPath(uid));
  if (!s.exists) return;
  await f(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(String(s.get('refreshToken') ?? ''))}`, { method: 'POST' }).catch(() => null);
  await db.batch().delete(tokenPath(uid)).commit();
}

export interface Attachment { filename: string; mimeType: string; data: Uint8Array }

export async function driveFile(env: Env, fileId: string, f: typeof fetch = fetch): Promise<Attachment> {
  const token = await googleToken(env, f);
  const auth = { Authorization: `Bearer ${token}` };
  const meta = await f(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=name,mimeType`, { headers: auth });
  if (!meta.ok) throw new ApiError('not-found', 'cv_not_found');
  const m = (await meta.json()) as { name: string; mimeType: string };
  const body = await f(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, { headers: auth });
  if (!body.ok) throw new ApiError('not-found', 'cv_not_found');
  return { filename: m.name, mimeType: m.mimeType, data: new Uint8Array(await body.arrayBuffer()) };
}

function b64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const b64Text = (t: string) => b64(new TextEncoder().encode(t));
/** Başlıkta Türkçe karakter olabilir (ör. "Doğru"): RFC 2047 kodlaması */
const encodeHeader = (t: string) => (/^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${b64Text(t)}?=`);
const wrap76 = (s: string) => s.replace(/.{1,76}/g, '$&\r\n');

/** RFC 2822 ileti: düz metin gövde (UTF-8) + ekler. Gmail API ham iletiyi base64url ister. */
export function buildMime(o: { to: string; subject: string; body: string; attachments?: Attachment[] }, boundary = `b_${crypto.randomUUID()}`): string {
  const head = [`To: ${o.to}`, `Subject: ${encodeHeader(o.subject)}`, 'MIME-Version: 1.0'];
  const text = ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(b64Text(o.body))];
  if (!o.attachments?.length) return [...head, ...text].join('\r\n');
  const parts = [`--${boundary}`, ...text];
  for (const a of o.attachments) {
    parts.push(`--${boundary}`, `Content-Type: ${a.mimeType}; name="${encodeHeader(a.filename)}"`,
      `Content-Disposition: attachment; filename="${encodeHeader(a.filename)}"`, 'Content-Transfer-Encoding: base64', '', wrap76(b64(a.data)));
  }
  parts.push(`--${boundary}--`, '');
  return [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, '', ...parts].join('\r\n');
}

/** Taslağı, token'ı verilen hesabın Gmail'inde oluşturur (kişinin kendi token'ı ya da admin için env yedeği) */
export async function createGmailDraft(token: string, msg: { to: string; subject: string; body: string; attachments?: Attachment[] }, f: typeof fetch = fetch) {
  const raw = b64Text(buildMime(msg)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const res = await f('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { raw } }),
  });
  if (!res.ok) throw new ApiError('unavailable', 'gmail_draft_failed');
  const j = (await res.json()) as { id: string; message?: { id?: string } };
  return { draftId: j.id, link: `https://mail.google.com/mail/u/0/#drafts?compose=${j.message?.id ?? ''}` };
}
