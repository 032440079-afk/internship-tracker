"""
GeoNames dosyalarindan konum cozucunun (lib/geo.py) kullandigi sikistirilmis yer sozlugunu uretir.

Veri: GeoNames (https://www.geonames.org), CC BY 4.0. Uretilen dosya repoda durur; GeoNames guncellenince yeniden uretilir:

  mkdir /tmp/gn && cd /tmp/gn
  curl -LO https://download.geonames.org/export/dump/cities1000.zip && unzip cities1000.zip
  curl -LO https://download.geonames.org/export/dump/admin1CodesASCII.txt
  python tools/build_geo.py /tmp/gn

Cikti data/geo/places.tsv.gz satirlari: geonameid, ulke, il, nufus, enlem, boylam, gorunen ad, adlar ("|" ile; normalize edilmis).
15.000+ nufuslu yerlerde baska dillerdeki adlar da (Munchen/Munich/Munih) eklenir; kucuk yerlerde yalnizca asil ad.
"""
import gzip
import os
import sys
import unicodedata

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from lib.geo import norm  # noqa: E402  ayni normallestirme hem uretimde hem aramada kullanilsin

OUT = os.path.join(os.path.dirname(__file__), "..", "data", "geo")
ALT_MIN_POP = 15000


def latin(s: str) -> bool:
    return all(not c.isalpha() or "LATIN" in unicodedata.name(c, "") for c in s)


def main(src: str):
    admin1 = {}
    with open(os.path.join(src, "admin1CodesASCII.txt"), encoding="utf-8") as f:
        for line in f:
            code, name, ascii_name, _ = line.rstrip("\n").split("\t")
            admin1[code] = ascii_name or name
    rows = 0
    with open(os.path.join(src, "cities1000.txt"), encoding="utf-8") as f, \
            gzip.open(os.path.join(OUT, "places.tsv.gz"), "wt", encoding="utf-8", compresslevel=9) as out:
        for line in f:
            c = line.rstrip("\n").split("\t")
            gid, name, ascii_name, alts, lat, lon, fclass, fcode, cc, _, a1 = c[:11]
            pop = int(c[14] or 0)
            if fcode in ("PPLH", "PPLQ", "PPLW"):  # tarihi / terk edilmis / yikilmis yerler
                continue
            names = {norm(name), norm(ascii_name)}
            if pop >= ALT_MIN_POP:
                for a in alts.split(","):
                    # 3 harfli havalimani kodlari (MUC) ve Latin disi yazimlar alinmaz
                    if len(a) >= 3 and latin(a) and not (a.isupper() and len(a) <= 4):
                        names.add(norm(a))
            names = sorted(n for n in names if len(n) >= 2)
            if not names:
                continue
            region = admin1.get(f"{cc}.{a1}", "")
            out.write("\t".join([gid, cc, region, str(pop), f"{float(lat):.3f}", f"{float(lon):.3f}", name, "|".join(names)]) + "\n")
            rows += 1
    print(f"{rows} yer yazildi -> data/geo/places.tsv.gz")


if __name__ == "__main__":
    main(sys.argv[1])
