import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { estimateCostUsd } from './cost.js';
import { isoWeek } from './quota.js';
import { AiError, buildParams, runTask } from './run.js';
import { setClientForTests, type LlmClient } from './client.js';
import type { UsageRecord } from './usage.js';

describe('maliyet', () => {
  test('Haiku: girdi, çıktı, önbellek okuma/yazma', () => {
    // 10K girdi × $0,10 + 10K çıktı × $0,50 + 10K önbellek okuma × $0,01 + 10K yazma × $0,125 (milyon başına)
    expect(estimateCostUsd('claude-haiku-5-5', { input: 1e4, output: 1e4, cacheRead: 1e4, cacheWrite: 1e4 })).toBeCloseTo(0.00735, 8);
  });
  test('Haiku 100K üstü istem pahalı fiyattan, Batch yarı fiyat', () => {
    expect(estimateCostUsd('claude-haiku-5-5', { input: 200_000, output: 0, cacheRead: 0, cacheWrite: 0 })).toBeCloseTo(0.1, 6);
    expect(estimateCostUsd('claude-sonnet-5-5', { input: 1e6, output: 1e6, cacheRead: 0, cacheWrite: 0 }, true)).toBeCloseTo(6, 6);
  });
});

describe('ISO hafta', () => {
  test('pazartesi başlar, yıl dönümü doğru', () => {
    expect(isoWeek(new Date(Date.UTC(2026, 10, 14)))).toBe('2026-W46');
    expect(isoWeek(new Date(Date.UTC(2026, 10, 16)))).toBe('2026-W47');
    expect(isoWeek(new Date(Date.UTC(2027, 0, 1)))).toBe('2026-W53');
    expect(isoWeek(new Date(Date.UTC(2024, 11, 30)))).toBe('2025-W01');
  });
});

const Schema = z.object({ title: z.string(), remote: z.boolean() });

describe('istek yapısı', () => {
  test('sistem ve CV önbellekli önek, değişken girdi sonda; şema JSON çıktı olarak istenir', () => {
    const p = buildParams({ uid: 'u', task: 'atsAnalysis', system: 'SABİT', context: 'CV METNİ', input: 'İLAN', schema: Schema });
    expect(p.model).toBe('claude-haiku-5-5');
    expect(p.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(p.messages[0].content[0]).toMatchObject({ text: 'CV METNİ', cache_control: { type: 'ephemeral' } });
    expect(p.messages[0].content[1]).toEqual({ type: 'text', text: 'İLAN' });
    const format = (p.output_config as { format?: { type: string; schema: Record<string, unknown> } }).format!;
    expect(format.type).toBe('json_schema');
    expect(format.schema.additionalProperties).toBe(false);
  });
  test('ön yazı Sonnet 5.5 ile', () => {
    expect(buildParams({ uid: 'u', task: 'coverLetter', system: 's', input: 'i' }).model).toBe('claude-sonnet-5-5');
  });
});

function fake(reply: { text?: string; stop?: string; model?: string; throws?: boolean }) {
  const calls: { beta: boolean; params: Record<string, unknown> }[] = [];
  const respond = async (params: unknown, beta: boolean) => {
    calls.push({ beta, params: params as Record<string, unknown> });
    if (reply.throws) throw new Error('ağ hatası');
    return {
      model: reply.model ?? (params as { model: string }).model,
      stop_reason: reply.stop ?? 'end_turn',
      content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: reply.text ?? '' }],
      usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 },
    };
  };
  const client = {
    messages: { create: (p: unknown) => respond(p, false) },
    beta: { messages: { create: (p: unknown) => respond(p, true) } },
  } as unknown as LlmClient;
  return { client, calls };
}

describe('runTask', () => {
  const env = { FIREBASE_PROJECT_ID: 'x', ALLOWED_ORIGINS: '' };
  const logs: UsageRecord[] = [];
  const log = async (r: UsageRecord) => { logs.push(r); };

  test('geçerli JSON doğrulanır ve kullanım kaydı düşer', async () => {
    const f = fake({ text: '{"title":"Intern","remote":true}' });
    setClientForTests(f.client);
    const out = await runTask({ uid: 'u1', task: 'parseJob', system: 's', input: 'i', schema: Schema, meta: { jobId: 'j1' } }, { env, log });
    expect(out).toEqual({ title: 'Intern', remote: true });
    const r = logs.at(-1)!;
    expect(r).toMatchObject({ uid: 'u1', task: 'parseJob', model: 'claude-haiku-5-5', ok: true, batch: false, meta: { jobId: 'j1' } });
    expect(r.usage).toEqual({ input: 100, output: 50, cacheRead: 900, cacheWrite: 0 });
    expect(r.costUsd).toBeGreaterThan(0);
    expect(f.calls[0].beta).toBe(false);
  });

  test('şemaya uymayan, bozuk JSON, red ve kesilme ayrı hata olur ve yine kaydedilir', async () => {
    for (const [reply, reason] of [
      [{ text: '{"title":1}' }, 'invalid_output'],
      [{ text: 'merhaba' }, 'invalid_output'],
      [{ text: '', stop: 'refusal' }, 'refused'],
      [{ text: '{"ti', stop: 'max_tokens' }, 'truncated'],
    ] as const) {
      setClientForTests(fake(reply).client);
      const before = logs.length;
      await expect(runTask({ uid: 'u1', task: 'parseJob', system: 's', input: 'i', schema: Schema }, { env, log }))
        .rejects.toMatchObject({ reason });
      expect(logs.length).toBe(before + 1);
      expect(logs.at(-1)!.ok).toBe(false);
    }
  });

  test('API hatası kaydedilir, AiError(api_error) olur', async () => {
    setClientForTests(fake({ throws: true }).client);
    await expect(runTask({ uid: null, task: 'parseJob', system: 's', input: 'i' }, { env, log })).rejects.toBeInstanceOf(AiError);
    expect(logs.at(-1)).toMatchObject({ ok: false, error: 'network', uid: null });
  });

  test('ön yazı düz metin; Sonnet sunucu tarafı yedekle çağrılır, yedek modelin fiyatı kullanılır', async () => {
    const f = fake({ text: 'Sayın Yetkili, ...', model: 'claude-sonnet-5' });
    setClientForTests(f.client);
    expect(await runTask({ uid: 'u2', task: 'coverLetter', system: 's', context: 'cv', input: 'ilan' }, { env, log })).toBe('Sayın Yetkili, ...');
    expect(f.calls[0].beta).toBe(true);
    expect(f.calls[0].params).toMatchObject({ fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'] });
    expect(logs.at(-1)!.model).toBe('claude-sonnet-5-5');   // tablo dışı model → görevin modeliyle tahmin
    setClientForTests(null);
  });
});
