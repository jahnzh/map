"""Reconcile text-only Maghreb rows, independent licence layers and earlier records."""
from collections import Counter
import json
import unittest
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class Maghreb(unittest.TestCase):
    def test_scope(self):
        with patch.object(atlas.maghreb, 'apply'):
            before = atlas.records()
        rows = atlas.records()
        additions = rows[len(before):]
        self.assertEqual(len(additions), 38)
        self.assertTrue(all(f['geometry'] is None for f in additions))
        self.assertEqual(Counter(f['properties']['precision'] for f in additions), {'country': 30, 'region': 8})
        for f in rows[:len(before)]:
            f['properties'].pop('maghrebNotes', None)
        self.assertEqual(rows[:len(before)], before)
        associations = [f['properties'] for f in rows if not f['properties'].get('designation')
                        and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        africa = [p for p in associations if p['continent'] == 'Africa']
        region = [p for p in africa if p['country'] in {'MA', 'DZ', 'LY', 'MR', 'TN'}]
        for group, count, distinct in [(associations, 1603, 1384), (africa, 235, 182), (region, 44, 28)]:
            self.assertEqual((len(group), len({p['foodId'] for p in group})), (count, distinct))
        self.assertEqual(Counter(p['country'] for p in region), dict(DZ=17, MA=12, TN=10, LY=4, MR=1))
        self.assertEqual(Counter(p['category'] for p in region),
                         {'Cereals': 7, 'Dairy': 22, 'Cheese': 9, 'Meat': 3, 'Vegetables & plants': 2, 'Beverages': 1})

    def test_downloads(self):
        rows = atlas.records()
        ledger = {r['key']: r for r in atlas.maghreb.read('sources')}
        self.assertEqual(len(ledger), 25)
        uses = list(atlas.maghreb.evidence(rows))
        self.assertEqual(Counter(x['evidence']['action'] for x in uses),
                         dict(note=12, alias=36, family=4, tradition=17, variety=1, association=16))
        for edition, count, notes, aliases in [('by', 46, 8, 8), ('by-sa', 40, 4, 28)]:
            download = json.loads(atlas.OUT.with_name(f'fermentation-atlas-maghreb-{edition}.json').read_bytes())
            self.assertEqual(len(download), count)
            self.assertEqual({r['evidence']['id'] for r in download}, {r['id'] for r in atlas.maghreb.read(edition)})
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
