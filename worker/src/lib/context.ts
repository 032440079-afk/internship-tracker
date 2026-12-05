import type { Env } from '../env.js';
import { usingEmulator } from '../env.js';
import { AuthAdmin } from '../google/auth.js';
import { Firestore } from '../google/firestore.js';
import { verifyIdToken, type IdClaims } from '../google/idtoken.js';

/** Bir isteğin bağlamı: veritabanı, Auth yönetimi, doğrulanmış token (varsa), istemci IP'si. */
export interface Ctx {
  env: Env;
  db: Firestore;
  auth: AuthAdmin;
  claims: IdClaims | null;
  ip: string;
  /** Yanıttan sonra arka planda sürecek işler (olay kaydı gibi) */
  waitUntil: (p: Promise<unknown>) => void;
}

export async function makeCtx(req: Request, env: Env, waitUntil: Ctx['waitUntil']): Promise<Ctx> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const claims = token ? await verifyIdToken(token, env.FIREBASE_PROJECT_ID, usingEmulator(env)) : null;
  return {
    env, claims, waitUntil,
    db: new Firestore(env),
    auth: new AuthAdmin(env),
    ip: req.headers.get('CF-Connecting-IP') ?? req.headers.get('X-Forwarded-For')?.split(',')[0].trim() ?? 'unknown',
  };
}
