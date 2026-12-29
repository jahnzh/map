from collections import Counter
import unittest

from lookup import Lookup, read_csv


class TestNorthern(unittest.TestCase):
    def test_northern(self):
        db = Lookup('northern')
        combined = Lookup('bread94', 'northern')
        rows = read_csv('northern/decisions.csv')
        self.assertEqual(len(rows), 44)
        self.assertEqual(len({row['id'] for row in rows}), len(rows))
        counts = Counter()
        points = set()
        for row in rows:
            with self.subTest(row=row['id']):
                records, reason = db.resolve(row)
                self.assertEqual(combined.resolve(row), (records, reason))
                self.assertTrue(row['decision'])
                counts[row['precision'], bool(records)] += 1
                if reason:
                    self.assertEqual(reason, row['decision'])
                    self.assertFalse(row['placeId'] or row['file'] or row['containingUnit'])
                    continue
                p, = records
                self.assertEqual(row['placeId'], p['placeId'])
                self.assertEqual(row['country'], p['country'])
                self.assertTrue(row['file'] and row['containingUnit'])
                self.assertTrue(p['sourceUrl'] and p['attribution'])
                if row['precision'] == 'region':
                    self.assertEqual(p['displayPrecision'], 'representative-area')
                points.add(p['placeId'])
        self.assertEqual(counts, {('country', False): 4, ('locality', True): 10,
                                  ('region', False): 9, ('region', True): 21})
        self.assertEqual(len(points), 27)

    def test_precision_and_enrichments(self):
        rows = {r['id'].removeprefix('europe-west-bread-'): r
                for r in read_csv('northern/decisions.csv')}
        for slug in ('no-kling', 'ch-basler-brot', 'de-passauer-rosensemmel'):
            self.assertFalse(rows[slug]['placeId'])
        for slug, region in [('at-wachauer-laberl', 'Wachau'), ('it-crostolo-di-urbania', 'Montefeltro')]:
            self.assertEqual(rows[slug]['region'], region)
            self.assertEqual(rows[slug]['locality'], '')
            self.assertEqual(rows[slug]['precision'], 'region')
        self.assertEqual(rows['no-kling']['region'], 'Buskerud')
        self.assertEqual(rows['de-pfennigmuggerl']['placeId'], 'geonames:6559171')
        self.assertEqual(rows['ch-fastenwahe']['placeId'], rows['ch-schlumbergerli']['placeId'])
