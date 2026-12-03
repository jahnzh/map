"""Fetchers and loaders for the Yarn Shop Atlas pipeline. Standard library only.

Every pull lands in pipelines/raw/yarn-shops/ and is reused on the next run; pass refresh=True (the
build script's --refresh) to fetch again. The Overture pull needs DuckDB and has its own script,
fetch_overture.py.
"""

from __future__ import annotations

import csv
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent.parent
HERE = Path(__file__).resolve().parent
RAW = ROOT / "pipelines" / "raw" / "yarn-shops"

UA = "map-pipeline/1.0"

QLEVER = "https://qlever.dev/api/osm-planet"
OSM_QUERIES = ("osm_tagged", "osm_named")
OSM_OBJECT_API = "https://api.openstreetmap.org/api/0.6/"

REGISTER_URL = "https://data.brreg.no/enhetsregisteret/api/underenheter?naeringskode=47.510&size=1000&page={page}"
ADDRESS_URL = "https://ws.geonorge.no/adresser/v1/sok"
WORLD_BANK_URL = "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&date=2023&per_page=400"
NATURAL_EARTH_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson"
)

OVERTURE_FILES = ("overture_yarn.ndjson", "overture_yarn2.ndjson")


def fetch(url: str, data: bytes | None = None, headers: dict[str, str] | None = None, timeout: int = 90) -> bytes:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def raw_path(name: str) -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / name
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


# --- Overture ----------------------------------------------------------------------------------------


def load_overture() -> list[dict[str, Any]]:
    """The two passes of fetch_overture.py, one dict per place, each tagged with its pass."""
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for number, name in enumerate(OVERTURE_FILES, start=1):
        path = RAW / name
        if not path.exists():
            raise SystemExit(
                f"{path.relative_to(ROOT)} is missing. Make the pull first:\n"
                "    uv run --no-project --with duckdb pipelines/yarn/fetch_overture.py"
            )
        with path.open(encoding="utf-8") as fh:
            for line in fh:
                row = json.loads(line)
                if row["id"] in seen:
                    continue
                seen.add(row["id"])
                row["pass"] = number
                rows.append(row)
    return rows


# --- OpenStreetMap -----------------------------------------------------------------------------------


def fetch_osm(refresh: bool = False) -> None:
    for name in OSM_QUERIES:
        path = raw_path(f"{name}.tsv")
        if path.exists() and not refresh:
            continue
        query = (HERE / f"{name}.rq").read_text(encoding="utf-8")
        body = urllib.parse.urlencode({"query": query}).encode()
        print(f"  QLever: {name} …", flush=True)
        path.write_bytes(fetch(QLEVER, data=body, headers={"Accept": "text/tab-separated-values"}, timeout=180))
        time.sleep(2)


def _literal(cell: str) -> str:
    """The text of a TSV cell of QLever's: "text", "text"@lang or "text"^^<type>."""
    cell = cell.strip()
    if cell.startswith('"'):
        cell = re.sub(r'"(?:@[\w-]+|\^\^<[^>]*>)?$', "", cell[1:])
    return cell.replace('\\"', '"').replace("\\\\", "\\").strip()


def _wkt_centre(wkt: str) -> tuple[float, float] | None:
    """A point's coordinates, or the middle of the bounding box of any other geometry."""
    pairs = re.findall(r"(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)", wkt)
    if not pairs:
        return None
    lons = [float(p[0]) for p in pairs]
    lats = [float(p[1]) for p in pairs]
    return (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2


def load_osm() -> list[dict[str, Any]]:
    """One dict per OpenStreetMap object. A tagged yarn shop that the name query also found is kept once."""
    csv.field_size_limit(10**8)
    objects: dict[str, dict[str, Any]] = {}
    for name in OSM_QUERIES:
        with (RAW / f"{name}.tsv").open(encoding="utf-8") as fh:
            reader = csv.reader(fh, delimiter="\t", quoting=csv.QUOTE_NONE)
            header = [h.lstrip("?") for h in next(reader)]
            for cells in reader:
                rec = dict(zip(header, cells))
                ref = rec["x"].strip("<>").replace("https://www.openstreetmap.org/", "")  # node/123
                iso = _literal(rec.get("iso", ""))
                if ref in objects:
                    if objects[ref]["query"] == name and iso and iso not in objects[ref]["iso"]:
                        objects[ref]["iso"].append(iso)  # a point inside two national boundaries
                    continue
                centre = _wkt_centre(rec["wkt"])
                if not centre:
                    continue
                objects[ref] = {
                    "ref": ref,
                    "query": name,
                    "shop": _literal(rec.get("shop", "")),
                    "craft": _literal(rec.get("craft", "")),
                    "name": _literal(rec.get("name", "")),
                    "lon": centre[0],
                    "lat": centre[1],
                    "website": _literal(rec.get("website", "")) or _literal(rec.get("cwebsite", "")),
                    "hours": _literal(rec.get("oh", "")),
                    "city": _literal(rec.get("city", "")),
                    "iso": [iso] if iso else [],
                }
    return list(objects.values())


def fetch_osm_object(ref: str, refresh: bool = False) -> dict[str, Any]:
    """Tags and position of one OpenStreetMap object (node/123 or way/456), for the overrides file."""
    path = raw_path(f"osm_objects/{ref.replace('/', '_')}.json")
    if not path.exists() or refresh:
        kind = ref.split("/")[0]
        suffix = ".json" if kind == "node" else "/full.json"
        path.write_bytes(fetch(OSM_OBJECT_API + ref + suffix, timeout=60))
        time.sleep(1)
    elements = json.loads(path.read_text(encoding="utf-8"))["elements"]
    nodes = [e for e in elements if e["type"] == "node"]
    target = next(e for e in elements if f"{e['type']}/{e['id']}" == ref)
    if target["type"] == "node":
        lon, lat = target["lon"], target["lat"]
    else:
        lons = [n["lon"] for n in nodes]
        lats = [n["lat"] for n in nodes]
        lon, lat = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
    return {"ref": ref, "lon": lon, "lat": lat, "tags": target.get("tags", {})}


# --- Norway: Enhetsregisteret and Kartverket ---------------------------------------------------------


def fetch_register(refresh: bool = False) -> None:
    page, pages = 0, 1
    while page < pages:
        path = raw_path(f"brreg/u{page}.json")
        if not path.exists() or refresh:
            print(f"  Enhetsregisteret: page {page} …", flush=True)
            path.write_bytes(fetch(REGISTER_URL.format(page=page)))
            time.sleep(1)
        pages = json.loads(path.read_text(encoding="utf-8"))["page"]["totalPages"]
        page += 1


def load_register() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    page, pages = 0, 1
    while page < pages:
        doc = json.loads((RAW / "brreg" / f"u{page}.json").read_text(encoding="utf-8"))
        rows += doc["_embedded"]["underenheter"]
        pages = doc["page"]["totalPages"]
        page += 1
    return rows


STREET = re.compile(r"([A-ZÆØÅ][\wæøåÆØÅéèöäü.'’-]*(?: [\wæøåÆØÅéèöäü.'’-]+){0,3}? \d+ ?[A-Za-z]?)\b")


def _address_queries(lines: list[str]) -> list[str]:
    """The register's address as written, then each line, then the street and number found inside it.

    22 of the 227 yarn-named rows carry a shopping centre's name or a "c/o" line before the street.
    """
    full = " ".join(lines)
    queries = [full] + [line for line in lines if line != full]
    stripped = re.sub(r"^c/o\s+", "", full, flags=re.I)
    for match in reversed(STREET.findall(stripped)):
        queries.append(match)
        words = match.split(" ")
        for start in range(1, len(words) - 1):  # "Amfi Moa Langelandsvegen 25" -> "Langelandsvegen 25"
            queries.append(" ".join(words[start:]))
    seen: set[str] = set()
    return [q for q in queries if q and not (q in seen or seen.add(q))]


def geocode_register(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Place each register row on its street address with Kartverket's address lookup.

    Returns {organisation number: {lon, lat, matched, query}}; rows the lookup cannot place are absent.
    A hit counts only when its postcode equals the register's and its address text equals the text
    asked for, so a street without a house number is not placed. Answers are cached, misses included.
    """
    cache_path = raw_path("kartverket_cache.json")
    cache: dict[str, Any] = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
    out: dict[str, dict[str, Any]] = {}
    fetched = 0
    for row in rows:
        address = row.get("beliggenhetsadresse") or {}
        postcode = address.get("postnummer") or ""
        for query in _address_queries(address.get("adresse") or []):
            key = f"{query}|{postcode}"
            if key not in cache:
                url = ADDRESS_URL + "?" + urllib.parse.urlencode({"sok": query, "postnummer": postcode, "treffPerSide": 1})
                try:
                    hits = json.loads(fetch(url, timeout=30)).get("adresser") or []
                except urllib.error.HTTPError as err:  # the lookup answers 400 to text it cannot parse
                    if err.code != 400:
                        raise
                    hits = []
                cache[key] = (
                    {
                        "lon": hits[0]["representasjonspunkt"]["lon"],
                        "lat": hits[0]["representasjonspunkt"]["lat"],
                        "matched": hits[0]["adressetekst"],
                        "postcode": hits[0]["postnummer"],
                    }
                    if hits
                    else None
                )
                fetched += 1
                time.sleep(0.3)
                if fetched % 25 == 0:
                    cache_path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
            hit = cache[key]
            if hit and hit["postcode"] == postcode and hit["matched"].lower() == query.lower():
                out[row["organisasjonsnummer"]] = {**hit, "query": query}
                break
    cache_path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    if fetched:
        print(f"  Kartverket: {fetched} address lookups", flush=True)
    return out


def register_owner_words(parent: str, offline: bool = False) -> list[str]:
    """The words of the owner's name when a sub-unit belongs to a sole proprietorship, else [].

    A sole proprietorship's registered name has to carry its owner's surname, and its shops inherit it
    ("TO SMÅ NØSTER <owner>"). The build cuts these words from the shop name; they go nowhere else.
    """
    cache_path = raw_path("brreg/owner_words.json")
    cache: dict[str, list[str]] = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
    if parent not in cache:
        if offline:
            raise SystemExit(f"owner lookup for unit {parent} is not cached; run without --offline once")
        base = "https://data.brreg.no/enhetsregisteret/api/enheter/" + parent
        names: list[str] = []
        if json.loads(fetch(base))["organisasjonsform"]["kode"] == "ENK":
            time.sleep(0.5)
            for group in json.loads(fetch(base + "/roller")).get("rollegrupper", []):
                for role in group.get("roller", []):
                    if role["type"]["kode"] == "INNH":
                        names += [w for part in (role.get("person") or {}).get("navn", {}).values() for w in part.split()]
        cache[parent] = names
        cache_path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        time.sleep(0.5)
    return cache[parent]


# --- World Bank and Natural Earth --------------------------------------------------------------------


def fetch_reference(refresh: bool = False) -> None:
    for name, url in (("wb_pop.json", WORLD_BANK_URL), ("ne_50m_admin_0_countries.geojson", NATURAL_EARTH_URL)):
        path = raw_path(name)
        if not path.exists() or refresh:
            print(f"  {name} …", flush=True)
            path.write_bytes(fetch(url))
            time.sleep(1)


def load_population() -> tuple[dict[str, int], str]:
    """{ISO 3166-1 alpha-2: population in 2023} and the date the World Bank last updated the series."""
    meta, rows = json.loads((RAW / "wb_pop.json").read_text(encoding="utf-8"))
    return (
        {r["country"]["id"]: r["value"] for r in rows if r["value"] is not None and len(r["country"]["id"]) == 2},
        meta["lastupdated"],
    )


def load_countries() -> dict[str, dict[str, Any]]:
    """{ISO alpha-2: {name, m49}} from Natural Earth. m49 is absent where Natural Earth has no numeric code."""
    doc = json.loads((RAW / "ne_50m_admin_0_countries.geojson").read_text(encoding="utf-8"))
    out: dict[str, dict[str, Any]] = {}
    for feature in doc["features"]:
        p = feature["properties"]
        code = p["ISO_A2_EH"]
        if not code or len(code) != 2 or code in out:
            continue
        entry: dict[str, Any] = {"name": p["NAME_EN"]}
        numeric = p["ISO_N3_EH"]
        if numeric and numeric.lstrip("-").isdigit() and int(numeric) > 0:
            entry["m49"] = int(numeric)
        out[code] = entry
    return out
