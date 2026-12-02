#!/usr/bin/env python3
"""
Reproducible data pipeline for the `refugee-flows` view — Refugee Flows, 1980–2025:
  1. public/data/refugee-flows.json      (15,533 origin → asylum pairs of 1,000 people or more, 1980 to mid-2026)
  2. public/data/refugee-countries.json  (209 countries: one point each, with refugees hosted and refugees abroad by year)
  3. public/data/refugee-notes.json      (230 of UNHCR's own footnotes on its refugee figures, 2015 to mid-2026)

Run from the repo root:
    python3 pipelines/build_refugee_flows.py            # download what is missing, then build
    python3 pipelines/build_refugee_flows.py --refresh  # download everything again, then build

Sources (all retrieved 2026-12-02)
  UNHCR Refugee Population Statistics Database, bulk file on the Humanitarian Data Exchange (HDX)
    https://data.humdata.org/dataset/unhcr-population-data-for-world
    resource `end_year_population_totals_residing_world.csv` (7.6 MB, 145,098 rows, years 1951–2026,
    last modified 2026-11-24). Its download URL is read from the dataset's metadata:
    https://data.humdata.org/api/3/action/package_show?id=unhcr-population-data-for-world
    Licence, as the dataset's own licence field gives it: `cc-by-igo`, "Creative Commons Attribution for
    Intergovernmental Organisations (CC BY-IGO)", http://creativecommons.org/licenses/by/3.0/igo/legalcode
    (CC BY 3.0 IGO).
    The 2026 rows are mid-year figures (30 June 2026). Three things say so: the dataset's `dataset_date`
    ends on 2026-06-30; UNHCR's methodology page lists "17 November 2026 — Mid-year statistics for 2026";
    and UNHCR's footnote on Lebanon gives "At mid-2026, 889,600 … Syrians", where the file has 889,625.
  UNHCR Refugee Statistics API (https://api.unhcr.org/docs/refugee-statistics.html)
    https://api.unhcr.org/population/v1/footnotes/   UNHCR's footnotes, by year, population type and country
    https://api.unhcr.org/population/v1/unrwa/       Palestine refugees registered with UNRWA, by host and year
    https://api.unhcr.org/population/v1/countries/   UNHCR's own country names, to check the vendored notes
    Licence: CC BY 4.0, under UNHCR's Terms of Use for Datasets
    (https://www.unhcr.org/what-we-do/data-and-publications/data-and-statistics/terms-use-datasets, read
    2026-12-02), which ask for the attribution "UNHCR Refugee Population Statistics Database", for the
    URL of those terms beside any link to the data, and for no suggestion that UNHCR endorses the use.
    Clause 6 says third-party data may carry other conditions, given in the metadata where they apply;
    the UNRWA endpoint gives none. The UNRWA figures are shown in the inspector only and never drawn.
  Natural Earth 1:10m Admin 0 – Countries and Admin 0 – Map Units, v5.1.2 (public domain)
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_map_units.geojson
    The same files and the same rule as pipelines/build_coffee_trade_flows.py: each country's point is
    Natural Earth's label point (`LABEL_X`, `LABEL_Y`). Here the join is on ISO 3166-1 alpha-3
    (`ISO_A3_EH`, else `ISO_A3`). The map-units file supplies Guadeloupe and French Guiana.

Vendored input (pipelines/refugee-flows/)
  country-notes.csv   A remark on what a country code covers, each row with the UNHCR page it comes
                      from. The pipeline checks the quoted name against UNHCR's country list.

Rules
  - The figure is the `Refugees` column: refugees under UNHCR's mandate, a stock at the end of the year
    (at 30 June for 2026). UNHCR's definition includes people in refugee-like situations.
  - `Other people in need of international protection` is kept beside it, for the view's toggle.
  - Asylum-seekers, internally displaced persons, stateless persons, others of concern and host
    communities are not used.
  - A pair is written when origin and asylum are two different countries and it holds 1,000 refugees
    or more, or 1,000 or more once the other people in need of international protection are added.
  - UNHCR's two non-ISO origin codes have no place on a map: `UKN` (Various / unknown) and `STA`
    (Stateless). Those refugees are counted in the host country's total and get no arc.
  - Rows whose origin and asylum codes are the same, and rows whose asylum is `UKN`, get no arc either.
    The first are counted in the host total, the second are reported per year in `years`.
  - Years before 1980 are left out: the origin is unknown for 100 % of refugees in 1951 and 52 % in 1970.
"""

from __future__ import annotations

import csv
import functools
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

RAW = ROOT / "pipelines" / "raw" / "refugee-flows"
VENDORED = ROOT / "pipelines" / "refugee-flows"

UA = "map-pipeline/1.0"

HDX_DATASET = "unhcr-population-data-for-world"
HDX_PAGE = f"https://data.humdata.org/dataset/{HDX_DATASET}"
HDX_PACKAGE = f"https://data.humdata.org/api/3/action/package_show?id={HDX_DATASET}"
HDX_RESOURCE = "end_year_population_totals_residing_world.csv"

API = "https://api.unhcr.org/population/v1/"
API_DOCS = "https://api.unhcr.org/docs/refugee-statistics.html"
UNHCR_TERMS = "https://www.unhcr.org/what-we-do/data-and-publications/data-and-statistics/terms-use-datasets"
UNHCR_METHODOLOGY = "https://www.unhcr.org/refugee-statistics/methodology/"
UNHCR_ATTRIBUTION = "UNHCR Refugee Population Statistics Database"  # the wording UNHCR's terms ask for

NE_BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
NE_FILES = ("ne_10m_admin_0_countries.geojson", "ne_10m_admin_0_map_units.geojson")

FIRST_YEAR = 1980
FLOOR = 1000  # smallest pair kept in refugee-flows.json; the view's slider starts here
UNKNOWN = "UKN"  # UNHCR: Various / unknown
STATELESS = "STA"  # UNHCR: Stateless
NO_POINT = (UNKNOWN, STATELESS)

COL_REFUGEES = "Refugees"
COL_OTHER = "Other people in need of international protection"

# Population types of a footnote that bear on the `Refugees` column, and on the other column.
NOTE_TYPES_REFUGEES = {"REF", "ROC"}  # refugees; people in a refugee-like situation
NOTE_TYPES_OTHER = {"OIP"}

# Set by main() from --refresh: download every source again.
REFRESH = False


def fetch_json(url: str, timeout: int = 60) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download(url: str, path: Path, timeout: int = 120) -> None:
    """Stream a download to disk through a .part file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp, part.open("wb") as fh:
        while chunk := resp.read(1 << 20):
            fh.write(chunk)
    part.replace(path)
    print(f"  ↓ {path.relative_to(ROOT)} ({path.stat().st_size / 1e6:.1f} MB)")


def write_json(path: Path, payload: dict[str, Any], summary: str) -> None:
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({summary}, {kb:.1f} KB)")


def cached(name: str, url: str) -> Path:
    """A raw file under pipelines/raw/refugee-flows/, downloaded when missing or on --refresh."""
    path = RAW / name
    if REFRESH or not path.exists():
        download(url, path)
        time.sleep(1)  # one request after another, never a burst
    return path


def retrieved(path: Path) -> str:
    return date.fromtimestamp(path.stat().st_mtime).isoformat()


def long_date(iso: str) -> str:
    day = date.fromisoformat(iso)
    return f"{day.day} {day:%B} {day.year}"


def number(raw: str) -> int:
    return int(raw) if raw else 0


# ── Sources ──────────────────────────────────────────────────────────────────


@functools.lru_cache(maxsize=None)
def load_hdx() -> dict[str, Any]:
    """The HDX dataset's metadata: its licence field, its reference period and the CSV's address."""
    package = json.loads(cached("hdx-package.json", HDX_PACKAGE).read_text(encoding="utf-8"))["result"]
    resource = next(r for r in package["resources"] if (r.get("download_url") or r["url"]).endswith(HDX_RESOURCE))
    period = re.fullmatch(r"\[(\d{4}-\d{2}-\d{2})T\S+ TO (\d{4}-\d{2}-\d{2})T\S+\]", package["dataset_date"])
    if not period:
        raise SystemExit(f"Unexpected dataset_date {package['dataset_date']!r}")
    return {
        "title": package["title"],
        "licenceId": package["license_id"],
        "licenceTitle": package["license_title"],
        "licenceUrl": package["license_url"],
        "source": package["dataset_source"],
        "periodEnd": period.group(2),
        "csvUrl": resource.get("download_url") or resource["url"],
        "csvModified": resource["last_modified"][:10],
    }


@functools.lru_cache(maxsize=None)
def load_population() -> dict[str, Any]:
    """Every row of the CSV from FIRST_YEAR on: {(year, origin, asylum): (refugees, other)}."""
    hdx = load_hdx()
    path = cached(HDX_RESOURCE, hdx["csvUrl"])
    rows: dict[tuple[int, str, str], tuple[int, int]] = {}
    names: dict[str, str] = {}
    total_rows = 0
    years: set[int] = set()
    with path.open(encoding="utf-8-sig", newline="") as fh:
        for r in csv.DictReader(fh):
            total_rows += 1
            year = int(r["Year"])
            years.add(year)
            origin, asylum = r["Country of Origin Code"], r["Country of Asylum Code"]
            for code, name in ((origin, r["Country of Origin Name"]), (asylum, r["Country of Asylum Name"])):
                if names.setdefault(code, name) != name:
                    raise SystemExit(f"Code {code} names two places: {names[code]!r} and {name!r}")
            if year < FIRST_YEAR:
                continue
            key = (year, origin, asylum)
            if key in rows:
                raise SystemExit(f"Duplicate row {key}")
            rows[key] = (number(r[COL_REFUGEES]), number(r[COL_OTHER]))

    last_year = max(years)
    period_end = date.fromisoformat(hdx["periodEnd"])
    if period_end.year != last_year:
        raise SystemExit(f"HDX reference period ends {hdx['periodEnd']} but the file's last year is {last_year}")
    # A reference period that stops before 31 December makes the last year a part-year figure.
    mid_year = last_year if (period_end.month, period_end.day) != (12, 31) else None
    return {
        "rows": rows,
        "names": names,
        "rowsInFile": total_rows,
        "fileYears": [min(years), last_year],
        "years": list(range(FIRST_YEAR, last_year + 1)),
        "midYear": mid_year,
        "asOf": hdx["periodEnd"],
        "retrieved": retrieved(path),
    }


@functools.lru_cache(maxsize=None)
def load_points() -> dict[str, dict[str, Any]]:
    """Natural Earth label point, short name and UN region per ISO 3166-1 alpha-3 code."""

    def code_of(props: dict[str, Any]) -> str | None:
        for key in ("ISO_A3_EH", "ISO_A3"):
            value = props.get(key)
            if isinstance(value, str) and len(value) == 3 and value.isalpha():
                return value
        return None

    points: dict[str, dict[str, Any]] = {}
    for filename in NE_FILES:  # countries first; map units only fill the gaps
        path = cached(filename, NE_BASE + filename)
        by_code: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for feature in json.loads(path.read_text(encoding="utf-8"))["features"]:
            props = feature["properties"]
            code = code_of(props)
            if code is not None:
                by_code[code].append(props)
        for code, candidates in by_code.items():
            if code in points:
                continue
            # Several features can share a code (France and Clipperton Island): take the populous one.
            props = max(candidates, key=lambda p: p.get("POP_EST") or 0)
            points[code] = {
                "lon": round(float(props["LABEL_X"]), 3),
                "lat": round(float(props["LABEL_Y"]), 3),
                "label": props["NAME"],
                "region": props["REGION_UN"],
                "subregion": props["SUBREGION"],
                "file": filename,
            }
    return points


def api_items(name: str, endpoint: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    """Every item of a paged UNHCR API query, each page cached as its own raw file."""
    items: list[dict[str, Any]] = []
    page, pages = 1, 1
    while page <= pages:
        query = urllib.parse.urlencode({**params, "limit": 1000, "page": page})
        path = cached(f"{name}-p{page}.json", f"{API}{endpoint}/?{query}")
        payload = json.loads(path.read_text(encoding="utf-8"))
        items.extend(payload["items"])
        pages = int(payload.get("maxPages") or 1)
        page += 1
    return items


def load_vendored(name: str) -> list[dict[str, str]]:
    with (VENDORED / name).open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def source_meta() -> dict[str, Any]:
    hdx, pop = load_hdx(), load_population()
    licence = "CC BY 3.0 IGO"
    if hdx["licenceId"] != "cc-by-igo" or "/by/3.0/igo/" not in hdx["licenceUrl"]:
        raise SystemExit(f"HDX licence changed: {hdx['licenceId']} {hdx['licenceUrl']}")
    first, last = pop["fileYears"]
    end_year = last - 1 if pop["midYear"] else last
    coverage = f"End-year figures {first}–{end_year}"
    if pop["midYear"]:
        coverage += f" and mid-{pop['midYear']} figures"
    return {
        "attribution": UNHCR_ATTRIBUTION,
        "citation": (
            f"{UNHCR_ATTRIBUTION}. {coverage}, file of {long_date(hdx['csvModified'])}, retrieved from the "
            f"Humanitarian Data Exchange on {long_date(pop['retrieved'])}. {HDX_PAGE} Licence: {licence}."
        ),
        "url": HDX_PAGE,
        "licence": licence,
        "licenceTitle": hdx["licenceTitle"],
        "licenceUrl": hdx["licenceUrl"],
        "termsUrl": UNHCR_TERMS,
        "methodologyUrl": UNHCR_METHODOLOGY,
        "recordUrl": f"{API}population/?cf_type=ISO",
        "retrieved": pop["retrieved"],
        "fileModified": hdx["csvModified"],
        "years": [pop["years"][0], pop["years"][-1]],
        "midYear": pop["midYear"],
        "asOf": pop["asOf"],
        "floor": FLOOR,
        "columns": {"refugees": COL_REFUGEES, "other": COL_OTHER},
    }


# ── 1. Flows ─────────────────────────────────────────────────────────────────


def is_pair(origin: str, asylum: str) -> bool:
    """Two different countries that both have a place on the map."""
    return origin != asylum and origin not in NO_POINT and asylum not in NO_POINT


def build_refugee_flows() -> None:
    print("1. UNHCR end-year totals — origin → asylum pairs...")
    pop = load_population()
    rows, years = pop["rows"], pop["years"]

    fields = (
        "refugees", "pairs", "kept", "keptRefugees", "small", "unknownOrigin", "stateless",
        "sameCode", "noAsylum", "other", "otherPairs", "otherKept", "otherOrigins",
    )  # fmt: skip
    stats: dict[int, dict[str, Any]] = {y: {f: 0 for f in fields} for y in years}
    other_origins: dict[int, dict[str, int]] = {y: defaultdict(int) for y in years}
    records: list[list[Any]] = []
    for (year, origin, asylum), (refugees, other) in rows.items():
        s = stats[year]
        s["refugees"] += refugees
        s["other"] += other
        if other:
            other_origins[year][origin] += other
        if asylum == UNKNOWN:
            s["noAsylum"] += refugees
        elif origin == UNKNOWN:
            s["unknownOrigin"] += refugees
        elif origin == STATELESS:
            s["stateless"] += refugees
        elif origin == asylum:
            s["sameCode"] += refugees
        else:
            if refugees > 0:
                s["pairs"] += 1
            if refugees >= FLOOR:
                s["kept"] += 1
                s["keptRefugees"] += refugees
            else:
                s["small"] += refugees
        if is_pair(origin, asylum):
            if other > 0:
                s["otherPairs"] += 1
            if refugees >= FLOOR or refugees + other >= FLOOR:
                if other > 0:
                    s["otherKept"] += other
                records.append([year, origin, asylum, refugees] + ([other] if other else []))

    for y in years:
        s = stats[y]
        parts = s["keptRefugees"] + s["small"] + s["unknownOrigin"] + s["stateless"] + s["sameCode"] + s["noAsylum"]
        if parts != s["refugees"]:
            raise SystemExit(f"{y}: the parts add to {parts:,}, the Refugees column to {s['refugees']:,}")
        s["otherOrigins"] = dict(sorted(other_origins[y].items(), key=lambda kv: -kv[1]))
    records.sort(key=lambda rec: (rec[0], -(rec[3] + (rec[4] if len(rec) > 4 else 0)), rec[1], rec[2]))

    payload = {
        "meta": {
            **source_meta(),
            "record": ["year", "originISO3", "asylumISO3", "refugees", "other (left out when 0)"],
            "yearStats": {
                "refugees": "the whole Refugees column for the year",
                "pairs": "origin → asylum pairs above zero, both countries known and different",
                "kept": f"the pairs of {FLOOR:,} refugees or more",
                "keptRefugees": "refugees in the kept pairs",
                "small": f"refugees in pairs under {FLOOR:,}",
                "unknownOrigin": "refugees whose origin is UKN (Various / unknown), counted in the host total",
                "stateless": "refugees whose origin is STA (Stateless), counted in the host total",
                "sameCode": "refugees whose origin and asylum codes are the same, counted in the host total",
                "noAsylum": "refugees whose country of asylum is UKN: on no arc and in no host total",
                "other": "the whole Other people in need of international protection column",
                "otherPairs": "pairs with other people in need of international protection above zero",
                "otherKept": "other people in need of international protection in the written pairs",
                "otherOrigins": "the other column by origin code",
            },
        },
        "years": {str(y): stats[y] for y in years},
        "flows": records,
    }
    write_json(OUT / "refugee-flows.json", payload, f"{len(records):,} pairs")

    by_refugees = sum(s["kept"] for s in stats.values())
    all_years_kept = sum(
        1
        for (_, origin, asylum), (refugees, _) in rows.items()
        if origin != asylum and refugees >= FLOOR
    )
    print(
        f"     source: {pop['rowsInFile']:,} rows, years {pop['fileYears'][0]}–{pop['fileYears'][1]}; "
        f"{len(rows):,} rows from {FIRST_YEAR}"
    )
    print(
        f"     from {FIRST_YEAR}: {all_years_kept:,} rows of {FLOOR:,} refugees or more with origin ≠ asylum "
        f"(UKN and STA origins included); {by_refugees:,} between two known countries; "
        f"{len(records) - by_refugees:,} more reach {FLOOR:,} only with the other column; {len(records):,} written"
    )
    for y in (1980, 1990, 1994, 2000, 2015, years[-3], years[-2], years[-1]):
        s = stats[y]
        share = 100 * s["unknownOrigin"] / s["refugees"]
        others = ", ".join(f"{k} {v:,}" for k, v in list(s["otherOrigins"].items())[:3]) or "none"
        print(
            f"     {y}: {s['refugees']:,} refugees, {s['kept']} pairs ≥ {FLOOR:,} hold {s['keptRefugees']:,}; "
            f"unknown origin {s['unknownOrigin']:,} ({share:.1f} %), stateless {s['stateless']:,}, "
            f"same code {s['sameCode']:,}, no asylum country {s['noAsylum']:,}; other column {s['other']:,} ({others})"
        )
    only_ven = [y for y in years if set(stats[y]["otherOrigins"]) == {"VEN"}]
    print(f"     other column holds Venezuelans only in: {only_ven[0]}–{only_ven[-1]}" if only_ven else "")
    if pop["midYear"]:
        print(f"     {pop['midYear']} is a mid-year figure (as of {pop['asOf']}); the view labels it so")


# ── 2. Countries ─────────────────────────────────────────────────────────────


def sparse(values: dict[int, int]) -> dict[str, int]:
    return {str(y): v for y, v in sorted(values.items()) if v}


def load_unrwa(years: list[int]) -> dict[str, Any]:
    """Palestine refugees registered with UNRWA, by host and year, as UNHCR's API republishes them."""
    items = api_items(
        "unhcr-unrwa", "unrwa", {"yearFrom": years[0], "yearTo": years[-1], "coo_all": "true", "coa_all": "true"}
    )
    hosts: dict[str, dict[int, int]] = defaultdict(dict)
    unplaced: dict[int, int] = {}
    totals: dict[int, int] = defaultdict(int)
    for item in items:
        year, total = int(item["year"]), int(item["total"])
        totals[year] += total
        code = (item.get("coa_iso") or "").strip()
        if len(code) == 3 and code not in ("UNK", UNKNOWN):
            hosts[code][year] = total
        else:
            unplaced[year] = unplaced.get(year, 0) + total
    return {"hosts": hosts, "unplaced": unplaced, "totals": dict(totals), "rows": len(items)}


def build_refugee_countries() -> None:
    print("2. Country points (Natural Earth) with refugees hosted and refugees abroad by year...")
    pop = load_population()
    rows, years, names = pop["rows"], pop["years"], pop["names"]
    points = load_points()

    host: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    host_unknown: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    host_stateless: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    host_same: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    host_other: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    abroad: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    abroad_other: dict[str, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    for (year, origin, asylum), (refugees, other) in rows.items():
        if asylum != UNKNOWN:
            host[asylum][year] += refugees
            host_other[asylum][year] += other
            if origin == UNKNOWN:
                host_unknown[asylum][year] += refugees
            elif origin == STATELESS:
                host_stateless[asylum][year] += refugees
            elif origin == asylum:
                host_same[asylum][year] += refugees
        if origin not in NO_POINT and origin != asylum:
            abroad[origin][year] += refugees
            abroad_other[origin][year] += other

    unrwa = load_unrwa(years)
    api_names = {c["iso"]: c["name"] for c in api_items("unhcr-countries", "countries", {}) if c.get("iso")}
    notes = {r["iso3"]: r for r in load_vendored("country-notes.csv")}
    for code, row in notes.items():
        if api_names.get(code) != row["unhcr_name"]:
            raise SystemExit(f"country-notes.csv: UNHCR names {code} {api_names.get(code)!r}, not {row['unhcr_name']!r}")

    countries: list[dict[str, Any]] = []
    dropped: list[str] = []
    for code in sorted(names):
        if code in NO_POINT:
            continue
        hosted, out = host.get(code, {}), abroad.get(code, {})
        has_unrwa = code in unrwa["hosts"]
        if not (any(hosted.values()) or any(out.values()) or any(host_other.get(code, {}).values())
                or any(abroad_other.get(code, {}).values()) or has_unrwa):  # fmt: skip
            dropped.append(names[code])
            continue
        if code not in points:
            raise SystemExit(f"No Natural Earth point for {names[code]!r} ({code})")
        point = points[code]
        entry: dict[str, Any] = {
            "iso3": code,
            "name": names[code],
            # UNHCR's own name where it is short enough for a map label, else Natural Earth's short name.
            "label": names[code] if len(names[code]) <= 12 else point["label"],
            "lon": point["lon"],
            "lat": point["lat"],
            "region": point["region"],
            "subregion": point["subregion"],
        }
        if any(hosted.values()):
            entry["host"] = [hosted.get(y, 0) for y in years]
        if any(out.values()):
            entry["abroad"] = [out.get(y, 0) for y in years]
        for key, table in (
            ("hostUnknown", host_unknown),
            ("hostStateless", host_stateless),
            ("hostSame", host_same),
            ("hostOther", host_other),
            ("abroadOther", abroad_other),
        ):
            values = sparse(table.get(code, {}))
            if values:
                entry[key] = values
        if has_unrwa:
            entry["unrwa"] = sparse(unrwa["hosts"][code])
        if code in notes:
            entry["note"] = notes[code]["note"]
            entry["noteSource"] = notes[code]["source"]
        countries.append(entry)

    for year in years:  # every refugee with a known asylum country is in exactly one host total
        hosted = sum(c["host"][year - years[0]] for c in countries if "host" in c)
        expected = sum(r for (y, _, a), (r, _) in rows.items() if y == year and a != UNKNOWN)
        if hosted != expected:
            raise SystemExit(f"{year}: host totals add to {hosted:,}, the source to {expected:,}")

    unrwa_url = f"{API}unrwa/"
    payload = {
        "meta": {
            **source_meta(),
            "points": "Natural Earth 1:10m Admin 0 label points (LABEL_X, LABEL_Y), v5.1.2, public domain",
            "pointsUrl": "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
            "fields": {
                "name": "the country's name in UNHCR's file",
                "label": "that name when it has 12 characters or fewer, else Natural Earth's short name",
                "host": "refugees under UNHCR's mandate in the country, every origin, one value per year",
                "abroad": "refugees from the country in every other country, one value per year",
                "hostUnknown": "of host: origin UKN (Various / unknown), by year",
                "hostStateless": "of host: origin STA (Stateless), by year",
                "hostSame": "of host: origin code the same as the asylum code, by year",
                "hostOther": "other people in need of international protection in the country, by year",
                "abroadOther": "other people in need of international protection from the country, by year",
                "unrwa": "Palestine refugees registered with UNRWA in the country, by year: not in host",
                "note": "what the code covers, from the vendored country-notes.csv",
            },
            "unrwa": {
                "citation": (
                    f"UNRWA registered Palestine refugees, as published in the {UNHCR_ATTRIBUTION} "
                    f"({unrwa_url}), accessed {long_date(retrieved(RAW / 'unhcr-unrwa-p1.json'))}."
                ),
                "url": unrwa_url,
                "total": sparse(unrwa["totals"]),
                "noHost": sparse(unrwa["unplaced"]),
            },
        },
        "countries": countries,
    }
    write_json(OUT / "refugee-countries.json", payload, f"{len(countries):,} countries")

    used = {c["iso3"] for c in countries}
    from_map_units = sorted(c["name"] for c in countries if points[c["iso3"]]["file"] == NE_FILES[1])
    hosts = sum(1 for c in countries if "host" in c)
    origins = sum(1 for c in countries if "abroad" in c)
    print(
        f"     source: {len(names)} codes in the file, {len(NO_POINT)} of them without a place "
        f"({', '.join(NO_POINT)}); {len(countries)} written, {hosts} as hosts, {origins} as origins"
    )
    print(f"     dropped (no refugees from {FIRST_YEAR} on): {', '.join(dropped) or 'none'}")
    print(f"     points from the map-units file: {', '.join(from_map_units) or 'none'}")
    print(f"     notes: {', '.join(sorted(used & set(notes))) or 'none'}")
    for y in (years[-3], years[-1]):
        places = ", ".join(f"{code} {table[y]:,}" for code, table in sorted(unrwa["hosts"].items()) if y in table)
        print(
            f"     UNRWA {y}: {unrwa['totals'][y]:,} registered Palestine refugees ({places}; "
            f"no host given {unrwa['unplaced'].get(y, 0):,}); {unrwa['rows']} source rows"
        )


# ── 3. Notes ─────────────────────────────────────────────────────────────────


def note_years(raw: str, first: int, last: int) -> list[int]:
    """'2015 - 2018, 2020, 2024' → [2015, 2016, 2017, 2018, 2020, 2024], kept to the view's years."""
    found: set[int] = set()
    for part in raw.split(","):
        bounds = [int(v) for v in re.findall(r"\d{4}", part)]
        if len(bounds) == 1:
            found.add(bounds[0])
        elif len(bounds) == 2:
            found.update(range(bounds[0], bounds[1] + 1))
        else:
            raise SystemExit(f"Unexpected footnote years {raw!r}")
    return sorted(y for y in found if first <= y <= last)


def build_refugee_notes() -> None:
    print("3. UNHCR footnotes on its refugee figures...")
    pop = load_population()
    years = pop["years"]
    items = api_items(
        "unhcr-footnotes", "footnotes", {"yearFrom": years[0], "yearTo": years[-1], "coo_all": "true", "coa_all": "true"}
    )
    notes: list[dict[str, Any]] = []
    skipped_type = skipped_place = 0
    for item in items:
        types = {t.strip() for t in item["population_type"].split(",") if t.strip()}
        about = ("R" if types & NOTE_TYPES_REFUGEES else "") + ("O" if types & NOTE_TYPES_OTHER else "")
        if not about:
            skipped_type += 1
            continue
        origin, asylum = (item.get("coo_iso") or "").strip(), (item.get("coa_iso") or "").strip()
        if not origin and not asylum:
            skipped_place += 1  # a definition that belongs to no country; the legend covers it
            continue
        spans = note_years(item["year"], years[0], years[-1])
        if not spans:
            continue
        note: dict[str, Any] = {"years": spans, "about": about, "text": " ".join(item["footnote"].split())}
        if asylum:
            note["asylum"] = asylum
        if origin:
            note["origin"] = origin
        notes.append(note)
    notes.sort(key=lambda n: (n["years"][0], n.get("asylum", ""), n.get("origin", ""), n["text"]))

    accessed = retrieved(RAW / "unhcr-footnotes-p1.json")
    payload = {
        "meta": {
            "attribution": UNHCR_ATTRIBUTION,
            "citation": (
                f"{UNHCR_ATTRIBUTION}, footnotes ({API}footnotes/), accessed {long_date(accessed)}. "
                f"Licence: CC BY 4.0. Terms of Use for Datasets: {UNHCR_TERMS}"
            ),
            "url": f"{API}footnotes/",
            "docs": API_DOCS,
            "licence": "CC BY 4.0",
            "licenceUrl": "https://creativecommons.org/licenses/by/4.0/",
            "termsUrl": UNHCR_TERMS,
            "retrieved": accessed,
            "fields": {
                "years": "the years UNHCR attaches the footnote to",
                "about": "R = the Refugees column (refugees and people in a refugee-like situation), "
                "O = other people in need of international protection",
                "asylum": "ISO3 of the country of asylum the footnote is filed under, when it names one",
                "origin": "ISO3 of the country of origin the footnote is filed under, when it names one",
                "text": "the footnote, as UNHCR wrote it",
            },
        },
        "notes": notes,
    }
    write_json(OUT / "refugee-notes.json", payload, f"{len(notes):,} footnotes")
    first_year = min(n["years"][0] for n in notes)
    print(
        f"     source: {len(items)} footnotes for {years[0]}–{years[-1]}; {skipped_type} about other population "
        f"types and {skipped_place} without a country left out; {len(notes)} written, the earliest for {first_year}"
    )


def main() -> None:
    global REFRESH
    REFRESH = "--refresh" in sys.argv[1:]
    print("=== Building refugee-flows datasets ===")
    build_refugee_flows()
    build_refugee_countries()
    build_refugee_notes()
    pop = load_population()
    print(
        f"  The view hardcodes its year slider: {pop['years'][0]}–{pop['years'][-1]}"
        + (f", with {pop['midYear']} labelled mid-year" if pop["midYear"] else "")
    )
    print("=== All refugee-flows datasets completed ===")


if __name__ == "__main__":
    main()
