/*
 * Sunucu tarafı ortak ayarlar. Bölge ve sınırlar tek yerde; gizli anahtarlar burada değil Secret Manager'da
 * (ör. ANTHROPIC_API_KEY, Faz 2'de defineSecret ile bağlanacak).
 */
export const REGION = 'europe-west1';

// Beta 20–30 kişi: tek bir hatalı döngü faturayı büyütmesin diye örnek sayısı düşük tutulur.
export const MAX_INSTANCES = 10;
