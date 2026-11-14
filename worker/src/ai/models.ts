/*
 * Sağlayıcı, görev → model eşlemesi ve fiyatlar TEK YERDE. Model ya da sağlayıcı değişecekse yalnızca bu dosya
 * (ve gizli anahtarın adı) değişir.
 * Kullanıcı kararı (2026-11-14): Anthropic yerine NVIDIA API (build.nvidia.com, OpenAI uyumlu uç).
 * Sonuçları: prompt önbelleği ve Batch API yok; ücretsiz katmanda dakika başı istek sınırı var.
 * Not: NVIDIA'nın ücretsiz deneme koşulları ticari kullanıma izin vermiyor; satışa geçmeden önce ücretli
 * bir sağlayıcıya geçilmeli (yalnızca PROVIDER ve TASKS değişir).
 */
export const PROVIDER = {
  name: 'nvidia',
  baseUrl: 'https://integrate.api.nvidia.com/v1',
  /** Env'deki gizli anahtarın adı (Cloudflare Secrets) */
  keyEnv: 'NVIDIA_API_KEY',
  /** Env'de NIM_MODEL tanımlıysa bütün görevlerde o kullanılır (model değiştirmeyi kod yayını olmadan dener) */
  modelEnv: 'NIM_MODEL',
} as const;

// Eski gece hattının kullandığı ve çalıştığı bilinen model.
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

export interface TaskConfig { model: string; maxTokens: number; temperature: number }

export const TASKS = {
  parseJob: { model: DEFAULT_MODEL, maxTokens: 2000, temperature: 0 },
  extractRequirements: { model: DEFAULT_MODEL, maxTokens: 2000, temperature: 0 },
  parseCv: { model: DEFAULT_MODEL, maxTokens: 4000, temperature: 0 },
  matchProfile: { model: DEFAULT_MODEL, maxTokens: 2000, temperature: 0 },
  atsAnalysis: { model: DEFAULT_MODEL, maxTokens: 3000, temperature: 0.2 },
  coverLetter: { model: DEFAULT_MODEL, maxTokens: 2000, temperature: 0.6 },
  selfTest: { model: DEFAULT_MODEL, maxTokens: 200, temperature: 0 },
} as const satisfies Record<string, TaskConfig>;
export type TaskName = keyof typeof TASKS;

/** Dolar / milyon token. Ücretsiz katmanda 0; ücretli modele geçilince buraya yazılır ve kayıtlar maliyeti gösterir. */
export const PRICES: Record<string, { input: number; output: number }> = {
  [DEFAULT_MODEL]: { input: 0, output: 0 },
};
