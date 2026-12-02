#!/usr/bin/env python3
"""
Reproducible data pipeline for the `paleo-globe` view — Continents Through Deep Time.

Outputs (all under public/data/paleo/, every slider step is a bundled file):
  coast-<Ma>.json   28 files, one per 20 Ma step from 0 to 540 Ma: today's coastline
                    polygons rotated to where the plate model puts them at that time.
  cities.json       22 cities with their present-day position and their reconstructed
                    position at each of the 28 steps (null where the crust under the
                    city did not exist yet).

Sources (all retrieved 2026-12-02):
  1. GPlates Web Service (EarthByte Group, University of Sydney) — https://gws.gplates.org
       coastlines: /reconstruct/coastlines_low/?time=<Ma>&model=MULLER2022
       points:     /reconstruct/reconstruct_points/?points=lon,lat,...&time=<Ma>&model=MULLER2022
     Plate model MULLER2022 = Müller, R. D., et al. (2022), "A tectonic-rules-based mantle
     reference frame since 1 billion years ago – implications for supercontinent cycles and
     plate–mantle system evolution", Solid Earth 13, 1127–1159, doi:10.5194/se-13-1127-2022.
     Model files: Zenodo record https://zenodo.org/records/10910449
     (doi:10.5281/zenodo.10910449, version 1.2.2), licence CC BY 4.0 as stated on the record.
     The service's own code is GPL-2.0; none of it is redistributed here.
  2. Natural Earth 1:50m populated places, v5.1.2 — public domain
     (https://www.naturalearthdata.com/about/terms-of-use/), fetched as GeoJSON from
     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_populated_places_simple.geojson
     Gives each city's present-day longitude and latitude. Which cities are shown is the
     curated list in pipelines/paleo-globe/cities.csv (one Natural Earth `ne_id` per row);
     no coordinate is typed in by hand.

Why 20 Ma steps: the size budget is 0.7 MB per file and 12 MB for all paleo files.
At 1 decimal a step is 0.29–0.44 MB (`coastlines_low` holds almost no slivers to drop),
so 55 steps of 10 Ma would come to about 20.7 MB. The 28 steps of 20 Ma are 10.43 MB.

What the pipeline does to a coastline step:
  - rounds coordinates to 1 decimal (about 11 km) and drops repeated vertices;
  - drops polygons that collapse to fewer than 3 distinct vertices or cover less than
    MIN_AREA_KM2 after rounding ("slivers");
  - checks that every ring is drawable as a flat longitude/latitude polygon. The service
    already cuts polygons at the antimeridian (at ±179.99) and routes a polygon that
    contains a pole along the antimeridian to ±89.99. A ring with an uncut jump across
    the antimeridian would be filled across the whole globe, so the build stops if one
    appears instead of writing it.
The polygons carry no properties in the source and none are added. Source counts at
retrieval: 549 polygons / 30,945 vertices at 0 Ma, 497 / 28,525 at 200 Ma, 338 / 20,025
at 540 Ma; one to four polygons per step fall under the sliver limit.

What the view adds when drawing (src/views/paleo-globe/view.ts), not stored here: the
polar caps beyond 85.05°, which the map's Mercator tiles cannot hold, and the outlines.

Run from the repo root:  python3 pipelines/build_paleo_globe.py
Raw responses are cached in pipelines/raw/paleo-globe/ (gitignored); delete that
directory to fetch everything again.
"""

from __future__ import annotations

import csv
import json
import math
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "paleo"
RAW = ROOT / "pipelines" / "raw" / "paleo-globe"
CITIES_CSV = ROOT / "pipelines" / "paleo-globe" / "cities.csv"

UA = "map-pipeline/1.0"
GWS = "https://gws.gplates.org"
MODEL = "MULLER2022"
STEPS = list(range(0, 541, 20))
NE_PLACES_URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/"
    "geojson/ne_50m_populated_places_simple.geojson"
)

COORD_DECIMALS = 1
MIN_AREA_KM2 = 500.0
MAX_FILE_BYTES = 700_000
MAX_TOTAL_BYTES = 12_000_000
PAUSE_S = 2.0
EARTH_RADIUS_KM = 6371.0088
# The service marks a point whose crust did not exist at the requested time with 999.99.
NO_CRUST = 999.0

_last_fetch = 0.0


def fetch_text(url: str, timeout: int = 90) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8")


def fetch_cached_json(url: str, cache_name: str, attempts: int = 4) -> Any:
    """Fetch a URL once, one request at a time with a pause, and keep the raw body."""
    global _last_fetch
    RAW.mkdir(parents=True, exist_ok=True)
    cache = RAW / cache_name
    if cache.exists() and cache.stat().st_size > 0:
        return json.loads(cache.read_text(encoding="utf-8"))
    last_error: Exception | None = None
    for attempt in range(attempts):
        wait = PAUSE_S * (attempt + 1) - (time.monotonic() - _last_fetch)
        if wait > 0:
            time.sleep(wait)
        try:
            text = fetch_text(url)
            _last_fetch = time.monotonic()
            data = json.loads(text)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            _last_fetch = time.monotonic()
            last_error = err
            print(f"    attempt {attempt + 1} failed for {url}: {err}")
            continue
        cache.write_text(text, encoding="utf-8")
        return data
    raise RuntimeError(f"Could not fetch {url}: {last_error}")


def write_json(path: Path, payload: Any, summary: str) -> int:
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    size = path.stat().st_size
    print(f"  ✓ {path.relative_to(ROOT)} ({summary}, {size / 1024:.1f} KB)")
    return size


def write_geojson(path: Path, features: list[dict[str, Any]]) -> int:
    fc = {"type": "FeatureCollection", "features": features}
    return write_json(path, fc, f"{len(features):,} features")


def ring_area_km2(ring: list[list[float]]) -> float:
    """Area on the sphere of a ring drawn as a flat longitude/latitude polygon."""
    total = 0.0
    for (lon1, lat1), (lon2, lat2) in zip(ring, ring[1:]):
        total += math.radians(lon2 - lon1) * (
            math.sin(math.radians(lat1)) + math.sin(math.radians(lat2))
        )
    return abs(total) * EARTH_RADIUS_KM * EARTH_RADIUS_KM / 2.0


def uncut_jumps(ring: list[list[float]]) -> list[tuple[list[float], list[float]]]:
    """Edges that jump across the antimeridian anywhere but along a pole."""
    bad = []
    for a, b in zip(ring, ring[1:]):
        if abs(a[0] - b[0]) > 180.0:
            along_pole = abs(a[1]) >= 89.9 and abs(b[1]) >= 89.9 and a[1] * b[1] > 0
            if not along_pole:
                bad.append((a, b))
    return bad


def clean_ring(ring: list[list[float]]) -> list[list[float]]:
    out: list[list[float]] = []
    for lon, lat in ring:
        pt = [round(lon, COORD_DECIMALS), round(lat, COORD_DECIMALS)]
        if not out or out[-1] != pt:
            out.append(pt)
    if out and out[0] != out[-1]:
        out.append(list(out[0]))
    return out


def coast_url(ma: int) -> str:
    return f"{GWS}/reconstruct/coastlines_low/?time={ma}&model={MODEL}"


def build_coastlines() -> int:
    """public/data/paleo/coast-<Ma>.json for every step. Returns the bytes written."""
    OUT.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    for ma in STEPS:
        raw = fetch_cached_json(coast_url(ma), f"coastlines_low-{ma}.json")
        features: list[dict[str, Any]] = []
        src_polys = 0
        src_vertices = 0
        out_vertices = 0
        slivers = 0
        src_area = 0.0
        out_area = 0.0
        for feat in raw["features"]:
            geom = feat["geometry"]
            if geom["type"] == "Polygon":
                polygons = [geom["coordinates"]]
            elif geom["type"] == "MultiPolygon":
                polygons = geom["coordinates"]
            else:
                raise RuntimeError(f"{ma} Ma: unexpected geometry type {geom['type']}")
            for poly in polygons:
                src_polys += 1
                rings = []
                for i, ring in enumerate(poly):
                    src_vertices += len(ring)
                    bad = uncut_jumps(ring)
                    if bad:
                        raise RuntimeError(
                            f"{ma} Ma: a ring crosses the antimeridian uncut at {bad[0]}; "
                            "it would be filled across the globe"
                        )
                    cleaned = clean_ring(ring)
                    area = ring_area_km2(cleaned)
                    if i == 0:
                        src_area += ring_area_km2(ring)
                    if len(cleaned) < 4 or area < MIN_AREA_KM2:
                        if i == 0:
                            rings = []
                            break
                        continue
                    rings.append(cleaned)
                if not rings:
                    slivers += 1
                    continue
                out_area += ring_area_km2(rings[0])
                out_vertices += sum(len(r) for r in rings)
                features.append({
                    "type": "Feature",
                    "properties": {},
                    "geometry": {"type": "Polygon", "coordinates": rings},
                })
        path = OUT / f"coast-{ma}.json"
        size = write_geojson(path, features)
        print(
            f"      {ma:>3} Ma: source {src_polys} polygons / {src_vertices:,} vertices, "
            f"kept {len(features)} / {out_vertices:,}, dropped {slivers} slivers; "
            f"land {src_area / 1e6:.1f} → {out_area / 1e6:.1f} M km²"
        )
        if size > MAX_FILE_BYTES:
            raise RuntimeError(f"{path.name} is {size} bytes, over the {MAX_FILE_BYTES} limit")
        total_bytes += size
    return total_bytes


def load_city_list() -> list[dict[str, Any]]:
    """Curated ne_ids from cities.csv joined to Natural Earth's coordinates."""
    places = fetch_cached_json(NE_PLACES_URL, "ne_50m_populated_places_simple.geojson")
    by_id = {int(f["properties"]["ne_id"]): f for f in places["features"]}
    cities = []
    with CITIES_CSV.open(encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            ne_id = int(row["ne_id"])
            feat = by_id.get(ne_id)
            if feat is None:
                raise RuntimeError(f"ne_id {ne_id} ({row['name']}) is not in Natural Earth")
            props = feat["properties"]
            if props["name"] != row["name"]:
                raise RuntimeError(f"ne_id {ne_id} is {props['name']!r}, not {row['name']!r}")
            lon, lat = feat["geometry"]["coordinates"][:2]
            cities.append({
                "name": props["name"],
                "country": props["adm0name"],
                "neId": ne_id,
                "lon": round(float(lon), 4),
                "lat": round(float(lat), 4),
            })
    return cities


def points_url(cities: list[dict[str, Any]], ma: int) -> str:
    flat = ",".join(f"{c['lon']},{c['lat']}" for c in cities)
    return f"{GWS}/reconstruct/reconstruct_points/?points={flat}&time={ma}&model={MODEL}"


def build_cities() -> int:
    """public/data/paleo/cities.json. Returns the bytes written."""
    OUT.mkdir(parents=True, exist_ok=True)
    cities = load_city_list()
    for city in cities:
        city["path"] = []
    for ma in STEPS:
        raw = fetch_cached_json(points_url(cities, ma), f"reconstruct_points-{ma}.json")
        coords = raw["coordinates"]
        if raw.get("type") != "MultiPoint" or len(coords) != len(cities):
            raise RuntimeError(f"{ma} Ma: expected {len(cities)} points, got {len(coords)}")
        missing = []
        for city, (lon, lat) in zip(cities, coords):
            if abs(lon) > NO_CRUST or abs(lat) > NO_CRUST:
                city["path"].append(None)
                missing.append(city["name"])
            else:
                city["path"].append([round(lon, 2), round(lat, 2)])
        note = f"; no crust yet under {', '.join(missing)}" if missing else ""
        print(f"      {ma:>3} Ma: {len(cities) - len(missing)} of {len(cities)} cities placed{note}")
    payload = {"model": MODEL, "steps": STEPS, "cities": cities}
    return write_json(OUT / "cities.json", payload, f"{len(cities)} cities × {len(STEPS)} steps")


def main() -> None:
    print("Building paleo-globe — Continents Through Deep Time...")
    total = build_coastlines()
    total += build_cities()
    print(f"  total {total / 1e6:.2f} MB in {OUT.relative_to(ROOT)}/")
    if total > MAX_TOTAL_BYTES:
        raise RuntimeError(f"paleo files total {total} bytes, over the {MAX_TOTAL_BYTES} limit")
    print("Done.")


if __name__ == "__main__":
    main()
