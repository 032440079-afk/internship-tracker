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

test('fazla madde kırpılır, bozuk tarih/dil/süre null olur; yanıt reddedilmez', async () => {
  const many = Array.from({ length: 11 }, (_, i) => `Madde ${i}`);
  const messy = { ...reply, requirementsTr: many, requirementsEn: many, language: 'German', deadline: '15.01.2027', durationMonths: 60 };
  const f = (async () => new Response(JSON.stringify({
    model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(messy) }],
    usage: { input_tokens: 900, output_tokens: 120 },
  }))) as unknown as typeof fetch;
  const out = await parseListing(req({ text: TEXT }), env, { log: async () => {}, fetch: f });
  expect(out.requirementsTr).toHaveLength(8);
  expect(out).toMatchObject({ language: null, deadline: null, durationMonths: null });
});

test('istek structured outputs ile gider: şema API\'nin desteklemediği sınırlar olmadan', async () => {
  let body: Record<string, any> = {};
  const f = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ model: 'claude-haiku-5-5', stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }));
  }) as unknown as typeof fetch;
  await parseListing(req({ text: TEXT }), env, { log: async () => {}, fetch: f });
  const fmt = body.output_config.format;
  expect(fmt.type).toBe('json_schema');
  expect(fmt.schema.additionalProperties).toBe(false);
  expect(fmt.schema.required).toContain('isJobAd');
  expect(JSON.stringify(fmt.schema)).not.toMatch(/maxItems|maxLength|minimum|maximum|pattern|\$schema/);
});
