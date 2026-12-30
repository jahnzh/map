"""Check the edition against the earlier records and its complete inline sources."""
import json
import unittest
from collections import Counter
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class WestAfrica(unittest.TestCase):
    def test_scope(self):
        with patch.object(atlas.west_africa, 'apply'):
            prior = atlas.records()
        rows = atlas.records()
        added = rows[len(prior):]
        for f in rows[:len(prior)]:
            f['properties'].pop('westAfricaNotes', None)
        self.assertEqual(rows[:len(prior)], prior)
        self.assertTrue(all(f['geometry'] is None for f in added))
        evidence = {f['id']: f['properties']['westAfrica'] for f in added}
        self.assertEqual(Counter(r['action'] for r in evidence.values()),
                         dict(association=13, family=1, tradition=5, variety=13))
        self.assertEqual(Counter(r['precision'] for r in evidence.values()), dict(country=28, region=4))
        self.assertEqual(evidence['wf-bj-djeffa']['referenceId'], 'wf-bj-sohoui')
        self.assertEqual(evidence['wf-bj-sohoui']['referenceId'], 'wf-bj-gari')
        foods = [f['properties'] for f in rows if not f['properties'].get('designation')
                 and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        africa = [p for p in foods if p['continent'] == 'Africa']
        west = [p for p in africa if p['country'] in 'BJ BF CI CV GH GM GN GW LR ML NE NG SL SN TG'.split()
                or p['recordId'] == 'iru-west-africa']
        for group, count, ids in [(foods, 1643, 1408), (africa, 275, 206), (west, 103, 69)]:
            self.assertEqual((len(group), len({p['foodId'] for p in group})), (count, ids))

    def test_credits(self):
        uses = json.loads(atlas.OUT.with_name('fermentation-atlas-africa-west.json').read_bytes())
        self.assertEqual({r['recordId'] for r in uses if r['evidence']['action'] == 'note'},
                         {'pito-ghana', 'banku-gh'})
        works = {r['key']: r for r in atlas.west_africa.read('sources')}
        citations = [c for r in uses for c in r['evidence']['citations']]
        self.assertEqual((len(citations), len(works)), (35, 5))
        for c in citations:
            self.assertTrue(c.pop('locator') and c.pop('roles'))
            self.assertEqual(c, works[c['key']])
            self.assertEqual(c['licenseUrl'], 'https://creativecommons.org/licenses/by/4.0/')
