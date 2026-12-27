import json
import unittest

import build_bread_atlas as atlas


class BreadAtlas(unittest.TestCase):
    def test_replay(self):
        self.assertEqual(json.loads(atlas.OUTPUT.read_text())["features"], list(atlas.features()))
        self.assertLess(atlas.OUTPUT.stat().st_size, 3_000_000)

    def test_geography(self):
        points = {f["id"]: f["geometry"]["coordinates"] for f in atlas.features()}
        self.assertEqual(points["injera-eth"], [38.698, 9.035])
        self.assertEqual(points["flatbrod-nor"], [10.748, 59.919])
        self.assertEqual(points["shokupan-jpn"], [139.749, 35.687])
        self.assertEqual(points["shoti-geo"], [44.789, 41.727])

    def test_evidence(self):
        rows = [f["properties"] for f in atlas.features()]
        # The ingredient list in the linked Simit article flags a missing citation.
        self.assertNotIn("leaven", next(r for r in rows if r["foodId"] == "simit"))
        self.assertEqual(len(rows), 53)
        self.assertEqual(len({r["foodId"] for r in rows}), 50)
        for shared in ("injera", "sourdough", "rye-sourdough"):
            self.assertEqual(sum(r["foodId"] == shared for r in rows), 2)
        self.assertEqual(sum("bakery" in r for r in rows), 3)
        self.assertEqual({r["foodId"]: r["hydration"] for r in rows if "hydration" in r},
                         {"baguette": 71.1, "focaccia": 71.1, "ciabatta": 80})
        for r in rows:
            self.assertIn(r["sourceUrl"], r["citation"])
            self.assertEqual("bakery" in r, "evidenceUrl" in r)
            self.assertEqual("hydration" in r, "recipeUrl" in r)
            self.assertIn("city", r["precision"])
