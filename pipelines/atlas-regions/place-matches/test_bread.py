from collections import Counter
import unittest

from bread_check import contains
from lookup import Lookup, key, read_csv


class TestBread(unittest.TestCase):
    def test_decisions(self):
        db = Lookup('bread94')
        rows = read_csv('bread_decisions.csv')
        files = {r['file'] for r in read_csv('bread_boundaries.csv')}
        self.assertEqual(len(rows), 94)
        self.assertEqual(len({r['id'] for r in rows}), 94)
        counts = Counter()
        points = set()
        for row in rows:
            with self.subTest(row=row['id']):
                records, reason = db.resolve(row)
                counts[row['id'].split('-')[0], row['precision'], bool(records)] += 1
                self.assertTrue(row['decision'])
                if reason:
                    self.assertEqual(reason, row['decision'])
                    self.assertFalse(row['placeId'] or row['file'] or row['containingUnit'])
                    continue
                point, = records
                self.assertEqual(point['placeId'], row['placeId'])
                self.assertEqual(row['decision'], db.matches[key(row)]['basis'])
                self.assertIn(row['file'], files)
                self.assertTrue(row['containingUnit'])
                self.assertTrue(point['sourceUrl'] and point['attribution'])
                precision = {'region': 'representative-area', 'locality': 'representative-settlement'}
                self.assertEqual(point['displayPrecision'], precision[row['precision']])
                points.add(point['placeId'])
        self.assertEqual(len(points), 41)
        self.assertEqual(counts, {
            ('next', 'country', False): 14, ('south', 'country', False): 22,
            ('next', 'region', False): 5, ('south', 'region', False): 8,
            ('next', 'region', True): 19, ('south', 'region', True): 15,
            ('next', 'locality', True): 5, ('south', 'locality', True): 6,
        })

    def test_opt_in(self):
        base = Lookup()
        extra = Lookup('bread94')
        self.assertEqual(len(extra.matches) - len(base.matches), 53)
        self.assertEqual(len(extra.places) - len(base.places), 41)
        self.assertEqual(set(extra.places) - set(base.places),
                         {r['placeId'] for r in read_csv('bread_decisions.csv') if r['placeId']})
        for k, m in base.matches.items():
            self.assertEqual(extra.matches[k], m)
        for key_name, value in base.places.items():
            self.assertEqual(extra.places[key_name], value)
        self.assertEqual(base.resolve(read_csv('bread_decisions.csv')[0])[1], 'Unreviewed key')

    def test_scope(self):
        rows = {r['id']: r for r in read_csv('bread_decisions.csv')}
        self.assertIn('festival', rows['south-co-arepa-de-huevo']['decision'])
        self.assertEqual(rows['next-chelsea-bun']['containingUnit'], 'Kensington and Chelsea')
        self.assertEqual(rows['south-mg-mokary']['containingUnit'], 'Diana')
        self.assertEqual(rows['south-dz-chouat']['containingUnit'], 'Boumerdès')
        self.assertNotEqual(rows['next-scali-bread']['placeId'], rows['next-parker-house-roll']['placeId'])
        for name in ('next-basler-brot', 'south-mx-pan-de-fiesta', 'south-dz-khobz-el-qoulla',
                     'next-boston-bun', 'next-kummelweck'):
            self.assertFalse(rows[name]['placeId'])

    def test_containment_excludes_holes(self):
        rings = [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]],
                 [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]]
        for kind, coordinates in [('Polygon', rings), ('MultiPolygon', [rings])]:
            geometry = dict(type=kind, coordinates=coordinates)
            self.assertTrue(contains(geometry, .5, .5))
            self.assertFalse(contains(geometry, 2, 2))
            self.assertFalse(contains(geometry, 5, 5))
