# Arama ağı planı: en geniş, tekrarsız, bölge/ülke/şehir filtreli staj ve iş arama (2026-11-13)

Amaç: piyasadaki en kapsamlı ve en taze staj/giriş seviyesi ilan ağı. Her ilan **tek kart** olarak görünür
(aynı iş birden fazla siteden, birden fazla adresle ya da yeniden yayınla gelse bile), kullanıcı bölge → ülke → şehir
(ve çevresindeki km) ile süzer.

## 0. Bugünkü durum (ölçüldü)

Panodaki 1.248 ilan üzerinde (`docs/index.html`, 2026-11-12):

| Ölçüm | Değer | Sonuç |
|---|---|---|
| Aynı şirket + aynı başlık tekrarları | 154 grup, **218 fazla kayıt (%17)** | Tekrar ayıklama yalnızca birebir aynı adrese bakıyor (`store.url_hash`) |
| Farklı kaynaktan gelen aynı ilan | 21 grup (ör. Mercedes-Benz: Arbeitsagentur + şirket sitesi) | Kaynaklar arası birleştirme yok |
| Ülke alanı dolu | **0 / 1.248** | Ülke/şehir filtresi yapılamıyor |
| Konumu boş | 198 (%16) | Konum ilan sayfasından okunmalı |
| Konum biçimi | "München, Deutschland", "Stuttgart, DE", "Illescas, Castille-La Mancha, ESP", "Multiple Locations" | Dil, kısaltma ve sıra karışık; Avrupa kontrolü yasaklı kelime listesiyle yapılıyor |
| Alan | Yalnızca Endüstri Müh./Supply Chain anahtar kelimeleri | Genel ürün için tüm alanlar sınıflandırılmalı |
| Depolama | Her aday ilan için Firestore'dan tek okuma; pano tek HTML'e gömülü | 100 bin+ ilanda Firestore ücretsiz kotası (50 bin okuma/gün) ve sayfa boyutu taşar |
| Gece işi | 39 dakika, depo **herkese açık** (Actions ücretsiz, sınırsız) | Depo gizli yapılırsa ayda 2.000 dakika sınırı |

Ayrıca GitHub Pages da `docs/` klasörünü yayınlıyor ("pages build and deployment"): sitenin ikinci, Firebase'siz bir kopyası
açıkta. Satıştan önce kapatılmalı.

## 1. Mimari

```
kaynaklar (API, ATS akışları, JSON-LD)
   → toplayıcılar (kaynak başına modül, ortak ham biçim)
   → normalleştirme (metin, şirket, başlık, URL)
   → sınıflandırma (staj türü, alan, dil şartı, uzaktan çalışma, öğrenci/Erasmus uygunluğu)
   → konum çözümleme (şehir, il, ülke, bölge, enlem/boylam)
   → tekrar ayıklama (aynı iş = tek kayıt, kaynaklar listesi)
   → arama dizini (Cloudflare D1, SQLite FTS5)  ← Worker arama API'si ← pano
   → kullanıcı katmanı (Firestore: başvurular, gizlenenler, kayıtlı aramalar, uyarılar)
```

### 1.1 Ortak ilan kaydı

| Alan | Açıklama |
|---|---|
| `id` | Kanonik iş kimliği (aşağıda 3. bölüm) |
| `title`, `title_norm` | Özgün başlık; cinsiyet etiketleri (m/w/d), yıl, kod ayıklanmış hâli |
| `company`, `company_norm`, `company_domain` | "Robert Bosch GmbH" → `bosch`, `bosch.com` |
| `locations[]` | `{city, admin1, country (ISO2), region, lat, lon, geonameid}`; çok şehirli ilan tek kayıt |
| `remote` | `onsite` / `hybrid` / `remote` |
| `type` | `internship`, `mandatory_internship` (Pflichtpraktikum), `working_student`, `thesis`, `graduate`, `entry` |
| `fields[]` | Mühendislik dalları, yazılım, veri, iş, tasarım… (sabit sözlük) |
| `languages[]` | İlan dili ve istenen diller (ör. "Almanca C1 şart") |
| `eligibility` | Öğrenci olma şartı, son sınıf/master şartı, Erasmus uygunluğu; şart cümlesi alıntıyla |
| `pay` | Ücret aralığı varsa (AB Ücret Şeffaflığı Direktifi ilanda ücret aralığını zorunlu kılıyor; giderek daha çok ilanda olacak) |
| `posted_at`, `first_seen`, `last_seen`, `closed_at`, `deadline` | Tazelik ve kapanış |
| `sources[]` | `{source, url, apply_url, seen_at}`; birincil = şirketin kendi ATS'si |
| `desc_hash`, `simhash` | Tekrar ve yeniden yayın tespiti |

## 2. Konum: bölge → ülke → şehir

- **Veri:** GeoNames `cities15000` + `alternateNamesV2` (München = Munich = Monaco di Baviera = Münih) + `admin1CodesASCII` +
  `countryInfo`. Lisans CC BY 4.0 (kaynak gösterilerek ticari kullanım serbest). Çevrimdışı, ücretsiz, gece işine gömülür.
- **Çözümleme sırası:** (1) kaynak yapılandırılmış alan veriyorsa onu kullan (ATS'lerin çoğu şehir/ülke ayrı verir);
  (2) metni parçala, ülke adı/ISO2/ISO3 ve şehir adlarını çok dilli sözlükle eşle, aynı adlı şehirlerde ülke ipucu ve
  nüfusla seç; (3) çözülemeyenleri (tahminen %3–5) ucuz AI ile tek sefer çözüp **önbelleğe yaz** (aynı metin bir daha sorulmaz);
  (4) "Multiple Locations" gibi boşları ilan sayfasındaki JSON-LD `jobLocation`'dan doldur.
- **Bölgeler (kendi tanımımız, filtrede gösterilen):** DACH, Benelux, Fransa, Britanya ve İrlanda, İskandinavya ve Baltık,
  Güney Avrupa (İspanya, Portekiz, İtalya, Yunanistan, Malta, Kıbrıs), Orta ve Doğu Avrupa, Balkanlar, Türkiye, Kuzey Amerika,
  Orta Doğu ve Körfez, Asya-Pasifik. Ayrıca **"Erasmus+ ülkeleri"** (AB + program ülkeleri) tek tıkla.
- **Filtreler:** bölge → ülke → şehir (birden çok seçilebilir), **şehir + yarıçap** (ör. Münih 50 km; enlem/boylamla),
  uzaktan/hibrit, ilan dili.
- Ölçüt: konum çözülme oranı ≥ %97; her hafta çözülemeyen ilk 50 metin raporlanır.

## 3. Tekrar ayıklama: aynı ilan bir daha gösterilmez

Dört katman; her biri bir öncekinin kaçırdığını yakalar:

1. **Adres kanonikleştirme.** İzleme parametreleri (`utm_*`, `gh_src`, `source`, `ref`…) atılır, alan adı küçük harfe çekilir,
   ATS'lerin kendi iş kimliği çıkarılır (Greenhouse `gh_jid`/`jobs/<id>`, Lever `<uuid>`, Workday `_R12345`,
   SmartRecruiters `<id>`, SuccessFactors `/job/.../<id>/`). Anahtar: `ats:<sağlayıcı>:<şirket>:<iş_kimliği>`.
2. **Parmak izi.** `company_norm + title_norm + şehir(ler)`. Farklı sitelerden gelen aynı ilan (Arbeitsagentur + şirket sitesi,
   Adzuna + Greenhouse) tek kayıtta birleşir; `sources[]` büyür, birincil bağlantı şirketin kendi başvuru sayfası olur.
   Başlıkta cinsiyet etiketleri, "2027", "(Pflichtpraktikum)" gibi ekler ve dil varyantları normalleştirilir.
3. **Yakın tekrar.** Aynı şirkette başlık benzerliği ≥ 0,9 **ve** açıklama SimHash mesafesi ≤ 3 → aynı iş
   (yazım farkı, kısaltılmış başlık, İngilizce/Almanca ikiz ilan). Emin olunmayan çiftler birleştirilmez, raporlanır.
4. **Yeniden yayın.** Kapanmış bir kaydın parmak izi 60 gün içinde yeni kimlikle dönerse **yeni ilan sayılmaz**:
   eski kayıt yeniden açılır, karta "yeniden yayınlandı" etiketi düşer, bildirim gitmez.

Kullanıcı tarafında: başvurduğu, gizlediği ya da "ilgilenmiyorum" dediği iş, başka kaynaktan ya da yeniden yayınla gelse de
**aynı `id`'yi taşıdığı için** tekrar önüne çıkmaz. "Yeni" etiketi yalnızca gerçekten yeni parmak izine konur.
Çok şehirli ilan (Sanofi: Milano + Scoppito) şehir başına ayrı kart değil, tek kart + şehir listesi.

Ölçüt: elle etiketlenmiş 300 çiftlik test kümesinde yanlış birleştirme ≤ %1, kaçan tekrar ≤ %3. Bugünkü verideki 218 fazla kayıt
bu katmanlarla test kümesinin çekirdeği olur.

## 4. Depolama ve arama ölçeği

Hedef hacim: Avrupa'da 150–300 bin açık staj/giriş ilanı, dünyada 1 milyon+. Bugünkü yapı (Firestore'da ilan başına okuma,
tüm ilanların tek HTML'e gömülmesi) birkaç bin ilanda sınırına gelir.

- **İlan dizini: Cloudflare D1** (SQLite, FTS5 tam metin arama). Ücretsiz: 5 GB, günde 5 milyon satır okuma, 100 bin satır yazma;
  Workers Paid ($5/ay) ile 25 milyar okuma/ay, 50 milyon yazma/ay. Gece işi yalnızca **değişen** kayıtları yazar.
- **Arama API'si:** mevcut Worker'a `GET /search?q=&region=&country=&city=&radius_km=&type=&field=&lang=&remote=&since=&page=`.
  Önbellek: aynı sorgu 5 dk Cloudflare önbelleğinde.
- **Pano:** gömülü veri yerine API'den sayfa sayfa yükler; ilk sayfa sunucuda hazır (SEO için ülke/şehir sayfaları:
  `/staj/almanya/munih` gibi, statik üretilir).
- **Firestore yalnızca kullanıcı verisine kalır** (başvurular, gizlenenler, kayıtlı aramalar, abonelik).
- Kayıtlı arama + uyarı (Pro): "Münih 50 km, makine, staj" → yeni eşleşmede e-posta/Telegram, günde bir özet.

## 5. Toplama ve tazelik

- Kaynak başına zamanlama: ATS akışları (ucuz JSON) **6 saatte bir**, büyük toplayıcı API'leri günde 1–2, JSON-LD taraması haftalık.
- GitHub Actions işleri kaynak gruplarına bölünür (paralel, her biri < 30 dk). Depo herkese açık kaldıkça dakika ücretsiz;
  gizli yapılırsa (satış için önerilir) ATS işleri Cloudflare Workers cron'a ya da ucuz bir VPS'e taşınır.
- Kapanış: bir ilan iki ardışık taramada kaynağında yoksa `closed_at`; panoda gizlenir, başvuru takibinde "kapandı" görünür.
- Nezaket: her alan adına saniyede ≤ 1 istek, `robots.txt`'ye uyum, kendini tanıtan User-Agent ve iletişim adresi.

## 6. Rekabet üstünlüğü (piyasadan nerede ayrışırız)

1. **Tazelik:** şirket ATS'lerinden 6 saatte bir; toplayıcılar ilanı günler sonra gösterir. Kartta "ilk görülme: 3 saat önce".
2. **Tek kart:** aynı işi tek kez gösterip tüm kaynakları altında listelemek; LinkedIn/Indeed'de tekrar yaygın.
3. **Staja özel bilgi:** öğrenci şartı, son sınıf/master şartı, Erasmus uygunluğu, zorunlu staj (Pflichtpraktikum),
   süre, ücret, dil şartı, son başvuru tarihi — hepsi ilan metninden **alıntıyla** (uydurma yok).
4. **Konum gücü:** şehir + yarıçap, bölge ve Erasmus+ ülkeleri filtresi.
5. **Kendini büyüten ağ:** herhangi bir kaynaktan gelen ilan bir ATS sayfasına bağlanıyorsa (ör. `boards.greenhouse.io/<şirket>`,
   `jobs.lever.co/<şirket>`) o şirket otomatik olarak listeye eklenir; ertesi gün şirketin tüm ilanları doğrudan kaynağından gelir.
6. **CV ile eşleşme** (Faz 4): kullanıcının CV'sine göre uygunluk puanı ve eksik beceriler.

## 7. Kaynak ağı: neyi, hangi sırayla, hangi hukuki zeminde

Araştırma (2026-11-13; kaynak bağlantıları aşağıda) en güvenliden en riskliye sıraladı. **Ücretli üründe yalnızca 1–3. katman
lisanssız kullanılır.**

| Katman | Kaynak | Durum | Not |
|---|---|---|---|
| 1. Kamu API'leri | Bundesagentur für Arbeit (DE, ~1 milyon ilan, staj filtresi var) | Kullanılıyor | Resmî olmayan ama yaygın kullanılan arayüz; **kullanım koşulları bot kullanımını yasaklıyor** → karar bekliyor (SATIS-PLANI) |
|  | Diğer ülkelerin kamu iş kurumları (Fransa France Travail, Avusturya AMS, İsveç Arbetsförmedlingen JobTech API açık veri, Hollanda UWV…) | Yeni | Ülke ülke resmî API/açık veri koşulları incelenecek; İsveç JobTech açık lisanslı |
| 2. ATS akışları (işverenin dağıtım için yayınladığı) | Greenhouse, Lever (`api.lever.co` / `api.eu.lever.co`), Ashby, Workable, SmartRecruiters, Recruitee, Personio (XML), Teamtailor (RSS), BambooHR | Greenhouse, SmartRecruiters kullanılıyor; diğerleri yeni | **Ana büyüme motoru.** Kimlik gerektirmez, yapılandırılmış konum ve iş türü verir |
|  | Workday, SuccessFactors, Taleo, Oracle HCM | Workday, SuccessFactors kullanılıyor | Belgelenmemiş iç uçlar; mümkün olan yerde site haritası + JSON-LD'ye geçilecek |
| 3. Şirket kariyer sayfalarında JSON-LD `JobPosting` | Google for Jobs için zaten konuluyor (~49 bin site) | Yeni | `robots.txt` ve TDM itirazına uy, yalnızca olgu (başlık, şirket, konum, tarih, bağlantı) + kısa özet sakla, başvuru için kaynağa yönlendir |
| 4. Lisanslı toplayıcılar | Adzuna (ticari kullanım lisans ister), Jooble (koşullar yazılı alınmalı), Careerjet (yalnızca canlı sonuç gösterimi, depolama yok), Arbeitnow (link-back ile serbest; yazılı teyit al) | Arbeitnow kullanılıyor | Sözleşme olmadan büyütme yok |
| 5. **Kaçınılacak** | Indeed, LinkedIn (hiQ davası), Stepstone, Kariyer.net, EURES ön yüzü, **Stageplaza, Erasmus careers** | Stageplaza kullanılıyor | İş ilanı sitesinin kendisi veritabanı sahibi: AB veritabanı hakkı (CV-Online C-762/19, Innoweb C-202/12) ve sözleşme (Ryanair C-30/14) riski → **ücretli sürümde kapatılmalı** |

**Şirket keşfi (ATS listesini büyütmek):** LastRound ATS dizini (CC BY 4.0; ~9.900 şirket: Greenhouse 4.966, Ashby 2.856, Lever 2.113),
Common Crawl URL dizini (`boards.greenhouse.io/*`, `jobs.lever.co/*`, `*.myworkdayjobs.com/*`), sertifika şeffaflık kayıtları
(crt.sh: `*.recruitee.com`, `*.teamtailor.com`, `*.personio.de`), Web Data Commons JobPosting alt kümesi (Common Crawl'dan çıkarılmış
hazır JSON-LD) ve kendi ilanlarımızdaki dış bağlantılar. Hedef: 6 ayda 15–20 bin şirket.

**Türkiye:** Kariyer.net, Yenibiris, Youthall, Anbean'in herkese açık veri API'si yok; yalnızca ortaklıkla. Türk şirketlerinin
çoğu kendi ATS'sini (Workday, SuccessFactors, Greenhouse…) kullandığı için 2. katmandan girilir.

**Kişisel veri:** ilan metinlerindeki işe alımcı adı, e-posta ve telefonları saklamadan önce silinir (EURES ilanlarında bile görülüyor).

**Hukuki özet:** kamu API'leri ve işverenin dağıtım için yayınladığı ATS akışları en düşük risk; kariyer sayfası JSON-LD'si olgu + bağlantı
ile orta-düşük; başka bir iş sitesini kazımak yüksek risk. Bağlantıyla kaynağa trafik göndermek (başvuru orada yapılır) CV-Online
kararına göre kaynağın yatırımına zarar vermediğimizi gösterir.

Kaynaklar: developer.adzuna.com/docs/terms_of_service · careerjet.im/partners/api · remotive.com/remote-jobs/api ·
github.com/bundesAPI/jobsuche-api · github.com/lever/postings-api · datahub.io/lastroundai-hiring-data · webdatacommons.org ·
operations.osmfoundation.org/policies/nominatim · CJEU C-762/19, C-202/12, C-30/14.

## 8. Ölçütler (haftalık rapor)

Ülke başına açık ilan sayısı · kaynak başına yeni ilan · tekrar oranı ve birleştirilen kayıt sayısı · konum çözülme oranı ·
tazelik (yayın → bizde görünme süresi, medyan) · ölü bağlantı oranı · kaynak hata oranı.

## 9. Fazlar

| Faz | İçerik | Süre (tahmin) |
|---|---|---|
| A | Ortak kayıt + adres kanonikleştirme + parmak izi tekrar ayıklama + GeoNames konum çözümleme; mevcut kaynaklara uygulanır; panoda ülke/şehir filtresi | 1 hafta |
| B | D1 dizini + arama API'si + panonun API'ye geçmesi; kapanış takibi | 1 hafta |
| C | Yeni kaynaklar: ATS akışları (Lever, Ashby, Workable, Recruitee, Personio, Teamtailor, BambooHR) + şirket keşfi (LastRound, Common Crawl, crt.sh) + JSON-LD taraması; Stageplaza'nın kapatılması | 1–2 hafta |
| D | Alan/tür/dil/uygunluk sınıflandırması tüm alanlar için; yakın tekrar ve yeniden yayın; kayıtlı arama ve uyarılar | 1–2 hafta |
| E | Türkiye ve dünya kaynakları, SEO şehir/ülke sayfaları | sürekli |

Faz A en hızlı geri dönüşü verir: bugünkü %17 tekrarı kaldırır, ülke/şehir filtresini açar ve sonraki her kaynak bu altyapıya takılır.

## 10. Maliyet (aylık, tahmin)

| Kalem | Ücretsiz sınır | Beklenen |
|---|---|---|
| Cloudflare D1 + Worker | 5 GB, 5 M okuma/gün, 100 bin yazma/gün | Başta $0; trafik artınca Workers Paid $5 |
| GitHub Actions | Herkese açık depoda sınırsız; gizli depoda 2.000 dk | $0 (gizli depoda ATS işleri Workers cron'a taşınırsa yine ~$0) |
| AI (sınıflandırma + çözülemeyen konumlar) | — | Yeni ilan başına ~1–2 bin token; günde 5 bin yeni ilanda GPT-5 nano ile ~$1–3/ay |
| GeoNames, NUTS, Natural Earth | Ücretsiz (atıf) | $0 |
| Lisanslı toplayıcılar (Adzuna vb.) | — | Pazarlığa bağlı; ilk aşamada gerek yok |

## 11. Senin kararın gerekenler

1. Stageplaza ve Erasmus careers ücretli sürümde kapatılsın mı? (Öneri: evet.)
2. Bundesagentur kalsın mı? (Kamu verisi, büyük kaynak; koşulları botu yasaklıyor. Öneri: BA'ya yazılı izin için başvur, cevap gelene kadar kalsın.)
3. Depo gizli yapılsın mı? (Öneri: evet, satıştan önce; kod ve ATS listesi rekabet avantajı.) GitHub Pages kapatılsın.
4. İlk hedef coğrafya: yalnızca Avrupa mı, Avrupa + Türkiye mi?
5. Alan kapsamı: tüm alanlar mı, önce mühendislik + yazılım + iş mi?
