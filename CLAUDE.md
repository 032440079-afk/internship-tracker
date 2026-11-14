# Intern — Claude çalışma rehberi

Intern: dünyanın her yerinden staj ilanlarını toplayan, CV'ye göre uyum skoru, ön yazı ve belge yönetimi sunan
platform. Şimdi: Uludağ öğrencilerine, davetle, ücretsiz kapalı beta. Plan ve kararlar: `docs/PLAN.md`.
Firebase projesi `internshipeu-d40b7` · Repo: github.com/032440079-afk/internship-tracker · Proje klasörü
`~/Developer/internship-tracker` (Masaüstündeki eski kopya iCloud'da, kullanılmaz).

**Her oturumda önce bu dosyayı ve docs/PLAN.md'yi oku; repoyu yeniden tarama, yalnızca görevle ilgili dosyaları aç.**

## Yığın
- Ön yüz `web/`: Vite 8 + React 19 + TypeScript 7 + react-router 8 + i18next (TR/EN), Firebase JS SDK 13
- Sunucu `functions/`: Cloud Functions 2. nesil, Node 22, TypeScript, ESM, bölge `europe-west1`
- Firebase: Auth, Firestore, Storage, Hosting (`web/dist`), Secret Manager (AI anahtarı, Faz 2)
- AI (Faz 2): yalnızca `functions/src/ai/` üzerinden; Haiku 5.5 ayrıştırma/eşleştirme/ATS, Sonnet 5.5 ön yazı
- Eski hat `legacy/`, kök Python dosyaları: gece GitHub Actions'ta ilan toplar, Telegram'a yazar (Hosting'e artık deploy etmez)

## Klasörler
| Yer | Ne işe yarar |
|---|---|
| `web/src/` | `App.tsx` (yollar), `components/` (Layout, FeedbackButton), `pages/`, `locales/{tr,en}.json`, `firebase.ts`, `i18n.ts` |
| `functions/src/` | `index.ts` (dışa açılan uçlar), `config.ts` (bölge, beta kuralları, hız sınırları), `handlers/` (join, invites, profile, feedback, events, account, admin), `lib/` (guard: giriş/üyelik/hız sınırı/askı; student: numara çözümü; options: bölge — index'te ilk import), `schools/` (okul kod tabloları) |
| `functions/src/ai/` | AI'ın tek kapısı: `models.ts` (görev→model, fiyat), `run.ts` (runTask: önbellek, şema, kayıt), `quota.ts` (kredi, haftalık tavan), `batch.ts` (gece toplu), `usage.ts` (aiUsage) |
| `functions/test/*.emulator.mjs`, `functions/scripts/` | Emulator uçtan uca testleri; tek seferlik yönetim betikleri (set-admin) |
| `docs/` | Belgeler (PLAN.md). Artık yayınlanmaz |
| `data/geo/`, `lib/geo.py`, `lib/dedupe.py`, `tools/build_geo.py` | GeoNames konum çözümü ve tekrar ayıklama (Faz 3'te functions'a taşınacak) |
| `run.py`, `track.py`, `scrapers/`, `lib/` | Eski Python hattı (kişisel Telegram bildirimleri) |
| `legacy/site/`, `legacy/tests/` | Eski statik site (arşiv; CV kontrolü `cv-check.js` Faz 5'te taşınacak) |
| `firebase.json`, `.firebaserc`, `firestore.rules`, `storage.rules` | Firebase ayarları; `firestore.rules` henüz eski kurallar (Faz 1'de yenilenecek) |

## Firestore şeması
Bugün (eski hat): `offers`, `matches`, `allowed`, `telegram_links`, `trackers/{email}/applications|documents`.
Intern (istemci yalnızca okur, her şeyi Functions yazar):
- `users/{uid}`: email, schoolId, student{studentNo, unit, deptCode, department, entryYear, classYear, source, confirmed},
  credits{jobs, coverLetters, ats}, referral{inviterUid, code, successful}, myInviteCode, abuse{strikes, suspendedUntil, banned}, consents[]
- `invites/{code}`: ownerUid|null(admin), usesLeft, used, allowNonSchool, disabled, expiresAt · `referrals/{davetEdilenUid}`
- `schools/{id}.overrides`, `codeCorrections/{okul_kod}`, `rateLimits/{özne_anahtar}`, `events`, `feedback`, `config/access`
- Claim'ler: `member` (join'de), `admin` (set-admin betiği). `aiUsage` (her AI çağrısı), `aiBatches`, `users/{uid}/usageWeeks/{ISO hafta}`, `deletedAccounts/{e-posta özeti}`. Sonraki: `jobs`, `companies`, `sources`.

## Komutlar
```bash
npm --prefix web ci && npm --prefix functions ci
npm --prefix web run dev            # http://localhost:5173, emulator'a bağlanır (demo-intern), canlıya dokunmaz
npm --prefix web test && npm --prefix web run build
npm --prefix functions run build && npm --prefix functions test
firebase emulators:start --project demo-intern            # Auth, Firestore, Functions, Storage, UI :4000
firebase emulators:exec --project demo-intern --only auth,firestore,functions,storage "node --test functions/test/*.emulator.mjs"   # Java 21 gerekir
node --test legacy/tests/            # eski site testleri
python run.py --dry-run              # eski hat, yazmadan
```
CI (`.github/workflows/ci.yml`) yalnızca test ve derleme yapar. **Deploy (`firebase deploy`), push ve canlı
veriye yazma yalnızca kullanıcının açık onayıyla.**

## Kurallar
- Yanıtlar, commit mesajları, kod yorumları Türkçe. Commit kısa, emir kipinde. Yorumlar *nedeni* anlatır ("Eskiden …, artık …").
- Gizli anahtar asla koda, git'e, sohbete girmez. Sunucu sırları Secret Manager'da (`firebase functions:secrets:set`).
- Yerelde her şey emulator'da (`demo-intern`); gerçek projeye yalnızca deploy ile gidilir.
- Arayüz metinleri yalnızca `locales/*.json`'da; iki dilde aynı anahtarlar (testi var).
- AI çağrısı yalnızca Functions'tan; her çağrı `aiUsage`'e loglanır; AI'a yalnızca CV ve ön yazı/motivasyon metni gider.
- Kredi/kota ve ilan detayı sunucuda; istemciye güvenilmez.
- Kazımayı yasaklayan kaynaklar kullanılmaz; robots.txt'e uyulur (bkz. PLAN.md Kaynak raporu).
- Disk dolu olabilir (Mac ~7 GB boş): büyük indirmelerden önce `df -h /`.
- Kod işi `claude/` dalında; `main`'e birleştirme ve push kullanıcının kararı.

## Mevcut durum (2026-11-14)
- Dal `claude/intern-beta`: Faz 0, 1, 2 bitti. Sıradaki: Faz 3 (global ilan toplama). AI gerçek anahtarla henüz denenmedi.
- Ödeme/Pro kodu bu dalda yok; `claude/cv-kontrolu` dalında saklı.
