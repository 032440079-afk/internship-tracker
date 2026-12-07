"""
Eski hattin ilanlarini (offers) yeni Intern uygulamasinin ilan dizinine (jobIndex) cevirir.

Eskiden yeni uygulama ilanlari tek tek `jobs` belgelerinden okuyordu; binlerce ilanda her liste acilisi binlerce
Firestore okumasi demekti (ucretsiz kota gunde 50 bin). Artik ilanlar birkac parca halinde yazilir:
  jobIndex/meta  -> {chunks, total, generatedAt}
  jobIndex/c0..  -> {items: [ilan ozeti, ...]}
Liste 1 + parca sayisi kadar okumayla acilir.

Ayni is iki kez listelenmez: ilanlar lib/dedupe.py ile gruplanir (once ATS is kimligi, sonra sirket + baslik) ve her
grup TEK ozet olur; farkli sehirleri ve baglantilari ozetin icinde durur. Ozetin kimligi grup anahtarindan uretilir,
yani ayni is her gece ayni kimlikle yazilir; basvuru kayitlari ve ekrandaki secimler bozulmaz.

Kullanim: gece run.py sonunda generate() cagirir. Elle: python -m lib.job_index [--out dosya.json] (yazmadan JSON)
"""
from __future__ import annotations

import argparse
import json
from datetime import datetime, timedelta, timezone

from lib import dedupe, geo
from lib.filters import fix_mojibake

# Firestore belgesi en fazla 1 MiB; ozet basina ~400 bayt, guvenli pay birakiliyor
CHUNK_BYTES = 700_000
# Ayni ilan farkli kaynaktan geldiyse ana baglanti olarak sirketin kendi sitesi tercih edilir
_AGGREGATORS = {"arbeitsagentur", "arbeitnow", "stageplaza", "erasmus_careers"}


def _iso(v) -> str:
    if isinstance(v, datetime):
        return v.astimezone(timezone.utc).isoformat()
    return str(v or "")


def _mode(loc: dict, text: str) -> str | None:
    if loc.get("remote") in ("remote", "hybrid"):
        return loc["remote"]
    return "onsite" if text.strip() else None


def _place(o: dict) -> dict:
    return geo.resolve(fix_mojibake(o.get("location", "")), (o.get("country") or "").upper())


def summarize(group: list[dict]) -> dict:
    """Bir gruptaki (ayni is) ilanlardan tek ozet. group: offers belgeleri, her biri 'id' ve 'stale' alanli."""
    # Ana kayit: once sirket sitesi, sonra en yeni
    ordered = sorted(group, key=lambda o: _iso(o.get("scrapedAt")), reverse=True)
    main = next((o for o in ordered if o.get("source") not in _AGGREGATORS), ordered[0])
    places = [(o, _place(o)) for o in ordered]
    loc = next((p for o, p in places if o is main), {})
    cities, links = [], []
    for o, p in places:
        city = p.get("city") or fix_mojibake(o.get("location", "")) or None
        if city and city not in cities:
            cities.append(city)
        if o.get("url") and all(dedupe.job_key(o["url"]) != dedupe.job_key(l["url"]) for l in links):
            links.append({"url": o["url"], "source": o.get("source", ""), "city": city})
    posted = sorted(o["postedDate"] for o in group if o.get("postedDate"))
    found = sorted(_iso(o.get("scrapedAt")) for o in group if o.get("scrapedAt"))
    out = {
        # group_offers grubu ilk ilaninin anahtariyla kurar; kimlik de o (ana kayit degisse bile ayni kalir)
        "id": dedupe.group_key(group[0]).replace(":", "_"),
        "title": fix_mojibake(main.get("title", "")),
        "company": fix_mojibake(main.get("company", "")),
        "city": loc.get("city") or (cities[0] if cities else None),
        "country": None if loc.get("country") else (main.get("country") or None),
        "countryCode": loc.get("country") or None,
        "workMode": _mode(loc, main.get("location", "")),
        "postedAt": posted[0] if posted else None,
        "postedApprox": bool(posted and main.get("postedApprox")),
        "foundAt": found[0] if found else "",
        "source": main.get("source") or None,
        "url": main.get("url") or None,
        # Hepsi kaynakta uzun suredir yoksa ilan kapanmis olabilir (eski panodaki "stale")
        "stale": all(o.get("stale") for o in group),
    }
    if len(cities) > 1:
        out["cities"] = cities
    if len(links) > 1:
        out["links"] = links
    return out


def build(offers: list[dict]) -> list[dict]:
    """Gorunur ilanlari gruplar, her grup icin bir ozet; en yeni bulunan basta. Kimlikler benzersizdir."""
    jobs, seen = [], set()
    # En eski ilan grubu kurar: yeni gelen bir kopya grubun anahtarini (ve ozetin kimligini) degistirmez
    offers = sorted(offers, key=lambda o: (_iso(o.get("scrapedAt")), o.get("id", "")))
    for group in dedupe.group_offers(offers):
        s = summarize(group)
        if s["id"] in seen:  # farkli is kimligi, ayni sirket+baslik: ilk grup kalir
            continue
        seen.add(s["id"])
        jobs.append(s)
    jobs.sort(key=lambda j: j["foundAt"], reverse=True)
    return jobs


def chunk(jobs: list[dict], limit: int = CHUNK_BYTES) -> list[list[dict]]:
    """Ozetleri bayt sinirini asmayan parcalara boler."""
    parts, cur, size = [], [], 0
    for j in jobs:
        n = len(json.dumps(j, ensure_ascii=False).encode()) + 16
        if cur and size + n > limit:
            parts.append(cur)
            cur, size = [], 0
        cur.append(j)
        size += n
    if cur:
        parts.append(cur)
    return parts


def _load_offers() -> list[dict]:
    from lib import export_html, store  # Firestore yalnizca burada gerekir
    store._init()
    stale_before = datetime.now(timezone.utc) - timedelta(days=export_html.STALE_DAYS)
    out = []
    for doc in store._db.collection("offers").stream():
        d = doc.to_dict()
        if not d.get("url") or not export_html.is_visible(d):
            continue
        d["id"] = doc.id
        d["stale"] = export_html.is_stale(d, stale_before)
        out.append(d)
    return out


def write(jobs: list[dict]):
    """Dizini Firestore'a yazar: once parcalar, en son meta (okuyan yarim dizin gormesin); fazla eski parcalar silinir."""
    from lib import store
    store._init()
    col = store._db.collection("jobIndex")
    parts = chunk(jobs)
    generated = datetime.now(timezone.utc).isoformat()
    for i, items in enumerate(parts):
        col.document(f"c{i}").set({"items": items, "generatedAt": generated})
    old = col.document("meta").get()
    old_chunks = (old.to_dict() or {}).get("chunks", 0) if old.exists else 0
    col.document("meta").set({"chunks": len(parts), "total": len(jobs), "generatedAt": generated})
    for i in range(len(parts), old_chunks):
        col.document(f"c{i}").delete()


def generate():
    from lib import job_enrich
    jobs = build(_load_offers())
    # Ilan ayrintilari (nitelikler, tarih, sure, dil): once eksikler islenir, sonra hepsi ozetlere eklenir.
    # Bir hata dizinin yazilmasini engellemez; ayrintisiz liste yine yazilir.
    try:
        job_enrich.enrich(jobs)
    except Exception as e:
        print(f"[job_enrich] HATA {type(e).__name__}: {e}")
    try:
        print(f"[job_enrich] {job_enrich.attach(jobs)} ilanda ayrinti var")
    except Exception as e:
        # Eskiden ayrintilar okunamazsa (or. Firestore gunluk okuma kotasi doldu) dizin ayrintisiz yazilirdi ve sitedeki
        # nitelikler bir gece kaybolurdu. Artik eski dizin oldugu gibi kalir.
        print(f"[job_enrich] ekleme HATA {type(e).__name__}: {e}; dizin bu gece yazilmadi")
        return
    # Kapandigi kesin ilanlar (sayfa 404/410 ya da "suresi doldu" diyor) listede gosterilmez
    closed = sum(1 for j in jobs if j.get("closed"))
    jobs = [j for j in jobs if not j.get("closed")]
    print(f"[job_index] {closed} kapanmis ilan dizinden cikarildi")
    write(jobs)
    groups_saved = sum(len(j.get("links", [])) - 1 for j in jobs if j.get("links"))
    print(f"[job_index] {len(jobs)} ilan dizine yazildi ({groups_saved} tekrar baglanti tek ilanda toplandi)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", help="Firestore'a yazmadan ozetleri bu JSON dosyasina yaz")
    args = ap.parse_args()
    if args.out:
        js = build(_load_offers())
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(js, f, ensure_ascii=False, indent=1)
        print(f"{len(js)} ilan -> {args.out}")
    else:
        generate()
