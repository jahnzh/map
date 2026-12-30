"""Run python3 -m unittest pipelines.test_fermentation_atlas from the repository root."""
import json
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
import re
import unittest
from collections import Counter
from datetime import date

from pipelines import build_fermentation_atlas as atlas


class FermentationAtlas(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = json.loads(atlas.OUT.read_text(encoding='utf-8'))
        cls.all_features = cls.snapshot['features']
        # Keep the original inventory regression checks separate from regional additions.
        cls.features = [f for f in cls.all_features if 'maghreb' not in f['properties'] and 'latin' not in f['properties'] and 'sea' not in f['properties'] and 'central' not in f['properties'] and
                        not f['id'].startswith(('asia-east-fermentation-', 'west-', 'nondairy-', 'af88-', 'wf-', 'pf-mangareva-'))]
        cls.rows = [f['properties'] for f in cls.features]
        cls.by_record = {p['recordId']:p for p in cls.rows}

    def test_snapshot_replays(self):
        self.assertEqual(self.snapshot['type'], 'FeatureCollection')
        features = atlas.records()
        self.assertEqual(atlas.snapshot(features), self.snapshot)
        self.assertLessEqual(atlas.OUT.stat().st_size, atlas.ROOT_MAX_BYTES)
        self.assertEqual(len(self.rows), 1221)
        self.assertEqual(len(set(p['place'] for p in self.rows)), 235)

    def test_mangareva_evidence(self):
        entry, = [f for f in self.all_features if 'oceania' in f['properties']]
        p = entry['properties']
        self.assertIsNone(entry['geometry'])
        self.assertEqual((p['place'], p['continent'], p['precision'], p['language']),
                         ('Mangareva Islands, French Polynesia', 'Oceania', 'region', 'und'))
        export, = json.loads(atlas.OUT.with_name('fermentation-atlas-mangareva.json').read_bytes())
        self.assertEqual(export, dict(recordId=entry['id'], foodId='popoe', evidence=p['oceania']))
        evidence = export['evidence']
        self.assertTrue(evidence['historical'])
        self.assertEqual(evidence['description'], p['context'])
        self.assertIn('usually made from breadfruit', p['context'])
        self.assertNotIn('display', evidence)
        citation, = evidence['citations']
        self.assertEqual(citation['author'], 'James L. Flexner')
        self.assertEqual(citation['licenseUrl'], 'https://creativecommons.org/licenses/by/4.0/')
        self.assertEqual(citation['doi'], '10.70460/jpa.v13i2.347')
        self.assertIn('p. 76', citation['locator'])
        self.assertTrue(citation['articleUrl'].endswith('/347/485#page=8'))
        self.assertIn('Adapted', citation['changes'])
        self.assertEqual((citation['recordDate'], citation['firstOnline']), ('2023-02-12', '2023-02-13'))

    def test_identifiers_and_variants(self):
        self.assertEqual(len({f['id'] for f in self.features}), len(self.features))
        names = {}
        for f, p in zip(self.features, self.rows):
            self.assertEqual(f['id'], p['recordId'])
            self.assertNotEqual(f['id'], p['foodId'])
            self.assertIn(p['kind'], atlas.KINDS)
            self.assertEqual(names.setdefault(p['foodId'], p['foodName']), p['foodName'])
        self.assertEqual(len(names), 1078)
        for name in ['Injera', 'Sourdough', 'Rye sourdough', 'Kimchi', 'Tempeh', 'Kefir', 'Yogurt', 'Miso']:
            self.assertEqual(names[name.lower().replace(' ', '-')], name)
        self.assertEqual(sum(p['foodId'] == 'rye-sourdough' for p in self.rows), 3)

    def test_place_references_and_axes(self):
        places = list(atlas.rows('places'))
        self.assertEqual(len({r['article'] for r in places}), len(places))
        points = {}
        for f, p in zip(self.features, self.rows):
            self.assertEqual(f['geometry']['type'], 'Point')
            xy = f['geometry']['coordinates']
            self.assertEqual(points.setdefault(p['place'], xy), xy)
            self.assertIn(p['precision'], ('region', 'locality', 'country'))
        self.assertEqual(points['Java'], [110.0044, -7.4917])
        self.assertEqual(points['Ethiopia'], [39.0886, 8.0328])
        self.assertEqual(points['San Francisco'], [-122.4164, 37.7775])
        self.assertEqual(points['Máfil'], [-72.95, -39.65])

    def test_citations_and_duration_coverage(self):
        self.assertEqual(Counter(p['timeGroup'] for p in self.rows)['Unknown'], 1174)
        self.assertEqual(sum('producer' in p for p in self.rows), 5)
        for p in self.rows:
            if p['source'] in ('FermDB', 'Dairy inventory'):
                ferm = p['source'] == 'FermDB'
                self.assertEqual(p['sourceUrl'], atlas.FERM if ferm else atlas.FDF)
                self.assertRegex(p['citation'], r'Hernández-Velázquez et al. · FermDB · record \d+' if ferm
                                 else r'Zinno et al. .* · FDF-DB · Table S1, sheet \d+, row \d+')
                self.assertNotIn(p['sourceUrl'], p['citation'])
            else:
                self.assertIn(p['sourceUrl'], p['citation'])
            self.assertTrue(p['coordinateUrl'].startswith(('https://en.wikipedia.org/wiki/', atlas.NE, 'https://www.wikidata.org/wiki/Q1020794')))
            self.assertEqual('duration' not in p, p['timeGroup'] == 'Unknown')
            self.assertEqual('extraLabel' in p, 'extraUrl' in p)
            self.assertTrue(date.fromisoformat(p['verified']))
            self.assertIn(p['substrate'], {'Milk', 'Grain', 'Beans', 'Plants', 'Seafood', 'Other'})
            for field in ('context', 'process', 'ingredients', 'localName'):
                self.assertTrue(p[field].strip())
            for key, value in p.items():
                if key.endswith('Url'):
                    self.assertTrue(re.fullmatch(r'https://[^\s]+', value))

    def test_mafil_spanish_name_and_place_have_distinct_sources(self):
        row = next(p for p in self.rows if p['recordId'] == 'chicha-mafil')
        self.assertEqual(row['localName'], 'Chicha de manzana')
        self.assertEqual(row['extraUrl'], 'https://es.wikipedia.org/wiki/Sidra')
        self.assertIn('Spanish Wikipedia', row['extraLabel'])
        self.assertEqual(row['sourceUrl'], 'https://en.wikipedia.org/wiki/Chicha')
        self.assertEqual(row['coordinateUrl'], 'https://en.wikipedia.org/wiki/M%C3%A1fil')

    def test_reported_units(self):
        self.assertEqual(atlas.time_group(''), 'Unknown')
        self.assertEqual(atlas.time_group('Batter · overnight'), 'Hours / overnight')
        self.assertEqual(atlas.time_group('Traditional · 1–5 days'), 'Days')
        self.assertEqual(atlas.time_group('Variable · days to months'), 'Mixed units')
        with self.assertRaises(ValueError):
            atlas.time_group('unclear')

    def test_inventory_counts_and_baseline_identity(self):
        original = list(atlas.baseline())
        self.assertEqual(len(original), 100)
        for f, actual in zip(original, self.features):
            for field in ('recordId', 'foodId', 'localName', 'sourceUrl', 'citation', 'duration', 'process'):
                self.assertEqual(f['properties'].get(field), actual['properties'].get(field))
        self.assertEqual(Counter(p['kind'] for p in self.rows),
                         dict(product=471, family=12, variety=7, tradition=731))
        self.assertEqual(Counter(p['precision'] for p in self.rows),
                         dict(country=659, region=542, locality=20))
        self.assertEqual(len({r['ref'] for r in atlas.rows('inventory')}), 940)
        self.assertEqual(len({r['recordId'] for r in self.rows}), len(self.features))

    def test_merged_products_and_geography_holds(self):
        foods = {p['foodId']: p for p in self.rows}
        for food, alias, citation in [('murianengo', 'Moncenisio', 'sheet 5, row 96'),
                                      ('ragusano', 'Caciocavallo ragusano', 'sheet 3, row 118')]:
            self.assertIn(alias, foods[food]['aliases'])
            self.assertIn(citation, foods[food]['citation'])
            self.assertIn('extraUrl', foods[food])
        self.assertFalse({'moncenisio', 'blu-del-moncenisio', 'caciocavallo-ragusano',
                          'cosacavaddu-ibleo', 'silter-della-val-camonica', 'toma-of-basilicata',
                          'spaetlese', 'trockenbeerenauslese', 'eiswein', 'schilfwein',
                          'gnuchi', 'coleraine-cheddar', 'fivemiletown-cheddar-range'} & foods.keys())
        self.assertTrue({'silter', 'toma-lucana'} <= foods.keys())
        self.assertFalse(any(r['ref'].startswith('S4.') for r in atlas.rows('inventory')))

    def test_names_require_record_specific_evidence(self):
        for row in atlas.rows('inventory'):
            key = (row['ref'], row['anchor'][:2])
            record = row['foodId'] + '-' + row['anchor'].lower()
            p = self.by_record[record]
            self.assertEqual(p['localName'], atlas.LOCAL_NAMES.get(key, p['foodName']), record)
            if row['ref'] == 'F127':
                self.assertEqual(p['aliases'], ['Colombian Champus'] if p['country']=='CO' else [])
                self.assertEqual(p['localName'], 'Champús')
            if row['ref'] == 'F170':
                self.assertEqual('黑茶' in p['aliases'], p['country']=='CN')
                self.assertEqual(p['language'], 'zh' if p['country']=='CN' else 'und')
        hama = self.by_record['hamanatto-jp']
        self.assertEqual(hama['localName'], '浜納豆')
        self.assertNotIn('葛納豆', hama['aliases'])
        self.assertEqual(hama['extraUrl'], 'https://ymy.co.jp/hamanatto.php')

    def test_quality_gates(self):
        first = self.features[0]
        for changes in [dict(language='?'), dict(foodId='Bad ID'), dict(aliases='text'),
                        dict(sourceUrl='http://unsafe'), dict(parentId='missing')]:
            with self.assertRaises(ValueError):
                atlas.validate([{**first, 'properties': {**first['properties'], **changes}}])
        with self.assertRaises(ValueError):
            atlas.validate([first, first])
        with self.assertRaises(ValueError):
            atlas.validate([first, {**first, 'properties': {**first['properties'],
                            'recordId':'new-injera', 'foodId':'new', 'foodName':'Ínjera'}}])

    def test_reviewed_regional_import(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'test').mkdir()
            row = dict(id='test-one', foodId='example', kind='tradition', parentId='', name='Ex',
                       language='es', aliases='[]', country='ES', region='Region', locality='',
                       precision='region', lat='', lon='', placeSource='https://example.org/place',
                       category='Cereals', description='Test', attributes='{}', sourceTitle='Example',
                       sourceUrl='https://example.org/test', rights='ledger', verifiedOn='2026-12-27', uncertainty='')
            with (root/'test/fermentation.csv').open('w') as stream:
                w = csv.DictWriter(stream, fieldnames=row)
                w.writeheader()
                w.writerow(row)
            anchors = {a['anchor']:a for a in atlas.rows('anchors')}
            approval = dict(foodName='Example', substrate='Grain', rights='ledger',
                            licence=atlas.BY, sha256=atlas.fingerprint(row))
            self.assertFalse(list(atlas.regional(root, anchors, {})))
            entry, = atlas.regional(root, anchors, {'test-one':approval})
            self.assertEqual(entry['properties']['precision'], 'country')
            self.assertIn('Region', entry['properties']['context'])
            atlas.validate([entry])
            evidence = {**approval, 'attachTo':'test-one', 'directory':'test'}
            self.assertFalse(list(atlas.regional(root, anchors, {'test-one':evidence}, [entry])))
            self.assertEqual(entry['properties']['evidence'][0]['place'], 'Region')
            self.assertEqual(entry['properties']['evidence'][0]['url'], row['sourceUrl'])
            with self.assertRaises(ValueError):
                list(atlas.regional(root, anchors, {'test-one':{**approval,'sha256':'stale'}}))

    def test_geography(self):
        for name, xy in [('chicha-de-yamor',[-78.2667,0.2333]),('faaqassaeq',[-160.3783,59.0704]),
                         ('shaoxing-jiu',[120.5681,30.0023])]:
            f = next(f for f in self.features if f['properties']['foodId']==name)
            self.assertEqual(f['geometry']['coordinates'], xy)
            self.assertEqual(f['properties']['precision'],'locality')


class ReleaseSize(unittest.TestCase):
    def test_complete_utf8_root_budget(self):
        from unittest.mock import patch
        snapshot = dict(type='FeatureCollection', features=[], label='é')
        base = len(json.dumps(snapshot, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
        with TemporaryDirectory() as tmp:
            target = Path(tmp) / atlas.OUT.name
            with patch.object(atlas, 'OUT', target), patch.object(atlas, 'snapshot', return_value=snapshot):
                for size in (3_999_999, 4_000_000, 4_000_001):
                    with self.subTest(size=size):
                        snapshot['label'] = 'é' + 'x' * (size - base)
                        if size <= 4_000_000:
                            atlas.build_fermentation_atlas()
                            self.assertEqual(target.stat().st_size, size)
                            self.assertEqual(json.loads(target.read_bytes()), snapshot)
                        else:
                            # A changed export would reveal premature replacement before the root check.
                            export = target.with_name('fermentation-atlas-mangareva.json')
                            export.write_bytes(b'previous export')
                            target.write_bytes(b'previous root')
                            with self.assertRaisesRegex(ValueError, '4,000,001 bytes, exceeds 4,000,000'):
                                atlas.build_fermentation_atlas()
                            self.assertEqual(target.read_bytes(), b'previous root')
                            self.assertEqual(export.read_bytes(), b'previous export')

    def test_other_download_budget_includes_final_newline(self):
        from unittest.mock import patch
        with TemporaryDirectory() as tmp:
            target = Path(tmp) / atlas.OUT.name
            export = target.with_name('evidence.json')
            payload = b'"' + b'x' * 2_999_998 + b'"'

            def stage(_, directory):
                (directory / target.name).write_bytes(b'{}')
                (directory / export.name).write_bytes(payload)

            with patch.object(atlas, 'OUT', target), patch.object(atlas, 'records', return_value=[]), \
                    patch.object(atlas, 'write_release', stage):
                atlas.build_fermentation_atlas()
                self.assertEqual(export.read_bytes(), payload)
                target.write_bytes(b'previous root')
                payload += b'\n'
                with self.assertRaisesRegex(ValueError, '3,000,001 bytes, exceeds 3,000,000'):
                    atlas.build_fermentation_atlas()
                self.assertEqual(target.read_bytes(), b'previous root')
                self.assertEqual(export.read_bytes(), payload[:-1])
