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

/*
 * thinking: bu model varsayılan olarak yanıttan önce "düşünür" ve düşünme de max_tokens'tan yer
 * (gerçek denemede küçük bir JSON için ~1.000 token, ön yazı 2.000'de kesildi). Ayıklama işlerinde kapalı
 * (hızlı, ucuz); yargı gerektiren işlerde açık ve pay geniş.
 */
export interface TaskConfig { model: string; maxTokens: number; temperature: number; thinking: boolean }

export const TASKS = {
  parseJob: { model: DEFAULT_MODEL, maxTokens: 2000, temperature: 0, thinking: false },
  extractRequirements: { model: DEFAULT_MODEL, maxTokens: 2000, temperature: 0, thinking: false },
  parseCv: { model: DEFAULT_MODEL, maxTokens: 4000, temperature: 0, thinking: false },
  matchProfile: { model: DEFAULT_MODEL, maxTokens: 6000, temperature: 0, thinking: true },
  atsAnalysis: { model: DEFAULT_MODEL, maxTokens: 8000, temperature: 0.2, thinking: true },
  coverLetter: { model: DEFAULT_MODEL, maxTokens: 2000, temperature: 0.6, thinking: false },
  selfTest: { model: DEFAULT_MODEL, maxTokens: 200, temperature: 0, thinking: false },
} as const satisfies Record<string, TaskConfig>;
export type TaskName = keyof typeof TASKS;

/** Dolar / milyon token. Ücretsiz katmanda 0; ücretli modele geçilince buraya yazılır ve kayıtlar maliyeti gösterir. */
export const PRICES: Record<string, { input: number; output: number }> = {
  [DEFAULT_MODEL]: { input: 0, output: 0 },
};
