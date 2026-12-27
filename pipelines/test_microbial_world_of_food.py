"""Run python3 -m unittest pipelines.test_microbial_world_of_food."""
import json
import unittest

from pipelines import build_microbial_world_of_food as atlas


class FoodAtlas(unittest.TestCase):
    def setUp(self):
        self.records = list(atlas.features())
        self.index = {f["id"]: f for f in self.records}

    def test_snapshot(self):
        self.assertEqual(json.loads(atlas.OUT.read_text(encoding="utf-8")),
                         {"type": "FeatureCollection", "features": self.records})
        self.assertLess(atlas.OUT.stat().st_size, 3_000_000)
        self.assertEqual(len(self.index), 33)
        props = [f["properties"] for f in self.records]
        self.assertEqual(len({p["country"] for p in props}), 24)
        self.assertEqual(len({p["foodId"] for p in props}), 23)
        self.assertEqual(len({p["sourceUrl"] for p in props}), 20)
        self.assertEqual(sum(len(p["organisms"]) for p in props), 55)
        self.assertEqual(len({t["name"] for p in props for t in p["organisms"]}), 24)
        for p in props:
            self.assertRegex(p["sourceUrl"], r"^https://pmc-oa-opendata\.s3\.amazonaws\.com/PMC(\d+)\.1/PMC\1\.1\.pdf$")
            self.assertTrue(p["citation"] and p["locator"])
            for t in p["organisms"]:
                if "alias" in t:
                    self.assertIn(t["aliasUrl"], {r["sourceUrl"] for r in props})

    def test_label_coordinates_and_scope(self):
        for key, xy, kind in [
            ("kimchi-home", [128.13, 36.385], "Sample"),
            ("aceh", [101.893, -0.954], "Archive"),
            ("whole-rye", [11.077, 44.732], "Starter"),
            ("jora", [-78.188, -1.259], "Review"),
        ]:
            self.assertEqual(self.index[key]["geometry"]["coordinates"], xy)
            self.assertEqual(self.index[key]["properties"]["kind"], kind)
        self.assertEqual(self.index["aceh"]["geometry"], self.index["malang"]["geometry"])

    def test_shared_foods_and_bookmarks(self):
        foods = {f["properties"]["foodId"]: f["properties"]["foodName"] for f in self.records}
        for food in ["injera", "sourdough", "rye-sourdough", "kimchi", "tempeh", "kefir", "yogurt", "miso"]:
            self.assertEqual(foods[food], food.replace("-", " ").capitalize())
        for key in ("wolaita", "kimchi-home", "malang", "black-tea", "kantong"):
            self.assertIn(key, self.index)
