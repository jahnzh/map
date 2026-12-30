"""Reconcile the two licence groups and ensure observation-only attachments."""
import json
import unittest
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class LatinRelease(unittest.TestCase):
    def test_prior_and_new(self):
        with patch.object(atlas.latin, 'apply'):
            prior = atlas.records()
        after = atlas.records()
        added = after[len(prior):]
        self.assertEqual(len(added), 22)
        self.assertTrue(all(f['geometry'] is None for f in added))
        for f in after[:len(prior)]:
            f['properties'].pop('latinNotes', None)
        self.assertEqual(after[:len(prior)], prior)
        associations = [f['properties'] for f in after if not f['properties'].get('designation')
                        and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        self.assertEqual(len(associations), 1468)
        self.assertEqual(len({p['foodId'] for p in associations}), 1302)
        self.assertEqual(sum(f['geometry'] is None for f in after), 128)

    def test_exports(self):
        records = {f['id']: f['properties'] for f in atlas.records()}
        for edition, version, count in [('latin-america', '4.0', 50), ('shuar', '3.0', 1)]:
            path = atlas.OUT.parent / f'fermentation-atlas-{edition}.json'
            rows = json.loads(path.read_text())
            self.assertEqual(len(rows), count)
            self.assertEqual({r['evidence']['id'] for r in rows}, {r['id'] for r in atlas.latin.read(edition)})
            for row in rows:
                parent = records[row['recordId']]
                ev = row['evidence']
                self.assertEqual((ev['country'], ev['foodId']), (parent['country'], parent['foodId']))
                if ev['action'] == 'note':
                    self.assertIn(ev, parent['latinNotes'])
                else:
                    self.assertEqual(ev, parent['latin'])
                for c in ev['citations']:
                    self.assertEqual(c['licenseUrl'], f'https://creativecommons.org/licenses/by/{version}/')
                    self.assertTrue(c['locator'] and c['changes'] and c['authors'] in c['credit'])
        self.assertEqual(rows[0]['recordId'], 'chicha-cassava-ec')
        self.assertEqual(rows[0]['evidence']['citations'][0]['notice'], '© 2014 Colehour et al.')
