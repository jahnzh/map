"""Offline release tests. No network, writes or dependencies beyond Python 3.11+."""
import unittest
from collections import Counter

from verify import verify


class Release(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = verify()
        cls.groups = {k: {i['record']['foodId']: i['record'] for i in v}
                      for k, v in cls.data.items() if k != 'areas'}

    def test_shared_breads(self):
        bread, fermentation = self.groups['bread'], self.groups['fermentation']
        shared = {k for k, r in fermentation.items() if r['category'] == 'bread'}
        self.assertEqual(shared, bread.keys() & fermentation.keys())
        self.assertEqual(len(shared), 18)
        self.assertEqual(bread['ftira']['country'], 'MT')
        for key in shared:
            for field in ('description', 'sourceUrl', 'rights', 'placeSource'):
                self.assertEqual(bread[key][field], fermentation[key][field])

    def test_credits_and_sources(self):
        for group in self.data.values():
            for item in group:
                row = item['record']
                urls = {s['sourceUrl'] for s in item['credits']}
                if 'placeSource' in row:
                    self.assertIn(row['placeSource'], urls)
                    self.assertIn(row['sourceUrl'], urls)
                if row['rights'] == 'laranjo':
                    self.assertEqual(row['sourceUrl'], 'https://doi.org/10.3390/fermentation0004780515')
                if row['rights'] == 'pl450':
                    self.assertEqual(row['precision'], 'region')
                    self.assertEqual(row['country'], 'PL')

    def test_scope(self):
        self.assertEqual(Counter(r['category'] for r in self.groups['fermentation'].values()),
                         dict(bread=18, pickle=17, dairy=3, beverage=1, seeds=1))
        self.assertTrue(self.groups['cider'].keys().isdisjoint(self.groups['fermentation']))
        self.assertEqual(len({v['record']['areaId'] for v in self.data['areas']}), 7)


if __name__ == '__main__':
    unittest.main()
