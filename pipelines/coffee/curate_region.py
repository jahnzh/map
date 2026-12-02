#!/usr/bin/env python3
"""
High-precision regional Specialty Coffee curation pipeline for `map`.

Pipeline stages (designed to scale Oslo & Nuremberg -> Norway -> Germany -> Europe):
  1. Harvest ALL cafes, coffee shops & roasters from OpenStreetMap (Overpass) per region.
  2. Filter out chains & non-coffee venues via multilingual denylist.
  3. Concurrently crawl candidate websites (with disk caching) and score multilingual
     specialty coffee signals (EN / NO / DE) + known specialty roasters.
  4. Merge curated/verified specialty venues (matching OSM coordinates first, falling
     back to cached Nominatim geocoding for shops missing from OSM).
  5. Deduplicate, emit an audit summary, and write public/data/specialty-coffee.geojson.

Usage:
  python3 pipelines/coffee/curate_region.py              # runs all configured regions
  python3 pipelines/coffee/curate_region.py oslo nuremberg
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import html
import json
import math
import re
import ssl
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
COFFEE_DIR = Path(__file__).resolve().parent
CACHE_DIR = ROOT / "pipelines" / "raw" / "coffee-cache"
PAGES_CACHE = CACHE_DIR / "pages"
GEO_CACHE_FILE = CACHE_DIR / "geocode_cache.json"
OUT_PATH = ROOT / "public" / "data" / "specialty-coffee.geojson"

CACHE_DIR.mkdir(parents=True, exist_ok=True)
PAGES_CACHE.mkdir(parents=True, exist_ok=True)

UA = "MapGlobeCoffeeCurator/1.0 (+https://github.com/jahnzh/map)"
SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def normalize_name(name: str) -> str:
    s = name.lower().strip()
    s = re.sub(r"[^\w\sæøåäöüß]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def fetch_osm_region(region_key: str, bbox: list[float]) -> list[dict]:
    cache_file = CACHE_DIR / f"osm_{region_key}.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    s, w, n, e = bbox
    ql = f"""
[out:json][timeout:90];
(
  nwr["amenity"="cafe"]({s},{w},{n},{e});
  nwr["shop"="coffee"]({s},{w},{n},{e});
  nwr["craft"~"roaster|coffee_roaster"]({s},{w},{n},{e});
);
out center tags;
""".strip()

    endpoints = [
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
        "https://overpass-api.de/api/interpreter",
    ]
    payload = urllib.parse.urlencode({"data": ql}).encode("utf-8")
    raw = None
    last_err = None
    for ep in endpoints:
        try:
            req = urllib.request.Request(ep, data=payload, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=100) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
                if "elements" in raw:
                    break
        except Exception as exc:
            last_err = exc
    if not raw or "elements" not in raw:
        raise RuntimeError(f"Overpass failed for {region_key}: {last_err}")

    elements = raw["elements"]
    cache_file.write_text(json.dumps(elements, ensure_ascii=False), encoding="utf-8")
    return elements


def normalize_url(url: str) -> str:
    u = url.strip()
    if not u:
        return ""
    if not u.startswith(("http://", "https://")):
        u = "https://" + u
    return u


def fetch_website_text(url: str) -> str:
    url = normalize_url(url)
    if not url:
        return ""
    # Skip social media walls that return login pages instead of text
    lower = url.lower()
    if any(dom in lower for dom in ("facebook.com", "instagram.com", "tiktok.com", "linktr.ee", "google.com/maps")):
        return ""

    h = hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]
    cpath = PAGES_CACHE / f"{h}.txt"
    if cpath.exists():
        return cpath.read_text(encoding="utf-8", errors="ignore")

    text = ""
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
                "Accept-Language": "en,no,nb,de;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=7, context=SSL_CTX) as resp:
            ct = (resp.headers.get("Content-Type") or "").lower()
            if "html" in ct or "text" in ct or ct == "":
                raw = resp.read(220_000).decode("utf-8", errors="ignore")
                # Strip script/style blocks then tags
                raw = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", raw, flags=re.I | re.S)
                raw = re.sub(r"<[^>]+>", " ", raw)
                text = re.sub(r"\s+", " ", html.unescape(raw)).strip()[:30_000]
    except Exception:
        text = ""

    cpath.write_text(text, encoding="utf-8")
    return text


def geocode_nominatim(query: str, country_code: str, bbox: list[float], geo_cache: dict) -> tuple[float, float] | None:
    cache_key = f"v2:{country_code}:{query}"
    if cache_key in geo_cache:
        val = geo_cache[cache_key]
        return (val[0], val[1]) if val else None

    s, w, n, e = bbox
    # Try exact query first, then without postal code if needed
    attempts = [query]
    no_zip = re.sub(r"\b\d{4,5}\b", "", query).replace("  ", " ").strip()
    if no_zip != query:
        attempts.append(no_zip)

    for attempt in attempts:
        params = urllib.parse.urlencode({
            "q": attempt,
            "format": "json",
            "limit": 5,
            "countrycodes": country_code.lower(),
            "viewbox": f"{w},{n},{e},{s}",
            "bounded": 1,
        })
        url = f"https://nominatim.openstreetmap.org/search?{params}"
        time.sleep(1.05)  # Polite Nominatim rate limit
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=15) as resp:
                results = json.loads(resp.read().decode("utf-8"))
            # Prefer building/house/road/amenity over generic city/suburb centroid!
            good = [
                r for r in results
                if r.get("addresstype") not in ("city", "municipality", "county", "state", "country")
                and r.get("class") != "boundary"
            ]
            pick = good[0] if good else (results[0] if results and attempt == attempts[-1] else None)
            if pick:
                lon = float(pick["lon"])
                lat = float(pick["lat"])
                geo_cache[cache_key] = [lon, lat]
                GEO_CACHE_FILE.write_text(json.dumps(geo_cache, indent=2), encoding="utf-8")
                return (lon, lat)
        except Exception:
            pass

    geo_cache[cache_key] = None
    GEO_CACHE_FILE.write_text(json.dumps(geo_cache, indent=2), encoding="utf-8")
    return None


def contains_term(haystack: str, term: str) -> bool:
    return re.search(r"(?<![a-z0-9æøåäöüß])" + re.escape(term) + r"(?![a-z0-9æøåäöüß])", haystack) is not None


def score_candidate(name: str, tags: dict, web_text: str, cfg: dict) -> tuple[int, list[str], list[str], bool]:
    """
    Returns (score, matched_signals, matched_roasters, is_roaster).
    """
    lname = name.lower()
    desc = " ".join([
        name,
        tags.get("description", ""),
        tags.get("coffee:roaster", ""),
        tags.get("cuisine", ""),
        web_text,
    ]).lower()

    score = 0
    signals: list[str] = []
    roasters: list[str] = []

    # 1. Explicit OSM specialty/roaster tags
    is_roaster_tag = (
        tags.get("craft") in ("coffee_roaster", "roaster")
        or tags.get("roasting") == "yes"
        or tags.get("roastery") == "yes"
        or tags.get("micro_roastery") == "yes"
    )
    if is_roaster_tag:
        # Exclude non-coffee roasters (cocoa, nuts)
        prod = (tags.get("product") or "").lower()
        if not prod or "coffee" in prod or "kaffee" in prod or "kaffe" in prod:
            score += 5
            signals.append("OSM roastery tag")
    if tags.get("coffee") == "specialty" or tags.get("specialty_coffee") == "yes":
        score += 5
        signals.append("OSM specialty_coffee")
    if tags.get("coffee:pour_over") == "yes":
        score += 4
        signals.append("OSM pour-over")
    if tags.get("coffee:roaster"):
        score += 4
        signals.append(f"OSM roaster={tags['coffee:roaster']}")
        roasters.append(tags["coffee:roaster"])

    # 2. Known specialty roaster names (word-boundary matched!)
    for r in cfg["known_specialty_roasters"]:
        if contains_term(desc, r):
            score += 5
            roasters.append(r.title())
            if f"Serves/is {r.title()}" not in signals:
                signals.append(f"Serves/is {r.title()}")

    # 3. Strong multilingual specialty keywords (word-boundary matched!)
    for kw, pts in cfg["strong_signals"].items():
        if contains_term(desc, kw):
            score += pts
            signals.append(kw)

    # 4. Moderate keywords (capped so generic cafe pages don't false-positive)
    mod_pts = 0
    for kw, pts in cfg["moderate_signals"].items():
        if contains_term(desc, kw):
            mod_pts += pts
            if len(signals) < 6:
                signals.append(kw)
    score += min(mod_pts, 3)

    # 5. Negative signals
    for kw, pts in cfg["negative_signals"].items():
        if contains_term(lname, kw) or contains_term((tags.get("description") or "").lower(), kw):
            score += pts

    is_roaster = (
        is_roaster_tag
        or any(w in lname for w in ("roast", "rösterei", "roesterei", "brenneri", "rösttrommel", "bergbrand", "kaffeemanufaktur"))
        or any(s in signals for s in ("mikrorösterei", "micro-roaster", "mikrobrenneri", "kaffebrenneri", "kaffeerösterei", "trommelröstung", "eigenröstung"))
    )

    dedup_sig = list(dict.fromkeys(signals))[:6]
    dedup_roasters = list(dict.fromkeys(roasters))[:4]
    return score, dedup_sig, dedup_roasters, is_roaster


def is_denied(name: str, tags: dict, cfg: dict, exclude_names: set[str]) -> bool:
    lname = name.lower().strip()
    if lname in exclude_names:
        return True
    for bad in cfg["denylist"]:
        if bad in lname:
            return True
    # Check non-coffee venue patterns unless explicitly tagged as coffee roaster/specialty
    if tags.get("craft") not in ("coffee_roaster", "roaster") and tags.get("coffee") != "specialty":
        for pat in cfg["non_coffee_patterns"]:
            if re.search(pat, lname, flags=re.I):
                return True
    return False


def format_osm_address(tags: dict) -> str:
    parts = []
    street = tags.get("addr:street", "").strip()
    hn = tags.get("addr:housenumber", "").strip()
    if street:
        parts.append(f"{street} {hn}".strip())
    pc = tags.get("addr:postcode", "").strip()
    city = tags.get("addr:city", "").strip()
    if pc or city:
        parts.append(f"{pc} {city}".strip())
    return ", ".join(parts)


def run_pipeline(region_keys: list[str]):
    cfg = load_json(COFFEE_DIR / "config.json")
    overrides = load_json(COFFEE_DIR / "curated_overrides.json")
    exclude_names = {x.lower().strip() for x in overrides.get("exclude_names", [])}
    geo_cache = load_json(GEO_CACHE_FILE) if GEO_CACHE_FILE.exists() else {}

    all_features: list[dict] = []

    for rkey in region_keys:
        rmeta = cfg["regions"][rkey]
        print(f"\n=== Curating {rmeta['label']} ({rmeta['country']}) ===")
        elements = fetch_osm_region(rkey, rmeta["bbox"])
        print(f"  1. Harvested {len(elements):,} raw OSM cafes/roasters")

        # Build clean list of OSM nodes with coordinates
        osm_records = []
        for el in elements:
            tags = el.get("tags") or {}
            name = (tags.get("name") or "").strip()
            if not name:
                continue
            if el["type"] == "node":
                lat, lon = el.get("lat"), el.get("lon")
            else:
                c = el.get("center") or {}
                lat, lon = c.get("lat"), c.get("lon")
            if lat is None or lon is None:
                continue
            web = normalize_url(tags.get("website") or tags.get("contact:website") or "")
            osm_records.append({
                "name": name,
                "norm": normalize_name(name),
                "lon": float(lon),
                "lat": float(lat),
                "tags": tags,
                "website": web,
                "address": format_osm_address(tags),
                "city": tags.get("addr:city") or rmeta["label"],
            })

        # Filter out denied chains/non-coffee before crawling websites
        candidates = [r for r in osm_records if not is_denied(r["name"], r["tags"], cfg, exclude_names)]
        print(f"  2. {len(candidates):,} candidates after chain/non-coffee denylist")

        # Concurrently crawl candidate websites
        urls_to_fetch = list({r["website"] for r in candidates if r["website"]})
        print(f"  3. Scanning {len(urls_to_fetch)} candidate websites for specialty signals (cached)…")
        web_texts: dict[str, str] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as ex:
            futs = {ex.submit(fetch_website_text, u): u for u in urls_to_fetch}
            for fut in concurrent.futures.as_completed(futs):
                u = futs[fut]
                try:
                    web_texts[u] = fut.result()
                except Exception:
                    web_texts[u] = ""

        # Score OSM candidates
        discovered: list[dict] = []
        for rec in candidates:
            wt = web_texts.get(rec["website"], "")
            score, signals, roasters, is_roaster = score_candidate(rec["name"], rec["tags"], wt, cfg)
            # Thresholds tuned for high precision:
            # Tier 1: score >= 7 (multiple strong specialty signals or roastery + specialty keywords)
            # Tier 2: score >= 5 (at least one strong specialty/roaster signal + supporting signal)
            if score >= 5:
                tier = 1 if score >= 7 else 2
                if is_roaster and rec["tags"].get("amenity") == "cafe":
                    kind = "Roaster & Cafe"
                elif is_roaster:
                    kind = "Micro-Roaster"
                elif tier == 1:
                    kind = "Specialty Coffee Bar"
                else:
                    kind = "Serves Specialty"
                discovered.append({
                    "name": rec["name"],
                    "norm": rec["norm"],
                    "lon": rec["lon"],
                    "lat": rec["lat"],
                    "region": rkey,
                    "region_label": rmeta["label"],
                    "city": rec["city"],
                    "country": rmeta["country"],
                    "tier": tier,
                    "kind": kind,
                    "website": rec["website"],
                    "address": rec["address"],
                    "roasters": ", ".join(roasters) if roasters else "",
                    "signals": signals,
                    "score": score,
                    "note": "",
                    "sources": ["OSM + Website Verification"],
                })

        print(f"  4. Automated website/OSM classifier found {len(discovered)} specialty venues")

        # Merge curated overrides (verified specialty shops — anchors to OSM coords or Nominatim)
        region_curated = [p for p in overrides["places"] if p["region"] == rkey]
        merged: list[dict] = []

        # Helper to find matching OSM record for a curated place (address-aware for multi-branch shops!)
        def find_osm_match(place: dict) -> dict | None:
            pnorm = normalize_name(place["name"])
            base_name = normalize_name(re.sub(r"\([^)]*\)", "", place["name"]))
            p_street_full = normalize_name((place.get("address") or "").split(",")[0])
            p_street_word = p_street_full.split(" ")[0] if p_street_full else ""
            p_city = normalize_name(place.get("city", ""))

            # Count how many OSM records share this brand name
            name_matches = [
                rec for rec in osm_records
                if rec["norm"] == pnorm
                or rec["norm"] == base_name
                or (len(base_name) >= 5 and (base_name in rec["norm"] or (len(rec["norm"]) >= 5 and rec["norm"] in base_name)))
            ]
            # 1. Best case: brand name AND street word both match
            if p_street_word:
                for rec in name_matches:
                    if rec["address"] and p_street_word in normalize_name(rec["address"]):
                        return rec
            # 2. If brand appears uniquely in OSM (1 location), accept only if street isn't contradictory
            if len(name_matches) == 1:
                rec = name_matches[0]
                rec_city = normalize_name(rec.get("city", ""))
                rec_addr = normalize_name(rec.get("address", ""))
                street_ok = (not p_street_word) or (not rec_addr) or (p_street_word in rec_addr)
                if street_ok and (not rec_city or not p_city or p_city in rec_city or rec_city in p_city):
                    return rec
            # 3. Otherwise fall through to exact Nominatim street-address geocoding!
            return None

        for place in region_curated:
            match = find_osm_match(place)
            lon = lat = None
            if place.get("coords"):
                lon, lat = float(place["coords"][0]), float(place["coords"][1])
            elif match:
                lon, lat = match["lon"], match["lat"]
            else:
                # Geocode exact verified address via Nominatim
                q = f"{place['address']}" if place.get("address") else f"{place['name']}, {place['city']}"
                coords = geocode_nominatim(q, rmeta["country_code"], rmeta["bbox"], geo_cache)
                if not coords:
                    coords = geocode_nominatim(f"{place['name']}, {place['city']}", rmeta["country_code"], rmeta["bbox"], geo_cache)
                if coords:
                    lon, lat = coords
            if lon is None or lat is None:
                print(f"    ! Could not geocode curated venue: {place['name']} ({place.get('address')})")
                continue
            merged.append({
                "name": place["name"],
                "norm": normalize_name(place["name"]),
                "lon": lon,
                "lat": lat,
                "region": rkey,
                "region_label": rmeta["label"],
                "city": place["city"],
                "country": place["country"],
                "tier": int(place["tier"]),
                "kind": place["kind"],
                "website": normalize_url(place.get("website") or (match["website"] if match else "")),
                "address": place.get("address") or (match["address"] if match else ""),
                "roasters": place.get("roasters", ""),
                "signals": ["Verified Specialty Directory"],
                "score": 99 if place["tier"] == 1 else 50,
                "note": place.get("note", ""),
                "sources": place.get("sources", ["Curated"]),
            })

        # Add automated discoveries that aren't duplicates of curated entries
        def compact_key(s: str) -> str:
            s = re.sub(r"\([^)]*\)", "", s.lower())
            for noise in ("kaffeerösterei", "kaffeeroesterei", "kaffebrenneri", "coffee roasters", "specialty coffee", "kaffeemanufaktur", "kaffee", "kaffe", "coffee", "café", "cafe", "die", "der", "das", "fränkische"):
                s = re.sub(r"\b" + re.escape(noise) + r"\b", "", s)
            return re.sub(r"[^a-z0-9æøåäöüß]", "", s)

        def url_host(u: str) -> str:
            if not u:
                return ""
            return urllib.parse.urlparse(u).netloc.lower().removeprefix("www.")

        added_auto = 0
        for auto in sorted(discovered, key=lambda x: -x["score"]):
            a_key = compact_key(auto["name"])
            a_host = url_host(auto["website"])
            is_dup = False
            for m in merged:
                dist = haversine_m(auto["lon"], auto["lat"], m["lon"], m["lat"])
                m_key = compact_key(m["name"])
                m_host = url_host(m["website"])
                same_brand = (
                    (a_key and m_key and (a_key == m_key or (min(len(a_key), len(m_key)) >= 4 and (a_key in m_key or m_key in a_key))))
                    or (a_host and m_host and a_host == m_host and a_host not in ("instagram.com", "facebook.com"))
                )
                if dist < 120 or (same_brand and dist < 800):
                    if auto["signals"]:
                        m["signals"] = list(dict.fromkeys(m["signals"] + auto["signals"]))[:5]
                    is_dup = True
                    break
            if not is_dup:
                merged.append(auto)
                added_auto += 1

        print(f"  5. Final {rmeta['label']} count: {len(merged)} ({len(region_curated)} curated + {added_auto} additional website-verified)")
        for item in sorted(merged, key=lambda x: (x["tier"], x["name"])):
            sig = ", ".join(item["signals"][:3])
            print(f"     [T{item['tier']} · {item['kind']:20s}] {item['name']} ({item['city']}) — {sig}")

        for item in merged:
            props = {
                "n": item["name"],
                "k": item["kind"],
                "t": item["tier"],
                "rg": item["region"],
                "rgl": item["region_label"],
                "ci": item["city"],
                "co": item["country"],
            }
            if item["address"]:
                props["ad"] = item["address"]
            if item["website"]:
                props["w"] = item["website"]
            if item["roasters"]:
                props["rb"] = item["roasters"]
            if item["note"]:
                props["nt"] = item["note"]
            if item["signals"]:
                props["sg"] = ", ".join(item["signals"][:5])
            if item["sources"]:
                props["sr"] = " · ".join(item["sources"])

            all_features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [round(item["lon"], 5), round(item["lat"], 5)],
                },
                "properties": props,
            })

    fc = {"type": "FeatureCollection", "features": all_features}
    OUT_PATH.write_text(json.dumps(fc, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"\n✓ Wrote {OUT_PATH.relative_to(ROOT)} ({len(all_features)} verified specialty venues, {OUT_PATH.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    cfg = load_json(COFFEE_DIR / "config.json")
    keys = sys.argv[1:] if len(sys.argv) > 1 else list(cfg["regions"].keys())
    run_pipeline(keys)
