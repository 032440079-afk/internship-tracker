// Çalıştır: node --test tests/
// Paddle webhook'u, abonelik kaydı, Pro'ya bağlı AI erişimi ve müşteri portalı.
import test from 'node:test';
import assert from 'node:assert';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { handle, hits, verifyPaddleSignature, validUntilFor, _resetTokenCache } from '../worker/cv-ai-worker.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { project_id: 'proj', client_email: 'sa@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const SECRET = 'pdl_ntfset_test';
const ENV = {
  ALLOWED_ORIGINS: 'https://app.example', ALLOWED_EMAILS: 'owner@example.com', FIREBASE_API_KEY: 'k',
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify(SA), LLM_BASE_URL: 'https://llm.example/v1', LLM_MODEL: 'm', LLM_API_KEY: 'LLMSECRET',
  PADDLE_WEBHOOK_SECRET: SECRET, PADDLE_API_KEY: 'PADDLESECRET', PADDLE_ENV: 'sandbox', PADDLE_PRICE_IDS: 'pri_month,pri_quarter',
};
const UID = 'abcDEF1234567890';

// Sahte Google/Firestore/Paddle/LLM: belgeler bellekte tutulur
let db, calls, llmFails = false;
function backend(user) {
  return async (url, init = {}) => {
    calls.push({ url, init });
    if (url.includes('identitytoolkit')) return new Response(JSON.stringify(user ? { users: [user] } : {}), { status: user ? 200 : 400 });
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.match(init.body, /assertion=[\w-]+\.[\w-]+\.[\w-]+$/);  // imzalı JWT
      return new Response(JSON.stringify({ access_token: 'gtok', expires_in: 3600 }));
    }
    if (url.startsWith('https://firestore.googleapis.com/')) {
      assert.strictEqual(init.headers.Authorization, 'Bearer gtok');
      const [path, query] = url.split('/documents/')[1].split('?');
      if (init.method === 'DELETE') { delete db[path]; return new Response('{}'); }
      if (init.method === 'PATCH') {
        if (query === 'currentDocument.exists=false' && db[path]) return new Response('{"error":{"status":"ALREADY_EXISTS"}}', { status: 409 });
        db[path] = JSON.parse(init.body).fields; return new Response('{}');
      }
      return db[path] ? new Response(JSON.stringify({ fields: db[path] })) : new Response('{}', { status: 404 });
    }
    if (url.includes('/portal-sessions')) return new Response(JSON.stringify({ data: { urls: { general: { overview: 'https://customer-portal.paddle.com/cpl_x' } } } }));
    if (url.includes('/chat/completions')) return llmFails ? new Response('x', { status: 500 }) : new Response(JSON.stringify({ choices: [{ message: { content: 'Ad Soyad' } }] }));
    throw new Error('beklenmeyen istek ' + url);
  };
}
test.beforeEach(() => { db = {}; calls = []; llmFails = false; hits.clear(); _resetTokenCache(); });

const sign = (body, ts = Math.floor(Date.now() / 1000), secret = SECRET) => `ts=${ts};h1=${createHmac('sha256', secret).update(ts + ':' + body).digest('hex')}`;
function event(over = {}, data = {}) {
  return JSON.stringify(Object.assign({
    event_id: 'evt_1', event_type: 'subscription.activated', occurred_at: '2026-11-13T10:00:00Z',
    data: Object.assign({
      id: 'sub_1', status: 'active', customer_id: 'ctm_1', custom_data: { uid: UID },
      items: [{ price: { id: 'pri_month' } }], current_billing_period: { starts_at: '2026-11-13T10:00:00Z', ends_at: '2026-12-13T10:00:00Z' },
    }, data),
  }, over));
}
const hook = (body, sig = sign(body)) => new Request('https://w.example/paddle/webhook', { method: 'POST', headers: { 'Paddle-Signature': sig }, body });

test('imza doğrulaması: doğru, yanlış anahtar, eski zaman, bozuk başlık', async () => {
  const body = '{"a":1}';
  assert.ok(await verifyPaddleSignature(sign(body), body, SECRET));
  assert.ok(!(await verifyPaddleSignature(sign(body, undefined, 'baska'), body, SECRET)));
  assert.ok(!(await verifyPaddleSignature(sign(body, Math.floor(Date.now() / 1000) - 3600), body, SECRET)));
  assert.ok(!(await verifyPaddleSignature('ts=abc;h1=00', body, SECRET)));
  assert.ok(!(await verifyPaddleSignature(sign(body), body + ' ', SECRET)));  // gövde değişmiş
  // anahtar yenilenirken iki h1 gelebilir
  const ts = Math.floor(Date.now() / 1000);
  const two = `ts=${ts};h1=${'0'.repeat(64)};h1=${createHmac('sha256', SECRET).update(ts + ':' + body).digest('hex')}`;
  assert.ok(await verifyPaddleSignature(two, body, SECRET));
});

test('erişim süresi abonelik durumuna göre', () => {
  const sub = s => ({ status: s, current_billing_period: { ends_at: '2026-12-13T10:00:00Z' } });
  const now = Date.parse('2026-11-20T00:00:00Z');
  assert.strictEqual(validUntilFor(sub('active'), now).toISOString(), '2026-12-13T10:00:00.000Z');
  assert.strictEqual(validUntilFor(sub('past_due'), now).toISOString(), '2026-11-27T00:00:00.000Z');
  assert.strictEqual(validUntilFor(sub('canceled'), now).getTime(), now);
  assert.strictEqual(validUntilFor(sub('paused'), now).getTime(), now);
});

test('imzasız webhook reddedilir, Firestore\'a yazılmaz', async () => {
  const r = await handle(hook(event(), 'ts=1;h1=00'), ENV, backend());
  assert.strictEqual(r.status, 401);
  assert.deepStrictEqual(db, {});
});

test('geçerli abonelik olayı entitlements/{uid} yazar', async () => {
  const r = await handle(hook(event()), ENV, backend());
  assert.strictEqual(r.status, 200);
  const doc = db['entitlements/' + UID];
  assert.strictEqual(doc.plan.stringValue, 'pro');
  assert.strictEqual(doc.status.stringValue, 'active');
  assert.strictEqual(doc.validUntil.timestampValue, '2026-12-13T10:00:00.000Z');
  assert.strictEqual(doc.customerId.stringValue, 'ctm_1');
  assert.deepStrictEqual(doc.cancelAt, { nullValue: null });
});

test('iptal planlanınca cancelAt yazılır, dönem sonuna kadar erişim sürer', async () => {
  await handle(hook(event({ event_type: 'subscription.updated', occurred_at: '2026-11-20T00:00:00Z' },
    { scheduled_change: { action: 'cancel', effective_at: '2026-12-13T10:00:00Z' } })), ENV, backend());
  const doc = db['entitlements/' + UID];
  assert.strictEqual(doc.cancelAt.timestampValue, '2026-12-13T10:00:00.000Z');
  assert.strictEqual(doc.validUntil.timestampValue, '2026-12-13T10:00:00.000Z');
});

test('sırasız gelen eski olay yeni kaydı ezmez', async () => {
  await handle(hook(event({ event_id: 'evt_2', event_type: 'subscription.canceled', occurred_at: '2026-12-13T10:00:00Z' }, { status: 'canceled' })), ENV, backend());
  const r = await handle(hook(event({ event_id: 'evt_1', occurred_at: '2026-11-13T10:00:00Z' })), ENV, backend());
  assert.strictEqual((await r.json()).ignored, 'stale');
  assert.strictEqual(db['entitlements/' + UID].status.stringValue, 'canceled');
});

test('bilinmeyen fiyat, uid\'siz ve abonelik dışı olaylar yok sayılır', async () => {
  for (const body of [event({}, { items: [{ price: { id: 'pri_baska' } }] }), event({}, { custom_data: null }),
    event({}, { custom_data: { uid: '../allowed/x' } }), event({ event_type: 'transaction.completed' })]) {
    const r = await handle(hook(body), ENV, backend());
    assert.strictEqual(r.status, 200);
  }
  assert.deepStrictEqual(db, {});
});

const aiReq = () => new Request('https://w.example/ai', { method: 'POST', headers: { Origin: 'https://app.example', Authorization: 'Bearer t', 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Ad Soyad', lang: 'tr' }) });
const user = (email = 'pro@example.com') => ({ localId: UID, email, emailVerified: true });

test('AI: Pro sınırsız; ücretsiz hak harcanmaz', async () => {
  db['entitlements/' + UID] = { validUntil: { timestampValue: new Date(Date.now() + 86400000).toISOString() } };
  for (let i = 0; i < 3; i++) {
    const r = await handle(aiReq(), ENV, backend(user()));
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await r.json()).free, undefined);
  }
  assert.ok(!db['freeUses/' + UID]);
});

test('AI: Pro olmayan hesaba bir kez ücretsiz, ikincisi 403 free_used', async () => {
  db['entitlements/' + UID] = { validUntil: { timestampValue: new Date(Date.now() - 1000).toISOString() } };  // süresi dolmuş
  const r1 = await handle(aiReq(), ENV, backend(user()));
  assert.strictEqual(r1.status, 200);
  assert.strictEqual((await r1.json()).free, true);
  assert.ok(db['freeUses/' + UID]);
  const r2 = await handle(aiReq(), ENV, backend(user()));
  assert.strictEqual(r2.status, 403);
  assert.strictEqual((await r2.json()).error, 'free_used');
});

test('AI: hizmet hata verirse ücretsiz hak geri verilir', async () => {
  llmFails = true;
  assert.strictEqual((await handle(aiReq(), ENV, backend(user()))).status, 502);
  assert.ok(!db['freeUses/' + UID]);
  llmFails = false;
  assert.strictEqual((await handle(aiReq(), ENV, backend(user()))).status, 200);
});

test('AI: geçersiz istek ücretsiz hakkı harcamaz', async () => {
  const bad = new Request('https://w.example/ai', { method: 'POST', headers: { Origin: 'https://app.example', Authorization: 'Bearer t', 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '  ' }) });
  assert.strictEqual((await handle(bad, ENV, backend(user()))).status, 400);
  assert.ok(!db['freeUses/' + UID]);
});

test('AI: izinli listedeki kullanıcı abonelik olmadan geçer', async () => {
  assert.strictEqual((await handle(aiReq(), ENV, backend(user('owner@example.com')))).status, 200);
  assert.ok(!calls.some(c => c.url.startsWith('https://firestore')));
});

const portalReq = () => new Request('https://w.example/billing/portal', { method: 'POST', headers: { Origin: 'https://app.example', Authorization: 'Bearer t' } });

test('portal: abonesi olana Paddle bağlantısı, olmayana 404; Paddle anahtarı yanıtta yok', async () => {
  assert.strictEqual((await handle(portalReq(), ENV, backend(user()))).status, 404);
  db['entitlements/' + UID] = { customerId: { stringValue: 'ctm_1' }, subscriptionId: { stringValue: 'sub_1' } };
  const r = await handle(portalReq(), ENV, backend(user()));
  assert.strictEqual(r.status, 200);
  const text = await r.text();
  assert.ok(text.includes('customer-portal.paddle.com') && !text.includes('PADDLESECRET'));
  const call = calls.find(c => c.url.includes('portal-sessions'));
  assert.strictEqual(call.url, 'https://sandbox-api.paddle.com/customers/ctm_1/portal-sessions');
  assert.strictEqual(call.init.headers.Authorization, 'Bearer PADDLESECRET');
});

test('tarayıcı yolları izinsiz origin\'e kapalı, webhook origin istemez', async () => {
  const bad = new Request('https://w.example/billing/portal', { method: 'POST', headers: { Origin: 'https://evil.example' } });
  assert.strictEqual((await handle(bad, ENV, backend(user()))).status, 403);
  assert.strictEqual((await handle(hook(event()), ENV, backend())).status, 200);
});

test('deneme hesap başına bir kez: ikinci denemede Pro açılmaz, ilk ödemeyle açılır', async () => {
  await handle(hook(event({ event_id: 't1', event_type: 'subscription.trialing', occurred_at: '2026-11-01T10:00:00Z' },
    { status: 'trialing', current_billing_period: { ends_at: '2026-11-08T10:00:00Z' } })), ENV, backend());
  assert.strictEqual(db['entitlements/' + UID].validUntil.timestampValue, '2026-11-08T10:00:00.000Z');
  await handle(hook(event({ event_id: 't2', event_type: 'subscription.canceled', occurred_at: '2026-11-07T10:00:00Z' }, { status: 'canceled' })), ENV, backend());
  await handle(hook(event({ event_id: 't3', event_type: 'subscription.trialing', occurred_at: '2026-11-10T10:00:00Z' },
    { id: 'sub_2', status: 'trialing', current_billing_period: { ends_at: '2026-11-17T10:00:00Z' } })), ENV, backend());
  let doc = db['entitlements/' + UID];
  assert.ok(Date.parse(doc.validUntil.timestampValue) <= Date.parse('2026-11-10T10:00:00Z'));
  assert.strictEqual(doc.trialDenied.booleanValue, true);
  await handle(hook(event({ event_id: 't4', event_type: 'subscription.activated', occurred_at: '2026-11-17T10:00:00Z' },
    { id: 'sub_2', status: 'active', current_billing_period: { ends_at: '2026-12-17T10:00:00Z' } })), ENV, backend());
  doc = db['entitlements/' + UID];
  assert.strictEqual(doc.validUntil.timestampValue, '2026-12-17T10:00:00.000Z');
  assert.strictEqual(doc.trialDenied.booleanValue, false);
});

test('ikinci abonelik ilkini ezmez: aylık iptal edilse de 3 aylık erişim sürer', async () => {
  await handle(hook(event({ event_id: 'e1', occurred_at: '2026-11-13T10:00:00Z' })), ENV, backend());
  await handle(hook(event({ event_id: 'e2', occurred_at: '2026-11-14T10:00:00Z' },
    { id: 'sub_2', items: [{ price: { id: 'pri_quarter' } }], current_billing_period: { ends_at: '2027-02-14T10:00:00Z' } })), ENV, backend());
  await handle(hook(event({ event_id: 'e3', event_type: 'subscription.canceled', occurred_at: '2026-11-15T10:00:00Z' }, { status: 'canceled' })), ENV, backend());
  const doc = db['entitlements/' + UID];
  assert.strictEqual(doc.validUntil.timestampValue, '2027-02-14T10:00:00.000Z');
  assert.strictEqual(doc.subscriptionId.stringValue, 'sub_2');
  assert.strictEqual(JSON.parse(doc.subs.stringValue).sub_1.status, 'canceled');
});
