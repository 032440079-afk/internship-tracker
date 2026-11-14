/*
 * Worker ayarları. Gizli olanlar (servis hesabı, Anthropic anahtarı) Cloudflare Secrets'ta durur:
 *   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
 *   npx wrangler secret put ANTHROPIC_API_KEY
 * Gizli olmayanlar wrangler.toml [vars] altında. Emulator değişkenleri yalnızca yerelde ve testte doludur.
 */
export interface Env {
  FIREBASE_PROJECT_ID: string;
  /** Servis hesabı JSON'u (tek satır). Emulator'da gerekmez. */
  FIREBASE_SERVICE_ACCOUNT?: string;
  ANTHROPIC_API_KEY?: string;
  /** Virgülle ayrılmış izinli kökenler, ör. "https://internshipeu-d40b7.web.app,http://localhost:5173" */
  ALLOWED_ORIGINS: string;
  /** Yalnızca yerel: "127.0.0.1:8080" */
  FIRESTORE_EMULATOR_HOST?: string;
  /** Yalnızca yerel: "127.0.0.1:9099" */
  AUTH_EMULATOR_HOST?: string;
}

export const usingEmulator = (env: Env) => !!(env.FIRESTORE_EMULATOR_HOST || env.AUTH_EMULATOR_HOST);
