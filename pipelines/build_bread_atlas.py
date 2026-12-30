"""Offline Bread Atlas. For 2026-12-29 additions see bread-atlas/README.md,
world.csv (per-entry URLs and CC BY-SA 4.0), places.py (public domain).
Sicilia checked 2026-12-30. See regional/sicilia-sources.csv (CC BY-SA 4.0)
and sicilia-local.csv for the Trapani documents (CC BY 4.0) and Buccheri
Antica site declaration (https://www.buccheriantica.it/notelegali.htm).
Pellezzano and Alta Irpinia public pages checked 2026-12-30, CC BY 4.0.
See regional/campania-by-sources.csv for page URLs, updates and legal notices.
Emilia-Romagna regional pages checked 2026-12-30, regional/emilia-by-sources.csv,
CC BY 4.0 under https://www.regione.emilia-romagna.it/note-legali.
Regional inputs checked 2026-12-30 in bread-atlas/regional/*-sources.csv
(Wikipedia contributor adaptations CC BY-SA 4.0 and Nkhabutlane et al.,
https://doi.org/10.1186/s42779-019-0012-8, CC BY 4.0).
Further associations and naming evidence checked 2026-12-30 in regional/practices-sources.csv
and regional/tiger-name.json (Wikipedia and Wikivoyage contributors, CC BY-SA 4.0,
including the Belmont article’s additional CC BY-SA 3.0 notice).
regional/swazi-name.json credits the European Union, 2019, https://doi.org/10.2871/239634
under Decision 2011/833/EU with acknowledgement. No images or recipes.
regional/eu-gi-facts.json lists the registration and place references checked 2026-12-30.
Commission-owned content where applicable under CC BY 4.0, https://commission.europa.eu/legal-notice_en.
Third-party publications linked for factual checks only.
Legacy data follows. Sources checked 2026-12-27. URLs expanded per row below.

Wikipedia contributors, https://en.wikipedia.org/wiki/{article} supplies bread,
region, name, process, description and bakery identity. Wikibooks contributors,
https://en.wikibooks.org/wiki/Cookbook:{recipe} supplies only formula weights
(Baguette combines 59.25 + 296.25 g). Adapted facts and original notes, CC BY-SA
4.0 https://creativecommons.org/licenses/by-sa/4.0/ under Wikimedia terms
https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en . Article links
credit contributors through history. No media. Bakery links in bakeries.csv are
independent cross-checks only, no site content licensed or redistributed:
https://www.poilane.com/products/miche-poilane-r
https://stviateurbagel.com/pages/our-story
https://boudinbakery.com/our-story/our-bread/

Editorial city proxies within the documented geography, never claims of origin
or street addresses. Natural Earth 1:10m populated places simple, public domain
https://www.naturalearthdata.com/about/terms-of-use/ . City, adm0_a3, longitude,
latitude from https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson
SHA256 fd3fa867a320cbd5c5b6bb5bc550afeec2939fb2cef688e508007282a55ac42f
rounded to three decimals. No network fetch needed to replay CSVs.
"""
from __future__ import annotations

if __package__:
    from . import atlas_regions
else:
    import atlas_regions

import csv
import hashlib
import json
import re
import unicodedata
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
INPUT = ROOT / "pipelines/bread-atlas"
OUTPUT = ROOT / "public/data/bread-atlas.geojson"
SLUG = re.compile("[a-z0-9]+(-[a-z0-9]+)*")


def read_table(name):
    records = {}
    with (INPUT / f"{name}.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            key = row.pop("id")
            if key in records or not SLUG.fullmatch(key.lower() if name == "places" else key) or None in row or None in row.values():
                raise ValueError(f"Invalid or duplicate row in {name}: {key}")
            records[key] = row
    return records


def baseline():
    bakeries = read_table("bakeries")
    recipes = read_table("recipes")
    names = {}
    for key, row in read_table("breads").items():
        food, name = row["foodId"], row["foodName"]
        if not SLUG.fullmatch(food) or not name or names.setdefault(food, name) != name:
            raise ValueError(key)
        date.fromisoformat(row["checked"])
        x, y = float(row.pop("lng")), float(row.pop("lat"))
        if not (-180 <= x <= 180 and -90 <= y <= 90 and row["note"] and row["article"]):
            raise ValueError(key)
        article = row.pop("article")
        row["sourceUrl"] = "https://en.wikipedia.org/wiki/" + quote(article)
        row["citation"] = "Wikipedia contributors · " + article.replace("_", " ") + " · " + row["sourceUrl"]
        row["precision"] = "Regional example · representative city"
        row["coordinateUrl"] = "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/"
        if key in bakeries:
            venue = bakeries.pop(key)
            if not venue["bakery"] or not venue["evidenceUrl"].startswith("https://"):
                raise ValueError(key)
            row.update(venue)
            row["precision"] = "Bakery · city only"
        if key in recipes:
            recipe = recipes.pop(key)
            water, flour = float(recipe["waterG"]), float(recipe["flourG"])
            if not (water > 0 and flour > 0 and recipe["recipe"]):
                raise ValueError(key)
            row.update(recipe)
            row["recipeUrl"] = "https://en.wikibooks.org/wiki/Cookbook:" + quote(recipe["recipe"])
            row["hydration"] = round(water * 100 / flour, 1)
        yield {"type": "Feature", "id": key, "geometry": {"type": "Point", "coordinates": [x, y]},
               "properties": {"id": key, **{k: v for k, v in row.items() if v}}}
    if bakeries or recipes:
        raise ValueError("Unmatched bakery or recipe")



FIELDS = "id foodId kind parentId name language aliases country region locality precision lat lon placeSource category description attributes sourceTitle sourceUrl rights verifiedOn uncertainty".split()
NE = "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/"
WIKI = "https://creativecommons.org/licenses/by-sa/4.0/"
# Add reviewed regional releases only. Each maps a rights key to a public licence URL.
RELEASES = {"world": {"wiki": WIKI}}
REGIONAL_RELEASES = {}
IDENTITIES = atlas_regions.west.BREAD_PARENTS.copy()
# Entry category is independent of the original shape and heat filters.
FLAT = set("injera lahoh msemen flatbrod tunnbrod lagana focaccia bammy corn-tortilla pupusa "
           "arepa lavash shoti sangak naan chapati roti-canai jianbing pita tandyr-nan".split())
KINDS = {"family", "variety", "tradition", "recipe", "product", "venue"}


def folded(name):
    return "".join(ch for ch in unicodedata.normalize("NFKD", name.casefold()) if ch.isalnum())


def web(url):
    u = urlsplit(url)
    if u.scheme != "https" or not u.hostname or u.username or any(c.isspace() for c in url):
        raise ValueError(url)
    return url


def record(row, prefix, licenses, place):
    key = row["id"]
    required = "foodId name country category description placeSource sourceTitle sourceUrl rights verifiedOn".split()
    if not key.startswith(prefix + "-") or not SLUG.fullmatch(key) or any(not row[k].strip() for k in required):
        raise ValueError(key)
    if not SLUG.fullmatch(row["foodId"]) or row["kind"] not in KINDS:
        raise ValueError(key)
    if not re.fullmatch(r"[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*", row["language"]):
        raise ValueError(key)
    date.fromisoformat(row["verifiedOn"])
    if row["rights"] not in licenses:
        raise ValueError(key)
    aliases = json.loads(row["aliases"])
    attrs = json.loads(row["attributes"])
    if not isinstance(aliases, list) or not all(isinstance(a, str) and a.strip() for a in aliases):
        raise ValueError(key)
    if not isinstance(attrs, dict):
        raise ValueError(key)
    # Keep source locators with the citation. Never turn registry metadata into techniques.
    locator = []
    for field in ("sheet", "table", "row", "locator"):
        if field in attrs:
            locator.append(field + " " + str(attrs.pop(field)))
    for field in ("registerGroup", "registerLabel", "reportedCategory", "reportedLabel", "registrationAsReported"):
        attrs.pop(field, None)  # Preserve in the evidence CSV only.
    if not all(isinstance(attrs[k], str) for k in attrs):
        raise ValueError(key)
    if set(attrs) - {"grain", "heat", "leaven", "shape", "nameSource", "flatBreadReference", "relatedSource"}:
        raise ValueError(f"{key}: review extra fields before publication")
    for field in ("flatBreadReference", "nameSource", "relatedSource"):
        if field in attrs:
            web(attrs[field])
    if "relatedSource" in attrs:
        attrs["flatBreadReference"] = attrs.pop("relatedSource")
    precision = row["precision"]
    if precision not in {"country", "region", "locality", "venue", "unknown"}:
        raise ValueError(key)
    if precision in {"locality", "venue"} and not row["locality"]:
        raise ValueError(key)
    if precision == "region" and not row["region"]:
        raise ValueError(key)
    if bool(row["lat"]) != bool(row["lon"]):
        raise ValueError(key)
    place_url = web(row["placeSource"])
    if row["lat"]:
        x, y = (round(float(row[k]), 4) for k in ("lon", "lat"))
        coordinate = place_url
    else:
        x, y = float(place["lon"]), float(place["lat"])
        precision = "country · label point"
        coordinate = NE
    if not (-180 <= x <= 180 and -90 <= y <= 90):
        raise ValueError(key)
    url = web(row["sourceUrl"])
    title = " · ".join([row["sourceTitle"], *locator])
    if row["region"] or row["locality"]:
        attrs["documentedPlace"] = " · ".join(v for v in (row["locality"], row["region"], row["precision"]) if v)
    props = dict(id=key, foodId=row["foodId"], foodName=row["name"], entry=row["kind"],
                 parentId=row["parentId"], localName=" · ".join(aliases), language=row["language"],
                 country=place["iso3"], city=row["locality"] or row["region"] or place["countryName"],
                 note=row["description"], category=row["category"], checked=row["verifiedOn"],
                 precision=precision, coordinateUrl=coordinate, sourceUrl=url, sourceTitle=title,
                 citation=title + " · " + url, licenseUrl=web(licenses[row["rights"]]),
                 uncertainty=row["uncertainty"], placeSource=place_url if place_url != url else "", **attrs)
    return {"type": "Feature", "id": key, "geometry": {"type": "Point", "coordinates": [x, y]},
            "properties": {k: v for k, v in props.items() if v}}


def review_identity(row, feature, rules, existing):
    """Resolve an explicitly reviewed association, after the independent rights gate."""
    rule = rules.get(row["id"])
    if not rule:
        return feature
    digest = hashlib.sha256(json.dumps(row, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    if digest != rule["reviewedRowSha256"]:
        raise ValueError(f"Recheck changed identity, evidence or place: {row['id']}")
    action, target = rule["action"], rule["target"]
    p = feature["properties"]
    if action != "enrich" and target != p["foodId"]:
        raise ValueError(row["id"])
    if action in {"peer", "scoped", "parent"}:
        return feature
    if action == "local":
        # Separate practices, one shared URL. Keep the local spelling in the index.
        name = rule["canonicalName"]
        if p["foodName"] != name:
            p["localName"] = " · ".join(filter(None, [p["foodName"], p.get("localName")]))
            p["foodName"] = name
        return feature
    if action != "enrich" or target not in existing:
        raise ValueError(row["id"])
    base = existing[target]
    q = base["properties"]
    if p["country"] != q["country"] or "supportUrl" in q:
        raise ValueError(f"Review additional association {row['id']}")
    names = [*q.get("localName", "").split(" · "), p["foodName"], *json.loads(row["aliases"])]
    local = list(dict.fromkeys(n for n in names if n and n != q["foodName"]))
    if local:
        q["localName"] = " · ".join(local)
    q.update(supportUrl=p["sourceUrl"], supportTitle=p["sourceTitle"], supportLicense=p["licenseUrl"],
             supportLanguage=p["language"], supportChecked=p["checked"], supportRecord=p["id"])
    if p["foodId"] != q["foodId"]:
        q["alternateId"] = p["foodId"]
    if p.get("documentedPlace"):
        q.update(documentedPlace=p["documentedPlace"], city=p["city"])
    if p.get("placeSource"):
        q["placeSource"] = p["placeSource"]
    if p.get("flatBreadReference"):
        q["flatBreadReference"] = p["flatBreadReference"]
    if row["lat"]:
        base["geometry"] = feature["geometry"]
        q.update(precision=p["precision"], coordinateUrl=p["coordinateUrl"])
    if p["entry"] == "family":
        q["entry"] = "family"
    return None


def load_release(file, prefix, licenses, places, rules, items):
    existing = {f["id"]: f for f in items}
    with file.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != FIELDS:
            raise ValueError(file)
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(file)
            feature = record(row, prefix, licenses, places[row["country"]])
            result = review_identity(row, feature, rules, existing)
            if result:
                items.append(result)


COLLECTIONS = ("next", "south")
SWISS = "west-wiki-bread-ch-walliser-roggenbrot"


def wiki_citation(source):
    revision = re.fullmatch(r"https://([a-z-]+)\.wikipedia\.org/w/index\.php\?oldid=([0-9]+)",
                            source["revisionUrl"])
    if (not revision or revision[1] != source["language"] or source["licenseUrl"] != WIKI
            or source["license"] != "CC BY-SA 4.0" or not all(source.values())):
        raise ValueError(source["id"])
    for key in ("articleUrl", "sourceUrl"):
        if urlsplit(web(source[key])).hostname != revision[1] + ".wikipedia.org":
            raise ValueError(source[key])
    date.fromisoformat(source["checked"])
    return {**{k: v for k, v in source.items() if k not in {"id", "role", "checked"}},
            "roles": [source["role"]], "revision": revision[2], "verifiedOn": source["checked"]}


def add_collection(prefix, items, places, lookup):
    root = INPUT / prefix

    def rows(name):
        with (root / (name + ".csv")).open(encoding="utf8", newline="") as stream:
            return list(csv.DictReader(stream))

    citations = {}
    for source in rows("sources"):
        citations.setdefault(source["id"], []).append(wiki_citation(source))
    for link in rows("links"):
        # Corroboration only. No text or media from these sites enters the adaptation.
        url = web(link["url"])
        citations[link["id"]].append(dict(
            roles=["corroboration"], articleUrl=url, sourceUrl=url, credit=link["title"], title="",
            revision="", revisionUrl="", license="Link only", licenseUrl="",
            changes="No material reproduced.", termsUrl=web(link["terms"]) if link["terms"] else "",
            verifiedOn=link["checked"]))
    parents = {s["id"]: s for s in rows("parents")} if prefix == "next" else {}
    rules = json.loads((root / "identities.json").read_text()) if prefix == "south" else {}
    if prefix == "next":
        # The French spelling already belongs to the Valais association.
        extra, = citations.pop(SWISS)
        extra["rights"] = "wiki-cc-by-sa-4"
        for item in items:
            if item["id"] == SWISS:
                item["properties"]["west"]["citations"].append(extra)
    for row in rows("bread"):
        key = row["id"]
        if list(row) != FIELDS or row["lat"] or row["lon"]:
            raise ValueError(key)
        entry = record(row, prefix, {"wiki": WIKI}, places[row["country"]])
        review_identity(row, entry, rules, {})
        refs = citations.pop(key)
        main, = [s for s in refs if "primary" in s["roles"]]
        if main["sourceUrl"] != row["sourceUrl"] or main["verifiedOn"] != row["verifiedOn"]:
            raise ValueError(key)
        attrs = json.loads(row["attributes"])
        attrs["locator"] = main["locator"]
        evidence = atlas_regions.asia.evidence(
            dict(row, attributes=json.dumps(attrs)), {s["sourceUrl"]: s for s in refs}, lookup)
        for cited in evidence["citations"]:
            source, = [s for s in refs if s["sourceUrl"] == cited["sourceUrl"]]
            source["roles"].extend(cited["roles"])
        evidence["citations"] = refs
        if prefix == "next" and row["parentId"]:
            parent = parents.pop(key)
            if parent["parent"] != row["parentId"] or parent["revision"] != main["revisionUrl"]:
                raise ValueError(key)
            evidence["parentEvidence"] = parent
        props = entry["properties"]
        props.update(breadWiki=evidence, precision=row["precision"])
        props.pop("flatBreadReference", None)
        position(entry, row, evidence)
        items.append(entry)
    if citations or parents:
        raise ValueError(f"Unmatched credits in {prefix}")


def position(entry, row, evidence):
    props = entry["properties"]
    props["precision"] = row["precision"]
    props.pop("coordinateUrl")
    entry["geometry"] = None
    if point := evidence.get("display"):
        if row["precision"] == "country" or point["country"] != row["country"]:
            raise ValueError(row["id"])
        entry["geometry"] = dict(type="Point", coordinates=[
            float(point[k]) for k in ("displayLon", "displayLat")])
        props.update(coordinateUrl=point["sourceUrl"], coordinateCredit=point["attribution"],
                     displayPrecision=point["displayPrecision"])


NORTH_TERMS = {
    "heritage": "https://creativecommons.org/licenses/by/4.0/",
    "facts": "https://levandekulturarv.se/om-webbplatsen#h-Kopiering",
    "wiki": WIKI,
}
ENRICH = {"europe-west-bread-no-kling": "world-lefse",
          "europe-west-bread-ch-basler-brot": "next-basler-brot"}


def northern_sources():
    with (INPUT / "northern/sources.csv").open(encoding="utf8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    # The same Crescia revision already has a western ledger entry.
    path = INPUT.parent / "atlas-regions/west-cleared/wiki/sources.csv"
    with path.open(encoding="utf8", newline="") as stream:
        source, = [r for r in csv.DictReader(stream) if r["sourceUrl"] == "https://it.wikipedia.org/wiki/Crescia"]
    if source["revision"] != "147938730":
        raise ValueError("Recheck Crescia")
    rows.append(dict(source, rights="wiki", verifiedOn=source["retrievedOn"],
                     history="https://it.wikipedia.org/w/index.php?title=Crescia&action=history"))
    sources = {}
    for s in rows:
        url = web(s["sourceUrl"])
        if url in sources or not all(s[k] for k in ("credit", "title", "changes", "verifiedOn")):
            raise ValueError(url)
        if s["rights"] == "facts":
            if (s["licenseUrl"] or s["termsUrl"] != NORTH_TERMS["facts"] or not s["edition"]
                    or urlsplit(url).hostname != "levandekulturarv.se"):
                raise ValueError(url)
        elif (s["licenseUrl"] != NORTH_TERMS[s["rights"]] or not s["revision"].isdecimal()
              or not web(s["revisionUrl"]).endswith("oldid=" + s["revision"])
              or urlsplit(web(s["history"])).hostname != urlsplit(url).hostname):
            raise ValueError(url)
        sources[url] = {k: v for k, v in s.items() if k != "sha256"}
        sources[url].update(articleUrl=url, roles=["food and place"])
    return sources


def add_north(items, places, lookup):
    sources = northern_sources()
    existing = {f["id"]: f["properties"] for f in items}
    for food in ("rieska", "lefse"):
        # The earlier descriptions remain examples within each wider family.
        existing["world-" + food]["entry"] = "family"
    rieska = sources["https://wiki.aineetonkulttuuriperinto.fi/wiki/Rieskaperinne"]
    existing["world-rieska"].update(
        note="One unleavened example uses barley or potato. Other rieska versions are raised.",
        supportUrl=rieska["revisionUrl"], supportTitle=rieska["credit"] + " · Family scope · CC BY 4.0",
        supportLicense=rieska["licenseUrl"])
    with (INPUT / "northern/bread.csv").open(encoding="utf8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    if set(sources) != {r["sourceUrl"] for r in rows}:
        raise ValueError("Northern source ledger mismatch")
    for row in rows:
        key = row["id"]
        source = sources[row["sourceUrl"]]
        if (list(row) != FIELDS or row["lat"] or row["lon"] or row["rights"] != source["rights"]
                or row["verifiedOn"] != source["verifiedOn"] or row["placeSource"] != row["sourceUrl"]):
            raise ValueError(key)
        item = record(row, "europe-west-bread", NORTH_TERMS, places[row["country"]])
        p = item["properties"]
        evidence = atlas_regions.asia.evidence(dict(row, attributes=json.dumps({"locator": row["name"]})),
                                               sources, lookup)
        evidence["citations"] = [source]
        if key in ENRICH:
            target = existing[ENRICH[key]]
            if (target["foodId"] != p["foodId"] or target["country"] != p["country"]
                    or "north" in target or row["rights"] != "wiki"):
                raise ValueError(key)
            evidence.pop("display", None)
            evidence["unmapped"] = "Supplementary evidence only"
            target["north"] = evidence
            continue
        if key == "europe-west-bread-fi-maitorieska":
            if (p["foodId"], p["foodName"], row["region"]) != ("fi-ohrarieska", "Maitorieska", "Keski-Pohjanmaa"):
                raise ValueError(key)
            p.update(foodName="Ohrarieska", localName=row["name"])
        if row["rights"] == "facts":
            p.pop("licenseUrl")
        p["north"] = evidence
        position(item, row, evidence)
        items.append(item)


ITALY_TERMS = {"by-sa": WIKI, "by": "https://creativecommons.org/licenses/by/4.0/"}
PALERMO = "europe-west-bread-it-sfincione"


def add_italy(items, places, lookup):
    def read(unit, name):
        path = INPUT / "italy" / f"{unit}-{name}.csv"
        with path.open(encoding="utf8", newline="") as stream:
            return list(csv.DictReader(stream))

    geo = atlas_regions.asia.geo
    approved = {geo.key(m) for m in geo.read_csv("italy/matches.csv")} if lookup else set()
    for unit, licence in ITALY_TERMS.items():
        sources = {}
        for source in read(unit, "sources"):
            url = web(source["sourceUrl"])
            web(source["termsUrl"])
            if (url in sources or source["licenseUrl"] != licence
                    or not all(source[k] for k in ("title", "credit", "changes", "verifiedOn", "edition"))):
                raise ValueError(url)
            if unit == "by-sa":
                if (not source["revision"].isdecimal()
                        or not web(source["revisionUrl"]).endswith("oldid=" + source["revision"])
                        or urlsplit(web(source["history"])).hostname != "it.wikipedia.org"
                        or urlsplit(url).hostname != "it.wikipedia.org"):
                    raise ValueError(url)
            elif (urlsplit(url).hostname != "www.comune.troina.en.it"
                  or source["revision"] or source["revisionUrl"] or source["history"]):
                raise ValueError(url)
            sources[url] = dict(source, articleUrl=url)
        rows = read(unit, "bread")
        if set(sources) != {r["sourceUrl"] for r in rows}:
            raise ValueError(f"Unmatched Italian credit in {unit}")
        for row in rows:
            key = row["id"]
            ref = sources[row["sourceUrl"]]
            attrs = json.loads(row["attributes"])
            aliases = attrs.get("scopedAliases", [])
            if (list(row) != FIELDS or row["lat"] or row["lon"] or row["country"] != "IT"
                    or row["rights"] != unit or row["placeSource"] != row["sourceUrl"]
                    or row["sourceTitle"] != ref["title"] or row["verifiedOn"] != ref["verifiedOn"]
                    or not attrs.get("scope") or any(not a["scope"] for a in aliases)
                    or [a["alias"] for a in aliases] != json.loads(row["aliases"])):
                raise ValueError(key)
            if lookup and geo.key(row) not in approved:
                raise ValueError(f"Unreviewed Italian scope: {key}")
            # Keep evidence flags (including an explicit false) separate from method fields.
            item = record(dict(row, attributes="{}"), "europe-west-bread-it", ITALY_TERMS, places["IT"])
            p = item["properties"]
            evidence = atlas_regions.asia.evidence(
                dict(row, attributes=json.dumps({"locator": row["name"], "scope": attrs["scope"]})),
                sources, lookup)
            for field in ("scopedAliases", "historical", "currentMakerEligible", "associationOnly", "sense"):
                if field in attrs:
                    evidence[field] = attrs[field]
            if aliases:
                evidence["citations"][0]["roles"].append("local names")
            if key == "europe-west-bread-it-marsigliese":
                if (evidence.get("historical") is not True or evidence.get("currentMakerEligible") is not False
                        or evidence.get("display") or p["entry"] == "venue"):
                    raise ValueError(key)
            if key == PALERMO + "-agrigentino":
                if evidence.get("associationOnly") is not True or row["parentId"] or row["foodId"] != "it-sfincione":
                    raise ValueError(key)
                p.update(foodName="Sfincione", localName=row["name"])
            if key == PALERMO + "-di-bagheria":
                anchor, = [f["properties"] for f in items if f["id"] == PALERMO]
                if (row["parentId"] != "it-sfincione" or anchor["foodId"] != row["parentId"]
                        or anchor.get("parentId") or anchor["italy"]["region"] != "Palermitano"):
                    raise ValueError(key)
            p["italy"] = evidence
            position(item, row, evidence)
            items.append(item)


REGIONAL_TERMS = {"regional-wiki": WIKI, "basotho-by": "https://creativecommons.org/licenses/by/4.0/",
                  "practices": WIKI, "sicilia": WIKI, "western": WIKI, "campania-by": ITALY_TERMS["by"],
                  "emilia-by": "https://creativecommons.org/licenses/by/4.0/"}
REGIONAL_PREFIX = {"regional-wiki": "labels", "basotho-by": "labels", "practices": "queue",
                   "sicilia": "europe-west-bread", "western": "europe-west-bread", "campania-by": "europe-west-bread",
                   "emilia-by": "europe-west-bread"}
NAME_NOTES = {"tiger-name": "world-tiger-bread", "swazi-name": "labels-sz-mieliebrood"}


# Each reviewed source belongs to one statement. Reject a partial set even
# when the remaining citation would be valid on its own.
TIGER_SOURCES = {
    "1392348959": ("wikipedia", "Tiger_bread", "regional name"),
    "1385237201": ("wikipedia", "Molinari%27s", "regional usage"),
    "5394820": ("wikivoyage", "Belmont_(California)", "regional usage"),
}


def validate_name_citations(unit, citations):
    if not isinstance(citations, list) or not citations:
        raise ValueError(unit)
    seen = set()
    for c in citations:
        required = ("credit", "changes", "title", "locator", "verifiedOn", "license",
                    "articleUrl", "sourceUrl", "licenseUrl")
        if not isinstance(c, dict) or not all(isinstance(c.get(k), str) and c[k].strip() for k in required):
            raise ValueError(unit)
        date.fromisoformat(c["verifiedOn"])
        for field in ("articleUrl", "licenseUrl", "sourceUrl"):
            web(c[field])
        if unit == "swazi-name":
            if (len(citations) != 1 or c.get("roles") != ["steamed example"]
                    or not c["articleUrl"].endswith("#page=22") or not c["licenseUrl"].endswith("#page=3")):
                raise ValueError(unit)
            continue
        rev = c.get("revision")
        if rev not in TIGER_SOURCES or rev in seen:
            raise ValueError(unit)
        seen.add(rev)
        site, page, role = TIGER_SOURCES[rev]
        host = f"https://en.{site}.org"
        if (c.get("roles") != [role] or c.get("language") != "en"
                or site.capitalize() + " contributors" not in c["credit"]
                or any(c.get(k) != host + "/wiki/" + page for k in ("articleUrl", "sourceUrl", "accessUrl"))
                or c.get("revisionUrl") != host + "/w/index.php?oldid=" + rev
                or c.get("history") != host + "/w/index.php?title=" + page + "&action=history"
                or c.get("termsUrl") != "https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use"
                or c["licenseUrl"] != WIKI or c["license"] != "CC BY-SA 4.0"):
            raise ValueError(unit)
        if site == "wikivoyage":
            if (c.get("legacyLicenseUrl") != "https://creativecommons.org/licenses/by-sa/3.0/"
                    or c.get("legacyNotice") !=
                    "Part of the Belmont article incorporates work from other websites under CC BY-SA 3.0. "
                    "See the Belmont contributor history for attribution."):
                raise ValueError(unit)
        elif "legacyNotice" in c or "legacyLicenseUrl" in c:
            raise ValueError(unit)
    if unit == "tiger-name" and seen != TIGER_SOURCES.keys():
        raise ValueError(unit)


def add_name_notes(items):
    by_id = {item["id"]: item["properties"] for item in items}
    for unit, target in NAME_NOTES.items():
        note = json.loads((INPUT / "regional" / (unit + ".json")).read_text(encoding="utf8"))
        props = by_id[target]
        if note["id"] != target or note["foodId"] != props["foodId"] or not note["scope"]:
            raise ValueError(target)
        validate_name_citations(unit, note.get("citations"))
        props["nameNote"] = note


ROGAL = "europe-west-bread-kifli-polska"


# Only these individual pages have been checked for the regional reuse notice.
EMILIA_ROOT = ("https://agricoltura.regione.emilia-romagna.it/dop-igp/altri-regimi-di-qualita/"
               "prodotti-tradizionali/pat-suddivisi-per-categoria/"
               "paste-fresche-panetteria-biscotteria-pasticceria-e-confetteria/")
EMILIA_PAGES = {
    "it-bataro-val-tidone": ("pane-schiacciato-bataro", "Val Tidone, Piacenza"),
    "it-bizula-cattolica": ("bizula", "Cattolica"),
    "it-bracciatello-bidente": ("bracciatello", "Forlì-Cesena, Valle del Bidente"),
    "it-cantarelle-forli-cesena": ("cantarelle-al-cantareli", "provincia di Forlì-Cesena"),
    "it-sulada-dragone": ("sulada", "Vallata del torrente Dragone, Modena"),
    "it-pane-di-castrocaro": ("pane-di-castrocaro-pan-2018d-castruchera", "Castrocaro Terme e Terra del Sole"),
    "it-pane-di-zucca-monticelli": ("pane-di-zucca-pan-ad-zucca", "Monticelli d’Ongina"),
    "it-pane-casereccio-alta-val-stirone": ("pane-casereccio-pan-casalen", "Alta Val Stirone, Parma"),
    "it-pane-dolce-fichi-albarola": ("pane-dolce-con-i-fichi-pan-dulz-cun-i-figh", "Albarola"),
    "it-chisola-val-tidone": ("focaccia-con-ciccioli-chisola", "Val Tidone, Piacenza"),
    "borlengo": ("borlengo-burleng-burlang", "Guiglia"),
    "it-pagnotta-pasquale": ("pagnotta-pasquale-di-monte-colombo-pagnota-ad-pasqua-ad-mount-clomb", "Monte Colombo"),
}


def validate_emilia(row, source):
    """Bind each credited heading and its alternate names to the reviewed place."""
    food = row["foodId"]
    slug, place = EMILIA_PAGES[food]
    attrs = json.loads(row["attributes"])
    names = source["title"].rstrip(".").split(", ")
    aliases = [{"alias": name, "language": "und", "scope": place} for name in names[1:]]
    if (source["sourceUrl"] != EMILIA_ROOT + slug or source["articleUrl"] != source["sourceUrl"]
            or source["credit"] != "Regione Emilia-Romagna, Agricoltura, caccia e pesca"
            or source["termsUrl"] != "https://www.regione.emilia-romagna.it/note-legali"
            or source["license"] != "CC BY 4.0" or source["language"] != "it"
            or source["retrievedOn"] != source["verifiedOn"]
            or not re.fullmatch(r"\d{2}-\d{2}-\d{4} \d{2}:\d{2}", source["updated"])
            or row["country"] != "IT" or row["kind"] != "variety" or row["name"] != names[0]
            or (row["locality"] or row["region"]) != place or attrs["scope"] != place
            or attrs["scopedAliases"] != aliases
            or attrs["associationOnly"] != (food in {"borlengo", "it-pagnotta-pasquale"})):
        raise ValueError(row["id"])


def validate_western(rows, existing):
    """One primary per new food, with distinct, explicitly scoped repeats."""
    ids, locations, primary, identities = set(), set(), set(), {}
    scopes = set()
    for row in rows:
        key, food = row["id"], row["foodId"]
        attrs = json.loads(row["attributes"])
        kind, precision = row["kind"], row["precision"]
        region, locality = row["region"].strip(), row["locality"].strip()
        # Only the ordinary Polish roll shares the Austrian record’s identity.
        if key == ROGAL or food == "kifli" or (row["country"] == "PL" and folded(row["name"]) == "rogal"):
            if (key != ROGAL or food != "kifli" or food not in existing
                    or row["country"] != "PL" or precision != "country" or attrs.get("scope") != "Polska"
                    or row["name"] != "Rogal" or row["language"] != "pl" or row["parentId"]
                    or kind != "variety" or row["category"] != "Roll" or attrs.get("associationOnly") is not True
                    or json.loads(row["aliases"]) != [] or attrs.get("scopedAliases") != []):
                raise ValueError(key)
        place = (food, row["country"], folded(region), folded(locality))
        scope = (food, row["country"], folded(attrs.get("scope", "")))
        if (key in ids or place in locations or scope in scopes or not scope[-1]
                or type(attrs.get("associationOnly")) is not bool
                or kind not in {"family", "variety"}
                or precision not in {"country", "region", "locality"}
                or (precision == "country" and (region or locality))
                or (precision == "region" and (not region or locality))
                or (precision == "locality" and not locality)
                or (kind == "family" and row["parentId"])):
            raise ValueError(key)
        ids.add(key)
        locations.add(place)
        scopes.add(scope)
        identity = (kind, row["parentId"], row["category"])
        if identities.setdefault(food, identity) != identity:
            raise ValueError(key)
        if not attrs["associationOnly"]:
            if food in existing or food in primary:
                raise ValueError(key)
            primary.add(food)
    missing = identities.keys() - primary - existing
    if missing:
        raise ValueError(f"Missing primary bread association: {sorted(missing)}")


OZIERI = "europe-west-bread-it-spianata-ozieri-ozieri"
DORGALI = "europe-west-bread-pane-carasau-dorgali"


def validate_editions(row, refs, main):
    """The language of a cited article can differ from the local food name."""
    key = row["id"]
    expected = {"IT": "it", "PL": "pl"}.get(row["country"])
    editions = {expected}
    if key == OZIERI and (row["foodId"], row["name"], row["country"], row["region"], row["locality"]) != (
            "it-spianata-ozieri", "Spianata", "IT", "Sardegna", "Ozieri"):
        raise ValueError(key)
    if key in {OZIERI, DORGALI}:
        editions = {"it", "sc"}
        sardinian = ("Otieri", "191304") if key == OZIERI else ("Durgali", "181415")
        local = [s for s in refs if s["language"] == "sc"]
        if (row["country"] != "IT" or len(local) != 1 or local[0]["roles"] != ["supplement"]
                or local[0]["articleUrl"] != "https://sc.wikipedia.org/wiki/" + sardinian[0]
                or local[0]["revision"] != sardinian[1] or local[0]["title"] != sardinian[0]):
            raise ValueError(key)
    if key == ROGAL:
        # Require both the local bread sense and the specific cross-language name.
        sources = sorted((s["language"], s["articleUrl"], s["revision"]) for s in refs)
        if ((row["country"], row["foodId"]) != ("PL", "kifli") or main["language"] != "pl"
                or sources != [("en", "https://en.wikipedia.org/wiki/Kifli", "1388103690"),
                               ("pl", "https://pl.wikipedia.org/wiki/Rogal", "81052713")]):
            raise ValueError(key)
        return
    if key == "europe-west-bread-it-pinsa-romana-area-di-roma":
        if (row["country"], row["foodId"]) != ("IT", "it-pinsa-romana"):
            raise ValueError(key)
        expected, editions = "en", {"en"}
    elif row["foodId"] in {"de-kommissbrot", "graham-bread"}:
        military = row["foodId"] == "de-kommissbrot"
        country, suffix = ("DE", "de-kommissbrot-deutschland") if military else ("AT", "graham-bread-osterreich")
        expected, editions = "de", ({"de", "pl"} if military else {"de"})
        if (row["country"] != country or key != "europe-west-bread-" + suffix
                or row["precision"] != "country" or len(refs) != len(editions)):
            raise ValueError(key)
    elif row["foodId"] == "buchteln":
        suffix = {"AT": "osterreich", "DE": "bayern", "CZ": "cechy"}.get(row["country"])
        if not suffix or key != "europe-west-bread-buchteln-" + suffix:
            raise ValueError(key)
        expected, editions = "de", {"de", "en"}
    if main["language"] != expected or {ref["language"] for ref in refs} != editions:
        raise ValueError(key)


MUFFULETTA_CHILD = "europe-west-bread-it-muffuletta-di-san-martino-trapanese"


def is_muffuletta_child(child, parent):
    """The Trapanese feast bread is the sole reviewed subtype of the Sicilian variety."""
    def matches(row, key, food, name, city):
        return (row.get("id") == key and row.get("foodId") == food and row.get("foodName") == name
                and row.get("country") == "ITA" and row.get("city") == city
                and row.get("precision") == "region" and row.get("entry") == "variety"
                and row.get("category") == "Bread")

    return (matches(child, MUFFULETTA_CHILD, "it-muffuletta-di-san-martino",
                    "Muffuletta di San Martino", "Trapanese")
            and child.get("parentId") == "muffuletta"
            and matches(parent, "next-muffuletta", "muffuletta", "Muffuletta", "Sicily")
            and not parent.get("parentId"))


def is_crescione_child(child, parent):
    """Only the fried variant in these two towns has this variety as a parent."""
    return (child["id"] == "europe-west-bread-it-guscione-fritto-mercato-saraceno-e-sarsina"
            and child["foodId"] == "it-guscione-fritto" and child["country"] == "ITA"
            and child["entry"] == "variety" and child["category"] == "Filled"
            and child["city"] == "Mercato Saraceno e Sarsina"
            and child.get("parentId") == "it-crescione-romagnolo"
            and parent.get("id") == "west-wiki-bread-it-crescione-romagnolo"
            and parent["foodId"] == child["parentId"] and parent["entry"] == "variety"
            and parent.get("parentId") == "it-piadina-romagnola")


def attach_ozieri_credit(citations, supplements):
    """Keep the municipal name evidence distinct from the historical description."""
    refs = citations.get(OZIERI, {})
    article = "https://it.wikipedia.org/wiki/Pane_%27e_poddine"
    municipal = "https://comune.ozieri.ss.it/notizie/3659331/consegnati-marchi-de-co-10-imprese-due-eventi"
    if set(refs) != {article, "https://sc.wikipedia.org/wiki/Otieri"} or len(supplements) != 1:
        raise ValueError(OZIERI)
    primary = refs[article]
    town = supplements[0]
    if (primary["roles"] != ["primary"] or primary["revision"] != "147828595"
            or primary["title"] != "Pane 'e poddine" or "La Marmora" not in primary["locator"]
            or town["id"] != OZIERI or town["role"] != "supplement"
            or town["sourceUrl"] != municipal or town["articleUrl"] != municipal
            or town["credit"] != "Comune di Ozieri" or town["language"] != "it"
            or town["title"] != "Consegnato il marchio De.Co. a 10 imprese e due eventi identitari | Comune di Ozieri"
            or town["updated"] != "2026-10-07" or town["termsUrl"] != "https://comune.ozieri.ss.it/note-legali"
            or town["verifiedOn"] != town["retrievedOn"] or town["verifiedOn"] != primary["verifiedOn"]
            or town["license"] != "CC BY 4.0" or town["licenseUrl"] != ITALY_TERMS["by"]
            or town["locator"] != "Commissione Comunale De.Co., registry list"
            or not town["changes"].strip() or "revision" in town or "revisionUrl" in town):
        raise ValueError(OZIERI)
    refs[municipal] = {**{k: v for k, v in town.items() if k not in {"role", "id"}},
                       "roles": ["supplement"]}


BISCEGLIE = "europe-west-bread-it-calzone-bisceglie-bisceglie"


def attach_bisceglie_credit(citations, supplements):
    """Keep the municipal account alongside the credited Italian adaptation."""
    refs = citations.get(BISCEGLIE, {})
    article = "https://it.wikipedia.org/wiki/Bisceglie"
    municipal = "https://www.comune.bisceglie.bt.it/vivere-il-comune/conoscere-il-territorio/cultura/"
    if set(refs) != {article} or len(supplements) != 1:
        raise ValueError(BISCEGLIE)
    primary = refs[article]
    town = supplements[0]
    if (primary["roles"] != ["primary"] or primary["revision"] != "153741191"
            or primary["credit"] != "Bisceglie — it.wikipedia.org contributors"
            or primary["licenseUrl"] != WIKI or "212" not in primary["locator"]
            or town["id"] != BISCEGLIE or town["role"] != "supplement"
            or town["articleUrl"] != municipal or town["sourceUrl"] != municipal
            or town["credit"] != "Comune di Bisceglie" or town["title"] != "Cultura — Cucina tipica"
            or town["updated"] != "11/06/2025" or town["language"] != "it"
            or town["verifiedOn"] != town["retrievedOn"] or town["verifiedOn"] != primary["verifiedOn"]
            or town["termsUrl"] != "https://www.comune.bisceglie.bt.it/note-legali/"
            or town["license"] != "CC BY 4.0" or town["licenseUrl"] != ITALY_TERMS["by"]
            or town["locator"] != "CUCINA TIPICA, calzone sentence"
            or not town["changes"].strip() or "revision" in town or "revisionUrl" in town):
        raise ValueError(BISCEGLIE)
    refs[municipal] = {**{k: v for k, v in town.items() if k not in {"role", "id"}},
                       "roles": ["supplement"]}


CAMPANIA_PAGES = {
    "it-sciusciello-pellezzano": (
        "Pellezzano", "Comune di Pellezzano", "Sagra do' Sciusciello", "2026-08-06 16:35",
        "https://comune.pellezzano.sa.it/it/eventi/723636", "https://comune.pellezzano.sa.it/it/legal_notices",
    ),
    "it-pane-di-calitri": (
        "Calitri", "Comunità Montana Alta Irpinia", "Prodotti Tipici del Comune di Calitri", "2025-03-19 16:49",
        "https://www.cmaltairpinia.it/page/prodotti-tipici-del-comune-di-calitri", "https://www.cmaltairpinia.it/notelegali",
    ),
}


def validate_campania(row, source):
    """Bind the local account to its public issuer, page and reuse notice."""
    food = row["foodId"]
    if food not in CAMPANIA_PAGES:
        raise ValueError(food)
    town, author, title, updated, page, terms = CAMPANIA_PAGES[food]
    attrs = json.loads(row["attributes"])
    expected = dict(credit=author, title=title, updated=updated, articleUrl=page, sourceUrl=page,
                    termsUrl=terms, language="it", license="CC BY 4.0", licenseUrl=ITALY_TERMS["by"],
                    verifiedOn="2026-12-30", retrievedOn="2026-12-30", roles=["primary"])
    if (any(source.get(k) != v for k, v in expected.items())
            or set(source) != set(expected) | {"changes", "locator"}
            or not source["changes"].strip() or not source["locator"].strip()
            or row["id"] != f"europe-west-bread-{food}-{town.lower()}"
            or (row["country"], row["region"], row["locality"], row["precision"]) != ("IT", "Campania", town, "locality")
            or row["language"] != "it" or row["kind"] != "variety" or row["parentId"]
            or attrs["scope"] != town or attrs["associationOnly"] or attrs["scopedAliases"]):
        raise ValueError(row["id"])


def regional_rows(name):
    with (INPUT / "regional" / (name + ".csv")).open(encoding="utf8", newline="") as stream:
        return list(csv.DictReader(stream))


BUCCHERI_TERMS = "https://www.buccheriantica.it/notelegali.htm"
BUCCHERI_PAGES = {
    "pane.htm": "U pani (commu si facia na vota)",
    "pane001.htm": "Scacciuni",
    "pane004.htm": "Scodella di pane - U canigghiottu",
    "pane005.htm": "Facci vecchia",
    "pane007.htm": "Scalitta - Mafalda",
}
TRAPANI_PAGES = {
    "it-rianata-trapani": "Rianata Trapanese",
    "it-pane-trapanese": "Pane Trapanese",
}


def sicilia_local(source):
    """Check the two issuers without treating a publication path as a date."""
    key = source["id"]
    food = key.removeprefix("europe-west-bread-")
    if food in TRAPANI_PAGES:
        bread = TRAPANI_PAGES[food]
        url = ("https://comune.trapani.it/wp-content/uploads/2025/11/Disciplinare-De.C.O.-"
               + bread.replace(" ", "-") + ".pdf#page=2")
        if (source["credit"] != "Comune di Trapani" or source["title"] != "Disciplinare De.Co. " + bread
                or source["role"] != "primary" or source["locator"] != "PDF p2 articles 2–3"
                or source["termsUrl"] != "https://comune.trapani.it/note-legali/"
                or source["licenseUrl"] != ITALY_TERMS["by"] or source["license"] != "CC BY 4.0"):
            raise ValueError(key)
    else:
        page = source["sourceUrl"].split("/")[-1]
        url = "https://www.buccheriantica.it/ricette/" + page
        credit = "Buccheri Antica, Vittorio Salamone"
        if page == "pane.htm":
            credit += " and Larosa Vita (dialect account)"
        if (source["credit"] != credit or source["title"] != BUCCHERI_PAGES.get(page)
                or source["termsUrl"] != BUCCHERI_TERMS or source["licenseUrl"] != BUCCHERI_TERMS
                or source["license"] != "Site declares public domain for its content. "
                                        "Images and external contributions excluded from reliance."):
            raise ValueError(key)
    if (not all(v.strip() for v in source.values()) or source["sourceUrl"] != url or source["articleUrl"] != url
            or source["retrievedOn"] != source["verifiedOn"] or source["role"] not in {"primary", "supplement"}):
        raise ValueError(key)
    return {**{k: v for k, v in source.items() if k not in {"id", "role"}}, "roles": [source["role"]]}


# Primary first, followed by the required supporting pages and article revisions.
SICILIA_REFERENCES = {
    "it-cucciddati-calatafimi": ("149052485", "153768101", "750822"),
    "it-scacciuni-buccheri": ("pane.htm", "pane001.htm", "776480"),
    "it-scalitta-buccheri": ("pane007.htm", "pane.htm", "776480"),
    "it-facci-vecchia-buccheri": ("pane005.htm", "pane.htm", "776480"),
    "it-canigghiottu-buccheri": ("pane004.htm", "pane.htm", "776480"),
    "it-pane-di-lentini": ("150800419", "153899370"),
    "it-pane-di-san-giuseppe-lentini": ("150800419",),
    "it-pani-pulitu-camerina": ("153944956",),
    "it-pane-nero-di-castelvetrano": ("153495947", "153851538"),
    "it-chichireddu-favara": ("153999803",),
    "it-pupa-chi-ficu-licata": ("154027521",),
    "it-pane-di-cena-messina": ("150479630", "150822994"),
    "it-focaccia-messinese": ("151992731", "150822994"),
    "it-pidone-messina": ("151243907", "150822994", "153161983"),
    "it-imbriulata-aragona": ("153867677",),
    "it-fauzza-licata": ("153161983",),
    "it-fuata-nisseno": ("153161983",),
    "it-rianata-trapani": ("Disciplinare-De.C.O.-Rianata-Trapanese.pdf#page=2", "792215", "152033923"),
    "it-pane-trapanese": ("Disciplinare-De.C.O.-Pane-Trapanese.pdf#page=2",),
}
SICILIAN_ARTICLES = {"776480": "Buccheri", "750822": "Cucciddatu", "792215": "Tràpani"}


def validate_sicilia(row, refs):
    food = row["foodId"]
    keys = tuple(c.get("revision") or c["articleUrl"].split("/")[-1] for c in refs)
    if (row["id"] != "europe-west-bread-" + food or row["country"] != "IT"
            or keys != SICILIA_REFERENCES.get(food) or refs[0]["roles"] != ["primary"]
            or any(c["verifiedOn"] != row["verifiedOn"] for c in refs)):
        raise ValueError(food)
    for c in refs:
        if "revision" not in c:
            continue
        title = SICILIAN_ARTICLES.get(c["revision"])
        if (c["language"] != ("scn" if title else "it")
                or (title and (c["title"] != title or c["roles"] != ["supplement"]))
                or unquote(c["articleUrl"].split("/wiki/")[-1]).replace("_", " ") != c["title"]
                or c["accessUrl"] != c["articleUrl"]
                or c["termsUrl"] != "https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content"):
            raise ValueError(food)
        if c["revision"] == "776480":
            c["roles"].append("town only")
        if c["revision"] == "750822":
            c["roles"].append("singular name only")
    if food == "it-pane-di-lentini":
        if json.loads(row["attributes"])["scopedAliases"] != [
                {"alias": "u pani ri Lintini", "scope": "Lentini", "language": "scn"}]:
            raise ValueError(food)
        refs[1]["roles"].append("local names")


def add_regional_breads(items, places, lookup=None):
    """Keep regional names and every supporting reference on their own association."""
    # Shared labels are independent of the order and presence of sibling batches.
    canonical = {"it-cuzzupa-calabria": "Cuzzupa", "it-pitta-calabria": "Pitta",
                 "focaccia": "Focaccia", "it-pagnotta-pasquale": "Pagnotta pasquale",
                 "buchteln": "Buchteln", "kifli": "Kipferl",
                 "it-fazzino-val-bormida": "Fazzino", "it-pissalandrea": "Pissalandrea",
                 "farinata": "Farinata", "chapati": "Chapati", "at-kaisersemmel": "Kaisersemmel",
                 "challah": "Chala-leipä", "graham-bread": "Graham bread",
                 "pita": "Pita", "malawach": "Malawach",
                 "lavash": "Lavash", "tandoori-roti": "Tandoori roti"}
    for unit, licence in REGIONAL_TERMS.items():
        emilia = unit == "emilia-by"
        public_body = emilia or unit == "campania-by"
        sicilia = unit == "sicilia"
        western = unit == "western" or public_body or sicilia
        prefix = REGIONAL_PREFIX[unit]
        journal = unit == "basotho-by"
        rights = unit if public_body or sicilia else "journal-by-4" if journal else "wiki"
        citations = {}
        if sicilia:
            for source in regional_rows("sicilia-local"):
                refs = citations.setdefault(source["id"], {})
                if source["sourceUrl"] in refs:
                    raise ValueError(source["id"])
                refs[source["sourceUrl"]] = sicilia_local(source)
        for source in regional_rows(unit + "-sources"):
            key = source["id"]
            if (not all(source.values()) or source["licenseUrl"] != licence
                    or source["role"] not in ("primary", "supplement")):
                raise ValueError(key)
            for field in ("articleUrl", "sourceUrl", "termsUrl"):
                web(source[field])
            if public_body:
                if source["role"] != "primary" or key in citations:
                    raise ValueError(key)
                citation = dict(source, roles=["primary"])
                del citation["role"], citation["id"]
            elif journal:
                if (source["license"] != "CC BY 4.0" or source["role"] != "primary"
                        or source["sourceUrl"] != "https://doi.org/10.1186/s42779-019-0012-8"):
                    raise ValueError(key)
                citation = dict(source, roles=[source["role"]], revision="", revisionUrl="",
                                verifiedOn=source["checked"])
                for field in ("id", "role", "checked"):
                    del citation[field]
            else:
                citation = wiki_citation(source)
                for field in ("accessUrl", "history"):
                    if urlsplit(web(source[field])).hostname != source["language"] + ".wikipedia.org":
                        raise ValueError(key)
            if unit == "western" or sicilia:
                languages = {"it", "scn"} if sicilia else {"it", "pl", "de", "en", "sc"}
                host = source["language"] + ".wikipedia.org"
                page = source["articleUrl"].removeprefix(f"https://{host}/wiki/")
                history = f"https://{host}/w/index.php?title={page}&action=history"
                if (source["language"] not in languages or source["edition"] != host
                        or page == source["articleUrl"] or unquote(source["history"]) != unquote(history)
                        or date.fromisoformat(source["retrievedOn"]) > date.fromisoformat(source["checked"])
                        or source["credit"] != source["title"] + " — " + host + " contributors"
                        or source["sourceUrl"] != source["articleUrl"]):
                    raise ValueError(key)
            refs = citations.setdefault(key, {})
            if source["sourceUrl"] in refs:
                raise ValueError(key)
            refs[source["sourceUrl"]] = citation

        if unit == "western":
            attach_bisceglie_credit(citations, regional_rows("bisceglie-source"))
            attach_ozieri_credit(citations, regional_rows("ozieri-source"))
        rows = regional_rows(unit)
        if sicilia and ({r["foodId"] for r in rows} != SICILIA_REFERENCES.keys()
                        or citations.keys() != {r["id"] for r in rows}):
            raise ValueError("Missing Sicilian records or sources")
        if public_body:
            pages = EMILIA_PAGES if emilia else CAMPANIA_PAGES
            if citations.keys() != {r["id"] for r in rows}:
                raise ValueError(f"Missing or unmatched credits in {unit}")
            if len(rows) != len(pages) or {r["foodId"] for r in rows} != pages.keys():
                raise ValueError(f"Unexpected coverage in {unit}")
        if western:
            validate_western(rows, {f["properties"]["foodId"] for f in items})
        for row in rows:
            key = row["id"]
            refs = citations.pop(key)
            main, = [s for s in refs.values() if "primary" in s["roles"]]
            attrs = json.loads(row["attributes"])
            if western:
                aliases = attrs.pop("scopedAliases")
                association = attrs.pop("associationOnly")
                attrs.pop("scope")
                if sicilia:
                    validate_sicilia(row, list(refs.values()))
                elif emilia:
                    validate_emilia(row, main)
                elif unit == "campania-by":
                    validate_campania(row, main)
                else:
                    validate_editions(row, refs.values(), main)
                historical = key == "europe-west-bread-it-pagnotta-pasquale-monte-colombo" or row["foodId"] in {
                    "de-kommissbrot", "it-piadotto", "it-piada-nella-cenere", "it-piada-unta", "pl-bajgiel-krakow", "it-canigghiottu-buccheri",
                }
                if historical and (attrs.pop("historical", None) is not True
                                   or attrs.pop("currentMakerEligible", None) is not False):
                    raise ValueError(key)
                if ([a["alias"] for a in aliases] != json.loads(row["aliases"])
                        or any(not a["scope"] for a in aliases)):
                    raise ValueError(key)
            if (list(row) != FIELDS or row["lat"] or row["lon"] or row["rights"] != rights
                    or row["placeSource"] != row["sourceUrl"] or row["sourceUrl"] != main["sourceUrl"]
                    or row["sourceTitle"] != main["title" if journal or public_body else "credit"]
                    or row["verifiedOn"] != main["verifiedOn"]
                    or attrs != {"locator": main["locator"]}
                    or journal != (row["country"] == "LS")):
                raise ValueError(key)
            # Adaptations retain share-alike even when Trapani is the primary source.
            terms = licence
            if sicilia and row["foodId"].endswith("-buccheri"):
                terms = BUCCHERI_TERMS
            elif sicilia and row["foodId"] == "it-pane-trapanese":
                terms = ITALY_TERMS["by"]
            item = record(dict(row, attributes=json.dumps(attrs)), prefix, {rights: terms}, places[row["country"]])
            evidence = atlas_regions.asia.evidence(row, refs, lookup if prefix == "labels" else None)
            if western:
                evidence.update(associationOnly=association, scopedAliases=aliases)
                if historical:
                    evidence.update(historical=True, currentMakerEligible=False)
                if key in {"europe-west-bread-focaccia-fasano", "europe-west-bread-focaccia-potenza"}:
                    evidence.update(canonicalName=canonical["focaccia"], canonicalLanguage="und")
                if row["foodId"] == "pane-carasau":
                    evidence.update(canonicalName="Pane carasau", canonicalLanguage="it")
                if row["foodId"] in {"buchteln", "kifli"}:
                    evidence.update(canonicalName=canonical[row["foodId"]], canonicalLanguage="de")
                if row["foodId"] in {"it-fazzino-val-bormida", "it-pissalandrea",
                                    "it-cuzzupa-calabria", "it-pitta-calabria"} or (
                        emilia and row["foodId"] == "it-pagnotta-pasquale"):
                    evidence.update(canonicalName=canonical[row["foodId"]], canonicalLanguage="it")
                if aliases and row["foodId"] != "it-pane-di-lentini":
                    main["roles"].append("local names")
            main["roles"].extend(["sourceUrl", "placeSource"])
            evidence["citations"] = list(refs.values())
            props = item["properties"]
            if unit == "campania-by":
                props["citation"] = f'{main["credit"]} · {props["citation"]}'
            if key == "labels-sz-mieliebrood":
                # The common key keeps its Afrikaans name, the Eswatini account uses English.
                props.update(foodName="Mieliebrood", localName=row["name"])
                evidence.update(canonicalName="Mieliebrood", canonicalLanguage="af")
            if unit == "practices" or western:
                name = canonical.get(row["foodId"], row["name"])
                if name != row["name"]:
                    evidence["canonicalName"] = name
                    props["foodName"] = name
                    props["localName"] = " · ".join([row["name"], *evidence["aliases"]])
            props["regional"] = evidence
            position(item, row, evidence)
            items.append(item)
        if citations:
            raise ValueError(f"Unmatched credits in {unit}")


def protected_match(product, candidate):
    """Match either exact official key. A conflicting pair needs manual review."""
    registration = product["registration"]
    keys = ("fileNumber", "giIdentifier")
    supplied = [k for k in keys if candidate.get(k)]
    if any(candidate[k] == registration[k] for k in supplied):
        if any(candidate[k] != registration[k] for k in supplied):
            raise ValueError("Conflicting protected product identifiers")
        return True
    if candidate.get("foodId") == product["foodId"]:
        return True
    # Earlier proposals used the specification heading without the preposition.
    name = folded(candidate.get("name") or candidate.get("foodName", ""))
    locality = candidate.get("locality") or candidate.get("city", "")
    return (candidate.get("country") in {"IT", "ITA"} and folded(locality) == "genzanodiroma"
            and name in {"panecasarecciodigenzano", "panecasarecciogenzano"})


def add_protected_bread(items, places):
    """One reviewed registration. Keep legal notices separate from article licences."""
    e = json.loads((INPUT / "regional/eu-gi-facts.json").read_text(encoding="utf8"))
    reg = e["registration"]
    key = "eu-gi-bread-" + e["foodId"]
    fields = {"foodId", "name", "language", "country", "region", "locality", "description",
              "uncertainty", "registration", "citations"}
    if (set(e) != fields or e["language"] != "it" or not e["description"]
            or e["foodId"] != "it-pane-casareccio-genzano" or e["name"] != "Pane casareccio di Genzano"
            or (e["country"], e["region"], e["locality"]) != ("IT", "Lazio", "Genzano di Roma")
            or (reg["scheme"], reg["fileNumber"], reg["giIdentifier"]) != ("PGI", "PGI-IT-1553", "EUGI00000013334")
            or reg["status"] != "REGISTERED" or not reg["notice"] or not e["uncertainty"]
            or date.fromisoformat(reg["registrationDate"]) > date.fromisoformat(reg["verifiedOn"])):
        raise ValueError(key)
    for item in items:
        p = item["properties"]
        regional = p.get("regional", {})
        candidates = (p, p.get("registration", {}), regional, regional.get("registration", {}))
        if any(protected_match(e, row) for row in candidates):
            raise ValueError(f"Duplicate protected bread: {item['id']}")
    citations = e["citations"]
    register, spec = citations[:2]
    hosts = ("webgate.ec.europa.eu", "webgate.ec.europa.eu", "www.masaf.gov.it",
             "www.comune.genzanodiroma.roma.it", "eur-lex.europa.eu")
    for c, host in zip(citations, hosts, strict=True):
        if (urlsplit(web(c["sourceUrl"])).hostname != host
                or not all(c.get(k) for k in ("credit", "title", "locator", "roles", "changes"))):
            raise ValueError(key)
        c.update(articleUrl=c["sourceUrl"], retrievedOn=reg["verifiedOn"], verifiedOn=reg["verifiedOn"],
                 revision="", revisionUrl="")
        if c is not register:
            c.update(license="Reference only · no reuse grant", licenseUrl="")
    api = "https://webgate.ec.europa.eu/eambrosia-api/api/geographical-indications/"
    if (register["sourceUrl"] != api + reg["giIdentifier"] or register["accessUrl"] != api + reg["fileNumber"]
            or spec["sourceUrl"] != "https://webgate.ec.europa.eu/eambrosia-api/api/v1/attachments/59721"
            or register["termsUrl"] != "https://commission.europa.eu/legal-notice_en"
            or register["licenseUrl"] != "https://creativecommons.org/licenses/by/4.0/"):
        raise ValueError(key)
    e.update(id=key, aliases=[], kind="product", category="Bread", precision="locality",
             placeRole="production area", currentMakerEligible=False, locator=register["locator"],
             sourceUrl=register["sourceUrl"], placeSource=spec["sourceUrl"])
    props = dict(id=key, foodId=e["foodId"], foodName=e["name"], language=e["language"],
                 country=places[e["country"]]["iso3"], city=e["locality"], precision=e["precision"],
                 entry=e["kind"], category=e["category"], checked=reg["verifiedOn"], regional=e,
                 note=e["description"], uncertainty=e["uncertainty"], placeSource=e["placeSource"],
                 sourceUrl=e["sourceUrl"], sourceTitle=register["title"],
                 citation=" · ".join([register["credit"], register["title"], e["sourceUrl"]]))
    items.append(dict(type="Feature", id=key, geometry=None, properties=props))


# Shared headwords designate different breads. Require the complete set of
# reviewed associations before distinguishing their names by identity.
HOMONYMS = {
    "Pitta": {
        "it-pitta-calabria-catanzaro": ("it-pitta-calabria", "Catanzaro", "Flatbread"),
        "it-pitta-calabria-san-giovanni-in-fiore": ("it-pitta-calabria", "San Giovanni in Fiore", "Flatbread"),
        "it-pitta-calabria-albidona": ("it-pitta-calabria", "Albidona", "Flatbread"),
        "it-pitta-vibo-valentia": ("it-pitta-vibo-valentia", "provincia di Vibo Valentia", "Bread"),
    },
    "Pane casereccio": {
        "it-pane-casereccio-alta-val-stirone-alta-val-stirone-parma": (
            "it-pane-casereccio-alta-val-stirone", "Alta Val Stirone, Parma", "Loaf"),
        "it-pane-casereccio-san-giovanni-in-fiore": (
            "it-pane-casereccio-san-giovanni-in-fiore", "San Giovanni in Fiore", "Bread"),
    },
}


def validate_homonyms(items):
    scoped = {}
    for name, group in HOMONYMS.items():
        expected = {"europe-west-bread-" + suffix: value for suffix, value in group.items()}
        for item in items:
            p = item["properties"]
            if p["foodName"] != name:
                if any(folded(label) == folded(name) for label in
                       [p["foodName"], *p.get("localName", "").split(" · ")]):
                    raise ValueError(f"Unreviewed use of {name}: {item['id']}")
                continue
            key = item["id"]
            if (p["country"] != "ITA" or expected.pop(key, None) != (p["foodId"], p["city"], p["category"])):
                raise ValueError(f"Unexpected {name} association: {key}")
            scoped[key] = name
        if expected:
            raise ValueError(f"Missing {name} associations: {sorted(expected)}")
    return scoped


def features(releases=None, identities=None):
    places = read_table("places")
    countries = {p["iso3"]: p for p in places.values()}
    items = list(baseline())
    for f in items:
        p = f["properties"]
        p["entry"] = "venue" if p.get("bakery") else "regional example"
        p["language"] = "und"
        p["category"] = p.get("shape", "Unknown")
        if p["foodId"] in FLAT:
            p["category"] = "Flatbread"
        if p["foodId"] == "mantou":
            p["category"] = "Steamed"
        if p["foodId"] == "pan-de-muerto":
            p["category"] = "Ceremonial"
    rules = IDENTITIES if identities is None else identities
    load_release(INPUT / "world.csv", "world", RELEASES["world"], places, rules, items)
    for prefix, (file, licenses) in (REGIONAL_RELEASES if releases is None else releases).items():
        load_release(file, prefix, licenses, places, rules, items)
    atlas_regions.apply("bread", items, places)
    geo = atlas_regions.asia.geo
    lookup = geo.Lookup("bread94") if (geo.HERE / "bread94").is_dir() else geo.Lookup()
    for prefix in COLLECTIONS:
        add_collection(prefix, items, places, lookup)
    add_north(items, places, geo.Lookup("northern") if (geo.HERE / "northern").is_dir() else geo.Lookup())
    add_italy(items, places, geo.Lookup("italy") if (geo.HERE / "italy").is_dir() else None)
    add_regional_breads(items, places, geo.Lookup("bread38"))
    add_name_notes(items)
    add_protected_bread(items, places)
    homonyms = validate_homonyms(items)
    ids, names, locations, canonical = set(), {}, set(), {}
    families = {f["properties"]["foodId"] for f in items if f["properties"]["entry"] == "family"}
    families.update(p["foodId"] for p in (r["properties"] for r in items) if p["entry"] in {"regional example", "venue"})
    families.update(f["properties"]["foodId"] for f in items
                    if rules.get(f["id"], {}).get("action") == "parent")
    families.update(f["properties"]["foodId"] for f in items
                    if f["properties"].get("asia", {}).get("kind") == "family")
    # The regional piadina product is itself the reviewed parent of Crescione.
    families.update(f["properties"]["foodId"] for f in items
                    if f["id"] == "west-cleared-bread-it-piadina-romagnola"
                    and f["properties"].get("parentId") == "piadina")
    # These named varieties also have a documented subtype.
    families.update(f["properties"]["foodId"] for f in items if f["id"] in {
        PALERMO, "europe-west-bread-de-kipf", "europe-west-bread-it-crescia-urbinate"})
    muffuletta = next((f["properties"] for f in items if f["id"] == "next-muffuletta"), {})
    crescione = next((f["properties"] for f in items
                      if f["id"] == "west-wiki-bread-it-crescione-romagnolo"), {})
    scoped = {key for key, rule in rules.items() if rule["action"] == "scoped"}
    for f in items:
        p = f["properties"]
        food, key = p["foodId"], f["id"]
        place = countries[p["country"]]
        # Natural Earth groups Mauritius with open ocean. Use UN M49 Eastern Africa
        # for the continent filter (https://unstats.un.org/unsd/methodology/m49/).
        continent = "Africa" if p["country"] == "MUS" else place["continent"]
        p.update(continent=continent, countryName=place["countryName"])
        parent = p.get("parentId")
        if key == MUFFULETTA_CHILD or food == "it-muffuletta-di-san-martino" or parent == "muffuletta":
            if not is_muffuletta_child(p, muffuletta):
                raise ValueError(key)
            valid_parent = True
        else:
            valid_parent = (is_crescione_child(p, crescione) if parent == "it-crescione-romagnolo"
                            else parent in families)
        if key in ids or (parent and (not valid_parent or parent == food)):
            raise ValueError(key)
        ids.add(key)
        loc = food, p["country"], p["entry"], p.get("documentedPlace", p["city"])
        if loc in locations or canonical.setdefault(food, p["foodName"]) != p["foodName"]:
            raise ValueError(key)
        locations.add(loc)
        for name in [p["foodName"], *p.get("localName", "").split(" · ")]:
            norm = folded(name)
            scope = (p["country"], p["language"], p.get("documentedPlace")) if key in scoped else None
            # Spianata is also a local name in Romagna. Only scope the Ozieri headword.
            if key == OZIERI and name == "Spianata":
                scope = (p["country"], p["language"], p["city"])
            if homonyms.get(key) == name:
                scope = (p["country"], food)
            if norm and names.setdefault((norm, scope), food) != food:
                raise ValueError(f"Resolve alias collision: {key}, {names[norm, scope]}")
        yield f


def chunks(items, limit=2_990_000):
    group, size = [], 100
    for f in items:
        n = len(json.dumps(f, separators=(",", ":"), ensure_ascii=False).encode()) + 1
        if n + 100 > limit:
            raise ValueError(f["id"])
        if size + n > limit:
            yield group
            group, size = [], 100
        size += n
        group.append(f)
    yield group


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def build_bread_atlas():
    items = list(features())
    atlas_regions.downloads("bread", items, OUTPUT.parent)
    for prefix in COLLECTIONS:
        records = [dict(recordId=f["id"], foodId=f["properties"]["foodId"], evidence=f["properties"]["breadWiki"])
                   for f in items if f["id"].startswith(prefix + "-")]
        path = OUTPUT.with_name(f"bread-atlas-{prefix}-wiki.json")
        path.write_text(json.dumps(records, ensure_ascii=False, sort_keys=True,
                                   separators=(",", ":")) + "\n", encoding="utf8")
    for rights in NORTH_TERMS:
        records = [dict(recordId=f["id"], foodId=f["properties"]["foodId"], evidence=e)
                   for f in items if (e := f["properties"].get("north"))
                   and e["citations"][0]["rights"] == rights]
        path = OUTPUT.with_name(f"bread-atlas-north-{rights}.json")
        path.write_text(json.dumps(records, ensure_ascii=False, sort_keys=True,
                                   separators=(",", ":")) + "\n", encoding="utf8")
    for unit, licence in ITALY_TERMS.items():
        records = [dict(recordId=f["id"], foodId=f["properties"]["foodId"], evidence=e)
                   for f in items if (e := f["properties"].get("italy"))
                   and e["citations"][0]["licenseUrl"] == licence]
        path = OUTPUT.with_name(f"bread-atlas-italy-{unit}.json")
        path.write_text(json.dumps(records, ensure_ascii=False, sort_keys=True,
                                   separators=(",", ":")) + "\n", encoding="utf8")
    for unit, licence in REGIONAL_TERMS.items():
        # Regional collections can share both an ID prefix and a licence.
        members = {row["id"] for row in regional_rows(unit)}
        records = [dict(recordId=f["id"], foodId=f["properties"]["foodId"], evidence=e)
                   for f in items if f["id"] in members and (e := f["properties"].get("regional"))
                   and (unit == "sicilia" or e["citations"][0]["licenseUrl"] == licence)]
        if len(records) != len(members):
            raise ValueError(f"Incomplete regional download: {unit}")
        path = OUTPUT.with_name(f"bread-atlas-{unit}.json")
        path.write_text(json.dumps(records, ensure_ascii=False, sort_keys=True,
                                   separators=(",", ":")) + "\n", encoding="utf8")
    products = [dict(recordId=f["id"], foodId=f["properties"]["foodId"], evidence=f["properties"]["regional"])
                for f in items if f["id"].startswith("eu-gi-bread-")]
    path = OUTPUT.with_name("bread-atlas-eu-gi-facts.json")
    path.write_text(json.dumps(products, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n",
                    encoding="utf8")
    for unit, target in NAME_NOTES.items():
        note = next(f["properties"]["nameNote"] for f in items if f["id"] == target)
        path = OUTPUT.with_name(f"bread-atlas-{unit}.json")
        path.write_text(json.dumps(note, ensure_ascii=False, sort_keys=True, indent=2) + "\n", encoding="utf8")
    groups = list(chunks(items))
    for index, group in enumerate(groups):
        path = OUTPUT if not index else OUTPUT.with_name(f"bread-atlas-{index}.geojson")
        write_geojson(path, group)
    OUTPUT.with_suffix(".json").write_text(json.dumps({"parts": len(groups)}) + "\n")


if __name__ == "__main__":
    build_bread_atlas()
