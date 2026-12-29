"""Offline 2026-12-29 import. See atlas-regions/{asia-cleared,asia-next,asia-four}/sources.csv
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

follow = import_module(prefix + "atlas-regions.asia-next.validate")
four = import_module(prefix + "atlas-regions.asia-four.validate")
PACKETS = {
    follow: "5dee6a1842b3cf712e7d729aacd7fce903e2e961132fa4c56c0f393bced06966",
    four: "3e76bf0c861ae2dfa80c66a6084b3c19a0e14b67a44a9f8b6492f2d602c1c25e",
}

# Display labels shared across atlases and across Iranian and Pakistani Taftan.
NAMES = {"selroti": "Selroti", "baursak": "Baursak", "sake-manju": "Sake manju", "taftan": "Taftan"}
CATEGORIES = {
    "seafood": ("Fish & seafood", "Seafood"), "pickle": ("Vegetables & plants", "Plants"),
    "paste": ("Condiments", "Beans"), "sauce": ("Condiments", "Beans"),
    "soy": ("Legumes", "Beans"), "drink": ("Beverages", "Grain"),
    "dairy": ("Dairy", "Milk"), "tea": ("Vegetables & plants", "Plants"),
    "meat": ("Meat", "Other"), "fruit": ("Fruit", "Plants"),
    "vinegar": ("Condiments", "Grain"), "vegetable": ("Vegetables & plants", "Plants"),
    **{key: ("Cereals", "Grain") for key in ("dough", "batter", "grain")},
}


def fermentation_fields(row):
    category, substrate = CATEGORIES[row["category"]]
    food = row["foodId"]
    if food in {"ishiri", "mam-tom", "rakhine-ngapi"}:
        substrate = "Seafood"
    if food in {"kibizu", "nari-miso", "rguntshang"}:
        substrate = "Plants"
    # Administrative listings usually name the beverage or vinegar without a grain.
    if row["rights"] == "cn-notice" and substrate == "Grain" and food != "xiangfen-xiaomi-cu":
        substrate = "Other"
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
    for key in ("placeRole", "scope", "relatedName", "relatedLanguage", "relatedScope"):
        if key in attrs:
            result[key] = attrs[key]
    for citation in citations:
        if "locators" in attrs:
            citation["locator"] = attrs["locators"][citation["sourceUrl"]]
    if lookup is None:
        result["unmapped"] = "Text evidence only"
        return result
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
    load(atlas, items, countries, release, lookup)
    extend(atlas, items, countries, lookup)


def extend(atlas, items, countries, lookup):
    for packet, digest in PACKETS.items():
        if hashlib.sha256((packet.HERE / "SHA256SUMS").read_bytes()).hexdigest() != digest:
            raise ValueError(f"Review changed packet {packet.HERE.name}")
        follow.files(packet.HERE, [path.stem for path in packet.HERE.glob("*.csv")])
    amend(items, atlas)
    load(atlas, items, countries, follow, lookup)
    # Observations and regional labels in this packet have no display permission.
    load(atlas, items, countries, four, None)


def amend(items, atlas):
    """Replace evidence by source ID while retaining the registry identity and position."""
    sources = follow.index(follow.read("sources"), "sourceUrl")
    by_id = {p["asia"]["id"]: p for p in (f["properties"] for f in items) if "asia" in p}
    for row in follow.read("updates"):
        if not row["id"].startswith(f"asia-east-{atlas}-"):
            continue
        props = by_id[row["id"]]
        old = props["asia"]
        new = evidence(row, sources, None)
        if not {c["sourceUrl"] for c in old["citations"]} <= {c["sourceUrl"] for c in new["citations"]}:
            raise ValueError(f"Lost citation for {row['id']}")
        if "display" in old:
            if geo.key(old) != geo.key(new):
                raise ValueError(f"Moved evidence for {row['id']}")
            del new["unmapped"]
            new["display"] = old["display"]
        props["asia"] = new
        if props.get("recordId", props.get("id")) != row["id"]:
            continue  # Existing external record retains its own fields.
        props.update(language=row["language"], precision=row["precision"])
        if row["name"] != props["foodName"]:
            props["localName"] = row["name"]
        if atlas == "bread":
            props["uncertainty"] = row["uncertainty"]
        else:
            props.update(aliases=new["aliases"], context=row["description"] + " " + row["uncertainty"])
            if geo.key(old) != geo.key(new):
                props["place"] = row["region"]


def load(atlas, items, countries, packet, lookup):
    sources = release.index(release.read("sources", packet.HERE), "sourceUrl")
    placements = {}
    if packet is release:
        enhancements = release.index(release.read("enhancements"), "id")
    elif packet is follow:
        enhancements = follow.index(follow.read("attachments"))
        placements = follow.index(follow.read("placements"))
    else:
        enhancements = {}
    existing = release.index(items, "id")
    known = {item["properties"]["foodId"] for item in items}
    bread = atlas == "bread"
    for r in release.read(atlas, packet.HERE):
        key, food = r["id"], r["foodId"]
        country = countries[r["country"]]
        code = country["iso3"] if bread else r["country"]
        permitted = packet is release or (packet is follow and key in placements)
        ev = evidence(r, sources, lookup if permitted else None)
        if key in placements and ev.get("display", {}).get("placeId") != placements[key]["placeId"]:
            raise ValueError(f"Unapproved placement for {key}")
        if packet is follow and r["rights"] == "cn-notice":
            ev["placeRole"] = "reporting_jurisdiction"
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
        reuse = (key, code) in {("asia-east-bread-taftan", "PAK"), ("asia-east-fermentation-chhurpi", "IN")}
        if (food in known) != reuse:
            raise ValueError(f"Reconcile new regional overlap for {key}")
        known.add(food)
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
