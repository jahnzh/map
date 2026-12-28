"""Offline data checks. Run python pipelines/kaifeng-maps/test_maps.py."""
import base64
import json
import struct
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_kaifeng_maps import OUT, historical  # noqa: E402

atlas = json.loads(OUT.read_bytes())


class MapEvidence(unittest.TestCase):
    def test_period_channels(self):
        routes = atlas["routes"]
        self.assertEqual(historical(), routes)
        self.assertEqual(routes["west"][-1], routes["old"][0])
        self.assertEqual(routes["old"][0], routes["north"][0])
        self.assertIn(routes["jialu"][0], routes["west"])
        self.assertLess(routes["old"][-1][1], 34)
        self.assertGreater(routes["north"][-1][1], 37)
        self.assertLess(routes["jialu"][-1][1], 33)

    def test_named_stops(self):
        # Coarse envelopes detect transpositions, rerouting or a bad graticule.
        stops = atlas["routes"]["canal"]
        for i, name, x, y in [(2, "Yangzhou", 119.4, 32.4), (24, "Xuzhou", 117.2, 34.3),
                              (26, "Jining", 116.6, 35.4), (40, "Linqing", 115.7, 36.8),
                              (-1, "Tongzhou", 116.7, 39.9)]:
            with self.subTest(name=name):
                self.assertAlmostEqual(stops[i][0], x, delta=.25)
                self.assertAlmostEqual(stops[i][1], y, delta=.25)

    def test_main_stems(self):
        self.assertEqual(sum(map(len, atlas["yellow"])), 1944)
        self.assertEqual(sum(map(len, atlas["yangtze"])), 1956)
        self.assertEqual(atlas["yangtze"][-1][-1], [121.8582, 31.4149])
        self.assertEqual(atlas["yellow"][5][-1], [119.2348, 37.7771])
        self.assertEqual(len(atlas["tributaries"]), 2)

    def test_landsat(self):
        res = atlas["reservoir"]
        raw = base64.b64decode(res["masks"])
        flags = [b >> k & 3 for b in raw for k in (0, 2, 4, 6)]
        self.assertEqual(len(flags), 500*300)
        self.assertEqual([flags.count(i) for i in range(4)], [138849, 533, 5503, 5115])
        self.assertEqual([sum(1 for f in flags if f & k) for k in [1, 2]], res["counts"])
        self.assertEqual(flags[130*500+100], 3)
        self.assertEqual(flags[186*500+291], 3)

    def test_grids(self):
        for name in ("world", "asia", "plain", "reservoir"):
            r = atlas[name]
            values = struct.unpack(f"<{r['w']*r['h']}h", base64.b64decode(r["data"]))
            self.assertGreater(min(values), -11000)
            self.assertLess(max(values), 9000)
            self.assertGreater(max(values), 1000)
        self.assertLess(OUT.stat().st_size, 3_000_000)


if __name__ == "__main__":
    unittest.main()
