"""From repo root run python3 -m unittest pipelines.test_kaifeng_floods."""
import json
import unittest
from collections import Counter
from unittest.mock import patch

from pipelines import build_kaifeng_floods as archive


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        self.snapshot = json.loads(archive.OUTPUT.read_text(encoding="utf-8"))

    def test_years_are_signed_and_distinct(self):
        years = self.snapshot["years"]
        self.assertEqual(len(years), 563)
        self.assertEqual(years, sorted(set(years)))
        self.assertEqual((years[0], years[-1]), (-602, 1982))
        self.assertEqual(years[13:16], [-14, 1, 11])
        self.assertEqual(years[371], 1642)
        self.assertEqual(years[546], 1931)
        self.assertTrue({0, 1938, 1947}.isdisjoint(years))

    def test_raw_ages_and_errors(self):
        rows = self.snapshot["sedimentary"]
        self.assertEqual(len(rows), 137)
        self.assertEqual(rows[0], dict(estimate=11400, uncertainty=400, unit="OSL years before 2015"))
        self.assertEqual(rows[100]["uncertainty"], 200)
        self.assertEqual(rows[112], dict(estimate=3550, uncertainty=40, unit="uncalibrated ¹⁴C years BP (1950)"))
        self.assertEqual(rows[-1]["estimate"], 5871)
        self.assertEqual(Counter(r["unit"].split()[0] for r in rows), {"OSL": 112, "uncalibrated": 25})
        for a, b in [(55, 93), (63, 66), (65, 67)]:
            self.assertEqual(rows[a - 1], rows[b - 1])

    def test_bad_cache_rejected(self):
        with patch.object(archive, "CACHE") as cache:
            cache.read_bytes.return_value = b"bad archive"
            with self.assertRaisesRegex(ValueError, "SHA"):
                archive.read_archive()

    @unittest.skipUnless(archive.CACHE.exists(), "run pipeline for raw round-trip")
    def test_raw_round_trip_and_invalid_fields(self):
        years, samples = archive.read_archive()
        self.assertEqual(self.snapshot, archive.transform(years, samples))
        for invalid in ("0", "-453", ""):
            with self.assertRaises(ValueError):
                archive.transform(years.replace("-602", invalid), samples)
        for old, new in [("OSL", "?"), ("Lab-002", "Lab-001"), ("400", "NaN"), ("intcal20", "")]:
            with self.assertRaises(ValueError):
                archive.transform(years, samples.replace(old, new, 1))
