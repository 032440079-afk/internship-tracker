/*
 * Sunucuya (Cloudflare Worker) tek giriş: POST <API>/call/<ad>, Firebase ID token'ı Authorization başlığında.
 * Sunucu hata nedenini kısa bir kodla döndürür (ör. "invite_used_up"); arayüz bunu errors.* metnine çevirir.
 * API adresi: yerelde 8787'deki yerel sunucu; yayında derleme sırasında VITE_API_URL (web/.env.production).
 */
import { firebase } from './firebase';

const API_URL: string = import.meta.env.DEV ? 'http://127.0.0.1:8787' : (import.meta.env.VITE_API_URL ?? '');

export class ApiError extends Error {
  constructor(public reason: string, public details?: unknown) { super(reason); }
}

export async function call<T = unknown>(name: string, data: Record<string, unknown> = {}): Promise<T> {
  let body: { result?: T; error?: { message?: string; details?: unknown } };
  try {
    const { auth } = await firebase();
    const token = await auth.currentUser?.getIdToken();
    const res = await fetch(`${API_URL}/call/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ data }),
    });
    body = await res.json();
  } catch {
    throw new ApiError('generic');
  }
  if (body.error) {
    const m = body.error.message;
    throw new ApiError(m && /^[a-z_]+$/.test(m) ? m : 'generic', body.error.details);
  }
  return body.result as T;
}

export function errorKey(e: unknown): string {
  return `errors.${e instanceof ApiError ? e.reason : 'generic'}`;
}
