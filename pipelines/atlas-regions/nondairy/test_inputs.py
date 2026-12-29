"""Run with unittest discovery in this directory."""
import json
import unittest

import validate as v


class EvidenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.release = v.original(f['properties'] for f in json.loads(v.SNAPSHOT.read_bytes())['features'])

    def setUp(self):
        self.rows, self.actions, self.sources, self.terms = (v.read(v.HERE / f) for f in v.FILES)

    def validate(self):
        return v.validate(self.rows, self.actions, self.sources, self.terms, self.release)

    def test_counts_and_joins(self):
        ids = self.validate()
        self.assertEqual(len(ids), 38)
        self.assertEqual(len(ids | {r['foodId'] for r in self.release}), 1094)
        self.assertEqual(sum(a['placement'] == 'settlement-review' for a in self.actions), 13)

    def test_both_placement_classes_forbid_coordinates(self):
        for state in ('text-only', 'settlement-review'):
            action = next(a for a in self.actions if a['placement'] == state)
            row = v.keyed(self.rows)[action['id']]
            row.update(lat='1', lon='2')
            with self.assertRaisesRegex(ValueError, 'coordinates'):
                self.validate()
            row.update(lat='', lon='')

    def test_affiliation_is_not_a_settlement(self):
        v.keyed(self.actions)['nondairy-br-chicha-barradobugres']['placement'] = 'settlement-review'
        with self.assertRaises(ValueError):
            self.validate()

    def test_parent_and_enrichment_do_not_move_the_wider_record(self):
        refs = {a['action']: a for a in self.actions if a['referenceId'] == 'iru-west-africa'}
        self.assertEqual(set(refs), {'named form', 'enrich'})
        refs['enrich']['referenceId'] = 'ogiri-ng'
        with self.assertRaises(ValueError):
            self.validate()

    def test_garri_is_one_food(self):
        forms = [r for r in self.rows if r['foodId'] == 'garri']
        self.assertEqual(len(forms), 3)
        self.assertEqual({json.loads(r['attributes']).get('colour') for r in forms},
                         {None, 'white', 'yellow'})
        forms[-1]['kind'] = 'variety'
        with self.assertRaises(ValueError):
            self.validate()

    def test_alias_scope(self):
        term = next(t for t in self.terms if t['term'] == 'pulque rojo')
        term['id'] = 'nondairy-mx-colonche-pinos'
        with self.assertRaises(ValueError):
            self.validate()

    def test_credit_is_required(self):
        self.sources[0]['copyright'] = ''
        with self.assertRaises(ValueError):
            self.validate()

    def test_corrected_locators(self):
        for row in self.rows:
            locator = json.loads(row['attributes'])['locator']
            if row['foodId'] == 'kokoro':
                self.assertIn('Description of production area', locator)
            if row['foodId'] == 'puba':
                self.assertIn('Puba flour', locator)
            if row['foodId'] == 'otika':
                self.assertNotIn('grain', row['description'].lower())
            if row['foodId'] == 'ogiri':
                self.assertNotIn('legume', row['description'].lower())
