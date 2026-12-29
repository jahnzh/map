"""Check the evidence export, exact geographic keys and preservation of prior associations."""
import json
import unittest
from collections import Counter

from pipelines import build_fermentation_atlas as atlas

release = atlas.nondairy


class NonDairyRelease(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.features = {f['id']: f for f in json.loads(atlas.OUT.read_bytes())['features']}
        cls.rows, actions, credits, cls.terms = release.inputs.load_inputs()
        cls.actions = release.inputs.keyed(actions)
        cls.credits = release.inputs.keyed(credits)
        cls.index = release.inputs.keyed(cls.rows)

    def test_export(self):
        export = json.loads(atlas.OUT.with_name('fermentation-atlas-nondairy.json').read_bytes())
        self.assertEqual([r['recordId'] for r in export], list(self.index))
        for item in export:
            row = self.index[item['recordId']]
            p = self.features[row['id']]['properties']
            ev = item['evidence']
            self.assertEqual(item['foodId'], row['foodId'])
            self.assertEqual(ev, p['nondairy'])
            for k, v in self.actions[row['id']].items():
                self.assertEqual(ev[k], v)
            for k, v in self.credits[row['rights']].items():
                self.assertEqual(ev['citations'][0][k], v)
            self.assertEqual(ev['locator'], json.loads(row['attributes'])['locator'])
            expected = [t for t in self.terms if t['id'] == row['id'] or
                        (t['scope'] == 'article' and t['foodId'] == row['foodId'])]
            self.assertEqual(ev['terms'], expected)
            self.assertEqual(p.get('aliases', []), [])

    def test_joins(self):
        geo = release.geo
        db = geo.Lookup()
        reviewed = {geo.key(s): s for s in geo.read_csv('settlement_evidence.csv')}
        pins = Counter()
        unresolved = set()
        for r in self.rows:
            feature = self.features[r['id']]
            p = feature['properties']
            ev = p['nondairy']
            self.assertEqual(geo.key(r), geo.key(ev))
            points, reason = db.resolve(r)
            if ev['placement'] == 'settlement-review':
                self.assertEqual(ev['settlement'], reviewed.pop(geo.key(r)))
                self.assertEqual(ev['publication']['publication'], r['placeSource'])
                if not points:
                    unresolved.add(r['locality'])
                    self.assertEqual(ev['unmapped'], reason)
            else:
                self.assertNotIn('settlement', ev)
                self.assertFalse(points)
            if points:
                point, = points
                pins[r['country']] += 1
                self.assertEqual(feature['geometry']['coordinates'],
                                 [float(point[k]) for k in ('displayLon', 'displayLat')])
                self.assertEqual(ev['display']['placeId'], point['placeId'])
                self.assertEqual(p['coordinateCredit'], point['attribution'])
                self.assertEqual(p['coordinateUrl'], point['sourceUrl'])
                self.assertEqual(ev['scope'], {'MX': 'Producer interview location',
                    'NG': 'Village production documented in a study',
                    'AR': 'Non-commercial production studied in town'}[r['country']])
            else:
                self.assertIsNone(feature['geometry'])
                self.assertNotIn('coordinateUrl', p)
                self.assertNotIn('display', ev)
        self.assertFalse(reviewed)
        self.assertEqual(pins, {'MX': 6, 'NG': 2, 'AR': 2})
        self.assertEqual(unresolved, {'Quiotepec', 'Joga', 'Jaguapiru'})

    def test_retained_records_and_food_ids(self):
        old = [v['properties'] for k, v in self.features.items() if k not in self.index]
        known = {r['foodId'] for r in old}
        ids = {r['foodId'] for r in self.rows}
        self.assertEqual((len(ids), len(ids - known)), (38, 16))
        targets = {a['referenceId'] for a in self.actions.values() if a['action'] == 'enrich'}
        self.assertEqual(Counter(self.features[k]['properties']['precision'] for k in targets),
                         {'country': 17, 'region': 1})
        self.assertIn('iru-west-africa', targets)
        for key in targets:
            self.assertIsNotNone(self.features[key]['geometry'])
            self.assertNotIn('nondairy', self.features[key]['properties'])
