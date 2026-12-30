#!/usr/bin/env python3
"""
Reproducible data pipeline for `map`.
Downloads public open GIS datasets + OpenStreetMap specialty coffee shops/roasters,
normalizes attributes, rounds coordinates to keep files lean, and writes GeoJSON
assets into public/data/.
"""

import csv
import io
import json
import math
import os
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "history").mkdir(parents=True, exist_ok=True)

UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"


def fetch_bytes(url: str, data: bytes | None = None, timeout: int = 90) -> bytes:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def round_coords(obj, decimals: int = 3):
    if isinstance(obj, list):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(x), decimals) for x in obj[:2]]
        return [round_coords(item, decimals) for item in obj]
    return obj


def write_geojson(path: Path, features: list[dict]):
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.0f} KB)")


def build_submarine_cables():
    print("1. TeleGeography Submarine Cables & Landings...")
    cables_raw = json.loads(fetch_bytes("https://www.submarinecablemap.com/api/v3/cable/cable-geo.json"))
    cables = []
    for f in cables_raw.get("features", []):
        geom = f.get("geometry")
        if not geom:
            continue
        p = f.get("properties") or {}
        cables.append({
            "type": "Feature",
            "geometry": {"type": geom["type"], "coordinates": round_coords(geom["coordinates"], 2)},
            "properties": {
                "id": p.get("id", ""),
                "name": p.get("name", "Subsea Cable"),
                "color": p.get("color", "#38bdf8"),
            },
        })
    write_geojson(OUT / "submarine-cables.geojson", cables)

    land_raw = json.loads(fetch_bytes("https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json"))
    landings = []
    for f in land_raw.get("features", []):
        geom = f.get("geometry")
        if not geom:
            continue
        p = f.get("properties") or {}
        landings.append({
            "type": "Feature",
            "geometry": {"type": geom["type"], "coordinates": round_coords(geom["coordinates"], 3)},
            "properties": {
                "id": p.get("id", ""),
                "name": p.get("name", "Landing Station"),
            },
        })
    write_geojson(OUT / "submarine-landings.geojson", landings)


def build_power_plants():
    print("2. WRI Global Power Plant Database...")
    raw = fetch_bytes(
        "https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv"
    ).decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    features = []
    for row in reader:
        try:
            lat = float(row["latitude"])
            lon = float(row["longitude"])
            mw = float(row["capacity_mw"] or 0)
        except (ValueError, KeyError):
            continue
        fuel = (row.get("primary_fuel") or "Other").strip()
        year = row.get("commissioning_year") or ""
        if year:
            try:
                year = str(int(float(year)))
            except ValueError:
                year = ""
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": {
                "n": (row.get("name") or "Power Plant").strip(),
                "c": (row.get("country_long") or row.get("country") or "").strip(),
                "f": fuel,
                "mw": round(mw, 1),
                "o": (row.get("owner") or "").strip()[:60],
                "y": year,
            },
        })
    write_geojson(OUT / "power-plants.geojson", features)


def slerp_segments(lon1: float, lat1: float, lon2: float, lat2: float, steps: int = 24):
    deg = math.pi / 180.0
    def to_vec(lo, la):
        return (math.cos(la * deg) * math.cos(lo * deg), math.cos(la * deg) * math.sin(lo * deg), math.sin(la * deg))
    p1 = to_vec(lon1, lat1)
    p2 = to_vec(lon2, lat2)
    dot = max(-1.0, min(1.0, p1[0] * p2[0] + p1[1] * p2[1] + p1[2] * p2[2]))
    omega = math.acos(dot)
    sin_o = math.sin(omega)
    segs = [[]]
    prev_lon = None
    for i in range(steps + 1):
        t = i / steps
        if sin_o < 1e-5:
            x, y, z = p1
        else:
            a = math.sin((1 - t) * omega) / sin_o
            b = math.sin(t * omega) / sin_o
            x = a * p1[0] + b * p2[0]
            y = a * p1[1] + b * p2[1]
            z = a * p1[2] + b * p2[2]
        la = math.asin(max(-1.0, min(1.0, z))) / deg
        lo = math.atan2(y, x) / deg
        if prev_lon is not None and abs(lo - prev_lon) > 180:
            segs.append([])
        segs[-1].append([round(lo, 2), round(la, 2)])
        prev_lon = lo
    return [s for s in segs if len(s) >= 2]


def build_aviation():
    print("3. OpenFlights Airports & Routes...")
    airports_raw = fetch_bytes("https://raw.githubusercontent.com/jpatokal/openflights/master/data/airports.dat").decode("utf-8", errors="replace")
    airports = {}
    for row in csv.reader(io.StringIO(airports_raw)):
        if len(row) < 8:
            continue
        iata = row[4].strip()
        if not iata or iata == "\\N" or len(iata) != 3:
            continue
        try:
            lat = float(row[6])
            lon = float(row[7])
        except ValueError:
            continue
        airports[iata] = {
            "iata": iata,
            "name": row[1].strip(),
            "city": row[2].strip(),
            "country": row[3].strip(),
            "lon": lon,
            "lat": lat,
            "routes": 0,
        }

    routes_raw = fetch_bytes("https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat").decode("utf-8", errors="replace")
    pair_counts: dict[tuple[str, str], int] = {}
    for row in csv.reader(io.StringIO(routes_raw)):
        if len(row) < 6:
            continue
        src, dst = row[2].strip(), row[4].strip()
        if src in airports and dst in airports and src != dst:
            airports[src]["routes"] += 1
            airports[dst]["routes"] += 1
            pair = (src, dst) if src < dst else (dst, src)
            pair_counts[pair] = pair_counts.get(pair, 0) + 1

    airport_features = []
    for ap in airports.values():
        if ap["routes"] == 0:
            continue
        airport_features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(ap["lon"], 3), round(ap["lat"], 3)]},
            "properties": {
                "iata": ap["iata"],
                "n": ap["name"],
                "ci": ap["city"],
                "co": ap["country"],
                "r": ap["routes"],
            },
        })
    write_geojson(OUT / "airports.geojson", airport_features)

    # Top 650 busiest air corridors as clean great-circle MultiLineStrings
    top_pairs = sorted(pair_counts.items(), key=lambda kv: kv[1], reverse=True)[:650]
    route_features = []
    for (a, b), count in top_pairs:
        ap1, ap2 = airports[a], airports[b]
        segs = slerp_segments(ap1["lon"], ap1["lat"], ap2["lon"], ap2["lat"], 22)
        intl = ap1["country"] != ap2["country"]
        route_features.append({
            "type": "Feature",
            "geometry": {"type": "MultiLineString", "coordinates": segs},
            "properties": {
                "p": f"{a} ↔ {b}",
                "from": f"{ap1['city']} ({a})",
                "to": f"{ap2['city']} ({b})",
                "k": count,
                "intl": 1 if intl else 0,
            },
        })
    write_geojson(OUT / "flight-routes.geojson", route_features)


def build_tectonic_plates():
    print("4. PB2002 Tectonic Plate Boundaries...")
    raw = json.loads(fetch_bytes("https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_boundaries.json"))
    features = []
    for f in raw.get("features", []):
        geom = f.get("geometry")
        if not geom:
            continue
        p = f.get("properties") or {}
        features.append({
            "type": "Feature",
            "geometry": {"type": geom["type"], "coordinates": round_coords(geom["coordinates"], 2)},
            "properties": {
                "n": p.get("Name", "Plate Boundary"),
                "t": p.get("Type", "boundary"),
            },
        })
    write_geojson(OUT / "tectonic-plates.geojson", features)


def build_railroads():
    print("5. Natural Earth 10m Global Railroads...")
    raw = json.loads(fetch_bytes("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_railroads.geojson"))
    features = []
    for f in raw.get("features", []):
        geom = f.get("geometry")
        if not geom:
            continue
        p = f.get("properties") or {}
        # Simplify line vertices to keep global rail payload crisp & lightweight
        coords = geom["coordinates"]
        if geom["type"] == "LineString" and len(coords) > 6:
            coords = coords[::4] + [coords[-1]]
        elif geom["type"] == "MultiLineString":
            coords = [line[::4] + [line[-1]] if len(line) > 6 else line for line in coords]
        features.append({
            "type": "Feature",
            "geometry": {"type": geom["type"], "coordinates": round_coords(coords, 2)},
            "properties": {
                "s": int(p.get("scalerank") or 8),
                "c": p.get("continent") or "",
                "cat": p.get("category") or "Rail",
            },
        })
    write_geojson(OUT / "railroads.geojson", features)


def build_active_fires():
    print("6. NASA FIRMS MODIS Global Active Fires (24h)...")
    raw = fetch_bytes("https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Global_24h.csv").decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    features = []
    for row in reader:
        try:
            lat = float(row["latitude"])
            lon = float(row["longitude"])
            frp = float(row["frp"] or 0)
            conf = int(float(row["confidence"] or 0))
            bright = float(row["brightness"] or 0)
        except (ValueError, KeyError):
            continue
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": {
                "frp": round(frp, 1),
                "conf": conf,
                "b": round(bright, 1),
                "d": row.get("acq_date", ""),
                "dn": row.get("daynight", "D"),
            },
        })
    write_geojson(OUT / "active-fires.geojson", features)


def build_languages():
    print("7. Glottolog World Languages...")
    # Keep this release in sync with the citation and DOI in public/studio-credits.html.
    raw = fetch_bytes("https://raw.githubusercontent.com/glottolog/glottolog-cldf/v5.4/cldf/languages.csv").decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    # First pass: collect family names by ID
    rows = list(reader)
    id_to_name = {r.get("ID", ""): r.get("Name", "") for r in rows}
    features = []
    for r in rows:
        if (r.get("Level") or "").strip().lower() != "language":
            continue
        if not r.get("Latitude") or not r.get("Longitude"):
            continue
        try:
            lat = float(r["Latitude"])
            lon = float(r["Longitude"])
        except ValueError:
            continue
        fam_id = (r.get("Family_ID") or "").strip()
        fam_name = id_to_name.get(fam_id, fam_id or "Isolate")
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 3), round(lat, 3)]},
            "properties": {
                "id": r.get("ID", ""),
                "n": r.get("Name", "Language"),
                "m": r.get("Macroarea", "Unknown") or "Unknown",
                "f": fam_name,
                "iso": r.get("ISO639P3code", "") or "",
            },
        })
    write_geojson(OUT / "languages.geojson", features)


def simplify_ring(ring, step: int):
    if len(ring) <= 10:
        return round_coords(ring, 2)
    pts = ring[::step]
    if pts[-1] != ring[-1]:
        pts.append(ring[-1])
    if len(pts) < 4:
        pts = ring
    return round_coords(pts, 2)


def simplify_geom(geom, step: int = 2):
    t = geom["type"]
    c = geom["coordinates"]
    if t == "Polygon":
        return {"type": t, "coordinates": [simplify_ring(r, step) for r in c]}
    if t == "MultiPolygon":
        return {"type": t, "coordinates": [[simplify_ring(r, step) for r in poly] for poly in c]}
    return {"type": t, "coordinates": round_coords(c, 2)}


def build_historical_borders():
    print("8. Historical Basemaps (10 Iconic Eras: 1000 BCE → 1994)...")
    eras = [
        ("bc1000", "world_bc1000.geojson"),
        ("bc323", "world_bc323.geojson"),
        ("bc1", "world_bc1.geojson"),
        ("600", "world_600.geojson"),
        ("1279", "world_1279.geojson"),
        ("1500", "world_1500.geojson"),
        ("1815", "world_1815.geojson"),
        ("1914", "world_1914.geojson"),
        ("1938", "world_1938.geojson"),
        ("1994", "world_1994.geojson"),
    ]
    base = "https://raw.githubusercontent.com/aourednik/historical-basemaps/master/geojson/"
    for key, fname in eras:
        raw = json.loads(fetch_bytes(base + fname))
        features = []
        for idx, f in enumerate(raw.get("features", [])):
            geom = f.get("geometry")
            if not geom:
                continue
            p = f.get("properties") or {}
            name = (p.get("NAME") or p.get("SUBJECTO") or p.get("PARTOF") or "Unclaimed / Unknown").strip()
            # Stable color bucket hash from empire name
            h = sum(ord(ch) * (i + 1) for i, ch in enumerate(name)) % 12
            features.append({
                "type": "Feature",
                "geometry": simplify_geom(geom, step=3),
                "properties": {
                    "n": name,
                    "c": h,
                },
            })
        write_geojson(OUT / "history" / f"{key}.geojson", features)


def build_specialty_coffee():
    print("9. Global Specialty Coffee Shops & Micro-Roasters (OpenStreetMap Overpass)...")
    # Fast indexed Overpass tag lookups (no slow global regex scan over 2M generic cafes)
    query = """
[out:json][timeout:90];
(
  nwr["craft"="coffee_roaster"];
  nwr["craft"="roaster"];
  nwr["shop"="coffee"];
  nwr["amenity"="cafe"]["coffee"="specialty"];
  nwr["amenity"="cafe"]["specialty_coffee"="yes"];
  nwr["amenity"="cafe"]["coffee:roaster"];
  nwr["amenity"="cafe"]["roastery"="yes"];
  nwr["amenity"="cafe"]["micro_roastery"="yes"];
  nwr["amenity"="cafe"]["coffee:pour_over"="yes"];
);
out center tags;
""".strip()

    endpoints = [
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
        "https://overpass-api.de/api/interpreter",
    ]
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    raw = None
    last_err = None
    for ep in endpoints:
        try:
            print(f"    querying {ep} ...")
            raw = json.loads(fetch_bytes(ep, data=payload, timeout=200))
            if "elements" in raw:
                break
        except Exception as e:
            last_err = e
            print(f"    failed on {ep}: {e}")
    if not raw or "elements" not in raw:
        raise RuntimeError(f"Overpass query failed: {last_err}")

    exclude_chains = ("starbucks", "dunkin", "tim hortons", "costa coffee", "nespresso", "tchibo", "lavazza", "mcdonald", "pret a manger", "peet's")
    seen = set()
    features = []
    for el in raw["elements"]:
        tags = el.get("tags") or {}
        name = (tags.get("name") or tags.get("brand") or "").strip()
        if not name:
            continue
        lname = name.lower()
        if any(ch in lname for ch in exclude_chains):
            continue
        # Skip non-coffee roasters (cocoa, nuts, malt, chestnuts)
        prod = (tags.get("product") or "").lower()
        if tags.get("craft") == "roaster" and prod and "coffee" not in prod and "kaffee" not in prod:
            continue
        if el["type"] == "node":
            lat, lon = el.get("lat"), el.get("lon")
        else:
            center = el.get("center") or {}
            lat, lon = center.get("lat"), center.get("lon")
        if lat is None or lon is None:
            continue

        dedup_key = (lname, round(float(lat), 3), round(float(lon), 3))
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        is_roaster = (
            tags.get("craft") in ("coffee_roaster", "roaster")
            or tags.get("roasting") == "yes"
            or tags.get("roastery") == "yes"
            or tags.get("micro_roastery") == "yes"
            or any(w in lname for w in ("roast", "rösterei", "röst", "brennerei", "torréfact", "torrefact", "brand", "rosteri"))
        )
        kind = "Roaster & Cafe" if (is_roaster and tags.get("amenity") == "cafe") else ("Coffee Roaster" if is_roaster else "Specialty Cafe")

        city = (tags.get("addr:city") or tags.get("addr:suburb") or "").strip()
        country = (tags.get("addr:country") or "").strip()
        roaster_brand = (tags.get("coffee:roaster") or "").strip()
        website = (tags.get("website") or tags.get("contact:website") or "").strip()
        if website and not website.startswith(("http://", "https://")):
            website = "https://" + website

        props = {
            "n": name,
            "k": kind,
        }
        if city:
            props["ci"] = city
        if country:
            props["co"] = country
        if roaster_brand:
            props["rb"] = roaster_brand
        if website:
            props["w"] = website
        if tags.get("coffee:pour_over") == "yes":
            props["po"] = 1

        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(float(lon), 4), round(float(lat), 4)]},
            "properties": props,
        })

    write_geojson(OUT / "specialty-coffee.geojson", features)


if __name__ == "__main__":
    import sys
    tasks = {
        "cables": build_submarine_cables,
        "power": build_power_plants,
        "aviation": build_aviation,
        "plates": build_tectonic_plates,
        "railroads": build_railroads,
        "fires": build_active_fires,
        "languages": build_languages,
        "history": build_historical_borders,
        "coffee": build_specialty_coffee,
    }
    selected = sys.argv[1:] if len(sys.argv) > 1 else list(tasks.keys())
    for key in selected:
        tasks[key]()
    print("\nSelected datasets built successfully!")
