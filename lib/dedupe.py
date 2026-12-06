"""
Tekrar ayiklama: ayni isi tek kayitta toplar.

Eskiden iki ilan yalnizca adresleri birebir ayniysa ayni sayiliyordu (store.url_hash). Panodaki 1.248 ilanin %17'si
ayni sirketin ayni baslikli ilaniydi: ayni is farkli kaynaktan (Arbeitsagentur + sirket sitesi), izleme parametresi
eklenmis adresle ya da her sehir icin ayri ilan olarak geliyordu. Artik:

  1. canonical_url / job_key: izleme parametreleri atilir, ATS'nin kendi is kimligi cikarilir.
  2. group_key: normalize sirket + normalize baslik. Ayni anahtarli ilanlar tek kart olur; sehirleri ve
     baglantilari kartta listelenir (cok sehirli ilan sehir basina ayri kart degil).
"""
from __future__ import annotations

import hashlib
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from lib.geo import norm

# Ayni isi degistirmeyen, yalnizca nereden tiklandigini izleyen parametreler
_TRACKING = re.compile(
    r"^(utm_.*|gh_src|gh_jid_src|source|src|ref|refid|referrer|trk|trkid|lever-source.*|lever-origin|campaign|"
    r"mode|iis|iisn|cid|codes|jobpipeline|sourcetype|tracking.*|fbclid|gclid|msclkid|mc_[a-z]+|_hs.*|share.*|"
    r"locale|lang|language)$", re.I)


def canonical_url(url: str) -> str:
    """Kucuk harfli alan adi, izleme parametresiz, sirali sorgu, sondaki / ve # yok."""
    try:
        p = urlsplit((url or "").strip())
    except ValueError:
        return (url or "").strip()
    query = sorted((k, v) for k, v in parse_qsl(p.query, keep_blank_values=False) if not _TRACKING.match(k))
    path = re.sub(r"/+$", "", p.path) or "/"
    return urlunsplit(((p.scheme or "https").lower(), p.netloc.lower().removeprefix("www."), path, urlencode(query), ""))


# ATS'nin kendi is kimligi: ayni is farkli adres bicimleriyle gelse de ayni anahtar
_ATS_PATTERNS = [
    ("greenhouse", re.compile(r"greenhouse\.io/(?:embed/job_app\?for=)?([\w-]+)/jobs/(\d+)", re.I)),
    ("greenhouse", re.compile(r"[?&]gh_jid=(\d+)", re.I)),
    ("lever", re.compile(r"lever\.co/([\w-]+)/([0-9a-f-]{36})", re.I)),
    ("ashby", re.compile(r"ashbyhq\.com/([\w.-]+)/([0-9a-f-]{36})", re.I)),
    ("smartrecruiters", re.compile(r"smartrecruiters\.com/([\w-]+)/(\d{6,})", re.I)),
    ("workday", re.compile(r"([\w-]+)\.wd\d+\.myworkdayjobs\.com/.*?_((?:JR|R|REQ)?[-_]?\d{4,})", re.I)),
    ("arbeitsagentur", re.compile(r"arbeitsagentur\.de/jobsuche/jobdetail/([\w-]+)", re.I)),
    ("amazon", re.compile(r"amazon\.jobs/(?:[a-z]{2}/)?jobs/(\d+)", re.I)),
    ("successfactors", re.compile(r"//([\w.-]+)/job/[^?#]*?/(\d{6,})/?", re.I)),
    ("personio", re.compile(r"([\w-]+)\.jobs\.personio\.\w+/job/(\d+)", re.I)),
    ("recruitee", re.compile(r"([\w-]+)\.recruitee\.com/o/([\w-]+)", re.I)),
    ("workable", re.compile(r"apply\.workable\.com/([\w-]+)/j/([0-9A-F]+)", re.I)),
]


def job_key(url: str) -> str:
    """"ats:<saglayici>:<parcalar>" ya da kanonik adres."""
    u = url or ""
    for name, rx in _ATS_PATTERNS:
        m = rx.search(u)
        if m:
            return "ats:" + name + ":" + ":".join(g.lower() for g in m.groups())
    return canonical_url(u)


# Basliktaki cinsiyet etiketleri, yil ve ilan kodlari: ayni isin farkli yazimlarini ayni yapar
_GENDER = re.compile(
    r"\(\s*(?:[mwfdxhai]|all genders?|gn|divers)(?:\s*[/|,]\s*(?:[mwfdxhai]|divers))*\s*\)"
    r"|\b[mwfdx](?:\s*/\s*[mwfdx]){1,3}\b|\(\s*gn\s*\*?\s*\)|\*\s*in\b|:in\b|_in\b|\(in\)|\binnen\b", re.I)
_CODES = re.compile(r"\b(?:req(?:uisition)?|job|ref|id)\s*(?:id|no|nr|#)?\s*[:#]?\s*[a-z]*[-_]?\d{3,}\b|\b(?:jr|r)[-_]?\d{4,}\b", re.I)
_YEARS = re.compile(r"\b20[2-3]\d(?:\s*/\s*(?:20)?[2-3]\d)?\b")
_SEASON = re.compile(r"\b(?:summer|winter|spring|fall|autumn|sommer|fruhjahr|herbst|ws|ss|sose|wise)\b", re.I)


def title_norm(title: str) -> str:
    t = _GENDER.sub(" ", title or "")
    t = _CODES.sub(" ", t)
    t = _YEARS.sub(" ", t)
    t = norm(t)
    t = _SEASON.sub(" ", t)
    return re.sub(r"\s+", " ", t).strip()


_LEGAL = re.compile(
    r"\b(?:gmbh|mbh|ag|se|kg|kgaa|co|inc|incorporated|ltd|limited|llc|plc|bv|nv|sa|sas|sarl|spa|srl|sl|slu|ab|as|asa|oy|oyj|"
    r"aps|a s|sp z o o|s a|s r o|a g|holding|holdings|group|gruppe|corporation|corp|company|international|"
    r"deutschland|germany)\b", re.I)
# Ayni sirketin bilinen farkli adlari (kaynaklar sirketi farkli yazabiliyor)
_ALIASES = {
    "robert bosch": "bosch", "bosch rexroth": "bosch rexroth", "mercedes benz": "mercedes benz",
    "mercedes benz group": "mercedes benz", "daimler truck": "daimler truck", "bmw": "bmw", "bayerische motoren werke": "bmw",
    "volkswagen": "volkswagen", "vw": "volkswagen", "siemens": "siemens", "amazon com": "amazon",
    "amazon development center": "amazon", "amazon eu": "amazon", "zf friedrichshafen": "zf", "continental automotive": "continental",
}


def company_norm(company: str) -> str:
    c = norm(_LEGAL.sub(" ", norm(company or "")))
    c = re.sub(r"\s+", " ", c).strip()
    return _ALIASES.get(c, c)


def group_key(offer: dict) -> str:
    """Ayni is icin ayni kisa anahtar. Sirket ya da baslik bossa ilanin kendi adresine duser (birlestirme yapilmaz)."""
    c, t = company_norm(offer.get("company", "")), title_norm(offer.get("title", ""))
    if not c or not t:
        return "u:" + hashlib.sha1(job_key(offer.get("url", "")).encode()).hexdigest()[:16]
    return "g:" + hashlib.sha1(f"{c}|{t}".encode()).hexdigest()[:16]


def group_offers(offers: list[dict]) -> list[list[dict]]:
    """Ilanlari gruplara ayirir; once ayni is kimligi, sonra ayni sirket+baslik. Grup sirasi ilk gorulme sirasidir."""
    by_job, groups, order = {}, {}, []
    for o in offers:
        jk = job_key(o.get("url", ""))
        if jk in by_job:  # ayni is, baska adres bicimi
            groups[by_job[jk]].append(o)
            continue
        gk = group_key(o)
        by_job[jk] = gk
        if gk not in groups:
            groups[gk] = []
            order.append(gk)
        groups[gk].append(o)
    return [groups[k] for k in order]
