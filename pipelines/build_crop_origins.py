#!/usr/bin/env python3
"""
Reproducible data pipeline for the `crop-origins` view — Where Your Food Came From:
  1. public/data/crop-origins.json               (23 regions, 92 crops with their five largest producers, 205 countries)
  2. public/data/crop-origins-countries.geojson  (169 country polygons tagged with their region or regions)
  3. src/views/crop-origins/crop-options.ts      (the crop list for the view's select control, same order as 1.)

Run from the repo root:
    python3 pipelines/build_crop_origins.py            # download what is missing, extract the 2023 rows, build
    python3 pipelines/build_crop_origins.py --cached   # rebuild from the extracted rows, no FAOSTAT download

Sources (all retrieved 2026-12-02)
  Khoury, C.K. et al. 2016. Data from: Origins of food crops connect countries worldwide.
    https://zenodo.org/records/5006466 (the Zenodo copy of Dryad doi:10.5061/dryad.s08t2)
    Licence: Creative Commons Zero v1.0 Universal (the record's `license.id` is `cc-zero`; main() checks it).
    Files, from https://zenodo.org/api/records/5006466/files/<name>/content:
      TableS1_crops_regions_table.xlsx      150 crop commodities against 23 regions and a "Not Specified" column
      TableS2_countries_regions_table.xlsx  211 countries against the 23 regions
      TableS6_util_foreign_2009-2011.xlsx   share of the food supply from foreign crops, 177 countries, 2009-2011
    The paper: Khoury et al. 2016, Proc. R. Soc. B 283: 20160792, https://doi.org/10.1098/rspb.2016.0792
    The xlsx files are read with zipfile and the sheet XML; nothing outside the standard library.
  FAOSTAT Crops and Livestock Products (dataset QCL, last updated 2025-12-31)
    https://bulks-faostat.fao.org/production/Production_Crops_Livestock_E_All_Data_(Normalized).zip
    Licence: CC BY 4.0, FAO Statistical Database Terms of Use
    (https://www.fao.org/contact-us/terms/db-terms-of-use/en/).
    The zip is 33.9 MB and holds one 545 MB CSV of 4,209,110 rows. It is streamed, never extracted: only the
    27,828 `Production` rows of 2023 are kept, in pipelines/raw/crop-origins/production-2023.csv.
  FAOSTAT bulk catalogue (dataset name and update date for the citation)
    https://bulks-faostat.fao.org/production/datasets_E.json
  Natural Earth v5.1.2 (public domain, https://www.naturalearthdata.com/about/terms-of-use/)
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson
      the country polygons
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_map_units.geojson
      one point per country: Natural Earth's label point (`LABEL_X`, `LABEL_Y`), joined on the M49 code
      (`ISO_N3_EH`, else `ISO_N3`), as pipelines/build_coffee_trade_flows.py does. The map-units file
      supplies the areas that have no feature of their own in the countries file.

FAO asks for this citation, which the JSON carries in `meta.faostat.citation`:
    FAO. [year of last update]. FAOSTAT: [dataset]. [Accessed on DD Month YYYY]. [URL] Licence: CC-BY-4.0.
Its terms bar use that promotes a commercial enterprise or implies FAO endorsement.

Vendored inputs (pipelines/crop-origins/)
  crop-map.csv     every one of the paper's 150 crops: the FAOSTAT item or items it is matched to, or why it is left out.
  country-map.csv  the paper's country names that differ from today's FAOSTAT area names, and its units that are not drawn.

Rules
  - A crop's regions are the paper's "primary regions of diversity", copied from Table S1 as marked. A country's
    regions are copied from Table S2 as marked: 15 of the countries drawn sit in two regions, or three (Turkey).
  - A crop is matched to FAOSTAT only when one item names the same crop (or, for bananas & plantains and for
    cherries, the two fresh-fruit items the paper's entry names, summed). crop-map.csv gives the reason for
    each crop left out.
  - Production is FAOSTAT element `Production` in tonnes for 2023. Region totals (area code 5000 and above)
    and the aggregate `China` (area code 351) are left out of the ranking; `China, mainland`, Hong Kong,
    Macao and Taiwan stay separate, as FAOSTAT reports them. A share is the country's tonnes over FAOSTAT's
    own `World` figure (area code 5000) for the item.
  - Dependence on foreign crops is Table S6, sheet `FS_utilization_2009-2011`: the posterior mean
    (`BayesianMean`) with its 95 % interval, and the raw minimum and maximum (crops with no region counted
    as native, then as foreign). Values are fractions in the source and percentages here.
  - A region's anchor, where its arcs start, is the mean on the sphere of its member countries' label points.
    The paper gives no point for a region.
  - Natural Earth's 1:110m feature for France includes French Guiana, which Table S2 lists on its own in
    tropical South America: the parts west of 30°W become the French Guiana feature.
  - Natural Earth's 1:110m feature for Morocco includes the part of Western Sahara that Morocco controls.
    Table S2 has no row for Western Sahara, so the Morocco shape is cut along the boundary and the land south
    of it is left without a fill. The boundary is the parallel of 27°40'N from the Atlantic to 8°40'W: U.S.
    Department of State, International Boundary Study No. 9, "Morocco - Western Sahara (Spanish Sahara)
    Boundary", 1961, https://library.law.fsu.edu/Digital-Collections/LimitsinSeas/pdf/ibs009.pdf.
  - Countries with no 1:110m polygon (small islands, Hong Kong, Singapore) are in the JSON with their point
    and `poly: 0`; the view draws them as dots.
"""

from __future__ import annotations

import csv
import functools
import io
import json
import math
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

RAW = ROOT / "pipelines" / "raw" / "crop-origins"
VENDORED = ROOT / "pipelines" / "crop-origins"
VIEW_DIR = ROOT / "src" / "views" / "crop-origins"

UA = "map-pipeline/1.0"

ZENODO_PAGE = "https://zenodo.org/records/5006466"
ZENODO_API = "https://zenodo.org/api/records/5006466"
PAPER_DOI = "https://doi.org/10.1098/rspb.2016.0792"
PAPER_CITATION = (
    "Khoury CK, Achicanoy HA, Bjorkman AD, Navarro-Racines C, Guarino L, Flores-Palacios X, Engels JMM, "
    "Wiersema JH, Dempewolf H, Sotelo S, Ramírez-Villegas J, Castañeda-Álvarez NP, Fowler C, Jarvis A, "
    "Rieseberg LH, Struik PC. 2016. Origins of food crops connect countries worldwide. "
    "Proc. R. Soc. B 283: 20160792. doi:10.1098/rspb.2016.0792"
)
TABLE_S1 = "TableS1_crops_regions_table.xlsx"
TABLE_S2 = "TableS2_countries_regions_table.xlsx"
TABLE_S6 = "TableS6_util_foreign_2009-2011.xlsx"

FAOSTAT_CATALOGUE = "https://bulks-faostat.fao.org/production/datasets_E.json"
FAOSTAT_ZIP = "Production_Crops_Livestock_E_All_Data_(Normalized).zip"
FAOSTAT_URL = "https://bulks-faostat.fao.org/production/" + FAOSTAT_ZIP
FAOSTAT_PAGE = "https://www.fao.org/faostat/en/#data/QCL"
FAOSTAT_CODE = "QCL"
PRODUCTION_YEAR = 2023
TOP_N = 5
REGION_TOTALS_FROM = 5000  # FAOSTAT area codes at and above this are region totals
CHINA_AGGREGATE = "351"  # mainland + Hong Kong + Macao + Taiwan
WORLD = "5000"

NE_BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
NE_POLYGONS = "ne_110m_admin_0_countries.geojson"
NE_POINT_FILES = ("ne_10m_admin_0_countries.geojson", "ne_10m_admin_0_map_units.geojson")
FRENCH_GUIANA_WEST_OF = -30.0  # parts of Natural Earth's France feature west of this longitude
# The Morocco-Western Sahara boundary: "the parallel of 27°40' North between the Atlantic Ocean and the
# meridian of 8°40' West of Greenwich"; south of the parallel "the area was outside of Morocco".
# Source: U.S. Department of State, Office of the Geographer, International Boundary Study No. 9,
# "Morocco - Western Sahara (Spanish Sahara) Boundary", 14 September 1961,
# https://library.law.fsu.edu/Digital-Collections/LimitsinSeas/pdf/ibs009.pdf (read 2026-12-02).
WESTERN_SAHARA_NORTH = 27 + 40 / 60  # degrees north
WESTERN_SAHARA_EAST = -(8 + 40 / 60)  # degrees east: where the boundary ends, at the Algerian border

# Table S6 measurement -> key in the outputs
MEASURES = {"Calories": "cal", "Protein": "pro", "Fat": "fat", "Food weight": "wgt"}

# Set by main() from --cached: reuse the extracted 2023 rows instead of the zip.
USE_CACHED_EXTRACT = False


# ── Fetch and write helpers ──────────────────────────────────────────────────


def fetch_json(url: str, timeout: int = 30) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8-sig"))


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


def raw_file(name: str, url: str) -> Path:
    path = RAW / name
    if not path.exists():
        download(url, path)
    return path


def write_json(path: Path, payload: dict[str, Any], summary: str) -> None:
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({summary}, {kb:.1f} KB)")


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def retrieved_on(path: Path) -> str:
    return date.fromtimestamp(path.stat().st_mtime).isoformat()


def load_vendored(name: str) -> list[dict[str, str]]:
    with (VENDORED / name).open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


# ── xlsx, with the standard library ──────────────────────────────────────────

XL = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
XL_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PKG_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"


def column_index(cell_ref: str) -> int:
    letters = re.match(r"[A-Z]+", cell_ref)
    if not letters:
        raise SystemExit(f"Unreadable cell reference {cell_ref!r}")
    index = 0
    for ch in letters.group(0):
        index = index * 26 + ord(ch) - 64
    return index - 1


def read_xlsx(path: Path) -> dict[str, list[list[str | None]]]:
    """Every sheet of a workbook as rows of cell text. Empty cells are None; numbers stay as written."""
    sheets: dict[str, list[list[str | None]]] = {}
    with zipfile.ZipFile(path) as zf:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            for si in ET.fromstring(zf.read("xl/sharedStrings.xml")).findall(f"{XL}si"):
                shared.append("".join(t.text or "" for t in si.iter(f"{XL}t")))
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        targets = {r.get("Id"): r.get("Target", "") for r in rels.findall(f"{PKG_REL}Relationship")}
        workbook = ET.fromstring(zf.read("xl/workbook.xml"))
        for sheet in workbook.iter(f"{XL}sheet"):
            target = targets[sheet.get(f"{XL_REL}id")].lstrip("/")
            if not target.startswith("xl/"):
                target = "xl/" + target
            rows: list[list[str | None]] = []
            for row in ET.fromstring(zf.read(target)).iter(f"{XL}row"):
                cells: dict[int, str] = {}
                for c in row.findall(f"{XL}c"):
                    value = c.find(f"{XL}v")
                    if c.get("t") == "s" and value is not None and value.text is not None:
                        text: str | None = shared[int(value.text)]
                    elif c.get("t") == "inlineStr":
                        text = "".join(t.text or "" for t in c.iter(f"{XL}t"))
                    else:
                        text = value.text if value is not None else None
                    if text is not None and text.strip() != "":
                        cells[column_index(c.get("r", ""))] = text
                rows.append([cells.get(i) for i in range(max(cells) + 1)] if cells else [])
            sheets[sheet.get("name", "")] = rows
    return sheets


def pad(row: list[str | None], width: int) -> list[str | None]:
    return row + [None] * (width - len(row))


# ── The paper's tables ───────────────────────────────────────────────────────


def paper_table(name: str) -> Path:
    return raw_file(name, f"{ZENODO_API}/files/{name}/content")


def check_zenodo_licence() -> None:
    record_path = RAW / "record.json"
    if not record_path.exists():
        download(ZENODO_API, record_path)
    licence = json.loads(record_path.read_text(encoding="utf-8"))["metadata"]["license"]["id"]
    if licence != "cc-zero":
        raise SystemExit(f"Zenodo record 5006466 is now licensed {licence!r}, not cc-zero")


def region_columns(header: list[str | None], groups_row: list[str | None], legend: dict[str, str]) -> dict[int, tuple[str, str]]:
    """Column index -> (region code, continental group) for the 23 region columns of Table S1 or S2."""
    columns: dict[int, tuple[str, str]] = {}
    group = ""
    for index, cell in enumerate(header):
        if index < len(groups_row) and groups_row[index] and groups_row[index] != "Dataset":
            group = str(groups_row[index]).strip()
        if cell in legend and cell != "NS":
            columns[index] = (str(cell), group)
    return columns


@functools.lru_cache(maxsize=None)
def load_paper() -> dict[str, Any]:
    s1 = read_xlsx(paper_table(TABLE_S1))
    s2 = read_xlsx(paper_table(TABLE_S2))
    s6 = read_xlsx(paper_table(TABLE_S6))

    legend = {str(r[0]).strip(): str(r[1]).strip() for r in s1["Regions_legend"][1:] if r and r[0]}
    if legend.pop("NS", None) != "Not Specified" or len(legend) != 23:
        raise SystemExit(f"Table S1 legend: expected 23 regions and NS, found {sorted(legend)}")

    rows = s1["Crops_regions"]
    header = rows[1]
    columns = region_columns(header, rows[0], legend)
    ns_column = header.index("NS")
    notes_column = header.index("Primary region of diversity notes")
    fs_column = next(i for i, h in enumerate(header) if h and h.startswith("Food Supplies"))
    prod_column = next(i for i, h in enumerate(header) if h and h.startswith("Production (2009-2011)"))
    groups = {code: group for code, group in columns.values()}
    crops: list[dict[str, Any]] = []
    for raw_row in rows[2:]:
        if not raw_row or not raw_row[0]:
            continue
        row = pad(raw_row, len(header))
        marks = {str(v).strip() for i, v in enumerate(row) if v and (i in columns or i == ns_column)}
        if marks - {"x"}:
            raise SystemExit(f"Table S1, {row[0]!r}: unexpected marks {marks}")
        crops.append(
            {
                "name": str(row[0]).strip(),
                "species": " ".join(str(row[1] or "").split()),
                "regions": [code for i, (code, _) in columns.items() if row[i]],
                "ns": bool(row[ns_column]),
                "foodSupply": bool(row[fs_column]),
                "production": bool(row[prod_column]),
                "refs": " ".join(str(row[notes_column] or "").split()),
            }
        )

    rows = s2["Countries_regions"]
    header = rows[1]
    columns2 = region_columns(header, rows[0], legend)
    if [c for c, _ in columns2.values()] != [c for c, _ in columns.values()]:
        raise SystemExit("Tables S1 and S2 list different regions")
    countries: list[dict[str, Any]] = []
    for raw_row in rows[2:]:
        if not raw_row or not raw_row[0]:
            continue
        row = pad(raw_row, len(header))
        regions = [code for i, (code, _) in columns2.items() if row[i]]
        if not regions:
            raise SystemExit(f"Table S2, {row[0]!r}: no region marked")
        countries.append({"name": str(row[0]).strip(), "regions": regions})

    dependence: dict[str, dict[str, list[float]]] = defaultdict(dict)
    sheet = s6["FS_utilization_2009-2011"]
    head = [str(h) for h in sheet[0]]
    at = {name: head.index(name) for name in ("Country", "Measurement", "Rawmin", "Rawmax", "BayesianMean", "Bayes2.5%", "Bayes97.5%")}
    for row in sheet[1:]:
        if not row or not row[0]:
            continue
        key = MEASURES[str(row[at["Measurement"]])]
        pct = [round(float(str(row[at[c]])) * 100, 1) for c in ("BayesianMean", "Bayes2.5%", "Bayes97.5%", "Rawmin", "Rawmax")]
        dependence[str(row[0]).strip()][key] = pct
    world: dict[str, float] = {}
    for row in s6["WorldFSandProd"][1:]:
        if row and row[0] == "All" and row[1] in MEASURES:
            world[MEASURES[str(row[1])]] = round(float(str(row[2])) * 100, 1)

    return {
        "legend": legend,
        "groups": groups,
        "crops": crops,
        "countries": countries,
        "dependence": dict(dependence),
        "world": world,
        "retrieved": retrieved_on(paper_table(TABLE_S1)),
    }


# ── FAOSTAT ──────────────────────────────────────────────────────────────────


def fao_citation(dataset_name: str, date_update: str, retrieved: str, page: str) -> str:
    dataset = dataset_name.split(": ", 1)[-1]
    day = date.fromisoformat(retrieved)
    accessed = f"{day.day} {day:%B} {day.year}"
    return f"FAO. {date_update[:4]}. FAOSTAT: {dataset}. [Accessed on {accessed}]. {page} Licence: CC-BY-4.0."


def production_extract() -> tuple[Path, dict[str, Any]]:
    """The `Production` rows of PRODUCTION_YEAR from the bulk file, and what is known about the file.

    The bulk CSV is read as a stream out of the zip. A missing zip is downloaded first. The area and item
    names are collected from the data rows, because the zip's own code lists replace commas with semicolons.
    """
    extract = RAW / f"production-{PRODUCTION_YEAR}.csv"
    info_path = extract.with_suffix(".meta.json")
    if USE_CACHED_EXTRACT and extract.exists() and info_path.exists():
        return extract, json.loads(info_path.read_text(encoding="utf-8"))

    zip_path = raw_file(FAOSTAT_ZIP, FAOSTAT_URL)
    retrieved = retrieved_on(zip_path)
    catalogue = fetch_json(FAOSTAT_CATALOGUE)["Datasets"]["Dataset"]
    entry = next(d for d in catalogue if d["DatasetCode"] == FAOSTAT_CODE)

    year_needle = f'"{PRODUCTION_YEAR}","{PRODUCTION_YEAR}"'.encode()
    total = kept = 0
    areas: dict[str, list[str]] = {}
    items: dict[str, str] = {}
    flags: dict[str, str] = {}
    with zipfile.ZipFile(zip_path) as zf:
        data_member = next(i for i in zf.infolist() if i.filename.endswith("All_Data_(Normalized).csv"))
        with zf.open(data_member) as src, extract.open("wb") as dst:
            dst.write(src.readline())
            last_area = last_item = b""
            for line in src:
                total += 1
                parts = line.split(b'","', 6)
                if parts[0] != last_area:
                    last_area = parts[0]
                    areas[parts[0].lstrip(b'"').decode()] = [parts[1].decode().lstrip("'"), parts[2].decode("utf-8")]
                if parts[3] != last_item:
                    last_item = parts[3]
                    items[parts[3].decode()] = parts[5].decode("utf-8")
                if year_needle in line and b'"Production"' in line:
                    dst.write(line)
                    kept += 1
        flags_member = next(i for i in zf.infolist() if i.filename.endswith("_Flags.csv"))
        with zf.open(flags_member) as src:
            for row in csv.reader(io.TextIOWrapper(src, encoding="utf-8")):
                if row and row[0].strip() != "Flag":
                    flags[row[0].strip()] = row[1].strip()

    info = {
        "dataset": entry["DatasetName"],
        "dateUpdate": entry["DateUpdate"][:10],
        "retrieved": retrieved,
        "url": FAOSTAT_URL,
        "page": FAOSTAT_PAGE,
        "rowsInFile": total,
        "keptRows": kept,
        "flags": flags,
        "areas": areas,
        "items": items,
    }
    info["citation"] = fao_citation(info["dataset"], info["dateUpdate"], retrieved, FAOSTAT_PAGE)
    info_path.write_text(json.dumps(info, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"  ⇢ {extract.relative_to(ROOT)} ({kept:,} Production rows of {PRODUCTION_YEAR}, of {total:,})")
    return extract, info


def is_country(area_code: str) -> bool:
    return int(area_code) < REGION_TOTALS_FROM and area_code != CHINA_AGGREGATE


@functools.lru_cache(maxsize=None)
def load_production() -> dict[str, Any]:
    """Tonnes by item and area: {item code: {area code: (tonnes, flag)}}; area 5000 is FAOSTAT's World."""
    extract, info = production_extract()
    by_item: dict[str, dict[str, tuple[float, str]]] = defaultdict(dict)
    with extract.open(encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            if r["Element"] != "Production" or r["Unit"] != "t" or r["Value"] == "":
                continue
            if int(r["Year"]) != PRODUCTION_YEAR:
                raise SystemExit(f"Unexpected year {r['Year']} in the extract")
            by_item[r["Item Code"]][r["Area Code"]] = (float(r["Value"]), r["Flag"])
    return {"info": info, "byItem": by_item}


# ── Natural Earth ────────────────────────────────────────────────────────────


def ne_code(props: dict[str, Any]) -> int | None:
    for key in ("ISO_N3_EH", "ISO_N3"):
        try:
            value = int(props[key])
        except (TypeError, ValueError):
            continue
        if value > 0:
            return value
    return None


def ne_features(filename: str) -> list[dict[str, Any]]:
    return json.loads(raw_file(filename, NE_BASE + filename).read_text(encoding="utf-8"))["features"]


@functools.lru_cache(maxsize=None)
def load_points() -> dict[str, Any]:
    """Natural Earth label point and short name per M49 code, and the M49 code per GEOUNIT name."""
    points: dict[int, dict[str, Any]] = {}
    by_unit: dict[str, int] = {}
    for filename in NE_POINT_FILES:  # countries first; map units only fill the gaps
        by_code: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for feature in ne_features(filename):
            props = feature["properties"]
            code = ne_code(props)
            if code is not None:
                by_code[code].append(props)
                by_unit.setdefault(props["GEOUNIT"], code)
        for code, candidates in by_code.items():
            if code in points:
                continue
            # Several features can share a code (France and Clipperton Island): take the populous one.
            props = max(candidates, key=lambda p: p.get("POP_EST") or 0)
            points[code] = {
                "lon": round(float(props["LABEL_X"]), 3),
                "lat": round(float(props["LABEL_Y"]), 3),
                "label": props["NAME"],
            }
    return {"points": points, "byUnit": by_unit}


def round_ring(ring: list[list[float]]) -> list[list[float]]:
    out: list[list[float]] = []
    for lon, lat in ring:
        point = [round(lon, 3), round(lat, 3)]
        if not out or out[-1] != point:
            out.append(point)
    return out


def ring_north_of(ring: list[list[float]], lat: float) -> tuple[list[list[float]], list[float]]:
    """The part of a closed ring at or north of a parallel, closed along it, and the longitudes where it was cut."""
    out: list[list[float]] = [ring[0]] if ring[0][1] >= lat else []  # the kept part starts where the ring does
    cuts: list[float] = []
    for (lon1, lat1), (lon2, lat2) in zip(ring, ring[1:]):
        if (lat1 >= lat) != (lat2 >= lat):
            cut = round(lon1 + (lat - lat1) / (lat2 - lat1) * (lon2 - lon1), 3)
            cuts.append(cut)
            out.append([cut, round(lat, 3)])
        if lat2 >= lat:
            out.append([lon2, lat2])
    if out and out[0] != out[-1]:
        out.append(out[0])
    return out, cuts


@functools.lru_cache(maxsize=None)
def load_polygons() -> dict[int, dict[str, Any]]:
    """Natural Earth 1:110m polygons per M49 code, as lists of polygons (each a list of rings)."""
    polygons: dict[int, dict[str, Any]] = {}
    for feature in ne_features(NE_POLYGONS):
        props = feature["properties"]
        code = ne_code(props)
        if code is None:
            continue
        geometry = feature["geometry"]
        parts = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
        parts = [[round_ring(ring) for ring in polygon] for polygon in parts]
        if code in polygons:
            raise SystemExit(f"Natural Earth 1:110m has two features with code {code}")
        polygons[code] = {"name": props["NAME"], "admin": props["ADMIN"], "parts": parts}

    # France's 1:110m feature carries French Guiana; Table S2 lists it on its own.
    france, guiana = 250, 254
    if guiana in polygons:
        raise SystemExit("Natural Earth 1:110m now has its own French Guiana feature; drop the split")
    west = [p for p in polygons[france]["parts"] if p[0][0][0] < FRENCH_GUIANA_WEST_OF]
    east = [p for p in polygons[france]["parts"] if p[0][0][0] >= FRENCH_GUIANA_WEST_OF]
    if len(west) != 1 or not east:
        raise SystemExit(f"France split: expected one part west of {FRENCH_GUIANA_WEST_OF}°, found {len(west)}")
    polygons[france]["parts"] = east
    polygons[guiana] = {"name": "French Guiana", "admin": "French Guiana", "parts": west, "cutFrom": "France"}

    # Natural Earth draws who controls the land, so its 1:110m Morocco feature runs down the coast of Western
    # Sahara to about 21.4°N. Table S2 has no row for Western Sahara, so that land gets no fill, like the
    # other land the paper does not list. The Morocco shape is cut along the boundary, the parallel of
    # 27°40'N from the Atlantic to 8°40'W (International Boundary Study No. 9, cited at
    # WESTERN_SAHARA_NORTH), and the part south of it is dropped.
    morocco = polygons[504]
    south = min(lat for part in morocco["parts"] for ring in part for _, lat in ring)
    if south > WESTERN_SAHARA_NORTH - 1:
        raise SystemExit("Natural Earth's Morocco feature no longer reaches into Western Sahara; drop the cut")
    kept: list[list[list[list[float]]]] = []
    cuts: list[float] = []
    before = sum(len(ring) for part in morocco["parts"] for ring in part)
    for part in morocco["parts"]:
        rings = []
        for ring in part:
            north, ring_cuts = ring_north_of(ring, WESTERN_SAHARA_NORTH)
            cuts.extend(ring_cuts)
            if len(north) >= 4:
                rings.append(north)
        if rings:
            kept.append(rings)
    # One piece, from the coast to the Algerian border, and Natural Earth's own Morocco-Algeria line must
    # meet the parallel where the boundary study ends the boundary.
    if len(kept) != 1 or len(kept[0]) != 1 or len(cuts) != 2:
        raise SystemExit(f"Morocco cut at {WESTERN_SAHARA_NORTH:.4f}°N: expected one ring cut twice, found cuts at {cuts}")
    if abs(max(cuts) - WESTERN_SAHARA_EAST) > 0.05:
        raise SystemExit(f"Morocco cut: the eastern end is at {max(cuts)}°, not near {WESTERN_SAHARA_EAST:.3f}°")
    morocco["parts"] = kept
    morocco["cut"] = {
        "south": south,
        "west": min(cuts),
        "east": max(cuts),
        "dropped": before + 2 - len(kept[0][0]),
    }
    return polygons


# ── Joining the paper's countries to FAOSTAT and Natural Earth ───────────────


@functools.lru_cache(maxsize=None)
def resolve_countries() -> dict[str, Any]:
    """Each country of Table S2 as one or more drawn units keyed by M49 code."""
    paper = load_paper()
    info = load_production()["info"]
    ne = load_points()
    fao_by_name = {name: int(m49) for code, (m49, name) in info["areas"].items() if is_country(code)}
    fao_name = {m49: name for name, m49 in fao_by_name.items()}
    actions = {r["paper_name"]: r for r in load_vendored("country-map.csv")}
    s2_names = {c["name"] for c in paper["countries"]}
    s2_regions = {c["name"]: c["regions"] for c in paper["countries"]}

    units: dict[int, dict[str, Any]] = {}
    not_drawn: list[dict[str, str]] = []
    aliases: dict[str, str] = {}
    unmatched: list[str] = []
    for name, row in actions.items():
        if row["action"] == "alias":
            aliases[name] = row["target"]
            if row["target"] not in s2_names:
                raise SystemExit(f"country-map.csv: alias target {row['target']!r} is not in Table S2")
            if name in s2_regions and s2_regions[name] != s2_regions[row["target"]]:
                raise SystemExit(f"country-map.csv: {name!r} and {row['target']!r} mark different regions")
        elif name not in s2_names:
            raise SystemExit(f"country-map.csv: {name!r} is not in Table S2")

    for country in paper["countries"]:
        name = country["name"]
        row = actions.get(name)
        action = row["action"] if row else "same"
        if action in ("historical", "aggregate", "alias"):
            not_drawn.append({"name": name, "why": action, "regions": ",".join(country["regions"])})
            continue
        if action == "natural-earth":
            if row["target"] not in ne["byUnit"]:
                raise SystemExit(f"country-map.csv: Natural Earth has no GEOUNIT {row['target']!r}")
            targets = [(ne["byUnit"][row["target"]], row["target"])]
        else:
            fao_names = row["target"].split("|") if action in ("rename", "split") else [name]
            missing = [n for n in fao_names if n not in fao_by_name]
            if missing:
                unmatched.extend(missing)
                continue
            targets = [(fao_by_name[n], n) for n in fao_names]
        for m49, today in targets:
            if m49 in units:
                raise SystemExit(f"M49 {m49} is claimed by {units[m49]['paper']!r} and {name!r}")
            units[m49] = {"m49": m49, "name": today, "paper": name, "regions": country["regions"]}
    if unmatched:
        raise SystemExit(f"Table S2 names with no FAOSTAT area and no row in country-map.csv: {unmatched}")

    dependence: dict[str, dict[str, list[float]]] = {}
    for name, values in paper["dependence"].items():
        target = aliases.get(name, name)
        if target not in s2_names:
            raise SystemExit(f"Table S6 country {name!r} is not in Table S2")
        if target in dependence:
            raise SystemExit(f"Table S6 has two rows for {target!r}")
        if set(values) != set(MEASURES.values()):
            raise SystemExit(f"Table S6, {name!r}: measures {sorted(values)}")
        dependence[target] = values
    for unit in units.values():
        if unit["paper"] in dependence:
            unit["dep"] = dependence[unit["paper"]]
    drawn_papers = {u["paper"] for u in units.values()}
    lost = sorted(set(dependence) - drawn_papers)
    if lost:
        raise SystemExit(f"Table S6 countries that are not drawn: {lost}")

    return {"units": units, "notDrawn": not_drawn, "faoName": fao_name, "dependenceCountries": len(dependence)}


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


@functools.lru_cache(maxsize=None)
def load_crops() -> dict[str, Any]:
    """The mapped crops with their FAOSTAT production, and the list of crops left out."""
    paper = load_paper()
    production = load_production()
    items: dict[str, str] = production["info"]["items"]
    by_item = production["byItem"]
    decisions = {r["paper_crop"]: r for r in load_vendored("crop-map.csv")}
    paper_names = [c["name"] for c in paper["crops"]]
    if sorted(decisions) != sorted(paper_names):
        odd = sorted(set(decisions) ^ set(paper_names))
        raise SystemExit(f"crop-map.csv and Table S1 disagree on the crop list: {odd}")

    crops: list[dict[str, Any]] = []
    left_out: list[dict[str, str]] = []
    for crop in paper["crops"]:
        row = decisions[crop["name"]]
        if row["status"] == "left-out":
            left_out.append({"name": crop["name"], "why": row["note"]})
            continue
        if row["status"] != "mapped":
            raise SystemExit(f"crop-map.csv: status {row['status']!r} for {crop['name']!r}")
        if not crop["regions"] or crop["ns"]:
            raise SystemExit(f"crop-map.csv maps {crop['name']!r}, which has no region in Table S1")
        codes = row["fao_item_codes"].split("+")
        names = row["fao_items"].split(" + ")
        if [items.get(c) for c in codes] != names:
            raise SystemExit(f"crop-map.csv, {crop['name']!r}: FAOSTAT names {[items.get(c) for c in codes]}, not {names}")

        tonnes: dict[str, float] = defaultdict(float)
        flags: dict[str, list[str]] = defaultdict(list)
        world = 0.0
        for code in codes:
            if WORLD not in by_item[code]:
                raise SystemExit(f"FAOSTAT has no World figure for item {code} in {PRODUCTION_YEAR}")
            world += by_item[code][WORLD][0]
            for area, (value, flag) in by_item[code].items():
                if is_country(area):
                    tonnes[area] += value
                    flags[area].append(flag)
        ranked = sorted(((v, a) for a, v in tonnes.items() if v > 0), key=lambda t: (-t[0], int(t[1])))
        listed_sum = sum(v for v, _ in ranked)
        crops.append(
            {
                "id": slug(crop["name"]),
                "name": crop["name"],
                "species": crop["species"],
                "regions": crop["regions"],
                "refs": crop["refs"],
                "items": names,
                "itemCodes": [int(c) for c in codes],
                "world": round(world),
                "listed": len(ranked),
                "listedShare": round(listed_sum / world * 100, 2),
                "top": [(area, value, "+".join(dict.fromkeys(flags[area]))) for value, area in ranked[:TOP_N]],
                "note": row["note"],
            }
        )
    ids = [c["id"] for c in crops]
    if len(set(ids)) != len(ids):
        raise SystemExit("Two crops share an id")
    crops.sort(key=lambda c: c["name"].lower())
    return {"crops": crops, "leftOut": left_out}


def sphere_mean(points: list[tuple[float, float]]) -> tuple[float, float]:
    x = y = z = 0.0
    for lon, lat in points:
        lam, phi = math.radians(lon), math.radians(lat)
        x += math.cos(phi) * math.cos(lam)
        y += math.cos(phi) * math.sin(lam)
        z += math.sin(phi)
    norm = math.sqrt(x * x + y * y + z * z)
    return round(math.degrees(math.atan2(y, x)), 2), round(math.degrees(math.asin(z / norm)), 2)


@functools.lru_cache(maxsize=None)
def assemble() -> dict[str, Any]:
    """Everything both outputs share: the countries with their point, regions and polygon flag."""
    paper = load_paper()
    resolved = resolve_countries()
    units: dict[int, dict[str, Any]] = resolved["units"]
    points = load_points()["points"]
    polygons = load_polygons()
    crops = load_crops()["crops"]
    areas: dict[str, list[str]] = load_production()["info"]["areas"]

    countries: dict[int, dict[str, Any]] = {}
    for m49, unit in sorted(units.items()):
        if m49 not in points:
            raise SystemExit(f"No Natural Earth point for {unit['name']!r} (M49 {m49})")
        point = points[m49]
        entry: dict[str, Any] = {"m49": m49, "name": unit["name"], "label": point["label"]}
        if unit["paper"] != unit["name"]:
            entry["paper"] = unit["paper"]
        entry.update({"lon": point["lon"], "lat": point["lat"], "regions": unit["regions"], "poly": int(m49 in polygons)})
        if "dep" in unit:
            entry["dep"] = unit["dep"]
        countries[m49] = entry

    # A top producer that Table S2 does not list still needs a point; it has no region.
    outside: list[str] = []
    for crop in crops:
        for area, _, _ in crop["top"]:
            m49 = int(areas[area][0])
            if m49 in countries:
                continue
            if m49 not in points:
                raise SystemExit(f"No Natural Earth point for producer {areas[area][1]!r} (M49 {m49})")
            point = points[m49]
            countries[m49] = {
                "m49": m49,
                "name": areas[area][1],
                "label": point["label"],
                "lon": point["lon"],
                "lat": point["lat"],
                "regions": [],
                "poly": 0,
            }
            outside.append(areas[area][1])

    s2_marks: dict[str, int] = defaultdict(int)
    for country in paper["countries"]:
        for code in country["regions"]:
            s2_marks[code] += 1
    crop_marks: dict[str, int] = defaultdict(int)
    for crop in paper["crops"]:
        for code in crop["regions"]:
            crop_marks[code] += 1
    regions: list[dict[str, Any]] = []
    for code, name in paper["legend"].items():
        members = [c for c in countries.values() if code in c["regions"]]
        lon, lat = sphere_mean([(c["lon"], c["lat"]) for c in members])
        regions.append(
            {
                "code": code,
                "name": name,
                "group": paper["groups"][code],
                "lon": lon,
                "lat": lat,
                "countries": s2_marks[code],
                "drawn": len(members),
                "crops": crop_marks[code],
            }
        )
    return {"countries": countries, "regions": regions, "outside": outside}


# ── Outputs ──────────────────────────────────────────────────────────────────


def build_crop_origins() -> None:
    print("1. Crops, regions, producers and country dependence...")
    paper = load_paper()
    production = load_production()
    info = production["info"]
    areas: dict[str, list[str]] = info["areas"]
    loaded = load_crops()
    built = assemble()
    resolved = resolve_countries()
    ne_retrieved = retrieved_on(RAW / NE_POLYGONS)

    crops_out: list[dict[str, Any]] = []
    for crop in loaded["crops"]:
        entry = {k: crop[k] for k in ("id", "name", "species", "regions", "refs", "items", "itemCodes", "world", "listed", "listedShare")}
        if crop["note"]:
            entry["note"] = crop["note"]
        # [M49, tonnes, FAOSTAT flag]; whole tonnes, except that a figure under 10 t keeps one decimal
        entry["top"] = [[int(areas[a][0]), round(v) if v >= 10 else round(v, 1), f] for a, v, f in crop["top"]]
        crops_out.append(entry)

    multi = sorted(c["name"] for c in built["countries"].values() if len(c["regions"]) > 1)
    with_dep = sum(1 for c in built["countries"].values() if "dep" in c)
    payload = {
        "meta": {
            "paper": {
                "citation": PAPER_CITATION,
                "url": PAPER_DOI,
                "dataUrl": ZENODO_PAGE,
                "licence": "CC0 1.0 (Creative Commons Zero v1.0 Universal)",
                "retrieved": paper["retrieved"],
                "term": "primary regions of diversity",
                "tables": {
                    "S1": "crops against regions (150 crops, 23 regions, a Not Specified column)",
                    "S2": "countries against regions (211 countries)",
                    "S6": "use of foreign crops in national food supplies, mean of 2009-2011 (177 countries)",
                },
                "dependenceYears": "2009–2011",
                "worldMean": paper["world"],
            },
            "faostat": {
                "citation": info["citation"],
                "url": info["page"],
                "bulkUrl": info["url"],
                "licence": "CC BY 4.0 (FAO Statistical Database Terms of Use)",
                "licenceUrl": "https://www.fao.org/contact-us/terms/db-terms-of-use/en/",
                "retrieved": info["retrieved"],
                "dateUpdate": info["dateUpdate"],
                "year": PRODUCTION_YEAR,
                "element": "Production (t)",
                "flags": info["flags"],
            },
            "naturalEarth": {
                "version": "5.1.2",
                "licence": "public domain",
                "url": "https://www.naturalearthdata.com/",
                "retrieved": ne_retrieved,
                "points": "1:10m Admin 0 label points (LABEL_X, LABEL_Y)",
                "polygons": "1:110m Admin 0 – Countries",
            },
            "fields": {
                "regions[].lon,lat": "mean on the sphere of the member countries' label points; the paper gives no region point",
                "regions[].countries": "countries Table S2 marks in the region, historical units included",
                "regions[].crops": "crops Table S1 marks in the region, of all 150",
                "crops[].top": "[M49, tonnes, FAOSTAT flag] of the five largest producers, region totals and the aggregate China left out",
                "crops[].world": "FAOSTAT's own World figure in tonnes (area code 5000), the denominator of every share",
                "crops[].listed": "countries with a FAOSTAT production figure above zero",
                "crops[].listedShare": "per cent of the World figure that the listed countries add up to",
                "countries[].paper": "the paper's name for the unit, where it differs from today's FAOSTAT name",
                "countries[].poly": "1 where crop-origins-countries.geojson has a polygon, 0 where the view draws a dot",
                "countries[].dep": "per measure [posterior mean, 2.5 %, 97.5 %, raw minimum, raw maximum], per cent of the food supply from foreign crops",
            },
            "counts": {
                "paperCrops": len(paper["crops"]),
                "crops": len(crops_out),
                "cropsLeftOut": len(loaded["leftOut"]),
                "paperCountries": len(paper["countries"]),
                "countries": len(built["countries"]),
                "countriesWithDependence": with_dep,
                "dependenceRowsInPaper": resolved["dependenceCountries"],
                "countriesInSeveralRegions": len(multi),
            },
            "notDrawn": resolved["notDrawn"],
            "leftOut": loaded["leftOut"],
        },
        "regions": built["regions"],
        "crops": crops_out,
        "countries": list(built["countries"].values()),
    }
    write_json(OUT / "crop-origins.json", payload, f"{len(crops_out)} crops, {len(built['countries'])} countries")

    options = ",\n".join(f"  [{json.dumps(c['id'])}, {json.dumps(c['name'], ensure_ascii=False)}]" for c in crops_out)
    VIEW_DIR.mkdir(parents=True, exist_ok=True)
    (VIEW_DIR / "crop-options.ts").write_text(
        "// Written by pipelines/build_crop_origins.py from public/data/crop-origins.json. Do not edit.\n"
        "// [crop id, the paper's name for the crop], in the order of the data file.\n"
        f"export const CROP_OPTIONS: [id: string, name: string][] = [\n{options},\n];\n",
        encoding="utf-8",
    )
    print(f"  ✓ {(VIEW_DIR / 'crop-options.ts').relative_to(ROOT)} ({len(crops_out)} crops)")

    single = sum(1 for c in paper["crops"] if len(c["regions"]) == 1)
    print(
        f"     Table S1: {len(paper['crops'])} crops, {sum(1 for c in paper['crops'] if c['ns'])} with only a Not Specified mark, "
        f"{single} with a single region; {len(crops_out)} mapped, {len(loaded['leftOut'])} left out"
    )
    print(
        f"     Table S2: {len(paper['countries'])} countries; {len(resolved['units'])} drawn units, "
        f"{len(resolved['notDrawn'])} rows not drawn ({', '.join(n['name'] for n in resolved['notDrawn'])})"
    )
    print(f"     Table S6: {resolved['dependenceCountries']} countries with dependence figures; {with_dep} drawn units carry them")
    print(f"     in several regions ({len(multi)}): {', '.join(multi)}")
    print(f"     top producers outside Table S2: {', '.join(sorted(set(built['outside']))) or 'none'}")
    worst = min(crops_out, key=lambda c: c["listedShare"])
    print(f"     smallest share of the World figure attributed to listed countries: {worst['name']} {worst['listedShare']} %")


def build_crop_origins_countries() -> None:
    print("2. Country polygons (Natural Earth 1:110m) tagged with the paper's regions...")
    built = assemble()
    polygons = load_polygons()
    features: list[dict[str, Any]] = []
    for m49, country in built["countries"].items():
        if not country["poly"]:
            continue
        shape = polygons[m49]
        props: dict[str, Any] = {"m49": m49, "name": country["name"], "regions": ",".join(country["regions"])}
        for key, values in country.get("dep", {}).items():
            props[key] = values[0]
        parts = shape["parts"]
        geometry = (
            {"type": "Polygon", "coordinates": parts[0]}
            if len(parts) == 1
            else {"type": "MultiPolygon", "coordinates": parts}
        )
        features.append({"type": "Feature", "properties": props, "geometry": geometry})
    write_geojson(OUT / "crop-origins-countries.geojson", features)

    tagged = {f["properties"]["m49"] for f in features}
    untagged = sorted(p["name"] for code, p in polygons.items() if code not in tagged)
    no_polygon = sorted(c["name"] for c in built["countries"].values() if not c["poly"] and c["regions"])
    print(f"     Natural Earth 1:110m: {len(ne_features(NE_POLYGONS))} features; {len(features)} written")
    cut = polygons[504]["cut"]
    print(
        f"     Morocco cut along 27°40'N from {-cut['west']}°W to {-cut['east']}°W: the shape reached {cut['south']}°N,"
        f" {cut['dropped']} points south of the parallel dropped (Western Sahara, not in Table S2)"
    )
    print(f"     features left out, not in Table S2 or without an M49 code: {', '.join(untagged)} (and those with code -99)")
    print(f"     Table S2 countries with no 1:110m polygon, drawn as dots ({len(no_polygon)}): {', '.join(no_polygon)}")


def main() -> None:
    global USE_CACHED_EXTRACT
    USE_CACHED_EXTRACT = "--cached" in sys.argv[1:]
    RAW.mkdir(parents=True, exist_ok=True)
    print("=== Building crop-origins datasets ===")
    check_zenodo_licence()
    build_crop_origins()
    build_crop_origins_countries()
    print("=== All crop-origins datasets completed ===")


if __name__ == "__main__":
    main()
