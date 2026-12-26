"""Run python3 -m unittest pipelines.test_a_thousand_lighthouses from the repo root."""

import json
import unittest
from unittest.mock import patch

from pipelines import build_a_thousand_lighthouses as lights


class Eligibility(unittest.TestCase):
    def test_supplemental_tags_are_fetched_and_excluded(self):
        for key, value, reason in [
            ("seamark:light:category", "air_obstruction", "unsupported category"),
            ("seamark:light:category", "floodlight", "unsupported category"),
            ("seamark:light:category", "rear;vertical", "multiple lamps"),
            ("seamark:light:multiple", "2", "multiple lamps"),
            ("seamark:light:multiple", "3", "multiple lamps"),
            ("seamark:light:1:sequence", "1+(9)", "indexed light"),
            ("seamark:light:17:sector_end", "180", "indexed light"),
            ("seamark:light:3:colour", "green", "indexed light"),
            ("abandoned:man_made", "lighthouse", "lifecycle or status"),
            ("disused:seamark:light:character", "Fl", "lifecycle or status"),
            ("seamark:landmark:status", "extinguished", "lifecycle or status"),
            ("seamark:light:exhibition", "fog", "emergency or conditional"),
            ("seamark:light:emergency:character", "Fl", "emergency or conditional"),
        ]:
            with self.subTest(key=key, value=value):
                self.assertTrue(lights.relevant(key))
                self.assertEqual(lights.exclusion({"character": "Fl", "colour": "white", key: value}), reason)

    def test_unnumbered_sector_is_kept(self):
        r = {"x": "fixture", "character": "Fl", "colour": "white", "sector_start": "350",
             "sector_end": "40", "seamark:light:category": "upper;leading", "construction": "1892"}
        self.assertIsNone(lights.exclusion(r))
        self.assertEqual(lights.properties(r)["sector_end"], "40")

    def test_snapshot_excludes_review_findings(self):
        data = json.loads((lights.OUT / (lights.SLUG + ".geojson")).read_text())
        urls = {f["properties"]["sourceUrl"] for f in data["features"]}
        for path in ("node/1181446126", "node/12149197204", "node/540065089", "node/9453866273",
                     "node/11535630681", "node/1208619444", "node/1418851946", "way/706928908",
                     "node/12480433191", "node/1038134988"):
            self.assertNotIn("https://www.openstreetmap.org/" + path, urls)

    def test_cache_mismatch_stops_before_writing(self):
        with patch.object(lights.Path, "read_bytes", return_value=b"changed"):
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                lights.build_lighthouses(cached=True)
