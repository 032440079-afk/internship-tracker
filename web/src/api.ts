/*
 * Sunucu fonksiyonlarına tek giriş. Sunucu hata nedenini kısa bir kodla döndürür (ör. "invite_used_up");
 * arayüz bunu locales'teki errors.* metnine çevirir.
 */
import { httpsCallable } from 'firebase/functions';
import { firebase } from './firebase';

export class ApiError extends Error {
  constructor(public reason: string, public details?: unknown) { super(reason); }
}

export async function call<T = unknown>(name: string, data: Record<string, unknown> = {}): Promise<T> {
  const { functions } = await firebase();
  try {
    const res = await httpsCallable(functions, name)(data);
    return res.data as T;
  } catch (e) {
    const err = e as { message?: string; details?: unknown };
    throw new ApiError(err.message && /^[a-z_]+$/.test(err.message) ? err.message : 'generic', err.details);
  }
}

export function errorKey(e: unknown): string {
  return `errors.${e instanceof ApiError ? e.reason : 'generic'}`;
}
