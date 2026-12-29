"""Offline checks for the unpinned China and India packet."""
from collections import Counter
import json
from pathlib import Path
import runpy

HERE = Path(__file__).resolve().parent
checks = runpy.run_path(str(HERE.parent / "asia-next" / "validate.py"))
require = checks["require"]
read = checks["read"]
index = checks["index"]


def validate():
    checks["files"](HERE, ["bread", "fermentation", "sources"])
    bread, ferm = [index(read(atlas, HERE), "foodId") for atlas in ("bread", "fermentation")]
    require((len(bread), len(ferm)) == (7, 17), "Atlas totals")
    require(bread.keys() & ferm.keys() == {"khambir", "bhatooru", "siddu"}, "Shared IDs")
    for key in bread.keys() & ferm.keys():
        for field in ("country", "region", "locality", "precision", "attributes", "name"):
            require(bread[key][field] == ferm[key][field], (key, field))
    rows = index([*bread.values(), *ferm.values()])
    require(checks["citations"](rows.values(), HERE) == {
        "wiki": 2, "commons": 1, "cc-by": 5, "cn-notice": 1}, "Credits")
    sources = index(read("sources", HERE), "sourceUrl")
    roles = Counter()
    for key, row in rows.items():
        food = row["foodId"]
        atlas = "bread" if row is bread.get(food) else "fermentation"
        require(key == f"asia-east-{atlas}-{food}", key)
        attrs = json.loads(row["attributes"])
        refs = {row["sourceUrl"], row["placeSource"]}
        refs.update(v for k, v in attrs.items() if k.endswith("Source"))
        require(set(attrs["locators"]) == refs and all(attrs["locators"].values()), key)
        require(attrs["locator"] == attrs["locators"][row["sourceUrl"]], key)
        role = attrs["placeRole"]
        roles[role] += 1
        if role == "reporting_jurisdiction":
            require((row["country"], row["language"], row["precision"]) == ("CN", "zh", "region"), key)
            require("extension annex" in attrs["locator"] and row["rights"] == "cn-notice", key)
        else:
            require((row["country"], row["language"], row["rights"]) == ("IN", "und", "cc-by"), key)
            require(row["precision"] == ("region" if role == "regional" else "locality"), key)
        if food == "siddu":
            require(row["name"] == "Siddu" and json.loads(row["aliases"]) == [], key)
            require(attrs["relatedScope"] == "Kullu" and attrs["relatedName"] == "सिड्डू", key)
            source = sources[attrs["nameSource"]]
            require(source["revisionUrl"] == "https://commons.wikimedia.org/w/index.php?oldid=1225079111"
                    and source["credit"] == "Rajani Gairshail and Wikimedia Commons contributors"
                    and source["license"] == "CC BY-SA 4.0", key)
    require(roles == {"reporting_jurisdiction": 8, "regional": 6, "household_presence": 5,
                      "market_presence": 1, "survey_observation": 4}, "Geography roles")
    require(ferm["chhurpi"]["region"] == "Ladakh" and ferm["chhurpi"]["country"] == "IN", "Chhurpi")
    require(ferm["pingnan-hongqu-huangjiu"]["name"] == "红粬黄酒", "Pingnan")
    require({r["foodId"]: r["parentId"] for r in rows.values() if r["parentId"]} == {
        "jinyun-shaobing": "shaobing", "xinjiang-nang": "naan",
        "pingnan-hongqu-huangjiu": "huangjiu"}, "Parent links")
    print("7 Bread + 17 Fermentation, 21 food IDs, 9 sources, no coordinates", roles)


if __name__ == "__main__":
    validate()
