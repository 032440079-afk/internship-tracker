import { expect, test } from 'vitest';
import type { UsageRecord } from '../ai/usage.js';
import { ApiError } from '../lib/http.js';
import { parseListing } from './listings.js';

const KEY = 'k'.repeat(40);
const env = { FIREBASE_PROJECT_ID: 'x', ALLOWED_ORIGINS: '', ANTHROPIC_API_KEY: 'sk-ant-test', JOB_PARSE_KEY: KEY };
const req = (body: unknown, key = KEY) => new Request('https://w/internal/parseListing', {
  method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body),
});
const TEXT = 'Praktikum Logistik. Ihr Profil: Studium Wirtschaftsingenieurwesen, sehr gute Deutschkenntnisse. '.repeat(4);
const reply = {
  isJobAd: true, closed: false, language: 'de', requirementsTr: ['Endüstri mühendisliği öğrencisi', 'Çok iyi Almanca'],
  requirementsEn: ['Industrial engineering student', 'Very good German'], preferredTr: ['SAP bilgisi'], preferredEn: ['SAP skills'], deadline: '2027-01-15', start: 'März 2027', durationMonths: 6, durationMaxMonths: null,
};
const anthropic = (async () => new Response(JSON.stringify({
  model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }],
  usage: { input_tokens: 900, output_tokens: 120 },
}))) as unknown as typeof fetch;

test('anahtarsız ya da yanlış anahtarla reddeder; anahtar Worker\'da yoksa da kapalı', async () => {
  const logs: UsageRecord[] = [];
  const log = async (r: UsageRecord) => { logs.push(r); };
  await expect(parseListing(req({ text: TEXT }, 'yanlis'), env, { log, fetch: anthropic })).rejects.toMatchObject({ message: 'bad_key' });
  await expect(parseListing(req({ text: TEXT }, ''), { ...env, JOB_PARSE_KEY: undefined }, { log, fetch: anthropic })).rejects.toBeInstanceOf(ApiError);
  expect(logs).toHaveLength(0);
});

test('kısa metin AI\'a gitmez', async () => {
  const logs: UsageRecord[] = [];
  await expect(parseListing(req({ text: 'Giriş yapın' }), env, { log: async (r) => { logs.push(r); }, fetch: anthropic }))
    .rejects.toMatchObject({ message: 'text_too_short' });
  expect(logs).toHaveLength(0);
});

test('ilan metninden nitelik, tarih, süre ve dil çıkar; çağrı sistem işi olarak kaydedilir', async () => {
  const logs: UsageRecord[] = [];
  const out = await parseListing(req({ jobId: 'abc', text: TEXT }), env, { log: async (r) => { logs.push(r); }, fetch: anthropic });
  expect(out).toMatchObject({ language: 'de', deadline: '2027-01-15', durationMonths: 6, preferredTr: ['SAP bilgisi'], preferredEn: ['SAP skills'] });
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ uid: null, task: 'parseListing', ok: true, meta: { feature: 'jobIndex', jobId: 'abc' } });
});
