// Faz 2: kredi düşme/iade, haftalık tavan, eşzamanlı istekte hakkın aşılmaması; AI uçlarının yetki kontrolü.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

process.env.GCLOUD_PROJECT = 'demo-intern';
if (!getApps().length) initializeApp({ projectId: 'demo-intern' });
const db = getFirestore();
const { spendCredit, refundCredit } = await import('../lib/ai/quota.js');

const uid = 'kota-deneme';
const NOW = new Date(Date.UTC(2026, 10, 14));

test('kredi düşer, biterse no_credits; iade geri verir', async () => {
  await db.doc(`users/${uid}`).set({ credits: { jobs: 2, coverLetters: 1, ats: 3 } });
  const s = await spendCredit(uid, 'coverLetters', NOW);
  assert.equal((await db.doc(`users/${uid}`).get()).get('credits.coverLetters'), 0);
  await assert.rejects(spendCredit(uid, 'coverLetters', NOW), (e) => e.message === 'no_credits');
  await refundCredit(uid, s);
  assert.equal((await db.doc(`users/${uid}`).get()).get('credits.coverLetters'), 1);
  assert.equal((await db.doc(`users/${uid}/usageWeeks/2026-W46`).get()).get('coverLetters'), 0);
});

test('haftalık tavan (30 ATS) kredi olsa da aşılamaz; yeni haftada sıfırlanır', async () => {
  await db.doc(`users/${uid}`).set({ credits: { jobs: 0, coverLetters: 0, ats: 100 } });
  await db.doc(`users/${uid}/usageWeeks/2026-W46`).set({ ats: 30 });
  await assert.rejects(spendCredit(uid, 'ats', NOW), (e) => e.message === 'weekly_limit');
  await spendCredit(uid, 'ats', new Date(Date.UTC(2026, 10, 16)));
  assert.equal((await db.doc(`users/${uid}`).get()).get('credits.ats'), 99);
});

test('aynı anda 5 istek, 2 kredi: yalnızca 2 tanesi geçer', async () => {
  await db.doc(`users/${uid}`).set({ credits: { jobs: 2, coverLetters: 0, ats: 0 } });
  const r = await Promise.allSettled(Array.from({ length: 5 }, () => spendCredit(uid, 'jobs', NOW)));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 2);
  assert.equal((await db.doc(`users/${uid}`).get()).get('credits.jobs'), 0);
});

test('AI deneme ucu yalnızca admin', async () => {
  const r = await fetch('http://127.0.0.1:5001/demo-intern/europe-west1/aiSelfTest', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: {} }),
  }).then((x) => x.json());
  assert.equal(r.error.message, 'not_signed_in');
});
