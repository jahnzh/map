#!/usr/bin/env python3
"""
Reproducible data pipeline for the `nuclear-tests` view
(Every Nuclear Detonation, 1945–2017):

  1. public/data/nuclear-tests.geojson       one feature per detonation
  2. public/data/nuclear-test-sites.geojson  one label point per compact test site

Run from the repo root:

    python3 pipelines/build_nuclear_tests.py            # fetch both sources
    python3 pipelines/build_nuclear_tests.py --cached   # reuse pipelines/raw/nuclear-tests/

Sources (both retrieved 2026-12-02)
-----------------------------------
A. Nils-Olov Bergkvist and Ragnhild Ferm, "Nuclear Explosions 1945–1998",
   FOA-R--00-01572-180--SE (Defence Research Establishment FOA and SIPRI,
   Stockholm, July 2000). Record: https://www.osti.gov/etdeweb/biblio/20116443
   Read here as the table transcribed by Jeremy Singer-Vine:
     https://github.com/data-is-plural/nuclear-explosions
     file data/sipri-report-explosions.csv (2,051 rows, 16 Jul 1945 to 30 May 1998)
   Licence of the transcription: MIT, "Copyright (c) 2016, Jeremy Singer-Vine"
   (LICENSE.txt in that repository; copy in pipelines/nuclear-tests/). The report
   itself is FOA's and SIPRI's, so the view cites the report as well.
   The repository's README warns: "Because the SIPRI document was printed and then
   rescanned, the corresponding data may have transcription errors." The report
   warns: "The list should be used with some caution because its compilation from
   a variety of sources means that some of the data could be incorrect", and of
   the coordinates: "The location is often approximate."

B. Wikidata, https://query.wikidata.org/sparql, licence CC0 1.0
   (https://www.wikidata.org/wiki/Wikidata:Copyright). One query: nuclear weapons
   tests (P31/P279* Q210112) whose country (P17) is North Korea (Q423), with date
   (P585), coordinates (P625), yield (P2145), location (P276) and class (P31).
   Six items, 2006 to 2017. The report ends in 1998, so these are the only rows
   that do not come from it.

What the pipeline does to the source rows
-----------------------------------------
* Region names: 18 spellings in the CSV (24 rows) are scanning errors or variants of another
  region name (MUEUEOA, N2 RUSS, MELLIS NV, ...). pipelines/nuclear-tests/regions.csv
  maps every spelling found in the CSV to one region and a readable name, and says
  on what evidence. `regionSrc` keeps the spelling as transcribed.
* Codes for country, type, purpose and reporting source are expanded from the
  report's own key (pipelines/nuclear-tests/codes.csv). `env` is the report's two
  classes of type: `ug` underground, `ag` everything else.
* Unlocated rows keep `geometry: null` (RFC 7946 section 3.2) so that they stay in
  the record and in the counts but are never drawn:
    - `noPos: "zero"`  the table gives 0, 0, its code for "not available";
    - `noPos: "far"`   the printed coordinate lies more than FAR_KM from the median
                       of the other rows of the same compact test site, so it
                       contradicts the site named in the same row (for example
                       MADISON, Nevada Test Site, printed at 74.3 N 52.4 E).
                       `srcLat`, `srcLng` and `offKm` keep what the source says.
* No coordinate is corrected, moved or geocoded. Many rows carry one nominal
  coordinate for the whole site (427 rows at exactly 37.0, -116.0); the view fans
  such stacks out for display and says so.
* Yields are copied as given: `yl` and `yu` are the report's lower and upper
  estimates in kilotons, left out when the table has 0 or a blank (its code for
  "not available, nil or negligible"). Wikidata's single estimate is `y`.
"""

from __future__ import annotations

import csv
import json
import math
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
RAW = ROOT / "pipelines" / "raw" / "nuclear-tests"
VENDORED = ROOT / "pipelines" / "nuclear-tests"

UA = "map-pipeline/1.0"

SIPRI_CSV_URL = (
    "https://raw.githubusercontent.com/data-is-plural/nuclear-explosions/"
    "master/data/sipri-report-explosions.csv"
)
SIPRI_CSV_RAW = RAW / "sipri-report-explosions.csv"
REPORT_URL = "https://www.osti.gov/etdeweb/biblio/20116443"

WIKIDATA_ENDPOINT = "https://query.wikidata.org/sparql"
WIKIDATA_RAW = RAW / "wikidata-north-korea.json"
WIKIDATA_QUERY = """
SELECT ?item ?itemLabel ?date ?precision ?coord ?yield ?yieldUnitLabel
       ?countryLabel ?locationLabel ?classLabel WHERE {
  ?item wdt:P31/wdt:P279* wd:Q210112 ;
        wdt:P17 wd:Q423 ;
        wdt:P17 ?country ;
        p:P585/psv:P585 [ wikibase:timeValue ?date ; wikibase:timePrecision ?precision ] .
  OPTIONAL { ?item wdt:P625 ?coord }
  OPTIONAL { ?item p:P2145/psv:P2145 [ wikibase:quantityAmount ?yield ;
                                       wikibase:quantityUnit ?yieldUnit ] }
  OPTIONAL { ?item wdt:P276 ?location }
  OPTIONAL { ?item wdt:P31 ?class }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }
}
ORDER BY ?date ?item
"""

# A region is drawn as one labelled test site when at least two of its rows have
# coordinates and 90 % of them lie within COMPACT_KM of their median. Wider
# regions ("Krasnoyarsk territory", "Pacific Ocean") name an area, not a site.
COMPACT_KM = 200.0
# Within a compact site, a coordinate further than this from the site's median
# contradicts the site named in the row. The gap in the data is wide: the rows
# kept reach 265 km (whole-degree positions at Semipalatinsk and Novaya Zemlya's
# southern test area), the rows set aside start at 374 km.
FAR_KM = 300.0
# A Wikidata row without a location statement takes the location of another
# Wikidata row this close to it.
WIKIDATA_SAME_SITE_KM = 25.0


def fetch_bytes(url: str, timeout: int = 60, accept: str | None = None, attempts: int = 4) -> bytes:
    headers = {"User-Agent": UA}
    if accept:
        headers["Accept"] = accept
    req = urllib.request.Request(url, headers=headers)
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as err:
            # The Wikidata query service answers 429 when it is rate-limiting.
            if err.code not in (429, 503) or attempt == attempts:
                raise
            retry_after = err.headers.get("Retry-After", "")
            wait = int(retry_after) if retry_after.isdigit() else 65
            print(f"    HTTP {err.code}; waiting {wait} s before attempt {attempt + 1} of {attempts}")
            time.sleep(wait)
    raise AssertionError("unreachable")


def fetch_json(url: str, timeout: int = 60) -> Any:
    return json.loads(fetch_bytes(url, timeout, "application/sparql-results+json").decode("utf-8"))


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Great-circle distance between two (lat, lng) pairs."""
    lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * 6371.0088 * math.asin(math.sqrt(h))


def num(value: float) -> float | int:
    """Drop the trailing .0 that the CSV puts on whole numbers."""
    return int(value) if float(value).is_integer() else value


# ── Source A: the SIPRI/FOA table ─────────────────────────────────────────────

def load_sipri_rows(cached: bool) -> list[dict[str, str]]:
    RAW.mkdir(parents=True, exist_ok=True)
    if not (cached and SIPRI_CSV_RAW.exists()):
        print(f"  fetching {SIPRI_CSV_URL}")
        SIPRI_CSV_RAW.write_bytes(fetch_bytes(SIPRI_CSV_URL))
    with SIPRI_CSV_RAW.open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def load_regions() -> dict[str, dict[str, str]]:
    with (VENDORED / "regions.csv").open(newline="", encoding="utf-8") as fh:
        return {row["raw"]: row for row in csv.DictReader(fh)}


def load_codes() -> dict[str, dict[str, dict[str, str]]]:
    codes: dict[str, dict[str, dict[str, str]]] = defaultdict(dict)
    with (VENDORED / "codes.csv").open(newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            codes[row["field"]][row["code"]] = row
    return codes


def format_origin_time(raw: str) -> str | None:
    """`origin_t` is GMT as hhmmss.s; 0 means not available."""
    value = float(raw)
    if value <= 0:
        return None
    whole = int(value)
    hh, mm, ss = whole // 10000, (whole // 100) % 100, whole % 100
    if hh > 23 or mm > 59 or ss > 59:
        return None  # two rows are not times (240000.0, 650003.0)
    tenth = int(round((value - whole) * 10))
    if tenth > 9:
        tenth = 9
    return f"{hh:02d}:{mm:02d}:{ss:02d}.{tenth}"


def expand_purpose(code: str, purposes: dict[str, dict[str, str]]) -> str:
    """Expand each part of a compound code that the report's key defines."""
    if code in purposes:
        return purposes[code]["label"]
    parts = [purposes[p]["label"] if p in purposes else p for p in code.split("/")]
    return " + ".join(parts)


def sipri_records(cached: bool) -> list[dict[str, Any]]:
    rows = load_sipri_rows(cached)
    regions = load_regions()
    codes = load_codes()

    unknown = sorted({r["region"] for r in rows} - set(regions))
    if unknown:
        raise SystemExit(f"Region spellings missing from pipelines/nuclear-tests/regions.csv: {unknown}")
    for field, column in (("country", "country"), ("type", "type")):
        missing = sorted({r[column] for r in rows} - set(codes[field]))
        if missing:
            raise SystemExit(f"{field} codes missing from pipelines/nuclear-tests/codes.csv: {missing}")

    records: list[dict[str, Any]] = []
    for row in rows:
        region = regions[row["region"]]
        d = row["date_long"]
        lat, lng = float(row["latitude"]), float(row["longitude"])
        props: dict[str, Any] = {
            "ds": "sipri",
            "id": row["id_no"],
            "date": f"{d[0:4]}-{d[4:6]}-{d[6:8]}",
            "year": int(d[0:4]),
            "country": row["country"],
            "countryName": codes["country"][row["country"]]["label"],
            "region": region["region"],
            "regionSrc": row["region"],
            "site": region["name"],
            "src": row["source"],
            "type": row["type"],
            "typeLabel": codes["type"][row["type"]]["label"],
            "env": codes["type"][row["type"]]["class"],
        }
        origin = format_origin_time(row["origin_t"])
        if origin:
            props["time"] = origin
        if row["source"] in codes["source"]:
            props["srcName"] = codes["source"][row["source"]]["label"]
        for key, column in (("mb", "mb"), ("ms", "Ms"), ("depth", "depth"), ("yl", "yield_1"), ("yu", "yield_u")):
            raw = row[column].strip()
            if raw and float(raw) != 0:
                props[key] = num(float(raw))
        purpose = row["purpose"].strip()
        if purpose:
            props["purpose"] = purpose
            props["purposeLabel"] = expand_purpose(purpose, codes["purpose"])
            if "PNE" in purpose:
                props["pne"] = 1
        name = row["name"].strip()
        if any(ch.isalnum() for ch in name):  # one name is a stray "•" from the scan
            props["name"] = name

        position: tuple[float, float] | None = (lat, lng)
        if lat == 0 and lng == 0:
            position = None
            props["noPos"] = "zero"
        records.append({"props": props, "position": position})
    return records


# ── Source B: Wikidata, North Korea ───────────────────────────────────────────

def load_wikidata_bindings(cached: bool) -> list[dict[str, Any]]:
    RAW.mkdir(parents=True, exist_ok=True)
    if not (cached and WIKIDATA_RAW.exists()):
        url = WIKIDATA_ENDPOINT + "?" + urllib.parse.urlencode({"query": WIKIDATA_QUERY, "format": "json"})
        print(f"  fetching {WIKIDATA_ENDPOINT} (North Korean tests)")
        WIKIDATA_RAW.write_text(json.dumps(fetch_json(url), ensure_ascii=False, indent=1), encoding="utf-8")
    return json.loads(WIKIDATA_RAW.read_text(encoding="utf-8"))["results"]["bindings"]


def wikidata_records(cached: bool) -> list[dict[str, Any]]:
    by_item: dict[str, dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))
    for binding in load_wikidata_bindings(cached):
        item = binding["item"]["value"]
        for key, cell in binding.items():
            by_item[item][key].add(cell["value"])

    def one(item: str, key: str) -> str | None:
        values = sorted(by_item[item].get(key, ()))
        if len(values) > 1:
            print(f"  ! {item} has {len(values)} values for {key}; using {values[0]!r}")
        return values[0] if values else None

    records: list[dict[str, Any]] = []
    for item in by_item:
        date, coord = one(item, "date"), one(item, "coord")
        if not date or one(item, "precision") != "11":  # 11 = day precision
            print(f"  ! {item} skipped: no date to the day")
            continue
        props: dict[str, Any] = {
            "ds": "wikidata",
            "id": item.rsplit("/", 1)[1],
            "date": date[0:10],
            "year": int(date[0:4]),
            "country": "PRK",
            "countryName": one(item, "countryLabel"),
            "src": "Wikidata",
            "name": one(item, "itemLabel"),
            "url": item.replace("http://", "https://"),
        }
        location = one(item, "locationLabel")
        if location:
            props["region"] = props["regionSrc"] = props["site"] = location
        cls = one(item, "classLabel")
        if cls:
            props["type"] = props["typeLabel"] = cls
            props["env"] = "ug" if "underground" in cls.lower() else "ag"
        amount = one(item, "yield")
        if amount and one(item, "yieldUnitLabel") == "kiloton of TNT":
            props["y"] = num(float(amount))

        position = None
        if coord and coord.startswith("Point("):
            lng_s, lat_s = coord[6:-1].split()
            position = (round(float(lat_s), 4), round(float(lng_s), 4))
        else:
            props["noPos"] = "zero"
        records.append({"props": props, "position": position})

    # A row without a location statement takes the site of the nearest located row.
    for rec in records:
        if "region" in rec["props"] or rec["position"] is None:
            continue
        near = sorted(
            (
                (haversine_km(rec["position"], other["position"]), other)
                for other in records
                if other is not rec and other["position"] and "region" in other["props"]
            ),
            key=lambda pair: pair[0],
        )
        if near and near[0][0] <= WIKIDATA_SAME_SITE_KM:
            km, other = near[0]
            rec["props"]["region"] = rec["props"]["site"] = other["props"]["region"]
            rec["props"]["regionSrc"] = ""
            rec["props"]["siteNote"] = (
                f"Wikidata gives this item no location; it is grouped with the {other['props']['date'][0:4]} "
                f"test {km:.1f} km away"
            )
        else:
            rec["props"]["region"] = rec["props"]["regionSrc"] = rec["props"]["site"] = "North Korea"
    records.sort(key=lambda rec: rec["props"]["date"])
    return records


# ── Sites ─────────────────────────────────────────────────────────────────────

def site_stats(records: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Median position and spread of each region's located rows."""
    by_region: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in records:
        by_region[rec["props"]["region"]].append(rec)
    stats: dict[str, dict[str, Any]] = {}
    for region, recs in by_region.items():
        located = [rec["position"] for rec in recs if rec["position"]]
        entry: dict[str, Any] = {
            "region": region,
            "name": recs[0]["props"]["site"],
            "rows": len(recs),
            "located": len(located),
            "compact": False,
        }
        if located:
            median = (statistics.median(p[0] for p in located), statistics.median(p[1] for p in located))
            distances = sorted(haversine_km(median, p) for p in located)
            entry["median"] = median
            entry["p90Km"] = distances[min(len(distances) - 1, int(len(distances) * 0.9))]
            entry["compact"] = len(located) >= 2 and entry["p90Km"] <= COMPACT_KM
        stats[region] = entry
    return stats


def all_records(cached: bool) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    records = sipri_records(cached) + wikidata_records(cached)

    # Set aside coordinates that contradict the compact site named in the row.
    # The median is taken first, over every located row, and barely moves: the
    # rows set aside are 6 out of some 2,000.
    first_pass = site_stats(records)
    for rec in records:
        site = first_pass[rec["props"]["region"]]
        if rec["position"] is None or not site["compact"]:
            continue
        off = haversine_km(site["median"], rec["position"])
        if off > FAR_KM:
            props = rec["props"]
            props["noPos"] = "far"
            props["srcLat"], props["srcLng"] = rec["position"]
            props["offKm"] = round(off)
            rec["position"] = None
    return records, site_stats(records)


# ── Outputs ───────────────────────────────────────────────────────────────────

def build_nuclear_tests(cached: bool = False) -> None:
    records, _ = all_records(cached)
    records.sort(key=lambda rec: (rec["props"]["date"], rec["props"]["id"]))
    features = []
    for index, rec in enumerate(records):
        geometry = None
        if rec["position"]:
            lat, lng = rec["position"]
            geometry = {"type": "Point", "coordinates": [lng, lat]}
        features.append({"type": "Feature", "id": index, "geometry": geometry, "properties": rec["props"]})
    write_geojson(OUT / "nuclear-tests.geojson", features)

    by_ds = Counter(rec["props"]["ds"] for rec in records)
    no_pos = Counter(rec["props"].get("noPos", "drawn") for rec in records)
    print(f"    rows: {by_ds['sipri']:,} SIPRI/FOA + {by_ds['wikidata']} Wikidata = {len(records):,}")
    print(f"    located {no_pos['drawn']:,} · 0,0 in the source {no_pos['zero']} · far from their site {no_pos['far']}")
    for rec in records:
        p = rec["props"]
        if p.get("noPos") == "far":
            print(f"      far: {p['date']} {p['id']} {p.get('name', '(unnamed)')} · {p['region']} · "
                  f"printed {p['srcLat']}, {p['srcLng']} · {p['offKm']:,} km from the site median")
    renamed = Counter((r["props"]["regionSrc"], r["props"]["region"]) for r in records
                      if r["props"]["ds"] == "sipri" and r["props"]["regionSrc"] != r["props"]["region"])
    print(f"    region spellings normalised: {len(renamed)} spellings, {sum(renamed.values())} rows")
    print("    by country: " + ", ".join(f"{c} {n:,}" for c, n in Counter(r['props']['country'] for r in records).most_common()))


def build_nuclear_test_sites(cached: bool = False) -> None:
    records, stats = all_records(cached)
    features = []
    for site in sorted(stats.values(), key=lambda s: -s["rows"]):
        if not site["compact"]:
            continue
        lat, lng = site["median"]
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lng, 4), round(lat, 4)]},
            "properties": {
                "region": site["region"],
                "name": site["name"],
                "rows": site["rows"],
                "located": site["located"],
                "p90Km": round(site["p90Km"], 1),
            },
        })
    write_geojson(OUT / "nuclear-test-sites.geojson", features)
    for f in features:
        p = f["properties"]
        print(f"      {p['name']:<48} rows {p['rows']:>4} · located {p['located']:>4} · "
              f"90 % within {p['p90Km']:>5} km · label at {f['geometry']['coordinates']}")
    wide = [s for s in stats.values() if not s["compact"]]
    print(f"    {len(features)} compact sites labelled; {len(wide)} regions not labelled "
          f"({sum(s['rows'] for s in wide)} rows: single rows or areas wider than {COMPACT_KM:.0f} km)")


def main() -> None:
    cached = "--cached" in sys.argv[1:]
    print("Building nuclear-tests datasets…")
    build_nuclear_tests(cached)
    build_nuclear_test_sites(cached=True)  # the first build has just fetched both sources
    print("Done.")


if __name__ == "__main__":
    main()
