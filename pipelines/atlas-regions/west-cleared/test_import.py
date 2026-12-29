"""Check the portable package without private caches or another atlas checkout."""
from collections import Counter
import unittest

import west_release as west


class ImportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.releases = {key: west.package(key) for key in west.COLLECTIONS}
        cls.rows = {k: r for group in cls.releases.values() for k, r in group.items()}

    def test_roles_and_counts(self):
        self.assertEqual(len(self.rows), 208)
        counts = Counter((r['atlas'], r['relation']) for r in self.rows.values())
        self.assertEqual(counts, {
            ('bread', 'association'): 122, ('bread', 'evidence'): 7,
            ('bread', 'glossary'): 1, ('fermentation', 'association'): 69,
            ('fermentation', 'evidence'): 2, ('fermentation', 'family'): 1,
            ('fermentation', 'designation'): 6,
        })
        self.assertTrue(all(r['relation'] == 'designation' and r['west']['parentId'] == 'cider'
                            for r in self.releases['cider'].values()))

    def test_separate_coverage(self):
        areas = west.area_package()
        ids = {p['productId'] for e in self.releases['cider'].values()
               for p in e['west']['attributes']['products']}
        self.assertEqual(set(areas), ids)
        for row in areas.values():
            self.assertNotIn('communeCodes', row)
            self.assertEqual(len(row['citations']), 2)
            self.assertTrue(row['departments'])

    def test_identity(self):
        targets = {k: r['targetId'] for k, r in self.rows.items() if r['targetId']}
        self.assertEqual(targets, {
            **west.ATTACH,
            **{'west-wiki-bread-' + name: 'world-' + name
               for name in ('bialy', 'michetta', 'panettone', 'pandoro', 'proziaki')},
            'west-wiki-fermentation-berliner-weisse': 'berliner-weisse-de-berlin-germany',
        })
        for name in ('bialy', 'michetta'):
            entry = self.rows['west-wiki-fermentation-' + name]
            self.assertEqual(entry['relation'], 'association')
            self.assertEqual(entry['west']['foodId'], name)
        cider = self.rows['west-wiki-fermentation-cider']['west']
        self.assertEqual((cider['foodId'], cider['country'], cider['aliases']), ('cider', 'DE', ['Ebbelwoi']))
        self.assertEqual(len(self.rows['west-wiki-fermentation-de-quarkla']['west']['aliases']), 6)
        self.assertEqual(self.rows['west-wiki-fermentation-de-kellerbier']['west']['parentId'],
                         'de-ungespundetes-bier')

    def test_attribution(self):
        extra = 0
        for key, row in self.rows.items():
            ev = row['west']
            self.assertEqual(key, ev['id'])
            self.assertTrue(ev['locator'])
            urls = set()
            for cite in ev['citations']:
                self.assertTrue(all(cite[k] for k in ('title', 'sourceUrl', 'articleUrl', 'rights',
                                                     'credit', 'roles', 'verifiedOn', 'changes', 'license')))
                self.assertNotIn(cite['sourceUrl'], urls)
                urls.add(cite['sourceUrl'])
                if 'relatedSource' in cite['roles']:
                    extra += 1
                    self.assertEqual(cite['sourceUrl'], ev['attributes']['relatedSource'])
                if key in self.releases['wiki']:
                    self.assertEqual(cite['license'], 'CC BY-SA 4.0')
                    self.assertTrue(cite['revisionUrl'].endswith('oldid=' + cite['revision']))
                else:
                    self.assertEqual(cite['revisionUrl'], '')
        self.assertEqual(extra, 8)

    def test_alias_and_substrate(self):
        counts = Counter()
        for entry in self.releases['wiki'].values():
            ev = entry['west']
            counts[entry['atlas']] += len(ev['aliases'])
            if entry['atlas'] == 'fermentation':
                props = west.properties('fermentation', entry, {'continent': 'Europe', 'place': ''})
                if ev['category'] == 'beer':
                    self.assertEqual(props['substrate'], 'Grain')
                if ev['category'] == 'cider':
                    self.assertEqual(props['substrate'], 'Plants')
                if ev['foodId'] == 'de-laugenbrezeln':
                    self.assertNotIn('parentId', props)
                    self.assertEqual(ev['parentAtlas'], 'bread')
        self.assertEqual(counts, {'bread': 52, 'fermentation': 28})

    def test_attachments_fail_without_target(self):
        countries = {entry['west']['country']: dict(iso3='', countryName='', continent='')
                     for entry in self.releases['core'].values()}
        items = []
        with self.assertRaises(KeyError):
            west.apply('bread', items, countries, 'core')
        self.assertEqual(items, [])


if __name__ == '__main__':
    unittest.main()
