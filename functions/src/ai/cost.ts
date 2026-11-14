import { BATCH_FACTOR, CACHE_WRITE_FACTOR, LONG_PROMPT_TOKENS, PRICES, type ModelId } from './models.js';

export interface TokenUsage {
  input: number;        // önbelleğe girmeyen girdi
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** Tahmini maliyet (USD). Faturanın yerini tutmaz; kullanıcı başı maliyeti izlemek için. */
export function estimateCostUsd(model: ModelId, u: TokenUsage, batch = false): number {
  const p = PRICES[model];
  const prompt = u.input + u.cacheRead + u.cacheWrite;
  const long = p.longInput !== undefined && prompt > LONG_PROMPT_TOKENS;
  const inPrice = long ? p.longInput! : p.input;
  const outPrice = long ? p.longOutput! : p.output;
  const usd = (u.input * inPrice + u.cacheWrite * inPrice * CACHE_WRITE_FACTOR + u.cacheRead * p.cacheRead + u.output * outPrice) / 1e6;
  return Math.round(usd * (batch ? BATCH_FACTOR : 1) * 1e6) / 1e6;
}
