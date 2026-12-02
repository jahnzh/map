#!/usr/bin/env python3
"""
Scalable multi-tier Specialty Coffee curation pipeline for `map`.

Supports:
  - Tier 1: Destination Specialty & Micro-Roasters (all branches preserved!)
  - Tier 2: Independent Cafes Serving Specialty
  - Tier 3: Regional Quality Chains (Kaffebrenneriet, Åpent Bakeri, Dromedar, etc. — toggleable!)

Usage:
  python3 pipelines/coffee/curate_region.py --group norway
  python3 pipelines/coffee/curate_region.py --group norway germany
  python3 pipelines/coffee/curate_region.py --all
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
    s = re.sub(r"[^\w\sæøåäöüßéèêëáàâíìîóòôúùûñçčřšžýěůłńśźż]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def contains_term(haystack: str, term: str) -> bool:
    return re.search(
        r"(?<![a-z0-9æøåäöüßéèêëáàâíìîóòôúùûñçčřšžýěůłńśźż])"
        + re.escape(term)
        + r"(?![a-z0-9æøåäöüßéèêëáàâíìîóòôúùûñçčřšžýěůłńśźż])",
        haystack,
    ) is not None


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def query_overpass(ql: str, label: str) -> list[dict]:
    endpoints = [
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
        "https://overpass-api.de/api/interpreter",
    ]
    payload = urllib.parse.urlencode({"data": ql}).encode("utf-8")
    last_err = None
    for ep in endpoints:
        for attempt in range(4):
            try:
                req = urllib.request.Request(ep, data=payload, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=110) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
                    if "elements" in raw:
                        return raw["elements"]
            except Exception as exc:
                last_err = exc
                time.sleep(3.0 * (attempt + 1))
    raise RuntimeError(f"Overpass failed for {label}: {last_err}")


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
    elements = query_overpass(ql, region_key)
    cache_file.write_text(json.dumps(elements, ensure_ascii=False), encoding="utf-8")
    return elements


def fetch_europe_roasters_sweep() -> list[dict]:
    """Indexed continent-wide Europe sweep for explicit specialty tags & coffee roasters (catches rural/smaller towns!)."""
    cache_file = CACHE_DIR / "osm_europe_roasters_sweep.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))

    ql = """
[out:json][timeout:110];
(
  nwr["craft"="coffee_roaster"](35.0,-11.0,71.2,32.0);
  nwr["craft"="roaster"](35.0,-11.0,71.2,32.0);
  nwr["amenity"="cafe"]["coffee"="specialty"](35.0,-11.0,71.2,32.0);
  nwr["amenity"="cafe"]["specialty_coffee"="yes"](35.0,-11.0,71.2,32.0);
  nwr["amenity"="cafe"]["coffee:roaster"](35.0,-11.0,71.2,32.0);
  nwr["amenity"="cafe"]["roastery"="yes"](35.0,-11.0,71.2,32.0);
  nwr["amenity"="cafe"]["micro_roastery"="yes"](35.0,-11.0,71.2,32.0);
  nwr["amenity"="cafe"]["coffee:pour_over"="yes"](35.0,-11.0,71.2,32.0);
  nwr["shop"="coffee"]["roasting"="yes"](35.0,-11.0,71.2,32.0);
  nwr["shop"="coffee"]["specialty_coffee"="yes"](35.0,-11.0,71.2,32.0);
);
out center tags;
""".strip()
    elements = query_overpass(ql, "europe_roasters_sweep")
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
    lower = url.lower()
    if any(dom in lower for dom in ("facebook.com", "instagram.com", "tiktok.com", "linktr.ee", "google.com/maps", "tripadvisor.", "yelp.")):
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
                "Accept-Language": "en,no,nb,de,sv,da,nl,fr,es,pt,it;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=5.5, context=SSL_CTX) as resp:
            ct = (resp.headers.get("Content-Type") or "").lower()
            if "html" in ct or "text" in ct or ct == "":
                raw = resp.read(180_000).decode("utf-8", errors="ignore")
                raw = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", raw, flags=re.I | re.S)
                raw = re.sub(r"<[^>]+>", " ", raw)
                text = re.sub(r"\s+", " ", html.unescape(raw)).strip()[:24_000]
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
        time.sleep(1.05)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=15) as resp:
                results = json.loads(resp.read().decode("utf-8"))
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


def match_brand_dict(name: str, brand_dict: dict) -> tuple[str, dict] | None:
    lname = name.lower().strip()
    for bkey, meta in brand_dict.items():
        if contains_term(lname, bkey):
            return bkey, meta
    return None


def is_denied(name: str, tags: dict, cfg: dict, exclude_names: set[str]) -> bool:
    lname = name.lower().strip()
    if lname in exclude_names:
        return True
    # Never deny explicit verified specialty brands or regional chains!
    if match_brand_dict(name, cfg.get("specialty_brands", {})):
        return False
    if match_brand_dict(name, cfg.get("regional_chains", {})):
        return False
    for bad in cfg["denylist"]:
        if bad in lname:
            return True
    if tags.get("craft") not in ("coffee_roaster", "roaster") and tags.get("coffee") != "specialty":
        for pat in cfg["non_coffee_patterns"]:
            if re.search(pat, lname, flags=re.I):
                return True
    return False


def score_candidate(name: str, tags: dict, web_text: str, cfg: dict) -> tuple[int, list[str], list[str], bool]:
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

    is_roaster_tag = (
        tags.get("craft") in ("coffee_roaster", "roaster")
        or tags.get("roasting") == "yes"
        or tags.get("roastery") == "yes"
        or tags.get("micro_roastery") == "yes"
    )
    if is_roaster_tag:
        prod = (tags.get("product") or "").lower()
        if not prod or any(w in prod for w in ("coffee", "kaffee", "kaffe", "café", "cafe", "káva", "kawa")):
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

    for r in cfg["known_specialty_roasters"]:
        if contains_term(desc, r):
            score += 5
            roasters.append(r.title())
            sig = f"Serves/is {r.title()}"
            if sig not in signals:
                signals.append(sig)

    for kw, pts in cfg["strong_signals"].items():
        if contains_term(desc, kw):
            score += pts
            signals.append(kw)

    mod_pts = 0
    for kw, pts in cfg["moderate_signals"].items():
        if contains_term(desc, kw):
            mod_pts += pts
            if len(signals) < 6:
                signals.append(kw)
    score += min(mod_pts, 3)

    for kw, pts in cfg["negative_signals"].items():
        if contains_term(lname, kw) or contains_term((tags.get("description") or "").lower(), kw) or contains_term(web_text.lower(), kw):
            score += pts

    is_roaster = (
        is_roaster_tag
        or any(w in lname for w in ("roast", "rösterei", "roesterei", "brenneri", "rösttrommel", "bergbrand", "kaffeemanufaktur", "branderij", "brûlerie", "torréfact", "paahtimo", "pražírna", "palarnia", "rosteri", "risteri"))
        or any(s in signals for s in ("mikrorösterei", "micro-roaster", "mikrobrenneri", "kaffebrenneri", "kaffeerösterei", "kafferosteri", "kafferisteri", "koffiebranderij", "torréfacteur", "trommelröstung", "eigenröstung"))
    )

    return score, list(dict.fromkeys(signals))[:6], list(dict.fromkeys(roasters))[:4], is_roaster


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


def make_branch_label(name: str, tags: dict) -> str:
    street = tags.get("addr:street", "").strip()
    if street and street.lower() not in name.lower():
        return f"{name} ({street})"
    return name


def curate_region_elements(
    rkey: str,
    rmeta: dict,
    elements: list[dict],
    cfg: dict,
    overrides: dict,
    exclude_names: set[str],
    geo_cache: dict,
    crawl_websites: bool = True,
) -> list[dict]:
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
            "city": (tags.get("addr:city") or rmeta["label"].split(" (")[0]).strip(),
        })

    candidates = [r for r in osm_records if not is_denied(r["name"], r["tags"], cfg, exclude_names)]

    # Split out known multi-location specialty brands & Tier 3 regional chains right away
    brand_hits: list[dict] = []
    to_scan: list[dict] = []

    for rec in candidates:
        sp = match_brand_dict(rec["name"], cfg.get("specialty_brands", {}))
        if sp:
            bkey, bmeta = sp
            brand_hits.append({
                "name": make_branch_label(rec["name"], rec["tags"]),
                "norm": rec["norm"],
                "brand": bkey.title(),
                "lon": rec["lon"],
                "lat": rec["lat"],
                "region": rkey,
                "group": rmeta["group"],
                "country": rmeta["country"],
                "city": rec["city"],
                "tier": int(bmeta["tier"]),
                "kind": bmeta["kind"],
                "website": rec["website"],
                "address": rec["address"],
                "roasters": bmeta.get("roasters", ""),
                "signals": [f"Verified Specialty Brand ({bkey.title()})"],
                "score": 80,
                "note": "",
                "sources": ["Verified Multi-Location Specialty Brand · OSM"],
            })
            continue

        rc = match_brand_dict(rec["name"], cfg.get("regional_chains", {}))
        if rc:
            bkey, bmeta = rc
            brand_hits.append({
                "name": make_branch_label(rec["name"], rec["tags"]),
                "norm": rec["norm"],
                "brand": bkey.title(),
                "lon": rec["lon"],
                "lat": rec["lat"],
                "region": rkey,
                "group": rmeta["group"],
                "country": rmeta["country"],
                "city": rec["city"],
                "tier": 3,
                "kind": "Regional Chain",
                "website": rec["website"],
                "address": rec["address"],
                "roasters": bmeta.get("roasters", ""),
                "signals": [f"Regional Quality Chain ({bkey.title()})"],
                "score": 30,
                "note": "",
                "sources": ["Regional Quality Chain · OSM"],
            })
            continue

        to_scan.append(rec)

    web_texts: dict[str, str] = {}
    if crawl_websites:
        urls_to_fetch = list({r["website"] for r in to_scan if r["website"]})
        if urls_to_fetch:
            with concurrent.futures.ThreadPoolExecutor(max_workers=60) as ex:
                futs = {ex.submit(fetch_website_text, u): u for u in urls_to_fetch}
                for fut in concurrent.futures.as_completed(futs):
                    u = futs[fut]
                    try:
                        web_texts[u] = fut.result()
                    except Exception:
                        web_texts[u] = ""

    discovered: list[dict] = []
    for rec in to_scan:
        wt = web_texts.get(rec["website"], "")
        score, signals, roasters, is_roaster = score_candidate(rec["name"], rec["tags"], wt, cfg)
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
                "brand": "",
                "lon": rec["lon"],
                "lat": rec["lat"],
                "region": rkey,
                "group": rmeta["group"],
                "country": rmeta["country"],
                "city": rec["city"],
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

    # Merge curated anchors for this region
    region_curated = [p for p in overrides.get("places", []) if p["region"] == rkey]
    merged: list[dict] = []

    def find_osm_match(place: dict) -> dict | None:
        pnorm = normalize_name(place["name"])
        base_name = normalize_name(re.sub(r"\([^)]*\)", "", place["name"]))
        p_street_full = normalize_name((place.get("address") or "").split(",")[0])
        p_street_word = p_street_full.split(" ")[0] if p_street_full else ""
        p_city = normalize_name(place.get("city", ""))

        name_matches = [
            rec for rec in osm_records
            if rec["norm"] == pnorm
            or rec["norm"] == base_name
            or (len(base_name) >= 5 and (base_name in rec["norm"] or (len(rec["norm"]) >= 5 and rec["norm"] in base_name)))
        ]
        if p_street_word:
            for rec in name_matches:
                if rec["address"] and p_street_word in normalize_name(rec["address"]):
                    return rec
        if len(name_matches) == 1:
            rec = name_matches[0]
            rec_city = normalize_name(rec.get("city", ""))
            rec_addr = normalize_name(rec.get("address", ""))
            street_ok = (not p_street_word) or (not rec_addr) or (p_street_word in rec_addr)
            if street_ok and (not rec_city or not p_city or p_city in rec_city or rec_city in p_city):
                return rec
        return None

    for place in region_curated:
        match = find_osm_match(place)
        lon = lat = None
        if place.get("coords"):
            lon, lat = float(place["coords"][0]), float(place["coords"][1])
        elif match:
            lon, lat = match["lon"], match["lat"]
        else:
            q = f"{place['address']}" if place.get("address") else f"{place['name']}, {place['city']}"
            coords = geocode_nominatim(q, rmeta["country_code"], rmeta["bbox"], geo_cache)
            if not coords:
                coords = geocode_nominatim(f"{place['name']}, {place['city']}", rmeta["country_code"], rmeta["bbox"], geo_cache)
            if coords:
                lon, lat = coords
        if lon is None or lat is None:
            print(f"    ! Could not geocode: {place['name']} ({place.get('address')})")
            continue
        merged.append({
            "name": place["name"],
            "norm": normalize_name(place["name"]),
            "brand": "",
            "lon": lon,
            "lat": lat,
            "region": rkey,
            "group": rmeta["group"],
            "country": place["country"],
            "city": place["city"],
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

    # Tight physical dedup (90m!) so DIFFERENT branches of the same specialty brand ALL survive!
    for item in sorted(brand_hits + discovered, key=lambda x: (-x["score"], x["tier"])):
        is_dup = False
        for m in merged:
            dist = haversine_m(item["lon"], item["lat"], m["lon"], m["lat"])
            # Same physical storefront (< 90m) — merge signals instead of duplicating
            if dist < 90:
                if item["signals"]:
                    m["signals"] = list(dict.fromkeys(m["signals"] + item["signals"]))[:5]
                if not m["address"] and item["address"]:
                    m["address"] = item["address"]
                if not m["website"] and item["website"]:
                    m["website"] = item["website"]
                is_dup = True
                break
        if not is_dup:
            merged.append(item)

    return merged


def run_pipeline(region_keys: list[str], include_europe_sweep: bool = False):
    cfg = load_json(COFFEE_DIR / "config.json")
    overrides = load_json(COFFEE_DIR / "curated_overrides.json")
    exclude_names = {x.lower().strip() for x in overrides.get("exclude_names", [])}
    geo_cache = load_json(GEO_CACHE_FILE) if GEO_CACHE_FILE.exists() else {}

    global_items: list[dict] = []

    for rkey in region_keys:
        rmeta = cfg["regions"][rkey]
        print(f"→ [{rmeta['group'].upper()}] {rmeta['label']} ({rmeta['country']})…")
        elements = fetch_osm_region(rkey, rmeta["bbox"])
        items = curate_region_elements(rkey, rmeta, elements, cfg, overrides, exclude_names, geo_cache)
        t1 = sum(1 for x in items if x["tier"] == 1)
        t2 = sum(1 for x in items if x["tier"] == 2)
        t3 = sum(1 for x in items if x["tier"] == 3)
        print(f"   {len(elements):,} OSM raw -> {len(items)} verified ({t1} T1, {t2} T2, {t3} T3 chains)")
        global_items.extend(items)

    if include_europe_sweep:
        print("→ [EUROPE] Continent-wide Roasters & Explicit Specialty Tags sweep…")
        sweep_els = fetch_europe_roasters_sweep()
        sweep_meta = {
            "label": "Europe",
            "country": "Europe",
            "country_code": "EU",
            "group": "europe",
            "bbox": [35.0, -11.0, 71.2, 32.0],
        }
        sweep_items = curate_region_elements(
            "europe_other", sweep_meta, sweep_els, cfg, {"places": []}, exclude_names, geo_cache, crawl_websites=False
        )
        print(f"   {len(sweep_els):,} Europe roaster/specialty tags -> {len(sweep_items)} candidates")
        global_items.extend(sweep_items)

    # Global cross-bbox dedup (overlapping regional bboxes, e.g. Oslo inside East Norway, or Europe sweep)
    # Sort so higher-priority specific regions (oslo, nuremberg) & curated items win!
    global_items.sort(key=lambda x: (0 if x["region"] in ("oslo", "nuremberg") else (1 if x["region"] != "europe_other" else 2), -x["score"], x["tier"]))

    # Fast grid-bucket spatial dedup (0.002 deg ~ 150-220m buckets)
    grid: dict[tuple[int, int], list[dict]] = {}
    final_items: list[dict] = []
    for item in global_items:
        gx = int(math.floor(item["lon"] / 0.002))
        gy = int(math.floor(item["lat"] / 0.002))
        dup = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for existing in grid.get((gx + dx, gy + dy), ()):
                    if haversine_m(item["lon"], item["lat"], existing["lon"], existing["lat"]) < 95:
                        dup = True
                        break
                if dup:
                    break
            if dup:
                break
        if not dup:
            grid.setdefault((gx, gy), []).append(item)
            final_items.append(item)

    features = []
    for item in final_items:
        props = {
            "n": item["name"],
            "k": item["kind"],
            "t": item["tier"],
            "rg": item["region"],
            "gr": item["group"],
            "ci": item["city"],
            "co": item["country"],
        }
        if item.get("brand"):
            props["br"] = item["brand"]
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

        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [round(item["lon"], 5), round(item["lat"], 5)],
            },
            "properties": props,
        })

    fc = {"type": "FeatureCollection", "features": features}
    OUT_PATH.write_text(json.dumps(fc, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    # Summary by group & tier
    by_group: dict[str, list[int]] = {}
    for x in final_items:
        g = x["group"]
        arr = by_group.setdefault(g, [0, 0, 0])
        arr[x["tier"] - 1] += 1
    print(f"\n✓ Wrote {OUT_PATH.relative_to(ROOT)} ({len(features):,} total venues, {OUT_PATH.stat().st_size/1024:.0f} KB)")
    for g, (c1, c2, c3) in by_group.items():
        print(f"   {g:10s}: {c1+c2+c3:5,d} total  (T1={c1:,d} · T2={c2:,d} · T3 chains={c3:,d})")


if __name__ == "__main__":
    cfg = load_json(COFFEE_DIR / "config.json")
    args = sys.argv[1:]
    include_sweep = False
    if "--all" in args:
        keys = list(cfg["regions"].keys())
        include_sweep = True
    elif "--group" in args:
        idx = args.index("--group")
        groups = set(args[idx + 1 :])
        keys = [k for k, v in cfg["regions"].items() if v["group"] in groups]
        include_sweep = "europe" in groups
    elif args:
        keys = args
    else:
        keys = list(cfg["regions"].keys())
        include_sweep = True
    run_pipeline(keys, include_europe_sweep=include_sweep)
