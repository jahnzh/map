"""Integration checks for the pinned regional delta and both public snapshots."""
import json
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

from pipelines import asia_release as batch, build_bread_atlas, build_fermentation_atlas


class AsiaRelease(unittest.TestCase):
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
                path = Path(__file__).resolve().parents[1] / "public/data" / (atlas + "-atlas.geojson")
                items = json.loads(path.read_text(encoding="utf8"))["features"]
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
