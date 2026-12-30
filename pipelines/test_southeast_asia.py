"""Southeast Asian names, licence isolation and geographic scope."""
from collections import Counter
import json
import unittest
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class SoutheastAsia(unittest.TestCase):
    @patch.object(atlas.west_africa, 'apply', lambda *_: None)
    @patch.object(atlas.maghreb, 'apply', lambda *_: None)
    @patch.object(atlas.central, 'apply', lambda *_: None)
    def test_preservation(self):
        with patch.object(atlas.sea, 'apply'):
            before = atlas.records()
        after = atlas.records()
        old, new = after[:len(before)], after[len(before):]
        self.assertEqual(len(new), 55)
        self.assertTrue(all(f['geometry'] is None for f in new))
        self.assertEqual(Counter(f['properties']['precision'] for f in new), dict(country=43, region=12))
        self.assertEqual(Counter(f['properties']['sea']['action'] for f in new),
                         dict(tradition=27, variety=13, family=3, association=12))
        rows = [f['properties'] for f in after if not f['properties'].get('designation')
                and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        self.assertEqual((len(rows), len({p['foodId'] for p in rows})), (1536, 1355))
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

    def test_local_credits_and_attachments(self):
        rows = {f['id']: f for f in atlas.records()}
        sources = atlas.sea.read('local-sources')
        self.assertEqual(len(sources), 18)
        used = set()
        for edition, expected in [('by', Counter(tradition=1)),
                                  ('by-sa', Counter(tradition=4, variety=2, family=1, association=4,
                                                    native=3, alias=6, note=9))]:
            name = 'local-' + edition
            export = json.loads(atlas.OUT.with_name(f'fermentation-atlas-sea-{name}.json').read_bytes())
            self.assertEqual({r['id'] for r in atlas.sea.read(name)}, {r['evidence']['id'] for r in export})
            self.assertEqual(Counter(r['evidence']['action'] for r in export), expected)
            for item in export:
                f, e = rows[item['recordId']], item['evidence']
                p = f['properties']
                self.assertEqual((p['country'], p['foodId']), (e['country'], e['foodId']))
                if e['action'] in ('alias', 'native', 'note'):
                    self.assertIn(e, p['seaNotes'])
                else:
                    self.assertEqual(e, p['sea'])
                    self.assertIsNone(f['geometry'])
                for c in e['citations']:
                    used.add(c['articleUrl'])
                    self.assertEqual(c['license'], atlas.sea.LICENSES[edition])
                    self.assertEqual(c['license'], e['adaptationLicense'])
                    self.assertTrue(all(c[k] for k in ('credit', 'title', 'locator', 'notice', 'changes', 'termsUrl')))
                    if edition == 'by-sa':
                        self.assertIn('action=history', c['history'])
                        self.assertTrue(c['revisionUrl'].endswith('oldid=' + c['revision']))
                    else:
                        self.assertIn('© Crown 2022', c['credit'])
                        self.assertTrue(c['termsUrl'].endswith('#page=11'))
        self.assertEqual(used, {r['articleUrl'] for r in sources})
        for rid in ('kh-bones', 'kh-sach'):
            self.assertEqual(rows[rid]['properties']['parentId'], 'prahok')
        self.assertEqual(rows['sg-tauco']['properties']['sea']['citations'][0]['revisionUrl'],
                         'https://en.wikipedia.org/w/index.php?oldid=1362341070')
