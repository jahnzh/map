"""Rebuild the hand-curated atlas offline. Sources checked 2026-12-27.

studies.csv is the source manifest. For every pmc number, read the open article at
https://pmc-oa-opendata.s3.amazonaws.com/PMC{pmc}.1/PMC{pmc}.1.xml
and link the corresponding .pdf. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
(see permissions in each XML). Authors retain copyright. Original summaries,
not reproduced tables. Each evidence row's citation covers the listed organisms,
their association, food description and geographic basis. Names at published
resolution, except cross-references explicitly sourced via taxa.csv aliasPmc.
Archive entries refer to UICC collection records as published in Table 1.

places.csv: ADMIN, ADM0_A3 and LABEL_X/Y rounded to 3 decimals from
https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson
South Tyrol cross-check: Bozen, name_en Trentino-South Tyrol, admin Italy in
https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
Both Natural Earth, public domain https://www.naturalearthdata.com/about/terms-of-use/
Country labels are display anchors only. No sample coordinates are inferred.
"""
import csv
import json
import re
from datetime import date
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
SLUG = "microbial-world-of-food"
OUT = ROOT / "public/data" / f"{SLUG}.geojson"


def read(name, key, delimiter=","):
    records = {}
    with (ROOT / "pipelines" / SLUG / f"{name}.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f, delimiter=delimiter):
            if row[key] in records or None in row or None in row.values():
                raise ValueError(row)
            records[row[key]] = row
    return records


def pdf(pmc):
    return f"https://pmc-oa-opendata.s3.amazonaws.com/PMC{pmc}.1/PMC{pmc}.1.pdf"


def features():
    papers = read("studies", "pmc")
    places = read("places", "code")
    taxa = read("taxa", "key")
    foods = {}
    for row in read("evidence", "id", "|").values():
        if not all(row.values()) or row["kind"] not in {"Sample", "Review", "Archive", "Starter"}:
            raise ValueError(row)
        for key in ("id", "foodId"):
            if not re.fullmatch("[a-z0-9]+(-[a-z0-9]+)*", row[key]):
                raise ValueError(row)
        if foods.setdefault(row["foodId"], row["foodName"]) != row["foodName"]:
            raise ValueError(row)
        place = places[row.pop("countryCode")]
        xy = [float(place["lon"]), float(place["lat"])]
        if not (-180 <= xy[0] <= 180 and -90 <= xy[1] <= 90):
            raise ValueError(place)
        pmc = row.pop("pmc")
        paper = papers[pmc]
        organisms = []
        for key in row.pop("taxa").split():
            taxon = taxa[key]
            item = dict(name=taxon["name"], group=taxon["group"])
            if taxon["alias"]:
                ref = taxon["aliasPmc"]
                item.update(alias=taxon["alias"], aliasUrl=pdf(ref), aliasAuthor=papers[ref]["author"])
            organisms.append(item)
        yield {
            "type": "Feature", "id": row["id"],
            "geometry": {"type": "Point", "coordinates": xy},
            "properties": {
                **row, "country": place["country"], "precision": "Country label",
                "organisms": organisms, "sourceUrl": pdf(pmc),
                "verified": date.fromisoformat(paper["verified"]).isoformat(),
                "citation": f'{paper["author"]} ({paper["year"]}) · {paper["title"]}',
            },
        }


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def build_microbial_world_of_food():
    write_geojson(OUT, list(features()))


if __name__ == "__main__":
    build_microbial_world_of_food()
