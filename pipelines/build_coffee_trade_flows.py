#!/usr/bin/env python3
"""
Reproducible data pipeline for the `coffee-trade-flows` view — Green Coffee Trade Flows:
  1. public/data/coffee-flows.json      (35,177 importer-reported green-coffee flows of 100 t or more, 1986–2024)
  2. public/data/coffee-countries.json  (212 FAOSTAT areas: one point each, with imports, outflow and production by year)

Run from the repo root:
    python3 pipelines/build_coffee_trade_flows.py            # download what is missing, extract the coffee rows, build
    python3 pipelines/build_coffee_trade_flows.py --cached   # rebuild from the extracted coffee rows, no download

Sources (all retrieved 2026-12-02)
  FAOSTAT Detailed Trade Matrix (dataset TM, last updated 2025-12-23)
    https://bulks-faostat.fao.org/production/Trade_DetailedTradeMatrix_E_All_Data_(Normalized).zip
    Licence: CC BY 4.0, FAO Statistical Database Terms of Use
    (https://www.fao.org/contact-us/terms/db-terms-of-use/en/).
    The zip is 421 MB and holds one 8.49 GB CSV. It is streamed, never extracted: only the
    322,868 rows of item 656 `Coffee, green` are kept, in pipelines/raw/faostat/coffee-green-trade.csv.
  FAOSTAT Crops and Livestock Products (dataset QCL, last updated 2025-12-31)
    https://bulks-faostat.fao.org/production/Production_Crops_Livestock_E_All_Data_(Normalized).zip
    Licence: CC BY 4.0, same terms. 20,209 `Coffee, green` rows, of which 6,979 are `Production`.
  FAOSTAT bulk catalogue (dataset names and update dates for the citation)
    https://bulks-faostat.fao.org/production/datasets_E.json
  Natural Earth 1:10m Admin 0 – Countries and Admin 0 – Map Units, v5.1.2 (public domain)
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_map_units.geojson
    Each country's point is Natural Earth's label point (`LABEL_X`, `LABEL_Y`), joined on the M49 code
    (`ISO_N3_EH`, else `ISO_N3`). The map-units file supplies the six areas that have no feature of
    their own in the countries file: Guadeloupe, Martinique, Réunion, French Guiana, Bouvet Island, Tokelau.

FAO asks for this citation, which both outputs carry in `meta.citations`:
    FAO. [year of last update]. FAOSTAT: [dataset]. [Accessed on DD Month YYYY]. [URL] Licence: CC-BY-4.0.
Its terms bar use that promotes a commercial enterprise or implies FAO endorsement.

Vendored inputs (pipelines/coffee-trade-flows/)
  historical-areas.csv     FAOSTAT areas that no longer exist, each plotted at a successor's point.
  production-suspect.csv   Production figures the view must not size a bubble from, with the reason.

Rules
  - Quantities are `Import quantity` in tonnes, as reported by the importing country. The origin is the
    partner the importer names. Exporter-reported rows (`Export quantity`) are not used.
  - Rows where reporter and partner are the same area are dropped (88 rows).
  - Region totals (area code 5000 and above) and the aggregate `China` (area code 351) are left out.
    `China, mainland` (M49 156), Hong Kong, Macao and Taiwan stay separate, as FAOSTAT reports them.
  - An area "grows coffee" in a year when FAOSTAT gives it a production above zero that year. A year with
    no production row at all takes the nearest earlier row (Nicaragua has none for 2024); a `Missing value`
    row counts as no production (Spain from 1995).
"""

from __future__ import annotations

import csv
import functools
import io
import json
import sys
import urllib.request
import zipfile
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

RAW = ROOT / "pipelines" / "raw"
FAO_RAW = RAW / "faostat"
NE_RAW = RAW / "naturalearth"
VENDORED = ROOT / "pipelines" / "coffee-trade-flows"

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"

FAOSTAT_CATALOGUE = "https://bulks-faostat.fao.org/production/datasets_E.json"
FAOSTAT_BULK = "https://bulks-faostat.fao.org/production/"
DATASETS: dict[str, dict[str, str]] = {
    "trade": {
        "code": "TM",
        "zip": "Trade_DetailedTradeMatrix_E_All_Data_(Normalized).zip",
        "extract": "coffee-green-trade.csv",
        "page": "https://www.fao.org/faostat/en/#data/TM",
    },
    "production": {
        "code": "QCL",
        "zip": "Production_Crops_Livestock_E_All_Data_(Normalized).zip",
        "extract": "coffee-green-production.csv",
        "page": "https://www.fao.org/faostat/en/#data/QCL",
    },
}
NE_BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
NE_FILES = ("ne_10m_admin_0_countries.geojson", "ne_10m_admin_0_map_units.geojson")

ITEM_CODE = "656"
ITEM_NEEDLE = b'"Coffee, green"'
FLOOR_TONNES = 100  # smallest flow kept in coffee-flows.json; the view's slider starts here
REGION_TOTALS_FROM = 5000  # FAOSTAT area codes at and above this are region totals
CHINA_AGGREGATE = "351"  # mainland + Hong Kong + Macao + Taiwan

# Set by main() from --cached: reuse the extracted coffee rows instead of the zips.
USE_CACHED_EXTRACTS = False


def fetch_json(url: str, timeout: int = 30) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download(url: str, path: Path, timeout: int = 120) -> None:
    """Stream a large download to disk through a .part file."""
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


def m49(raw: str) -> int:
    """FAOSTAT writes M49 codes as text with a leading apostrophe: '076 -> 76."""
    return int(raw.lstrip("'"))


def fao_citation(dataset_name: str, date_update: str, retrieved: str, page: str) -> str:
    dataset = dataset_name.split(": ", 1)[-1]
    day = date.fromisoformat(retrieved)
    accessed = f"{day.day} {day:%B} {day.year}"
    return f"FAO. {date_update[:4]}. FAOSTAT: {dataset}. [Accessed on {accessed}]. {page} Licence: CC-BY-4.0."


def coffee_extract(kind: str) -> tuple[Path, dict[str, Any]]:
    """Return the extracted `Coffee, green` rows of one FAOSTAT bulk file, and what is known about it.

    The bulk CSV is read as a stream out of the zip. A missing zip is downloaded first.
    """
    spec = DATASETS[kind]
    extract = FAO_RAW / spec["extract"]
    info_path = extract.with_suffix(".meta.json")
    if USE_CACHED_EXTRACTS and extract.exists() and info_path.exists():
        return extract, json.loads(info_path.read_text(encoding="utf-8"))

    zip_path = FAO_RAW / spec["zip"]
    if not zip_path.exists():
        download(FAOSTAT_BULK + spec["zip"], zip_path)
    retrieved = date.fromtimestamp(zip_path.stat().st_mtime).isoformat()

    catalogue = fetch_json(FAOSTAT_CATALOGUE)["Datasets"]["Dataset"]
    entry = next(d for d in catalogue if d["DatasetCode"] == spec["code"])

    total = kept = 0
    flags: dict[str, str] = {}
    with zipfile.ZipFile(zip_path) as zf:
        data_member = next(i for i in zf.infolist() if i.filename.endswith("All_Data_(Normalized).csv"))
        with zf.open(data_member) as src, extract.open("wb") as dst:
            dst.write(src.readline())
            for line in src:
                total += 1
                if ITEM_NEEDLE in line:
                    dst.write(line)
                    kept += 1
        flags_member = next(i for i in zf.infolist() if i.filename.endswith("_Flags.csv"))
        with zf.open(flags_member) as src:
            for row in csv.reader(io.TextIOWrapper(src, encoding="utf-8")):
                if row and row[0] != "Flag":
                    flags[row[0].strip()] = row[1].strip()

    info = {
        "dataset": entry["DatasetName"],
        "dateUpdate": entry["DateUpdate"][:10],
        "retrieved": retrieved,
        "url": FAOSTAT_BULK + spec["zip"],
        "page": spec["page"],
        "rowsInFile": total,
        "coffeeRows": kept,
        "flags": flags,
    }
    info["citation"] = fao_citation(info["dataset"], info["dateUpdate"], retrieved, spec["page"])
    info_path.write_text(json.dumps(info, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"  ⇢ {extract.relative_to(ROOT)} ({kept:,} coffee rows of {total:,})")
    return extract, info


def is_country(area_code: str) -> bool:
    return int(area_code) < REGION_TOTALS_FROM and area_code != CHINA_AGGREGATE


@functools.lru_cache(maxsize=None)
def load_trade() -> dict[str, Any]:
    """Importer-reported quantities: {(year, origin, importer): (tonnes, flag)}."""
    extract, info = coffee_extract("trade")
    flows: dict[tuple[int, int, int], tuple[float, str]] = {}
    names: dict[int, str] = {}
    reporters: dict[int, set[int]] = defaultdict(set)
    coffee_rows = import_rows = self_rows = 0
    with extract.open(encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            if r["Item Code"] != ITEM_CODE:
                continue
            coffee_rows += 1
            if not (is_country(r["Reporter Country Code"]) and is_country(r["Partner Country Code"])):
                continue
            importer = m49(r["Reporter Country Code (M49)"])
            origin = m49(r["Partner Country Code (M49)"])
            for code, name in ((importer, r["Reporter Countries"]), (origin, r["Partner Countries"])):
                if names.setdefault(code, name) != name:
                    raise SystemExit(f"M49 {code} names two areas: {names[code]!r} and {name!r}")
            if r["Element"] != "Import quantity":
                continue
            if r["Unit"] != "t":
                raise SystemExit(f"Unexpected unit {r['Unit']!r} for Import quantity")
            import_rows += 1
            year = int(r["Year"])
            reporters[year].add(importer)
            if importer == origin:
                self_rows += 1
                continue
            key = (year, origin, importer)
            if key in flows:
                raise SystemExit(f"Duplicate flow {key}")
            flows[key] = (float(r["Value"]), r["Flag"])
    return {
        "info": info,
        "flows": flows,
        "names": names,
        "reporters": reporters,
        "coffeeRows": coffee_rows,
        "importRows": import_rows,
        "selfRows": self_rows,
    }


@functools.lru_cache(maxsize=None)
def load_production() -> dict[str, Any]:
    """Production in tonnes: {(m49, year): (tonnes or None, flag)}. None is FAOSTAT's `Missing value`."""
    extract, info = coffee_extract("production")
    prod: dict[tuple[int, int], tuple[float | None, str]] = {}
    names: dict[int, str] = {}
    skipped_aggregates = 0
    with extract.open(encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            if r["Item Code"] != ITEM_CODE or r["Element"] != "Production":
                continue
            if not is_country(r["Area Code"]):
                skipped_aggregates += 1
                continue
            if r["Unit"] != "t":
                raise SystemExit(f"Unexpected unit {r['Unit']!r} for Production")
            code = m49(r["Area Code (M49)"])
            names[code] = r["Area"]
            prod[(code, int(r["Year"]))] = (float(r["Value"]) if r["Value"] else None, r["Flag"])
    return {"info": info, "prod": prod, "names": names, "skippedAggregates": skipped_aggregates}


@functools.lru_cache(maxsize=None)
def load_points() -> dict[int, dict[str, Any]]:
    """Natural Earth label point, short name and UN region per M49 code."""

    def code_of(props: dict[str, Any]) -> int | None:
        for key in ("ISO_N3_EH", "ISO_N3"):
            try:
                value = int(props[key])
            except (TypeError, ValueError):
                continue
            if value > 0:
                return value
        return None

    points: dict[int, dict[str, Any]] = {}
    for filename in NE_FILES:  # countries first; map units only fill the gaps
        path = NE_RAW / filename
        if not path.exists():
            download(NE_BASE + filename, path)
        by_code: dict[int, list[dict[str, Any]]] = defaultdict(list)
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


def load_vendored(name: str) -> list[dict[str, str]]:
    with (VENDORED / name).open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def year_range() -> list[int]:
    years = sorted({year for (year, _, _) in load_trade()["flows"]})
    return list(range(years[0], years[-1] + 1))


def source_meta() -> dict[str, Any]:
    trade, production = load_trade()["info"], load_production()["info"]
    return {
        "item": "Coffee, green (FAOSTAT item 656)",
        "citations": {"trade": trade["citation"], "production": production["citation"]},
        "urls": {"trade": trade["page"], "production": production["page"]},
        "retrieved": {"trade": trade["retrieved"], "production": production["retrieved"]},
        "licence": "CC BY 4.0 (FAO Statistical Database Terms of Use)",
        "licenceUrl": "https://www.fao.org/contact-us/terms/db-terms-of-use/en/",
    }


def build_coffee_flows() -> None:
    print("1. FAOSTAT Detailed Trade Matrix — importer-reported green coffee flows...")
    trade = load_trade()
    flows = trade["flows"]
    years = year_range()

    stats: dict[int, dict[str, int]] = {
        y: {"reporters": 0, "pairs": 0, "tonnes": 0.0, "kept": 0, "keptTonnes": 0.0} for y in years  # type: ignore[dict-item]
    }
    positive_reporters: dict[int, set[int]] = defaultdict(set)
    records: list[list[Any]] = []
    for (year, origin, importer), (tonnes, flag) in flows.items():
        if tonnes <= 0:
            continue
        s = stats[year]
        s["pairs"] += 1
        s["tonnes"] += tonnes
        positive_reporters[year].add(importer)
        if tonnes >= FLOOR_TONNES:
            s["kept"] += 1
            s["keptTonnes"] += tonnes
            record: list[Any] = [year, origin, importer, round(tonnes)]
            if flag != "A":
                record.append(flag)
            records.append(record)
    for y in years:
        stats[y]["reporters"] = len(positive_reporters[y])
        stats[y]["tonnes"] = round(stats[y]["tonnes"])
        stats[y]["keptTonnes"] = round(stats[y]["keptTonnes"])
    records.sort(key=lambda rec: (rec[0], -rec[3], rec[1], rec[2]))

    payload = {
        "meta": {
            **source_meta(),
            "element": "Import quantity (t), reported by the importing country",
            "floorTonnes": FLOOR_TONNES,
            "years": [years[0], years[-1]],
            "record": ["year", "originM49", "importerM49", "tonnes", "flag (left out when A)"],
            "flags": trade["info"]["flags"],
            "yearStats": "reporters = countries reporting a quantity above zero; pairs and tonnes = every "
            "origin-importer pair above zero; kept and keptTonnes = the pairs at or above floorTonnes",
        },
        "years": {str(y): stats[y] for y in years},
        "flows": records,
    }
    write_json(OUT / "coffee-flows.json", payload, f"{len(records):,} flows")

    positive = sum(s["pairs"] for s in stats.values())
    print(
        f"     source: {trade['coffeeRows']:,} coffee rows, {trade['importRows']:,} import-quantity rows, "
        f"{trade['selfRows']} reporter=partner rows dropped, {positive:,} pairs above zero, "
        f"{len(records):,} at or above {FLOOR_TONNES} t"
    )


def grows_coffee(prod: dict[tuple[int, int], tuple[float | None, str]], code: int, year: int, first: int) -> bool:
    for y in range(year, first - 1, -1):
        if (code, y) in prod:
            value = prod[(code, y)][0]
            return value is not None and value > 0
    return False


def build_coffee_countries() -> None:
    print("2. Country points (Natural Earth) with FAOSTAT imports, outflow and production by year...")
    trade, production = load_trade(), load_production()
    flows, prod = trade["flows"], production["prod"]
    points = load_points()
    years = year_range()
    first_prod_year = min(y for (_, y) in prod)
    names = {**production["names"], **trade["names"]}

    imports: dict[int, dict[int, float]] = defaultdict(dict)
    outflow: dict[int, dict[int, float]] = defaultdict(dict)
    for year, reporters in trade["reporters"].items():
        for importer in reporters:
            imports[importer][year] = 0.0
    for (year, origin, importer), (tonnes, _) in flows.items():
        imports[importer][year] += tonnes
        outflow[origin][year] = outflow[origin].get(year, 0.0) + tonnes

    historical = {int(r["m49"]): r for r in load_vendored("historical-areas.csv")}
    suspect = {int(r["m49"]): r for r in load_vendored("production-suspect.csv")}
    for table in (historical, suspect):
        for code, row in table.items():
            if code in names and names[code] != row["fao_area"]:
                raise SystemExit(f"Vendored name {row['fao_area']!r} is not FAOSTAT's {names[code]!r}")

    countries: list[dict[str, Any]] = []
    dropped: list[str] = []
    for code in sorted(names):
        imp = [imports[code].get(y) for y in years]
        out = [outflow[code].get(y, 0.0) for y in years]
        prd = [prod.get((code, y), (None, ""))[0] for y in years]
        if not (any(imp) or any(out) or any(prd)):
            dropped.append(names[code])
            continue

        entry: dict[str, Any] = {"m49": code, "name": names[code]}
        if code in historical:
            successor = int(historical[code]["plot_at_m49"])
            if names[successor] != historical[code]["plot_at_fao_area"]:
                raise SystemExit(f"historical-areas.csv: M49 {successor} is {names[successor]!r}")
            point = points[successor]
            entry["label"] = names[code]
            entry["plottedAt"] = names[successor]
        elif code in points:
            point = points[code]
            entry["label"] = point["label"]
        else:
            raise SystemExit(f"No Natural Earth point for {names[code]!r} (M49 {code})")
        entry["lon"], entry["lat"] = point["lon"], point["lat"]
        entry["region"], entry["subregion"] = point["region"], point["subregion"]

        if any(v is not None for v in imp):
            entry["imp"] = [None if v is None else round(v) for v in imp]
        if any(out):
            entry["out"] = [round(v) for v in out]
        if any(v is not None for v in prd):
            # Whole tonnes, except that a figure under 10 t keeps one decimal so 0.4 t does not become 0.
            entry["prod"] = [None if v is None else (round(v) if v >= 10 else round(v, 1)) for v in prd]
            entry["prodFlag"] = "".join(
                prod[(code, y)][1] if prod.get((code, y), (None, ""))[0] is not None else "-" for y in years
            )
        grows = "".join("1" if grows_coffee(prod, code, y, first_prod_year) else "0" for y in years)
        if "1" in grows:
            entry["grows"] = grows
        if code in suspect:
            row = suspect[code]
            entry["prodSuspect"] = {
                "from": int(row["year_from"]),
                "to": int(row["year_to"]),
                "reason": row["reason"],
            }
        countries.append(entry)

    payload = {
        "meta": {
            **source_meta(),
            "years": [years[0], years[-1]],
            "points": "Natural Earth 1:10m Admin 0 label points (LABEL_X, LABEL_Y), v5.1.2, public domain",
            "pointsUrl": "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
            "fields": {
                "imp": "tonnes the area reported importing, all partners; null = it reported nothing that year",
                "out": "tonnes importers reported receiving from the area, all reporters",
                "prod": "FAOSTAT production in tonnes; null = no figure",
                "prodFlag": "FAOSTAT flag per year, '-' where there is no figure",
                "grows": "1 where FAOSTAT gives the area coffee production above zero",
                "plottedAt": "historical area drawn at this successor's point",
                "prodSuspect": "years whose production figure the view does not size a bubble from",
            },
            "flags": production["info"]["flags"],
        },
        "countries": countries,
    }
    write_json(OUT / "coffee-countries.json", payload, f"{len(countries):,} countries")

    growers = sum(1 for c in countries if "grows" in c)
    from_map_units = sorted(c["name"] for c in countries if c["m49"] in points and points[c["m49"]]["file"] == NE_FILES[1])
    print(
        f"     source: {len(trade['names'])} areas in the coffee trade rows, {len(production['names'])} in the "
        f"production rows ({production['skippedAggregates']:,} region-total and aggregate-China rows left out), "
        f"{len(names)} distinct; {len(countries)} written, {growers} with production"
    )
    print(f"     dropped (every value zero): {', '.join(dropped) or 'none'}")
    print(f"     points from the map-units file: {', '.join(from_map_units) or 'none'}")
    print(f"     historical areas: {', '.join(c['name'] + ' at ' + c['plottedAt'] for c in countries if 'plottedAt' in c)}")


def main() -> None:
    global USE_CACHED_EXTRACTS
    USE_CACHED_EXTRACTS = "--cached" in sys.argv[1:]
    print("=== Building coffee-trade-flows datasets ===")
    build_coffee_flows()
    build_coffee_countries()
    print("=== All coffee-trade-flows datasets completed ===")


if __name__ == "__main__":
    main()
