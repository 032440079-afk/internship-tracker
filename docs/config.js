/*
 * Sitenin herkese açık ayarları. Buradaki hiçbir değer gizli değildir (tarayıcıya zaten gider);
 * gizli anahtarlar yalnızca Cloudflare Worker'ın Secret ayarlarındadır. Kurulum: SETUP.md → "Satış".
 */
window.APP_CONFIG = {
  // Cloudflare Worker adresi (worker/cv-ai-worker.js), ör. 'https://staj-api.HESAP.workers.dev'. Boşsa AI ve ödeme kapalı.
  apiUrl: '',
  // Paddle > Developer tools > Authentication > "Client-side token" (test_… ya da live_…)
  paddleClientToken: '',
  paddleEnv: 'sandbox',  // canlıya geçerken 'production'
  // Paddle'da oluşturulan fiyat kimlikleri (pri_…). Worker'daki PADDLE_PRICE_IDS ile aynı olmalı.
  prices: { monthly: '', quarterly: '' },
  // Paddle bağlanmadan önce gösterilecek fiyatlar. Bağlanınca fiyatlar Paddle'dan (vergiler dahil, yerel para) okunur.
  priceLabels: { monthly: '₺149', quarterly: '₺349' },
  // Paddle'daki fiyatlara tanımlanan ücretsiz deneme (gün). 0 ise sayfada deneme anlatılmaz.
  trialDays: 7,
};
window.CV_AI_URL = window.APP_CONFIG.apiUrl ? window.APP_CONFIG.apiUrl.replace(/\/$/, '') + '/ai' : '';
