import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { estimateCostUsd } from './cost.js';
import { isoWeek } from './quota.js';
import { AiError, buildBody, extractJson, runTask } from './run.js';
import type { UsageRecord } from './usage.js';

const env = { FIREBASE_PROJECT_ID: 'x', ALLOWED_ORIGINS: '', NVIDIA_API_KEY: 'nvapi-test' };
const Schema = z.object({ title: z.string(), remote: z.boolean() });

test('ücretsiz modelde maliyet 0, bilinmeyen model de 0', () => {
  expect(estimateCostUsd('nvidia/nemotron-3.5-lightning-30b-a3b', { input: 1e6, output: 1e6 })).toBe(0);
  expect(estimateCostUsd('baska/model', { input: 10, output: 10 })).toBe(0);
});

test('ISO hafta: pazartesi başlar, yıl dönümü doğru', () => {
  expect(isoWeek(new Date(Date.UTC(2026, 10, 14)))).toBe('2026-W46');
  expect(isoWeek(new Date(Date.UTC(2026, 10, 16)))).toBe('2026-W47');
  expect(isoWeek(new Date(Date.UTC(2027, 0, 1)))).toBe('2026-W53');
  expect(isoWeek(new Date(Date.UTC(2024, 11, 30)))).toBe('2025-W01');
});

describe('istek yapısı', () => {
  test('şema sistem talimatına eklenir; CV girdiden önce gelir', () => {
    const b = buildBody({ uid: 'u', task: 'atsAnalysis', system: 'SABİT', context: 'CV METNİ', input: 'İLAN', schema: Schema }, env);
    expect(b.messages[0].content).toContain('SABİT');
    expect(b.messages[0].content).toContain('"additionalProperties":false');
    expect(b.messages[1].content).toBe('CV METNİ\n\n---\n\nİLAN');
    expect(b.model).toBe('nvidia/nemotron-3.5-lightning-30b-a3b');
  });
  test('NIM_MODEL tanımlıysa o model kullanılır', () => {
    expect(buildBody({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }, { ...env, NIM_MODEL: 'meta/baska' }).model).toBe('meta/baska');
  });
  test('JSON kod çitinden, açıklamadan ve düşünme etiketinden ayıklanır', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('<think>{"x":0}</think>İşte: {"a":{"b":2}} umarım yardımcı olur')).toEqual({ a: { b: 2 } });
    expect(() => extractJson('merhaba')).toThrow();
  });
});

type Reply = { status?: number; text?: string; finish?: string; throws?: boolean };
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (r.throws) throw new Error('ağ hatası');
    if (r.status && r.status !== 200) return new Response('{}', { status: r.status });
    return new Response(JSON.stringify({
      choices: [{ finish_reason: r.finish ?? 'stop', message: { content: r.text ?? '' } }],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    }), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('runTask', () => {
  const logs: UsageRecord[] = [];
  const log = async (r: UsageRecord) => { logs.push(r); };
  const sleep = async () => {};
  const run = (replies: Reply[], extra: object = {}) => {
    const ff = fakeFetch(replies);
    const p = runTask({ uid: 'u1', task: 'parseJob', system: 's', input: 'i', schema: Schema, meta: { jobId: 'j1' }, ...extra }, { env, log, fetch: ff.f, sleep });
    return { p, calls: ff.calls };
  };

  test('geçerli JSON doğrulanır, anahtar başlıkta gider, kullanım kaydı düşer', async () => {
    const { p, calls } = run([{ text: '{"title":"Intern","remote":true}' }]);
    expect(await p).toEqual({ title: 'Intern', remote: true });
    expect(calls[0].url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(calls[0].headers.Authorization).toBe('Bearer nvapi-test');
    expect(logs.at(-1)).toMatchObject({ uid: 'u1', task: 'parseJob', provider: 'nvidia', ok: true, usage: { input: 100, output: 50 }, meta: { jobId: 'j1' } });
  });

  test('bozuk çıktıda bir kez daha dener; ikisi de bozuksa invalid_output', async () => {
    const ok = run([{ text: 'şöyle bir şey' }, { text: '{"title":"A","remote":false}' }]);
    expect(await ok.p).toEqual({ title: 'A', remote: false });
    expect(ok.calls.length).toBe(2);
    const bad = run([{ text: '{"title":1}' }]);
    await expect(bad.p).rejects.toMatchObject({ reason: 'invalid_output' });
    expect(bad.calls.length).toBe(2);
    expect(logs.at(-1)!.ok).toBe(false);
  });

  test('red ve kesilme yeniden denenmez', async () => {
    const r = run([{ text: '', finish: 'content_filter' }]);
    await expect(r.p).rejects.toMatchObject({ reason: 'refused' });
    expect(r.calls.length).toBe(1);
    await expect(run([{ text: '{"ti', finish: 'length' }]).p).rejects.toMatchObject({ reason: 'truncated' });
  });

  test('429 ve ağ hatasında bekleyip dener; düzelmezse busy / api_error', async () => {
    const r = run([{ status: 429 }, { status: 429 }, { text: '{"title":"B","remote":true}' }]);
    expect(await r.p).toEqual({ title: 'B', remote: true });
    expect(r.calls.length).toBe(3);
    await expect(run([{ status: 429 }]).p).rejects.toMatchObject({ reason: 'busy' });
    await expect(run([{ throws: true }]).p).rejects.toBeInstanceOf(AiError);
    expect(logs.at(-1)).toMatchObject({ ok: false });
  });

  test('anahtar yoksa çağrı yapılmaz; düz metin görevi metni döndürür', async () => {
    const ff = fakeFetch([{ text: 'Sayın Yetkili, ...' }]);
    await expect(runTask({ uid: null, task: 'coverLetter', system: 's', input: 'i' }, { env: { ...env, NVIDIA_API_KEY: undefined }, log, fetch: ff.f, sleep }))
      .rejects.toMatchObject({ reason: 'api_error' });
    expect(ff.calls.length).toBe(0);
    expect(await runTask({ uid: 'u2', task: 'coverLetter', system: 's', context: 'cv', input: 'ilan' }, { env, log, fetch: ff.f, sleep })).toBe('Sayın Yetkili, ...');
  });
});
