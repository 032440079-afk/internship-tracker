# Intern — Claude çalışma rehberi

Intern: dünyanın her yerinden staj ilanlarını toplayan, CV'ye göre uyum skoru, ön yazı ve belge yönetimi sunan
platform. Şimdi: Uludağ öğrencilerine, davetle, ücretsiz kapalı beta. Plan ve kararlar: `docs/PLAN.md`.
Firebase projesi `internshipeu-d40b7` · Repo: github.com/032440079-afk/internship-tracker · Proje klasörü
`~/Developer/internship-tracker` (Masaüstündeki eski kopya iCloud'da, kullanılmaz).

**Her oturumda önce bu dosyayı ve docs/PLAN.md'yi oku; repoyu yeniden tarama, yalnızca görevle ilgili dosyaları aç.**

## Yığın
- Ön yüz `web/`: Vite 8 + React 19 + TypeScript 7 + react-router 8 + i18next (TR/EN), Firebase JS SDK 13
- Sunucu `worker/`: Cloudflare Worker (TypeScript, ESM). Firebase Blaze açılmadığı için Cloud Functions YOK (karar 2026-11-14); Firestore ve Auth'a REST + servis hesabıyla gidilir, firebase-admin kullanılamaz
- Firebase (ücretsiz Spark): Auth, Firestore, Hosting (`web/dist`). Storage yok; sırlar Cloudflare Secrets'ta
- AI: yalnızca `worker/src/ai/` üzerinden. Sağlayıcı Anthropic (kullanıcı kararı 2026-11-25): Haiku 5.5 ayrıştırma/uygunluk/ATS, Sonnet 5.5 ön yazı ve e-posta; sabit talimat ve CV prompt önbelleğinde. NVIDIA (OpenAI uyumlu) yedek: `AI_PROVIDER=nvidia`. Eskiden (2026-11-14) yalnızca NVIDIA'ydı
- Eski hat `legacy/`, kök Python dosyaları: gece GitHub Actions'ta ilan toplar, Telegram'a yazar (Hosting'e artık deploy etmez)

## Klasörler
| Yer | Ne işe yarar |
|---|---|
| `web/src/` | `App.tsx` (yollar), `components/` (Layout, FeedbackButton), `pages/`, `locales/{tr,en}.json`, `firebase.ts`, `i18n.ts` |
| `worker/src/` | `index.ts` (yönlendirici: `POST /call/<ad>`, CORS), `env.ts`, `google/` (firestore: REST istemcisi + transaction; auth: claim/silme; idtoken: ID token doğrulama; token: servis hesabı), `config.ts` (bölge, beta kuralları, hız sınırları), `handlers/` (join, invites, profile, feedback, events, account, admin), `lib/` (context: istek bağlamı; guard: giriş/üyelik/hız sınırı/askı; student: numara çözümü; http: ApiError), `schools/` (okul kod tabloları) |
| `worker/src/apply/` + `handlers/assistant.ts` + `web/src/pages/{Documents,Applications}.tsx` + `pages/assistant/common.tsx` | Başvuru asistanı (bütün üyeler; Belgelerim ve Başvurularım): Erasmus+ uygunluk kuralları `criteria.ts`, talimatlar `prompts.ts`, humanizer (yapay zekâ izi bulma + doğal yeniden yazım) `humanize.ts`, Gmail taslağı `google.ts` (kişiye özel Google OAuth, `GET /google/callback`; kurucunun env yedeği `worker/scripts/google-oauth.mjs`), sayfa okuma `page.ts` |
| `worker/src/ai/` | AI'ın tek kapısı: `models.ts` (sağlayıcı, görev→model, fiyat), `run.ts` (runTask: JSON ayıklama + zod, yeniden deneme, kayıt), `quota.ts` (kredi, haftalık tavan), `usage.ts` (aiUsage) |
| `worker/test/` | `harness.mjs` + `*.emulator.mjs`: Worker'ı doğrudan çağıran uçtan uca testler (Auth + Firestore emulator) |
| `worker/scripts/` | `dev-server.mjs` (yerel API :8787), `seed-emulator.mjs`, `set-admin.mjs` · `worker/wrangler.toml` yayın ayarı |
| `docs/` | Belgeler (PLAN.md). Artık yayınlanmaz |
| `data/geo/`, `lib/geo.py`, `lib/dedupe.py`, `tools/build_geo.py` | GeoNames konum çözümü ve tekrar ayıklama (Faz 3'te functions'a taşınacak) |
| `run.py`, `track.py`, `scrapers/`, `lib/` | Eski Python hattı (kişisel Telegram bildirimleri) |
| `legacy/site/`, `legacy/tests/` | Eski statik site (arşiv; CV kontrolü `cv-check.js` Faz 5'te taşınacak) |
| `firebase.json`, `.firebaserc`, `firestore.rules` | Hosting, emulator ve kurallar (istemci yazmaz, yalnızca kendi verisini okur) |

## Firestore şeması
Bugün (eski hat): `offers`, `matches`, `allowed`, `telegram_links`, `trackers/{email}/applications|documents`.
Intern (istemci yalnızca okur, her şeyi Worker yazar):
- `users/{uid}`: email, schoolId, student{studentNo, unit, deptCode, department, entryYear, classYear, source, confirmed},
  credits{jobs, coverLetters, ats}, referral{inviterUid, code, successful}, myInviteCode, abuse{strikes, suspendedUntil, banned}, consents[]
- `invites/{code}`: ownerUid|null(admin), usesLeft, used, allowNonSchool, disabled, expiresAt · `referrals/{davetEdilenUid}`
- `schools/{id}.overrides`, `codeCorrections/{okul_kod}`, `rateLimits/{özne_anahtar}`, `events`, `feedback`, `config/access`
- Claim'ler: `member` (join'de), `admin` (set-admin betiği). `users/{uid}/private/{cv|transcript|studentCert}` (asistana yüklenen PDF, base64, ≤4 MB; 900 KB üstü `{tür}_p1…` parçalarına bölünür; özeti `assistant.docs`), `aiUsage` (her AI çağrısı), `googleTokens/{uid}` (Gmail yenileme token'ı, yalnızca sunucu), `googleStates/{state}` (10 dk'lık OAuth state), `users/{uid}/usageWeeks/{ISO hafta}`, `deletedAccounts/{e-posta özeti}`. `jobIndex/meta` + `jobIndex/c<n>` (ilan listesi; gece `lib/job_index.py` eski `offers`'tan yazar, aynı iş tek kayıt). `jobDetails/{ilan}` (nitelikler, tarih, süre, dil: `lib/job_enrich.py` sayfayı okur, Worker `POST /internal/parseListing` ayrıştırır, `JOB_PARSE_KEY` ile). `matches/{url özeti}` (eski hattın kurucu CV uyum puanı; yalnızca admin okur). Sonraki: `companies`, `sources`.

## Komutlar
```bash
npm --prefix web ci && npm --prefix worker ci
sh scripts/dev-emulators.sh          # Auth+Firestore emulator, deneme verisi (kod DENEME26), yerel API :8787 — Java 21
npm --prefix web run dev             # http://localhost:5173, emulator'a ve yerel API'ye bağlanır; canlıya dokunmaz
npm --prefix web test && npm --prefix web run build
npm --prefix worker run build && npm --prefix worker test
firebase emulators:exec --project demo-intern --only auth,firestore "node --test --test-timeout=60000 worker/test/*.emulator.mjs"
python3 -m unittest lib.job_index_test lib.job_enrich_test   # ilan dizini, tekrar ayıklama, ilan ayrıntıları
node --test legacy/tests/*.test.js    # eski site testleri (Node 22 klasör adı almaz)
```
CI (`.github/workflows/ci.yml`) yalnızca test ve derleme yapar. **Deploy (`firebase deploy`, `wrangler deploy`), push ve canlı
veriye yazma yalnızca kullanıcının açık onayıyla.**

## Kurallar
- Yanıtlar, commit mesajları, kod yorumları Türkçe. Commit kısa, emir kipinde. Yorumlar *nedeni* anlatır ("Eskiden …, artık …").
- Gizli anahtar asla koda, git'e, sohbete girmez. Sunucu sırları Cloudflare Secrets'ta (`npx wrangler secret put …`).
- Yerelde her şey emulator'da (`demo-intern`); gerçek projeye yalnızca deploy ile gidilir.
- Arayüz metinleri yalnızca `locales/*.json`'da; iki dilde aynı anahtarlar (testi var).
- AI çağrısı yalnızca Worker'dan; her çağrı `aiUsage`'e loglanır; AI'a yalnızca CV, kişinin kendi yüklediği transkript ve öğrenci belgesi PDF'i ve ön yazı/motivasyon metni gider (kullanıcı kararı 2026-12-06; kimlik no, doğum tarihi, adres özete alınmaz). Bu liste değişirse gizlilik metni ve `CONSENT_VERSION` birlikte değişir.
- Google'dan (Gmail) yalnızca `gmail.compose` izni; token `googleTokens/{uid}`'de, istemciye kapalı. Google verisi AI'a gitmez (Limited Use).
- Kredi/kota ve ilan detayı sunucuda; istemciye güvenilmez.
- Kazımayı yasaklayan kaynaklar kullanılmaz; robots.txt'e uyulur (bkz. PLAN.md Kaynak raporu).
- Disk dolu olabilir (Mac ~7 GB boş): büyük indirmelerden önce `df -h /`.
- Kod işi `claude/` dalında; `main`'e birleştirme ve push kullanıcının kararı.

## Mevcut durum (2026-11-14)
- Dal `claude/intern-beta`: Faz 0, 1, 2 bitti ve sunucu Cloudflare Worker'a taşındı. Sıradaki: Faz 3 (global ilan toplama; zamanlama GitHub Actions ya da Worker Cron). Worker yayında: https://intern-api.internship-app.workers.dev (site ve Firestore kuralları henüz yayınlanmadı; canlı site hâlâ eski pano).
- Ödeme/Pro kodu bu dalda yok; `claude/cv-kontrolu` dalında saklı.
