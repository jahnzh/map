"""Combined western import checks, including independent downloads and existing anchors."""
import json
import unittest
from pathlib import Path
from unittest.mock import patch

from pipelines import atlas_regions, build_bread_atlas, build_fermentation_atlas

DATA = Path(__file__).resolve().parents[1] / "public/data"


class WestRelease(unittest.TestCase):
    def test_join(self):
        for atlas, base_count, additions, attached, pins in (
            ('bread', 344, 118, 7, 88), ('fermentation', 1304, 76, 2, 63)
        ):
            with self.subTest(atlas=atlas):
                with patch.object(atlas_regions.west, 'apply'):
                    base = (list(build_bread_atlas.features()) if atlas == 'bread'
                            else build_fermentation_atlas.records())
                self.assertEqual(len(base), base_count)
                records = json.loads((DATA / f'{atlas}-atlas.geojson').read_text())['features']
                self.assertEqual(len(records), base_count + additions)
                after = {f['id']: f for f in records}
                self.assertEqual(len(after), len(records))
                for old in base:
                    record = after[old['id']]
                    self.assertEqual(record['geometry'], old['geometry'])
                    props = record['properties'].copy()
                    props.pop('west', None)
                    self.assertEqual(props, old['properties'])
                added = [r for r in records if r['id'].startswith('west-')]
                self.assertEqual(sum(bool(r['geometry']) for r in added), pins)
                evidence = {r['properties']['west']['id']: r for r in records if 'west' in r['properties']}
                self.assertEqual(len(evidence), additions + attached)
                for key, r in evidence.items():
                    ev = r['properties']['west']
                    if key == r['id']:
                        self.assertEqual(bool(r['geometry']), 'display' in ev)
                        if r['geometry']:
                            self.assertEqual(r['geometry']['coordinates'],
                                             [float(ev['display'][k]) for k in ('displayLon', 'displayLat')])
                    self.assertEqual(r['properties']['foodId'], ev['foodId'])

    def test_downloads(self):
        for atlas in ('bread', 'fermentation'):
            rows = json.loads((DATA / f'{atlas}-atlas.geojson').read_text())['features']
            for region in ('west', 'asia'):
                expected = {r['id']: r['properties'][region] for r in rows if region in r['properties']}
                actual = {}
                for path in DATA.glob(f'{atlas}-atlas-{region}-*.json'):
                    for entry in json.loads(path.read_text()):
                        key = entry['recordId']
                        self.assertNotIn(key, actual)
                        actual[key] = entry['evidence']
                        for source in actual[key]['citations']:
                            self.assertEqual('wiki' in path.stem, source['license'] == 'CC BY-SA 4.0')
                self.assertEqual(expected, actual)
        glossary = json.loads((DATA / 'bread-atlas-glossary.json').read_text())
        self.assertEqual([(e['name'], e['foodId']) for e in glossary], [('Schrippe', '')])
        areas = json.loads((DATA / 'fermentation-atlas-areas.json').read_text())
        self.assertEqual(len(areas), 7)
        self.assertTrue(all(len(a['citations']) == 2 and 'communeCodes' not in a for a in areas.values()))
