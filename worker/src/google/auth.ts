/*
 * Firebase Auth yönetim işlemleri (Identity Toolkit REST): kullanıcıyı oku, claim yaz, oturumları iptal et, sil.
 * Emulator'da "Bearer owner" yeterli; canlıda servis hesabı token'ı.
 */
import type { Env } from '../env.js';
import { accessToken } from './token.js';

export interface AuthUser { uid: string; email?: string; emailVerified: boolean; customClaims: Record<string, unknown> }

export class AuthAdmin {
  private base: string;
  constructor(private env: Env) {
    const host = env.AUTH_EMULATOR_HOST ? `http://${env.AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
    this.base = `${host}/v1/projects/${env.FIREBASE_PROJECT_ID}`;
  }
  private async call<T>(op: string, body: unknown): Promise<T> {
    const token = this.env.AUTH_EMULATOR_HOST ? 'owner' : await accessToken(this.env.FIREBASE_SERVICE_ACCOUNT!);
    const res = await fetch(`${this.base}/${op}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`auth ${op} ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  }
  async getUser(uid: string): Promise<AuthUser | null> {
    const r = await this.call<{ users?: { localId: string; email?: string; emailVerified?: boolean; customAttributes?: string }[] }>('accounts:lookup', { localId: [uid] });
    const u = r.users?.[0];
    if (!u) return null;
    return { uid: u.localId, email: u.email, emailVerified: !!u.emailVerified, customClaims: u.customAttributes ? JSON.parse(u.customAttributes) : {} };
  }
  async setCustomUserClaims(uid: string, claims: Record<string, unknown>) {
    await this.call('accounts:update', { localId: uid, customAttributes: JSON.stringify(claims) });
  }
  /** Mevcut ID token'lar süresi dolana (en çok 1 saat) kadar geçerli kalır; yenileme reddedilir. */
  async revokeRefreshTokens(uid: string) {
    await this.call('accounts:update', { localId: uid, validSince: String(Math.floor(Date.now() / 1000)) });
  }
  async deleteUser(uid: string) {
    await this.call('accounts:delete', { localId: uid });
  }
}
