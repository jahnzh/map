"""Offline 2026-12-29 import. See atlas-regions/asia-cleared/sources.csv
for article URLs, dates and terms, and place-matches/README.md for positions.
"""
import hashlib
import json
from importlib import import_module

# Both command-line builders and package imports use the same pinned inputs.
prefix = f"{__package__}." if __package__ else ""
release = import_module(prefix + "atlas-regions.asia-cleared.validate")
geo = import_module(prefix + "atlas-regions.place-matches.lookup")
MANIFEST = "b242e3cd1398b43423dfa03dea95820008e3685b143320c5debd9502ca8d4efd"

# Display labels shared across atlases and across Iranian and Pakistani Taftan.
NAMES = {"selroti": "Selroti", "baursak": "Baursak", "sake-manju": "Sake manju", "taftan": "Taftan"}
CATEGORIES = {
    "seafood": ("Fish & seafood", "Seafood"), "pickle": ("Vegetables & plants", "Plants"),
    "paste": ("Condiments", "Beans"), "sauce": ("Condiments", "Beans"),
    "soy": ("Legumes", "Beans"), "drink": ("Beverages", "Grain"),
    "dairy": ("Dairy", "Milk"), "tea": ("Vegetables & plants", "Plants"),
    "meat": ("Meat", "Other"), "fruit": ("Fruit", "Plants"),
    "vinegar": ("Condiments", "Grain"),
    **{key: ("Cereals", "Grain") for key in ("dough", "batter", "grain")},
}


def fermentation_fields(row):
    category, substrate = CATEGORIES[row["category"]]
    food = row["foodId"]
    if food in {"ishiri", "mam-tom", "rakhine-ngapi"}:
        substrate = "Seafood"
    if food in {"kibizu", "nari-miso"}:
        substrate = "Plants"
    process = "Bread & batter" if row["category"] in {"batter", "dough"} else "Unspecified"
    return dict(category=category, substrate=substrate, process=process, timeGroup="Unknown",
                ingredients="Unknown", kind=row["kind"], verified=row["verifiedOn"])


def evidence(row, sources, lookup):
    attrs = json.loads(row["attributes"])
    roles = {"sourceUrl": row["sourceUrl"], "placeSource": row["placeSource"]}
    roles.update((k, v) for k, v in attrs.items() if k.endswith("Source"))
    citations = [
        {**sources[url], "roles": [k for k, v in roles.items() if v == url]}
        for url in dict.fromkeys(roles.values())
    ]
    fields = "id foodId kind category name language country region locality precision parentId description uncertainty"
    result = {k: row[k] for k in fields.split()}
    result.update(aliases=json.loads(row["aliases"]), locator=attrs["locator"], citations=citations)
    places, reason = lookup.resolve(row)
    if not places:
        result["unmapped"] = reason
        return result
    point, = places
    result["display"] = {**point, "basis": lookup.matches[geo.key(row)]["basis"],
                         "licenseUrl": point["attribution"].split()[-1],
                         "changes": "Atlas selected and labelled representative coordinates."}
    return result


def apply(atlas, items, countries):
    """Attach evidence in place. A match never moves an existing record."""
    if hashlib.sha256((release.HERE / "SHA256SUMS").read_bytes()).hexdigest() != MANIFEST:
        raise ValueError("Review changed Asian release")
    release.validate(geo.HERE, report=False)
    lookup = geo.Lookup()
    sources = release.index(release.read("sources"), "sourceUrl")
    enhancements = release.index(release.read("enhancements"), "id")
    existing = release.index(items, "id")
    known = {item["properties"]["foodId"] for item in items}
    bread = atlas == "bread"
    for r in release.read(atlas):
        key, food = r["id"], r["foodId"]
        country = countries[r["country"]]
        code = country["iso3"] if bread else r["country"]
        ev = evidence(r, sources, lookup)
        if key in enhancements:
            rule = enhancements[key]
            target = existing[rule["targetRecordId"]]["properties"]
            if (target["country"] != code or target["foodId"] != rule["canonicalFoodId"]
                    or "asia" in target):
                raise ValueError(f"Check regional evidence target for {key}")
            target["asia"] = ev
            continue

        source = ev["citations"][0]
        place = r["locality"] or r["region"] or country["countryName" if bread else "place"]
        if key == "asia-east-bread-sel-roti":
            food = "selroti"
        if food in known and not (food == "taftan" and code == "PAK"):
            raise ValueError(f"Reconcile new regional overlap for {key}")
        name = NAMES.get(food, r["name"])
        props = dict(asia=ev, foodId=food, foodName=name, country=code, continent=country["continent"],
                     language=r["language"], precision=r["precision"], sourceUrl=r["sourceUrl"],
                     citation=" · ".join((r["sourceTitle"], ev["locator"], r["sourceUrl"])))
        if r["parentId"]:
            props["parentId"] = r["parentId"]
        if bread:
            props.update(id=key, entry=r["kind"], city=place, sourceTitle=r["sourceTitle"],
                         category=r["category"].capitalize(), note=r["description"],
                         checked=r["verifiedOn"], uncertainty=r["uncertainty"],
                         licenseUrl=source["licenseUrl"])
            if name != r["name"] and r["language"] != "en":
                props["localName"] = r["name"]
        else:
            props.update(recordId=key, place=place, localName=r["name"] if r["language"] != "en" else "",
                         aliases=ev["aliases"], context=r["description"] + " " + r["uncertainty"],
                         source=source["credit"], licence=source["licenseUrl"], **fermentation_fields(r))
        geometry = None
        if point := ev.get("display"):
            geometry = dict(type="Point", coordinates=[float(point[k]) for k in ("displayLon", "displayLat")])
            props.update(coordinateUrl=point["sourceUrl"], coordinateCredit=point["attribution"],
                         displayPrecision=point["displayPrecision"])
        items.append(dict(type="Feature", id=key, properties=props, geometry=geometry))
