/*
 * Anthropic istemcisi. Anahtar Secret Manager'dan (ANTHROPIC_API_KEY) gelir; koda, git'e, istemciye girmez.
 * AI kullanan her Function `secrets: [ANTHROPIC_API_KEY]` ile tanımlanmalı.
 * Testler gerçek API'yi çağırmasın diye istemci değiştirilebilir (setClientForTests).
 */
import Anthropic from '@anthropic-ai/sdk';
import { defineSecret } from 'firebase-functions/params';

export const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

export interface LlmClient {
  messages: Pick<Anthropic['messages'], 'create'>;
  beta: { messages: Pick<Anthropic['beta']['messages'], 'create'> };
}

let override: LlmClient | null = null;
let real: Anthropic | null = null;

export function setClientForTests(c: LlmClient | null) { override = c; }

export function llm(): LlmClient {
  if (override) return override;
  if (!real) real = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 2, timeout: 120_000 });
  return real;
}

export function batchClient(): Anthropic {
  if (!real) real = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 2, timeout: 120_000 });
  return real;
}
