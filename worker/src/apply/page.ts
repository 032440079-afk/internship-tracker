/*
 * Kullanıcının yapıştırdığı tek bir ilan sayfasını okur ve düz metne çevirir. Toplu kazıma değildir; yalnızca
 * kurucunun kendi açtığı ilan. LinkedIn gibi giriş isteyen sayfalar okunamaz: o zaman ilan metni elle yapıştırılır.
 */
import { ApiError } from '../lib/http.js';

export const MAX_CHARS = 25_000;

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

export async function fetchJobText(url: string, f: typeof fetch = fetch): Promise<string> {
  let u: URL;
  try { u = new URL(url); } catch { throw new ApiError('invalid-argument', 'bad_url'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ApiError('invalid-argument', 'bad_url');
  let res: Response;
  try {
    res = await f(u.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; InternAssistant/1.0)', Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow', signal: AbortSignal.timeout(20_000),
    });
  } catch { throw new ApiError('unavailable', 'page_unreadable'); }
  if (!res.ok) throw new ApiError('unavailable', 'page_unreadable');
  const text = htmlToText(await res.text()).slice(0, MAX_CHARS);
  // Çoğu ilan sayfası JavaScript'le dolduğunda boş gelir: kullanıcıdan metni yapıştırması istenir
  if (text.length < 400) throw new ApiError('unavailable', 'page_unreadable');
  return text;
}
