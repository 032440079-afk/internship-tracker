import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { estimateCostUsd } from './cost.js';
import { isoWeek } from './quota.js';
import { AiError, buildBody, extractJson, runTask } from './run.js';
import type { UsageRecord } from './usage.js';

// Eski testler NVIDIA yolunu dener (AI_PROVIDER=nvidia); Anthropic yolu aşağıda ayrıca denenir.
const env = { FIREBASE_PROJECT_ID: 'x', ALLOWED_ORIGINS: '', NVIDIA_API_KEY: 'nvapi-test', AI_PROVIDER: 'nvidia' };
const aEnv = { FIREBASE_PROJECT_ID: 'x', ALLOWED_ORIGINS: '', ANTHROPIC_API_KEY: 'sk-ant-test' };
const Schema = z.object({ title: z.string(), remote: z.boolean() });

test('ücretsiz modelde maliyet 0, bilinmeyen model de 0; Sonnet fiyatlı', () => {
  expect(estimateCostUsd('nvidia/nemotron-3.5-lightning-30b-a3b', { input: 1e6, output: 1e6 })).toBe(0);
  expect(estimateCostUsd('claude-sonnet-5-5', { input: 1e6, output: 1e5 })).toBe(3);
  expect(estimateCostUsd('baska/model', { input: 10, output: 10 })).toBe(0);
});

test('ISO hafta: pazartesi başlar, yıl dönümü doğru', () => {
  expect(isoWeek(new Date(Date.UTC(2026, 10, 14)))).toBe('2026-W46');
  expect(isoWeek(new Date(Date.UTC(2026, 10, 16)))).toBe('2026-W47');
  expect(isoWeek(new Date(Date.UTC(2027, 0, 1)))).toBe('2026-W53');
  expect(isoWeek(new Date(Date.UTC(2024, 11, 30)))).toBe('2025-W01');
});

describe('istek yapısı', () => {
  test('PDF belge bloğu Anthropic isteğinde metinden önce gider; NVIDIA reddeder', () => {
    const doc = { mediaType: 'application/pdf' as const, data: 'JVBERi0x' };
    const b = buildBody({ uid: 'u', task: 'parseCv', system: 'S', input: 'Oku', documents: [doc], schema: Schema }, aEnv);
    const content = (b.body.messages as { content: { type: string; source?: unknown; text?: string }[] }[])[0].content;
    expect(content[0]).toMatchObject({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0x' } });
    expect(content.at(-1)).toMatchObject({ type: 'text', text: 'Oku' });
    expect(() => buildBody({ uid: 'u', task: 'parseCv', system: 'S', input: 'Oku', documents: [doc] }, env)).toThrow(AiError);
  });
  test('Anthropic isteği temperature göndermez (5.5 modelleri 400 verir); düşünme için tavan ve effort var', () => {
    const b = buildBody({ uid: 'u', task: 'outreachEmail', system: 'S', input: 'İlan' }, aEnv);
    expect(b.body).not.toHaveProperty('temperature');
    expect(b.body.max_tokens).toBeGreaterThanOrEqual(16_000);
    expect(b.body.output_config).toEqual({ effort: 'low' });
    expect(buildBody({ uid: 'u', task: 'atsAnalysis', system: 'S', input: 'İlan' }, aEnv).body.output_config).toEqual({ effort: 'medium' });
  });
  test('şema sistem talimatına eklenir; CV girdiden önce gelir', () => {
    const b = buildBody({ uid: 'u', task: 'atsAnalysis', system: 'SABİT', context: 'CV METNİ', input: 'İLAN', schema: Schema }, env);
    const msgs = b.body.messages as { content: string }[];
    expect(msgs[0].content).toContain('SABİT');
    expect(msgs[0].content).toContain('"additionalProperties":false');
    expect(msgs[1].content).toBe('CV METNİ\n\n---\n\nİLAN');
    expect(b.model).toBe('nvidia/nemotron-3.5-lightning-30b-a3b');
  });
  test('NIM_MODEL tanımlıysa o model kullanılır', () => {
    expect(buildBody({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }, { ...env, NIM_MODEL: 'meta/baska' }).model).toBe('meta/baska');
  });
  test('Anthropic: sistem ayrı, CV önbelleğe işaretli, Haiku/Sonnet görev bazında', () => {
    const b = buildBody({ uid: 'u', task: 'atsAnalysis', system: 'SABİT', context: 'CV', input: 'İLAN', schema: Schema }, aEnv);
    expect(b.provider).toBe('anthropic');
    expect(b.model).toBe('claude-haiku-5-5');
    const sys = b.body.system as { text: string; cache_control: unknown }[];
    expect(sys[0].text).toContain('SABİT');
    const content = (b.body.messages as { content: { text: string; cache_control?: unknown }[] }[])[0].content;
    expect(content[0]).toMatchObject({ text: 'CV', cache_control: { type: 'ephemeral' } });
    expect(content[1].text).toBe('İLAN');
    expect(buildBody({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }, aEnv).model).toBe('claude-sonnet-5-5');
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

describe('Anthropic yolu', () => {
  function aFetch(replies: { status?: number; text?: string; stop?: string }[]) {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string> });
      const r = replies[Math.min(calls.length - 1, replies.length - 1)];
      if (r.status && r.status !== 200) return new Response('{}', { status: r.status });
      return new Response(JSON.stringify({
        model: 'claude-haiku-5-5', stop_reason: r.stop ?? 'end_turn',
        content: [{ type: 'text', text: r.text ?? '' }],
        usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000 },
      }), { status: 200 });
    }) as unknown as typeof fetch;
    return { f, calls };
  }
  const logs: UsageRecord[] = [];
  const deps = (f: typeof fetch) => ({ env: aEnv, log: async (r: UsageRecord) => { logs.push(r); }, fetch: f, sleep: async () => {} });

  test('anahtar x-api-key başlığında, yanıt ayıklanır, önbellek okuması ucuz sayılır', async () => {
    const ff = aFetch([{ text: '{"title":"Intern","remote":false}' }]);
    expect(await runTask({ uid: 'u', task: 'parseJob', system: 's', input: 'i', schema: Schema }, deps(ff.f))).toEqual({ title: 'Intern', remote: false });
    expect(ff.calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(ff.calls[0].headers['x-api-key']).toBe('sk-ant-test');
    expect(ff.calls[0].headers['anthropic-version']).toBe('2023-06-01');
    expect(logs.at(-1)).toMatchObject({ provider: 'anthropic', usage: { input: 200, output: 50 }, ok: true });
  });
  test('max_tokens kesilme, refusal red sayılır; 529 yoğunluktur', async () => {
    await expect(runTask({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }, deps(aFetch([{ text: 'Dear', stop: 'max_tokens' }]).f))).rejects.toMatchObject({ reason: 'truncated' });
    await expect(runTask({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }, deps(aFetch([{ text: '', stop: 'refusal' }]).f))).rejects.toMatchObject({ reason: 'refused' });
    await expect(runTask({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }, deps(aFetch([{ status: 529 }]).f))).rejects.toMatchObject({ reason: 'busy' });
  });
  test('ANTHROPIC_API_KEY yoksa çağrı yapılmaz', async () => {
    const ff = aFetch([{ text: 'x' }]);
    await expect(runTask({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }, { ...deps(ff.f), env: { FIREBASE_PROJECT_ID: 'x', ALLOWED_ORIGINS: '' } })).rejects.toMatchObject({ reason: 'api_error' });
    expect(ff.calls.length).toBe(0);
  });
});
