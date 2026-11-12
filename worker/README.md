# CV düzeltme aracısı (isteğe bağlı AI)

Panodaki "CV kontrolü" AI olmadan da çalışır (kural tabanlı düzeltme + yeni PDF + yeniden test).
AI ile düzeltme **kapalıdır**; açmak için bu Worker'ı yayınlayıp adresini panoya yazman gerekir.

## Kurulum (sen yapacaksın, anahtarları sohbete yazma)

1. Cloudflare hesabında bir Worker oluştur, `cv-ai-worker.js` içeriğini yapıştır (ücretsiz plan yeter).
2. Worker > Settings > Variables bölümüne ekle:
   - `ALLOWED_ORIGINS`: `https://internshipeu-d40b7.web.app`
   - `ALLOWED_EMAILS`: izinli hesaplar, virgülle (GitHub'daki `ALLOWED_EMAILS` secret'ıyla aynı; biri değişirse ikisi de)
   - `FIREBASE_API_KEY`: Firebase proje ayarlarındaki web API anahtarı
   - `LLM_BASE_URL`: OpenAI uyumlu adres (ör. `https://integrate.api.nvidia.com/v1`)
   - `LLM_MODEL`: model adı
   - `LLM_API_KEY`: **Secret** olarak ekle (koda ya da repoya yazma)
3. Worker adresini `lib/export_html.py` içindeki `window.CV_AI_URL = '';` satırına yaz, sayfayı yeniden üret.

## Güvenlik

- Yalnızca giriş yapmış, e-postası doğrulanmış ve izinli listedeki kullanıcılar çağırabilir.
- CV metni AI'ya talimat değil veri olarak gider; çıktı tarayıcıda ayrıca uydurma kontrolünden geçer
  (özgün CV'de olmayan sayı, kısaltma ya da çok fazla yeni kelime varsa reddedilir).
- AI açıkken CV metni üçüncü taraf AI hizmetine gider; kullanıcıya bu açıkça gösterilir (onay kutusu).
- Ücretsiz Gemini katmanını kullanma: ücretsiz katmanda içerik Google tarafından ürün geliştirmede kullanılabilir.
