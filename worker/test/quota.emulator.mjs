// Faz 2: kredi düşme/iade, haftalık tavan, eşzamanlı istekte hakkın aşılmaması; AI uçlarının yetki kontrolü.
import test from 'node:test';
import assert from 'node:assert/strict';
import { call, db } from './harness.mjs';
import { spendCredit as spend, refundCredit as refund } from '../lib/ai/quota.js';

const spendCredit = (...a) => spend(db, ...a);
const refundCredit = (...a) => refund(db, ...a);
const set = (p, d) => db.batch().set(p, d).commit();
const get = (p) => db.get(p);

const uid = 'kota-deneme';
const NOW = new Date(Date.UTC(2026, 10, 14));

test('kredi düşer, biterse no_credits; iade geri verir', async () => {
  await set(`users/${uid}`, { credits: { jobs: 2, coverLetters: 1, ats: 3 } });
  const s = await spendCredit(uid, 'coverLetters', NOW);
  assert.equal((await get(`users/${uid}`)).get('credits.coverLetters'), 0);
  await assert.rejects(spendCredit(uid, 'coverLetters', NOW), (e) => e.message === 'no_credits');
  await refundCredit(uid, s);
  assert.equal((await get(`users/${uid}`)).get('credits.coverLetters'), 1);
  assert.equal((await get(`users/${uid}/usageWeeks/2026-W46`)).get('coverLetters'), 0);
});

test('haftalık tavan (30 ATS) kredi olsa da aşılamaz; yeni haftada sıfırlanır', async () => {
  await set(`users/${uid}`, { credits: { jobs: 0, coverLetters: 0, ats: 100 } });
  await set(`users/${uid}/usageWeeks/2026-W46`, { ats: 30 });
  await assert.rejects(spendCredit(uid, 'ats', NOW), (e) => e.message === 'weekly_limit');
  await spendCredit(uid, 'ats', new Date(Date.UTC(2026, 10, 16)));
  assert.equal((await get(`users/${uid}`)).get('credits.ats'), 99);
});

test('aynı anda 5 istek, 2 kredi: yalnızca 2 tanesi geçer', async () => {
  await set(`users/${uid}`, { credits: { jobs: 2, coverLetters: 0, ats: 0 } });
  const r = await Promise.allSettled(Array.from({ length: 5 }, () => spendCredit(uid, 'jobs', NOW)));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 2);
  assert.equal((await get(`users/${uid}`)).get('credits.jobs'), 0);
});

test('AI deneme ucu yalnızca admin; izinsiz köken reddedilir; bilinmeyen uç 404', async () => {
  assert.equal((await call('aiSelfTest', null)).error, 'not_signed_in');
  assert.equal((await call('ping', null, {}, { Origin: 'https://kotu.example' })).error, 'origin_not_allowed');
  assert.equal((await call('yokBoyleBirUc', null)).http, 404);
});
