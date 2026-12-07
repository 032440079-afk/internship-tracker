// Başvuru asistanı bütün üyelere açık (2026-12-06): üyelik kapısı, kredi düşme/iade, kişiye özel Google bağlantısı.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../lib/index.js';
import { call, db, ENV, read, user } from './harness.mjs';

// AI anahtarı yok: AI çağrıları başarısız olur, bu da iade yolunu sınar
Object.assign(ENV, {
  ANTHROPIC_API_KEY: '', NVIDIA_API_KEY: '',
  GOOGLE_WEB_CLIENT_ID: 'test-client', GOOGLE_WEB_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://api.test/google/callback', SITE_URL: 'http://localhost:5173',
});
const AD = 'We are looking for an industrial engineering intern for our operations team in Munich. '.repeat(4);
const set = (p, d) => db.batch().set(p, d).commit();
const callback = (q) => worker.fetch(new Request(`http://api.test/google/callback?${new URLSearchParams(q)}`), ENV);

let m;
test.before(async () => {
  m = await user(`asistan${Date.now()}@ogr.uludag.edu.tr`);
  await set(`users/${m.uid}`, { email: m.email, schoolId: 'uludag', credits: { jobs: 10, coverLetters: 1, ats: 3 }, consents: [{ version: '2026-11-26', at: new Date() }] });
});

test('üye olmayan giremez; üye profilini, kredisini ve Google durumunu görür', async () => {
  const out = await user(`uyedegil${Date.now()}@ogr.uludag.edu.tr`);
  assert.equal((await call('assistantProfileGet', out.token)).error, 'not_member');
  const p = await call('assistantProfileGet', m.token);
  assert.deepEqual(p.credits, { ats: 3, coverLetters: 1 });
  assert.equal(p.unlimited, false);
  assert.deepEqual(p.google, { connected: false, email: null, available: true, fallback: false });
});

test('eski rıza metniyle katılan üye önce güncel metni onaylar', async () => {
  const p = await call('assistantProfileGet', m.token);
  assert.equal(p.consentNeeded, true);
  assert.equal((await call('assistantAnalyze', m.token, { text: AD })).error, 'consent_update_required');
  assert.equal((await call('googleAuthUrl', m.token)).error, 'consent_update_required');
  assert.equal((await call('consentAccept', m.token, { version: 'eski' })).error, 'consent_required');
  assert.deepEqual(await call('consentAccept', m.token, { version: p.consentVersion }), { ok: true });
  assert.equal((await call('assistantProfileGet', m.token)).consentNeeded, false);
  const consents = (await db.get(`users/${m.uid}`)).get('consents');
  assert.deepEqual(consents.map((c) => c.version), ['2026-11-26', p.consentVersion]);
});

test('analiz ATS kredisi düşer; AI başarısız olunca iade edilir', async () => {
  assert.equal((await call('assistantAnalyze', m.token, { text: AD })).error, 'cv_missing');
  await call('assistantProfileSave', m.token, { cvText: 'Industrial engineering student, Python, Excel.', name: 'Deneme Öğrenci' });
  const r = await call('assistantAnalyze', m.token, { text: AD });
  assert.match(r.error, /^ai_/);
  assert.equal((await db.get(`users/${m.uid}`)).get('credits.ats'), 3);
});

test('kredi bitince analiz no_credits döner (AI çağrılmaz)', async () => {
  await db.batch().update(`users/${m.uid}`, { 'credits.ats': 0 }).commit();
  assert.equal((await call('assistantAnalyze', m.token, { text: AD })).error, 'no_credits');
  await db.batch().update(`users/${m.uid}`, { 'credits.ats': 3 }).commit();
});

test('Google bağlı değilken taslak Gmail\'e gönderilemez', async () => {
  await set(`users/${m.uid}/applications/a1`, { owner: m.uid, job: { company: 'X', title: 'Intern' }, status: 'drafted' });
  const r = await call('assistantApprove', m.token, { id: 'a1', to: 'hr@example.com', subject: 'Erasmus+', body: 'Hello' });
  assert.equal(r.error, 'google_not_connected');
});

test('Google izni: state tek kullanımlık ve üyeye bağlı; reddedilirse denied, sahte state failed', async () => {
  const { url } = await call('googleAuthUrl', m.token);
  const u = new URL(url);
  assert.equal(u.searchParams.get('scope'), 'openid email https://www.googleapis.com/auth/gmail.compose');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  const state = u.searchParams.get('state');
  assert.equal((await db.get(`googleStates/${state}`)).get('uid'), m.uid);

  const r1 = await callback({ state, error: 'access_denied' });
  assert.equal(r1.status, 302);
  assert.equal(r1.headers.get('Location'), 'http://localhost:5173/belgelerim?google=denied');
  // Aynı state ikinci kez kullanılamaz
  assert.equal((await callback({ state, code: 'x' })).headers.get('Location'), 'http://localhost:5173/belgelerim?google=failed');
  assert.equal((await callback({ state: 'sahte-state-degeri-1234567', code: 'x' })).headers.get('Location'), 'http://localhost:5173/belgelerim?google=failed');
});

test('noter onaylı staj belgesi AI\'a gitmeden saklanır, açılır ve silinir; parçalar da gider', async () => {
  // AI anahtarı yok: yükleme yine başarılı olmalı (belge AI'a gönderilmez, aiUsage kaydı açılmaz)
  const pdf = Buffer.from('%PDF-1.7 ' + 'n'.repeat(1_000_000)).toString('base64');
  assert.equal((await call('assistantDocUpload', m.token, { kind: 'gizli', data: pdf })).error, 'bad_doc_kind');
  const aiCalls = async () => (await db.where('aiUsage', 'uid', m.uid, 50)).length;
  const before = await aiCalls();
  const up = await call('assistantDocUpload', m.token, { kind: 'internshipCert', filename: 'staj belgesi.pdf', data: pdf });
  assert.equal(up.kind, 'internshipCert');
  assert.deepEqual([up.doc.filename, up.doc.summary, up.doc.attach], ['staj belgesi.pdf', null, false]);
  assert.equal(await aiCalls(), before);
  assert.equal((await db.get(`users/${m.uid}/private/internshipCert`)).get('parts'), 2);
  assert.equal((await db.get(`users/${m.uid}/private/internshipCert_p1`)).exists, true);

  const p = await call('assistantProfileGet', m.token);
  assert.equal(p.docs.internshipCert.filename, 'staj belgesi.pdf');
  // Sahibi okuyabilir, başkası okuyamaz
  assert.equal(await read(`users/${m.uid}/private/internshipCert`, m.token), 200);
  const other = await user(`baskasi${Date.now()}@ogr.uludag.edu.tr`);
  assert.equal(await read(`users/${m.uid}/private/internshipCert`, other.token), 403);

  const got = await call('assistantDocGet', m.token, { kind: 'internshipCert' });
  assert.deepEqual([got.filename, got.data === pdf], ['staj belgesi.pdf', true]);

  assert.deepEqual(await call('assistantDocDelete', m.token, { kind: 'internshipCert' }), { ok: true, kind: 'internshipCert' });
  assert.equal((await db.get(`users/${m.uid}/private/internshipCert`)).exists, false);
  assert.equal((await db.get(`users/${m.uid}/private/internshipCert_p1`)).exists, false);
  assert.equal((await call('assistantProfileGet', m.token)).docs.internshipCert, undefined);
  assert.equal((await call('assistantDocGet', m.token, { kind: 'internshipCert' })).error, 'doc_missing');
  // Diğer profil alanlarına dokunulmaz
  assert.equal((await db.get(`users/${m.uid}`)).get('assistant.name'), 'Deneme Öğrenci');
});

test('Google token\'ı istemciye kapalı; bağlantıyı kesmek ve hesap silmek token\'ı siler', async () => {
  await set(`googleTokens/${m.uid}`, { uid: m.uid, refreshToken: 'yenileme-deneme', email: 'ogrenci@gmail.com' });
  assert.equal(await read(`googleTokens/${m.uid}`, m.token), 403);
  const p = await call('assistantProfileGet', m.token);
  assert.deepEqual([p.google.connected, p.google.email], [true, 'ogrenci@gmail.com']);
  assert.deepEqual(await call('googleDisconnect', m.token), { ok: true });
  assert.equal((await db.get(`googleTokens/${m.uid}`)).exists, false);

  await set(`googleTokens/${m.uid}`, { uid: m.uid, refreshToken: 'yenileme-deneme' });
  assert.deepEqual(await call('deleteAccount', m.token, { confirm: true }), { ok: true });
  assert.equal((await db.get(`googleTokens/${m.uid}`)).exists, false);
});
