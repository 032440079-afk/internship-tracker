/*
 * Worker ayarları. Gizli olanlar (servis hesabı, AI anahtarları, Gmail yetkisi) Cloudflare Secrets'ta durur:
 *   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
 *   npx wrangler secret put ANTHROPIC_API_KEY
 *   npx wrangler secret put NVIDIA_API_KEY            (yedek sağlayıcı, isteğe bağlı)
 *   npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET (Başvuru asistanı: Gmail taslağı + Drive'daki CV)
 *   npx wrangler secret put GOOGLE_OAUTH_REFRESH_TOKEN
 * Gizli olmayanlar wrangler.toml [vars] altında. Emulator değişkenleri yalnızca yerelde ve testte doludur.
 */
export interface Env {
  FIREBASE_PROJECT_ID: string;
  /** Servis hesabı JSON'u (tek satır). Emulator'da gerekmez. */
  FIREBASE_SERVICE_ACCOUNT?: string;
  /** Anthropic API anahtarı (sk-ant-…); varsayılan AI sağlayıcısı */
  ANTHROPIC_API_KEY?: string;
  /** "nvidia" verilirse bütün AI görevleri NVIDIA'ya gider (geri dönüş anahtarı) */
  AI_PROVIDER?: string;
  /** Başvuru asistanı (yalnızca admin): Google OAuth istemcisi ve kurucunun kalıcı yenileme token'ı */
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REFRESH_TOKEN?: string;
  /** Gmail taslağına eklenecek CV'nin Google Drive dosya kimliği (PDF) */
  CV_DRIVE_FILE_ID?: string;
  /** build.nvidia.com API anahtarı (nvapi-…) */
  NVIDIA_API_KEY?: string;
  /** İsteğe bağlı: bütün görevlerde kullanılacak model (ör. denemek için) */
  NIM_MODEL?: string;
  /** Virgülle ayrılmış izinli kökenler, ör. "https://internshipeu-d40b7.web.app,http://localhost:5173" */
  ALLOWED_ORIGINS: string;
  /** Yalnızca yerel: "127.0.0.1:8080" */
  FIRESTORE_EMULATOR_HOST?: string;
  /** Yalnızca yerel: "127.0.0.1:9099" */
  AUTH_EMULATOR_HOST?: string;
}

export const usingEmulator = (env: Env) => !!(env.FIRESTORE_EMULATOR_HOST || env.AUTH_EMULATOR_HOST);
