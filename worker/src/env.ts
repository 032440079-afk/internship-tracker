/*
 * Worker ayarları. Gizli olanlar (servis hesabı, AI anahtarları, Gmail yetkisi) Cloudflare Secrets'ta durur:
 *   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
 *   npx wrangler secret put ANTHROPIC_API_KEY
 *   npx wrangler secret put NVIDIA_API_KEY            (yedek sağlayıcı, isteğe bağlı)
 *   npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET (Başvuru asistanı: Gmail taslağı + Drive'daki CV)
 *   npx wrangler secret put GOOGLE_OAUTH_REFRESH_TOKEN
 *   npx wrangler secret put GOOGLE_WEB_CLIENT_SECRET   (üyelerin kendi Gmail'ini bağlaması; Web uygulaması istemcisi)
 *   npx wrangler secret put JOB_PARSE_KEY              (gece hattının ilan ayrıştırma ucu; GitHub'da da aynı değer)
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
  /** Kurucunun (admin) yedek Google bağlantısı: Masaüstü OAuth istemcisi ve kalıcı yenileme token'ı */
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REFRESH_TOKEN?: string;
  /** Üyelerin kendi Google hesabını bağladığı Web uygulaması OAuth istemcisi (yalnızca gmail.compose) */
  GOOGLE_WEB_CLIENT_ID?: string;
  GOOGLE_WEB_CLIENT_SECRET?: string;
  /** Gece hattının (Python) ilan ayrıştırma ucuna (POST /internal/parseListing) gönderdiği ortak anahtar */
  JOB_PARSE_KEY?: string;
  /** Google'ın kodu geri getirdiği adres: https://<worker>/google/callback (Cloud Console'daki ile birebir aynı) */
  GOOGLE_REDIRECT_URI?: string;
  /** Google bağlantısından sonra dönülecek site; yoksa ALLOWED_ORIGINS'in ilki */
  SITE_URL?: string;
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
