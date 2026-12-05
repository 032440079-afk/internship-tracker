import { PRICES } from './models.js';

export interface TokenUsage { input: number; output: number }

/** Tahmini maliyet (USD). Fiyatı tanımlı olmayan model 0 sayılır. Faturanın yerini tutmaz. */
export function estimateCostUsd(model: string, u: TokenUsage): number {
  const p = PRICES[model] ?? { input: 0, output: 0 };
  return Math.round(((u.input * p.input + u.output * p.output) / 1e6) * 1e6) / 1e6;
}
