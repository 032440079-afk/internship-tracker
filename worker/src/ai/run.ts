/*
 * Tek AI giriş noktası (OpenAI uyumlu chat/completions; sağlayıcı models.ts'de). Her çağrı:
 *  - görevin modelini ve sınırlarını models.ts'den alır,
 *  - şema verilmişse modelden yalnızca JSON ister, yanıttan JSON'u ayıklar ve zod ile doğrular;
 *    bozuk çıktıda bir kez daha dener (bu sağlayıcıda şema garantisi yok),
 *  - kullanıcı, işlem türü, model, girdi/çıktı token'ları ve tahmini maliyeti aiUsage'e yazar
 *    (başarısız çağrılar da kaydedilir).
 * Gizlilik: buraya yalnızca CV ve ön yazı/motivasyon metni gönderilir; transkript, sertifika, referans asla.
 */
import { z } from 'zod';
import type { Env } from '../env.js';
import type { Firestore } from '../google/firestore.js';
import { estimateCostUsd, type TokenUsage } from './cost.js';
import { PROVIDER, TASKS, type TaskName } from './models.js';
import { writeUsage, type UsageRecord } from './usage.js';

export class AiError extends Error {
  constructor(public reason: 'refused' | 'truncated' | 'invalid_output' | 'api_error' | 'busy', detail = '') {
    super(detail || reason);
  }
}

export interface RunInput<S extends z.ZodType | undefined> {
  /** null = sistem işi (ör. gece ilan ayrıştırma) */
  uid: string | null;
  task: TaskName;
  system: string;
  /** Kullanıcıya özel bağlam (ör. CV metni); girdiden önce gönderilir */
  context?: string;
  input: string;
  schema?: S;
  /** Kayıtta işlemi tanımlamak için kısa etiketler (ör. jobId); kişisel veri konmaz */
  meta?: Record<string, string | number | boolean>;
}
export type RunOutput<S> = S extends z.ZodType ? z.infer<S> : string;

export interface RunDeps {
  env: Env;
  db?: Firestore;
  log?: (r: UsageRecord) => Promise<void>;
  fetch?: typeof fetch;
  /** Testte beklemeyi atlamak için */
  sleep?: (ms: number) => Promise<void>;
}

interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export function buildBody(args: RunInput<z.ZodType | undefined>, env: Env) {
  const cfg = TASKS[args.task];
  const system = args.schema
    ? `${args.system}\n\nReply with ONE JSON object only, no prose and no code fences. It must match this JSON Schema:\n${JSON.stringify(z.toJSONSchema(args.schema, { target: 'draft-7' }))}`
    : args.system;
  return {
    model: (env as unknown as Record<string, string | undefined>)[PROVIDER.modelEnv] || cfg.model,
    max_tokens: cfg.maxTokens,
    temperature: cfg.temperature,
    // NVIDIA NIM'e özel alan: düşünmeyi aç/kapat (bkz. models.ts)
    chat_template_kwargs: { enable_thinking: cfg.thinking },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: args.context ? `${args.context}\n\n---\n\n${args.input}` : args.input },
    ],
  };
}

/** Yanıttaki ilk JSON nesnesini bulur (model kod çiti ya da açıklama eklemiş olabilir). */
export function extractJson(text: string): unknown {
  const t = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('JSON yok');
  return JSON.parse(t.slice(start, end + 1));
}

async function post(body: unknown, deps: RunDeps): Promise<ChatResponse> {
  const key = (deps.env as unknown as Record<string, string | undefined>)[PROVIDER.keyEnv];
  if (!key) throw new AiError('api_error', `${PROVIDER.keyEnv} tanımlı değil`);
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await f(`${PROVIDER.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (e) {
      if (attempt < 2) { await sleep(500 * 2 ** attempt); continue; }
      throw new AiError('api_error', `network: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (res.ok) return (await res.json()) as ChatResponse;
    // 429: ücretsiz katmanın dakika sınırı. Kısa bekleyip dener; geçmezse kullanıcıya "yoğun" denir.
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await sleep(1500 * 2 ** attempt); continue; }
    throw new AiError(res.status === 429 ? 'busy' : 'api_error', `http_${res.status}`);
  }
}

export async function runTask<S extends z.ZodType | undefined = undefined>(args: RunInput<S>, deps: RunDeps): Promise<RunOutput<S>> {
  const log = deps.log ?? ((r: UsageRecord) => writeUsage(deps.db!, r));
  const body = buildBody(args, deps.env);
  const tries = args.schema ? 2 : 1;
  let last: AiError = new AiError('invalid_output');
  for (let i = 0; i < tries; i++) {
    const started = Date.now();
    const base = { uid: args.uid, task: args.task, model: body.model, provider: PROVIDER.name, meta: args.meta ?? {} };
    let res: ChatResponse;
    try {
      res = await post(body, deps);
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('api_error', String(e));
      await log({ ...base, usage: { input: 0, output: 0 }, costUsd: 0, ok: false, error: err.message, ms: Date.now() - started });
      throw err;
    }
    const usage: TokenUsage = { input: res.usage?.prompt_tokens ?? 0, output: res.usage?.completion_tokens ?? 0 };
    const choice = res.choices?.[0];
    const record: UsageRecord = { ...base, usage, costUsd: estimateCostUsd(body.model, usage), ok: true,
      stopReason: choice?.finish_reason ?? null, ms: Date.now() - started };
    const text = (choice?.message?.content ?? '').trim();

    let reason: AiError['reason'] | null = null;
    let value: unknown = text;
    if (choice?.finish_reason === 'content_filter') reason = 'refused';
    else if (choice?.finish_reason === 'length') reason = 'truncated';
    else if (!text) reason = 'invalid_output';
    else if (args.schema) {
      try {
        const check = args.schema.safeParse(extractJson(text));
        if (check.success) value = check.data; else reason = 'invalid_output';
      } catch { reason = 'invalid_output'; }
    }
    if (!reason) { await log(record); return value as RunOutput<S>; }
    await log({ ...record, ok: false, error: reason });
    last = new AiError(reason);
    if (reason !== 'invalid_output') break;   // red ve kesilme yeniden denenince düzelmez
  }
  throw last;
}
