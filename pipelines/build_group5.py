#!/usr/bin/env python3
"""
Reproducible data pipeline for Group 5 views (History, Science & Weird Geography):
  1. public/data/ancient-world.geojson      — Pleiades Gazetteer of the Ancient World
  2. public/data/unesco-heritage.geojson    — Official UNESCO World Heritage List
  3. public/data/timezones-simple.geojson   — Simplified Natural Earth 10m Time Zones
  4. public/data/solar-time-offset.geojson  — Longitude-resolved Solar vs Civil Time Offset

Pure Python standard library (zero external dependencies).
"""

from __future__ import annotations

import csv
import gzip
import io
import json
import math
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"


def fetch_bytes(url: str, timeout: int = 120) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def write_geojson(path: Path, features: list[dict]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def clean_text(text: str | None, max_len: int = 220) -> str:
    if not text:
        return ""
    s = re.sub(r"<[^>]+>", " ", str(text))
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > max_len:
        s = s[: max_len - 1].rstrip(" ,;:-") + "…"
    return s


# ---------------------------------------------------------------------------
# 1. Pleiades Gazetteer of the Ancient World -> ancient-world.geojson
# ---------------------------------------------------------------------------

SETTLEMENT_TYPES = {
    "settlement",
    "settlement-modern",
    "villa",
    "urban",
    "estate",
    "village",
    "station",
    "oasis",
    "farmstead",
    "city",
    "polis",
    "municipium",
    "colonia",
}
SANCTUARY_TYPES = {
    "sanctuary",
    "temple",
    "temple-2",
    "church",
    "church-2",
    "monastery",
    "synagogue",
    "mosque",
    "shrine",
    "altar",
    "oracle",
    "sacred-way",
    "basilica",
    "mitraeum",
    "mithraeum",
    "cathedral",
}
FORT_TYPES = {
    "fort",
    "fort-2",
    "fortress",
    "tower",
    "wall",
    "wall-2",
    "camp",
    "castra",
    "citadel",
    "watchtower",
    "limes",
    "rampart",
    "castle",
    "garrison",
    "military",
    "palace",
}
PORT_TYPES = {
    "port",
    "harbor",
    "harbour",
    "lighthouse",
    "anchorage",
    "dock",
    "naval-base",
    "pier",
    "quay",
    "shipyard",
}
MONUMENT_TYPES = {
    "monument",
    "theatre",
    "theater",
    "amphitheatre",
    "amphitheater",
    "stadium",
    "circus",
    "hippodrome",
    "aqueduct",
    "bath",
    "baths",
    "bridge",
    "tomb",
    "tumulus",
    "cemetery",
    "necropolis",
    "pyramid",
    "arch",
    "forum",
    "agora",
    "gymnasium",
    "odeum",
    "mausoleum",
    "obelisk",
    "road",
    "milestone",
    "canal",
    "cistern",
    "dam",
    "nymphaeum",
    "statue",
    "inscription",
    "library",
}
SKIP_TYPES = {"unlocated", "unlabeled", "label", "unknown", "findspot"}


def bucket_pleiades_type(raw_types: str) -> tuple[str, int]:
    """Return (bucket, priority_score)."""
    tokens = [t.strip().lower() for t in (raw_types or "").split(",") if t.strip()]
    if not tokens:
        return ("Other", 0)
    tset = set(tokens)
    # Priority ordering: distinctive landmark types first, then settlements
    if tset & PORT_TYPES:
        return ("Port", 5)
    if tset & SANCTUARY_TYPES:
        return ("Sanctuary", 5)
    if tset & FORT_TYPES:
        return ("Fort", 4)
    if tset & MONUMENT_TYPES:
        return ("Monument", 4)
    if tset & SETTLEMENT_TYPES:
        return ("Settlement", 4)
    if tset <= SKIP_TYPES:
        return ("Skip", -1)
    return ("Other", 1)


def extract_pleiades_eras(tp_str: str, min_date: int | None, max_date: int | None) -> str:
    """Return compact subset string of 'ACHRL' (Archaic, Classical, Hellenistic, Roman, Late Antiquity)."""
    found: list[str] = []
    for code in ("A", "C", "H", "R", "L"):
        if code in (tp_str or ""):
            found.append(code)
    if not found and min_date is not None and max_date is not None:
        ranges = [
            ("A", -750, -550),
            ("C", -550, -330),
            ("H", -330, -30),
            ("R", -30, 300),
            ("L", 300, 640),
        ]
        for code, lo, hi in ranges:
            if min_date <= hi and max_date >= lo:
                found.append(code)
    return "".join(found)


def build_ancient_world() -> None:
    print("1. Pleiades Gazetteer of the Ancient World...")
    url = "https://atlantides.org/downloads/pleiades/dumps/pleiades-places-latest.csv.gz"
    raw_gz = fetch_bytes(url)
    text = gzip.decompress(raw_gz).decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text))

    candidates: list[tuple[float, dict]] = []
    for row in reader:
        lat_s = (row.get("reprLat") or "").strip()
        lon_s = (row.get("reprLong") or "").strip()
        if not lat_s or not lon_s:
            continue
        try:
            lat = float(lat_s)
            lon = float(lon_s)
        except ValueError:
            continue
        if not (-85 <= lat <= 85 and -180 <= lon <= 180):
            continue

        title = (row.get("title") or "").strip()
        if not title or title.lower().startswith("untitled") or title.lower() == "unlocated":
            continue

        bucket, type_prio = bucket_pleiades_type(row.get("featureTypes") or "")
        if bucket == "Skip":
            continue

        def parse_int(val: str | None) -> int | None:
            v = (val or "").strip()
            if not v:
                return None
            try:
                return int(float(v))
            except ValueError:
                return None

        min_d = parse_int(row.get("minDate"))
        max_d = parse_int(row.get("maxDate"))
        eras = extract_pleiades_eras(row.get("timePeriods") or "", min_d, max_d)
        if not eras:
            # Skip purely modern/undated items so the Ancient World dataset stays authentic
            continue

        desc = clean_text(row.get("description"), 130)
        # Skip boilerplate generic descriptions unless high-value type
        is_generic = (
            not desc
            or desc.startswith("An ancient place, cited:")
            or desc.startswith("An ancient settlement, attested by literary")
        )
        conn_count = len([x for x in (row.get("connectsWith") or "").split(",") if x.strip()])
        has_conn_count = len([x for x in (row.get("hasConnectionsWith") or "").split(",") if x.strip()])
        precision = (row.get("locationPrecision") or "").strip()

        # Score well-attested / historically rich places highest
        score = type_prio * 3.0
        if not is_generic:
            score += 6.0 + min(len(desc) / 60.0, 3.0)
        elif desc:
            score += 1.0
        score += min(conn_count + has_conn_count, 10) * 0.8
        score += len(eras) * 0.9
        if precision == "precise":
            score += 2.0
        if bucket == "Other":
            score -= 3.0

        # Keep clean compact properties
        props: dict[str, object] = {
            "id": str(row.get("id") or "").strip(),
            "n": title[:80],
            "t": bucket,
            "e": eras,
        }
        if min_d is not None:
            props["mn"] = min_d
        if max_d is not None:
            props["mx"] = max_d
        if desc:
            props["d"] = desc

        feat = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": props,
        }
        candidates.append((score, feat))

    # Sort descending by attestation score and keep top ~10,800 places (~2.3–2.5 MB)
    candidates.sort(key=lambda item: item[0], reverse=True)
    target_count = 10800
    selected = [feat for _, feat in candidates[:target_count]]
    write_geojson(OUT / "ancient-world.geojson", selected)


# ---------------------------------------------------------------------------
# 2. Official UNESCO World Heritage List -> unesco-heritage.geojson
# ---------------------------------------------------------------------------

def extract_unesco_point(feat: dict) -> tuple[float, float] | None:
    p = feat.get("properties") or {}
    gp = p.get("geo_point_2d")
    if isinstance(gp, dict) and gp.get("lon") is not None and gp.get("lat") is not None:
        try:
            return (float(gp["lon"]), float(gp["lat"]))
        except (TypeError, ValueError):
            pass

    geom = feat.get("geometry") or {}
    gtype = geom.get("type")
    coords = geom.get("coordinates")
    if gtype == "Point" and isinstance(coords, list) and len(coords) >= 2:
        return (float(coords[0]), float(coords[1]))
    if gtype == "MultiPoint" and isinstance(coords, list) and coords:
        lons = [float(c[0]) for c in coords if isinstance(c, list) and len(c) >= 2]
        lats = [float(c[1]) for c in coords if isinstance(c, list) and len(c) >= 2]
        if lons and lats:
            return (sum(lons) / len(lons), sum(lats) / len(lats))
    return None


def build_unesco_heritage() -> None:
    print("2. UNESCO World Heritage List...")
    url = "https://data.unesco.org/api/explore/v2.1/catalog/datasets/whc001/exports/geojson"
    raw = json.loads(fetch_bytes(url).decode("utf-8", errors="replace"))

    features: list[dict] = []
    for f in raw.get("features", []):
        pt = extract_unesco_point(f)
        if not pt:
            continue
        lon, lat = pt
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue

        p = f.get("properties") or {}
        id_no = str(p.get("id_no") or "").strip()
        name = clean_text(p.get("name_en") or p.get("name_fr") or "World Heritage Site", 140)
        cat = str(p.get("category") or "Cultural").strip()
        if cat not in ("Cultural", "Natural", "Mixed"):
            cat = "Cultural"

        states = p.get("states_names")
        if isinstance(states, list):
            country = ", ".join(str(s).strip() for s in states if s)
        else:
            country = str(states or "").strip()
        country = clean_text(country, 110)

        region = clean_text(p.get("region") or "", 60)

        year_raw = p.get("date_inscribed")
        try:
            year = int(str(year_raw).strip()[:4])
        except (TypeError, ValueError):
            year = 1978

        danger_raw = p.get("danger")
        danger = 1 if str(danger_raw).strip().lower() in ("true", "1", "yes") else 0

        desc = clean_text(p.get("short_description_en") or p.get("description_en") or "", 220)
        site_url = f"https://whc.unesco.org/en/list/{id_no}" if id_no else "https://whc.unesco.org/en/list/"

        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
            "properties": {
                "id": id_no,
                "n": name,
                "c": cat,
                "co": country,
                "r": region,
                "y": year,
                "d": danger,
                "desc": desc,
                "u": site_url,
            },
        })

    # Sort so danger sites render cleanly on top when needed
    features.sort(key=lambda item: (item["properties"]["d"], item["properties"]["y"]))
    write_geojson(OUT / "unesco-heritage.geojson", features)


# ---------------------------------------------------------------------------
# 3 & 4. Timezones & Longitude-Resolved Solar Time Offset
# ---------------------------------------------------------------------------

def point_to_segment_dist_sq(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx = bx - ax
    dy = by - ay
    if dx == 0 and dy == 0:
        return (px - ax) ** 2 + (py - ay) ** 2
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    cx = ax + t * dx
    cy = ay + t * dy
    return (px - cx) ** 2 + (py - cy) ** 2


def douglas_peucker(pts: list[list[float]], tol_sq: float) -> list[list[float]]:
    if len(pts) <= 2:
        return pts
    # Iterative DP to avoid recursion limits on huge rings
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        lo, hi = stack.pop()
        if hi - lo <= 1:
            continue
        ax, ay = pts[lo][0], pts[lo][1]
        bx, by = pts[hi][0], pts[hi][1]
        max_d = -1.0
        idx = -1
        for i in range(lo + 1, hi):
            d = point_to_segment_dist_sq(pts[i][0], pts[i][1], ax, ay, bx, by)
            if d > max_d:
                max_d = d
                idx = i
        if max_d > tol_sq and idx != -1:
            keep[idx] = True
            stack.append((lo, idx))
            stack.append((idx, hi))
    return [pts[i] for i in range(len(pts)) if keep[i]]


def simplify_ring(ring: list[list[float]], tol: float, decimals: int = 2) -> list[list[float]] | None:
    if len(ring) < 4:
        return None
    # Split closed ring into two halves so start/end doesn't collapse
    mid = len(ring) // 2
    tol_sq = tol * tol
    part1 = douglas_peucker(ring[: mid + 1], tol_sq)
    part2 = douglas_peucker(ring[mid:], tol_sq)
    merged = part1[:-1] + part2
    rounded: list[list[float]] = []
    for p in merged:
        rp = [round(float(p[0]), decimals), round(float(p[1]), decimals)]
        if not rounded or rounded[-1] != rp:
            rounded.append(rp)
    if len(rounded) < 3:
        return None
    if rounded[0] != rounded[-1]:
        rounded.append(rounded[0])
    if len(rounded) < 4:
        return None
    return rounded


def simplify_polygon_coords(poly: list[list[list[float]]], tol: float, decimals: int = 2) -> list[list[list[float]]] | None:
    outer = simplify_ring(poly[0], tol, decimals)
    if not outer:
        return None
    rings = [outer]
    for hole in poly[1:]:
        sh = simplify_ring(hole, tol, decimals)
        if sh:
            rings.append(sh)
    return rings


def format_utc_name(zone: float) -> str:
    if zone == 0:
        return "UTC±0"
    sign = "+" if zone > 0 else "-"
    az = abs(zone)
    hrs = int(az)
    mins = int(round((az - hrs) * 60))
    if mins == 0:
        return f"UTC{sign}{hrs}"
    return f"UTC{sign}{hrs}:{mins:02d}"


def format_solar_noon(offset_min: int) -> str:
    # Solar noon in local civil clock time = 12:00 + offset_min
    total = (12 * 60 + offset_min) % (24 * 60)
    hh = total // 60
    mm = total % 60
    return f"{hh:02d}:{mm:02d}"


def ring_bbox(ring: list[list[float]]) -> tuple[float, float, float, float]:
    xs = [p[0] for p in ring]
    ys = [p[1] for p in ring]
    return (min(xs), min(ys), max(xs), max(ys))


def point_in_ring(x: float, y: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def extract_indexed_polygons(
    geojson_obj: dict, simplify_tol: float = 0.0
) -> list[tuple[tuple[float, float, float, float], list[list[list[float]]], dict]]:
    """Return list of (outer_bbox, poly_rings, properties) for fast point-in-polygon queries."""
    indexed = []

    def add_poly(poly: list[list[list[float]]], props: dict) -> None:
        if not poly or not poly[0]:
            return
        use_poly = simplify_polygon_coords(poly, simplify_tol, 3) if simplify_tol > 0 else poly
        if not use_poly:
            use_poly = poly
        bb = ring_bbox(use_poly[0])
        indexed.append((bb, use_poly, props))

    for f in geojson_obj.get("features", []):
        geom = f.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        props = f.get("properties") or {}
        if gtype == "Polygon" and coords:
            add_poly(coords, props)
        elif gtype == "MultiPolygon" and coords:
            for poly in coords:
                add_poly(poly, props)
    return indexed


def point_in_poly(x: float, y: float, poly: list[list[list[float]]]) -> bool:
    if not point_in_ring(x, y, poly[0]):
        return False
    for hole in poly[1:]:
        if point_in_ring(x, y, hole):
            return False
    return True


def build_timezones_and_solar_offset() -> None:
    print("3. Natural Earth 10m Time Zones (simplified)...")
    tz_url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_time_zones.geojson"
    tz_raw = json.loads(fetch_bytes(tz_url).decode("utf-8", errors="replace"))

    simple_features: list[dict] = []
    for f in tz_raw.get("features", []):
        geom = f.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        p = f.get("properties") or {}
        zone = float(p.get("zone", 0))
        name = format_utc_name(zone)
        places = clean_text(p.get("places") or "", 110)

        new_geom = None
        if gtype == "Polygon" and coords:
            sp = simplify_polygon_coords(coords, tol=0.10, decimals=2)
            if sp:
                new_geom = {"type": "Polygon", "coordinates": sp}
        elif gtype == "MultiPolygon" and coords:
            polys = []
            for poly in coords:
                sp = simplify_polygon_coords(poly, tol=0.10, decimals=2)
                if sp:
                    polys.append(sp)
            if polys:
                new_geom = {"type": "MultiPolygon", "coordinates": polys}

        if new_geom:
            simple_features.append({
                "type": "Feature",
                "geometry": new_geom,
                "properties": {
                    "zone": zone,
                    "name": name,
                    "places": places,
                },
            })

    write_geojson(OUT / "timezones-simple.geojson", simple_features)

    print("4. Longitude-Resolved Solar Time Offset (land-masked vertical strips)...")
    land_url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson"
    land_raw = json.loads(fetch_bytes(land_url).decode("utf-8", errors="replace"))

    land_polys = extract_indexed_polygons(land_raw, simplify_tol=0.06)
    tz_polys = extract_indexed_polygons(tz_raw, simplify_tol=0.05)

    # Spatial index by 10-degree longitude bucket for fast pure-Python lookup
    def build_lon_buckets(polys):
        buckets: dict[int, list] = {b: [] for b in range(-18, 19)}
        for item in polys:
            minx, _, maxx, _ = item[0]
            b0 = max(-18, int(math.floor(minx / 10.0)))
            b1 = min(18, int(math.floor(maxx / 10.0)))
            for b in range(b0, b1 + 1):
                buckets[b].append(item)
        return buckets

    land_buckets = build_lon_buckets(land_polys)
    tz_buckets = build_lon_buckets(tz_polys)

    def is_land(lon: float, lat: float) -> bool:
        b = max(-18, min(18, int(math.floor(lon / 10.0))))
        for bb, poly, _ in land_buckets[b]:
            if bb[0] <= lon <= bb[2] and bb[1] <= lat <= bb[3]:
                if point_in_poly(lon, lat, poly):
                    return True
        return False

    def lookup_tz(lon: float, lat: float) -> tuple[float, str, str] | None:
        b = max(-18, min(18, int(math.floor(lon / 10.0))))
        best = None
        for bb, poly, props in tz_buckets[b]:
            if bb[0] <= lon <= bb[2] and bb[1] <= lat <= bb[3]:
                if point_in_poly(lon, lat, poly):
                    zone = float(props.get("zone", 0))
                    places = clean_text(props.get("places") or "", 90)
                    # Prefer non-ocean polygon if any tiny overlap occurs
                    is_ocean = places.endswith("Ocean") or places == "Antarctica"
                    if not is_ocean:
                        return (zone, format_utc_name(zone), places)
                    if best is None:
                        best = (zone, format_utc_name(zone), places)
        return best

    # High-resolution sampling grid (0.75° lon × 0.5° lat) across inhabited latitudes (-56° to +78°),
    # vertically merged per longitude column & timezone so coastal silhouettes are crisp while
    # keeping feature count & file size compact (< 1.2 MB)!
    dlon = 0.75
    dlat = 0.5
    lat_min = -56.0
    lat_max = 78.0
    n_lat = int(round((lat_max - lat_min) / dlat))

    strip_features: list[dict] = []
    lon_steps = int(round(360.0 / dlon))

    for ix in range(lon_steps):
        lon0 = -180.0 + ix * dlon
        lon1 = lon0 + dlon
        lon_c = lon0 + dlon * 0.5

        # Track active contiguous vertical run: (lat_start, lat_end, zone, tz_name)
        run = None

        def flush_run(r) -> None:
            if r is None:
                return
            la0, la1, zone, tz_name = r
            offset_min = int(round(zone * 60.0 - lon_c * 4.0))
            while offset_min > 720:
                offset_min -= 1440
            while offset_min <= -720:
                offset_min += 1440

            strip_features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[
                        [round(lon0, 2), round(la0, 2)],
                        [round(lon1, 2), round(la0, 2)],
                        [round(lon1, 2), round(la1, 2)],
                        [round(lon0, 2), round(la1, 2)],
                        [round(lon0, 2), round(la0, 2)],
                    ]],
                },
                "properties": {
                    "z": zone,
                    "tz": tz_name,
                    "lon": round(lon_c, 2),
                    "off": offset_min,
                    "abs": abs(offset_min),
                    "sn": format_solar_noon(offset_min),
                },
            })

        for iy in range(n_lat):
            la0 = lat_min + iy * dlat
            la1 = la0 + dlat
            lat_c = la0 + dlat * 0.5

            if not is_land(lon_c, lat_c):
                flush_run(run)
                run = None
                continue

            tz_info = lookup_tz(lon_c, lat_c)
            if tz_info is None:
                flush_run(run)
                run = None
                continue

            zone, tz_name, _ = tz_info
            if run is not None and run[2] == zone and abs(run[1] - la0) < 1e-6:
                run = (run[0], la1, zone, tz_name)
            else:
                flush_run(run)
                run = (la0, la1, zone, tz_name)

        flush_run(run)

    write_geojson(OUT / "solar-time-offset.geojson", strip_features)


def main() -> None:
    print("Building Group 5 datasets (History, Science & Weird Geography)...")
    build_ancient_world()
    build_unesco_heritage()
    build_timezones_and_solar_offset()
    print("Done.")


if __name__ == "__main__":
    main()
