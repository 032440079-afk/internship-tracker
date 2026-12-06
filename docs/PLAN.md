# Global staj platformu — kapalı beta planı

Hedef: önce okulumuza açılan, ücretsiz, üyelikle kısıtlı beta; altyapı herkese açılmaya hazır. Görev tanımı: kullanıcının 2026-11-14 tarihli mesajı.
Durum kutuları: [ ] yapılmadı · [~] sürüyor · [x] bitti. Karmaşıklık: S (bir oturum) · M (2–3) · L (4+).

> Ürün adı **Intern** (kullanıcı, 2026-11-14). `docs/` artık yayınlanmıyor (Hosting `web/dist`'i yayınlıyor).

## Beta modeli (kullanıcı, 2026-11-14)
- Ücretsiz, yalnızca üyelikle. İlk açılış kendi okulumuza; altyapı herkese açılmaya hazır kurulur.
- Para yok: Paddle, fiyat sayfaları ve Pro kapalı (kod ayrı dalda saklanır).
- Canlıya geçiş kararı kullanıcı davranışına göre verilir: ürün içi olaylar baştan ölçülür (bkz. Faz 1, Faz 10).
- Kapsam global: Türkiye, Avrupa, Amerika (Kuzey + Latin), Uzak Doğu (Doğu + Güneydoğu Asya), ayrıca Orta Doğu,
  Hindistan, Okyanusya. Tüm alanlar. Kurallara uyan her kaynaktan bulunabilen her staj ilanı çekilir.
- Filtreleme üst düzey (bkz. Faz 4).

## Öğrenci üyeliği (kullanıcı, 2026-11-14)
- Kayıt yalnızca okul adresiyle: `<öğrenci no>@ogr.uludag.edu.tr`, e-posta doğrulaması şart. Okullar `schools/{id}`
  belgesinde (alan adı, numara deseni, kod tablosu); yeni okul eklemek kod değişikliği gerektirmez.
- Numara yapısı `FF YY BB SSS`: FF birim, YY giriş yılı, BB bölüm/program, SSS sıra. Örnek 032440079 → Mühendislik
  Fakültesi · Endüstri Mühendisliği · 2024 girişli · 2026-27'de 3. sınıf. Kod tablosu `data/schools/uludag.json` (26 birim, 89 bölüm),
  okulun herkese açık kimlik kartı listesinden çıkarıldı; listedeki kişisel veriler saklanmadı, PDF silindi.
- Kayıtta sistem "Mühendislik Fakültesi · Endüstri Mühendisliği · 3. sınıf — doğru mu?" diye sorar; yanlışsa
  kullanıcı listeden seçer. Kaynak alanı tutulur (`numaradan` / `kullanıcı`).
- Kendini düzelten öğrenci kod tablosunu da besler: aynı bilinmeyen/yanlış kod için yeterince aynı düzeltme
  gelince admin sayfasında öneri olarak çıkar, onaylanınca tablo güncellenir. 2017 sonrası açılan bölümler
  (listede yok) böyle tamamlanır.
- Bölüm ve sınıf; varsayılan filtreleri (ör. Endüstri Müh. → operasyon, tedarik zinciri, üretim), uygunluk
  skorunu (sınıf şartı) ve admin'deki fakülte/bölüm kırılımlarını besler.
- Referans **şart** (kullanıcı, 2026-11-14): kayıt için hem okul adresi hem de mevcut bir üyenin davet bağlantısı/kodu
  gerekir. İlk halka admin'in ürettiği kodlarla girer. Varsayılan: her üyeye 5 davet hakkı, admin kişi bazında
  artırıp azaltabilir; her kayıt bir hak düşer. Kim kimi getirdi kaydedilir (davet ağacı, yayılma ölçümü,
  kötüye kullanımda davet zincirini kapatma). Okul dışı adresler beta'da yalnızca admin koduyla girer.
- Giriş: şifre yok; e-postaya gelen tek kullanımlık bağlantıyla doğrulanır ve oturum açılır (Firebase e-posta
  bağlantısıyla giriş). Okul adresine gelen bağlantıya tıklamak hem kimliği hem okul üyeliğini kanıtlar.
- Deneme kotası (kullanıcı, 2026-11-14): yeni üye **10 ilan kredisi** ile başlar. CV'sine ve tercihlerine göre
  eşleşen bir ilanın detayını ve başvuru linkini açmak 1 kredi; aynı ilanı yeniden açmak ücretsiz. Deneme içinde
  ayrıca 1 ön yazı ve 3 detaylı ATS analizi. Kredi bitince liste (başlık, şirket, ülke, skor) görünür kalır, detay
  ve başvuru linki kilitlenir.
- Davetle çok az ek kullanım: davet edilen kişi kaydı tamamlayıp CV'sini yükleyince davet eden +3 ilan kredisi
  kazanır; her 3 başarılı davette +1 ön yazı. Görev tanımındaki haftalık tavan (10 ön yazı, 30 ATS) üst sınır
  olarak kalır. Tüm sayılar ve elle kredi verme admin sayfasından.
- İlk aramada CV'ye ve isteğe uyan 10 ilanın gerçekten bulunması kalite hedefidir; bulunamayan kullanıcı oranı
  admin'de izlenir (10'dan az uygun ilan çıkarsa kredi düşülmez).
- Aşırı kullanım yasağı: kullanıcı başı hız sınırları (Function çağrısı/dakika, ilan detayı/gün, toplu
  indirme/kazıma örüntüsü). Aşan hesap otomatik 24 saat askıya alınır; tekrarında kalıcı yasak. Yasaklı hesabın
  davet hakları da kapanır; admin kaldırabilir. Kullanıcıya nedenini söyleyen mesaj gösterilir.
- Gizlilik: öğrenci numarası e-postanın parçası olduğundan zaten işlenir; aydınlatma metnine "bölüm ve sınıf
  bilgisi numaradan çıkarılır" eklenir.

## Blaze'siz mimari (kullanıcı kararı, 2026-11-14) — taşıma bitti
- Firebase ücretsiz planda kalır: Auth, Firestore, Hosting. Cloud Functions, Secret Manager ve Storage kullanılmaz.
- [x] Sunucu `worker/` altında Cloudflare Worker: `POST /call/<ad>`; Firebase ID token'ı Worker doğrular; Firestore ve Auth'a REST + servis hesabı
- [x] Faz 1–2'nin bütün uçları ve AI modülü taşındı; kurallar aynı; 24 birim + 19 uçtan uca test; tarayıcıda giriş → katılma denendi
- [x] Yerel geliştirme: `scripts/dev-emulators.sh` (emulator + yerel API), CI güncellendi
- [x] Worker yayında (2026-11-15): https://intern-api.internship-app.workers.dev — sırlar girildi (`FIREBASE_SERVICE_ACCOUNT`, `NVIDIA_API_KEY`); canlıda denendi: sağlık, Firestore okuma (servis hesabı), girişsiz ve imzasız token reddi, yabancı köken reddi, CORS. Adres `web/.env.production`'da
- [ ] Canlıda henüz denenmeyenler: gerçek ID token ile giriş, `join`, `aiSelfTest` (site ve kurallar yayınlanınca, admin hesabıyla)
- Gece ilan toplama (Faz 3): GitHub Actions (ücretsiz, uzun süre) + Batch; Worker ücretsiz planda istek başı 10 ms CPU ve 50 alt istek sınırı var, ağır iş orada yapılmaz
- Belgelerim (Faz 8) depolaması ayrıca seçilecek (Firebase Storage yok): öneri Supabase ücretsiz 1 GB ya da Cloudflare R2 ücretsiz 10 GB (R2 kart ister)
- Firestore ücretsiz kotası: günde 50 bin okuma / 20 bin yazma. İlan listesi tek tek belge okumak yerine gece üretilen dizin dosyasından gösterilir (Faz 4).

## AI sağlayıcısı: NVIDIA (kullanıcı kararı, 2026-11-14)
- Anthropic API kullanılmıyor; bütün AI çağrıları NVIDIA API'ye (build.nvidia.com, OpenAI uyumlu) gider. Varsayılan model
  eski hattın kullandığı `nvidia/nemotron-3.5-lightning-30b-a3b`; `NIM_MODEL` ile kod yayını olmadan değiştirilebilir.
- [x] `worker/src/ai` NVIDIA'ya çevrildi; açık rıza metni "NVIDIA API" oldu; Anthropic SDK kaldırıldı
- Kaybedilenler: prompt önbelleği, Batch API, şema garantili çıktı (yerine: JSON ayıklama + doğrulama + bir kez yeniden deneme).
  Gece ilan işleme sıralı çağrılarla, dakika sınırına uyarak yapılır (Faz 3).
- Riskler: (1) ücretsiz deneme koşulları ticari kullanıma izin vermiyor — satıştan önce ücretli sağlayıcıya geçilmeli;
  (2) öğrencilerin CV'leri deneme amaçlı bir API'ye gidiyor — gizlilik metninde açıkça yazılmalı; (3) dakika başı istek
  sınırı (yaklaşık 40) yoğun anda "şu an yoğun, biraz sonra dene" hatasına yol açar; (4) ön yazı kalitesi ölçülmedi.
- [x] Gerçek deneme (2026-11-14): Almanca bir ilan ~1 sn'de doğru JSON'a çevrildi (düşünme kapalıyken 63 çıktı token'ı;
  açıkken ~1.100 ve 11 sn). Ön yazı 2 sn'de geldi ama **uydurdu**: profilde Almanca A2 yazarken "Deutsch B2", "3. sınıf"
  yerine "3. dönem" yazdı. Faz 7'de şart: üretilen metindeki dil seviyesi, beceri ve sayıların profille otomatik
  karşılaştırılması (uymayan çıktı reddedilir/yeniden üretilir) ve daha güçlü model denemesi.
- Görev bazında düşünme ayarı `ai/models.ts`'de: ayıklama işlerinde kapalı, eşleştirme ve ATS'de açık.
- [ ] Kullanıcıda: sohbete yapıştırılan anahtarı NVIDIA panelinden iptal edip yenisini üretmek; yenisini
  `cd worker && npx wrangler secret put NVIDIA_API_KEY` ile girmek

## Kararlar
| # | Karar | Durum |
|---|---|---|
| B1 | Ön yüz: Vite + React + TypeScript + i18n (TR/EN), `web/` | Önerim; itiraz gelmedi |
| B2 | Toplayıcılar: Cloud Functions (TypeScript), kaynak başına görev kuyruğu (Cloud Tasks) | Önerim; itiraz gelmedi |
| B3 | Ödeme/Pro/fiyat sayfaları beta'da kapalı | **Karar verildi** |
| B4 | Kişisel hat (Telegram, kişiye özel CV, NIM, Supabase) beta'dan ayrılır, `legacy/` | Önerim; itiraz gelmedi |
| B5 | Repo gizli (private) | Kullanıcı GitHub'dan yapar |
| B6 | Bölge europe-west1 (mevcut Firestore bölgesi kontrol edilecek) | Önerim |
| B7 | Kaynaklar: aşağıdaki "Kaynak raporu"ndaki YEŞİL/SARI kaynakların hepsi; kural dışı olanlar kapalı | **Karar verildi** ("her şeyi çek", kurallar içinde) |
| B8 | Tüm alanlar | **Karar verildi** |
| B9 | Basit skor her ilanda; model değerlendirmesi yalnızca detaylı analizde | Önerim |
| B10 | `trackers/{email}` → `users/{uid}/applications` | Önerim |
| B11 | Yükleme Function'dan imzalı URL; kota sayacı Firestore'da | Önerim |
| B12 | Üyelik kapısı: okul e-postası (`@ogr.uludag.edu.tr`, doğrulanmış) + referans sistemi; öğrenci numarasından birim/bölüm/giriş yılı çıkarılır, kullanıcı düzeltebilir (bkz. Öğrenci üyeliği) | **Karar verildi**: okul e-postası **ve** bir üyenin referansı şart |

## Benden (kullanıcıdan) gerekenler
- Firebase projesini **Blaze** planına geçirmek (Functions, Secret Manager ve Storage için şart; beta tutarı büyük olasılıkla ücretsiz kotada kalır, bütçe uyarısı kurulacak)
- **Anthropic API anahtarı**: `firebase functions:secrets:set ANTHROPIC_API_KEY` ile kendin girersin; sohbete yazılmaz
- ~~Okulun e-posta alan adı~~ (alındı: ogr.uludag.edu.tr) ve varsa öncelikli şirketler (zorunlu değil; şirket listesi otomatik keşfedilir)
- Onaylanan ücretli/anahtarlı kaynaklar için hesap (Adzuna, Jooble vb. — rapora göre)
- Admin hesabı e-postası, davet kodu sayısı, gizlilik ve kullanım koşulları metinleri

## Fazlar

### Faz 0 — Altyapı ve temizlik (M) — bitti 2026-11-14
- [x] Proje iCloud dışına taşındı: `~/Developer/internship-tracker`, dal `claude/intern-beta`
- [x] Hosting artık `web/dist` (SPA yönlendirmesi, önbellek başlıkları); eski site `legacy/site/`'a arşivlendi, `docs/` belgeler için
- [x] `functions/` (Node 22, TypeScript, ESM, europe-west1, örnek sınırı 10); `ping` ucu; Emulator Suite ayarı; uçtan uca emulator testi
- [x] `web/` (Vite + React + TS), Intern adı, TR/EN (anahtar eşitliği testli), mobil düzen, koyu/açık tema, her sayfada geri bildirim butonu (gönderme Faz 1)
- [x] Yerel geliştirme gerçek projeye dokunmaz (`demo-intern` emulator projesi; yayında Hosting'in `init.json`'ı)
- [x] B3/B4: Paddle, Worker, fiyat/hesap/mesafeli satış/iade sayfaları bu daldan çıkarıldı (`claude/cv-kontrolu`'da saklı); eski gece işi Hosting'e deploy etmeyi ve repoya yazmayı bıraktı
- [x] Bundesagentur, SmartRecruiters, SuccessFactors ve Stageplaza açık kalır (kullanıcı kararı, 2026-11-14: satışa kadar)
- [x] CI: web test + build, functions build + test + emulator, eski testler; deploy yok
- [x] CLAUDE.md yeni yapıya göre güncellendi
- [ ] Kullanıcıda: repoyu private yapmak

### Faz 1 — Üyelik, davet, gizlilik, hesap silme (M) — kod bitti 2026-11-14
- [x] Şifresiz giriş: okul adresine e-posta bağlantısı (`/giris` → `/giris/dogrula`); başka cihazda e-posta yeniden sorulur
- [x] Katılma (`join`): doğrulanmış e-posta + zorunlu davet kodu + açık rıza (sürümlü); okul dışı adres yalnızca `allowNonSchool` admin koduyla; `config/access.open=true` herkese açar
- [x] Öğrenci numarasından birim/bölüm/giriş yılı/sınıf (Eylül'de akademik yıl); `/hosgeldin`'de onay ya da düzeltme; düzeltmeler `codeCorrections`'ta sayılır, admin `approveCodeCorrection` ile `schools/{id}.overrides`'a yazar
- [x] Deneme kotası (10 ilan, 1 ön yazı, 3 ATS) `users/{uid}.credits`'te; davet ödülü `rewardReferral` hazır (CV yüklemeye Faz 5'te bağlanacak)
- [x] Her üyeye 5 haklı davet kodu ve paylaşılabilir bağlantı (`/katil?kod=…`); davet zinciri `referrals/{davetEdilenUid}`
- [x] Hız sınırları (`rateLimits`), sınırın 3 katında 24 saat askı, tekrarında yasak; yasakta `member` claim'i ve davet kodları kapanır; admin `setUserStatus` (ban/restore/grant)
- [x] Geri bildirim (`sendFeedback` → `feedback`), ürün içi olaylar (`track` → `events`, izinli olay listesi), sayfa görüntüleme
- [x] Hesabı kalıcı silme: kullanıcı belgesi + alt koleksiyonlar, Storage `users/{uid}/`, aiUsage, events, feedback, davet kodları ve kayıtları, sayaçlar, Auth
- [x] Firestore kuralları yeniden yazıldı: istemci hiçbir şey yazmaz; yalnızca kendi `users/{uid}/**`'ini ve kendi davet kodlarını okur; `jobs` yalnızca üyeler
- [x] Yönetim sayfasında davet kodu üretimi (ilk halka için)
- [x] Bağımsız inceleme bulguları düzeltildi: claim yarıda kalırsa join tamamlar; okul kuralı beta açıkken de geçerli; silinen hesabın izi (`deletedAccounts/{e-posta özeti}`: yasaklı mı, deneme kullanıldı mı) — silip yeniden gelen yasaklı giremez, deneme kotasını ikinci kez alamaz; askı/yasak kurallarda da anında geçerli; olay kaydı yalnızca üyelere; silmede başkalarının kayıtlarındaki uid izleri temizlenir
- [x] Birim testleri (10) ve emulator uçtan uca testleri (15 senaryo); tarayıcıda davet → e-posta bağlantısı → katılma → bölüm onayı → profil denendi
- [x] (2026-12-05, /gizlilik) Gizlilik metnine: silinen hesaptan yalnızca e-posta özeti ve "yasaklı/deneme kullanıldı" bilgisinin kötüye kullanımı önlemek için saklandığı yazılmalı
- [ ] Kullanıcıda: Firebase Console → Authentication → E-posta/Şifre içinde **E-posta bağlantısı (şifresiz giriş)** açılmalı; ilk admin hesabı için `admin` claim'i (`worker/scripts/set-admin.mjs`)
- [ ] Yayında: kurallar ve Hosting birlikte deploy edilmeli (yeni kurallar eski panoyu kapatır)

### Faz 2 — AI katmanı (S–M) — kod bitti 2026-11-14
- [x] `functions/src/ai/`: tek giriş `runTask`; görev → model/effort/max_tokens ve fiyatlar `ai/models.ts`'de (Haiku 5.5: parseJob, extractRequirements, parseCv, matchProfile, atsAnalysis; Sonnet 5.5: coverLetter)
- [x] Prompt caching: sabit sistem talimatı + kullanıcının CV metni önbellekli önek, değişken girdi sonda
- [x] Yapılandırılmış çıktı: zod şeması → JSON schema; yanıt ayrıca zod ile doğrulanır; red, kesilme, bozuk çıktı ayrı hata kodları
- [x] Sonnet 5.5 çağrılarında sunucu tarafı yedek model (`fallbacks: "default"`); Haiku'da yok, red hatası döner
- [x] Her çağrı `aiUsage`'e: uid, görev, model, girdi/çıktı/önbellek okuma/yazma token'ı, tahmini USD, süre, başarı; kişi toplamı `users/{uid}.aiTotals`
- [x] Kredi + haftalık tavan (`ai/quota.ts`): işlem içinde düşer, AI hatasında iade; eşzamanlı isteklerde aşılmaz (testli)
- [x] Batch yardımcısı (`ai/batch.ts`): gönder → `aiBatches/{id}`, bitince sonuçları custom_id ile topla, her sonucun maliyetini %50 indirimle kaydet
- [x] Admin `aiSelfTest` ucu (anahtar ve kayıt zincirini dener); 9 AI birim testi (sahte model), 4 emulator testi
- [ ] Kullanıcıda: `npx wrangler secret put NVIDIA_API_KEY`; sonra yayın ve `aiSelfTest` ile gerçek deneme

### Faz 3 — Global ilan toplama (L)
- [ ] `sources/{id}` ve `companies/{id}` (ad, ATS türü, pano kimliği, ülke, açık/kapalı) — admin sayfasından yönetilir
- [ ] Toplayıcılar: Greenhouse, Lever, Ashby, Workable, Personio, Recruitee, Teamtailor (RSS), Arbeitnow; şirket kariyer sitelerinde Workday ve SuccessFactors **sitemap üzerinden** (robots.txt arama sayfalarını yasaklıyor, sitemap'e izin veriyor); kamu API'leri (ör. USAJOBS — koşulları doğrulanacak)
- [ ] Şirket keşfi: herkese açık listelerden ve ilanlardaki ATS bağlantılarından pano kimliklerini bul, doğrula, `companies`'e ekle (hedef: binlerce pano; Türkiye, ABD, Asya ağırlıklı ek listeler)
- [ ] Ölçek: zamanlayıcı her panoyu Cloud Tasks kuyruğuna atar; alan adı başına hız sınırı (Lever 1 sn), yeniden deneme; tek Function süre sınırına takılmaz
- [ ] Günlük zamanlanmış Function (`onSchedule`), kaynak başına hız sınırı, robots.txt ve koşul kontrolü
- [ ] Yalnızca staj: çok dilli anahtar kelime ön elemesi (intern, internship, co-op, placement, Praktikum, Werkstudent ayrımı, stage, stagiaire, praktik, praktyka, tirocinio, prácticas, estágio, stagiair, staj, stajyer, インターン, 实习, 인턴…) + Haiku doğrulaması
- [ ] Haiku (Batch) ile standart şema: başlık, şirket, ülke, şehir, uzaktan/hibrit/ofis, süre, başlangıç, son başvuru, ilan dili, gerekli/tercih edilen beceriler, eğitim, dil şartı, istenen belgeler, vize notu, orijinal link
  - `jobs` özet alanları liste ekranına bağlı (2026-12-05): `title, company, city, country, countryCode` (ISO, GeoNames), `workMode` (remote/hybrid/onsite), `postedAt`, `foundAt`, `deadline`, `start`, `language` (ISO 639-1), `durationMonths` + `durationMaxMonths` (aralıksa), `source`, `url`; `requirements` ve `preferred`: aranan nitelikler ve tercih sebepleri, ilan hangi dilde olursa olsun Türkçe (kullanıcı isteği)
- [ ] Tekrar ayıklama (ATS iş kimliği → şirket+başlık), konum çözümü (GeoNames) — commit edilmemiş Faz A kodu buraya taşınır
- [ ] Süresi geçen ilan arşivi: son başvuru geçti ya da kaynakta N gün görülmedi → `status: archived`
- [ ] Her ilanda kaynak adı; "Başvur" orijinal ilana gider

### Faz 4 — İlan listesi ve detay (M)
- [ ] Konum: bölge → ülke → şehir (çoklu seçim), şehre km yarıçapı, "uzaktan (ülke/bölge kısıtlı)" ayrımı
- [ ] İş: alan/departman (standart sınıflar), staj türü (yaz, dönem, zorunlu staj, co-op, tez/ar-ge), süre aralığı, başlangıç ayı, son başvuru (bu hafta/ay, geçmeyenler), yarı/tam zamanlı, ücretli/ücretsiz (belirtilmişse)
- [ ] Uygunluk: ilan dili, istenen diller ve seviye, eğitim düzeyi (lisans/yüksek lisans) ve sınıf şartı, vize/çalışma izni (sponsorluk var/yok, AB vatandaşlığı şartı), Erasmus+ uygunluğu
- [ ] Şirket ve kaynak: şirket adı, şirket büyüklüğü/sektör (varsa), kaynak, yayın tarihi (24 sa / 7 gün / 30 gün)
- [ ] Serbest metin arama (başlık, şirket, beceri), kaydedilmiş filtreler, filtre adresi paylaşılabilir (URL), sonuç sayısı her seçenekte görünür
- [ ] Sıralama: en yeni / son başvuru yaklaşan / uyum skoru / mesafe
- [ ] Teknik: arama dizini gece üretilir, filtreleme tarayıcıda anlık; ilan sayısı büyürse bölgeye göre parçalı dizin
- [ ] Okuma maliyeti için gece üretilen sıkıştırılmış arama dizini (JSON) + detayda Firestore belgesi
- [ ] İlan detayı: özet, beceriler, istenen belgeler, kaynak, Başvur, Panoya ekle

### Faz 5 — CV yükleme ve profil (M)
- [ ] PDF/DOCX yükleme → Storage; metin sunucuda çıkarılır (pdf + docx ayrıştırıcı)
- [ ] Haiku ile yapılandırılmış profil: eğitim, deneyim, projeler, beceriler, diller, sertifikalar
- [ ] Profil düzenleme ekranı; birden fazla CV sürümü (her sürümün kendi profili)
- [ ] Mevcut tarayıcı içi ATS okunabilirlik kontrolü korunur

### Faz 6 — Uyum skoru (M)
- [ ] Deterministik kısım: gerekli/tercih edilen beceri eşleşmesi, eş anlamlı ve kısaltma sözlüğü ("JS" = "JavaScript")
- [ ] Model kısmı (Haiku): eğitim, deneyim düzeyi, dil, lokasyon uygunluğu
- [ ] Gösterim: 0–100 skor, eşleşenler, eksikler (gerekli/tercih ayrı), 2–3 somut öneri
- [ ] Uyarı metni: "Bu tahmini bir skordur; şirketlerin kullandığı ATS sistemleri farklı çalışabilir."
- [ ] Öneriler yalnızca var olanı daha iyi ifade etmeye yönelik; uydurma kontrolü (önerideki beceri profilde yoksa düşürülür)

### Faz 7 — Ön yazı (S–M)
- [ ] Tek tıkla üretim (Sonnet), ilan dili ya da seçilen dil; seçilen CV sürümü
- [ ] Sistem promptunda açık kural: yalnızca profildeki gerçek bilgiler; beceri/deneyim/not/başarı uydurma yok
- [ ] Düzenle + kopyala; kopyalama olayı loglanır. Otomatik başvuru/form doldurma yok

### Faz 8 — Belgelerim (M)
- [ ] Türler: CV sürümleri, transkript, öğrenci belgesi, dil sertifikası, referans mektubu, motivasyon mektubu, portfolyo, sertifika, diğer. Kimlik/pasaport türü yok
- [ ] Alanlar: ad, tür, dil, yükleme tarihi, geçerlilik bitişi, not; 30 gün içinde dolacaklar için panoda uyarı
- [ ] Storage `users/{uid}/docs/`: yalnızca sahibi; PDF/DOCX/PNG/JPG; dosya ≤ 10 MB; toplam ≤ 100 MB (B11)
- [ ] İlan bazlı kontrol listesi (istenen belge ↔ yüklenen: ✓/✗), ilan başına CV sürümü seçimi
- [ ] AI'a yalnızca CV ve motivasyon/ön yazı metni gider; transkript, sertifika, referans asla

### Faz 9 — Başvuru panosu (S)
- [ ] Mevcut takip korunur; durumlar: kaydedildi, başvuruldu, mülakat, teklif, reddedildi
- [ ] İlandan tek tıkla ekleme; seçilen belgeler ve CV sürümü başvuruya bağlanır
- [ ] B10'a göre veri taşıma

### Faz 10 — Admin sayfası (S–M)
- [ ] `admin` custom claim; kullanıcı sayısı, aktif kullanıcı (7 gün), kullanıcı başı token ve tahmini maliyet, üretilen/kopyalanan ön yazı
- [ ] Canlıya geçiş kararı için davranış göstergeleri: haftalık geri dönen kullanıcı, ilan tıklama → "başvurdum" oranı, en çok kullanılan filtreler, ön yazı kopyalama oranı, geri bildirimler
- [ ] Davet kodları, şirket/kaynak listesi, geri bildirimler

### Faz 11 — Beta öncesi kontrol (M)
- [ ] Kurallar ve Function testleri (emulator), uçtan uca deneme, bağımsız kod incelemesi
- [ ] Maliyet provası (gerçek ilan hacmiyle bir gece), bütçe uyarısı, hata izleme
- [ ] Davetlerin gönderilmesi

## Tahmini AI maliyeti (beta, aylık)
Fiyatlar (2026-11): Haiku 5.5 $0,10/$0,50, Sonnet 5.5 $2/$10 (milyon token, girdi/çıktı); Batch %50 indirim; önbellek okuma ~0,1×.
- Gece ilan işleme (global kapsamla günde ~2.000–5.000 yeni ilan × ~3k girdi + 0,6k çıktı, Batch): ~$0,6–1,5/gün → **~$18–45/ay**
- Ön yazı (30 kişi × 10/hafta üst sınır, ~4k + 0,8k, Sonnet): **≤ ~$20/ay**
- ATS analizi + CV ayrıştırma (Haiku): **< $5/ay**
Toplam üst sınır ~ **$70/ay**; gerçek kullanım büyük olasılıkla bunun altında.

## Kaynak raporu (2026-11-14; hukuki görüş değildir)
| Kaynak | Anahtar | Ticari kullanım | Şart | Öneri |
|---|---|---|---|---|
| Greenhouse Job Board API | Yok | Koşullar satıcı ↔ müşteri arasında; üçüncü taraf için ne izin ne yasak | — | **Aç** (yavaş, kaynak + şirket adı göster) |
| Lever Postings API | Yok | Aynı; robots.txt her şeye izin veriyor, `Crawl-delay: 1` (doğrulandı) | Saniyede ≤ 1 istek | **Aç** |
| Ashby Posting API | Yok | Belirtilmemiş | — | **Aç** |
| Arbeitnow API | Yok | Yasak yok; geri bağlantı zorunlu (koşullar §11) | Arbeitnow'a link | **Aç**; ücretli sürümden önce yazılı teyit |
| Workable / Personio XML / Recruitee | Yok | Doğrulanmadı | — | Beta'nın ikinci haftasında, aynı kurallarla |
| Workday / SuccessFactors kariyer siteleri | Yok | Şirket sitesi; robots.txt sitemap'e izin veriyor, SuccessFactors arama sorgularını (`?q=`) yasaklıyor (doğrulandı) | Sitemap kullan | **Aç** (bugünkü SuccessFactors kodu `?q=` kullanıyor, değişecek) |
| SmartRecruiters | Belgeye göre anahtar | `api.smartrecruiters.com/robots.txt` yalnızca LinkedInBot'a izin veriyor (doğrulandı) | — | **Kapalı** (bugün Bosch için kullanılıyor) |
| Adzuna | Anahtar | Gelir/potansiyel müşteri üreten üründe lisans şart; deneme 14 gün | İlan başına Adzuna etiketi | Yazılı izin olmadan kapalı |
| Jooble | Formla anahtar | API saklama/YZ şartları belirsiz | — | Yazılı izin olmadan kapalı |
| EURES | Resmî açık API yok | Erişim EURES ortaklığıyla | — | Kapalı |
| Bundesagentur Jobsuche | Gayriresmî sabit anahtar | Kullanım koşulları bot ve izinsiz arayüzü yasaklıyor | — | **Kapalı** (bugün kullanılıyor) |

ATS kaynakları için ortak kurallar: robots.txt'ye uy, saniyede ≤ 1 istek, kaynak ve şirket adını göster, tam ilan
metni yerine AI özeti + orijinal ilan linki göster, ilan kaynakta kapanınca kaydı arşivle. Ücretli sürümden önce
hukuki görüş ve şirketler için kaldırma (opt-out) yolu.
Bugünkü diğer kaynaklar: Stageplaza ve Erasmus Careers ilan panosu kazıması olduğu için taşınmaz. Continental,
Amazon ve NIM ile okunan kariyer siteleri yalnızca robots.txt ve koşullar izin veriyorsa, sitemap ya da resmî
JSON üzerinden taşınır.

## Alınan kararlar
- 2026-11-14 · Görev tanımından: tüm AI çağrıları Cloud Functions üzerinden, anahtar Secret Manager'da; Haiku 5.5 (ayrıştırma, çıkarma, eşleştirme, ATS) ve Sonnet 5.5 (ön yazı); prompt caching ve gece Batch API; çağrı başına token logu.
- 2026-11-14 · Beta kapsam dışı: otomatik başvuru/form doldurma, ödeme, kimlik/pasaport yükleme, kazımayı yasaklayan siteler.
- 2026-11-14 · Beta: ücretsiz, üyelikle, önce okula; global kapsam, tüm alanlar, üst düzey filtre; ödeme kapalı.
- 2026-11-14 · Üyelik: Uludağ öğrenci e-postası + zorunlu referans (üye başı 5 davet, ilk halka admin kodu); bölüm numaradan çıkarılır, kullanıcı düzeltir.
- 2026-11-14 · Şifresiz e-posta bağlantısıyla giriş; deneme kotası 10 ilan kredisi (+1 ön yazı, +3 ATS), davetle +3 ilan; aşırı kullanımda askı/yasak.
- 2026-11-14 · Bundesagentur, SmartRecruiters, SuccessFactors ve Stageplaza beta boyunca, satışa kadar kaynak olarak kalır (kullanıcı kararı); Faz 3 toplayıcılarına da dahil edilir.
- 2026-11-14 · Ürün içi olaylar Firestore'da; çerez kullanan analitik yok.
- Önceki çalışma: Faz A (GeoNames konum çözümü, tekrar ayıklama) Faz 3'e taşınır.
- 2026-11-25 · AI sağlayıcısı Anthropic'e döndü (Haiku 5.5 + Sonnet 5.5; NVIDIA yedek). Kurucu için admin'e özel Başvuru asistanı: ilan → Erasmus+ uygunluk (kural tabanlı) + ATS + e-posta/ön yazı → onayla → Gmail taslağı (CV ekli). Otomatik gönderim yok; son "Gönder" kullanıcıda. Beta kullanıcılarına açılması sonraki karar.
- 2026-12-05 · Asistan uygunluğu v2: ağırlıklı kurallar (engel → uygun değil; ≥10 puanlık uyarı ya da 80 altı → sor), yeni kontroller (diller kullanıcının seviyesine göre, öğrenim düzeyi, mezun şartı, bölüm, vize süresi, AB kurumu ev sahibi, son başvuru yakınlığı). CV uyumu şart şart (zorunlu ×2, kısmen ×0,5); puanı model değil kod verir. Genel uyum = uygunluk %40 + CV %60 (uygun değilse en fazla 30). Kişisel kriterler `users/{uid}.assistant.criteria`'da; değişince eski analizler AI'sız yeniden puanlanır.
- 2026-12-05 · Humanizer (kullanıcı isteği): asistanın e-posta/ön yazı taslakları önce üslup kurallarıyla yazılır, sonra kod yapay zekâ izlerini sayar (`apply/humanize.ts`); iz varsa Sonnet olguları değiştirmeden yeniden yazar. İmza/tarih bozulursa ya da iz azalmazsa eski metin kalır. Dış humanizer servisi yok (CV yalnızca Anthropic'e gider). Taslak başına en fazla bir ek Sonnet çağrısı; "Daha doğal yaz" düğmesi düzenlenmiş taslağa yeniden uygular.
- 2026-12-06 · İlan ayrıntıları (kullanıcı isteği): eski hattan taşınan ilanlarda metin yoktu. Gece `lib/job_enrich.py` ilan sayfasını okur (robots.txt'e uyar), Worker `POST /internal/parseListing` Haiku ile nitelik (Türkçe), tercih sebebi, son tarih, başlangıç, süre, dil çıkarır (`JOB_PARSE_KEY`, aiUsage'e sistem işi olarak). Sonuç `jobDetails/{ilan}`; dizin yazılırken özetlere eklenir. İlan başına ~0,0007 $; gece en fazla 200 ilan. Ayrıca eski hattın kurucu CV uyum puanı (`matches`) ve eksik şartları ilan listesinde yalnızca admine gösterilir.
- 2026-12-05 · Başvuru asistanı PDF okur: CV, transkript, öğrenci belgesi (Haiku, PDF doğrudan Anthropic'e). Storage olmadığından PDF `users/{uid}/private/<tür>` içinde base64 (≤700 KB). CV yüklenince ad, bölüm, derece, diller, alanlar ve (boşsa) imza doldurulur; transkript/belge bölüm ve dereceyi düzeltir. Transkript (GPA, dersler) ve belge (kayıtlı öğrenci) analiz ve ön yazı bağlamına eklenir. Taslağa ekleme belge başına seçilir (CV açık, diğerleri kapalı).
- 2026-12-05 · Gizlilik politikası (KVKK aydınlatma) ve kullanım koşulları yazıldı (`pages/Legal.tsx`, metin `locales/*.json` → `legal`). Veri sorumlusu kurucu (gerçek kişi); iletişim şimdilik yalnızca Geri bildirim düğmesi. Yayından önce bir hukukçuya okutulmalı.
- 2026-12-05 · Yasal metinlerde yapay zekâ sağlayıcısı yalnızca Anthropic (kullanıcı kararı). Yedek NVIDIA kodda duruyor; yayında `AI_PROVIDER=nvidia` açılacaksa önce gizlilik metni ve açık rıza (CONSENT_VERSION) güncellenmeli.
- 2026-12-05 · Eski hattın ilanları yeni listede (kullanıcı isteği): gece `run.py` sonunda `lib/job_index.py` görünür `offers`'ı `lib/dedupe.py` ile gruplar (ATS kimliği, sonra şirket+başlık) ve her işi tek özet olarak `jobIndex` parçalarına yazar; şehirler ve bağlantılar özetin içinde, kimlik grup anahtarı (her gece aynı). Liste 1 + parça sayısı kadar okumayla açılır (Faz 4 dizin kararı öne alındı); ekranda ikinci güvence `mergeJobs`. Not: dizin bağlantıları herkese açık; kredi karşılığı detay kararı (Faz 4) uygulanırsa `url`/`links` dizinden çıkarılmalı.
- 2026-12-05 · Üyelik şifreyle de (kullanıcı isteği): /kayit (e-posta + şifre, doğrulama e-postası), /giris (şifreyle; e-posta bağlantısı ikinci seçenek), /sifre-sifirla (Firebase sıfırlama e-postası, kayıtlı olup olmadığı söylenmez), profilde Hesap (şifre değiştir/belirle, sıfırlama, çıkış). Katılma doğrulanmamış e-postada önce doğrulama ister (sunucu zaten requireVerified). Şifre: en az 8 karakter, harf + rakam. Yayından önce Firebase Console → Authentication → Sign-in method'da **Email/Password** açılmalı.
- 2026-12-06 · Başvuru asistanı bütün üyelere açıldı (kullanıcı kararı): /belgelerim (CV, transkript, öğrenci belgesi, bilgiler, uygunluk ölçütleri, Gmail bağlantısı) ve /basvurularim (ilan analizi, taslak, durum); /asistan oraya yönlenir. Analiz 1 ATS, taslak 1 ön yazı kredisi; AI hata verirse iade; admin kredi harcamaz. Kurucuya özel sabitler (ad, okul, bölüm, "He", 5 Ocak son tarihi) kaldırıldı; okul `schools` tablosundan (`nameEn`), son tarih kişinin profilinden.
- 2026-12-06 · Gmail kişiye özel Google izniyle (kullanıcı kararı): Web uygulaması OAuth istemcisi (`GOOGLE_WEB_CLIENT_ID/SECRET`, dönüş `GET /google/callback`), izinler yalnızca `openid email gmail.compose`; state tek kullanımlık, 10 dk, uid'e bağlı (`googleStates`). Yenileme token'ı `googleTokens/{uid}` (istemciye kapalı); bağlantıyı kesince ve hesap silinince Google'da geri alınır. Kurucunun env token'ı yalnızca admin yedeği. gmail.compose kısıtlı kapsam: "Testing"de en fazla 100 test kullanıcısı ve 7 günde düşen token; herkese açmak için Google doğrulaması + CASA değerlendirmesi gerekir.
- 2026-12-06 · Rıza metni güncellendi (`CONSENT_VERSION` 2026-12-06): transkript ve öğrenci belgesi de AI'a gider (kimlik no, doğum tarihi, adres özete alınmaz), Gmail bağlantısı ve Google "Limited Use" beyanı gizlilik metninde. Eski metinle katılan üye AI ya da Google işleminden önce sayfadaki kutudan yeniden onaylar (`consentAccept`).
