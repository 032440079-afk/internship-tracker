/*
 * Anthropic istemcisi. Anahtar Cloudflare Secrets'tan (ANTHROPIC_API_KEY) gelir; koda, git'e, istemciye girmez.
 * Testler gerçek API'yi çağırmasın diye istemci değiştirilebilir (setClientForTests).
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../env.js';

export interface LlmClient {
  messages: Pick<Anthropic['messages'], 'create'>;
  beta: { messages: Pick<Anthropic['beta']['messages'], 'create'> };
}

let override: LlmClient | null = null;
const clients = new Map<string, Anthropic>();

export function setClientForTests(c: LlmClient | null) { override = c; }

export function anthropic(env: Env): Anthropic {
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY tanımlı değil');
  let c = clients.get(env.ANTHROPIC_API_KEY);
  if (!c) {
    c = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000 });
    clients.set(env.ANTHROPIC_API_KEY, c);
  }
  return c;
}

export function llm(env: Env): LlmClient {
  return override ?? anthropic(env);
}
