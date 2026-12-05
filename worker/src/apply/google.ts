/*
 * Başvuru asistanının Google tarafı: kurucunun kendi hesabıyla (OAuth yenileme token'ı) Drive'daki CV'yi indirir ve
 * Gmail'de TASLAK oluşturur. Gönderme yetkisi istenmez (gmail.compose taslak yeter): son "Gönder" kullanıcının elinde.
 * Servis hesabı burada kullanılamaz; kişisel Gmail'e yalnızca kullanıcının verdiği OAuth izniyle yazılabilir.
 * Kurulum: worker/scripts/google-oauth.mjs (tek seferlik, yerelde).
 */
import type { Env } from '../env.js';
import { ApiError } from '../lib/http.js';

export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/gmail.compose', 'https://www.googleapis.com/auth/drive.readonly'];

let cached: { token: string; exp: number } | null = null;

export async function googleToken(env: Env, f: typeof fetch = fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REFRESH_TOKEN) {
    throw new ApiError('failed-precondition', 'gmail_not_configured');
  }
  const res = await f('https://oauth2.googleapis.com/token', {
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

export async function createGmailDraft(env: Env, msg: { to: string; subject: string; body: string; attachments?: Attachment[] }, f: typeof fetch = fetch) {
  const token = await googleToken(env, f);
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
