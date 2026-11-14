/*
 * Görev → model eşlemesi ve fiyatlar TEK YERDE. Model ya da sağlayıcı değişecekse yalnızca bu dosya değişir.
 * Görev tanımındaki karar: Haiku 5.5 ayrıştırma/çıkarma/eşleştirme/ATS, Sonnet 5.5 ön yazı.
 */
export type ModelId = 'claude-haiku-5-5' | 'claude-sonnet-5-5';
export type Effort = 'low' | 'medium' | 'high';

export interface TaskConfig {
  model: ModelId;
  /** Düşünme payı dahil üst sınır (Haiku 5.5 varsayılan olarak düşünür, düşünme de max_tokens'tan yer) */
  maxTokens: number;
  effort: Effort;
}

export const TASKS = {
  parseJob: { model: 'claude-haiku-5-5', maxTokens: 4000, effort: 'low' },
  extractRequirements: { model: 'claude-haiku-5-5', maxTokens: 4000, effort: 'low' },
  parseCv: { model: 'claude-haiku-5-5', maxTokens: 8000, effort: 'low' },
  matchProfile: { model: 'claude-haiku-5-5', maxTokens: 4000, effort: 'medium' },
  atsAnalysis: { model: 'claude-haiku-5-5', maxTokens: 6000, effort: 'medium' },
  coverLetter: { model: 'claude-sonnet-5-5', maxTokens: 8000, effort: 'medium' },
  selfTest: { model: 'claude-haiku-5-5', maxTokens: 1000, effort: 'low' },
} as const satisfies Record<string, TaskConfig>;
export type TaskName = keyof typeof TASKS;

/*
 * Dolar / milyon token (2026-11 liste fiyatı). Haiku 5.5 fiyatı 100K token'a kadar olan istemler için;
 * üstü $0,50/$2,50. Önbelleğe yazma 5 dakikalık TTL'de girdinin 1,25 katı. Batch tüm kalemlerde %50.
 */
export const PRICES: Record<ModelId, { input: number; output: number; cacheRead: number; longInput?: number; longOutput?: number }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, longInput: 0.5, longOutput: 2.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
};
export const CACHE_WRITE_FACTOR = 1.25;
export const BATCH_FACTOR = 0.5;
export const LONG_PROMPT_TOKENS = 100_000;
