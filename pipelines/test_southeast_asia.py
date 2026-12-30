"""Southeast Asian names, licence isolation and geographic scope."""
from collections import Counter
import json
import unittest
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class SoutheastAsia(unittest.TestCase):
    def test_preservation(self):
        with patch.object(atlas.sea, 'apply'):
            before = atlas.records()
        after = atlas.records()
        old, new = after[:len(before)], after[len(before):]
        self.assertEqual(len(new), 43)
        self.assertTrue(all(f['geometry'] is None for f in new))
        self.assertEqual(Counter(f['properties']['precision'] for f in new), dict(country=32, region=11))
        self.assertEqual(Counter(f['properties']['sea']['action'] for f in new),
                         dict(tradition=22, variety=11, family=2, association=8))
        rows = [f['properties'] for f in after if not f['properties'].get('designation')
                and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        self.assertEqual((len(rows), len({p['foodId'] for p in rows})), (1524, 1347))
        for f in old:
            f['properties'].pop('seaNotes', None)
        self.assertEqual(old, before)

    def test_credits(self):
        records = {f['id']: f['properties'] for f in atlas.records()}
        for edition, total, notes, aliases in [('by', 60, 11, 9), ('by-sa', 7, 4, 0)]:
            export = json.loads(atlas.OUT.with_name(f'fermentation-atlas-sea-{edition}.json').read_bytes())
            self.assertEqual(len(export), total)
            self.assertEqual({x['evidence']['id'] for x in export}, {x['id'] for x in atlas.sea.read(edition)})
            counts = Counter(x['evidence']['action'] for x in export)
            self.assertEqual((counts['note'], counts['alias']), (notes, aliases))
            for x in export:
                p, e = records[x['recordId']], x['evidence']
                self.assertEqual((p['foodId'], p['country']), (e['foodId'], e['country']))
                if e['action'] in ('note', 'alias'):
                    self.assertIn(e, p['seaNotes'])
                else:
                    self.assertEqual(e, p['sea'])
                for c in e['citations']:
                    self.assertEqual(c['licenseUrl'], f'https://creativecommons.org/licenses/{edition}/4.0/')
                    self.assertEqual(c['license'], e['adaptationLicense'])
                    self.assertTrue(c['credit'] and c['locator'] and c['changes'] and c['notice'])
                    if e['placeRole'] == 'market sale only':
                        self.assertIn('p.41', c['notice'])
                        self.assertTrue(c['termsUrl'].endswith('#page=1'))
                        self.assertIn('Dwi Febrianty Ningsih', c['credit'])
                        self.assertIn('Flamboyan', e['description'])
