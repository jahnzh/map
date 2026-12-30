import unittest
from collections import Counter

from lookup import Lookup, key, read_csv


class ItalianGeography(unittest.TestCase):
    def test_isolated_matches(self):
        db = Lookup('italy')
        prior = Lookup('bread94', 'northern')
        combined = Lookup('bread94', 'northern', 'italy')
        rows = read_csv('italy/matches.csv')
        self.assertEqual(len(rows), 19)
        self.assertEqual(len(set(map(key, rows))), 19)
        self.assertTrue(set(map(key, rows)).isdisjoint(prior.matches))
        units = {r['placeId']: r for r in read_csv('italy/containment.csv')}
        seen = set()
        counts = Counter()
        for row in rows:
            with self.subTest(scope=key(row)):
                places, reason = db.resolve(row)
                self.assertEqual((places, reason), combined.resolve(row))
                counts[row['precision'], bool(places)] += 1
                if not places:
                    self.assertTrue(reason)
                    self.assertFalse(row['basis'])
                    continue
                point, = places
                self.assertTrue(row['basis'] and not reason)
                self.assertEqual(point['country'], 'IT')
                self.assertTrue(point['adminCodes'].startswith('IT.'))
                self.assertIn('GeoNames CC BY 4.0', point['attribution'])
                self.assertEqual(point['sourceUrl'], 'https://www.geonames.org/' +
                                 point['placeId'].split(':')[1] + '/')
                self.assertTrue(all(units[point['placeId']].values()))
                expected = 'representative-area' if row['precision'] == 'region' else 'representative-settlement'
                self.assertEqual(point['displayPrecision'], expected)
                seen.add(point['placeId'])
        self.assertEqual(counts, {('region', True): 4, ('region', False): 7,
                                  ('locality', True): 7, ('locality', False): 1})
        self.assertEqual(seen, set(units))
        self.assertEqual(seen, set(combined.places) - set(prior.places))

    def test_historical_and_local_scope(self):
        db = Lookup('italy')
        for region in ('cucina napoletana', 'Lazio, cucina romana',
                       'Palermitano', 'Agrigentino', 'province di Modena e Reggio Emilia'):
            self.assertTrue(db.matches['IT', region, '', 'region']['reason'])
        for region in ('', 'Casola'):
            self.assertFalse(db.resolve(dict(country='IT', region=region, locality='Regnano',
                                             precision='locality'))[0])
        for name, expected in [('Hône', '6534906'), ('Troina', '2522849'), ('Felonica', '6535242'),
                               ('Trieste', '3165185'), ('Issogne', '3175403')]:
            self.assertEqual(db.matches['IT', '', name, 'locality']['placeIds'], 'geonames:' + expected)
        for region, kind in [('Liguria', 'ADM1'), ('provincia di Padova', 'ADM2'),
                             ('Colli Euganei', 'HLLS'), ('Ogliastra', 'AREA')]:
            self.assertEqual(db.places[db.matches['IT', region, '', 'region']['placeIds']]['type'], kind)
