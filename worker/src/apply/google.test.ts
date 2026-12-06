import { describe, expect, test } from 'vitest';
import type { Env } from '../env.js';
import type { Firestore } from '../google/firestore.js';
import { emailFromIdToken, finishUserOAuth, USER_SCOPES } from './google.js';
import { draftSystem } from './prompts.js';
import { withDefaults } from './criteria.js';

const env = { GOOGLE_WEB_CLIENT_ID: 'c', GOOGLE_WEB_CLIENT_SECRET: 's', GOOGLE_REDIRECT_URI: 'https://api/cb' } as Env;
/** Yalnızca yazılanı toplayan sahte Firestore */
function fakeDb() {
  const writes: Record<string, unknown> = {};
  const batch = { set(p: string, d: unknown) { writes[p] = d; return batch; }, commit: async () => {} };
  return { db: { batch: () => batch } as unknown as Firestore, writes };
}
const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
const idToken = (o: object) => `x.${btoa(JSON.stringify(o)).replace(/=+$/, '')}.y`;

describe('kişiye özel Google bağlantısı', () => {
  test('istenen izinler yalnızca taslak oluşturma ve e-posta adresi', () => {
    expect(USER_SCOPES).toEqual(['openid', 'email', 'https://www.googleapis.com/auth/gmail.compose']);
  });
  test('gmail.compose verildiyse yenileme token\'ı ve e-posta saklanır', async () => {
    const { db, writes } = fakeDb();
    const r = await finishUserOAuth(env, db, 'u1', 'kod', reply({
      refresh_token: 'rt', scope: 'openid https://www.googleapis.com/auth/gmail.compose', id_token: idToken({ email: 'a@gmail.com' }),
    }));
    expect(r).toBe('ok');
    expect(writes['googleTokens/u1']).toMatchObject({ uid: 'u1', refreshToken: 'rt', email: 'a@gmail.com' });
  });
  test('kişi Gmail kutusunu kaldırdıysa bağlantı kurulmaz', async () => {
    const { db, writes } = fakeDb();
    expect(await finishUserOAuth(env, db, 'u1', 'kod', reply({ refresh_token: 'rt', scope: 'openid email' }))).toBe('scope');
    expect(writes).toEqual({});
  });
  test('bozuk id_token e-postayı null yapar', () => {
    expect(emailFromIdToken('bozuk')).toBeNull();
    expect(emailFromIdToken(undefined)).toBeNull();
  });
});

describe('taslak talimatı kişiye özel', () => {
  const base = { hostType: 'company' as const, criteria: withDefaults({}), facts: '', signature: 'Ad Soyad' };
  test('cinsiyet varsaymaz, kurucunun sabit son tarihi yok', () => {
    const s = draftSystem(base);
    expect(s).not.toMatch(/\bHe would\b|\bHis\b|5 January 2027/);
    expect(s).not.toContain('deadline');
  });
  test('son tarih verildiyse e-postaya girer', () => {
    expect(draftSystem({ ...base, deadline: '2027-01-05' })).toContain("My university's application deadline is 5 January 2027");
  });
});
