"""Offline review of the regional inputs. No network or research checkout needed."""
from collections import Counter
import csv
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "asia-cleared"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(name, directory=HERE):
    with (directory / (name + ".csv")).open(encoding="utf8", newline="") as stream:
        return list(csv.DictReader(stream, strict=True))


def index(rows, key="id"):
    data = {r[key]: r for r in rows}
    require(len(data) == len(rows), f"Duplicate {key}")
    return data


def files(directory, names):
    sums = (directory / "SHA256SUMS").read_text().splitlines()
    expected = {line.split()[1]: line.split()[0] for line in sums}
    require(set(expected) == {name + ".csv" for name in names}, "Manifest coverage")
    for filename, digest in expected.items():
        require(sha256((directory / filename).read_bytes()).hexdigest() == digest, filename)


def citations(rows, directory=HERE):
    ledger = index(read("sources", directory), "sourceUrl")
    cited = set()
    for u, s in ledger.items():
        require(all(s[k] for k in ("title", "credit", "license", "changes", "verifiedOn")), u)
        require(all(s[k].startswith("https://") for k in ("articleUrl", "sourceUrl", "licenseUrl")), u)
        if s["rights"] == "wiki":
            host = urlsplit(u).netloc
            require(host.endswith(".wikipedia.org") and s["revision"].isdigit()
                    and urlsplit(s["articleUrl"]).netloc == host
                    and s["revisionUrl"] == f"https://{host}/wiki/Special:PermanentLink/{s['revision']}"
                    and s["license"] == "CC BY-SA 4.0", u)
        if s["rights"] == "cc-by":
            require("10.3389/" in s["credit"] and s["license"] == "CC BY 4.0", u)
    for r in rows:
        key = r["id"]
        require(not r["lat"] and not r["lon"] and len(r["country"]) == 2, key)
        scope = "locality" if r["locality"] else "region" if r["region"] else "country"
        require(scope == r["precision"], key)
        attrs = json.loads(r["attributes"])
        require(attrs["locator"] and isinstance(json.loads(r["aliases"]), list), key)
        require(ledger[r["sourceUrl"]]["rights"] == r["rights"], key)
        refs = {r["sourceUrl"], r["placeSource"]}
        refs.update(v for k, v in attrs.items() if k.endswith("Source"))
        require(refs <= ledger.keys(), key)
        cited.update(refs)
    require(cited == ledger.keys(), "Unused credits")
    return Counter(s["rights"] for s in ledger.values())


def validate():
    files(HERE, ["bread", "fermentation", "updates", "actions", "attachments", "sources", "placements"])
    baseline = index(read("bread", BASE) + read("fermentation", BASE))
    bread, ferm, updates = read("bread"), read("fermentation"), read("updates")
    combined = index(bread + ferm + updates)
    actions = index(read("actions"))
    targets = index(read("attachments"))
    require(actions.keys() == combined.keys(), "Missing action")
    require(Counter(r["action"] for r in actions.values()) == {
        "add": 20, "restore": 12, "replace": 1, "attach": 2, "update": 23}, "Actions")
    require([len(bread), len(ferm), len(updates)] == [12, 23, 23], "Totals")
    require({k: r["targetRecordId"] for k, r in targets.items()} == {
        "asia-east-fermentation-chang": "chhaang-cn",
        "asia-east-fermentation-mishti-doi": "misti-dahi-bd"}, "Attachments")
    placements = index(read("placements"))
    require(len({p["placeId"] for p in placements.values()}) == 25, "Distinct place IDs")
    require(Counter(k.split("-")[2] for k in placements) == {"bread": 10, "fermentation": 20},
            "Representative areas")
    require(all(actions[k]["action"] in {"restore", "add"} for k in placements), "Placement scope")
    for key, r in combined.items():
        a = actions[key]
        require((key in baseline) == (a["action"] == "update"), key)
        require((key in targets) == (a["action"] == "attach"), key)
        if key in targets:
            require(targets[key]["targetRecordId"] == targets[key]["canonicalFoodId"]
                    + "-" + r["country"].lower(), key)
        if a["areaOnly"] == "1":
            require(r["precision"] == "region" and not r["locality"] and r["country"] == "CN", key)
        if a["nameChange"] == "1" and key in baseline:
            original = baseline[key]
            require({original["name"], *json.loads(original["aliases"])}
                    <= {r["name"], *json.loads(r["aliases"])}, key)
        if a["municipalEvidence"] == "1":
            require("heritageSource" in json.loads(r["attributes"]), key)
        if r["foodId"] in {"chonggak-kimchi", "kkakdugi"}:
            require(r["region"] == "서울·경기" and r["precision"] == "region", key)
    for flag, count in (("areaOnly", 12), ("nameChange", 16), ("municipalEvidence", 9)):
        require(sum(int(a[flag]) for a in actions.values()) == count, flag)
    require(combined["asia-east-fermentation-uruka-oita"]["region"] == "三隈川、大野川流域", "Oita")
    print("Bread +12, Fermentation +21, 2 attachments, 23 updates", citations(combined.values()))


if __name__ == "__main__":
    validate()
