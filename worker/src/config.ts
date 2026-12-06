/*
 * Sunucu tarafı ortak ayarlar. Bölge, sınırlar ve beta kuralları tek yerde; gizli anahtarlar burada değil
 * Cloudflare Secrets'ta (Cloudflare Secrets: NVIDIA_API_KEY).
 * Sayıların çoğu admin sayfasından değiştirilecek (config/beta); buradakiler varsayılanlar.
 */
export const REGION = 'europe-west1';

// Beta küçük: tek bir hatalı döngü faturayı büyütmesin diye örnek sayısı düşük tutulur.
export const MAX_INSTANCES = 10;

// Açık rıza metninin sürümü. Metin değişirse bu değişir ve kullanıcıdan yeniden onay istenir.
// 2026-12-06: belgeler (transkript, öğrenci belgesi) AI'a gidiyor ve Gmail bağlantısı eklendi
export const CONSENT_VERSION = '2026-12-06';

export const BETA = {
  /** Yeni üyenin deneme kotası (kullanıcı kararı, 2026-11-14) */
  trial: { jobs: 10, coverLetters: 1, ats: 3 },
  /** Her üyenin davet hakkı */
  invitesPerMember: 5,
  /** Davet edilen kişi kaydı tamamlayıp CV yükleyince davet edene */
  referralReward: { jobs: 3 },
  /** Her bu kadar başarılı davette +1 ön yazı */
  coverLetterEvery: 3,
  /** Görev tanımındaki haftalık tavan */
  weeklyCap: { coverLetters: 10, ats: 30 },
} as const;

/*
 * Hız sınırları: { limit, windowSec }. Sınırı aşan istek reddedilir. Aynı pencerede sınırın `abuseFactor` katına
 * ulaşan hesap aşırı kullanım sayılır: ilkinde 24 saat askı, tekrarında kalıcı yasak (kullanıcı kararı).
 * Normal bir kullanıcı (çift tıklama, sayfa yenileme) askıya düşmesin diye kat yüksek tutuldu.
 */
export const RATE_LIMITS = {
  join: { limit: 5, windowSec: 3600 },
  feedback: { limit: 10, windowSec: 3600 },
  track: { limit: 120, windowSec: 60 },
  profile: { limit: 30, windowSec: 3600 },
  invites: { limit: 30, windowSec: 60 },
  // Başvuru asistanı (bütün üyeler; asıl sınır kredi): her analiz 2, her taslak 1-2 AI çağrısı; saatte 60 işlem yeterli
  assistant: { limit: 60, windowSec: 3600 },
} as const;
export type RateKey = keyof typeof RATE_LIMITS;
export const ABUSE_FACTOR = 3;
export const SUSPEND_HOURS = 24;
