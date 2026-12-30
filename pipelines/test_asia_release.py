"""Integration checks for the pinned regional delta and both public snapshots."""
import json
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

from pipelines import asia_release as batch, build_bread_atlas, build_fermentation_atlas


class AsiaRelease(unittest.TestCase):
    # The later Malaysian evidence references the Pekasam record added in this step.
    @patch.object(build_fermentation_atlas.west_africa, "apply", lambda *_: None)
    @patch.object(build_fermentation_atlas.maghreb, "apply", lambda *_: None)
    @patch.object(build_fermentation_atlas.central, "apply", lambda *_: None)
    @patch.object(build_fermentation_atlas.sea, "apply", lambda *_: None)
    def test_delta(self):
        ledger = batch.release.index(batch.release.read("sources"), "sourceUrl")
        targets = batch.release.index(batch.release.read("enhancements"), "id")
        lookup = batch.geo.Lookup()
        for atlas, count, enriched, matches in [("bread", 127, 15, 81), ("fermentation", 117, 34, 80)]:
            with self.subTest(atlas=atlas):
                with patch.object(batch, "apply"):
                    base = (list(build_bread_atlas.features()) if atlas == "bread"
                            else build_fermentation_atlas.records())
                before = batch.release.index(base, "id")
                with patch.object(batch, "extend"):
                    items = (list(build_bread_atlas.features()) if atlas == "bread"
                             else build_fermentation_atlas.records())
                after = batch.release.index(items, "id")
                self.assertEqual(len(after), len(before) + count - enriched)
                for key, feature in before.items():
                    self.assertEqual(after[key]["geometry"], feature["geometry"], key)
                    original = after[key]["properties"].copy()
                    original.pop("asia", None)
                    self.assertEqual(original, feature["properties"], key)

                inputs = batch.release.index(batch.release.read(atlas), "id")
                evidence = [f["properties"]["asia"] for f in items if "asia" in f["properties"]]
                self.assertCountEqual(inputs.keys(), [e["id"] for e in evidence])
                self.assertEqual(sum("display" in e for e in evidence), matches)
                self.assertEqual(sum(e["id"] in targets for e in evidence), enriched)
                foods = {f["properties"]["foodId"] for f in items}
                scopes = set()
                for e in evidence:
                    key = e["id"]
                    row = inputs[key]
                    rule = targets.get(key)
                    dest = after[rule["targetRecordId"] if rule else key]
                    props = dest["properties"]
                    self.assertEqual(e, props["asia"])
                    self.assertEqual(props["foodId"], rule["canonicalFoodId"] if rule else ("selroti" if key == "asia-east-bread-sel-roti" else row["foodId"]))
                    scope = props["foodId"], batch.geo.key(row)
                    self.assertNotIn(scope, scopes)
                    scopes.add(scope)
                    if row["parentId"]:
                        self.assertIn(row["parentId"], foods)
                        self.assertEqual(e["parentId"], row["parentId"])
                    attrs = json.loads(row["attributes"])
                    urls = {row["sourceUrl"], row["placeSource"]}
                    urls.update(v for k, v in attrs.items() if k.endswith("Source"))
                    self.assertCountEqual(urls, [c["sourceUrl"] for c in e["citations"]])
                    for c in e["citations"]:
                        self.assertEqual(ledger[c["sourceUrl"]], {k: v for k, v in c.items() if k != "roles"})
                    points, _ = lookup.resolve(row)
                    self.assertEqual(bool(points), "display" in e)
                    if points:
                        point, = points
                        name = point["placeId"].split(":")[0]
                        credit = {"wikidata": "Wikidata CC0", "geonames": "GeoNames CC BY 4.0"}[name]
                        self.assertTrue(e["display"]["attribution"].startswith(credit))
                        self.assertTrue(e["display"]["basis"])
                    if not rule:
                        self.assertEqual(props["precision"], row["precision"])
                        self.assertEqual(props.get("parentId", ""), row["parentId"])
                        if points:
                            xy = [float(point[k]) for k in ("displayLon", "displayLat")]
                            self.assertEqual(dest["geometry"]["coordinates"], xy)
                        else:
                            self.assertIsNone(dest["geometry"])
                            self.assertNotIn("coordinateUrl", props)
                self.assertEqual(Counter(e["country"] for e in evidence),
                                 Counter(r["country"] for r in inputs.values()))

    def test_extended_snapshots(self):
        approved = batch.follow.index(batch.follow.read("placements"))
        self.assertEqual(len(approved), 30)
        self.assertEqual(len({p["placeId"] for p in approved.values()}), 25)
        updates = batch.follow.index(batch.follow.read("updates"))
        targets = batch.follow.index(batch.follow.read("attachments") + batch.release.read("enhancements"))
        for atlas, first, second, mapped in [("bread", 12, 7, 10), ("fermentation", 21, 17, 20)]:
            with patch.object(batch, "extend"):
                baseline = (list(build_bread_atlas.features()) if atlas == "bread"
                            else build_fermentation_atlas.records())
            before = batch.follow.index(baseline)
            path = Path(__file__).resolve().parents[1] / "public/data" / (atlas + "-atlas.geojson")
            after = batch.follow.index(json.loads(path.read_text(encoding="utf8"))["features"])
            self.assertEqual(len(after) - len(before), first + second)
            for key, old in before.items():
                self.assertEqual(after[key]["geometry"], old["geometry"], key)
                props = after[key]["properties"]
                for field in ("foodId", "foodName", "country"):
                    self.assertEqual(props[field], old["properties"][field], key)
                if ev := old["properties"].get("asia"):
                    self.assertEqual(props["asia"]["id"], ev["id"])
                    self.assertEqual(props["asia"].get("display"), ev.get("display"))
                    if ev["id"] not in updates:
                        self.assertEqual(after[key], old)
            for packet, added, matches in [(batch.follow, first, mapped), (batch.four, second, 0)]:
                ledger = batch.follow.index(batch.release.read("sources", packet.HERE), "sourceUrl")
                rows = batch.release.read(atlas, packet.HERE)
                if packet is batch.follow:
                    rows += [r for k, r in updates.items() if k.startswith(f"asia-east-{atlas}-")]
                self.assertEqual(sum(r["id"] not in targets and r["id"] not in before for r in rows), added)
                self.assertEqual(sum(r["id"] in approved for r in rows), matches)
                for r in rows:
                    key = r["id"]
                    rule = targets.get(key, {})
                    feature = after[rule.get("targetRecordId", key)]
                    props = feature["properties"]
                    ev = props["asia"]
                    self.assertEqual((ev["id"], ev["name"], ev["language"]), (key, r["name"], r["language"]))
                    self.assertEqual(props["foodId"], rule.get("canonicalFoodId", r["foodId"]))
                    self.assertEqual(ev["parentId"], r["parentId"])
                    attrs = json.loads(r["attributes"])
                    roles = {"sourceUrl": r["sourceUrl"], "placeSource": r["placeSource"]}
                    roles.update((k, v) for k, v in attrs.items() if k.endswith("Source"))
                    self.assertEqual({role: c["sourceUrl"] for c in ev["citations"] for role in c["roles"]}, roles)
                    for c in ev["citations"]:
                        self.assertEqual({k: c[k] for k in ledger[c["sourceUrl"]]}, ledger[c["sourceUrl"]])
                        if packet is batch.four:
                            self.assertEqual(c["locator"], attrs["locators"][c["sourceUrl"]])
                            self.assertEqual(ev["placeRole"], attrs["placeRole"])
                    if key in approved:
                        point = ev["display"]
                        self.assertEqual(point["placeId"], approved[key]["placeId"])
                        self.assertEqual(point["displayPrecision"], "representative-area")
                        self.assertEqual(feature["geometry"]["coordinates"],
                                         [float(point[k]) for k in ("displayLon", "displayLat")])
                    elif key not in updates:
                        self.assertNotIn("display", ev)
                        if not rule:
                            self.assertIsNone(feature["geometry"], key)
                            self.assertNotIn("coordinateUrl", props)
            self.assertFalse(any(f["properties"]["foodId"] == "lugdi" for f in after.values()))
            if atlas == "fermentation":
                self.assertEqual(after["chhurpi-nepal"], before["chhurpi-nepal"])
                self.assertEqual(after["asia-east-fermentation-chhurpi"]["properties"]["foodId"], "chhurpi")

    def test_no_lookup_for_study_packet(self):
        rows = batch.release.read("fermentation", batch.four.HERE)
        lookup = batch.geo.Lookup()
        incidental = {r["foodId"]: pts[0]["placeId"] for r in rows if (pts := lookup.resolve(r)[0])}
        self.assertEqual(incidental, dict.fromkeys(["rguntshang", "chhurpi"], "geonames:12096464"))
        resolve = batch.geo.Lookup.resolve
        seen = set()

        def guard(lookup, row):
            if row["id"].startswith("asia-east-"):
                seen.add(row["id"])
            return resolve(lookup, row)

        with patch.object(batch.geo.Lookup, "resolve", guard):
            list(build_bread_atlas.features())
            build_fermentation_atlas.records()
        self.assertEqual(seen, {r["id"] for atlas in ("bread", "fermentation") for r in batch.release.read(atlas)}
                         | {r["id"] for r in batch.follow.read("placements")})

    def test_reviewed_citation_roles(self):
        rows = batch.follow.index(batch.follow.read("bread") + batch.follow.read("fermentation"), "foodId")
        for food, expected in [("masala-dosa", "Variations · Masala dosa"), ("rava-dosa", "Rava dosa · semolina")]:
            row = rows[food]
            attrs = json.loads(row["attributes"])
            self.assertEqual(attrs["locator"], expected)
            self.assertTrue(attrs["nameSource"].startswith("https://kn.wikipedia.org/"))
            self.assertTrue(row["sourceUrl"].startswith("https://en.wikipedia.org/"))
        ledger = batch.follow.index(batch.follow.read("sources"), "sourceUrl")
        for food, notice in [("baoning-cu", "Copyright © 2023 Liu, Ou, Shu"),
                             ("shanxi-lao-chencu", "Copyright © 2022 Xia, Zhang, Xiao")]:
            method = json.loads(rows[food]["attributes"])["methodSource"]
            self.assertIn(notice, ledger[method]["credit"])
        labels = {"兰陵县卞庄街道": "卞庄街道", "临沂市沂水县": "沂水县", "临沂市兰山区": "兰山区"}
        for row in rows.values():
            if row["region"] in labels:
                locator = json.loads(row["attributes"])["locator"]
                self.assertEqual(locator.split(" · ")[-1], labels[row["region"]])
        nang = batch.follow.index(batch.release.read("bread", batch.four.HERE), "foodId")["xinjiang-nang"]
        self.assertEqual(nang["description"], "The annex lists 馕 making in Xinjiang.")
        self.assertEqual(nang["parentId"], "naan")
        self.assertIn("relatedSource", json.loads(nang["attributes"]))
