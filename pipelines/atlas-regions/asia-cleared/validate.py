"""Validate the 2026-12-29 release offline. Page URLs and licenses are in sources.csv."""
import argparse
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
HEADER = ("id foodId kind parentId name language aliases country region locality precision "
          "lat lon placeSource category description attributes sourceTitle sourceUrl rights "
          "verifiedOn uncertainty").split()
KEY = ("country", "region", "locality", "precision")
# Accept either complete reviewed pair. Do not mix editions.
GEO = {
    "matches": "4207da0fffc2770b1a55c5df2ae58c4522b72be01e81c07ab3d96c392a60fbb0",
    "places": "ac7b37e253fa6e902f404ea010c17142970155a638f699c4d1654034773eace9",
}

GEO_WITH_SETTLEMENTS = {
    "matches": "15b37e3eade5486b799e0966d0d72f16066bc3aea89ad3ad70a376a4593a5022",
    "places": "2c2bc3e139ff2eb6322c665792c0c3483f6999d1644b07aa26996e22cbb6c60d",
}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read(name, root=HERE):
    with (root / (name + ".csv")).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream, strict=True))


def index(rows, key):
    result = {r[key]: r for r in rows}
    check(len(result) == len(rows), f"Duplicate {key}")
    return result


def scope(row):
    return tuple(row[k] for k in KEY)


def geography(root):
    actual = {name: hashlib.sha256((root / (name + ".csv")).read_bytes()).hexdigest() for name in GEO}
    check(actual in (GEO, GEO_WITH_SETTLEMENTS), "Unreviewed place-matches edition")
    matches = {scope(m): m["placeIds"].split("|") for m in read("matches", root)}
    places = index(read("places", root), "placeId")

    def resolve(row):
        ids = [i for i in matches.get(scope(row), []) if i]
        for key in ids:
            p = places[key]
            check(p["country"] == row["country"] and all(p[k] for k in (
                "displayLat", "displayLon", "displayPrecision", "type", "sourceUrl",
                "modified", "retrieved", "attribution")), key)
        return bool(ids)
    return resolve


def validate(root=None, report=True):
    resolve = geography(root) if root else None
    sources = index(read("sources"), "sourceUrl")
    targets = index(read("enhancements"), "id")
    check(len({t["targetRecordId"] for t in targets.values()}) == len(targets), "Duplicate target")
    cited, joined, foods = set(), set(), []
    check(Counter(s["rights"] for s in sources.values()) == {"wiki": 143, "maff": 74}, "Ledger")
    for url, s in sources.items():
        host = urlsplit(url).netloc
        check(url.startswith("https://") and s["articleUrl"].startswith(f"https://{host}/")
              and all(s[k] for k in ("credit", "title", "changes", "license", "licenseUrl")), url)
        if s["rights"] == "wiki":
            check(host.endswith(".wikipedia.org") and s["revision"].isdigit()
                  and s["revisionUrl"] == f"https://{host}/wiki/Special:PermanentLink/{s['revision']}"
                  and s["licenseUrl"] == "https://creativecommons.org/licenses/by-sa/4.0/", url)
        else:
            check(host == "www.maff.go.jp" and not (s["revision"] or s["revisionUrl"])
                  and s["license"] == "PDL 1.0", url)

    for atlas, total, wiki, enhancements, points in (
        ("bread", 127, 112, 15, 81), ("fermentation", 117, 61, 34, 80)
    ):
        rows = read(atlas)
        check(len(rows) == total and list(rows[0]) == HEADER, atlas)
        foods.append(index(rows, "foodId"))
        matched = enhanced = 0
        for r in rows:
            rid = r["id"]
            check(rid == f"asia-east-{atlas}-{r['foodId']}", rid)
            check(not r["lat"] and not r["lon"] and len(r["country"]) == 2, rid)
            level = "locality" if r["locality"] else "region" if r["region"] else "country"
            check(level == r["precision"], rid)
            if r["foodId"] == "putian-guangbing":
                check(scope(r) == ("CN", "莆田地区", "", "region"), rid)
            if resolve and resolve(r):
                check(level != "country" and r["foodId"] != "putian-guangbing", rid)
                matched += 1
            if rid in targets:
                joined.add(rid)
                enhanced += 1
            aliases = json.loads(r["aliases"])
            attrs = json.loads(r["attributes"])
            check(isinstance(aliases, list) and all(isinstance(a, str) for a in aliases), rid)
            check(r["name"] and r["language"] and attrs["locator"], rid)
            if r["language"] == "en":
                check("Local name unknown" in r["uncertainty"], rid)
            refs = {r["sourceUrl"], r["placeSource"]}
            refs.update(v for k, v in attrs.items() if k.endswith("Source"))
            cited.update(refs)
            check(all(sources[u]["rights"] == r["rights"] for u in refs), rid)
            check(r["sourceTitle"].endswith(sources[r["sourceUrl"]]["title"]), rid)
        check(sum(r["rights"] == "wiki" for r in rows) == wiki and enhanced == enhancements, atlas)
        check(not resolve or matched == points, atlas)
        if report:
            print(atlas, total, "enhancements", enhanced, "new", total - enhanced,
                  "text only", total - matched, "display matches", matched)

    check(joined == targets.keys() and cited == sources.keys(), "Unreferenced target or source")
    bread, ferm = foods
    shared = bread.keys() & ferm.keys()
    check(shared == {"amboli", "baursak", "sake-manju"}, "Shared identities")
    for key in shared:
        check(scope(bread[key]) == scope(ferm[key]), key)
    check("puto" in ferm and "puto" not in bread and "palappam" not in bread
          and bread["chakuli-pitha"]["region"] == "Odisha", "Cross-links")
    # Freeze reviewed content including the exact allowlist, scope and attachment decisions.
    for line in (HERE / "SHA256SUMS").read_text().splitlines():
        digest, name = line.split()
        check(hashlib.sha256((HERE / name).read_bytes()).hexdigest() == digest, name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--places", type=Path, help="Optional reviewed place-matches directory")
    validate(parser.parse_args().places)
