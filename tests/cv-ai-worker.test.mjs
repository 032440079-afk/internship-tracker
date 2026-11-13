// Çalıştır: node --test tests/
import test from 'node:test';
import assert from 'node:assert';
import { handle, hits, SYSTEM_PROMPT } from '../worker/cv-ai-worker.js';

const ENV = { ALLOWED_ORIGINS: 'https://app.example', ALLOWED_EMAILS: 'ok@example.com', FIREBASE_API_KEY: 'k',
  LLM_BASE_URL: 'https://llm.example/v1/', LLM_MODEL: 'm', LLM_API_KEY: 'SECRET' };

const req = (o = {}) => new Request('https://w.example/', {
  method: o.method || 'POST',
  headers: Object.assign({ Origin: 'https://app.example', Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, o.headers),
  body: o.method === 'OPTIONS' ? undefined : JSON.stringify(o.body || { text: 'Ad Soyad\nExperience', lang: 'en', issues: ['layout'] }),
});

// firebase doğrulaması + LLM çağrısını taklit eden fetch
const fakeFetch = (user, llm) => async (url, init) => {
  if (url.includes('identitytoolkit')) return new Response(JSON.stringify(user ? { users: [user] } : { error: 'x' }), { status: user ? 200 : 400 });
  fakeFetch.calls.push({ url, init });
  return llm || new Response(JSON.stringify({ choices: [{ message: { content: '```\nAd Soyad\n```' } }] }), { status: 200 });
};
fakeFetch.calls = [];

test.beforeEach(() => { hits.clear(); fakeFetch.calls.length = 0; });

test('izinsiz origin reddedilir', async () => {
  const r = await handle(req({ headers: { Origin: 'https://evil.example' } }), ENV, fakeFetch({}));
  assert.strictEqual(r.status, 403);
});

test('OPTIONS ön kontrolü', async () => {
  const r = await handle(req({ method: 'OPTIONS' }), ENV, fakeFetch({}));
  assert.strictEqual(r.status, 204);
  assert.strictEqual(r.headers.get('Access-Control-Allow-Origin'), 'https://app.example');
});

test('belirteç yoksa 401, geçersizse 403', async () => {
  assert.strictEqual((await handle(req({ headers: { Authorization: '' } }), ENV, fakeFetch({}))).status, 401);
  assert.strictEqual((await handle(req(), ENV, fakeFetch(null))).status, 403);
});

test('e-posta doğrulanmamış ya da izinli listede değilse 403', async () => {
  assert.strictEqual((await handle(req(), ENV, fakeFetch({ localId: 'uid1234567890', email: 'ok@example.com', emailVerified: false }))).status, 403);
  assert.strictEqual((await handle(req(), ENV, fakeFetch({ localId: 'uid1234567890', email: 'baska@example.com', emailVerified: true }))).status, 403);
});

test('başarılı çağrı: anahtar yalnızca LLM isteğinde, CV <cv> içinde veri olarak, kod çiti temizlenir', async () => {
  const r = await handle(req(), ENV, fakeFetch({ localId: 'uid1234567890', email: 'OK@example.com', emailVerified: true }));
  assert.strictEqual(r.status, 200);
  const out = await r.json();
  assert.deepStrictEqual(out, { text: 'Ad Soyad' });
  const call = fakeFetch.calls[0];
  assert.strictEqual(call.url, 'https://llm.example/v1/chat/completions');
  assert.strictEqual(call.init.headers.Authorization, 'Bearer SECRET');
  const sent = JSON.parse(call.init.body);
  assert.ok(sent.messages[1].content.includes('<cv>\nAd Soyad\nExperience\n</cv>'));
  assert.strictEqual(sent.messages[0].content, SYSTEM_PROMPT);
  assert.ok(!JSON.stringify(out).includes('SECRET')); // anahtar yanıta sızmaz
});

test('çok uzun metin 413, boş metin 400', async () => {
  const user = { localId: 'uid1234567890', email: 'ok@example.com', emailVerified: true };
  assert.strictEqual((await handle(req({ body: { text: 'x'.repeat(20001) } }), ENV, fakeFetch(user))).status, 413);
  assert.strictEqual((await handle(req({ body: { text: '  ' } }), ENV, fakeFetch(user))).status, 400);
});

test('dakikada 5 istekten sonra 429', async () => {
  const user = { localId: 'uid1234567890', email: 'ok@example.com', emailVerified: true };
  for (let i = 0; i < 5; i++) assert.strictEqual((await handle(req(), ENV, fakeFetch(user))).status, 200);
  assert.strictEqual((await handle(req(), ENV, fakeFetch(user))).status, 429);
});

test('AI hizmeti hata verirse ayrıntı sızdırılmadan 502', async () => {
  const user = { localId: 'uid1234567890', email: 'ok@example.com', emailVerified: true };
  const r = await handle(req(), ENV, fakeFetch(user, new Response('secret upstream detail', { status: 500 })));
  assert.strictEqual(r.status, 502);
  assert.ok(!(await r.text()).includes('secret upstream detail'));
});
