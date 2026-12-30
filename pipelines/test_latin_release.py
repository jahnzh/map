"""Reconcile the regional licence groups and ensure observation-only attachments."""
import json
import unittest
from unittest.mock import patch

from pipelines import build_fermentation_atlas as atlas


class LatinRelease(unittest.TestCase):
    @patch.object(atlas.west_africa, "apply", lambda *_: None)
    @patch.object(atlas.maghreb, "apply", lambda *_: None)
    @patch.object(atlas.central, "apply", lambda *_: None)
    @patch.object(atlas.sea, "apply", lambda *_: None)
    def test_prior_and_new(self):
        with patch.object(atlas.latin, 'apply'):
            prior = atlas.records()
        after = atlas.records()
        prior_ids = {f['id'] for f in prior}
        added = [f for f in after if f['id'] not in prior_ids]
        self.assertEqual(len(added), 34)
        self.assertTrue(all(f['geometry'] is None for f in added))
        existing = [f for f in after if f['id'] in prior_ids]
        for f in existing:
            f['properties'].pop('latinNotes', None)
        self.assertEqual(existing, prior)
        associations = [f['properties'] for f in after if not f['properties'].get('designation')
                        and f['properties'].get('nondairy', {}).get('action') != 'enrich']
        self.assertEqual(len(associations), 1481)
        self.assertEqual(len({p['foodId'] for p in associations}), 1312)
        self.assertEqual(sum(f['geometry'] is None for f in after), 141)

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

    def test_caribbean_accounts(self):
        current = atlas.records()
        records = {f['id']: f['properties'] for f in current if f['id'].startswith('cb-')}
        self.assertEqual({p['foodId'] for p in records.values()},
                         {'mobby-sweet-potato', 'cowow', 'perino-barbados', 'mauby-bark'})
        self.assertTrue(all(p['precision'] == 'country' and p['category'] == 'Beverages' for p in records.values()))
        mobby = records['cb-bb-mobby']
        self.assertEqual(mobby['aliases'], ['Mobbie'])
        self.assertEqual(mobby['ingredients'], 'Potato')
        self.assertEqual([e['id'] for e in mobby['latinNotes']], ['cb-bb-mobby-colours'])
        for edition, ids in [('barbados', {'cb-bb-mobby', 'cb-bb-cowow', 'cb-bb-perino', 'cb-bb-mobby-colours'}),
                             ('puerto-rico', {'cb-pr-mavi'})]:
            path = atlas.OUT.parent / f'fermentation-atlas-{edition}.json'
            exported = json.loads(path.read_text())
            self.assertEqual(len(exported), len(ids))
            self.assertEqual({r['evidence']['id'] for r in exported}, ids)
            for r in exported:
                p = records[r['recordId']]
                ev = r['evidence']
                self.assertIn(ev, [p['latin'], *p.get('latinNotes', [])])
                if edition == 'barbados':
                    self.assertTrue(ev['historical'] and ev['period'] in ev['scope'])
                    self.assertEqual(ev['rights'], 'Public domain historical text')
                    if ev['id'] == 'cb-bb-perino':
                        self.assertIn('inferred', ev['uncertainty'])
                        self.assertIn('middle comparison', ev['locator'])
                else:
                    self.assertEqual(ev['name'], 'Maví')
                    self.assertEqual(ev['rights'], 'CC BY-SA 4.0')
                    self.assertEqual({s['revision'] for s in ev['citations']}, {'1353589067', '166727206'})
                    for s in ev['citations']:
                        self.assertIn('action=history', s['history'])
                        self.assertEqual(s['licenseUrl'], 'https://creativecommons.org/licenses/by-sa/4.0/')
                        self.assertTrue(s['changes'] and s['credit'] and s['revisionUrl'])

    def test_island_editions(self):
        props = {f['id']: f['properties'] for f in atlas.records() if f['id'].startswith('is-')}
        self.assertEqual(len(props), 6)
        parent = props['is-cu-sambumbia']
        self.assertEqual(parent['aliases'], ['Zambumbia'])
        self.assertEqual([n['id'] for n in parent['latinNotes']], ['is-cu-zambumbia', 'cu36-sambumbia'])
        variety = props['is-cu-frucanga']
        self.assertEqual((variety['kind'], variety['parentId']), ('variety', parent['foodId']))
        self.assertIn('inferred', variety['context'])
        self.assertTrue(variety['sourceUrl'].endswith('#page=270'))
        self.assertTrue(parent['latinNotes'][0]['citations'][1]['articleUrl'].endswith('#page=568'))
        self.assertEqual(props['is-cu-chicha']['foodId'], 'chicha')
        self.assertEqual(props['is-cu-pru']['place'], 'Eastern Cuba, Cuba')
        self.assertEqual(props['is-cu-pru']['ingredients'], 'Unknown')
        m = props['is-do-mabi']
        self.assertEqual((m['foodId'], m['foodName'], m['localName']), ('mauby-bark', 'Mabí', 'Mabí'))
        self.assertEqual((m['place'], m['precision']), ('El Seibo municipality, Dominican Republic', 'locality'))
        for edition, size in [('cuba-history', 9), ('island-accounts', 2)]:
            rows = json.loads((atlas.OUT.parent / f'fermentation-atlas-{edition}.json').read_text())
            self.assertEqual(len({r['evidence']['id'] for r in rows}), size)
            for row in rows:
                p = props[row['recordId']]
                e = row['evidence']
                self.assertIn(e, [p['latin'], *p.get('latinNotes', [])])
                self.assertEqual(e['historical'], edition == 'cuba-history')
                for c in e['citations']:
                    self.assertTrue(c['locator'] and c['changes'] and c['verifiedOn'] and c['credit'])
                    self.assertEqual(c['license'], e['rights'])
                    if e['historical']:
                        self.assertIn('commons.wikimedia.org/wiki/File:', c['termsUrl'])
                        self.assertFalse(c['licenseUrl'])
                        self.assertEqual(c['license'].endswith('(US)'), c['id'] in ('suarez', 'form', 'spelling', 'cowley'))
                    else:
                        self.assertIn('action=history', c['history'])
                        self.assertIn('oldid=' + c['revision'], c['revisionUrl'])
                        self.assertEqual(c['licenseUrl'], 'https://creativecommons.org/licenses/by-sa/4.0/')

    def test_pichardo_and_cacao(self):
        records = {f['id']: f for f in atlas.records()}
        for key, pages in [('chicha', [93, 185]), ('sambumbia', [238]),
                           ('frucanga', [113, 238]), ('garapina', [118])]:
            p = records['is-cu-' + key]['properties']
            note = p['latinNotes'][-1]
            self.assertEqual((note['id'], note['period'], note['aliases']), ('cu36-' + key, '1836', []))
            self.assertEqual([int(c['sourceUrl'].split('#page=')[1]) for c in note['citations']], pages)
        for group, key, country in [('grenada', 'gd20-cacao', 'GD'), ('haiti', 'ht24-cacao', 'HT')]:
            feature = records[key]
            self.assertIsNone(feature['geometry'])
            p = feature['properties']
            self.assertEqual((p['country'], p['precision'], p['foodId'], p['substrate'], p['process'], p['timeGroup']),
                             (country, 'country', 'cacao', 'Plants', 'Unspecified', 'Unknown'))
            export = atlas.OUT.parent / f'fermentation-atlas-{group}.json'
            self.assertEqual(json.loads(export.read_text()), [
                dict(recordId=key, foodId='cacao', evidence=p['latin'])])
            for c in p['latin']['citations']:
                self.assertTrue(c['termsUrl'] and c['locator'] and c['changes'] and not c['licenseUrl'])
        haiti = records['ht24-cacao']['properties']
        self.assertEqual(haiti['kind'], 'family')
        self.assertEqual(haiti['latin']['referenceId'], 'gd20-cacao')
        report, news = haiti['latin']['citations']
        self.assertTrue(report['sourceUrl'].endswith('_EN.pdf#page=3'))
        self.assertEqual((report['language'], news['language']), ('en', 'es'))
        self.assertIn('/es/resource/news/', news['sourceUrl'])
