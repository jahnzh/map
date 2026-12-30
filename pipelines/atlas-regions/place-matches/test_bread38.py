"""Opt-in geography checks. Pass a download directory for the offline source replay."""
import json
import sys
import unittest
from pathlib import Path

from bread_check import contains
from gazetteer import display, records
from italy_check import checked
from lookup import Lookup, read_csv

# Scope, GeoNames feature class and expected Natural Earth Admin 1 unit.
UNITS = {
    ('UG', '', 'Kampala', 'locality'): ('PPLC', 'Kampala'),
    ('ZA', '', 'Durban', 'locality'): ('PPLA2', 'KwaZulu-Natal'),
    ('TT', 'Trinidad', '', 'region'): ('ISL', 'Couva-Tabaquite-Talparo'),
    ('US', '', 'New York City', 'locality'): ('PPL', 'New York'),
    ('US', 'North Carolina', '', 'region'): ('ADM1', 'North Carolina'),
    ('US', 'Hawaii', '', 'region'): ('ADM1', 'Hawaii'),
}


class Bread38(unittest.TestCase):
    def test_scope(self):
        base = Lookup()
        db = Lookup('bread38')
        self.assertEqual(len(db.places) - len(base.places), 6)
        self.assertEqual({k for k in db.matches.keys() - base.matches.keys()
                          if db.matches[k]['placeIds']}, set(UNITS))
        for scope, (kind, _) in UNITS.items():
            row = db.matches[scope]
            self.assertFalse(base.resolve(row)[0])
            (p,), reason = db.resolve(row)
            self.assertFalse(reason)
            self.assertEqual((p['country'], p['name'], p['type']),
                             (scope[0], scope[1] or scope[2], kind))
            precision = 'representative-area' if scope[1] else 'representative-settlement'
            self.assertEqual(p['displayPrecision'], precision)
            self.assertIn('GeoNames CC BY 4.0', p['attribution'])

    def test_text_only(self):
        db = Lookup('bread38')
        for country, region in [('KE', 'Western Kenya'), ('US', 'Southern United States'),
                                ('US', 'New England'), ('TT', ''), ('US', '')]:
            points, reason = db.resolve(dict(country=country, region=region, locality='',
                                             precision='region' if region else 'country'))
            self.assertFalse(points)
            self.assertTrue(reason)


def verify(directory):
    db = Lookup('bread38')
    pending = {p['placeId']: p for p in read_csv('bread38/places.csv')}
    for source in read_csv('bread38/sources.csv'):
        for row in records(checked(directory, source['country'] + '.zip', source)):
            pid = 'geonames:' + row[0]
            if pid in pending and pending.pop(pid) != dict(display(row, source['retrieved']),
                                                          localNames=row[1]):
                raise ValueError(f'Changed GeoNames record {pid}')
    if pending:
        raise ValueError(f'Missing records {list(pending)}')
    filename = '10m_admin_1_states_provinces_lakes.json'
    layer, = (s for s in read_csv('bread_boundaries.csv') if s['file'] == filename)
    features = json.loads(checked(directory, filename, layer).read_bytes())['features']
    for scope, (_, unit) in UNITS.items():
        (point,), _ = db.resolve(db.matches[scope])
        x, y = float(point['displayLon']), float(point['displayLat'])
        hits = [(f['properties']['iso_a2'], f['properties']['name']) for f in features
                if contains(f['geometry'], x, y)]
        if hits != [(scope[0], unit)]:
            raise ValueError(f'{scope} expected {unit}, found {hits}')
    print('Verified six GeoNames representatives and Natural Earth Admin 1 units')


if __name__ == '__main__':
    verify(Path(sys.argv[1]))
