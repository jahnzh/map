"""Reconcile the culinary notes and downloadable credits with their original parents."""
import json
import unittest
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class CulinaryEvidence(unittest.TestCase):
    @patch.object(atlas.west_africa, "apply", lambda *_: None)
    @patch.object(atlas.maghreb, "apply", lambda *_: None)
    @patch.object(atlas.central, "apply", lambda *_: None)
    @patch.object(atlas.sea, "apply", lambda *_: None)
    @patch.object(atlas.latin, "apply", lambda *_: None)
    def test_prior_associations(self):
        with patch.object(atlas.africa, 'apply'):
            prior = atlas.records()
        features = atlas.records()
        prior_ids = {f['id'] for f in prior}
        existing = [f for f in features if f['id'] in prior_ids]
        for feature in existing:
            feature['properties'].pop('africaNotes', None)
        self.assertEqual(existing, prior)
        added = [f for f in features if f['id'] not in prior_ids]
        self.assertEqual(len(added), 6)
        self.assertTrue(all(f['geometry'] is None for f in added))
        self.assertEqual({f['properties']['foodId'] for f in added}, {'adjuevan', 'siljo', 'soumbala', 'maloha'})

    def test_credits(self):
        rows = atlas.africa.read('africa')
        exported = json.loads((atlas.OUT.parent / 'fermentation-atlas-africa.json').read_text())
        self.assertEqual(len(exported), 23)
        by_id = {item['evidence']['id']: item for item in exported}
        self.assertEqual(len(by_id), len(rows))
        self.assertEqual(sum(r['action'] == 'support' for r in rows), 18)
        for row in rows:
            item = by_id[row['id']]
            ev = item['evidence']
            self.assertEqual(item['recordId'], row['referenceId'] if row['action'] == 'support' else row['id'])
            self.assertEqual(item['foodId'], row['foodId'])
            self.assertEqual(ev['language'], 'und')
            self.assertNotIn('display', ev)
            self.assertEqual('|'.join(c['id'] + ':' + c['locator'] for c in ev['citations']), row['citations'])
            for c in ev['citations']:
                self.assertEqual(c['licenseUrl'], atlas.africa.BY)
                self.assertTrue(c['credit'] and c['changes'] and c['notice'])

    def test_separate_attribution(self):
        directory = atlas.OUT.parent
        export, = json.loads((directory / 'fermentation-atlas-sudan.json').read_text())
        self.assertEqual(export['foodId'], 'maloha')
        citation, = export['evidence']['citations']
        self.assertEqual(citation['licenseUrl'], '')
        self.assertIn('version unspecified', citation['license'])
        self.assertIn('properly cited', citation['notice'])
        self.assertNotIn('4.0', json.dumps(export))
        self.assertNotIn('maloha', (directory / 'fermentation-atlas-africa.json').read_text())
