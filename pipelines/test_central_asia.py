"""Verify independent scope and credit joins against the shipped snapshots."""
from collections import Counter
import json
import unittest
from unittest.mock import patch
from pipelines import build_fermentation_atlas as atlas


class CentralAsia(unittest.TestCase):
    @patch.object(atlas.west_africa, 'apply', lambda *_: None)
    @patch.object(atlas.maghreb, 'apply', lambda *_: None)
    def test_preservation(self):
        with patch.object(atlas.central, 'apply'):
            before = atlas.records()
        after = atlas.records()
        additions = after[len(before):]
        self.assertEqual(len(additions), 29)
        self.assertTrue(all(f['geometry'] is None for f in additions))
        self.assertEqual(Counter(f['properties']['precision'] for f in additions), dict(country=28, region=1))
        rows = [f['properties'] for f in after if not f['properties'].get('designation')
                and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        region = [p for p in rows if p['country'] in {'KG', 'KZ', 'UZ', 'TJ', 'TM'}]
        for group, size, distinct in [(rows, 1565, 1362), (region, 36, 16)]:
            self.assertEqual((len(group), len({p['foodId'] for p in group})), (size, distinct))
        for f in after[:len(before)]:
            f['properties'].pop('centralNotes', None)
        self.assertEqual(before, after[:len(before)])

    def test_downloads(self):
        records = {f['id']: f['properties'] for f in atlas.records()}
        self.assertEqual(records['kz-suzbe']['central']['referenceId'], 'kz-kurut')
        self.assertEqual(records['kz-suzbe']['parentId'], 'kurut')
        self.assertEqual(records['kg-suzma']['central']['referenceId'], 'uz-suzma')
        sources = set()
        for edition, count, notes, aliases in [('by', 7, 4, 0), ('by-sa', 54, 15, 13)]:
            export = json.loads(atlas.OUT.with_name(f'fermentation-atlas-central-{edition}.json').read_bytes())
            self.assertEqual(len(export), count)
            self.assertEqual({r['evidence']['id'] for r in export}, {r['id'] for r in atlas.central.read(edition)})
            actions = Counter(r['evidence']['action'] for r in export)
            self.assertEqual((actions['note'], actions['alias']), (notes, aliases))
            for row in export:
                p, e = records[row['recordId']], row['evidence']
                self.assertEqual((e['foodId'], e['country']), (p['foodId'], p['country']))
                self.assertIn(e, [p.get('central'), *p.get('centralNotes', [])])
                for c in e['citations']:
                    self.assertEqual(c['license'], e['adaptationLicense'])
                    self.assertEqual(c['licenseUrl'], f'https://creativecommons.org/licenses/{edition}/4.0/')
                    self.assertTrue(all(c[k] for k in ('articleUrl', 'changes', 'credit', 'title', 'locator', 'notice')))
                    sources.add(c.get('revisionUrl') or c['accessUrl'])
                    if edition == 'by-sa':
                        self.assertIn('action=history', c['history'])
                        if c['revision'] in ('328849', '671723', '362452'):
                            for key in ('articleUrl', 'history', 'title'):
                                self.assertIn('(суусундук)', c[key])
        self.assertEqual(len(sources), 36)

    def test_kyrgyz_example_retains_its_source_limit(self):
        release = json.loads(atlas.OUT.with_name('fermentation-atlas-central-by-sa.json').read_bytes())
        entry = next(r['evidence'] for r in release if r['evidence']['id'] == 'kg-new-bread')
        self.assertIn('without an inline citation', entry['description'])
        self.assertEqual({c['revision'] for c in entry['citations']}, {'1338451358', '1391530431'})
