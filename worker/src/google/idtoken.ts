/*
 * Firebase ID token doğrulama (firebase-admin verifyIdToken'ın karşılığı): RS256 imza Google'ın securetoken
 * anahtarlarıyla, ayrıca aud/iss/exp/iat/sub kontrolü. Emulator token'ları imzasızdır; yalnızca emulator
 * değişkenleri doluyken kabul edilir (canlıda asla).
 */
import { fromB64url } from './b64.js';

export interface IdClaims {
  sub: string; uid: string; email?: string; email_verified?: boolean; member?: boolean; admin?: boolean;
  [k: string]: unknown;
}

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwks: { keys: Record<string, CryptoKey>; exp: number } | null = null;

async function keyFor(kid: string): Promise<CryptoKey | undefined> {
  if (!jwks || jwks.exp < Date.now()) {
    const res = await fetch(JWKS_URL);
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    const body = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const keys: Record<string, CryptoKey> = {};
    for (const k of body.keys) {
      keys[k.kid] = await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    }
    jwks = { keys, exp: Date.now() + maxAge * 1000 };
  }
  return jwks.keys[kid];
}

export async function verifyIdToken(token: string, projectId: string, emulator: boolean): Promise<IdClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(fromB64url(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  } catch {
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== 'string' || !payload.sub) return null;
  if (!emulator) {
    if (header.alg !== 'RS256' || !header.kid) return null;
    if (typeof payload.exp !== 'number' || payload.exp < now) return null;
    if (typeof payload.iat !== 'number' || payload.iat > now + 300) return null;
    const key = await keyFor(header.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
  }
  return { ...(payload as object), sub: payload.sub as string, uid: payload.sub as string } as IdClaims;
}
