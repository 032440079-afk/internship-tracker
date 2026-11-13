# Sunucu aracısı (Cloudflare Worker)

Tek dosya: `cv-ai-worker.js`. Görevleri:
- `POST /paddle/webhook`: Paddle abonelik olaylarını doğrular, Firestore `entitlements/{uid}` kaydını yazar.
- `POST /billing/portal`: giriş yapmış Pro kullanıcıya Paddle müşteri portalı bağlantısı verir (iptal, kart değişikliği, faturalar).
- `POST /ai` (ve eski adres `/`): AI ile CV düzeltme; izinli listedekiler ve Pro aboneler kullanabilir.

CV kontrolü ve kural tabanlı düzeltme Worker olmadan da çalışır.

## Kurulum (sen yapacaksın, anahtarları sohbete yazma)

1. Cloudflare → Workers & Pages → Create → "Hello World" Worker oluştur, kodu `cv-ai-worker.js` içeriğiyle değiştir, Deploy.
2. Worker → Settings → Variables and Secrets:

| Ad | Tür | Değer |
|---|---|---|
| `ALLOWED_ORIGINS` | Text | sitenin adresleri, virgülle (ör. `https://stajpanosu.com,https://internshipeu-d40b7.web.app`) |
| `ALLOWED_EMAILS` | Text | ücretsiz tam erişimli hesaplar (GitHub'daki `ALLOWED_EMAILS` secret'ıyla aynı) |
| `FIREBASE_API_KEY` | Text | Firebase proje ayarlarındaki web API anahtarı |
| `FIREBASE_SERVICE_ACCOUNT` | **Secret** | Firebase servis hesabı JSON'unun tamamı (GitHub'daki `FIREBASE_SERVICE_ACCOUNT_JSON` ile aynı olabilir; Firestore yazma yetkisi yeter) |
| `LLM_BASE_URL` | Text | OpenAI uyumlu adres (**ücretli** katman; NVIDIA ücretsiz katmanı ticari kullanıma kapalı) |
| `LLM_MODEL` | Text | model adı |
| `LLM_API_KEY` | **Secret** | AI anahtarı |
| `PADDLE_WEBHOOK_SECRET` | **Secret** | Paddle → Notifications hedefinin secret key'i |
| `PADDLE_API_KEY` | **Secret** | Paddle API anahtarı (yalnızca müşteri portalı) |
| `PADDLE_ENV` | Text | `sandbox` ya da `production` |
| `PADDLE_PRICE_IDS` | Text | Pro veren fiyatlar, virgülle (`pri_…`) |

3. Worker adresini `docs/config.js` → `apiUrl` alanına yaz.

## Güvenlik

- Tarayıcı yolları yalnızca `ALLOWED_ORIGINS`'ten, giriş yapmış ve e-postası doğrulanmış kullanıcılarla çalışır.
- Webhook imzası (HMAC-SHA256) ve 5 dakikalık zaman penceresi doğrulanır; sırasız gelen eski olay yeni kaydı ezmez;
  yalnızca `PADDLE_PRICE_IDS`'teki fiyatlar Pro verir.
- CV metni AI'ya talimat değil veri olarak gider; çıktı tarayıcıda ayrıca uydurma kontrolünden geçer. Worker CV'yi saklamaz.
- AI açıkken CV metni üçüncü taraf AI hizmetine gider; kullanıcı her seferinde onay kutusunu işaretler.
- Ücretsiz Gemini katmanını kullanma: içerik ürün geliştirmede kullanılabilir.
- Hız sınırı (kullanıcı başına dakikada 5) tek Worker örneği içindedir, kesin değildir; maliyet koruması için AI sağlayıcısında aylık harcama sınırı da koy.

Testler: `node --test tests/`.
