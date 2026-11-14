"""
Ana pipeline. Her scraper modülünün `scrape() -> list[dict]` fonksiyonunu
çağırır, alakalı olanları filtreler, yeni olanları Firestore'a kaydeder
ve Telegram bildirimi atar.

Her offer dict'i şu alanları içermeli:
  title, company, location, country, source, url, description (opsiyonel), postedDate (opsiyonel)

Çalıştırma:
  python run.py                 -> tüm scraper'ları çalıştırır
  python run.py --dry-run       -> Firestore'a yazmadan / bildirim atmadan sadece sonuçları yazdırır
  python run.py --source stageplaza  -> sadece belirtilen kaynağı çalıştırır
"""
import argparse
from datetime import datetime
import importlib
import traceback

from lib import store, notify, export_html, ai_filter, application, config, eligibility, tracking, documents
from lib.filters import is_relevant, is_europe_location, fix_mojibake
from lib.job_details import JobPageReader

# Aktif scraper modülleri. Her biri scrapers/ altında, scrape() fonksiyonu içerir.
SCRAPER_MODULES = [
    # "scrapers.erasmus_careers",  # Cloudflare IP bloğu — GitHub Actions datacenter IP'si engelliyor
    # "scrapers.stageplaza",  # Kapalı (2026-11-14): ilan panosu kaziması; koşullar izin vermiyor
    "scrapers.company_continental",
    "scrapers.company_nim_fallback",
    # "scrapers.company_successfactors",  # Kapalı (2026-11-14): robots.txt arama sorgularını (?q=) yasaklıyor; sitemap'e geçince açılacak
    "scrapers.company_workday",
    # "scrapers.company_smartrecruiters",  # Kapalı (2026-11-14): api.smartrecruiters.com/robots.txt yalnızca LinkedInBot'a izin veriyor
    "scrapers.company_greenhouse",
    "scrapers.arbeitnow",
    "scrapers.company_amazon",
    # "scrapers.arbeitsagentur",  # Kapalı (2026-11-14): BA kullanım koşulları bot ve izinsiz arayüzü yasaklıyor
    # "scrapers.company_zf",
    # "scrapers.company_festo",
]


def _read_job_text(reader: JobPageReader, url: str) -> str:
    try:
        return reader.read(url)
    except Exception as e:
        print(f"    [SAYFA-HATA] {type(e).__name__}")
        return ""


def _cv_targets() -> list[tuple[int, list[str]]]:
    """[(profil, sohbetler)]: her kisinin CV'si /bagla ile kendi e-postasina baglanan Telegram sohbetlerine gider.
    Kaan'in (profil 0) bagli sohbeti yoksa eskisi gibi TELEGRAM_CV_CHAT_IDS'e (baska birine baglananlar haric)."""
    try:
        allowed = tracking._allowed_chats()
        links = {c: e for c, e in store.telegram_links().items() if c in allowed}
    except Exception as e:
        print(f"[CV] Telegram bağlantıları okunamadı, CV üretimi kapalı: {type(e).__name__}")
        return []
    targets = []
    for profile in application.profiles():
        email = config.ALLOWED_EMAILS[profile] if profile < len(config.ALLOWED_EMAILS) else None
        chats = [c for c, e in links.items() if email and e == email]
        if not chats and profile == 0:
            chats = [str(c) for c in config.TELEGRAM_CV_CHAT_IDS if links.get(str(c), email) == email]
        if chats:
            targets.append((profile, chats))
        else:
            print(f"[CV] {profile + 1}. kişinin Telegram sohbeti bağlı değil (/bagla); onun CV'leri üretilmeyecek.")
    return targets


def _non_europe_but_relevant(offer: dict, source_key: str) -> bool:
    """Sadece konumu yuzunden elenen SuccessFactors ilani mi (konum alani 2026-10'dan once bos kaydediliyordu)."""
    return (source_key == "company_successfactors" and bool(offer.get("location"))
            and not is_europe_location(offer["location"])
            and is_relevant(offer.get("title", ""), offer.get("description", ""), "")[0])


def _send_application(offer: dict, job_text: str, targets: list[tuple[int, list[str]]], telegram: bool = True):
    """Ilana gore her kisi icin kendi CV'sinden CV + on yazi uretip kendi sohbetine gonderir (telegram=False: sadece
    panoya yukler; eski ilanlarin belgeleri icin). Icerik loglanmaz (Actions loglari herkese acik)."""
    for profile, chats in targets:
        try:
            files = application.build_application(offer, job_text, profile)
            paths = [files["cv"]] + ([files["cover_letter"]] if files["cover_letter"] else [])
            if telegram:
                notify.send_application_files(offer, paths, files["match"], chats)
            if files["match"]:
                store.save_match(store.url_hash(offer["url"]), files["match"], profile)
            stored = _store_documents(offer, files, profile)
            score = f"%{files['match']['score']}" if files["match"] else "-"
            print(f"    [CV {profile + 1}] {files['changes']} bölüm uyarlandı, uygunluk: {score},"
                  f" ön yazı: {'var' if files['cover_letter'] else 'yok'} (çıkarılan cümle: {files['letter_sentences_removed']},"
                  f" ilan metni: {len(job_text)} karakter){stored}")
        except Exception as e:
            print(f"    [CV-HATA {profile + 1}] {type(e).__name__}")


def _backfill_documents(targets: list[tuple[int, list[str]]]):
    """Panoda acik olup Supabase'te belgesi olmayan eski ilanlar icin CV / on yazi uretir ve sadece panoya yukler
    (Telegram'a tekrar gonderilmez). En yeni ilandan baslar, her calismada en fazla BACKFILL_PER_RUN ilan."""
    if not documents.enabled() or not targets or config.BACKFILL_PER_RUN <= 0:
        return
    try:
        have = {p: store.document_ids(config.ALLOWED_EMAILS[p]) for p, _ in targets if p < len(config.ALLOWED_EMAILS)}
        offers = [(i, d) for i, d in store.all_offers() if d.get("url") and export_html.is_visible(d)
                  and not export_html.is_stale(d)]
    except Exception as e:
        print(f"[HATA] eski ilan belgeleri hazirlanamadi: {type(e).__name__}")
        return
    day = lambda d: d.get("postedDate") or (d["scrapedAt"].date().isoformat() if d.get("scrapedAt") else "")
    offers.sort(key=lambda x: day(x[1]), reverse=True)
    todo = []
    for doc_id, d in offers:
        missing = [(p, chats) for p, chats in targets if p in have and doc_id not in have[p]]
        if missing:
            todo.append((d, missing))
    left = len(todo) - min(len(todo), config.BACKFILL_PER_RUN)
    todo = todo[:config.BACKFILL_PER_RUN]
    if not todo:
        return
    print(f"\n=== eski ilanlarin belgeleri: {len(todo)} ilan (sonraki calismalara {left} ilan kaldi) ===")
    with JobPageReader() as reader:
        for d, missing in todo:
            offer = {k: d.get(k, "") for k in ("title", "company", "location", "url")}
            print(f"  [BELGE] {offer['title']} — {offer['company']}")
            _send_application(offer, _read_job_text(reader, offer["url"]), missing, telegram=False)


def _store_documents(offer: dict, files: dict, profile: int) -> str:
    """PDF'leri Supabase'e yukleyip panodaki indirme linklerini kisinin Firestore kaydina yazar; log eki dondurur."""
    email = config.ALLOWED_EMAILS[profile] if profile < len(config.ALLOWED_EMAILS) else None
    if not documents.enabled() or not email:
        return ""
    try:
        doc_id = store.url_hash(offer["url"])
        store.save_documents(email, doc_id, documents.upload_application(profile, doc_id, files["cv"], files["cover_letter"]))
        return ", panoya yüklendi"
    except Exception as e:  # mesaj sadece kendi hatalarimizda yazilir (requests hatalari URL / dosya adi icerebilir)
        detail = f": {str(e)[:60]}" if isinstance(e, RuntimeError) else ""
        return f", panoya yüklenemedi ({type(e).__name__}{detail})"


def run(dry_run: bool = False, only_source: str | None = None):
    total_found = 0
    total_new = 0
    ineligible = []
    notified_titles = set()
    applications_made = 0
    reader = None
    if not dry_run:
        # Saatlik takip isi gecikirse diye: bekleyen "Basvurdum / Gorusme ..." buton basmalarini burada da isle
        try:
            tracking.sync_allowed()
            notify._run(tracking.process_updates())
        except Exception as e:
            print(f"[tracking] islenemedi: {type(e).__name__}")
    cv_targets = _cv_targets() if not dry_run else []
    make_applications = bool(cv_targets)
    if not dry_run and not application.profiles():
        print("[CV] Ana CV veya NVIDIA_API_KEY yok; CV/ön yazı üretimi kapalı.")

    # Telegram'dan "/geri <link>" ile geri alinan (yanlislikla sinif sartiyla elenmis) ilanlarin CV'leri
    if make_applications and not only_source:
        pending = store.offers_cv_pending()
        if pending:
            print(f"\n=== geri alinan ilanlar ({len(pending)}) ===")
            with JobPageReader() as pending_reader:
                for doc_id, offer in pending[:config.MAX_APPLICATIONS_PER_RUN]:
                    _send_application(offer, _read_job_text(pending_reader, offer["url"]), cv_targets)
                    store.clear_cv_pending(doc_id)
                    applications_made += 1

    for module_name in SCRAPER_MODULES:
        source_key = module_name.split(".")[-1]
        if only_source and only_source != source_key:
            continue

        print(f"\n=== {source_key} ===")
        try:
            mod = importlib.import_module(module_name)
            offers = mod.scrape()
        except Exception:
            print(f"[HATA] {source_key} scrape edilemedi:")
            traceback.print_exc()
            continue

        dated = sum(1 for o in offers if o.get("postedDate"))
        print(f"{len(offers)} ilan bulundu (filtre öncesi), {dated} tanesinde yayın tarihi var")
        total_found += len(offers)

        candidates = []
        seen_urls = set()
        dates_filled = locations_filled = 0
        seen_existing = []
        for offer in offers:
            for field in ("title", "company", "location"):
                offer[field] = fix_mojibake(offer.get(field, ""))
            relevant, matches = is_relevant(
                offer.get("title", ""), offer.get("description", ""), offer.get("location", "")
            )
            if not relevant and not dry_run and _non_europe_but_relevant(offer, source_key):
                # SuccessFactors konumu eskiden kaydedilmiyordu: Avrupa disi oldugu yeni anlasilan kayitli ilana konumu
                # yaz ki panodan elensin
                existing = store.existing_offer(offer["url"])
                if existing is not None and not existing.get("location"):
                    store.fill_missing(offer["url"], {"location": offer["location"]})
                    locations_filled += 1
            if not relevant or offer["url"] in seen_urls:
                continue
            seen_urls.add(offer["url"])
            offer["matched_keywords"] = matches
            offer["source"] = source_key
            if not dry_run:
                existing = store.existing_offer(offer["url"])
                if existing is not None:  # zaten kayıtlı, atla
                    seen_existing.append(offer["url"])
                    # Kaynak sonradan veri vermeye basladiysa (yayin tarihi, konum) eski kayda yaz: sitede gorunsun,
                    # Avrupa disi konumlar panodan elensin
                    missing = {}
                    if offer.get("postedDate") and not existing.get("postedDate"):
                        missing.update(postedDate=offer["postedDate"], postedApprox=bool(offer.get("postedApprox")))
                        dates_filled += 1
                    if offer.get("location") and not existing.get("location"):
                        missing["location"] = offer["location"]
                        locations_filled += 1
                    if missing:
                        store.fill_missing(offer["url"], missing)
                    continue
            candidates.append(offer)
        if dates_filled or locations_filled:
            print(f"Kayıtlı ilanlara eklenen: {dates_filled} yayın tarihi, {locations_filled} konum")
        if seen_existing:
            try:
                store.mark_seen(seen_existing)
            except Exception as e:
                print(f"[HATA] lastSeen guncellenemedi: {type(e).__name__}")

        # Anahtar kelime filtresinden geçen yeni ilanları yapay zekâyla ikinci kez ele
        for offer in ai_filter.filter_offers(candidates):
            if dry_run:
                total_new += 1
                print(f"  [YENİ-DRY] {offer['title']} — {offer.get('company')} — {offer['url']}")
                continue
            # Ayni sirketin ayni baslikli ilani (ornegin farkli sehirler) bir kez bildirilir; digerleri sadece kaydedilir
            title_key = (offer["title"].strip().lower(), (offer.get("company") or "").strip().lower())
            if title_key in notified_titles:
                store.save_offer(offer)
                print(f"  [TEKRAR] {offer['title']} — {offer.get('company')} — {offer.get('location')}")
                continue
            notified_titles.add(title_key)
            # Ilan metni: sinif / donem sarti kontrolu ve CV uyarlamasi icin
            job_text = ""
            if config.NVIDIA_API_KEY:
                if reader is None:
                    reader = JobPageReader().__enter__()
                job_text = _read_job_text(reader, offer["url"])
            offer["eligible"], reason, evidence = eligibility.check(offer, job_text)
            store.save_offer(offer)  # uygun olmasa da kaydedilir ki her gun yeniden kontrol edilmesin
            if not offer["eligible"]:
                ineligible.append((offer, reason, evidence))
                print(f"  [SINIF-ŞARTI] {offer['title']} — {offer.get('company')} — {reason}")
                continue
            total_new += 1
            notify.notify_new_offer(offer)
            print(f"  [YENİ] {offer['title']} — {offer.get('company')}")
            if make_applications and applications_made < config.MAX_APPLICATIONS_PER_RUN:
                _send_application(offer, job_text, cv_targets)
                applications_made += 1

        # Tarayiciyi kaynak bitince kapat: sonraki scraper'lar kendi Playwright'larini acabilsin
        if reader is not None:
            reader.__exit__(None, None, None)
            reader = None

    print(f"\nToplam bulunan: {total_found} | Alakalı + yeni: {total_new} | Sınıf şartıyla elenen: {len(ineligible)}"
          f" | CV üretilen: {applications_made}")

    if ineligible:
        notify.send_ineligible_summary(ineligible)

    if make_applications and not only_source:
        _backfill_documents(cv_targets)

    if not dry_run and datetime.now().weekday() == 0:  # pazartesi: herkese kendi haftalik basvuru ozeti
        try:
            notify._run(tracking.send_weekly_summaries())
        except Exception as e:
            print(f"[tracking] ozet gonderilemedi: {type(e).__name__}")

    if not dry_run:
        try:
            export_html.generate()
        except Exception as e:
            print(f"[HATA] export_html basarisiz: {e}")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="Firestore/Telegram olmadan test et")
    parser.add_argument("--source", type=str, default=None, help="Sadece tek kaynağı çalıştır")
    args = parser.parse_args()

    run(dry_run=args.dry_run, only_source=args.source)
