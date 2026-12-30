"""Reconcile text-only Maghreb rows, independent licence layers and earlier records."""
from collections import Counter
import json
import unittest
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class Maghreb(unittest.TestCase):
    @patch.object(atlas.west_africa, 'apply', lambda *_: None)
    def test_scope(self):
        self.assertNotIn('parts', json.loads(atlas.OUT.read_bytes()))
        self.assertLessEqual(atlas.OUT.stat().st_size, atlas.ROOT_MAX_BYTES)
        with patch.object(atlas.maghreb, 'apply'):
            before = atlas.records()
        rows = atlas.records()
        additions = rows[len(before):]
        self.assertEqual(len(additions), 46)
        self.assertTrue(all(f['geometry'] is None for f in additions))
        self.assertEqual(Counter(f['properties']['precision'] for f in additions), {'country': 35, 'region': 11})
        for f in rows[:len(before)]:
            f['properties'].pop('maghrebNotes', None)
        self.assertEqual(rows[:len(before)], before)
        associations = [f['properties'] for f in rows if not f['properties'].get('designation')
                        and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        africa = [p for p in associations if p['continent'] == 'Africa']
        region = [p for p in africa if p['country'] in {'MA', 'DZ', 'LY', 'MR', 'TN'}]
        for group, count, distinct in [(associations, 1611, 1389), (africa, 243, 187), (region, 52, 33)]:
            self.assertEqual((len(group), len({p['foodId'] for p in group})), (count, distinct))
        for group, count, distinct in [(associations, 147, 122), (africa, 48, 38), (region, 15, 11)]:
            cereals = [p['foodId'] for p in group if p['category'] == 'Cereals']
            self.assertEqual((len(cereals), len(set(cereals))), (count, distinct))
        self.assertEqual(Counter(p['country'] for p in region), dict(DZ=22, MA=13, TN=11, LY=5, MR=1))
        self.assertEqual(Counter(p['category'] for p in region),
                         {'Cereals': 15, 'Dairy': 22, 'Cheese': 9, 'Meat': 3, 'Vegetables & plants': 2, 'Beverages': 1})

    def test_downloads(self):
        rows = atlas.records()
        ledger = {r['key']: r for r in atlas.maghreb.read('sources')}
        self.assertEqual(len(ledger), 35)
        uses = list(atlas.maghreb.evidence(rows))
        self.assertEqual(Counter(x['evidence']['action'] for x in uses),
                         dict(note=20, alias=63, family=5, tradition=21, variety=1, association=19))
        for edition, count, notes, aliases in [('by', 66, 11, 20), ('by-sa', 63, 9, 43)]:
            download = json.loads(atlas.OUT.with_name(f'fermentation-atlas-maghreb-{edition}.json').read_bytes())
            self.assertEqual(len(download), count)
            expected = {r['id'] for name in (edition, 'follow-' + edition) for r in atlas.maghreb.read(name)}
            self.assertEqual({r['evidence']['id'] for r in download}, expected)
            actions = Counter(r['evidence']['action'] for r in download)
            self.assertEqual((actions['note'], actions['alias']), (notes, aliases))
            for r in download:
                self.assertIn(r, uses)
                for c in r['evidence']['citations']:
                    self.assertEqual(c['licenseUrl'], f'https://creativecommons.org/licenses/{edition}/4.0/')
                    self.assertEqual(c['credit'], ledger[c['key']]['credit'])
                    self.assertTrue(c['changes'] and c['locator'] and c['termsUrl'])
                    if edition == 'by-sa':
                        self.assertIn('oldid=' + c['revision'], c['revisionUrl'])
                        self.assertIn('action=history', c['history'])
        self.assertEqual(set(atlas.maghreb.compact(rows)), set(ledger))
