#!/usr/bin/env python3
"""A Thousand Lighthouses — OSM single-light snapshot, fetched 2026-12-26.

© OpenStreetMap contributors, https://www.openstreetmap.org/copyright
ODbL 1.0 https://opendatacommons.org/licenses/odbl/1-0/ (also for the derivative).
https://qlever.dev/api/osm-planet (see ?cmd=stats for planet date and updates).
Index updated to 2026-12-25 23:00 UTC. Sorted raw stations.json SHA-256:
4fb44d909a9e9964c85aa17ff646e95b3ca04f75daa83f7e73c74e72cda5bd75
Tag definitions: https://wiki.openstreetmap.org/wiki/Seamarks/Lights

Select man_made=lighthouse with an unnumbered character. Exclude numbered
lights to avoid mixing sectors, and retain any unnumbered sector limits.
Use the centre of the outer bounding box for small lighthouse footprints.
This is a sample of community mapping. Operation is unverified.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import urllib.parse
import urllib.request
from collections import Counter

ROOT = Path(__file__).resolve().parent.parent
SLUG = "a-thousand-lighthouses"
RAW = ROOT / "pipelines" / "raw" / SLUG
OUT = ROOT / "public" / "data"
API = "https://qlever.dev/api/osm-planet"
UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"
FIELDS = {
    "name": "name", "station": "seamark:name", "type": "seamark:type",
    "status": "seamark:status", "lightStatus": "seamark:light:status",
    "disused": "disused", "abandoned": "abandoned", "ruins": "ruins",
    "end": "end_date", "operational": "operational_status", "building": "building",
    "first": "seamark:light:1:colour", "second": "seamark:light:2:colour",
    "indexed": "seamark:light:1:character",
    **{k: "seamark:light:" + k for k in (
        "colour", "period", "sequence", "group", "range", "sector_start", "sector_end",
    )},
}
QUERY = """PREFIX k: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
SELECT * WHERE {
  ?x k:man_made "lighthouse" ; k:seamark:light:character ?character ;
     geo:hasGeometry/geo:asWKT ?w .
""" + "\n".join(f"  OPTIONAL {{ ?x k:{key} ?{k} }}" for k, key in FIELDS.items()) + "\n}"


def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/sparql-results+json"})
    with urllib.request.urlopen(req, timeout=90) as resp:
        return json.load(resp)


def write_geojson(path, features, snapshot):
    fc = {
        "type": "FeatureCollection",
        "attribution": "© OpenStreetMap contributors https://www.openstreetmap.org/copyright",
        "license": "https://opendatacommons.org/licenses/odbl/1-0/",
        "snapshot": snapshot,
        "features": features,
    }
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    print(f"{path.relative_to(ROOT)} ({len(features):,} features, {path.stat().st_size:,} bytes)")


def download():
    before = fetch_json(API + "?cmd=stats")["name-index"]
    rows = fetch_json(API + "?" + urllib.parse.urlencode({"query": QUERY}))["results"]["bindings"]
    if before != fetch_json(API + "?cmd=stats")["name-index"]:
        raise ValueError("QLever changed snapshots, retry")
    records = sorted(({k: v["value"] for k, v in row.items()} for row in rows), key=lambda r: r["x"])
    RAW.mkdir(exist_ok=True, parents=True)
    (RAW / "stations.json").write_text(json.dumps([before, records], sort_keys=True), encoding="utf-8")


def location(wkt):
    if wkt.startswith("POINT("):
        x, y = map(float, wkt[6:-1].split())
    elif wkt.startswith("POLYGON(("):
        outer = wkt[9:].split(")")[0].split(",")
        xs, ys = zip(*(map(float, pair.split()) for pair in outer))
        if max(xs) - min(xs) > .003 or max(ys) - min(ys) > .003:
            return
        x, y = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    else:
        return
    if -180 <= x <= 180 and -85 <= y <= 85:
        return [round(x, 4), round(y, 4)]


def decimal(s):
    if s and re.fullmatch(r"\d+(\.\d+)?", s):
        return float(s)


def properties(r):
    p = {"sourceUrl": r["x"], "colour": r["colour"], "character": r["character"]}
    if name := r.get("name") or r.get("station"):
        p["name"] = name
    for k in ("range", "period"):
        if v := decimal(r.get(k)):
            p[k] = v
    for k in ("group", "sequence", "sector_start", "sector_end"):
        if k in r:
            p[k] = r[k]
    return p


def duplicate(coords, colour, nearby):
    # Collapse coincident node/footprint pairs, keeping opposite harbour lights.
    x, y = coords
    band = math.floor(y * 1000)
    for b in (band - 1, band, band + 1):
        for u, v in nearby.get((b, colour), []):
            if math.hypot((x - u) * math.cos(math.radians(y)), y - v) * 111000 < 25:
                return True
    nearby.setdefault((band, colour), []).append(coords)
    return False


def build_lighthouses(cached=False):
    if not cached:
        download()
    raw = (RAW / "stations.json").read_bytes()
    snapshot, records = json.loads(raw)
    print(snapshot, hashlib.sha256(raw).hexdigest(), len(records), "candidates")
    dropped = Counter()
    features = []
    seen = set()
    nearby = {}
    for r in records:
        coords = location(r["w"])
        if not coords:
            dropped["geometry"] += 1
        elif (r.get("type") not in (None, "light_major", "light_minor", "landmark")
              or any(k in r for k in ("abandoned", "disused", "ruins", "end"))
              or r.get("building") in ("ruins", "construction")
              or r.get("operational") not in (None, "operational")
              or any(r.get(k) not in (None, "permanent") for k in ("status", "lightStatus"))):
            dropped["type or status"] += 1
        elif (any(k in r for k in ("first", "second", "indexed"))
              or r.get("colour") not in ("white", "red", "green", "yellow")
              or r["character"] not in ("F", "Fl", "LFl", "Iso", "Oc")):
            dropped["complex or unknown signal"] += 1
        elif r["x"] in seen or duplicate(coords, r["colour"], nearby):
            dropped["duplicate"] += 1
        else:
            seen.add(r["x"])
            features.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": coords},
                             "properties": properties(r)})
    print(dropped)
    assert len(features) + sum(dropped.values()) == len(records)
    assert len(features) >= 1000
    write_geojson(OUT / (SLUG + ".geojson"), features, snapshot)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cached", action="store_true", help="reuse the last download")
    build_lighthouses(parser.parse_args().cached)
