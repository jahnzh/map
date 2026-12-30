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
        studies = {r['id'] for r in atlas.west_africa.read('foods')}
        evidence = {f['id']: f['properties']['westAfrica'] for f in added if f['id'] in studies}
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
        for group, count, ids in [(foods, 1679, 1420), (africa, 311, 218), (west, 135, 78)]:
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

    def test_inventory(self):
        uses = json.loads(atlas.OUT.with_name('fermentation-atlas-africa-west-by-sa.json').read_bytes())
        rows = atlas.records()
        records = {f['id']: f['properties'] for f in rows}
        works = {r['key']: r for r in atlas.west_africa.read('revisions')}
        self.assertEqual(Counter(r['evidence']['action'] for r in uses),
                         dict(family=1, association=15, tradition=4, variety=1, alias=9, note=3))
        citations = []
        for use in uses:
            p = records[use['recordId']]
            e = use['evidence']
            self.assertEqual((p['country'], p['foodId']), (e['country'], e['foodId']))
            if e['action'] in ('note', 'alias'):
                self.assertIn(e, p['westAfricaNotes'])
                self.assertEqual(e['referenceId'], p['recordId'])
            else:
                self.assertEqual(e, p['westAfrica'])
            citations.extend(e['citations'])
        self.assertEqual((len(citations), len(works)), (42, 15))
        self.assertEqual({c['key'] for c in citations}, set(works))
        for c in citations:
            self.assertTrue(c.pop('locator') and c.pop('roles'))
            self.assertEqual(c, works[c['key']])
            self.assertEqual(c['license'], 'CC BY-SA 4.0')
            self.assertTrue(c['revisionUrl'].endswith('oldid=' + c['revision']))

    def test_scoped_titles(self):
        rows = atlas.records()
        atlas.validate(rows[::-1])
        atlas.validate(sorted(rows, key=lambda f: f['id']))
        for row in rows:
            if row['id'] in atlas.WEST_TITLES:
                for key in ('country', 'foodId', 'foodName', 'localName'):
                    with self.subTest(record=row['id'], key=key), self.assertRaises(ValueError):
                        atlas.validate([dict(row, properties={**row['properties'], key: 'wrong'})])

    def test_regional_editions(self):
        records = {f['id']: f['properties'] for f in atlas.records()}
        self.assertEqual(records['wf-cv-manecom']['substrate'], 'Plants')
        self.assertEqual(records['wf-sn-lakh']['kind'], 'tradition')
        keys = {row['key'] for ledger in ('sources', 'revisions') for row in atlas.west_africa.read(ledger)}
        for edition, suffix, counts, total, work_count, license_name in (
            ('central', 'central', dict(tradition=3, association=1), 4, 2, 'CC BY-SA 4.0'),
            ('sahel', 'sahel', dict(tradition=1, association=3, alias=3, note=1), 13, 10, 'CC BY-SA 4.0'),
            ('liberia', 'liberia', dict(note=1), 1, 1, 'CC BY 4.0'),
            ('regional', 'regional', dict(tradition=2, association=5, alias=3, note=1), 19, 14, 'CC BY-SA 4.0'),
            ('ouagadougou', 'dolo', dict(note=1), 1, 1, 'CC BY 3.0'),
        ):
            area = 'central' if edition == 'central' else 'west-' + suffix
            path = atlas.OUT.with_name(f'fermentation-atlas-africa-{area}.json')
            uses = json.loads(path.read_bytes())
            self.assertEqual({r['evidence']['id'] for r in uses},
                             {r['id'] for r in atlas.west_africa.read(edition)})
            self.assertEqual(Counter(r['evidence']['action'] for r in uses), counts)
            works = {c['key']: c for c in atlas.west_africa.read(edition + '-sources')}
            self.assertTrue(keys.isdisjoint(works))
            keys.update(works)
            citations = []
            for use in uses:
                p, e = records[use['recordId']], use['evidence']
                if e['action'] in ('alias', 'note'):
                    self.assertIn(e, p['westAfricaNotes'])
                    self.assertEqual(e['referenceId'], p['recordId'])
                else:
                    self.assertEqual(e, p['westAfrica'])
                citations.extend(e['citations'])
            self.assertEqual((len(citations), len(works)), (total, work_count))
            self.assertEqual({c['key'] for c in citations}, set(works))
            for c in citations:
                self.assertTrue(c.pop('locator') and c.pop('roles'))
                self.assertEqual(c, works[c['key']])
                self.assertEqual(c['license'], license_name)
                if 'Wikivoyage' in c['credit']:
                    self.assertTrue(c['legacyNotice'] and c['legacyLicenseUrl'].endswith('/by-sa/3.0/'))
        notes = records['wf-bf-dolo']['westAfricaNotes']
        self.assertEqual(len(notes), 2)
        self.assertEqual(notes[-1]['locality'], 'Ouagadougou')
        self.assertTrue(notes[-1]['citations'][0]['accessUrl'].endswith('#page=2'))
