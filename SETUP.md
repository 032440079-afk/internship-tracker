# Kurulum Rehberi

Kodun tamamı hazır. Aşağıdaki adımlar SADECE senin yapman gereken kısımlar
(hesap açma, key alma) — bunları ben senin adına yapamam çünkü kimlik
bilgisi/parola içeriyorlar.

## 1. Firebase Projesi Kur

1. https://console.firebase.google.com → "Add project" → proje adı ver (örn. `internship-tracker`)
2. Sol menüden **Build > Firestore Database** → "Create database" → production mode, bölge olarak `eur3` (Avrupa) seç
3. Sol üstten ⚙️ (Project settings) → **Service accounts** sekmesi → "Generate new private key"
   → bir `.json` dosyası inecek. **Bu dosyayı kimseyle paylaşma, bana da gösterme.**
4. Aynı sayfadaki `firebase-adminsdk-…` e-postasını kopyala. Firebase'deki **Users and permissions** sekmesinin
   altındaki "Advanced permission settings" linkiyle Google Cloud IAM'i aç. O hesabın satırında ✏️ → **Add another
   role** → **Service Usage Consumer** → Save. Bu rol olmadan güncel `firebase-tools` panoyu yüklerken 403 hatası
   verir.

## 2. Telegram Bot Oluştur

1. Telegram'da **@BotFather**'ı bul, `/newbot` yaz
2. Bot'a isim ver (örn. `Kaan Staj Bot`)
3. BotFather sana bir **token** verecek (`123456:ABC-DEF...` formatında) — bunu not al
4. Botunu Telegram'da bul, `/start` yaz (bot'un sana mesaj atabilmesi için)
5. Kız arkadaşın da aynı bot'a `/start` yazmalı
6. İkinizin de **chat_id**'sini öğrenmek için: tarayıcıda şu adresi aç (TOKEN yerine kendi token'ını yaz):
   `https://api.telegram.org/botTOKEN/getUpdates`
   → JSON içinde `"chat":{"id": 123456789...}` kısmını bul, bu senin chat_id'n

## 3. GitHub Repo Oluştur

1. GitHub'da yeni bir **private** repo aç (örn. `internship-tracker`)
2. Bu klasördeki tüm dosyaları o repo'ya push et:
   ```bash
   cd internship-tracker
   git init
   git add .
   git commit -m "İlk kurulum"
   git remote add origin https://github.com/KULLANICI_ADIN/internship-tracker.git
   git push -u origin main
   ```

## 4. GitHub Secrets Ekle

Repo sayfasında: **Settings > Secrets and variables > Actions > New repository secret**

Üç secret ekle:
| Secret adı | Değer |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Adım 1'de indirdiğin `.json` dosyasının TÜM içeriği (kopyala-yapıştır) |
| `TELEGRAM_BOT_TOKEN` | Adım 2'de aldığın token |
| `TELEGRAM_CHAT_IDS` | Senin ve kız arkadaşının chat_id'leri, virgülle ayrılmış: `111111,222222` |

## 5. Test Et

- Repo'nun **Actions** sekmesine git → "Daily Internship Scrape" workflow'unu seç → **"Run workflow"** butonuyla manuel tetikle
- Loglara bak: kaç ilan bulundu, hata var mı
- **Beklenen sorun:** `scrapers/erasmus_careers.py` ve `scrapers/stageplaza.py` içindeki CSS selector'lar TAHMİNİ yazıldı (ben canlı siteyi bu ortamdan test edemedim, network kısıtlı). İlk çalıştırmada muhtemelen 0 ilan bulacak ya da hata verecek.

## 6. Bana Geri Dön

Actions logundaki hatayı (ya da "0 ilan bulundu" çıktısını) bana yapıştır,
ya da tarayıcıda F12 > Elements ile ilan kartlarının HTML yapısını
screenshot atıp gönder — ben selector'ları gerçek yapıya göre düzeltip
sana güncellenmiş dosyayı vereyim.

## Yerel Test (opsiyonel, GitHub'a hiç dokunmadan)

```bash
cd internship-tracker
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# Sadece scraper'ı dene, Firestore/Telegram'a dokunmadan:
python scrapers/stageplaza.py
python scrapers/erasmus_careers.py

# Tam pipeline, dry-run (kayıt/bildirim yok, sadece ekrana yazar):
python run.py --dry-run
```

## Web paneli: Google ile giriş ve başvuru takibi

Site (Firebase Hosting) herkese açıktır ve sadece ilan listesini gösterir. Google ile giriş yapan **izinli** hesaplar
ek olarak kendi başvuru durumlarını (Başvurdum / Görüşme / Red / Kabul / Gizle), istatistiklerini ve kendi CV'sine
göre uygunluk yüzdelerini görür. Her hesabın durumları ayrıdır. Erişim `firestore.rules` ile korunur.

Bir kerelik kurulum:
1. Firebase Console → ⚙️ Project settings → General → **Your apps** → `</>` (Web) → bir isim ver → **Register app**
   (Firebase Hosting kutusunu işaretlemeye gerek yok). Site giriş ayarlarını buradan otomatik alır.
2. Firebase Console → **Authentication** → Get started → Sign-in method → **Google** → Enable → destek e-postası seç → Save.
3. GitHub → repo → Settings → Secrets and variables → Actions → **New repository secret**:
   `ALLOWED_EMAILS` = siteye girecek Gmail adresleri, virgülle. Sıra önemli: ilk adres Kaan'ın (`cv/master_cv.docx.enc`),
   ikincisi 2. kişinin (`cv/cv_2.docx.enc`).
4. Firebase Console → **Firestore Database** → **Rules** sekmesi → oradaki metnin tamamını sil, repodaki
   `firestore.rules` dosyasının içeriğini yapıştır → **Publish**. (GitHub Actions'taki servis hesabının kural
   yükleme yetkisi olmadığı için bu adım elle yapılıyor; kurallar değişirse tekrar yapıştırılır.)
5. Bir sonraki günlük çalıştırmadan sonra siteye girip **Google ile giriş** yap.
6. Telegram'da her kişi kendi sohbetinden bota bir kez `/bagla adres@gmail.com` yazar; ilan bildirimlerindeki butonlar
   o kişinin listesine yazar. `/ozet` istatistikleri gösterir.

### E-posta/şifre ile giriş, kayıt ve şifre sıfırlama

Giriş penceresinde Google'ın yanında e-posta/şifre ile giriş, kayıt ve "Şifremi unuttum" da var.
1. Firebase Console → **Authentication** → Sign-in method → **Email/Password** → Enable → Save
   (yalnızca ilk anahtar; "Email link (passwordless)" kapalı kalsın).
2. Authentication → Settings → **Authorized domains**: `internshipeu-d40b7.web.app` ve `internshipeu-d40b7.firebaseapp.com` olmalı.
3. Authentication → Settings → **User actions** → **Email enumeration protection** açık olsun (2023 sonrası projelerde
   varsayılan açık). Açıkken "bu e-posta kayıtlı mı" bilgisi sızmaz; panodaki mesajlar buna göre yazıldı.
4. Authentication → **Templates**: doğrulama ve şifre sıfırlama e-postalarında dil Türkçe, gönderen adı "Staj Panosu".
5. **Kayıt olmak erişim vermez.** Panoyu görmek için e-postanın `ALLOWED_EMAILS` secret'ında olması gerekir. Firestore'daki
   `allowed` koleksiyonuna elle ekleme yapma: her saat (Telegram işi) ve her gece secret'tan yeniden yazılır, listede
   olmayanlar silinir. Yeni kişiyi listenin **sonuna** ekle (sıra CV profilini belirler; 3. ve sonraki kişilere CV üretilmez,
   pano ve CV kontrolü çalışır).
6. Ücretsiz (Spark) planda Firebase günde en çok 1000 doğrulama ve **150 şifre sıfırlama** e-postası gönderir.

### CV kontrolü

Panodaki "📄 CV kontrolü" CV'yi tamamen tarayıcıda okur, puanlar, düzeltilmiş tek sütunlu PDF üretir ve onu yeniden test eder;
dosya sunucuya gönderilmez. Kütüphaneler CDN'den bütünlük özetiyle (SRI) yüklenir; sürüm değişirse `docs/cv-check.js`
içindeki `SRI` tablosu da güncellenmeli. İsteğe bağlı AI düzeltmesi kapalıdır; açmak için `worker/README.md`.
Testler: `node --test tests/`.

## İkinci kişinin CV'si ve ön yazısı

Her yeni ilan için iki kişiye de kendi ana CV'sinden uyarlanmış CV + ön yazı üretilir ve **sadece o kişinin** Telegram
sohbetine gönderilir (`/bagla` ile kendi e-postasına bağladığı sohbet).
1. 2. kişinin İngilizce ana CV'si (Word .docx) `CV_KEY` ile şifrelenip repoya `cv/cv_2.docx.enc` olarak eklenir
   (şifresiz CV asla commit edilmez; repo herkese açık):
   `openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in cv.docx -out cv/cv_2.docx.enc -pass env:CV_KEY`
2. `ALLOWED_EMAILS` içinde onun Gmail adresi **ikinci** sırada olmalı.
3. 2. kişi kendi Telegram sohbetinden bota `/bagla onun@gmail.com` yazar. Bağlanana kadar onun CV'leri üretilmez.
4. İsteğe bağlı: `APPLICANT_NOTE_2` secret'ı = onun kendi kısa notu (ön yazıda kullanılır).

## Claude in Chrome ile başvuru (yarı otomatik)

Panoda (giriş yapınca) Yeni sekmesindeki her ilanda **🤖 Claude ile başvur** butonu var: "Şu ilana başvur: başlık —
şirket + link" komutunu kopyalar. Chrome'daki Claude paneline önce kişisel **başvuru asistanı** dosyası (profil +
kurallar) yapıştırılır, sonra bu komut. Claude formu profille doldurur, CV / ön yazı yüklemesinde ve profilde olmayan
sorularda kişiye sorar, şifre / CAPTCHA / onay kutularına dokunmaz ve son "Gönder" adımından önce durur.
Başvuru asistanı dosyası kişisel bilgi içerdiği için bu repoda tutulmaz.

## CV / ön yazı belgeleri panoda (Supabase Storage)

Her gece üretilen CV ve ön yazı PDF'leri gizli bir Supabase bucket'ına (`applications`) yüklenir. Panoda giriş yapan
kişi kendi belgelerinin linklerini görür (📄 CV, 📄 Ön yazı). Linkler 180 gün geçerlidir ve Firestore'da
`trackers/{e-posta}/documents/{ilan}` altında, sadece o kişinin okuyabileceği yerde durur.

Bir kerelik kurulum:
1. supabase.com → **New project** (örn. `internship-docs`, bölge: Frankfurt). Veritabanı şifresini bir yere kaydet.
2. Proje → **Project Settings → API Keys**: **Secret key**'i kopyala (`sb_secret_...`; sadece eski anahtarlar
   görünüyorsa `service_role`). **Project URL**'i de kopyala (`https://<proje>.supabase.co`).
3. GitHub → repo → Settings → Secrets and variables → Actions → iki secret ekle:
   `SUPABASE_URL` = Project URL, `SUPABASE_SECRET_KEY` = secret key. (Bu anahtar her şeye erişir; başka yere yazma.)
4. Firebase Console → Firestore Database → **Rules** → repodaki `firestore.rules`'u yapıştır → **Publish**
   (belge linkleri için yeni kural var).
Bucket ilk çalıştırmada otomatik oluşturulur. Secret'lar yoksa bu adım atlanır; CV'ler yine Telegram'a gider.

## Satış: Pro abonelik (Paddle) ve sunucu aracısı

Ayrıntılı plan ve senin yapacakların: `SATIS-PLANI.md`. Teknik kurulum sırası:

1. **Cloudflare Worker** (`worker/cv-ai-worker.js`, adımlar `worker/README.md`). Webhook, AI ve abonelik portalı tek Worker'da.
2. **Paddle** (önce Sandbox): Catalog → ürün "Staj Panosu Pro", iki fiyat (aylık ₺149, 3 aylık ₺349, TRY, vergi dahil). Paddle'da deneme (trial) **açma**: deneme, her hesaba bir kez verilen ücretsiz AI düzeltmesidir (Worker'da, `freeUses/{uid}`). Developer tools →
   Notifications → yeni hedef: `https://<worker adresi>/paddle/webhook`, olaylar: `subscription.*`. Çıkan "secret key"
   Worker'a `PADDLE_WEBHOOK_SECRET` Secret'ı olur. Authentication → client-side token ve API anahtarı oluştur.
   Checkout ayarlarında varsayılan ödeme bağlantısı olarak `https://<site>/fiyatlar` ve onaylı alan adını gir.
3. **`docs/config.js`**: `apiUrl`, `paddleClientToken`, `paddleEnv`, `prices` doldur (hepsi herkese açık değerler).
4. **Firestore kuralları**: `firestore.rules` değişti (Pro aboneliği = `entitlements/{uid}`). Console → Firestore → Rules'a yapıştırıp Publish.
5. **Hukuki metinler**: `docs/kosullar.html`, `gizlilik.html`, `kvkk.html`, `mesafeli-satis.html`, `iade.html`, `iletisim.html`
   içindeki `[…]` alanlarını doldur, avukata okut.
6. **Deneme**: Sandbox'ta Paddle test kartıyla (`4242 4242 4242 4242`) satın al → `/hesap` "Pro" göstermeli, panoda başvuru
   işaretlenebilmeli; Paddle portalından iptal et → dönem sonu tarihi görünmeli.
7. **İade:** Paddle panelinden tam iade yaparken aboneliği de hemen iptal et ("cancel immediately"); yalnızca iade, Pro erişimini kapatmaz.
   İzinli listedeki kullanıcıların `trackers/{e-posta}/documents` kayıtlarını hesap silme sayfası silemez; böyle bir talepte Firebase Console'dan sil.
8. Canlıya geçiş: Paddle canlı hesabında aynı ürün/fiyatlar, `paddleEnv: 'production'`, Worker'da `PADDLE_ENV=production` ve canlı anahtarlar.

`firebase.json` artık temiz adresler (`/fiyatlar` → `fiyatlar.html`), her istekte önbellek doğrulaması (`no-cache`, ETag ile;
dosya değişince bekleme olmadan yenisi gelir) ve temel güvenlik başlıkları kullanıyor.
