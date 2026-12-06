"""
Firestore katmanı: yeni ilanları kaydeder, daha önce görülenleri (URL hash'ine göre)
atlar. offers/{urlHash} şemasını kullanır (README'de tarif edilen şema).
"""
import hashlib
import json
from datetime import datetime, timezone

import firebase_admin
from firebase_admin import credentials, firestore

from lib import config

_app = None
_db = None


def _init():
    global _app, _db
    if _app is not None:
        return
    if not config.FIREBASE_SERVICE_ACCOUNT_JSON:
        raise RuntimeError(
            "FIREBASE_SERVICE_ACCOUNT_JSON ortam değişkeni boş. "
            "Firebase servis hesabı JSON'unu env variable olarak eklemen lazım."
        )
    cred_dict = json.loads(config.FIREBASE_SERVICE_ACCOUNT_JSON)
    cred = credentials.Certificate(cred_dict)
    _app = firebase_admin.initialize_app(cred)
    _db = firestore.client()


def url_hash(url: str) -> str:
    return hashlib.sha256(url.strip().encode("utf-8")).hexdigest()[:24]


def existing_offer(url: str) -> dict | None:
    """Ilan daha once kaydedildiyse kaydini, kaydedilmediyse None dondurur."""
    _init()
    doc = _db.collection("offers").document(url_hash(url)).get()
    return doc.to_dict() if doc.exists else None


def mark_seen(urls: list[str]):
    """Kaynakta bu calismada tekrar gorulen kayitli ilanlarin lastSeen zamanini gunceller (kapanan ilanlari ayirmak icin)."""
    _init()
    now = datetime.now(timezone.utc)
    col = _db.collection("offers")
    for start in range(0, len(urls), 400):  # Firestore toplu yazma siniri 500
        batch = _db.batch()
        for url in urls[start:start + 400]:
            batch.update(col.document(url_hash(url)), {"lastSeen": now})
        batch.commit()


def fill_missing(url: str, fields: dict):
    """Kayitli ilanda bos kalmis alanlari (yayin tarihi, konum) sonradan yazar."""
    _init()
    _db.collection("offers").document(url_hash(url)).update(fields)


def save_offer(offer: dict):
    """
    offer sözlüğü şu alanları içermeli:
    title, company, location, country, source, url
    """
    _init()
    doc_id = url_hash(offer["url"])
    now = datetime.now(timezone.utc)
    data = {
        "title": offer.get("title", ""),
        "company": offer.get("company", ""),
        "location": offer.get("location", ""),
        "country": offer.get("country", ""),
        "source": offer.get("source", ""),
        "url": offer["url"],
        "postedDate": offer.get("postedDate"),        # "YYYY-MM-DD" (kaynak veriyorsa)
        "postedApprox": offer.get("postedApprox", False),  # True: "30+ gun once" gibi yaklasik
        "scrapedAt": now,
        "keywords": offer.get("matched_keywords", []),
        "eligible": offer.get("eligible", True),  # sinif / donem sarti (lib/eligibility.py)
        "status": "new",
        "notes": "",
        "addedBy": "system",
    }
    _db.collection("offers").document(doc_id).set(data)
    return doc_id


# ---------- basvuru takibi (lib/tracking.py, web paneli) ----------
# Her kisinin durumlari ayri: trackers/{email}/applications/{ilan_id}
# Erisim listesi: allowed/{email} (ALLOWED_EMAILS secret'indan; ilk e-posta Kaan = owner, profile = listedeki sira)
# Telegram sohbeti -> e-posta eslemesi: telegram_links/{chat_id} (/bagla komutuyla)
# Uygunluk skorlari: matches/{ilan_id}; Kaan'inki dogrudan alanlarda, 2. kisininki "p1" alaninda
# Firestore kurallari (firestore.rules) bu koleksiyonlari sadece izinli hesaplara acar.

def sync_allowed(emails: list[str]):
    """ALLOWED_EMAILS listesini allowed koleksiyonuna yazar; listede olmayanlari siler."""
    _init()
    wanted = [e.strip().lower() for e in emails if e.strip()]
    col = _db.collection("allowed")
    for i, email in enumerate(wanted):
        col.document(email).set({"owner": i == 0, "profile": i})
    for doc in col.stream():
        if doc.id not in wanted:
            doc.reference.delete()


def allowed_emails() -> list[str]:
    _init()
    return [d.id for d in _db.collection("allowed").stream()]


def link_telegram(chat_id: str, email: str):
    _init()
    _db.collection("telegram_links").document(str(chat_id)).set({"email": email.lower()})


def telegram_links() -> dict[str, str]:
    """{chat_id: email}"""
    _init()
    return {d.id: d.to_dict().get("email", "") for d in _db.collection("telegram_links").stream()}


def set_application_status(email: str, doc_id: str, status: str) -> dict | None:
    """Kisinin ilan durumunu yazar; ilan yoksa None, varsa ilan bilgisini dondurur."""
    _init()
    offer = _db.collection("offers").document(doc_id).get()
    if not offer.exists:
        return None
    data = offer.to_dict()
    now = datetime.now(timezone.utc)
    _db.collection("trackers").document(email).collection("applications").document(doc_id).set({
        "status": status,
        "updatedAt": now,
        "title": data.get("title", ""),
        "company": data.get("company", ""),
        "history": firestore.ArrayUnion([{"status": status, "at": now}]),
    }, merge=True)
    return data


def applications(email: str) -> list[dict]:
    _init()
    return [d.to_dict() for d in _db.collection("trackers").document(email).collection("applications").stream()]


def document_ids(email: str) -> set[str]:
    """Kisinin belge linki olan ilanlari."""
    _init()
    return {d.id for d in _db.collection("trackers").document(email).collection("documents").stream()}


def all_offers() -> list[tuple[str, dict]]:
    """Tum kayitli ilanlar (en yeni bulunan once)."""
    _init()
    return [(d.id, d.to_dict()) for d in _db.collection("offers").order_by("scrapedAt", direction="DESCENDING").stream()]


def save_documents(email: str, doc_id: str, links: dict):
    """Kisinin bu ilan icin uretilen CV / on yazi indirme linkleri (Supabase). Sadece o kisi okuyabilir (firestore.rules)."""
    _init()
    _db.collection("trackers").document(email).collection("documents").document(doc_id).set(links)


# Kurucunun puanlarinin tek belgelik ozeti: matches/_index.items.{ilan_id}. Eskiden site (admin) her ilan sayfasi
# acilisinda butun matches koleksiyonunu okurdu (~1300 okuma); Spark'in gunluk 50 bin okuma kotasi bir gunde doldu.
# Artik tek okuma. Belge 1 MB sinirina ~3000 ilanda yaklasir.
MATCH_INDEX = "_index"
MATCH_FIELDS = ("score", "met", "total", "missing", "missingEn")


def _match_summary(match: dict) -> dict:
    return {k: match[k] for k in MATCH_FIELDS if k in match}


def save_match(doc_id: str, match: dict, profile: int = 0):
    _init()
    col = _db.collection("matches")
    col.document(doc_id).set(match if profile == 0 else {f"p{profile}": match}, merge=True)
    if profile == 0:
        col.document(MATCH_INDEX).set({"items": {doc_id: _match_summary(match)}}, merge=True)


def rebuild_match_index() -> int:
    """matches/_index'i butun kayitlardan bastan yazar (ilk kurulum ya da elle duzeltme sonrasi). Kayit sayisini dondurur."""
    _init()
    col = _db.collection("matches")
    items = {d.id: _match_summary(d.to_dict()) for d in col.stream() if d.id != MATCH_INDEX}
    items = {k: v for k, v in items.items() if "score" in v}
    col.document(MATCH_INDEX).set({"items": items})
    return len(items)


def restore_offer(doc_id: str) -> dict | None:
    """Yanlislikla sinif sartiyla elenmis ilani geri alir: panoda gorunur ve bir sonraki calismada CV'si uretilir."""
    _init()
    ref = _db.collection("offers").document(doc_id)
    doc = ref.get()
    if not doc.exists:
        return None
    ref.update({"eligible": True, "cvPending": True})
    return doc.to_dict()


def offers_cv_pending() -> list[tuple[str, dict]]:
    _init()
    return [(d.id, d.to_dict()) for d in _db.collection("offers").where("cvPending", "==", True).stream()]


def clear_cv_pending(doc_id: str):
    _init()
    _db.collection("offers").document(doc_id).update({"cvPending": False})


if __name__ == "__main__":
    # Elle: python -m lib.store  -> matches/_index ozetini bastan yazar
    print(f"matches/_index: {rebuild_match_index()} kayit")
