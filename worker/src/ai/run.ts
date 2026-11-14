/*
 * Tek AI giriş noktası. Her çağrı:
 *  - görevin modelini/effort'unu models.ts'den alır,
 *  - sabit sistem talimatını ve (varsa) kullanıcının CV metnini önbelleğe alınacak önek olarak koyar
 *    (aynı kullanıcının art arda analizlerinde CV yeniden ücretlendirilmez),
 *  - şema verilmişse yapılandırılmış JSON ister ve zod ile ayrıca doğrular,
 *  - kullanıcı, işlem türü, model, girdi/çıktı/önbellek token'ları ve tahmini maliyeti aiUsage'e yazar
 *    (başarısız ve reddedilen çağrılar da; maliyet her durumda oluşur).
 * Gizlilik: buraya yalnızca CV ve ön yazı/motivasyon metni gönderilir; transkript, sertifika, referans asla.
 */
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { estimateCostUsd, type TokenUsage } from './cost.js';
import { llm } from './client.js';
import type { Env } from '../env.js';
import type { Firestore } from '../google/firestore.js';
import { PRICES, TASKS, type ModelId, type TaskName } from './models.js';
import { writeUsage, type UsageRecord } from './usage.js';

export class AiError extends Error {
  constructor(public reason: 'refused' | 'truncated' | 'invalid_output' | 'api_error', detail = '') {
    super(detail || reason);
  }
}

export interface RunInput<S extends z.ZodType | undefined> {
  /** null = sistem işi (ör. gece ilan ayrıştırma) */
  uid: string | null;
  task: TaskName;
  /** Sabit talimat: kullanıcıya/zamana göre değişen hiçbir şey içermemeli (yoksa önbellek tutmaz) */
  system: string;
  /** Önbelleğe alınacak kullanıcıya özel bağlam (ör. CV metni). Değişken kısım `input`'ta. */
  context?: string;
  input: string;
  schema?: S;
  /** Kayıtta işlemi tanımlamak için kısa etiketler (ör. jobId); kişisel veri konmaz */
  meta?: Record<string, string | number | boolean>;
}

export type RunOutput<S> = S extends z.ZodType ? z.infer<S> : string;

export interface RunDeps { env: Env; db?: Firestore; log?: (r: UsageRecord) => Promise<void>; now?: () => number }

function usageOf(u: Anthropic.Usage | undefined): TokenUsage {
  return {
    input: u?.input_tokens ?? 0,
    output: u?.output_tokens ?? 0,
    cacheRead: u?.cache_read_input_tokens ?? 0,
    cacheWrite: u?.cache_creation_input_tokens ?? 0,
  };
}

export function buildParams(args: RunInput<z.ZodType | undefined>) {
  const cfg = TASKS[args.task];
  const content: Anthropic.TextBlockParam[] = [];
  if (args.context) content.push({ type: 'text', text: args.context, cache_control: { type: 'ephemeral' } });
  content.push({ type: 'text', text: args.input });
  return {
    model: cfg.model,
    max_tokens: cfg.maxTokens,
    system: [{ type: 'text' as const, text: args.system, cache_control: { type: 'ephemeral' as const } }],
    messages: [{ role: 'user' as const, content }],
    output_config: {
      effort: cfg.effort,
      ...(args.schema ? { format: { type: 'json_schema' as const, schema: z.toJSONSchema(args.schema, { target: 'draft-7' }) } } : {}),
    },
  };
}

export async function runTask<S extends z.ZodType | undefined = undefined>(args: RunInput<S>, deps: RunDeps): Promise<RunOutput<S>> {
  const log = deps.log ?? ((r: UsageRecord) => writeUsage(deps.db!, r));
  const params = buildParams(args);
  const started = (deps.now ?? Date.now)();
  let msg: Anthropic.Message;
  try {
    // Sonnet 5.5 bir isteği güvenlik sınıflandırıcısı yüzünden geri çevirirse sunucu tarafında yedek modele düşer
    // (Haiku 5.5'te bu özellik yok). Yedek model de çevirirse stop_reason yine "refusal" olur.
    msg = params.model === 'claude-sonnet-5-5'
      ? (await llm(deps.env).beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })) as unknown as Anthropic.Message
      : await llm(deps.env).messages.create(params);
  } catch (e) {
    await log({ uid: args.uid, task: args.task, model: params.model, usage: usageOf(undefined), costUsd: 0, batch: false,
      ok: false, error: e instanceof Anthropic.APIError ? `api_${e.status}` : 'network', ms: Date.now() - started, meta: args.meta ?? {} });
    throw new AiError('api_error', e instanceof Error ? e.message : String(e));
  }

  const usage = usageOf(msg.usage);
  const model = (msg.model in PRICES ? msg.model : params.model) as ModelId;
  const record: UsageRecord = { uid: args.uid, task: args.task, model, usage, costUsd: estimateCostUsd(model, usage), batch: false,
    ok: true, stopReason: msg.stop_reason ?? null, ms: Date.now() - started, meta: args.meta ?? {} };

  const fail = async (reason: AiError['reason']) => { await log({ ...record, ok: false, error: reason }); throw new AiError(reason); };
  if (msg.stop_reason === 'refusal') return fail('refused');
  if (msg.stop_reason === 'max_tokens') return fail('truncated');

  const text = msg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('').trim();
  if (!args.schema) {
    if (!text) return fail('invalid_output');
    await log(record);
    return text as RunOutput<S>;
  }
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return fail('invalid_output'); }
  const check = args.schema.safeParse(parsed);
  if (!check.success) return fail('invalid_output');
  await log(record);
  return check.data as RunOutput<S>;
}
