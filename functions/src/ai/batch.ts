/*
 * Gece toplu işleme (Message Batches API, %50 indirim). Faz 3'te ilan ayrıştırma bunu kullanır:
 * gece toplanan ilanlar tek bir batch olarak gönderilir, sonuçlar ertesi tetiklemede toplanır.
 * Sonuçlar herhangi bir sırayla gelir: her zaman custom_id ile eşlenir.
 * Batch'te kullanıcı yoktur (uid null): maliyet "sistem" olarak kaydedilir.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { db } from '../lib/admin.js';
import { batchClient } from './client.js';
import { estimateCostUsd } from './cost.js';
import { PRICES, type ModelId, type TaskName } from './models.js';
import { buildParams } from './run.js';
import { writeUsage } from './usage.js';

export interface BatchItem { customId: string; input: string }

export async function submitBatch(task: TaskName, system: string, items: BatchItem[], schema?: z.ZodType): Promise<string> {
  if (items.length === 0) throw new Error('boş batch');
  if (items.length > 100_000) throw new Error('batch en fazla 100.000 istek alır');
  const requests = items.map((it) => ({
    custom_id: it.customId,
    params: buildParams({ uid: null, task, system, input: it.input, schema }),
  }));
  const b = await batchClient().messages.batches.create({ requests });
  await db.doc(`aiBatches/${b.id}`).set({ task, count: items.length, status: b.processing_status, createdAt: FieldValue.serverTimestamp() });
  return b.id;
}

export type BatchResult<T> = { customId: string; ok: true; value: T } | { customId: string; ok: false; error: string };

/** Batch bittiyse sonuçları döndürür, bitmediyse null. Her sonucun token kullanımı aiUsage'e yazılır. */
export async function collectBatch<T>(batchId: string, schema?: z.ZodType<T>): Promise<BatchResult<T>[] | null> {
  const client = batchClient();
  const b = await client.messages.batches.retrieve(batchId);
  if (b.processing_status !== 'ended') return null;
  const meta = (await db.doc(`aiBatches/${batchId}`).get()).data() ?? {};
  const out: BatchResult<T>[] = [];
  for await (const r of await client.messages.batches.results(batchId)) {
    if (r.result.type !== 'succeeded') { out.push({ customId: r.custom_id, ok: false, error: r.result.type }); continue; }
    const msg = r.result.message;
    const usage = {
      input: msg.usage.input_tokens, output: msg.usage.output_tokens,
      cacheRead: msg.usage.cache_read_input_tokens ?? 0, cacheWrite: msg.usage.cache_creation_input_tokens ?? 0,
    };
    const model = (msg.model in PRICES ? msg.model : 'claude-haiku-5-5') as ModelId;
    await writeUsage({ uid: null, task: String(meta.task ?? 'batch'), model, usage, costUsd: estimateCostUsd(model, usage, true),
      batch: true, ok: msg.stop_reason === 'end_turn', stopReason: msg.stop_reason ?? null, meta: { batchId, customId: r.custom_id } });
    if (msg.stop_reason !== 'end_turn') { out.push({ customId: r.custom_id, ok: false, error: msg.stop_reason ?? 'unknown' }); continue; }
    const text = msg.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('');
    if (!schema) { out.push({ customId: r.custom_id, ok: true, value: text as T }); continue; }
    try {
      const v = schema.safeParse(JSON.parse(text));
      out.push(v.success ? { customId: r.custom_id, ok: true, value: v.data } : { customId: r.custom_id, ok: false, error: 'invalid_output' });
    } catch {
      out.push({ customId: r.custom_id, ok: false, error: 'invalid_output' });
    }
  }
  await db.doc(`aiBatches/${batchId}`).update({ status: 'collected', collectedAt: FieldValue.serverTimestamp() });
  return out;
}
