/*
 * Tek AI giriş noktası. Sağlayıcı models.ts'de: Anthropic Messages API (varsayılan) ya da NVIDIA'nın OpenAI uyumlu
 * chat/completions ucu (yedek). Her çağrı:
 *  - görevin modelini ve sınırlarını models.ts'den alır,
 *  - şema verilmişse modelden yalnızca JSON ister, yanıttan JSON'u ayıklar ve zod ile doğrular;
 *    bozuk çıktıda bir kez daha dener (bu sağlayıcıda şema garantisi yok),
 *  - kullanıcı, işlem türü, model, girdi/çıktı token'ları ve tahmini maliyeti aiUsage'e yazar
 *    (başarısız çağrılar da kaydedilir).
 * Gizlilik: buraya yalnızca CV, kişinin kendi yüklediği transkript ve öğrenci belgesi, ön yazı/motivasyon metni
 * gönderilir (2026-12-06'ya dek transkript ve belge yalnızca admin'deydi); referans ve Google (Gmail) verisi asla.
 */
import { z } from 'zod';
import type { Env } from '../env.js';
import type { Firestore } from '../google/firestore.js';
import { estimateCostUsd, type TokenUsage } from './cost.js';

// Anthropic'e ayarlı bir görev AI_PROVIDER=nvidia ile NVIDIA'ya çevrilince kullanılacak model
const NIM_FALLBACK = 'nvidia/nemotron-3.5-lightning-30b-a3b';
import { PROVIDERS, TASKS, providerFor, type ProviderName, type TaskName } from './models.js';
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
  /** Belgeler (kullanıcının kendi CV'si, transkripti, öğrenci belgesi; PDF): Anthropic'te document bloğu olarak gider */
  documents?: { mediaType: 'application/pdf'; data: string /* base64 */ }[];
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

/** Sağlayıcıdan bağımsız yanıt: metin, duruş nedeni ve token kullanımı. */
interface Reply {
  model?: string;
  text: string;
  /** 'stop' | 'truncated' | 'refused' */
  stop: 'stop' | 'truncated' | 'refused';
  rawStop: string | null;
  usage: TokenUsage;
}

// Structured outputs'un desteklemediği JSON Schema anahtarları (sayı/metin/dizi sınırları, desen). Bunlar API'ye
// gönderilmez; zod yine istemci tarafında doğrular.
const UNSUPPORTED = new Set(['$schema', 'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
  'multipleOf', 'minItems', 'maxItems', 'pattern', 'format']);

/** zod şemasını structured outputs'un kabul ettiği JSON Schema'ya çevirir: her nesne additionalProperties:false. */
export function apiSchema(schema: z.ZodType): Record<string, unknown> {
  const clean = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(clean);
    if (!v || typeof v !== 'object') return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!UNSUPPORTED.has(k)) out[k] = clean(x);
    if (out.type === 'object' || out.properties) out.additionalProperties = false;
    return out;
  };
  return clean(z.toJSONSchema(schema, { target: 'draft-7' })) as Record<string, unknown>;
}

export interface Built { provider: ProviderName; model: string; body: Record<string, unknown> }

export function buildBody(args: RunInput<z.ZodType | undefined>, env: Env): Built {
  const cfg = TASKS[args.task];
  const e = env as unknown as Record<string, string | undefined>;
  const system = args.schema
    ? `${args.system}\n\nReply with ONE JSON object only, no prose and no code fences. It must match this JSON Schema:\n${JSON.stringify(z.toJSONSchema(args.schema, { target: 'draft-7' }))}`
    : args.system;
  const provider = providerFor(cfg.model, e.AI_PROVIDER);
  if (provider === 'anthropic') {
    // Sabit talimat ve kullanıcı bağlamı (CV) önbelleğe alınır: aynı CV ile art arda yapılan ilan analizlerinde
    // girdi maliyeti düşer. Önbellek alt sınırının altındaki metinlerde Anthropic işareti yok sayar.
    const content: Record<string, unknown>[] = [];
    if (args.context) content.push({ type: 'text', text: args.context, cache_control: { type: 'ephemeral' } });
    for (const d of args.documents ?? []) content.push({ type: 'document', source: { type: 'base64', media_type: d.mediaType, data: d.data } });
    content.push({ type: 'text', text: args.input });
    return {
      provider, model: cfg.model,
      body: {
        model: cfg.model,
        // Eskiden temperature gönderiliyordu; Haiku/Sonnet 5.5 bunu 400 ile reddediyor, ayarı yalnızca NVIDIA'da kaldı.
        // Bu modellerde düşünme hep açık ve max_tokens'tan pay alır: tavan yükseltildi (ödenen yalnızca kullanılan),
        // derinlik effort ile ayarlanır (düşünme gerektirmeyen ayrıştırma görevleri low).
        max_tokens: Math.max(cfg.maxTokens, 16_000),
        output_config: {
          effort: cfg.thinking ? 'medium' : 'low',
          ...('structured' in cfg && cfg.structured && args.schema ? { format: { type: 'json_schema', schema: apiSchema(args.schema) } } : {}),
        },
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content }],
      },
    };
  }
  // NVIDIA'nın OpenAI uyumlu ucu PDF okumaz; belge gerektiren görev yedek sağlayıcıda çalışmaz
  if (args.documents?.length) throw new AiError('api_error', 'documents_unsupported_on_nvidia');
  const model = e[PROVIDERS.nvidia.modelEnv] || (cfg.model.startsWith('claude-') ? NIM_FALLBACK : cfg.model);
  return {
    provider, model,
    body: {
      model,
      max_tokens: cfg.maxTokens,
      temperature: cfg.temperature,
      // NVIDIA NIM'e özel alan: düşünmeyi aç/kapat (bkz. models.ts)
      chat_template_kwargs: { enable_thinking: cfg.thinking },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: args.context ? `${args.context}\n\n---\n\n${args.input}` : args.input },
      ],
    },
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

interface AnthropicResponse {
  model?: string;
  stop_reason?: string | null;
  content?: { type: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
}
interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

function normalize(provider: ProviderName, raw: unknown): Reply {
  if (provider === 'anthropic') {
    const r = raw as AnthropicResponse;
    const u = r.usage ?? {};
    const text = (r.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
    const rawStop = r.stop_reason ?? null;
    return {
      model: r.model, text, rawStop,
      stop: rawStop === 'max_tokens' ? 'truncated' : rawStop === 'refusal' ? 'refused' : 'stop',
      // Maliyet tahmini için: önbelleğe yazma ~1.25x, önbellekten okuma ~0.1x girdi fiyatı
      usage: {
        input: (u.input_tokens ?? 0) + Math.round((u.cache_creation_input_tokens ?? 0) * 1.25) + Math.round((u.cache_read_input_tokens ?? 0) * 0.1),
        output: u.output_tokens ?? 0,
      },
    };
  }
  const r = raw as ChatResponse;
  const choice = r.choices?.[0];
  const rawStop = choice?.finish_reason ?? null;
  return {
    model: r.model, text: (choice?.message?.content ?? '').trim(), rawStop,
    stop: rawStop === 'length' ? 'truncated' : rawStop === 'content_filter' ? 'refused' : 'stop',
    usage: { input: r.usage?.prompt_tokens ?? 0, output: r.usage?.completion_tokens ?? 0 },
  };
}

async function post(built: Built, deps: RunDeps): Promise<Reply> {
  const p = PROVIDERS[built.provider];
  const key = (deps.env as unknown as Record<string, string | undefined>)[p.keyEnv];
  if (!key) throw new AiError('api_error', `${p.keyEnv} tanımlı değil`);
  const url = built.provider === 'anthropic' ? `${p.baseUrl}/messages` : `${p.baseUrl}/chat/completions`;
  const headers: Record<string, string> = built.provider === 'anthropic'
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }
    : { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await f(url, { method: 'POST', headers, body: JSON.stringify(built.body), signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      if (attempt < 2) { await sleep(500 * 2 ** attempt); continue; }
      throw new AiError('api_error', `network: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (res.ok) return normalize(built.provider, await res.json());
    // 429: hız sınırı; 529: Anthropic aşırı yük. Kısa bekleyip dener; geçmezse kullanıcıya "yoğun" denir.
    const busy = res.status === 429 || res.status === 529;
    if ((busy || res.status >= 500) && attempt < 2) { await sleep(1500 * 2 ** attempt); continue; }
    // Eskiden yalnızca durum kodu kaydedilirdi; 400'ün nedeni (ör. desteklenmeyen parametre) görünmüyordu.
    // Sağlayıcının hata mesajı aiUsage'e kısa hâliyle yazılır (istek içeriği değil, yalnızca API'nin açıklaması).
    const reason = await res.json().then((b: { error?: { message?: string } }) => b?.error?.message ?? '').catch(() => '');
    throw new AiError(busy ? 'busy' : 'api_error', `http_${res.status}${reason ? `: ${String(reason).slice(0, 200)}` : ''}`);
  }
}

export async function runTask<S extends z.ZodType | undefined = undefined>(args: RunInput<S>, deps: RunDeps): Promise<RunOutput<S>> {
  const log = deps.log ?? ((r: UsageRecord) => writeUsage(deps.db!, r));
  const built = buildBody(args, deps.env);
  const tries = args.schema ? 2 : 1;
  let last: AiError = new AiError('invalid_output');
  for (let i = 0; i < tries; i++) {
    const started = Date.now();
    const base = { uid: args.uid, task: args.task, model: built.model, provider: built.provider as string, meta: args.meta ?? {} };
    let res: Reply;
    try {
      res = await post(built, deps);
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('api_error', String(e));
      await log({ ...base, usage: { input: 0, output: 0 }, costUsd: 0, ok: false, error: err.message, ms: Date.now() - started });
      throw err;
    }
    const usage = res.usage;
    const record: UsageRecord = { ...base, usage, costUsd: estimateCostUsd(built.model, usage), ok: true,
      stopReason: res.rawStop, ms: Date.now() - started };
    const text = res.text;

    let reason: AiError['reason'] | null = null;
    let value: unknown = text;
    if (res.stop === 'refused') reason = 'refused';
    else if (res.stop === 'truncated') reason = 'truncated';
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
