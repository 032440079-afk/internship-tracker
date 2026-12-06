"""
Konum cozucu: ilanlardaki serbest konum metnini sehir / il / ulke / bolge / enlem-boylama cevirir.

  resolve("München, Deutschland")          -> {"city": "Munich", "country": "DE", "region": "dach", ...}
  resolve("Illescas, Castille-La Mancha, ESP") -> Illescas, ES
  resolve("Troy, MI")                      -> Troy, US (MI = Michigan)
  resolve("Multiple Locations")            -> {} (cozulemedi; cagiran ilan sayfasindan doldurmayi dener)

Neden: eskiden konum yalnizca metindi ve Avrupa kontrolu yasakli kelime listesiyle yapiliyordu; ulke/sehir filtresi
yapilamiyordu. Veri GeoNames'ten (CC BY 4.0) uretilen data/geo/places.tsv.gz (tools/build_geo.py); cevrimdisi ve ucretsiz.
"""
from __future__ import annotations

import gzip
import math
import os
import re
import unicodedata
from functools import lru_cache

DATA = os.path.join(os.path.dirname(__file__), "..", "data", "geo", "places.tsv.gz")


def norm(s: str) -> str:
    """Kucuk harf, aksansiz, yalnizca harf/rakam ve tek bosluk: "München" -> "munchen", "İzmir" -> "izmir"."""
    s = (s or "").replace("ß", "ss").replace("ı", "i").replace("İ", "I").replace("ø", "o").replace("Ø", "O") \
        .replace("æ", "ae").replace("Æ", "AE").replace("ł", "l").replace("Ł", "L").replace("đ", "d").replace("Đ", "D")
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


# ---------- bolgeler ----------

REGIONS = {  # anahtar -> (Turkce ad, ulkeler)
    "dach": ("DACH", "DE AT CH LI"),
    "benelux": ("Benelüks", "BE NL LU"),
    "france": ("Fransa", "FR MC"),
    "uk_ie": ("Britanya ve İrlanda", "GB IE IM JE GG"),
    "nordic": ("İskandinavya ve Baltık", "SE NO DK FI IS EE LV LT FO"),
    "south": ("Güney Avrupa", "ES PT IT GR MT CY SM VA AD GI"),
    "cee": ("Orta ve Doğu Avrupa", "PL CZ SK HU RO BG SI UA MD BY"),
    "balkans": ("Balkanlar", "HR RS BA ME MK AL XK"),
    "turkey": ("Türkiye", "TR"),
    "north_america": ("Kuzey Amerika", "US CA MX"),
    "middle_east": ("Orta Doğu ve Körfez", "AE SA QA KW BH OM IL JO LB EG"),
    "apac": ("Asya-Pasifik", "CN JP KR IN SG HK TW AU NZ MY TH VN ID PH"),
}
REGION_OF = {cc: key for key, (_, ccs) in REGIONS.items() for cc in ccs.split()}
EUROPE_REGIONS = {"dach", "benelux", "france", "uk_ie", "nordic", "south", "cee", "balkans", "turkey"}
# Erasmus+ programina tam katilan ulkeler (AB 27 + IS, LI, NO, MK, RS, TR)
ERASMUS = set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO MK RS TR".split())

# Panoda gosterilen ulke adlari (Turkce)
COUNTRY_TR = {
    "DE": "Almanya", "AT": "Avusturya", "CH": "İsviçre", "LI": "Lihtenştayn", "BE": "Belçika", "NL": "Hollanda",
    "LU": "Lüksemburg", "FR": "Fransa", "MC": "Monako", "GB": "Birleşik Krallık", "IE": "İrlanda", "SE": "İsveç",
    "NO": "Norveç", "DK": "Danimarka", "FI": "Finlandiya", "IS": "İzlanda", "EE": "Estonya", "LV": "Letonya",
    "LT": "Litvanya", "ES": "İspanya", "PT": "Portekiz", "IT": "İtalya", "GR": "Yunanistan", "MT": "Malta",
    "CY": "Kıbrıs", "PL": "Polonya", "CZ": "Çekya", "SK": "Slovakya", "HU": "Macaristan", "RO": "Romanya",
    "BG": "Bulgaristan", "SI": "Slovenya", "UA": "Ukrayna", "MD": "Moldova", "HR": "Hırvatistan", "RS": "Sırbistan",
    "BA": "Bosna-Hersek", "ME": "Karadağ", "MK": "Kuzey Makedonya", "AL": "Arnavutluk", "XK": "Kosova", "TR": "Türkiye",
    "US": "ABD", "CA": "Kanada", "MX": "Meksika", "AE": "BAE", "SA": "Suudi Arabistan", "QA": "Katar", "IL": "İsrail",
    "EG": "Mısır", "CN": "Çin", "JP": "Japonya", "KR": "Güney Kore", "IN": "Hindistan", "SG": "Singapur",
    "HK": "Hong Kong", "TW": "Tayvan", "AU": "Avustralya", "NZ": "Yeni Zelanda", "MY": "Malezya", "TH": "Tayland",
    "VN": "Vietnam", "ID": "Endonezya", "PH": "Filipinler", "BR": "Brezilya", "AR": "Arjantin", "ZA": "Güney Afrika",
    "RU": "Rusya", "BY": "Belarus", "MA": "Fas", "TN": "Tunus", "CL": "Şili", "CO": "Kolombiya",
}

# Ulke adlarinin ilanlarda gecen bicimleri (Ingilizce, yerel, Almanca, Fransizca, Turkce) ve ISO3 kodlari
_COUNTRY_NAMES = {
    "DE": "germany deutschland allemagne germania alemania almanya duitsland niemcy nemecko tyskland saksa deu ger",
    "AT": "austria osterreich oesterreich autriche avusturya oostenrijk aut",
    "CH": "switzerland schweiz suisse svizzera isvicre zwitserland che",
    "LI": "liechtenstein lie",
    "BE": "belgium belgien belgique belgie belcika bel",
    "NL": "netherlands nederland niederlande pays bas holland hollanda the netherlands nld",
    "LU": "luxembourg luxemburg luksemburg lux",
    "FR": "france frankreich francia fransa frankrijk fra",
    "MC": "monaco",
    "GB": "united kingdom uk great britain england scotland wales northern ireland grossbritannien royaume uni "
          "ingiltere birlesik krallik gbr",
    "IE": "ireland irland irlande eire irlanda irl",
    "SE": "sweden schweden suede sverige isvec swe",
    "NO": "norway norwegen norvege norge norvec nor",
    "DK": "denmark danemark danmark danimarka dnk",
    "FI": "finland finnland finlande suomi finlandiya fin",
    "IS": "iceland island islande izlanda isl",
    "EE": "estonia estland estonie eesti estonya est",
    "LV": "latvia lettland lettonie latvija letonya lva",
    "LT": "lithuania litauen lituanie lietuva litvanya ltu",
    "ES": "spain spanien espagne espana spagna ispanya esp",
    "PT": "portugal portekiz prt",
    "IT": "italy italien italie italia italya ita",
    "GR": "greece griechenland grece hellas ellada yunanistan grc",
    "MT": "malta mlt",
    "CY": "cyprus zypern chypre kibris cyp",
    "PL": "poland polen pologne polska polonya pol",
    "CZ": "czech republic czechia tschechien tchequie cesko ceska republika cekya cze",
    "SK": "slovakia slowakei slovaquie slovensko slovakya svk",
    "HU": "hungary ungarn hongrie magyarorszag macaristan hun",
    "RO": "romania rumanien roumanie romanya rou",
    "BG": "bulgaria bulgarien bulgarie bulgaristan bgr",
    "SI": "slovenia slowenien slovenie slovenija slovenya svn",
    "UA": "ukraine ukrayna ukr",
    "MD": "moldova moldawien moldavie mda",
    "HR": "croatia kroatien croatie hrvatska hirvatistan hrv",
    "RS": "serbia serbien serbie srbija sirbistan srb",
    "BA": "bosnia and herzegovina bosnia bosnien bosna hersek bih",
    "ME": "montenegro crna gora karadag mne",
    "MK": "north macedonia macedonia nordmazedonien kuzey makedonya mkd",
    "AL": "albania albanien albanie arnavutluk alb",
    "XK": "kosovo",
    "TR": "turkey turkiye turkei turquie turchia tur",
    "US": "united states usa united states of america vereinigte staaten etats unis amerika abd",
    "CA": "canada kanada",
    "MX": "mexico mexiko meksika mex",
    "AE": "united arab emirates uae emirates are",
    "SA": "saudi arabia ksa sau",
    "QA": "qatar katar",
    "KW": "kuwait", "BH": "bahrain", "OM": "oman", "JO": "jordan", "LB": "lebanon",
    "IL": "israel isr",
    "EG": "egypt agypten misir egy",
    "CN": "china chn cin", "JP": "japan japonya jpn", "KR": "south korea korea kor",
    "IN": "india indien hindistan ind", "SG": "singapore singapur sgp", "HK": "hong kong hkg",
    "TW": "taiwan twn", "AU": "australia australien avustralya aus", "NZ": "new zealand nzl",
    "MY": "malaysia mys", "TH": "thailand tha", "VN": "vietnam viet nam vnm", "ID": "indonesia idn",
    "PH": "philippines phl", "BR": "brazil brasilien brasil brezilya bra", "AR": "argentina arg",
    "CL": "chile chl", "CO": "colombia col", "PE": "peru per", "ZA": "south africa zaf",
    "RU": "russia russland rusya rus", "BY": "belarus blr", "MA": "morocco marokko fas mar", "TN": "tunisia tun",
    "NG": "nigeria nga", "KE": "kenya ken", "PK": "pakistan pak", "BD": "bangladesh bgd",
}
# Cok kelimeli adlar once denenir; tek kelimelik "aut", "fas" gibi ISO3 kodlari yalnizca BUYUK harfle yazildiysa sayilir
COUNTRY_BY_NAME = {}
ISO3 = {}
_MULTI = [
    "czech republic", "great britain", "united kingdom", "northern ireland", "pays bas", "the netherlands",
    "royaume uni", "birlesik krallik", "ceska republika", "bosnia and herzegovina", "bosna hersek", "crna gora",
    "north macedonia", "kuzey makedonya", "united states of america", "united states", "vereinigte staaten",
    "etats unis", "united arab emirates", "saudi arabia", "south korea", "new zealand", "south africa", "hong kong",
    "viet nam",
]
for _cc, _names in _COUNTRY_NAMES.items():
    rest = " " + _names + " "
    for m in _MULTI:
        if f" {m} " in rest:
            COUNTRY_BY_NAME[m] = _cc
            rest = rest.replace(f" {m} ", " ")
    for w in rest.split():
        if len(w) == 3 and w not in ("usa", "uae", "ksa", "abd", "fas", "cin"):
            ISO3[w.upper()] = _cc
        else:
            COUNTRY_BY_NAME[w] = _cc
ISO2 = set(_COUNTRY_NAMES) | set(COUNTRY_TR)

US_STATES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
    "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana",
    "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota",
    "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire",
    "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York", "NC": "North Carolina", "ND": "North Dakota",
    "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island",
    "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont",
    "VA": "Virginia", "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming",
    "DC": "Washington, D.C.",
}

_REMOTE = re.compile(r"\b(remote|home ?office|homeoffice|work from home|telearbeit|mobiles arbeiten|uzaktan|teletravail)\b", re.I)
_HYBRID = re.compile(r"\b(hybrid|hibrit)\b", re.I)
# Tek basina sehir sayilmayacak kelimeler (bircogu kucuk bir kasabanin da adi)
_STOP = set("""
plant office center centre campus site werk standort headquarters hq region area city stadt north south east west
nord sud ost west central mitte remote home hybrid mobile multiple locations various several any all international
europe european europa emea global worldwide deutschlandweit bundesweit nationwide de la le les am an der die das
im in bei near und and or of the van von du del della di da do dos centre ville main sankt st saint san santa
bay island port lake river new old upper lower grand big little gross klein bad
""".split())


@lru_cache(maxsize=1)
def _index():
    """(yerler listesi, ad -> yer indeksleri, (ulke, il adi) kumesi). Ilk cagrida bir kez yuklenir (~1 sn)."""
    places, by_name, admin1 = [], {}, {}
    with gzip.open(DATA, "rt", encoding="utf-8") as f:
        for line in f:
            gid, cc, a1, pop, lat, lon, display, names = line.rstrip("\n").split("\t")
            i = len(places)
            places.append((gid, cc, a1, int(pop), float(lat), float(lon), display))
            for n in names.split("|"):
                by_name.setdefault(n, []).append(i)
            if a1:
                admin1.setdefault(norm(a1), set()).add(cc)
    return places, by_name, admin1


def _display_name(p) -> str:
    return p[6]


def _parts(text: str) -> list[str]:
    return [p.strip() for p in re.split(r"[,;/|·•()\[\]\n]| - | – |\s{2,}", text or "") if p.strip()]


def _countries_in(text: str, parts: list[str]) -> list[str]:
    """Metinde gecen ulkeler, sonda yazilan once (\"Milano, MI, IT\" -> IT)."""
    found = []
    for p in reversed(parts):
        raw, n = p.strip(), norm(p)
        if re.fullmatch(r"[A-Z]{2}", raw) and raw in ISO2:
            found.append(raw)
        elif re.fullmatch(r"[A-Z]{3}", raw) and raw in ISO3:
            found.append(ISO3[raw])
        elif n in COUNTRY_BY_NAME:
            found.append(COUNTRY_BY_NAME[n])
        else:
            # "Berlin Germany", "Plant Kecskemet Hungary": parca icinde gecen ulke adi
            for m, cc in COUNTRY_BY_NAME.items():
                if len(m) >= 4 and f" {m} " in f" {n} ":
                    found.append(cc)
            for w in raw.split():
                if re.fullmatch(r"[A-Z]{3}", w) and w in ISO3:
                    found.append(ISO3[w])
    seen = []
    for cc in found:
        if cc not in seen:
            seen.append(cc)
    return seen


def resolve(text: str, hint_country: str = "") -> dict:
    """Konum metnini cozer. Bos sozluk: cozulemedi. Sonucta remote/hybrid bilgisi de olabilir."""
    out = {}
    if not text or not text.strip():
        if hint_country in ISO2:
            out.update(country=hint_country, region=REGION_OF.get(hint_country, "other"))
        return out
    if _REMOTE.search(text):
        out["remote"] = "remote"
    elif _HYBRID.search(text):
        out["remote"] = "hybrid"
    places, by_name, admin1 = _index()
    parts = _parts(text)
    countries = _countries_in(text, parts)
    if hint_country in ISO2 and hint_country not in countries:
        countries.append(hint_country)
    codes = [p for p in parts if re.fullmatch(r"[A-Z]{2}", p)]
    states = {US_STATES[c] for c in codes if c in US_STATES}
    regions_hint = {cc for p in parts for cc in admin1.get(norm(p), ())}

    best, best_score = None, -1e9
    for pi, part in enumerate(parts):
        words = norm(part).split()
        if not words:
            continue
        n_words = len(words)
        # Once parcanin tamami, sonra 4..1 kelimelik pencereler
        grams = [(" ".join(words), True)]
        for size in range(min(4, n_words - 1), 0, -1):
            for s in range(0, n_words - size + 1):
                grams.append((" ".join(words[s:s + size]), False))
        for g, whole in grams:
            if g in COUNTRY_BY_NAME or g in _STOP or len(g) < 3:
                continue
            for i in by_name.get(g, ()):
                gid, cc, a1, pop, lat, lon, _ = places[i]
                score = math.log10(pop + 10) * 10
                if whole:
                    score += 40
                elif len(g.split()) == 1 and not (countries and cc in countries) and pop < 100000:
                    continue  # parca icinde gecen tek kelime: ulke tutmuyorsa ve buyuk sehir degilse alma
                if countries:
                    score += 100 if cc in countries else -60
                if a1 in states and cc == "US":
                    score += 120
                if cc in regions_hint:
                    score += 50
                if REGION_OF.get(cc) in EUROPE_REGIONS:
                    score += 8   # kaynaklarin cogu Avrupa: es adli sehirlerde hafif Avrupa egilimi
                score -= pi * 15  # ilk parcadaki yer genelde asil sehirdir ("Sant Cugat, Barcelona" -> Sant Cugat)
                if score > best_score:
                    best, best_score = places[i], score
    if best is not None:
        gid, cc, a1, pop, lat, lon, _ = best
        out.update(city=_display_name(best), admin1=a1, country=cc, region=REGION_OF.get(cc, "other"),
                   lat=lat, lon=lon, gid=gid)
        return out
    cc = countries[0] if countries else (sorted(regions_hint)[0] if len(regions_hint) == 1 else "")
    if not cc and states:
        cc = "US"
    if cc:
        out.update(country=cc, region=REGION_OF.get(cc, "other"))
    return out


def is_europe(loc: dict) -> bool | None:
    """Cozulmus konum Avrupa'da mi? Cozulemediyse None (cagiran eski kurala doner)."""
    if not loc.get("country"):
        return None
    return REGION_OF.get(loc["country"]) in EUROPE_REGIONS


def distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    (la1, lo1), (la2, lo2) = a, b
    p = math.pi / 180
    h = math.sin((la2 - la1) * p / 2) ** 2 + math.cos(la1 * p) * math.cos(la2 * p) * math.sin((lo2 - lo1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))
