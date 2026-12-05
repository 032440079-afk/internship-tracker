// Testlerde Worker'ı sunucu açmadan doğrudan çağırır (derlenmiş lib/index.js); Firestore ve Auth emulator'ı kullanır.
import worker from '../lib/index.js';
import { Firestore } from '../lib/google/firestore.js';
import { AuthAdmin } from '../lib/google/auth.js';

export const PROJECT = 'demo-intern';
export const ENV = {
  FIREBASE_PROJECT_ID: PROJECT,
  ALLOWED_ORIGINS: 'http://localhost:5173',
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080',
  AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099',
};
export const db = new Firestore(ENV);
export const auth = new AuthAdmin(ENV);
export const ctxFor = () => ({ env: ENV, db, auth, claims: null, ip: 'test', waitUntil: () => {} });

const AUTH = `http://${ENV.AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1`;
const PASSWORD = 'emulator-only-123';

export async function call(name, tok, data = {}, headers = {}) {
  const res = await worker.fetch(new Request(`http://api.test/call/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...headers },
    body: JSON.stringify({ data }),
  }), ENV);
  const body = await res.json();
  if (body.error) return { error: body.error.message, status: body.error.status, http: res.status };
  return body.result;
}

export async function token(email) {
  const r = await fetch(`${AUTH}/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  }).then((x) => x.json());
  return r.idToken;
}

/** Emulator'da kullanıcı aç (doğrulanmış/doğrulanmamış, admin claim'li), giriş token'ı ile döndür. */
export async function user(email, { verified = true, admin = false } = {}) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=demo-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  }).then((x) => x.json());
  const uid = r.localId;
  const attrs = { localId: uid, emailVerified: verified };
  if (admin) attrs.customAttributes = JSON.stringify({ admin: true });
  await fetch(`http://${ENV.AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify(attrs),
  });
  return { uid, email, token: await token(email) };
}

/** Kuralları istemci gibi sınamak: kullanıcının token'ıyla Firestore REST okuması → HTTP durum kodu */
export const read = (path, tok) =>
  fetch(`http://${ENV.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { headers: { Authorization: `Bearer ${tok}` } }).then((r) => r.status);
