#!/usr/bin/env python3
"""
Reproducible data pipeline for the `yarn-shops` view — Yarn Shop Atlas:
  1. public/data/yarn-shops.geojson         one point per yarn shop the open map sources know, cleaned and merged
  2. public/data/yarn-shops-countries.json  shops per country and, from 10 shops up, per million people

Run from the repo root:
    uv run --no-project --with duckdb pipelines/yarn/fetch_overture.py   # 1. the Overture pull (needs DuckDB)
    python3 pipelines/build_yarn_shops.py                                # 2. every other pull, the website
                                                                         #    check, the merge and both files
    python3 pipelines/build_yarn_shops.py --offline   # rebuild from pipelines/raw/yarn-shops/, fetch nothing
    python3 pipelines/build_yarn_shops.py --refresh   # fetch OpenStreetMap, the register, the address lookups
                                                      # and the reference files again (not the websites:
                                                      # delete pipelines/raw/yarn-shops/web/ for that)
Step 2 is standard-library Python. Its first run asks about 5,800 shop websites for their homepage, once
each, and takes about a quarter of an hour; later runs read the cache. The code of the steps is in
pipelines/yarn/.

Sources (Overture pass 1 retrieved 2026-12-02; pass 2, OpenStreetMap, the register and the websites on
2026-12-03)
  Overture Maps Places, release 2026-11-18.0 (pinned in pipelines/yarn/fetch_overture.py)
    s3://overturemaps-us-west-2/release/2026-11-18.0/theme=places/type=place/*
    Licence per row, from `sources[].license`: CDLA-Permissive-2.0 (Overture, Meta, Microsoft, BrightQuery,
    Uberall), Apache-2.0 (Foursquare), CC0-1.0 (AllThePlaces). https://docs.overturemaps.org/attribution/
  OpenStreetMap, through the QLever SPARQL endpoint https://qlever.dev/api/osm-planet
    Queries: pipelines/yarn/osm_tagged.rq (shop=wool|yarn|knitting|yarn_shop, craft=knitting) and
    osm_named.rq (shop=craft|sewing|fabric|haberdashery|hobby with a yarn word in the name).
    Licence: Open Database License 1.0, © OpenStreetMap contributors, https://www.openstreetmap.org/copyright
    The overrides file reads single objects from https://api.openstreetmap.org/api/0.6/.
  Enhetsregisteret, the Norwegian Central Coordinating Register for Legal Entities (Brønnøysundregistrene)
    https://data.brreg.no/enhetsregisteret/api/underenheter?naeringskode=47.510&size=1000&page=<n>
    Licence: Norwegian Licence for Open Government Data (NLOD) 2.0, https://data.norge.no/nlod/en/2.0
  Kartverket's address lookup, "Matrikkelen - Adresse" (places the register's street addresses)
    https://ws.geonorge.no/adresser/v1/sok?sok=<street>&postnummer=<code>
    Licence: CC BY 4.0, © Kartverket (kartkatalog.geonorge.no, entry f7df7a18-b30f-4745-bd64-d0863812350c)
  World Bank, World Development Indicators, Population, total (SP.POP.TOTL), 2023
    https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&date=2023&per_page=400
    Licence: CC BY 4.0, https://datacatalog.worldbank.org/public-licenses
  Natural Earth v5.1.2, 1:50m countries (country names and numeric codes only; public domain)
    https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson
  The shops' own homepages, one request each (pipelines/yarn/check_websites.py); nothing of a page is
    published, only whether it passed.

OpenStreetMap's licence is share-alike: the merged file is a database derived from OpenStreetMap and is
offered under the Open Database License 1.0.

Vendored input (pipelines/yarn/)
  overrides.csv  landmark wool shops in Shetland and the Faroe Islands that the pulls miss because the
                 sources file them under clothing, fabric or craft with no yarn word in the name. Each
                 row names a record of a source (an OpenStreetMap object or an Overture place), from
                 which name, position, town and website are read, and a page of the shop's own that
                 shows it sells yarn. A row of kind `x` leaves a record out instead: a duplicate that a
                 source puts in the wrong place; a place the rules keep whose own page shows it is
                 not a shop (three such rows, all names resting on crochet alone; the page is named
                 in `proof_url` and what it shows in `note`); or a place that Overture alone names
                 with a person's name and nothing else (seven rows), which may be its owner's name.

Rules
  Candidates
  - Overture: a place whose primary category is `knitting_supply_store`, or a craft, fabric, sewing or
    hobby shop with a yarn word in its name (pipelines/yarn/words.py). Dropped: `permanently_closed`,
    categories of other trades (fabricators, mills, manufacturers, museums), names of other trades
    (embroidery, monograms, knitwear, carpets, fibreglass, surnames such as Strickland), and places
    that reached the pull only through an alternate category.
  - OpenStreetMap: both queries, minus objects with no name, minus names that matched only on "stick"
    (German for embroidery) or on a stem inside another word.
  - Norway's register: sub-units under industry code 47.510 (retail of textiles) whose name holds garn,
    strikk, yarn, ull, hekl, knit, nøste or maske, placed on their street address by Kartverket.
  Merge
  - Two rows are one shop when they lie within 30 m of each other (both with a yarn name or tag), or
    within 250 m and share a word of their names that is not a generic one, or within 1 km under the
    same name, or within 3 km under the same name with the same website of their own. A register row
    also joins a map row within 3 km that shares such a word.
  - The merged shop takes name, position, town, website and hours from OpenStreetMap when it is there,
    else from the Overture row with the highest confidence, else from the register.
  Website check (one GET of the homepage, see check_websites.py)
  - Passed: the page loaded and uses yarn words at least 3 times, at least one of them a word for yarn
    itself, a yarn maker or knitting tools. Rows that rest on Overture's category alone, or on the words
    crochet and tricot alone, need two such words.
  - Shop test, for a shop whose names hold no yarn word but crochet or tricot: "X Crochet" is as often
    a maker, a pattern designer or a teacher as a shop, and their pages talk about yarn too. The passing
    page must also offer yarn or tools as goods: it names them (patterns do not count) in its title or
    description, or in three or more of its links beside a basket or opening hours (words.py,
    check_websites.shop_signs). Read against the 70 such rows that were kept before the test: it
    keeps 34 of the 41 that sell yarn and leaves out 25 of the 28 that do not (one page is a yarn
    brand's and says nothing about the shop; it passes). The three it lets through that are not
    shops are left out by hand in overrides.csv.
  Which shops are kept
  - Verified: the website passed. A shop whose names say only crochet or tricot, and that
    OpenStreetMap does not have, is kept only this way, and only when the page also passes the shop test.
  - Listed, not verified: a yarn word in the name or a yarn tag, and either no website of its own or one
    that did not answer, and the shop is in OpenStreetMap or has Overture confidence 0.7 or more. A shop
    in OpenStreetMap is also listed when its website loaded without passing.
  - Left out: everything else. Category-only rows whose website did not pass (window blinds, beds);
    names resting on crochet or tricot alone, outside OpenStreetMap, without a website that passes the
    check and the shop test; rows with no website, not in OpenStreetMap, below confidence 0.7; rows
    outside OpenStreetMap whose website loaded and does not mention yarn.
  Privacy
  - A row found only in Norway's register is kept only when the register publishes a number of
    employees for it (it does so from 5 employees up) and its address is not "c/o" a private person,
    or when its own homepage shows the register's street address. Sole traders registered at a home
    address are not in the output at all.
  - The output holds name, kind, town, country, website, hours, the verified flag, the sources and the
    OpenStreetMap object. No phone number, e-mail address, street address or owner: clauses naming an
    owner ("Inh. …", "v/ …", "by <given name> <surname>", the Italian "di <surname> <given name>", a
    bracketed name) are cut from names, and a sole proprietor's own name is cut from a register name.
    A name that is a person's full name and nothing else stays when it comes from OpenStreetMap, where
    the name is what the shop's sign says; from Overture alone it is left out (overrides.csv). A trade
    word with a person's name ("Wolle und Spitze Elisabeth Höring") is the trading name and stays.
  Websites
  - Only a shop's own site is published and checked. Not its own: social profiles, directories and
    listings, guilds, tourist offices and municipalities, membership, newsletter, link-page and
    marketplace platforms, a yarn brand's or another chain's site, a shopping centre's page
    (words.NOT_OWN_SITE); and the front page of a site that two or more shops name, for a shop whose
    name is not the site's (check_own_sites), or the namesake's in another town (NAMESAKE_SITES, read
    by hand). A chain's site is its branches' own. A shop without its
    own site falls back to the rules for a shop with no website. Tracking parameters are cut from links.
  Kind
  - "yarn" (dedicated yarn shop): tagged as one in OpenStreetMap; or the name holds a yarn word and no
    word for another craft; or Overture's category with a passing website.
  - "craft" (craft or fabric shop that sells yarn): the name also says fabric, sewing, craft, hobby,
    haberdashery and the like.
  Countries
  - A shop's country is OpenStreetMap's (the national boundary the object lies in) or Overture's
    address country. One object lies inside two national boundaries (Crimea): it carries no country.
  - Shops per million people is given only from 10 shops up, with the World Bank's 2023 population.
"""

from __future__ import annotations

import csv
import json
import math
import re
import sys
import unicodedata
import urllib.parse
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipelines" / "yarn"))

import check_websites as web  # noqa: E402
import sources  # noqa: E402
import words  # noqa: E402

OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
VENDORED = ROOT / "pipelines" / "yarn"

MIN_CONFIDENCE = 0.7  # Overture confidence a shop with no website needs when OpenStreetMap does not have it
MIN_SHOPS_FOR_RATE = 10  # shops a country needs before shops per million is given
NEAR_M = 30
SHARED_WORD_M = 250
SAME_NAME_M = 1000
SAME_SITE_M = 3000
REGISTER_M = 3000
CITY_RADIUS_M = 15_000

# Centres of the view's city bookmarks, for the "within 15 km" counts in the hook and the bookmarks.
CITIES = {
    "Copenhagen": (12.57, 55.68),
    "Oslo": (10.75, 59.91),
    "Berlin": (13.40, 52.52),
    "London": (-0.12, 51.51),
    "New York": (-74.0, 40.72),
    "Hamburg": (9.99, 53.55),
    "Munich": (11.58, 48.14),
    "Reykjavik": (-21.9, 64.14),
}

# Words too common in yarn-shop names to show that two rows are the same shop.
GENERIC = {
    "the", "and", "und", "och", "les", "des", "der", "die", "das", "del", "las", "los", "van", "het", "for",
    "shop", "shoppe", "store", "butikk", "butik", "butikken", "laden", "boutique", "tienda", "winkel", "kauppa",
    "ltd", "inc", "llc", "gmbh", "aps", "pty", "srl", "snc", "avd",
    "yarn", "yarns", "garn", "wool", "wools", "wolle", "laine", "laines", "lanas", "lana", "knit", "knits",
    "knitting", "strik", "strikk", "strikke", "crochet", "tricot", "craft", "crafts", "hobby", "fabric", "fabrics",
    "sewing", "stoff", "stoffe", "handarbeiten", "mercerie", "merceria", "norge",
}

OSM_NO_STICK = re.compile(words.OSM_NAME_QUERY.replace("|stick|", "|stickat|"), re.I)
# A clause that names the owner: "Inh. …", "v/ …", "c/o …", "ved <name>", "by <given name> <surname or
# initial>" in any capitals, and the Italian legal form "di <surname> <given name>" (with "& C." and a legal
# form for a partnership). A trading name of the same shape stays when what follows is not two names of a
# person: "By Agathe", "Stranded By The Sea", "Knit By Buur ApS", "Torcitura di Dolzago".
_CAP = r"[A-ZÀ-ÖØ-Þ][a-zß-öø-ÿ'’]+"
_NOT_A_NAME = r"(?!(?:The|Me|Nature|Mail|Aps|Ltd|Inc|Llc|Gmbh|Srl|Snc|As|Ab|Oy)\b)"
OWNER_CLAUSE = re.compile(
    r"\s*[,–-]?\s*(?:(?i:\bInh(?:aber(?:in)?)?(?:[.:]\s*|\s+)\S.*|\bv/\s?.*|\bc/o\s.*)"
    rf"|\bved\s+[A-ZÆØÅ].*|(?i:\bby)\s+{_NOT_A_NAME}{_CAP}\s+{_NOT_A_NAME}(?:{_CAP}|[A-Z]\.?)$"
    rf"|(?i:\bdi)\s+{_NOT_A_NAME}{_CAP}\s+{_NOT_A_NAME}{_CAP}"
    r"(?:\s*&\s*C\.?(?:\s*(?i:s\.?\s?n\.?\s?c|s\.?\s?a\.?\s?s)\.?)?)?(?=\s*(?:$|[-–|,])))",
)
# A register address "c/o <a person>" is somebody's home; "c/o <a company or a shopping centre>" is not.
CARE_OF = re.compile(r"\s*c/o\b", re.I)
CARE_OF_BUSINESS = re.compile(r"\b(?:AS|ASA|SA|ANS|DA)\s*$|senter|center|amfi|torg|butikk", re.I)
LONG_NAME = 60  # a longer name is a name plus a slogan: it is cut at its first separator
NAME_SEPARATOR = re.compile(r"\s+[-–|·:/]\s+|\s*[|·]\s*|[.:,]\s+")
TRACKING_PARAMETER = re.compile(r"^(?:utm_\w+|fbclid|gclid|srsltid|y_source|mc_[a-z]+|ref|referrer)$", re.I)
LONG_LINK = 90
BRACKETS = re.compile(r"\s*\(([^)]*)\)")
SOURCE_ORDER = "ovrh"  # OpenStreetMap, Overture, register, hand-kept overrides


# --- helpers copied from pipelines/build_group6.py --------------------------------------------------


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def write_json(path: Path, payload: dict[str, Any], summary: str) -> None:
    path.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"  ✓ {path.relative_to(ROOT)} ({summary}, {path.stat().st_size / 1024:.1f} KB)")


# --- names and distance ------------------------------------------------------------------------------


def distance_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    x = (lon1 - lon2) * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(x, lat1 - lat2) * 111_320


def fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", (text or "").lower())
    return "".join(ch for ch in text if not unicodedata.combining(ch))


def name_tokens(name: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+|[^\x00-\x7f]+", fold(name)) if len(t) > 2}


def tidy_name(name: str) -> str:
    """The shop's name without clauses that name its owner, and without doubled spaces."""
    name = BRACKETS.sub(lambda m: m.group(0) if words.YARN_NAME.search(m.group(1)) else "", name or "")
    name = OWNER_CLAUSE.sub("", name)
    return re.sub(r"\s+", " ", name).strip(" -–,")


def display_name(name: str) -> str:
    """The name as the map shows it: a name longer than LONG_NAME is cut where its slogan begins."""
    if len(name) <= LONG_NAME:
        return name
    for match in NAME_SEPARATOR.finditer(name):
        if match.start() >= 8:
            return name[: match.start()].strip()
    return name[:LONG_NAME].rsplit(" ", 1)[0]


def clean_link(url: str) -> str:
    """A shop's link without tracking parameters; the site's front page when what is left is not a plain page."""
    parts = urllib.parse.urlsplit(url)
    query = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query, keep_blank_values=True) if not TRACKING_PARAMETER.match(k)]
    link = urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, urllib.parse.urlencode(query), ""))
    if len(link) > LONG_LINK or "http" in link[8:].lower() or "@" in link:
        return f"{parts.scheme}://{parts.netloc}/"
    return link


def tidy_register_name(name: str) -> str:
    """The register writes names in capitals: AFTENSTRIKK AS -> Aftenstrikk AS."""
    out = []
    for word in name.split():
        if word in {"AS", "ASA", "ANS", "DA", "SA", "BA", "NUF"}:
            out.append(word)
        elif word.lower() in {"og", "i", "på", "av", "for", "til", "&"}:
            out.append(word.lower())
        else:
            out.append(word.capitalize() if word.isupper() else word)
    return " ".join(out)


def tidy_town(town: str) -> str:
    town = re.sub(r"\s+", " ", town or "").strip()
    return town.title() if town.isupper() else town


# --- candidates --------------------------------------------------------------------------------------


def left_out_by_hand() -> set[str]:
    """Records that overrides.csv marks with kind `x`: a duplicate that a source puts in the wrong place, or
    a place that the rules keep and that its own page shows is not a shop, or a place that Overture alone
    names with a person's name and nothing else."""
    with (VENDORED / "overrides.csv").open(encoding="utf-8", newline="") as fh:
        return {row["record"] for row in csv.DictReader(fh) if row["kind"] == "x"}


def overture_candidates(funnel: dict[str, Any]) -> list[dict[str, Any]]:
    rows = sources.load_overture()
    left_out = left_out_by_hand()
    stats = Counter()
    out = []
    for r in rows:
        stats["pulled"] += 1
        if f"overture:{r['id']}" in left_out:
            stats["dropped: left out by hand in overrides.csv (a misplaced duplicate, not a shop, or a person's name)"] += 1
            continue
        name = tidy_name(r["name"] or "")
        category = r["cat"] or ""
        country = r["country"] or ""
        if not name or r["lon"] is None or r["lat"] is None:
            stats["dropped: no name or position"] += 1
        elif r["status"] == "permanently_closed":
            stats["dropped: permanently closed"] += 1
        elif words.BAD_CATEGORY.search(category):
            stats["dropped: category of another trade"] += 1
        elif words.BAD_NAME.search(name):
            stats["dropped: name of another trade"] += 1
        elif words.yarn_name(name, country):
            weak = words.weak_name(name, country) and category != words.YARN_CATEGORY
            out.append(_overture_row(r, name, "weak" if weak else "name"))
            stats["kept: yarn word in name" if not weak else "kept: only crochet or tricot in name"] += 1
        elif category == words.YARN_CATEGORY:
            out.append(_overture_row(r, name, "category"))
            stats["kept: category only"] += 1
        else:
            stats["dropped: no yarn word in name (alternate or neighbouring category)"] += 1
    funnel["overture"] = dict(stats)
    return out


def _overture_row(r: dict[str, Any], name: str, evidence: str) -> dict[str, Any]:
    return {
        "src": "v",
        "name": name,
        "lon": r["lon"],
        "lat": r["lat"],
        "country": r["country"] or "",
        "town": tidy_town(r["locality"] or ""),
        "website": r["website"] or "",
        "conf": r["confidence"] or 0.0,
        "evidence": evidence,
        "category": r["cat"] or "",
    }


def osm_candidates(funnel: dict[str, Any]) -> list[dict[str, Any]]:
    stats = Counter()
    out = []
    for o in sources.load_osm():
        tagged = o["query"] == "osm_tagged"
        stats["pulled: tagged as yarn shop" if tagged else "pulled: craft or fabric shop with a yarn word"] += 1
        name = tidy_name(o["name"])
        country = o["iso"][0] if len(o["iso"]) == 1 else ""
        if not name:
            stats["dropped: no name"] += 1
            continue
        if not tagged:
            if not OSM_NO_STICK.search(name):
                stats["dropped: matched only on 'stick' (embroidery)"] += 1
                continue
            if not words.yarn_name(name, country):
                stats["dropped: name of another trade or stem inside another word"] += 1
                continue
        stats["kept"] += 1
        out.append(
            {
                "src": "o",
                "name": name,
                "lon": o["lon"],
                "lat": o["lat"],
                "country": country,
                "town": tidy_town(o["city"]),
                "website": o["website"],
                "hours": o["hours"],
                "evidence": "tagged" if tagged else "name",
                "ref": o["ref"],
            }
        )
    funnel["osm"] = dict(stats)
    return out


def register_candidates(funnel: dict[str, Any]) -> list[dict[str, Any]]:
    stats = Counter()
    rows = sources.load_register()
    stats["sub-units under 47.510"] = len(rows)
    named = [r for r in rows if words.REGISTER_NAME.search(r["navn"])]
    stats["yarn word in name"] = len(named)
    placed = sources.geocode_register(named)
    out = []
    for r in named:
        spot = placed.get(r["organisasjonsnummer"])
        if not spot:
            stats["dropped: address not found by Kartverket"] += 1
            continue
        address = r["beliggenhetsadresse"]
        out.append(
            {
                "src": "r",
                "name": tidy_name(tidy_register_name(r["navn"])),
                "lon": spot["lon"],
                "lat": spot["lat"],
                "country": "NO",
                "town": tidy_town(address.get("poststed") or ""),
                "website": r.get("hjemmeside") or "",
                "evidence": "name",
                "employees": r.get("antallAnsatte") or 0,  # published from 5 employees up
                "street": spot["matched"],
                "care_of_person": any(
                    CARE_OF.match(line) and not CARE_OF_BUSINESS.search(line) for line in address.get("adresse") or []
                ),
                "parent": r.get("overordnetEnhet") or "",
            }
        )
    stats["placed"] = len(out)
    funnel["register"] = dict(stats)
    return out


def override_candidates(funnel: dict[str, Any]) -> list[dict[str, Any]]:
    """Hand-kept landmark shops. Each row names a record of a source; every value is read from it.

    `kind` is y (yarn shop) or c (craft shop with yarn) for a shop to add, x for a record to leave out.
    `record` is `osm:node/<id>` (read from the OpenStreetMap API) or `overture:<id>` (read from
    overture_overrides.ndjson, which fetch_overture.py writes). `proof_url` is a page of the shop's own
    that shows it sells yarn; it is also the shop's website when the record has none of its own. For a
    row of kind x it is the page that shows why the record is left out.
    """
    path = VENDORED / "overrides.csv"
    overture: dict[str, dict[str, Any]] = {}
    pulled = sources.RAW / "overture_overrides.ndjson"
    if pulled.exists():
        with pulled.open(encoding="utf-8") as fh:
            overture = {row["id"]: row for row in map(json.loads, fh)}
    out = []
    with path.open(encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            if row["kind"] == "x":  # a record to leave out, handled where the candidates are read
                continue
            origin, ref = row["record"].split(":", 1)
            if origin == "osm":
                obj = sources.fetch_osm_object(ref)
                tags = obj["tags"]
                found = {
                    "name": tags.get("name", ""),
                    "lon": obj["lon"],
                    "lat": obj["lat"],
                    "town": tags.get("addr:city", ""),
                    "website": tags.get("website") or tags.get("contact:website") or "",
                    "hours": tags.get("opening_hours", ""),
                    "ref": ref,
                    "via": "o",
                }
            else:
                if ref not in overture:
                    raise SystemExit(f"overrides.csv names Overture place {ref}; run pipelines/yarn/fetch_overture.py first")
                place = overture[ref]
                found = {
                    "name": place["name"],
                    "lon": place["lon"],
                    "lat": place["lat"],
                    "town": place["locality"] or "",
                    "website": place["website"] or "",
                    "conf": place["confidence"] or 0.0,
                    "via": "v",
                }
            if not web.site_of(found["website"]):
                found["website"] = row["proof_url"]
            out.append(
                {
                    **found,
                    "src": "h",
                    "name": tidy_name(found["name"]),
                    "town": tidy_town(found["town"]),
                    "country": row["country"],
                    "evidence": "tagged",
                    "kind": row["kind"],
                }
            )
    funnel["overrides"] = {"rows": len(out)}
    return out


# --- merge -------------------------------------------------------------------------------------------


def same_shop(a: dict[str, Any], b: dict[str, Any], d: float) -> bool:
    sure_a = a["evidence"] in ("tagged", "name")
    sure_b = b["evidence"] in ("tagged", "name")
    if d <= NEAR_M and sure_a and sure_b:
        return True
    ta, tb = name_tokens(a["name"]), name_tokens(b["name"])
    shared = (ta & tb) - GENERIC
    if d <= SHARED_WORD_M and (shared or (ta and ta == tb)):
        return True
    if d <= SAME_NAME_M and ta and ta == tb:
        return True
    # One shop listed twice at two addresses (it moved, or a source misplaced it): same name, same own website.
    if d <= SAME_SITE_M and ta and ta == tb and a["host"] and a["host"] == b["host"]:
        return True
    return d <= REGISTER_M and bool(shared) and "r" in (a["src"], b["src"])


def merge(rows: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    parent = list(range(len(rows)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    cell = 0.03  # degrees: at least 3.3 km of latitude, so REGISTER_M fits in the neighbouring cells
    grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    for i, r in enumerate(rows):
        grid[(math.floor(r["lon"] / cell), math.floor(r["lat"] / cell))].append(i)
    for i, r in enumerate(rows):
        cx, cy = math.floor(r["lon"] / cell), math.floor(r["lat"] / cell)
        reach = 1 + int(1 / max(0.2, math.cos(math.radians(r["lat"]))))  # more cells of longitude near the poles
        for dx in range(-reach, reach + 1):
            for dy in (-1, 0, 1):
                for j in grid.get((cx + dx, cy + dy), ()):
                    if j <= i:
                        continue
                    d = distance_m(r["lon"], r["lat"], rows[j]["lon"], rows[j]["lat"])
                    if d <= REGISTER_M and same_shop(r, rows[j], d):
                        parent[find(i)] = find(j)
    groups: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for i, r in enumerate(rows):
        groups[find(i)].append(r)
    return list(groups.values())


EVIDENCE_RANK = {"tagged": 0, "name": 1, "weak": 2, "category": 3}


def craft_word_only(group: list[dict[str, Any]]) -> bool:
    """True when the only yarn words in the names of a shop's rows are craft words such as crochet and tricot."""
    weak = [words.weak_name(r["name"], r.get("country", "")) for r in group]
    strong = [words.yarn_name(r["name"], r.get("country", "")) and not w for r, w in zip(group, weak)]
    return any(weak) and not any(strong)


def shop_from(group: list[dict[str, Any]]) -> dict[str, Any]:
    """One shop from the rows that describe it. Hand-kept rows first, then OpenStreetMap, Overture, register."""
    order = sorted(
        group,
        key=lambda r: ("hovr".index(r["src"]), EVIDENCE_RANK[r["evidence"]], -r.get("conf", 0.0)),
    )
    first = order[0]
    pick = lambda key: next((r[key] for r in order if r.get(key)), "")  # noqa: E731
    own_sites = [r["website"] for r in order if r.get("website") and web.site_of(r["website"])]
    return {
        "name": first["name"],
        "lon": first["lon"],
        "lat": first["lat"],
        "country": pick("country"),
        "town": pick("town"),
        "website": own_sites[0] if own_sites else "",
        "hours": pick("hours"),
        "ref": pick("ref"),
        "sources": "".join(c for c in SOURCE_ORDER if any(c in r["src"] + r.get("via", "") for r in group)),
        "evidence": min((r["evidence"] for r in group), key=EVIDENCE_RANK.get),
        "conf": max((r.get("conf", 0.0) for r in group), default=0.0),
        "employees": max((r.get("employees", 0) for r in group), default=0),
        "streets": [r["street"] for r in group if r.get("street")],
        "care_of_person": any(r.get("care_of_person") for r in group),
        "tagged_kind": next((r["kind"] for r in order if r.get("kind")), ""),
        "osm_tagged": any(r["src"] == "o" and r["evidence"] == "tagged" for r in group),
        "yarn_category": any(r.get("category") == words.YARN_CATEGORY for r in group),
        "craft_word_only": craft_word_only(group),
        "rows": group,
    }


# --- whose site is it ---------------------------------------------------------------------------------

# A link to a site's front page, possibly in a language or under a plain shop path.
FRONT_PAGE = re.compile(
    r"^/?(?:[a-z]{2}(?:[-_][a-z]{2})?/?)?(?:(?:shop|store|tienda|boutique|butik|butikk|home|startseite|accueil|"
    r"inicio|index\.html?)/?)?$",
    re.I,
)
UMLAUTS = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "æ": "ae", "ø": "oe", "å": "aa"})
HOST_FILLER = {"www", "co", "com", "net", "org", "shop", "store"}
NAME_FILLER = {"the", "and", "und", "og", "och", "et", "ltd", "inc", "llc", "gmbh", "aps", "as", "ab", "oy", "srl"}


def _name_words(name: str) -> tuple[set[str], list[str]]:
    """(distinctive words, all words) of a name, folded, with umlauts both dropped and spelt out."""
    distinctive, every = set(), []
    for text in (fold(name), fold(name.lower().translate(UMLAUTS))):
        found = re.findall(r"[a-z0-9]+|[^\x00-\x7f\W]+", text)
        every = every or found
        distinctive |= {w for w in found if len(w) >= 3 and w not in GENERIC and w not in NAME_FILLER}
    return distinctive, every


def _host_label(host: str) -> str:
    return "".join(p for p in host.split(".")[:-1] if p not in HOST_FILLER).replace("-", "")


def names_the_site(name: str, host: str) -> bool:
    """True when the shop's name is that of the site: a word of the name in the host name, the name's words
    run together in it (Oh My Garn, ohmygarn.no), a word of the name in the homepage's title, or the whole
    name in the homepage's text. Names in a script without spaces are looked for in the title by pairs of
    characters."""
    label = _host_label(host)
    distinctive, every = _name_words(name)
    if any((len(w) >= 4 and w in label) or (len(label) >= 4 and label in w) for w in distinctive):
        return True
    whole_host = host.replace(".", "").replace("-", "")
    for joined in ("".join(every), "".join(w for w in every if w not in NAME_FILLER)):
        if len(joined) >= 3 and (joined in label or joined in whole_host):
            return True
    text = web.page_text(host)
    title = re.search(r"(?s)<title[^>]*>(.*?)</title>", text)
    title_text = fold(title.group(1)) if title else ""
    if distinctive & _name_words(title_text)[0]:
        return True
    if any(not w.isascii() and any(w[i : i + 2] in title_text for i in range(len(w) - 1)) for w in distinctive):
        return True
    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", text))
    return len(fold(name)) >= 4 and fold(name) in fold(plain)


def page_names_town(town: str, host: str) -> bool:
    """True when the homepage names the shop's town: for a site that no shop's name matches."""
    town = fold(town)
    if len(town) < 4:
        return False
    return town in fold(re.sub(r"<[^>]+>", " ", web.page_text(host)))


# Namesakes that the rule below cannot tell apart, because both names match the host: the shop in this
# town is not the site's. Read from the cached homepage, 3 December 2026.
NAMESAKE_SITES = {
    "cottageyarns.com": {"mint hill"},  # the page is Cottage Yarns, 607 W. Orange Ave., South San Francisco
    "wollstudio.com": {"essen"},  # the page's geo metadata and phone number are Homberg (Efze), Lana Moda
}


def check_own_sites(shops: list[dict[str, Any]], funnel: dict[str, Any]) -> None:
    """A link to the front page of a site that two or more shops name is the shop's own only when its name
    is the site's (names_the_site), or when it shares a word with a shop on that site whose name is, or, on a
    site that no shop's name matches, when the homepage names the shop's town. A link to an inner page is the shop's own: it is the page a chain keeps for that branch. A shop that
    loses its link keeps another row's own site if one has it, else none."""
    by_host: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for shop in shops:
        site = web.site_of(shop["website"])
        if site:
            by_host[site[0]].append(shop)
    removed = []
    for host, group in by_host.items():
        if len(group) < 2:
            continue
        owners = [s for s in group if names_the_site(s["name"], host)]
        owner_words = set().union(*(_name_words(s["name"])[0] for s in owners)) if owners else set()
        for shop in group:
            path = urllib.parse.urlsplit(web.site_of(shop["website"])[1]).path
            if fold(shop["town"]) in NAMESAKE_SITES.get(host, ()):
                pass  # a namesake's site, see NAMESAKE_SITES
            elif shop in owners or not FRONT_PAGE.match(path) or _name_words(shop["name"])[0] & owner_words:
                continue
            elif not owners and page_names_town(shop["town"], host):
                continue
            others = [r["website"] for r in shop["rows"] if web.site_of(r.get("website", "")) and web.site_of(r["website"])[0] != host]
            removed.append((shop["name"], host))
            shop["not_own_site"] = host
            shop["website"] = others[0] if others else ""
    funnel["own sites"] = {
        "links to a site that two or more shops name, not the shop's own": len(removed),
        "rows": [f"{name} -> {host}" for name, host in sorted(removed)],
    }


# --- the website check and the keep rules ------------------------------------------------------------


def site_verdicts(shops: list[dict[str, Any]], offline: bool, funnel: dict[str, Any]) -> None:
    """Sets shop['site'] to none | pass | fail | noanswer, and shop['link'] (False: do not publish the URL)."""
    urls: dict[str, set[str]] = defaultdict(set)
    for shop in shops:
        site = web.site_of(shop["website"])
        shop["host"] = site[0] if site else ""
        if site:
            urls[site[0]].add(site[1])
    results = web.check_sites({h: web.homepage(h, u) for h, u in urls.items()}, fetch_missing=not offline)
    scores = web.score_sites(results)
    stats = Counter()
    for host in urls:
        rec = results.get(host)
        stats["sites"] += 1
        if rec is None:
            stats["not asked (offline run)"] += 1
        elif rec["outcome"] == "ok" and scores[host]["text"] < web.THIN_PAGE and not scores[host]["supply"]:
            stats["did not answer"] += 1
            stats["did not answer: page with no text (filled in by scripts)"] += 1
        elif rec["outcome"] == "ok":
            stats["loaded"] += 1
        else:
            stats["did not answer"] += 1
            stats[f"did not answer: {rec['outcome']}"] += 1
    for shop in shops:
        host = shop["host"]
        rec = results.get(host) if host else None
        shop["link"] = True
        if not host or rec is None:
            shop["site"] = "none"
            shop["link"] = bool(host) and rec is None and False
        elif rec["outcome"] == "ok":
            s = scores[host]
            need_supply = words.PASS_SUPPLY_WEAK if shop["evidence"] in ("weak", "category") else 1
            passed = s["supply"] + s["craft"] >= words.PASS_SCORE and s["supply"] >= need_supply
            # A page with next to no text is a shell that scripts fill in: it says nothing either way.
            shop["site"] = "pass" if passed else "fail" if s["text"] >= web.THIN_PAGE else "noanswer"
            shop["score"] = s
            if passed and shop["craft_word_only"]:
                shop["signs"] = web.shop_signs(host, rec.get("charset", ""))
        else:
            shop["site"] = "noanswer"
            # A server that answers "not for robots" is alive; a dead or broken one gets no link.
            shop["link"] = rec.get("status") in (401, 403, 405, 406, 429)
    site_stats = Counter(s["site"] for s in shops if s["host"])
    funnel["websites"] = {
        **dict(stats),
        "shops with a site that passed": site_stats["pass"],
        "shops with a site that loaded and did not pass": site_stats["fail"],
        "shops with a site that did not answer": site_stats["noanswer"],
    }


def shows_address(shop: dict[str, Any]) -> bool:
    """True when the shop's own homepage shows the street address the register has for it."""
    if not shop["host"] or shop["site"] not in ("pass", "fail"):
        return False
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", web.page_text(shop["host"])))
    return any(re.sub(r"\s+", " ", street.lower()) in text for street in shop["streets"])


def decide(shop: dict[str, Any]) -> str:
    """'' when the shop is kept (shop['verified'] is set), else the reason it is left out."""
    site = shop["site"]
    shop["verified"] = site == "pass"
    if "h" in shop["sources"]:
        return ""
    if shop["sources"] == "r":
        # Employees count only when the address is not "c/o" a private person: that is a home, whatever the firm.
        staffed = shop["employees"] and not shop["care_of_person"]
        if staffed or shows_address(shop):
            shop["register_reason"] = (
                f"the register lists {shop['employees']} employees" if staffed else "its homepage shows the address"
            )
            return ""
        if shop["employees"]:
            return "register only: registered c/o a private person, address not on a website of its own"
        return "register only: no employees listed, no shop address on a website of its own"
    in_osm = "o" in shop["sources"]
    if shop["craft_word_only"] and not in_osm:
        # "X Crochet" is as often a maker, a designer or a teacher as a shop, and their pages talk about yarn
        # too: outside OpenStreetMap such a row stays only when its page offers yarn or tools as goods.
        if site != "pass":
            return "only crochet or tricot in the name: no passing website"
        if not shop["signs"]["shop"]:
            return "only crochet or tricot in the name: the website does not offer yarn or tools as goods"
        return ""
    if site == "pass":
        return ""
    if shop["evidence"] == "category":
        return "category only: " + ("website loaded without yarn words" if site == "fail" else "no website to check" if site == "none" else "website did not answer")
    if site == "fail":
        return "" if in_osm else "website loaded and does not mention yarn"
    if in_osm or shop["conf"] >= MIN_CONFIDENCE or shop["employees"]:
        return ""
    return "no website, not in OpenStreetMap, confidence below 0.7"


def kind_of(shop: dict[str, Any]) -> str:
    if shop["tagged_kind"]:
        return shop["tagged_kind"]
    if shop["osm_tagged"]:
        return "y"
    if words.craft_first(shop["name"]):
        return "c"
    return "y"


# --- outputs -----------------------------------------------------------------------------------------


def build(offline: bool, refresh: bool) -> dict[str, Any]:
    funnel: dict[str, Any] = {}
    if not offline:
        sources.fetch_osm(refresh)
        sources.fetch_register(refresh)
        sources.fetch_reference(refresh)
    rows = overture_candidates(funnel) + osm_candidates(funnel) + register_candidates(funnel)
    rows += override_candidates(funnel)
    for row in rows:
        site = web.site_of(row.get("website", ""))
        row["host"] = site[0] if site else ""
    shops = [shop_from(group) for group in merge(rows)]
    check_own_sites(shops, funnel)
    funnel["merge"] = {
        "candidate rows": len(rows),
        "shops after merging": len(shops),
        "by sources": dict(Counter(s["sources"] for s in shops).most_common()),
    }
    site_verdicts(shops, offline, funnel)
    kept, reasons = [], Counter()
    for shop in shops:
        reason = decide(shop)
        if reason:
            reasons[reason] += 1
            shop["dropped"] = reason
        else:
            shop["kind"] = kind_of(shop)
            kept.append(shop)
    register_only = [s for s in shops if s["sources"] == "r"]
    for shop in register_only:
        if "dropped" not in shop:  # its name comes from the register: cut a sole proprietor's own name out of it
            owner = {fold(w) for row in shop["rows"] for w in sources.register_owner_words(row["parent"], offline)}
            if owner:
                shop["name"] = " ".join(w for w in shop["name"].split() if fold(w) not in owner)
    funnel["keep"] = {
        "left out": dict(reasons.most_common()),
        "kept": len(kept),
        "verified": sum(1 for s in kept if s["verified"]),
        "listed, not verified": sum(1 for s in kept if not s["verified"]),
        "kept by sources": dict(Counter(s["sources"] for s in kept).most_common()),
        "kept by kind": dict(Counter(s["kind"] for s in kept)),
        "register only: kept": sum(1 for s in register_only if "dropped" not in s),
        "register only: left out": sum(1 for s in register_only if "dropped" in s),
    }
    return {"funnel": funnel, "kept": kept, "all": shops}


def feature(shop: dict[str, Any]) -> dict[str, Any]:
    props: dict[str, Any] = {
        "n": display_name(shop["name"]),
        "k": shop["kind"],
        "v": 1 if shop["verified"] else 0,
        "s": shop["sources"],
    }
    if shop["town"]:
        props["ci"] = shop["town"]
    if shop["country"]:
        props["co"] = shop["country"]
    if shop["website"] and shop["link"]:
        site = web.site_of(shop["website"])
        if site:
            props["w"] = clean_link(site[1])
    if shop["hours"]:
        props["oh"] = shop["hours"][:160]
    if shop["ref"]:
        kind, number = shop["ref"].split("/")
        props["o"] = kind[0] + number  # n123 = node 123, w = way, r = relation
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(shop["lon"], 5), round(shop["lat"], 5)]},
        "properties": props,
    }


def build_yarn_shops(result: dict[str, Any]) -> None:
    kept = sorted(result["kept"], key=lambda s: (s["country"], fold(s["town"]), fold(s["name"]), s["lon"]))
    path = OUT / "yarn-shops.geojson"
    write_geojson(path, [feature(s) for s in kept])
    if path.stat().st_size > 3 * 1024 * 1024:
        raise SystemExit("yarn-shops.geojson is over 3 MB")


def build_yarn_shops_countries(result: dict[str, Any]) -> None:
    kept = result["kept"]
    population, updated = sources.load_population()
    names = sources.load_countries()
    by_country: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for shop in kept:
        by_country[shop["country"]].append(shop)
    countries = []
    for code, shops in sorted(by_country.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        if not code:
            continue
        entry: dict[str, Any] = {
            "iso": code,
            "name": names.get(code, {}).get("name", code),
            "shops": len(shops),
            "verified": sum(1 for s in shops if s["verified"]),
            "yarn": sum(1 for s in shops if s["kind"] == "y"),
        }
        if "m49" in names.get(code, {}):
            entry["m49"] = names[code]["m49"]
        if code in population:
            entry["pop"] = population[code]
            if len(shops) >= MIN_SHOPS_FOR_RATE:
                entry["perMillion"] = round(len(shops) / population[code] * 1e6, 1)
        countries.append(entry)
    cities = {
        city: sum(1 for s in kept if distance_m(lon, lat, s["lon"], s["lat"]) <= CITY_RADIUS_M)
        for city, (lon, lat) in CITIES.items()
    }
    north = max(kept, key=lambda s: s["lat"])
    south = min(kept, key=lambda s: s["lat"])
    checked = [s for s in kept if s["verified"]]

    def spot(s: dict[str, Any]) -> dict[str, Any]:
        return {
            "name": display_name(s["name"]),
            "town": s["town"],
            "country": s["country"],
            "lon": round(s["lon"], 5),
            "lat": round(s["lat"], 5),
            "verified": s["verified"],
        }

    payload = {
        "meta": {
            "generated": date.today().isoformat(),
            "shops": len(kept),
            "verified": sum(1 for s in kept if s["verified"]),
            "yarn": sum(1 for s in kept if s["kind"] == "y"),
            "countries": len(countries),
            "noCountry": len(by_country.get("", [])),
            "minShopsForRate": MIN_SHOPS_FOR_RATE,
            "populationYear": 2023,
            "populationUpdated": updated,
            "cityRadiusKm": CITY_RADIUS_M // 1000,
            "cities": cities,
            "northernmost": spot(north),
            "southernmost": spot(south),
            "northernmostVerified": spot(max(checked, key=lambda s: s["lat"])),
            "southernmostVerified": spot(min(checked, key=lambda s: s["lat"])),
            "licence": "Open Database License 1.0 (https://opendatacommons.org/licenses/odbl/1-0/)",
            "credits": [
                "© OpenStreetMap contributors (ODbL), https://www.openstreetmap.org/copyright",
                "Overture Maps Foundation, overturemaps.org (Places, release 2026-11-18.0)",
                "Contains data under the Norwegian licence for Open Government data (NLOD) distributed by Brønnøysundregistrene",
                "© Kartverket (CC BY 4.0)",
                "World Bank, World Development Indicators: Population, total (SP.POP.TOTL), CC BY 4.0",
                "Natural Earth (public domain)",
            ],
        },
        "countries": countries,
    }
    write_json(OUT / "yarn-shops-countries.json", payload, f"{len(countries)} countries")


def main() -> None:
    offline = "--offline" in sys.argv
    result = build(offline=offline, refresh="--refresh" in sys.argv)
    build_yarn_shops(result)
    build_yarn_shops_countries(result)
    log = sources.raw_path("build_log.json")
    strip = lambda s: {k: v for k, v in s.items() if k != "rows"}  # noqa: E731
    log.write_text(
        json.dumps({"funnel": result["funnel"], "shops": [strip(s) for s in result["all"]]}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    print(json.dumps(result["funnel"], ensure_ascii=False, indent=1))
    print(f"  (every merged shop with its verdict: {log.relative_to(ROOT)})")


if __name__ == "__main__":
    main()
