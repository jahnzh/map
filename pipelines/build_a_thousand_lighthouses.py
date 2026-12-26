#!/usr/bin/env python3
"""A Thousand Lighthouses — OSM lighthouse snapshot, fetched 2026-12-26.

© OpenStreetMap contributors, https://www.openstreetmap.org/copyright
ODbL 1.0 https://opendatacommons.org/licenses/odbl/1-0/ (also for the derivative).
https://qlever.dev/api/osm-planet (see ?cmd=stats for planet date and updates).
Index updated to 2026-12-25 23:00 UTC. The release extract is pinned below.
Use --cached for exact replay. A fresh fetch writes a new content-addressed
cache. Review any changes before updating RELEASE_SHA256 and README counts.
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
RELEASE_SHA256 = "867378c16c23f1892997bd0462e0e1fbb968d5ce3e05b75577bd65beb343d1fb"
FIELDS = {
    "name": "name", "station": "seamark:name", "type": "seamark:type",
    "stationStatus": "seamark:status", "lightStatus": "seamark:light:status",
    "end": "end_date", "operational_status": "operational_status", "building": "building",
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


KEY = "https://www.openstreetmap.org/wiki/Key:"
CANDIDATES = f"""PREFIX k: <{KEY}>
SELECT %s WHERE {{
  ?x k:man_made "lighthouse" ; k:seamark:light:character ?c ; ?p ?v .
  %s
}}"""
# Discover all indexed fields, including sectors with no indexed colour or
# character. Do not cap the number of sectors or rely on consecutive indices.
INDEXED = re.compile(r"^seamark:light:[0-9]+(?::|$)")
LIFECYCLE = re.compile(
    r"^(?:abandoned|disused|ruins|ruined|demolished|destroyed|removed|razed|"
    r"dismantled|decommissioned|proposed|construction|planned|historic:man_made)(?::|$)"
)


def relevant(key):
    return (LIFECYCLE.match(key) or INDEXED.match(key)
            or key in {"seamark:light:category", "seamark:light:multiple",
                       "seamark:light:exhibition", "seamark:light:emergency:character",
                       "active", "operational", "status", "seamark:landmark:status",
                       "lighthouse:status", "light:status", "seamark:light:condition"})


def bindings(query):
    result = fetch_json(API + "?" + urllib.parse.urlencode({"query": query}))
    return [{k: v["value"] for k, v in row.items()} for row in result["results"]["bindings"]]


def download():
    before = fetch_json(API + "?cmd=stats")["name-index"]
    records = sorted(bindings(QUERY), key=lambda r: r["x"])
    by_url = {r["x"]: r for r in records}
    if len(by_url) != len(records):
        raise ValueError("Ambiguous records for one or more station URLs")
    keys = sorted(row["p"] for row in bindings(CANDIDATES % ("DISTINCT ?p", ""))
                  if row["p"].startswith(KEY) and relevant(row["p"][len(KEY):]))
    if KEY + "seamark:light:category" not in keys:
        raise ValueError("Missing light eligibility keys")
    for i in range(0, len(keys), 32):
        values = " ".join(f"<{key}>" for key in keys[i:i + 32])
        query = CANDIDATES % ("?x ?p ?v", "VALUES ?p { " + values + " }")
        for row in bindings(query):
            by_url[row["x"]][row["p"][len(KEY):]] = row["v"]
    if before != fetch_json(API + "?cmd=stats")["name-index"]:
        raise ValueError("QLever changed snapshots, retry")
    raw = json.dumps([before, records], sort_keys=True).encode()
    digest = hashlib.sha256(raw).hexdigest()
    RAW.mkdir(exist_ok=True, parents=True)
    path = RAW / f"stations-{digest}.json"
    if not path.exists():
        path.write_bytes(raw)
    return digest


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


def exclusion(r):
    if r.get("type") not in (None, "light_major", "light_minor", "landmark"):
        return "structure"
    # A construction year can coexist with an active lighthouse.
    if (any(LIFECYCLE.match(k) and not (k == "construction" and re.fullmatch(r"[0-9]{4}", v))
            for k, v in r.items())
            or "end" in r or r.get("building") in ("ruins", "construction")
            or r.get("active") not in (None, "yes")
            or r.get("operational") not in (None, "yes")
            or r.get("operational_status") not in (None, "operational")
            or any(r.get(k) not in (None, "permanent") for k in (
                "stationStatus", "lightStatus", "status", "lighthouse:status", "light:status",
                "seamark:landmark:status", "seamark:light:condition"))):
        return "lifecycle or status"
    if any(INDEXED.match(k) for k in r):
        return "indexed light"
    categories = set(r.get("seamark:light:category", "").split(";")) - {""}
    if (r.get("seamark:light:multiple") not in (None, "1")
            or categories & {"horizontal", "vertical"}):
        return "multiple lamps"
    if categories - {"front", "rear", "leading", "upper", "lower", "directional"}:
        return "unsupported category"
    if ("seamark:light:emergency:character" in r
            or r.get("seamark:light:exhibition") not in (None, "night", "24h")):
        return "emergency or conditional"
    if (r.get("colour") not in ("white", "red", "green", "yellow")
            or r["character"] not in ("F", "Fl", "LFl", "Iso", "Oc")):
        return "complex or unknown signal"


def build_lighthouses(cached=False):
    digest = RELEASE_SHA256 if cached else download()
    raw = (RAW / f"stations-{digest}.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Cached station extract failed SHA-256 verification")
    snapshot, records = json.loads(raw)
    print(snapshot, digest, len(records), "candidates")
    dropped = Counter()
    features = []
    seen = set()
    nearby = {}
    for r in records:
        coords = location(r["w"])
        if not coords:
            dropped["geometry"] += 1
        elif reason := exclusion(r):
            dropped[reason] += 1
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
    parser.add_argument("--cached", action="store_true", help="replay the pinned release extract")
    build_lighthouses(parser.parse_args().cached)
