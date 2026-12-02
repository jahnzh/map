#!/usr/bin/env python3
"""
Scalable multi-tier Specialty Coffee curation pipeline for `map`.

Supports:
  - Tier 1: Destination Specialty & Micro-Roasters (all branches preserved!)
  - Tier 2: Independent Cafes Serving Specialty
  - Tier 3: Regional Quality Chains (Kaffebrenneriet, Åpent Bakeri, Dromedar, Meron, etc. — toggleable!)

Modes:
  python3 pipelines/coffee/curate_region.py --europe-full           # Full 43-country Europe via QLever OSM-Planet + website verification
  python3 pipelines/coffee/curate_region.py --countries IT FR PL    # Specific European ISO country codes via QLever
  python3 pipelines/coffee/curate_region.py --group norway          # Legacy Overpass region-bbox mode
  python3 pipelines/coffee/curate_region.py oslo nuremberg          # Specific Overpass region bboxes
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import html
import json
import math
import re
import socket
import ssl
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

socket.setdefaulttimeout(3.5)

ROOT = Path(__file__).resolve().parent.parent.parent
COFFEE_DIR = Path(__file__).resolve().parent
CACHE_DIR = ROOT / "pipelines" / "raw" / "coffee-cache"
PAGES_CACHE = CACHE_DIR / "pages"
QLEVER_CACHE = CACHE_DIR / "qlever"
OVERTURE_CACHE_FILE = CACHE_DIR / "overture_europe.ndjson"
GEO_CACHE_FILE = CACHE_DIR / "geocode_cache.json"
OUT_PATH = ROOT / "public" / "data" / "specialty-coffee.geojson"

CACHE_DIR.mkdir(parents=True, exist_ok=True)
PAGES_CACHE.mkdir(parents=True, exist_ok=True)
QLEVER_CACHE.mkdir(parents=True, exist_ok=True)

UA = "MapGlobeCoffeeCurator/2.0 (+https://github.com/jahnzh/map)"
SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE

QLEVER_ENDPOINT = "https://qlever.cs.uni-freiburg.de/api/osm-planet"

# Broad multilingual filter for deciding which uncached cafe websites are worth crawling
# (Excludes generic "Café X" / "Caffè Y" bakeries & restaurants unless cuisine=coffee_shop or URL/name has coffee-specific signal)
COFFEE_CRAWL_HINT_RE = re.compile(
    r"coffee|kaffe|kaffee|kawa|k[áa]va|k[áa]v[ée]|kahvi|koffie|cafea|"
    r"espresso|roast|r[öo]st|brenn|barista|brew|bean|bohne|b[øo]nne|filter|"
    r"br[ûu]l|torref|tostad|palarn|pra[žz]|p[öo]rk|pr[žz]|paaht|specialt|specialit|"
    r"third[\s\-]?wave|v60|drip|kahve|καφ|кав|коф|arabica|microlot|cortado|flat[\s\-]?white|"
    r"caf[eé]\s+de\s+esp|caf[eé]\s+de\s+sp[eé]",
    re.I,
)

NON_COFFEE_CUISINE_RE = re.compile(
    r"ice_cream|cake|pastry|bakery|pizza|burger|kebab|asian|sushi|thai|chinese|"
    r"indian|vietnamese|italian|french|german|regional|bistro|crepe|waffle|donut|"
    r"bubble_tea|chocolate|steak|seafood|tapas|sandwich|turkish|greek|mexican",
    re.I,
)

# Word boundary class including Pan-European Latin, Cyrillic, and Greek letters
WORD_CHARS = r"a-z0-9æøåäöüßéèêëáàâíìîóòôúùûñçčřšžýěůłńśźżăâîșțşğıİöüçćđšžőűа-яіїєґα-ωάέήίόύώ"


def load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def normalize_name(name: str) -> str:
    s = name.lower().strip()
    s = re.sub(rf"[^{WORD_CHARS}\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def contains_term(haystack: str, term: str) -> bool:
    return re.search(
        rf"(?<![{WORD_CHARS}])" + re.escape(term) + rf"(?![{WORD_CHARS}])",
        haystack,
    ) is not None


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def parse_wkt_centroid(wkt: str) -> tuple[float, float] | None:
    """Parse POINT(...) or POLYGON/LINESTRING WKT into (lon, lat)."""
    if not wkt:
        return None
    if wkt.startswith("POINT"):
        m = re.search(r"POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)", wkt)
        if m:
            return float(m.group(1)), float(m.group(2))
    coords = re.findall(r"(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)", wkt)
    if not coords:
        return None
    lons = [float(a) for a, _ in coords]
    lats = [float(b) for _, b in coords]
    return (min(lons) + max(lons)) / 2.0, (min(lats) + max(lats)) / 2.0


def query_qlever(sparql: str, label: str) -> list[dict]:
    url = QLEVER_ENDPOINT + "?" + urllib.parse.urlencode({"query": sparql})
    last_err = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(
                url,
                headers={"Accept": "application/sparql-results+json", "User-Agent": UA},
            )
            with urllib.request.urlopen(req, timeout=75) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data.get("results", {}).get("bindings", [])
        except Exception as exc:
            last_err = exc
            time.sleep(2.5 * (attempt + 1))
    raise RuntimeError(f"QLever failed for {label}: {last_err}")


def fetch_qlever_country(iso: str, refresh: bool = False) -> list[dict]:
    """Fetch ALL cafes, coffee shops, roasters & specialty venues for an entire country via QLever OSM-Planet."""
    cache_file = QLEVER_CACHE / f"qlever_{iso}.json"
    if cache_file.exists() and not refresh:
        return json.loads(cache_file.read_text(encoding="utf-8"))

    sparql = f"""
PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX ogc: <http://www.opengis.net/rdf#>
SELECT ?x ?name ?wkt ?website ?cwebsite ?amenity ?shop ?craft ?micro ?roast ?roastery ?dcoffee ?cspec ?dfilter ?croaster ?city ?town ?suburb ?street ?hn ?pc ?desc ?cuisine ?prod WHERE {{
  ?c_rel osmkey:admin_level 2 ;
         osmkey:boundary "administrative" ;
         <https://www.openstreetmap.org/wiki/Key:ISO3166-1> "{iso}" .
  ?x ogc:sfIntersects ?c_rel .
  {{ ?x osmkey:amenity "cafe" }} UNION
  {{ ?x osmkey:shop "coffee" }} UNION
  {{ ?x osmkey:craft "coffee_roaster" }} UNION
  {{ ?x osmkey:craft "roaster" }} UNION
  {{ ?x osmkey:microroasting "yes" }} UNION
  {{ ?x <https://www.openstreetmap.org/wiki/Key:drink:coffee> "specialty" }} UNION
  {{ ?x <https://www.openstreetmap.org/wiki/Key:coffee:specialty> "yes" }}
  ?x osmkey:name ?name .
  ?x geo:hasGeometry/geo:asWKT ?wkt .
  OPTIONAL {{ ?x osmkey:website ?website }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:contact:website> ?cwebsite }}
  OPTIONAL {{ ?x osmkey:amenity ?amenity }}
  OPTIONAL {{ ?x osmkey:shop ?shop }}
  OPTIONAL {{ ?x osmkey:craft ?craft }}
  OPTIONAL {{ ?x osmkey:microroasting ?micro }}
  OPTIONAL {{ ?x osmkey:roasting ?roast }}
  OPTIONAL {{ ?x osmkey:roastery ?roastery }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:drink:coffee> ?dcoffee }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:coffee:specialty> ?cspec }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:drink:filter_coffee> ?dfilter }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:coffee:roaster> ?croaster }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:addr:city> ?city }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:addr:town> ?town }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:addr:suburb> ?suburb }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:addr:street> ?street }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:addr:housenumber> ?hn }}
  OPTIONAL {{ ?x <https://www.openstreetmap.org/wiki/Key:addr:postcode> ?pc }}
  OPTIONAL {{ ?x osmkey:description ?desc }}
  OPTIONAL {{ ?x osmkey:cuisine ?cuisine }}
  OPTIONAL {{ ?x osmkey:product ?prod }}
}}
""".strip()

    rows = query_qlever(sparql, f"country:{iso}")

    # Collapse rows by OSM entity URI (?x) into normalized element dicts
    by_id: dict[str, dict] = {}
    for r in rows:
        eid = r["x"]["value"]
        if eid in by_id:
            # Merge any missing optional tags if UNION produced duplicate rows
            tags = by_id[eid]["tags"]
            for field, tkey in [
                ("website", "website"),
                ("cwebsite", "contact:website"),
                ("amenity", "amenity"),
                ("shop", "shop"),
                ("craft", "craft"),
                ("micro", "microroasting"),
                ("roast", "roasting"),
                ("roastery", "roastery"),
                ("dcoffee", "drink:coffee"),
                ("cspec", "coffee:specialty"),
                ("dfilter", "drink:filter_coffee"),
                ("croaster", "coffee:roaster"),
                ("city", "addr:city"),
                ("town", "addr:town"),
                ("suburb", "addr:suburb"),
                ("street", "addr:street"),
                ("hn", "addr:housenumber"),
                ("pc", "addr:postcode"),
                ("desc", "description"),
                ("cuisine", "cuisine"),
                ("prod", "product"),
            ]:
                if field in r and tkey not in tags:
                    tags[tkey] = r[field]["value"]
            continue

        pt = parse_wkt_centroid(r.get("wkt", {}).get("value", ""))
        if not pt:
            continue
        lon, lat = pt
        # Keep strictly within Geographic Europe (+ Iceland, Cyprus, Turkey); excludes French Guiana / Réunion / Caribbean
        if not (34.0 <= lat <= 71.5 and -25.0 <= lon <= 45.0):
            continue

        tags: dict[str, str] = {"name": r["name"]["value"]}
        for field, tkey in [
            ("website", "website"),
            ("cwebsite", "contact:website"),
            ("amenity", "amenity"),
            ("shop", "shop"),
            ("craft", "craft"),
            ("micro", "microroasting"),
            ("roast", "roasting"),
            ("roastery", "roastery"),
            ("dcoffee", "drink:coffee"),
            ("cspec", "coffee:specialty"),
            ("dfilter", "drink:filter_coffee"),
            ("croaster", "coffee:roaster"),
            ("city", "addr:city"),
            ("town", "addr:town"),
            ("suburb", "addr:suburb"),
            ("street", "addr:street"),
            ("hn", "addr:housenumber"),
            ("pc", "addr:postcode"),
            ("desc", "description"),
            ("cuisine", "cuisine"),
            ("prod", "product"),
        ]:
            if field in r:
                tags[tkey] = r[field]["value"]

        by_id[eid] = {
            "type": "node",
            "id": eid,
            "lat": round(lat, 6),
            "lon": round(lon, 6),
            "tags": tags,
        }

    elements = list(by_id.values())
    cache_file.write_text(json.dumps(elements, ensure_ascii=False), encoding="utf-8")
    return elements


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
  nwr["craft"="coffee_roaster"]({s},{w},{n},{e});
  nwr["craft"="roaster"]({s},{w},{n},{e});
  nwr["microroasting"="yes"]({s},{w},{n},{e});
);
out center tags;
""".strip()
    elements = query_overpass(ql, region_key)
    cache_file.write_text(json.dumps(elements, ensure_ascii=False), encoding="utf-8")
    return elements


def normalize_url(url: str) -> str:
    u = url.strip()
    if not u:
        return ""
    if not u.startswith(("http://", "https://")):
        u = "https://" + u
    return u


def is_social_or_skip_url(url: str) -> bool:
    lower = url.lower()
    return any(
        dom in lower
        for dom in (
            "facebook.com",
            "fb.com",
            "instagram.com",
            "tiktok.com",
            "linktr.ee",
            "google.com/maps",
            "goo.gl/maps",
            "maps.app.goo.gl",
            "tripadvisor.",
            "yelp.",
            "twitter.com",
            "x.com/",
            "vk.com",
            "t.me/",
            "wa.me/",
            "foursquare.com",
        )
    )


def get_cached_website_text(url: str) -> str | None:
    url = normalize_url(url)
    if not url or is_social_or_skip_url(url):
        return ""
    h = hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]
    cpath = PAGES_CACHE / f"{h}.txt"
    if cpath.exists():
        return cpath.read_text(encoding="utf-8", errors="ignore")
    return None


def fetch_website_text(url: str) -> str:
    url = normalize_url(url)
    if not url or is_social_or_skip_url(url):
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
                "Accept-Language": "en,no,nb,de,sv,da,nl,fr,es,pt,it,pl,cs,ro,hu,el;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=3.0, context=SSL_CTX) as resp:
            ct = (resp.headers.get("Content-Type") or "").lower()
            if "html" in ct or "text" in ct or ct == "":
                raw = resp.read(140_000).decode("utf-8", errors="ignore")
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


def _compile_word_union(terms: list[str]) -> re.Pattern | None:
    if not terms:
        return None
    # Sort longest-first so multi-word terms win over shorter substrings
    escaped = [re.escape(t) for t in sorted(set(terms), key=len, reverse=True)]
    return re.compile(rf"(?<![{WORD_CHARS}])(?:{'|'.join(escaped)})(?![{WORD_CHARS}])")


class CompiledMatchers:
    def __init__(self, cfg: dict):
        self.specialty_brands = cfg.get("specialty_brands", {})
        self.regional_chains = cfg.get("regional_chains", {})
        self.specialty_re = _compile_word_union(list(self.specialty_brands.keys()))
        self.regional_re = _compile_word_union(list(self.regional_chains.keys()))
        self.denylist = tuple(cfg.get("denylist", []))
        self.denylist_re = re.compile("|".join(re.escape(d) for d in self.denylist)) if self.denylist else None
        pats = cfg.get("non_coffee_patterns", [])
        self.non_coffee_re = re.compile("|".join(f"(?:{p})" for p in pats), re.I) if pats else None
        self.name_specialty_re = _compile_word_union(cfg.get("name_specialty_signals", []))
        self.name_roaster_re = _compile_word_union(cfg.get("name_roaster_signals", []))
        self.known_roasters_re = _compile_word_union(cfg.get("known_specialty_roasters", []))
        self.strong_signals = cfg.get("strong_signals", {})
        self.strong_re = _compile_word_union(list(self.strong_signals.keys()))
        self.moderate_signals = cfg.get("moderate_signals", {})
        self.moderate_re = _compile_word_union(list(self.moderate_signals.keys()))
        self.negative_signals = cfg.get("negative_signals", {})
        self.negative_re = _compile_word_union(list(self.negative_signals.keys()))


_MATCHERS_CACHE: dict[int, CompiledMatchers] = {}


def get_matchers(cfg: dict) -> CompiledMatchers:
    cid = id(cfg)
    m = _MATCHERS_CACHE.get(cid)
    if m is None:
        m = CompiledMatchers(cfg)
        _MATCHERS_CACHE[cid] = m
    return m


def match_brand_dict(name: str, brand_dict: dict, country_code: str = "", pattern: re.Pattern | None = None) -> tuple[str, dict] | None:
    lname = name.lower().strip()
    cc = country_code.upper()
    if pattern is not None:
        for m in pattern.finditer(lname):
            bkey = m.group(0)
            meta = brand_dict.get(bkey)
            if not meta:
                continue
            allowed = meta.get("countries")
            if allowed and cc and cc not in allowed:
                continue
            return bkey, meta
        return None
    for bkey, meta in brand_dict.items():
        allowed = meta.get("countries")
        if allowed and cc and cc not in allowed:
            continue
        if contains_term(lname, bkey):
            return bkey, meta
    return None


DENY_DOMAINS = (
    "starbucks.",
    "costa.co.uk",
    "costacoffee.",
    "caffenero.",
    "espressohouse.",
    "pret.co.uk",
    "pret.com",
    "greggs.co.uk",
    "coffee1.co.uk",
    "wildbeancafe.",
    "morrisons.com",
    "tesco.com",
    "sainsburys.co.uk",
    "asda.com",
    "waitrose.com",
    "tchibo.",
    "nespresso.",
    "lavazza.",
    "illy.",
    "segafredo.",
    "coffee-fellows.",
    "coffeeisland.",
    "mikelcc.",
    "kahvedunyasi.",
    "espressolab.com",
    "mcdonalds.",
    "dunkin",
    "timhortons.",
    "krispykreme.",
    "paul-uk.",
    "paul.fr",
    "columbuscafe.",
    "bagelsbeans.",
    "coffeecompany.nl",
    "douweegberts.",
    "circlek.",
    "autogrill.",
    "marcilla.com",
)


def is_denied(name: str, tags: dict, cfg: dict, exclude_names: set[str], country_code: str = "") -> bool:
    lname = name.lower().strip()
    cc = country_code.upper()
    if lname in exclude_names:
        return True
    # Country-specific mass chain guard: Espressolab is a 200+ store commercial chain in Turkey/Balkans; bare "Costa" in UK/IE/PL/CZ
    if cc and cc != "DE" and "espressolab" in lname:
        return True
    if cc in ("GB", "IE", "PL", "CZ", "HU", "RO", "BG", "CY", "MT") and (lname == "costa" or lname.startswith("costa ")):
        return True
    web = (tags.get("website") or tags.get("contact:website") or "").lower()
    if web and any(dom in web for dom in DENY_DOMAINS):
        return True
    m = get_matchers(cfg)
    # Never deny explicit verified specialty brands or regional chains!
    if match_brand_dict(name, m.specialty_brands, cc, m.specialty_re):
        return False
    if match_brand_dict(name, m.regional_chains, cc, m.regional_re):
        return False
    if m.denylist_re and m.denylist_re.search(lname):
        return True
    is_explicit_specialty = (
        (tags.get("craft") in ("coffee_roaster", "roaster") and tags.get("_overture_roastery") != "yes")
        or tags.get("microroasting") == "yes"
        or tags.get("drink:coffee") == "specialty"
        or tags.get("coffee:specialty") == "yes"
        or tags.get("coffee") == "specialty"
    )
    if not is_explicit_specialty and m.non_coffee_re and m.non_coffee_re.search(lname):
        return True
    return False


def should_crawl_candidate(rec: dict) -> bool:
    """Decide whether an uncached website URL is worth fetching."""
    if not rec["website"] or is_social_or_skip_url(rec["website"]):
        return False
    tags = rec["tags"]
    if (
        tags.get("shop") == "coffee"
        or tags.get("craft") in ("coffee_roaster", "roaster")
        or tags.get("microroasting") == "yes"
        or tags.get("drink:coffee") == "specialty"
        or tags.get("coffee:specialty") == "yes"
        or tags.get("roasting") == "yes"
        or tags.get("roastery") == "yes"
        or tags.get("drink:filter_coffee") in ("yes", "served")
    ):
        return True
    cuisine = (tags.get("cuisine") or "").lower()
    if "coffee" in cuisine:
        return True
    if COFFEE_CRAWL_HINT_RE.search(rec["name"]):
        return True
    if COFFEE_CRAWL_HINT_RE.search(rec["website"]):
        return True
    if cuisine and NON_COFFEE_CUISINE_RE.search(cuisine):
        return False
    return False


def score_candidate(name: str, tags: dict, web_text: str, cfg: dict) -> tuple[int, list[str], list[str], bool]:
    lname = name.lower()
    desc_tags = " ".join([
        tags.get("description", ""),
        tags.get("coffee:roaster", ""),
        tags.get("cuisine", ""),
    ]).lower()
    web_lower = web_text.lower()
    full_text = f"{lname} {desc_tags} {web_lower}"

    score = 0
    signals: list[str] = []
    roasters: list[str] = []
    matched_terms: set[str] = set()

    # 1. Explicit OSM tags (using real OSM tags!)
    is_roaster_tag = (
        tags.get("craft") in ("coffee_roaster", "roaster")
        or tags.get("microroasting") == "yes"
        or tags.get("roasting") == "yes"
        or tags.get("roastery") == "yes"
        or tags.get("micro_roastery") == "yes"
    )
    if is_roaster_tag:
        prod = (tags.get("product") or "").lower()
        if not prod or any(w in prod for w in ("coffee", "kaffee", "kaffe", "café", "cafe", "káva", "kawa", "caffè", "kahve")):
            if tags.get("_overture_roastery") == "yes":
                # Overture coffee_roastery is noisier than hand-mapped OSM craft=coffee_roaster;
                # require at least one corroborating name or website signal (+2/+3/+5) to clear threshold.
                score += 3
                signals.append("Overture coffee_roastery")
            else:
                score += 6
                signals.append("OSM roastery/microroasting tag")
    if (
        tags.get("drink:coffee") == "specialty"
        or tags.get("coffee:specialty") == "yes"
        or tags.get("coffee") == "specialty"
        or tags.get("specialty_coffee") == "yes"
    ):
        score += 6
        signals.append("OSM specialty coffee tag")
    if tags.get("coffee:pour_over") == "yes":
        score += 4
        signals.append("OSM pour-over")
    if tags.get("drink:filter_coffee") in ("yes", "served"):
        score += 3
        signals.append("OSM filter coffee")
    if tags.get("coffee:roaster"):
        score += 4
        signals.append(f"OSM roaster={tags['coffee:roaster']}")
        roasters.append(tags["coffee:roaster"])

    m = get_matchers(cfg)

    # 2. Direct venue-name specialty / roaster identity (prevents dropping "X Specialty Coffee" or "Y Coffee Roasters" without website!)
    name_is_specialty = False
    if m.name_specialty_re:
        hit = m.name_specialty_re.search(lname)
        if hit:
            term = hit.group(0)
            score += 6
            signals.append(term)
            matched_terms.add(term)
            name_is_specialty = True

    name_is_roaster = False
    if m.name_roaster_re:
        hit = m.name_roaster_re.search(lname)
        if hit:
            term = hit.group(0)
            if term not in matched_terms:
                score += 5
                signals.append(term)
                matched_terms.add(term)
            name_is_roaster = True
    if not name_is_roaster and re.search(r"\broasters?\b", lname) and re.search(r"coffee|kaffe|kaffee|caf[eé]|caff[eè]|kawa|k[áa]va|kahve", lname):
        score += 5
        signals.append("coffee roaster")
        matched_terms.add("roaster")
        matched_terms.add("roasters")
        name_is_roaster = True
    if not name_is_roaster and tags.get("shop") == "coffee" and "torrefazion" in lname:
        score += 4
        signals.append("artisan torrefazione")
        matched_terms.add("torrefazione")
        name_is_roaster = True

    # 3. Known European specialty roasters referenced in name / tags / website
    if m.known_roasters_re:
        seen_r: set[str] = set()
        for hit in m.known_roasters_re.finditer(full_text):
            r = hit.group(0)
            if r in seen_r:
                continue
            seen_r.add(r)
            if len(seen_r) <= 2:
                score += 5
            roasters.append(r.title())
            sig = f"Serves/is {r.title()}"
            if sig not in signals:
                signals.append(sig)

    # 4. Strong multilingual signals across tags + website (avoid double-counting term already awarded in name)
    if m.strong_re:
        for hit in m.strong_re.finditer(full_text):
            kw = hit.group(0)
            if kw in matched_terms:
                continue
            matched_terms.add(kw)
            score += m.strong_signals[kw]
            signals.append(kw)

    # 5. Moderate signals (capped at +3)
    if m.moderate_re:
        mod_pts = 0
        seen_mod: set[str] = set()
        for hit in m.moderate_re.finditer(full_text):
            kw = hit.group(0)
            if kw in matched_terms or kw in seen_mod:
                continue
            seen_mod.add(kw)
            mod_pts += m.moderate_signals[kw]
            if len(signals) < 6:
                signals.append(kw)
        score += min(mod_pts, 3)

    # 6. Negative signals (capsule shops, cannabis coffeeshops, gelaterias, shisha, etc.)
    # Note: Don't penalize authentic roasteries/torrefazioni just because their online shop also sells pods/capsules alongside whole beans.
    capsule_terms = {"cialde", "kapselmaschine", "kaffeevollautomat", "nespresso kompatibel", "compatible nespresso"}
    if m.negative_re:
        seen_neg: set[str] = set()
        for hit in m.negative_re.finditer(full_text):
            kw = hit.group(0)
            if kw in seen_neg:
                continue
            seen_neg.add(kw)
            if kw in capsule_terms and (is_roaster_tag or name_is_roaster or "torrefazion" in lname):
                continue
            score += m.negative_signals[kw]

    is_roaster = (
        is_roaster_tag
        or name_is_roaster
        or any(
            w in lname
            for w in (
                "roast", "rösterei", "roesterei", "brenneri", "rösttrommel", "bergbrand",
                "kaffeemanufaktur", "branderij", "brûlerie", "brulerie", "torréfact",
                "torrefact", "tostadero", "torrefação", "paahtimo", "pražírna", "prazirna",
                "pražiareň", "palarnia", "rosteri", "risteri", "pörkölő", "prăjitorie",
                "prajitorie", "pržionica", "skrudykla",
            )
        )
        or any(
            s in signals
            for s in (
                "mikrorösterei", "micro-roaster", "microroaster", "micro-roastery", "microroastery",
                "mikrobrenneri", "kaffebrenneri", "kaffeerösterei", "kafferosteri", "kafferisteri",
                "koffiebranderij", "torréfacteur", "trommelröstung", "eigenröstung",
                "palarnia kawy", "pražírna kávy", "kahvipaahtimo", "prăjitorie", "pržionica",
                "kávépörkölő", "tostadero", "microtorrefazione",
            )
        )
    )

    return score, list(dict.fromkeys(signals))[:6], list(dict.fromkeys(roasters))[:4], is_roaster


def format_osm_address(tags: dict) -> str:
    parts = []
    street = tags.get("addr:street", "").strip()
    hn = tags.get("addr:housenumber", "").strip()
    if street:
        parts.append(f"{street} {hn}".strip())
    pc = tags.get("addr:postcode", "").strip()
    city = (tags.get("addr:city") or tags.get("addr:town") or "").strip()
    if pc or city:
        parts.append(f"{pc} {city}".strip())
    return ", ".join(parts)


def make_branch_label(name: str, tags: dict) -> str:
    street = tags.get("addr:street", "").strip()
    if street and street.lower() not in name.lower():
        return f"{name} ({street})"
    return name


def assign_region_for_point(lon: float, lat: float, iso: str, cfg: dict) -> tuple[str, str]:
    """Map a coordinate inside a country to a fine-grained region key & fallback city label."""
    regions = cfg.get("regions", {})
    # Prioritize exact Oslo & Nuremberg bboxes first so scoped views match identically
    priority_keys = ["oslo", "nuremberg"] + [
        k for k, v in regions.items() if k not in ("oslo", "nuremberg") and v.get("country_code") == iso
    ]
    for rk in priority_keys:
        rm = regions.get(rk)
        if not rm or rm.get("country_code") != iso:
            continue
        s, w, n, e = rm["bbox"]
        if s <= lat <= n and w <= lon <= e:
            return rk, rm["label"].split(" (")[0].split(" · ")[0]
    if iso == "NO":
        return "norway_other", "Norway"
    if iso == "DE":
        return "germany_other", "Germany"
    return f"eu_{iso.lower()}", cfg["europe_countries"][iso]["name"]


def curate_country_elements(
    iso: str,
    cmeta: dict,
    elements: list[dict],
    cfg: dict,
    overrides: dict,
    exclude_names: set[str],
    geo_cache: dict,
    crawl_websites: bool = True,
) -> tuple[list[dict], int]:
    country_name = cmeta["name"]
    group = cmeta["group"]

    osm_records = []
    for el in elements:
        tags = el.get("tags") or {}
        name = (tags.get("name") or "").strip()
        if not name:
            continue
        if el.get("type") == "node" or ("lat" in el and "lon" in el):
            lat, lon = el.get("lat"), el.get("lon")
        else:
            c = el.get("center") or {}
            lat, lon = c.get("lat"), c.get("lon")
        if lat is None or lon is None:
            continue
        lon_f, lat_f = float(lon), float(lat)
        rkey, fallback_city = assign_region_for_point(lon_f, lat_f, iso, cfg)
        city = (tags.get("addr:city") or tags.get("addr:town") or tags.get("addr:suburb") or fallback_city).strip()
        web = normalize_url(tags.get("website") or tags.get("contact:website") or "")
        osm_records.append({
            "name": name,
            "norm": normalize_name(name),
            "lon": lon_f,
            "lat": lat_f,
            "region": rkey,
            "tags": tags,
            "website": web,
            "address": format_osm_address(tags),
            "city": city,
            "origin": el.get("_origin", "OSM"),
        })

    candidates = [r for r in osm_records if not is_denied(r["name"], r["tags"], cfg, exclude_names, iso)]

    brand_hits: list[dict] = []
    to_scan: list[dict] = []

    matchers = get_matchers(cfg)
    for rec in candidates:
        sp = match_brand_dict(rec["name"], matchers.specialty_brands, iso, matchers.specialty_re)
        if sp:
            bkey, bmeta = sp
            brand_hits.append({
                "name": make_branch_label(rec["name"], rec["tags"]),
                "norm": rec["norm"],
                "brand": bkey.title(),
                "lon": rec["lon"],
                "lat": rec["lat"],
                "region": rec["region"],
                "group": group,
                "country": country_name,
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

        rc = match_brand_dict(rec["name"], matchers.regional_chains, iso, matchers.regional_re)
        if rc:
            bkey, bmeta = rc
            brand_hits.append({
                "name": make_branch_label(rec["name"], rec["tags"]),
                "norm": rec["norm"],
                "brand": bkey.title(),
                "lon": rec["lon"],
                "lat": rec["lat"],
                "region": rec["region"],
                "group": group,
                "country": country_name,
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
    urls_to_fetch: list[str] = []
    seen_urls: set[str] = set()
    for rec in to_scan:
        u = rec["website"]
        if not u or u in seen_urls or is_social_or_skip_url(u):
            continue
        seen_urls.add(u)
        cached = get_cached_website_text(u)
        if cached is not None:
            web_texts[u] = cached
        elif crawl_websites and should_crawl_candidate(rec):
            urls_to_fetch.append(u)

    if urls_to_fetch:
        with concurrent.futures.ThreadPoolExecutor(max_workers=80) as ex:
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
        min_score = 4 if rec["tags"].get("shop") == "coffee" else 5
        if score >= min_score:
            tier = 1 if score >= 8 else 2
            if is_roaster and rec["tags"].get("amenity") == "cafe":
                kind = "Roaster & Cafe"
            elif is_roaster:
                kind = "Micro-Roaster"
            elif tier == 1:
                kind = "Specialty Coffee Bar"
            else:
                kind = "Serves Specialty"
            origin = rec.get("origin", "OSM")
            src_label = (
                f"{origin} + Website Verification" if wt else f"{origin} Specialty Signal"
            )
            discovered.append({
                "name": rec["name"],
                "norm": rec["norm"],
                "brand": "",
                "lon": rec["lon"],
                "lat": rec["lat"],
                "region": rec["region"],
                "group": group,
                "country": country_name,
                "city": rec["city"],
                "tier": tier,
                "kind": kind,
                "website": rec["website"],
                "address": rec["address"],
                "roasters": ", ".join(roasters) if roasters else "",
                "signals": signals,
                "score": score,
                "note": "",
                "sources": [src_label],
            })

    # Merge curated anchors for this country
    country_curated = [p for p in overrides.get("places", []) if p.get("country") == country_name]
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

    for place in country_curated:
        match = find_osm_match(place)
        lon = lat = None
        if place.get("coords"):
            lon, lat = float(place["coords"][0]), float(place["coords"][1])
        elif match:
            lon, lat = match["lon"], match["lat"]
        else:
            rm = cfg["regions"].get(place["region"], {})
            bbox = rm.get("bbox", [35.0, -11.0, 71.2, 40.0])
            q = f"{place['address']}" if place.get("address") else f"{place['name']}, {place['city']}"
            coords = geocode_nominatim(q, iso, bbox, geo_cache)
            if not coords:
                coords = geocode_nominatim(f"{place['name']}, {place['city']}", iso, bbox, geo_cache)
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
            "region": place["region"],
            "group": group,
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

    # Fast grid-bucket physical dedup (90m) so DIFFERENT branches of the same specialty brand ALL survive!
    grid: dict[tuple[int, int], list[dict]] = {}
    for m in merged:
        gx, gy = int(math.floor(m["lon"] / 0.002)), int(math.floor(m["lat"] / 0.002))
        grid.setdefault((gx, gy), []).append(m)

    for item in sorted(brand_hits + discovered, key=lambda x: (-x["score"], x["tier"])):
        gx, gy = int(math.floor(item["lon"] / 0.002)), int(math.floor(item["lat"] / 0.002))
        is_dup = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for m in grid.get((gx + dx, gy + dy), ()):
                    if haversine_m(item["lon"], item["lat"], m["lon"], m["lat"]) < 90:
                        if item["signals"]:
                            m["signals"] = list(dict.fromkeys(m["signals"] + item["signals"]))[:5]
                        if not m["address"] and item["address"]:
                            m["address"] = item["address"]
                        if not m["website"] and item["website"]:
                            m["website"] = item["website"]
                        is_dup = True
                        break
                if is_dup:
                    break
            if is_dup:
                break
        if not is_dup:
            grid.setdefault((gx, gy), []).append(item)
            merged.append(item)

    return merged, len(urls_to_fetch)


def write_merged_geojson(europe_items: list[dict], preserve_non_europe: bool = True):
    # Global cross-border spatial dedup (95m)
    europe_items.sort(
        key=lambda x: (
            0 if x["region"] in ("oslo", "nuremberg") else 1,
            -x["score"],
            x["tier"],
        )
    )

    grid: dict[tuple[int, int], list[dict]] = {}
    final_items: list[dict] = []
    for item in europe_items:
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

    # Preserve existing non-Europe features (e.g. China Amap + flagships!)
    preserved_other = 0
    if preserve_non_europe and OUT_PATH.exists():
        existing_fc = json.loads(OUT_PATH.read_text(encoding="utf-8"))
        for f in existing_fc.get("features", []):
            gr = (f.get("properties") or {}).get("gr")
            if gr not in ("norway", "germany", "europe"):
                features.append(f)
                preserved_other += 1

    fc = {"type": "FeatureCollection", "features": features}
    OUT_PATH.write_text(json.dumps(fc, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    by_group: dict[str, list[int]] = {}
    by_country: dict[str, int] = {}
    for x in final_items:
        g = x["group"]
        arr = by_group.setdefault(g, [0, 0, 0])
        arr[x["tier"] - 1] += 1
        by_country[x["country"]] = by_country.get(x["country"], 0) + 1

    print(
        f"\n✓ Wrote {OUT_PATH.relative_to(ROOT)} ({len(features):,} total venues "
        f"[{len(final_items):,} Europe + {preserved_other:,} non-Europe], {OUT_PATH.stat().st_size/1024:.0f} KB)"
    )
    for g, (c1, c2, c3) in by_group.items():
        print(f"   {g:10s}: {c1+c2+c3:5,d} total  (T1={c1:,d} · T2={c2:,d} · T3 chains={c3:,d})")
    print("\nTop European countries:")
    for co, cnt in sorted(by_country.items(), key=lambda kv: -kv[1]):
        print(f"   {co:24s}: {cnt:4,d}")


def load_overture_by_country(allowed_isos: set[str]) -> dict[str, list[dict]]:
    """Load cached Overture Maps Places Europe coffee POIs grouped by ISO2 country code."""
    by_iso: dict[str, list[dict]] = {}
    if not OVERTURE_CACHE_FILE.exists():
        return by_iso
    with OVERTURE_CACHE_FILE.open("r", encoding="utf-8") as fh:
        for line in fh:
            row = json.loads(line)
            iso = (row.get("country") or "").upper()
            if iso not in allowed_isos:
                continue
            lat, lon = row.get("lat"), row.get("lon")
            name = (row.get("name") or "").strip()
            if lat is None or lon is None or not name:
                continue
            if not (34.0 <= lat <= 71.5 and -25.0 <= lon <= 45.0):
                continue
            cat = row.get("cat") or ""
            alts = row.get("alts") or []
            is_roastery = (cat == "coffee_roastery") or ("coffee_roastery" in alts)
            tags: dict[str, str] = {"name": name}
            if is_roastery:
                tags["craft"] = "coffee_roaster"
                tags["_overture_roastery"] = "yes"
                if cat in ("coffee_shop", "cafe", "espresso_bar") or any(a in ("coffee_shop", "cafe", "espresso_bar") for a in alts):
                    tags["amenity"] = "cafe"
            else:
                tags["amenity"] = "cafe"
            if cat in ("coffee_shop", "espresso_bar"):
                tags["cuisine"] = "coffee_shop"
            if row.get("website"):
                tags["website"] = row["website"]
            if row.get("city"):
                cval = str(row["city"]).strip()
                tags["addr:city"] = cval.title() if cval.isupper() else cval
            if row.get("addr"):
                tags["addr:street"] = row["addr"]
            if row.get("postcode"):
                tags["addr:postcode"] = row["postcode"]
            by_iso.setdefault(iso, []).append({
                "type": "node",
                "id": f"overture:{row.get('id', '')}",
                "lat": float(lat),
                "lon": float(lon),
                "tags": tags,
                "_origin": "Overture Maps",
            })
    return by_iso


def run_europe_full(country_isos: list[str], crawl_websites: bool = True, refresh_qlever: bool = False):
    cfg = load_json(COFFEE_DIR / "config.json")
    overrides = load_json(COFFEE_DIR / "curated_overrides.json")
    exclude_names = {x.lower().strip() for x in overrides.get("exclude_names", [])}
    geo_cache = load_json(GEO_CACHE_FILE) if GEO_CACHE_FILE.exists() else {}

    t_start = time.time()
    print(f"=== Stage 1/3: Fetching OSM data for {len(country_isos)} European countries via QLever + Overture ===", flush=True)
    country_elements: dict[str, list[dict]] = {}

    def _load_country(iso: str) -> tuple[str, list[dict], float, bool]:
        t0 = time.time()
        was_cached = (QLEVER_CACHE / f"qlever_{iso}.json").exists() and not refresh_qlever
        els = fetch_qlever_country(iso, refresh=refresh_qlever)
        return iso, els, time.time() - t0, was_cached

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
        futs = [ex.submit(_load_country, iso) for iso in country_isos]
        done_n = 0
        for fut in concurrent.futures.as_completed(futs):
            iso, els, dt, was_cached = fut.result()
            country_elements[iso] = els
            done_n += 1
            tag = "cache" if was_cached else f"{dt:.1f}s"
            print(f"  [{done_n:2d}/{len(country_isos)}] {iso} {cfg['europe_countries'][iso]['name']:22s}: {len(els):6,d} OSM elements ({tag})", flush=True)

    overture_by_iso = load_overture_by_country(set(country_isos))
    if overture_by_iso:
        tot_ov = sum(len(v) for v in overture_by_iso.values())
        print(f"  + Loaded {tot_ov:,} Overture Maps coffee POIs across {len(overture_by_iso)} European countries", flush=True)
        for iso, ov_els in overture_by_iso.items():
            country_elements[iso] = country_elements.get(iso, []) + ov_els

    if crawl_websites:
        matchers = get_matchers(cfg)
        # Collect ALL unique uncached non-denied cafe URLs across Europe (OSM + Overture)
        urls_to_fetch: list[str] = []
        seen_urls: set[str] = set()
        for iso in country_isos:
            for el in country_elements[iso]:
                tags = el.get("tags") or {}
                name = (tags.get("name") or "").strip()
                if not name or is_denied(name, tags, cfg, exclude_names, iso):
                    continue
                if match_brand_dict(name, matchers.specialty_brands, iso, matchers.specialty_re):
                    continue
                if match_brand_dict(name, matchers.regional_chains, iso, matchers.regional_re):
                    continue
                web = normalize_url(tags.get("website") or tags.get("contact:website") or "")
                if not web or web in seen_urls or is_social_or_skip_url(web):
                    continue
                seen_urls.add(web)
                if get_cached_website_text(web) is not None:
                    continue
                urls_to_fetch.append(web)

        print(f"\n=== Stage 2/3: Website-verifying {len(urls_to_fetch):,} new coffee candidate URLs across Europe ===", flush=True)
        if urls_to_fetch:
            t_crawl = time.time()
            done_u = 0
            with concurrent.futures.ThreadPoolExecutor(max_workers=200) as ex:
                futs = [ex.submit(fetch_website_text, u) for u in urls_to_fetch]
                for fut in concurrent.futures.as_completed(futs):
                    try:
                        fut.result()
                    except Exception:
                        pass
                    done_u += 1
                    if done_u % 2000 == 0 or done_u == len(urls_to_fetch):
                        print(f"  crawled {done_u:,}/{len(urls_to_fetch):,} URLs ({time.time()-t_crawl:.1f}s)", flush=True)

    print(f"\n=== Stage 3/3: Scoring & curating all {len(country_isos)} countries ===", flush=True)
    all_items: list[dict] = []
    for idx, iso in enumerate(country_isos, 1):
        cmeta = cfg["europe_countries"][iso]
        elements = country_elements[iso]
        items, _ = curate_country_elements(
            iso, cmeta, elements, cfg, overrides, exclude_names, geo_cache, crawl_websites=False
        )
        t1 = sum(1 for x in items if x["tier"] == 1)
        t2 = sum(1 for x in items if x["tier"] == 2)
        t3 = sum(1 for x in items if x["tier"] == 3)
        print(
            f"  [{idx:2d}/{len(country_isos)}] {iso} {cmeta['name']:22s}: "
            f"{len(elements):6,d} OSM -> {len(items):4,d} verified (T1={t1:3d}, T2={t2:3d}, T3={t3:2d})",
            flush=True,
        )
        all_items.extend(items)

    print(f"\nFinished {len(country_isos)} countries in {time.time()-t_start:.1f}s")
    write_merged_geojson(all_items, preserve_non_europe=True)


if __name__ == "__main__":
    cfg = load_json(COFFEE_DIR / "config.json")
    args = sys.argv[1:]
    crawl = "--no-crawl" not in args
    refresh = "--refresh" in args
    clean_args = [a for a in args if a not in ("--no-crawl", "--refresh")]

    if "--countries" in clean_args:
        idx = clean_args.index("--countries")
        isos = [c.upper() for c in clean_args[idx + 1 :]]
        run_europe_full(isos, crawl_websites=crawl, refresh_qlever=refresh)
    elif "--europe-full" in clean_args or "--all" in clean_args or not clean_args:
        isos = list(cfg["europe_countries"].keys())
        run_europe_full(isos, crawl_websites=crawl, refresh_qlever=refresh)
    elif "--group" in clean_args:
        idx = clean_args.index("--group")
        groups = set(clean_args[idx + 1 :])
        isos = [iso for iso, m in cfg["europe_countries"].items() if m["group"] in groups]
        run_europe_full(isos, crawl_websites=crawl, refresh_qlever=refresh)
    else:
        # Allow passing country codes directly (e.g. NO DE IT)
        isos = [a.upper() for a in clean_args if a.upper() in cfg["europe_countries"]]
        if not isos:
            print("Usage: curate_region.py [--europe-full | --countries ISO... | --group norway germany europe] [--no-crawl] [--refresh]")
            sys.exit(1)
        run_europe_full(isos, crawl_websites=crawl, refresh_qlever=refresh)
