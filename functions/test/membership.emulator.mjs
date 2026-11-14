// Faz 1 uçtan uca: davetle katılma, okul kuralı, bölüm çıkarımı, kurallar, düzeltme, ödül, askı, yasak, hesap silme.
// Çalıştır (kökten): firebase emulators:exec --project demo-intern --only auth,firestore,functions,storage "node --test functions/test/"
import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'demo-intern';
process.env.GCLOUD_PROJECT = PROJECT;
initializeApp({ projectId: PROJECT });
const adminAuth = getAuth();
const adminDb = getFirestore();

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const FN = `http://127.0.0.1:5001/${PROJECT}/europe-west1`;
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const PASSWORD = 'emulator-only-123';

async function user(email, { verified = true, admin = false } = {}) {
  const u = await adminAuth.createUser({ email, password: PASSWORD, emailVerified: verified });
  if (admin) await adminAuth.setCustomUserClaims(u.uid, { admin: true });
  return { uid: u.uid, email, token: await token(email) };
}
async function token(email) {
  const r = await fetch(`${AUTH}/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  }).then((x) => x.json());
  return r.idToken;
}
async function call(name, tok, data = {}) {
  const r = await fetch(`${FN}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
    body: JSON.stringify({ data }),
  });
  const body = await r.json();
  if (body.error) return { error: body.error.message, status: body.error.status };
  return body.result;
}
const read = (path, tok) => fetch(`${FS}/${path}`, { headers: { Authorization: `Bearer ${tok}` } }).then((r) => r.status);
const CONSENT = '2026-11-14';

let adminU, a, c, adminCode, aCode;

test('admin davet kodu üretir; üye olmayan admin işlemi yapamaz', async () => {
  adminU = await user('kurucu@ogr.uludag.edu.tr', { admin: true });
  const r = await call('createInvites', adminU.token, { count: 2, uses: 3 });
  assert.equal(r.codes.length, 2);
  adminCode = r.codes[0];
  const x = await user('x@ogr.uludag.edu.tr');
  assert.equal((await call('createInvites', x.token, { count: 1 })).error, 'admin_only');
  assert.deepEqual(await call('checkInvite', null, { code: adminCode }), { valid: true });
  assert.deepEqual(await call('checkInvite', null, { code: 'YANLIS22' }), { valid: false });
});

test('katılma kuralları: doğrulama, rıza, davet', async () => {
  const unverified = await user('031120001@ogr.uludag.edu.tr', { verified: false });
  assert.equal((await call('join', unverified.token, { code: adminCode, consent: CONSENT })).error, 'email_not_verified');
  a = await user('032440079@ogr.uludag.edu.tr');
  assert.equal((await call('join', a.token, { code: adminCode })).error, 'consent_required');
  assert.equal((await call('join', a.token, { consent: CONSENT })).error, 'invite_required');
  assert.equal((await call('join', a.token, { code: 'YANLIS22', consent: CONSENT })).error, 'invite_invalid');
});

test('davetle katılan öğrencinin bölümü numaradan çıkar, deneme kotası ve kendi davet kodu oluşur', async () => {
  assert.deepEqual(await call('join', a.token, { code: adminCode, consent: CONSENT }), { status: 'joined' });
  assert.deepEqual(await call('join', a.token, { code: adminCode, consent: CONSENT }), { status: 'already_member' });
  const d = (await adminDb.doc(`users/${a.uid}`).get()).data();
  assert.equal(d.student.department, 'Endüstri Mühendisliği');
  assert.equal(d.student.unit, 'Mühendislik Fakültesi');
  assert.equal(d.student.entryYear, 2024);
  assert.deepEqual(d.credits, { jobs: 10, coverLetters: 1, ats: 3 });
  assert.equal(d.referral.inviterUid, null);   // admin kodu: davet eden üye yok
  aCode = d.myInviteCode;
  const inv = (await adminDb.doc(`invites/${aCode}`).get()).data();
  assert.equal(inv.usesLeft, 5);
  assert.equal((await adminDb.doc(`invites/${adminCode}`).get()).get('usesLeft'), 2);
  assert.equal((await adminAuth.getUser(a.uid)).customClaims.member, true);
});

test('okul dışı adres üye koduyla giremez; öğrenci girer ve davet zinciri kaydedilir', async () => {
  const g = await user('biri@gmail.com');
  assert.equal((await call('join', g.token, { code: aCode, consent: CONSENT })).error, 'school_email_required');
  c = await user('082511005@ogr.uludag.edu.tr');
  assert.deepEqual(await call('join', c.token, { code: aCode, consent: CONSENT }), { status: 'joined' });
  assert.equal((await adminDb.doc(`referrals/${c.uid}`).get()).get('inviterUid'), a.uid);
  assert.equal((await adminDb.doc(`invites/${aCode}`).get()).get('usesLeft'), 4);
  assert.equal((await adminDb.doc(`users/${c.uid}`).get()).get('student.department'), 'Psikoloji');
});

test('kurallar: herkes yalnızca kendi verisini okur, ilanları yalnızca üyeler', async () => {
  c.token = await token(c.email);   // member claim'li yeni token
  a.token = await token(a.email);
  assert.equal(await read(`users/${c.uid}`, c.token), 200);
  assert.equal(await read(`users/${a.uid}`, c.token), 403);
  assert.equal(await read(`invites/${aCode}`, c.token), 403);
  assert.equal(await read(`invites/${aCode}`, a.token), 200);
  assert.equal(await read('jobs/yok', c.token), 404);   // izin var, belge yok
  const outsider = await user('disari@ogr.uludag.edu.tr');
  assert.equal(await read('jobs/yok', outsider.token), 403);
  assert.equal(await read('feedback/x', a.token), 403);
});

test('bölüm düzeltmesi kaydedilir ve kod tablosu önerisine sayılır', async () => {
  const deps = await call('schoolDepartments', c.token);
  const pdr = deps.departments.find((d) => d.name === 'Sosyoloji');
  assert.ok(pdr);
  assert.deepEqual(await call('updateStudentInfo', c.token, { deptCode: pdr.code, classYear: 2 }), { ok: true });
  const d = (await adminDb.doc(`users/${c.uid}`).get()).data();
  assert.equal(d.student.department, 'Sosyoloji');
  assert.equal(d.student.source, 'user');
  assert.equal(d.student.classYear, 2);
  const corr = (await adminDb.doc('codeCorrections/uludag_08-11').get()).data();
  assert.equal(corr.total, 1);
  assert.equal(corr.counts[pdr.code], 1);
  assert.equal((await call('updateStudentInfo', c.token, { deptCode: '99-99' })).error, 'department_invalid');
});

test('admin düzeltmeyi onaylayınca yeni öğrenci doğru bölümü görür', async () => {
  assert.deepEqual(await call('approveCodeCorrection', adminU.token, { schoolId: 'uludag', deptCode: '03-99', name: 'Yeni Bölüm' }), { ok: true });
  const n = await user('032599001@ogr.uludag.edu.tr');
  const codes = await call('createInvites', adminU.token, { count: 1 });
  assert.deepEqual(await call('join', n.token, { code: codes.codes[0], consent: CONSENT }), { status: 'joined' });
  assert.equal((await adminDb.doc(`users/${n.uid}`).get()).get('student.department'), 'Yeni Bölüm');
});

test('geri bildirim ve olay kaydı', async () => {
  assert.deepEqual(await call('sendFeedback', c.token, { text: 'Filtreler harika', page: '/ilanlar' }), { ok: true });
  assert.equal((await call('sendFeedback', c.token, { text: 'x' })).error, 'feedback_length');
  assert.deepEqual(await call('track', c.token, { name: 'page_view', props: { path: '/' } }), { ok: true });
  assert.equal((await call('track', c.token, { name: 'hack' })).error, 'event_unknown');
  const fb = await adminDb.collection('feedback').where('uid', '==', c.uid).get();
  assert.equal(fb.size, 1);
});

test('aşırı kullanım: sınırın 3 katında 24 saat askı', async () => {
  const s = await user('034410002@ogr.uludag.edu.tr');
  const codes = await call('createInvites', adminU.token, { count: 1 });
  await call('join', s.token, { code: codes.codes[0], consent: CONSENT });
  let last;
  for (let i = 0; i < 30; i++) last = await call('sendFeedback', s.token, { text: `deneme ${i}` });
  assert.equal(last.error, 'rate_limited');
  const abuse = (await adminDb.doc(`users/${s.uid}`).get()).get('abuse');
  assert.equal(abuse.strikes, 1);
  assert.ok(abuse.suspendedUntil > Date.now());
  assert.equal((await call('schoolDepartments', s.token)).error, 'suspended');
  assert.equal(await read('jobs/yok', await token(s.email)), 403);   // askıdaki üye ilan okuyamaz
});

test('admin yasaklayınca üyelik ve davet kodları kapanır; geri alınabilir', async () => {
  assert.deepEqual(await call('setUserStatus', adminU.token, { uid: a.uid, action: 'ban' }), { ok: true });
  assert.equal((await adminAuth.getUser(a.uid)).customClaims.member, false);
  assert.deepEqual(await call('checkInvite', null, { code: aCode }), { valid: false });
  assert.deepEqual(await call('setUserStatus', adminU.token, { uid: a.uid, action: 'restore' }), { ok: true });
  assert.deepEqual(await call('checkInvite', null, { code: aCode }), { valid: true });
});

test('davet ödülü (CV yüklenince çağrılacak) yalnızca bir kez verilir', async () => {
  const { rewardReferral } = await import('../lib/lib/referrals.js');
  assert.equal(await rewardReferral(c.uid), true);
  assert.equal(await rewardReferral(c.uid), false);
  const d = (await adminDb.doc(`users/${a.uid}`).get()).data();
  assert.equal(d.credits.jobs, 13);
  assert.equal(d.referral.successful, 1);
});

test('hesap silme bütün kullanıcı verisini ve Auth hesabını siler', async () => {
  const cCode = (await adminDb.doc(`users/${c.uid}`).get()).get('myInviteCode');
  assert.deepEqual(await call('deleteAccount', c.token, { confirm: true }), { ok: true });
  assert.equal((await adminDb.doc(`users/${c.uid}`).get()).exists, false);
  assert.equal((await adminDb.doc(`invites/${cCode}`).get()).exists, false);
  assert.equal((await adminDb.doc(`referrals/${c.uid}`).get()).exists, false);
  assert.equal((await adminDb.collection('feedback').where('uid', '==', c.uid).get()).size, 0);
  assert.equal((await adminDb.collection('events').where('uid', '==', c.uid).get()).size, 0);
  await assert.rejects(adminAuth.getUser(c.uid));
});

test('silip yeniden gelen: deneme kotası verilmez; yasaklı hiç giremez', async () => {
  const again = await user('082511005@ogr.uludag.edu.tr');
  const codes = await call('createInvites', adminU.token, { count: 2 });
  assert.deepEqual(await call('join', again.token, { code: codes.codes[0], consent: CONSENT }), { status: 'joined' });
  assert.deepEqual((await adminDb.doc(`users/${again.uid}`).get()).get('credits'), { jobs: 0, coverLetters: 0, ats: 0 });

  const bad = await user('035510003@ogr.uludag.edu.tr');
  await call('join', bad.token, { code: codes.codes[1], consent: CONSENT });
  await call('setUserStatus', adminU.token, { uid: bad.uid, action: 'ban' });
  assert.deepEqual(await call('deleteAccount', bad.token, { confirm: true }), { ok: true });
  const back = await user('035510003@ogr.uludag.edu.tr');
  const more = await call('createInvites', adminU.token, { count: 1 });
  assert.equal((await call('join', back.token, { code: more.codes[0], consent: CONSENT })).error, 'banned');
});

test('beta herkese açılsa da okul dışı adres özel kod ister; olay kaydı yalnızca üyelere', async () => {
  await adminDb.doc('config/access').set({ open: true });
  const g = await user('acik@gmail.com');
  assert.equal((await call('join', g.token, { consent: CONSENT })).error, 'school_email_required');
  assert.equal((await call('track', g.token, { name: 'page_view' })).error, 'not_member');
  const o = await user('036610004@ogr.uludag.edu.tr');
  assert.deepEqual(await call('join', o.token, { consent: CONSENT }), { status: 'joined' });
  const special = await call('createInvites', adminU.token, { count: 1, allowNonSchool: true });
  assert.deepEqual(await call('join', g.token, { code: special.codes[0], consent: CONSENT }), { status: 'joined' });
  await adminDb.doc('config/access').delete();
});

test('claim yarıda kalırsa join yeniden çağrılınca tamamlanır', async () => {
  const u = (await adminDb.collection('users').where('email', '==', '036610004@ogr.uludag.edu.tr').get()).docs[0];
  await adminAuth.setCustomUserClaims(u.id, {});
  const tok = await token('036610004@ogr.uludag.edu.tr');
  assert.deepEqual(await call('join', tok, {}), { status: 'already_member' });
  assert.equal((await adminAuth.getUser(u.id)).customClaims.member, true);
});
