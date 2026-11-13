# Satışa hazırlık planı (2026-11-13)

Bu belge Staj Panosu'nun iki kişilik kişisel araçtan ücretli bir ürüne dönüşmesi için gerekenleri listeler.
**[Kod]** işaretli maddeler bu dalda yapıldı ya da yapılacak; **[Sen]** işaretliler hesap, para, hukuk ya da karar gerektirir.

## 1. Ürün: ne satılıyor?

| | Ücretsiz (giriş gerekmez) | Pro (abonelik) |
|---|---|---|
| Avrupa staj ilanları panosu | ✓ | ✓ |
| CV okunabilirlik (ATS) puanı ve hata listesi | ✓ | ✓ |
| Kural tabanlı düzeltme + temiz PDF + yeniden test | ✓ | ✓ |
| Başvuru takibi (Başvurdum / Görüşme / Red / Kabul) | | ✓ |
| AI ile CV düzeltme (uydurma korumalı) | 1 kez (giriş yapınca) | ✓ sınırsız |
| Kişisel uygunluk puanı, uyarlanmış CV / ön yazı, Telegram uyarıları | | Faz 4 (aşağıda) |

**Neden böyle:** CV kontrolü tamamen tarayıcıda çalışır, bize maliyeti sıfırdır; ücretsiz kalması kullanıcı getirir.
Parası ödenen her özellik sunucuda zorlanır (Firestore kuralı ya da Worker). Tarayıcıda kilitlenen bir
özellik, kodu okuyan biri tarafından açılabileceği için ücretli yapılmadı.

**Fiyat (varsayılan olarak uygulandı, 2026-11-13)** — rakipler: Teal+ $29/30 gün, Huntr $40/ay, Jobscan $49.95/ay; hedef kitle öğrenci:
aylık **₺149**, 3 aylık **₺349** (staj dönemi), KDV dahil; **deneme: her hesaba 1 kez ücretsiz AI ile CV düzeltme**, kart gerekmez (sunucuda tek işlemle zorlanır; AI hata verirse hak geri verilir); 14 gün koşulsuz iade.
Kesinti sonrası sana kalan (USD/TRY ≈ 50,4; KDV %20 ve Paddle %5 + $0,50 düşülünce): aylıkta ~₺92, 3 aylıkta ~₺248 (~₺83/ay).
Sabit gider ayda ~₺5.000 sayılırsa (mali müşavir tahmini ₺3–5 bin, doğrulanmadı; Paddle para çekme $15/çekim) başabaş ~55 aktif abone.
Fiyatı değiştirmek için: Paddle'daki fiyat + `docs/config.js` `priceLabels` + `docs/mesafeli-satis.html` tutarları.

## 2. Araştırmada çıkan engeller

1. **Ödeme:** Stripe ve PayPal Türkiye'de satıcıya açık değil. Stripe Managed Payments (Lemon Squeezy'nin geçtiği yapı)
   Türkiye'deki işletmeleri desteklemiyor. Uygun seçenekler "kayıtlı satıcı" (Merchant of Record) firmaları:
   **Paddle** (%5 + $0,50, TL fiyat gösterir, vergiyi o öder) ve Polar.sh (%5 + $0,50 + ek kur/çekim ücretleri).
   **Seçim: Paddle.** Paddle başvuruda yayında bir site, fiyat sayfası, koşullar ve iade politikası ister; bunlar bu dalda hazırlandı.
2. **Yapay zekâ lisansı:** Ardışık düzende (ilan filtreleme, CV uyarlama) kullanılan ücretsiz NVIDIA NIM katmanı
   "yalnızca geliştirme ve test" içindir; ticari ürünlerde kullanımı yasak. Satışa geçmeden önce ücretli bir sağlayıcıya
   (ör. GPT-5 nano $0,05/$0,40, Gemini 2.5 Flash-Lite $0,10/$0,40 / 1M token) geçilmeli. Kod OpenAI uyumlu; değişiklik
   adres + model + anahtar değiştirmekten ibaret.
3. **Veri kaynağı izni:** Bundesagentur für Arbeit kullanım koşulları bot/örümcek ve izinsiz arayüz kullanımını
   "veri toplama amacıyla" yasaklıyor. Ücretli bir üründe bu kaynak hukuki risk. Arbeitnow herkese açık API sunuyor;
   şirket kariyer sayfaları (Greenhouse, SmartRecruiters, Workday…) ilanları herkese açık yayınlıyor ama yine de her
   sitenin koşulları ayrı. Öneri: ticari sürümde BA'yı kapat ya da BA'dan yazılı izin iste; ilan metnini kopyalamak yerine
   başlık + bağlantı göster (pano zaten böyle).
4. **Kişisel veri (KVKK):** CV kişisel veri. Firebase (Google, ABD), Cloudflare, Paddle (Birleşik Krallık) ve AI sağlayıcısı
   yurt dışı aktarım demek. 2024 değişikliğinden sonra yurt dışı aktarım için standart sözleşme yapılıp 5 iş günü
   içinde Kurul'a bildirilmesi gerekiyor. Aydınlatma metni, gizlilik politikası ve hesap silme bu dalda hazırlandı.
   VERBİS: 50'den az çalışan ve 100 milyon TL'nin altında bilançoda kayıt yükümlülüğü yok (özel nitelikli veri ana faaliyet değil).
5. **Firebase ücretsiz planı:** günde 150 şifre sıfırlama e-postası. Satışta Blaze (kullandıkça öde) planına geç;
   bu ölçekte aylık maliyet ~$0, bütçe uyarısı kur.

## 3. Faz 1–3: bu dalda yapılanlar [Kod]

- **Faz 1 – Vitrin:** herkese açık sayfalar: `/cv` (giriş gerektirmeyen CV kontrolü), `/fiyatlar`, `/hesap`,
  `/gizlilik`, `/kvkk`, `/kosullar`, `/mesafeli-satis`, `/iade`, `/iletisim`; panoya üst menü ve alt bilgi.
- **Faz 2 – Hesap ve erişim:** Firestore'a `entitlements/{uid}` (yalnızca sunucu yazar). Kurallar: izinli liste
  **veya** geçerli Pro aboneliği. Hesap sayfası: plan durumu, abonelik yönetimi, verilerimi indir, hesabımı sil.
- **Faz 3 – Ödeme:** Paddle Checkout (sayfada), Cloudflare Worker'da Paddle webhook'u (imza doğrulaması, tekrar
  saldırısı koruması) → Firestore'a abonelik yazar. AI Worker artık izinli liste **veya** Pro abonelik kabul eder.
- Testler, SETUP'ta kurulum adımları.

## 4. Faz 4: kişiselleştirme (sonraki iş, büyük)

Şu an uygunluk puanı ve uyarlanmış CV yalnızca ilk iki kişi için, şifreli ana CV'lerden üretiliyor. Herkese açmak için:
kullanıcının ana CV'sini ve tercihlerini (ülke, alan, dil) yüklemesi, gece işinin kullanıcı başına çalışması,
AI maliyetinin kullanıcı başına sınırlanması, belgelerin kullanıcıya özel saklanması gerekir. Tahmini birkaç hafta.
Pro'nun ilk sürümü bunsuz çıkabilir; fiyat sayfası bu özellikleri "yakında" diye gösterir.

## 5. Senin yapacakların [Sen] (sırayla)

1. **Karar (varsayılan uygulandı):** ücretsiz/Pro ayrımı, ₺149 / ₺349 ve hesap başına 1 ücretsiz AI düzeltme; değiştirmek istersen söyle.
2. **Karar:** Bundesagentur kaynağı ticari sürümde kapatılsın mı?
3. **Karar:** 14 günlük koşulsuz iade yalnızca ilk satın almada mı, her yenilemede de mi geçerli? (Metinler şu an yalnızca ilk alımı söylüyor.)
   Telegram bildirimleri yurt dışı aktarım olarak metinlerde yer alsın mı (yalnızca izinli kullanıcılar kullanıyor)?
4. **Şahıs şirketi aç** (e-Devlet / vergi dairesi). Genç girişimci istisnası (29 yaş altı, 3 yıl gelir vergisi istisnası) ve
   yurt dışına hizmet ihracatı indirimi için mali müşavirle görüş. Paddle sana yurt dışından ödeme yapar; sen
   Paddle'a fatura kesersin.
5. **Alan adı al** (ör. stajpanosu.com, ~$10/yıl) ve Firebase Hosting'e bağla. Paddle `*.web.app` adresini kabul etmeyebilir.
6. **Hukuki metinleri doldur:** `docs/` altındaki metinlerde `[…]` ile işaretli yerler (unvan, adres, vergi no, e-posta).
   Bir avukata okut; bunlar taslak.
7. **Paddle hesabı aç**, alan adını doğrulat, iki fiyat oluştur (aylık / 3 aylık), webhook adresi olarak Worker'ı ver.
8. **Cloudflare Worker'ı yayınla** (`worker/README.md`): Paddle webhook gizli anahtarı, Firebase servis hesabı, AI anahtarı Secret olarak.
9. **AI sağlayıcısını değiştir:** ücretli bir sağlayıcıdan anahtar al; GitHub secret ve Worker ayarına yaz.
10. **Firebase:** Blaze planına geç + bütçe uyarısı; E-posta/Şifre girişini aç; `firestore.rules`'u Console'dan yayınla.
11. **KVKK:** yurt dışı aktarım için standart sözleşmeleri (Google, Cloudflare, Paddle, AI sağlayıcısı) imzala/kabul et ve Kurul'a bildir.
12. **Yayın:** PR'ı birleştir, Actions'tan yayını çalıştır, test kartıyla (Paddle sandbox) uçtan uca satın alma dene.

## 6. Canlı sonrası ilk hafta

- Paddle sandbox → canlı anahtarlara geçiş, gerçek ₺ ödemesiyle bir kez satın al + iade et.
- Hata ve ödeme olaylarını izle (Paddle panel, Cloudflare Worker logları).
- 5–10 öğrenciyle görüşme: hangi özellik için para ödüyorlar? Faz 4'ün kapsamını buna göre belirle.
