"""
Ilan dizinindeki (jobIndex) ilanlara ayrinti ekler: aranan ve tercih edilen nitelikler, son basvuru tarihi, baslangic,
sure ve ilan dili.

Eskiden eski hat ilan metnini saklamiyordu; tasinan ilanlarda yalnizca baslik, sirket, yer ve tarih vardi, bu yuzden
ilan detayindaki "Aranan nitelikler / Tercih sebebi" ve dil / sure filtreleri bos kaliyordu. Artik:
  1. enrich(): ayrintisi olmayan ilanin sayfasi okunur (robots.txt izin veriyorsa), metin Worker'a gider
     (POST /internal/parseListing; AI yalnizca Worker'dan cagrilir ve aiUsage'e duser), sonuc jobDetails/{ilan}'a yazilir.
  2. attach(): job_index.generate() dizini yazmadan once jobDetails'i ozetlere ekler.
Basarisiz ilanlar (robots yasagi, bos sayfa, ilan degil) de kaydedilir; her gece tekrar denenmez (RETRY_DAYS).
Kaldirilmis (HTTP 404/410) ya da "ilan suresi doldu / pozisyon dolduruldu" diyen sayfalar "closed" kaydedilir ve dizinden
cikarilir (job_index.generate). Eskiden yalnizca stale isaretlenip "kapanmis olabilir" etiketiyle listede kaliyordu. Workday sayfalari tarayicida bos geliyordu (metin JS ile yukleniyor); onlar Workday'in herkese acik
ilan JSON'undan okunur (toplayicinin kullandigi cxs ucu, robots.txt'e uyularak).

Gerekenler: JOB_PARSE_KEY (Worker'daki ile ayni), istege bagli INTERN_API_URL. Anahtar yoksa enrich() hicbir sey yapmaz.
Elle: python -m lib.job_enrich --limit 20
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from datetime import datetime, timedelta, timezone

API_URL = os.environ.get("INTERN_API_URL", "https://intern-api.internship-app.workers.dev")
COLLECTION = "jobDetails"
# Gece basina en fazla: sayfa okuma ~5-25 sn; ilk doldurmada JOB_ENRICH_LIMIT ile artirilabilir
DEFAULT_LIMIT = int(os.environ.get("JOB_ENRICH_LIMIT") or 200)
RETRY_DAYS = 14          # basarisiz ilan bu kadar gun sonra (en fazla MAX_TRIES kez) yeniden denenir
MAX_TRIES = 2
MAX_API_ERRORS = 5       # ust uste bu kadar Worker hatasi (ornegin yanlis anahtar): bu gecelik dur
ROBOTS_AGENT = "InternBot"
# Kayit bicimi: 1 = nitelikler tek liste (Turkce istenirdi ama Almanca ilanlarda cogu cevrilmeden kaliyordu),
# 2 = nitelikler iki dilde (site dili ne ise o gosterilir), Workday API'si ve kapanan ilan ayrimi.
# Eski surumdeki kayitlar (basarisizlar dahil) bir kez yeniden islenir.
VERSION = 2
# Worker'in dondurdugu ve kaydedilen alanlar
PARSED = ("requirementsTr", "requirementsEn", "preferredTr", "preferredEn", "deadline", "start", "durationMonths",
          "durationMaxMonths", "language")
# Ozete eklenen alanlar (web/src/pages/Jobs.tsx JobSummary ile ayni adlar); requirements/preferred surum 1 kayitlari icin,
# yeniden islenene kadar gosterilir
FIELDS = PARSED + ("requirements", "preferred")


class Robots:
    """Alan adi basina robots.txt (bir kez okunur). Okunamazsa izin var sayilir; 401/403 ise yasak (standart)."""

    def __init__(self):
        self._cache: dict[str, urllib.robotparser.RobotFileParser | None] = {}

    def allowed(self, url: str) -> bool:
        p = urllib.parse.urlsplit(url)
        host = f"{p.scheme}://{p.netloc}"
        if host not in self._cache:
            rp = urllib.robotparser.RobotFileParser()
            try:
                req = urllib.request.Request(f"{host}/robots.txt", headers={"User-Agent": ROBOTS_AGENT})
                with urllib.request.urlopen(req, timeout=10) as r:
                    rp.parse(r.read().decode("utf-8", "replace").splitlines())
            except urllib.error.HTTPError as e:
                rp.parse(["User-agent: *", "Disallow: /"] if e.code in (401, 403) else [])
            except Exception:
                rp.parse([])
            self._cache[host] = rp
        return self._cache[host].can_fetch(ROBOTS_AGENT, url)


def _due(doc: dict | None, now: datetime) -> bool:
    """Bu ilan simdi islenmeli mi: hic islenmemis, eski surumde islenmis ya da basarisiz olmus ve bekleme suresi dolmus."""
    if not doc:
        return True
    if doc.get("v", 1) < VERSION:
        return True
    if doc.get("status") in ("ok", "closed"):
        return False
    tried = doc.get("checkedAt")
    if doc.get("tries", 1) >= MAX_TRIES or not isinstance(tried, datetime):
        return False
    return now - tried > timedelta(days=RETRY_DAYS)


def pick(jobs: list[dict], details: dict[str, dict], limit: int, now: datetime | None = None) -> list[dict]:
    """Islenecek ilanlar: en yeni bulunan once, kapanmis olabilecekler (stale) atlanir."""
    now = now or datetime.now(timezone.utc)
    todo = [j for j in jobs if j.get("url") and not j.get("stale") and _due(details.get(j["id"]), now)]
    todo.sort(key=lambda j: j.get("foundAt") or "", reverse=True)
    return todo[:limit]


def merge(job: dict, d: dict) -> dict:
    """jobDetails kaydini ozete ekler; ozette zaten dolu olan alan ezilmez. Kapandigi kesin ilan closed isaretlenir
    (dizine yazilmaz)."""
    if d and d.get("status") == "closed":
        job["closed"] = True
        return job
    if not d or d.get("status") != "ok":
        return job
    for k in FIELDS:
        v = d.get(k)
        if v not in (None, "", []) and job.get(k) in (None, "", []):
            job[k] = v
    if d.get("closed"):
        job["closed"] = True
    return job


def _load_details(db) -> dict[str, dict]:
    return {doc.id: doc.to_dict() for doc in db.collection(COLLECTION).stream()}


def attach(jobs: list[dict]) -> int:
    """Dizini yazmadan once cagrilir; kac ozete ayrinti eklendigini dondurur."""
    from lib import store
    store._init()
    details = _load_details(store._db)
    n = 0
    for j in jobs:
        d = details.get(j["id"])
        if d and d.get("status") in ("ok", "closed"):
            merge(j, d)
            n += d["status"] == "ok"
    return n


_WORKDAY = re.compile(r"^https://([\w-]+)\.(wd\d+)\.myworkdayjobs\.com/(?:[a-z]{2}-[A-Z]{2}/)?([^/]+)/(job/.+)$")


def _html_text(s: str) -> str:
    s = re.sub(r"<(br|/p|/li|/h\d)[^>]*>", "\n", s or "")
    return re.sub(r"[ \t]+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def workday_api(url: str) -> str | None:
    """Workday ilan sayfasinin JSON karsiligi (toplayicinin kullandigi cxs ucu); Workday degilse None."""
    m = _WORKDAY.match(url.split("?")[0])
    if not m:
        return None
    tenant, host, site, path = m.groups()
    return f"https://{tenant}.{host}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/{path}"


def _workday_text(api: str) -> tuple[int, str]:
    # Toplayicinin (scrapers/company_workday.py) Actions'ta sorunsuz kullandigi istemci ve basliklar. Eskiden urllib
    # kullaniliyordu; yerelde calisti ama Actions'ta her Workday ilani bos dondu.
    import requests
    from lib.config import REQUEST_HEADERS
    r = requests.get(api, headers={**REQUEST_HEADERS, "Accept": "application/json"}, timeout=25)
    if r.status_code != 200:
        return r.status_code, ""
    info = r.json().get("jobPostingInfo") or {}
    if info.get("canApply") is False and not info.get("jobDescription"):
        return 410, ""
    return 200, "\n".join(x for x in (info.get("title"), info.get("location"), _html_text(info.get("jobDescription"))) if x)


def _parse(text: str, job_id: str, key: str) -> dict:
    import requests  # CI testleri bagimliliklari kurmadan calisir
    r = requests.post(f"{API_URL}/internal/parseListing", json={"jobId": job_id, "text": text},
                      headers={"Authorization": f"Bearer {key}"}, timeout=120)
    body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if r.status_code != 200:
        raise RuntimeError((body.get("error") or {}).get("message") or f"http_{r.status_code}")
    return body["result"]


def enrich(jobs: list[dict], limit: int = DEFAULT_LIMIT) -> dict:
    """Ayrintisi eksik ilanlari isler; sayac dondurur. Icerik loglanmaz (Actions loglari herkese acik)."""
    key = os.environ.get("JOB_PARSE_KEY", "")
    stats = {"ok": 0, "closed": 0, "robots": 0, "blocked": 0, "no_text": 0, "not_ad": 0, "error": 0}
    if not key:
        print("[job_enrich] JOB_PARSE_KEY yok; ilan ayrintilari atlandi")
        return stats
    from lib import store
    from lib.job_details import JobPageReader
    store._init()
    col = store._db.collection(COLLECTION)
    details = _load_details(store._db)
    todo = pick(jobs, details, limit)
    if not todo:
        return stats
    robots = Robots()
    errors = 0
    with JobPageReader() as reader:
        for j in todo:
            prev = details.get(j["id"]) or {}
            base = {"url": j["url"], "checkedAt": datetime.now(timezone.utc), "tries": prev.get("tries", 0) + 1}
            base["v"] = VERSION
            src = workday_api(j["url"]) or j["url"]
            if not robots.allowed(src):
                col.document(j["id"]).set({**base, "status": "robots"})
                stats["robots"] += 1
                continue
            try:
                code, text = _workday_text(src) if src != j["url"] else reader.fetch(j["url"])
                text = text.strip()
            except Exception as e:
                code, text = None, ""
                print(f"    [AYRINTI-OKUMA] {type(e).__name__}: {str(e)[:80]}")
            if code in (401, 403):
                # Site erisimi reddediyor: atlatilmaya calisilmaz, robots yasagi gibi kaydedilir
                col.document(j["id"]).set({**base, "status": "blocked", "http": code})
                stats["blocked"] += 1
                continue
            if code in (404, 410):
                col.document(j["id"]).set({**base, "status": "closed", "http": code})
                stats["closed"] += 1
                continue
            if len(text) < 200:
                col.document(j["id"]).set({**base, "status": "no_text"})
                stats["no_text"] += 1
                continue
            try:
                res = _parse(text, j["id"], key)
                errors = 0
            except Exception as e:
                # Worker / AI hatasi kaydedilmez: sonraki gece yeniden denenir
                stats["error"] += 1
                errors += 1
                print(f"    [AYRINTI-HATA] {type(e).__name__}: {str(e)[:80]}")
                if errors >= MAX_API_ERRORS:
                    print("[job_enrich] ust uste hata; bu gece duruldu")
                    break
                continue
            if res.get("closed"):
                # Suresi dolmus / doldurulmus ilan sayfasi (model bunlari "ilan degil" de sayabilir)
                col.document(j["id"]).set({**base, "status": "closed"})
                stats["closed"] += 1
                continue
            if not res.get("isJobAd"):
                col.document(j["id"]).set({**base, "status": "not_ad"})
                stats["not_ad"] += 1
                continue
            col.document(j["id"]).set({**base, "status": "ok", "closed": False,
                                       **{k: res.get(k) for k in PARSED}})
            stats["ok"] += 1
    print(f"[job_enrich] {len(todo)} ilan islendi: {stats}")
    return stats


if __name__ == "__main__":
    from lib import job_index
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=DEFAULT_LIMIT)
    args = ap.parse_args()
    enrich(job_index.build(job_index._load_offers()), args.limit)
