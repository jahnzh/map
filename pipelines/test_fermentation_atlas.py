"""Run python3 -m unittest pipelines.test_fermentation_atlas from the repository root."""
import json
import re
import unittest
from collections import Counter
from datetime import date

from pipelines import build_fermentation_atlas as atlas


class FermentationAtlas(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = json.loads(atlas.OUT.read_text(encoding='utf-8'))
        cls.features = cls.snapshot['features']
        cls.rows = [f['properties'] for f in cls.features]

    def test_snapshot_replays(self):
        self.assertEqual(self.snapshot['type'], 'FeatureCollection')
        self.assertEqual(list(atlas.records()), self.features)
        self.assertLess(atlas.OUT.stat().st_size, 3_000_000)
        self.assertEqual(len(self.rows), 100)
        self.assertEqual(len(set(p['place'] for p in self.rows)), 82)

    def test_identifiers_and_variants(self):
        self.assertEqual(len({f['id'] for f in self.features}), len(self.features))
        names = {}
        for f, p in zip(self.features, self.rows):
            self.assertEqual(f['id'], p['recordId'])
            self.assertNotEqual(f['id'], p['foodId'])
            self.assertEqual(p['kind'], 'tradition')
            self.assertEqual(names.setdefault(p['foodId'], p['foodName']), p['foodName'])
        self.assertEqual(len(names), 91)
        for name in ['Injera', 'Sourdough', 'Rye sourdough', 'Kimchi', 'Tempeh', 'Kefir', 'Yogurt', 'Miso']:
            self.assertEqual(names[name.lower().replace(' ', '-')], name)
        self.assertEqual(sum(p['foodId'] == 'rye-sourdough' for p in self.rows), 3)

    def test_place_references_and_axes(self):
        places = list(atlas.rows('places'))
        self.assertEqual(len({r['article'] for r in places}), len(places))
        points = {}
        for f, p in zip(self.features, self.rows):
            self.assertEqual(f['geometry']['type'], 'Point')
            xy = f['geometry']['coordinates']
            self.assertEqual(points.setdefault(p['place'], xy), xy)
            self.assertIn(p['precision'], ('region', 'locality', 'country'))
        self.assertEqual(points['Java'], [110.0044, -7.4917])
        self.assertEqual(points['Ethiopia'], [39, 9])
        self.assertEqual(points['San Francisco'], [-122.4164, 37.7775])
        self.assertEqual(points['Máfil'], [-72.95, -39.65])

    def test_citations_and_duration_coverage(self):
        self.assertEqual(Counter(p['timeGroup'] for p in self.rows)['Unknown'], 53)
        self.assertEqual(sum('producer' in p for p in self.rows), 5)
        for p in self.rows:
            self.assertIn(p['sourceUrl'], p['citation'])
            self.assertTrue(p['coordinateUrl'].startswith('https://en.wikipedia.org/wiki/'))
            self.assertEqual('duration' not in p, p['timeGroup'] == 'Unknown')
            self.assertEqual('extraLabel' in p, 'extraUrl' in p)
            self.assertTrue(date.fromisoformat(p['verified']))
            self.assertIn(p['substrate'], {'Milk', 'Grain', 'Beans', 'Plants', 'Seafood', 'Other'})
            for field in ('context', 'process', 'ingredients', 'localName'):
                self.assertTrue(p[field].strip())
            for key, value in p.items():
                if key.endswith('Url'):
                    self.assertTrue(re.fullmatch(r'https://[^\s]+', value))

    def test_mafil_spanish_name_and_place_have_distinct_sources(self):
        row = next(p for p in self.rows if p['recordId'] == 'chicha-mafil')
        self.assertEqual(row['localName'], 'Chicha de manzana')
        self.assertEqual(row['extraUrl'], 'https://es.wikipedia.org/wiki/Sidra')
        self.assertIn('Spanish Wikipedia', row['extraLabel'])
        self.assertEqual(row['sourceUrl'], 'https://en.wikipedia.org/wiki/Chicha')
        self.assertEqual(row['coordinateUrl'], 'https://en.wikipedia.org/wiki/M%C3%A1fil')

    def test_reported_units(self):
        self.assertEqual(atlas.time_group(''), 'Unknown')
        self.assertEqual(atlas.time_group('Batter · overnight'), 'Hours / overnight')
        self.assertEqual(atlas.time_group('Traditional · 1–5 days'), 'Days')
        self.assertEqual(atlas.time_group('Variable · days to months'), 'Mixed units')
        with self.assertRaises(ValueError):
            atlas.time_group('unclear')
