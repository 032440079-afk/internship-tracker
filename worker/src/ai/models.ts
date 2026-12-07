/*
 * Sağlayıcılar, görev → model eşlemesi ve fiyatlar TEK YERDE. Model ya da sağlayıcı değişecekse yalnızca bu dosya
 * (ve gizli anahtarın adı) değişir.
 *
 * Eskiden (2026-11-14) her şey NVIDIA API'deydi; kullanıcı kararıyla (2026-11-25) varsayılan sağlayıcı Anthropic:
 * ayrıştırma, uygunluk ve ATS Haiku'da, ön yazı ve e-posta Sonnet'te (PLAN.md'deki ilk karar). NVIDIA yedek olarak
 * durur: Env'de AI_PROVIDER=nvidia verilirse bütün görevler NVIDIA'ya gider (kod yayını olmadan geri dönüş).
 * NVIDIA'nın ücretsiz deneme koşulları ticari kullanıma izin vermiyor; satıştan önce yalnızca Anthropic kalmalı.
 */
export const PROVIDERS = {
  anthropic: {
    name: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    /** Env'deki gizli anahtarın adı (Cloudflare Secrets) */
    keyEnv: 'ANTHROPIC_API_KEY',
  },
  nvidia: {
    name: 'nvidia',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyEnv: 'NVIDIA_API_KEY',
    /** Env'de NIM_MODEL tanımlıysa NVIDIA'daki bütün görevlerde o kullanılır */
    modelEnv: 'NIM_MODEL',
  },
} as const;
export type ProviderName = keyof typeof PROVIDERS;

/** Geriye dönük uyum: eski kod PROVIDER'ı NVIDIA olarak tanır. */
export const PROVIDER = PROVIDERS.nvidia;

export const HAIKU = 'claude-haiku-5-5';
export const SONNET = 'claude-sonnet-5-5';
// Eski gece hattının kullandığı ve çalıştığı bilinen NVIDIA modeli (yedek).
export const NIM_DEFAULT = 'nvidia/nemotron-3.5-lightning-30b-a3b';

/*
 * thinking: yalnızca NVIDIA modeli için anlamlı (yanıttan önce "düşünür", düşünme de max_tokens'tan yer).
 * Anthropic'e gönderilmez.
 */
/*
 * structured: Anthropic'te yanıt API tarafında şemaya zorlanır (output_config.format). Eskiden yalnızca talimatta şema
 * veriliyordu; parseListing'de model ilanların ~%4'ünde alan atlıyor ya da uyduruyordu ve çağrı boşa gidiyordu.
 */
export interface TaskConfig { model: string; maxTokens: number; temperature: number; thinking: boolean; structured?: boolean }

export const TASKS = {
  parseJob: { model: HAIKU, maxTokens: 2000, temperature: 0, thinking: false },
  extractRequirements: { model: HAIKU, maxTokens: 2000, temperature: 0, thinking: false },
  // Gece hattı: ilan listesindeki her ilanın sayfasından nitelikler, tarih, süre, dil (handlers/listings.ts)
  parseListing: { model: HAIKU, maxTokens: 2000, temperature: 0, thinking: false, structured: true },
  // Admin, bir kez: eski CV uyum kayıtlarındaki eksik maddelerini iki dile çevirir (handlers/gaps.ts)
  translateGaps: { model: HAIKU, maxTokens: 6000, temperature: 0, thinking: false },
  parseCv: { model: HAIKU, maxTokens: 4000, temperature: 0, thinking: false },
  matchProfile: { model: HAIKU, maxTokens: 4000, temperature: 0, thinking: true },
  atsAnalysis: { model: HAIKU, maxTokens: 4000, temperature: 0.2, thinking: true },
  coverLetter: { model: SONNET, maxTokens: 2000, temperature: 0.6, thinking: false },
  outreachEmail: { model: SONNET, maxTokens: 2500, temperature: 0.5, thinking: false },
  // Humanizer: taslağı olguları değiştirmeden doğal üsluba çevirir (apply/humanize.ts)
  humanize: { model: SONNET, maxTokens: 3000, temperature: 0.7, thinking: false },
  selfTest: { model: HAIKU, maxTokens: 200, temperature: 0, thinking: false },
} as const satisfies Record<string, TaskConfig>;
export type TaskName = keyof typeof TASKS;

/** Görevin gideceği sağlayıcı: claude-* modeller Anthropic'e, gerisi NVIDIA'ya; AI_PROVIDER=nvidia hepsini çevirir. */
export function providerFor(model: string, override?: string): ProviderName {
  if (override === 'nvidia') return 'nvidia';
  return model.startsWith('claude-') ? 'anthropic' : 'nvidia';
}

/** Dolar / milyon token (2026-11-25 fiyat listesi). Tanımsız model 0 sayılır. */
export const PRICES: Record<string, { input: number; output: number }> = {
  [HAIKU]: { input: 0.1, output: 0.5 },
  [SONNET]: { input: 2, output: 10 },
  [NIM_DEFAULT]: { input: 0, output: 0 },
};
