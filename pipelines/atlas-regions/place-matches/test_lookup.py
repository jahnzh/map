import datetime
import unittest

from lookup import Lookup, read_csv


class TestLookup(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = Lookup()

    def test_integrity(self):
        self.assertEqual(len(self.db.places), len(read_csv('places.csv')))
        self.assertEqual(len(self.db.matches), len(read_csv('matches.csv')))
        used = set()
        for match in self.db.matches.values():
            records, reason = self.db.resolve(match)
            self.assertEqual(bool(records), bool(match['basis']))
            self.assertNotEqual(bool(records), bool(reason))
            for place in records:
                self.assertEqual(match['country'], place['country'])
                self.assertTrue(place['adminCodes'].startswith(place['country']))
                self.assertLessEqual(abs(float(place['displayLat'])), 90)
                self.assertLessEqual(abs(float(place['displayLon'])), 180)
                self.assertLessEqual(datetime.date.fromisoformat(place['modified']),
                                     datetime.date.fromisoformat(place['retrieved']))
                used.add(place['placeId'])
        self.assertEqual(used, self.db.places.keys())

    def ids(self, country, region, locality=''):
        places, _ = self.db.resolve(dict(country=country, region=region, locality=locality,
                                         precision='locality' if locality else 'region'))
        return [p['placeId'] for p in places]

    def test_scoped_names(self):
        self.assertEqual(self.ids('CN', '浙江省', '绍兴市'), ['geonames:1795854'])
        self.assertEqual(self.ids('IN', 'Meghalaya'), ['geonames:1263207'])
        self.assertEqual(self.ids('JP', '北海道', '松前町'), ['geonames:2129281'])
        self.assertEqual(self.ids('JP', '愛媛県', '松前町'), [])
        self.assertEqual(self.ids('KR', '경상도'), ['geonames:12908612'])
        self.assertEqual(self.ids('KP', '평안도'), [])
        self.assertEqual(self.ids('IN', 'മലബാർ'), [])
        self.assertEqual(self.ids('IN', 'കേരള'), self.ids('IN', 'Kerala'))

    def test_putian_suppression_is_scoped(self):
        self.assertEqual(self.ids('CN', '福建', '莆田'), [])
        self.assertEqual(self.ids('CN', '莆田地区'), [])
        self.assertEqual(self.ids('CN', '福建', '建瓯市'), ['geonames:1806166'])
        self.assertNotIn('geonames:1798445', self.db.places)

    def test_homonyms(self):
        from gazetteer import AdminIndex
        rows = []
        for parent, number in [('12', '1'), ('05', '2')]:
            rows.append([number, '松前町', 'Matsumae', '', '0', '0', 'A', 'ADM3',
                         'JP', '', parent, '001', '002', '', '', '', '', '', '2026-01-01'])
        index = AdminIndex(rows, '2026-12-29')
        self.assertIsNone(index.find('JP', 'ADM3', '松前町')[0])
        self.assertIsNone(index.find('JP', 'ADM3', '松前町', parent='JP.1')[0])
        self.assertIsNone(index.find('JP', 'ADM3', '松前町', code='001')[0])
        self.assertIsNone(index.find('JP', 'ADM2', '松前町')[0])
        place, reason = index.find('JP', 'ADM3', '松前町', parent='JP.12', code='002')
        self.assertEqual(reason, '')
        self.assertEqual(place['placeId'], 'geonames:1')

    def test_three_reconciled_rows(self):
        self.assertEqual(self.ids('JP', '', '銀座'), ['geonames:1863623'])
        self.assertEqual(self.ids('ID', '', 'Solo'), ['geonames:1625811'])
        self.assertEqual(self.ids('ID', '', 'Cianjur'), ['geonames:6578896'])
        self.assertEqual(self.ids('ID', '', 'Madiun'), [])

    def test_second_pass(self):
        expected = {
            ('CN', '中國大陸'): 'wikidata:Q19188',
            ('IN', 'Malwa'): 'wikidata:Q550691',
            ('IN', 'North Karnataka'): 'wikidata:Q11156727',
            ('IN', 'Tulu Nadu'): 'wikidata:Q3236650',
            ('JP', '留萌地方'): 'geonames:7419421',
            ('JP', '鳥取県', '鳥取市福部町'): 'wikidata:Q5507614',
            ('TH', 'ภาคเหนือ'): 'wikidata:Q750014',
            ('UZ', 'Fargʻona vodiysi'): 'wikidata:Q486324',
            ('VN', 'miền Bắc Việt Nam'): 'wikidata:Q2428694',
            ('VN', 'miền Nam Việt Nam'): 'wikidata:Q2289221',
            ('VN', 'miền nam Việt Nam'): 'wikidata:Q2289221',
        }
        for scope, place_id in expected.items():
            with self.subTest(scope=scope):
                self.assertEqual(self.ids(*scope), [place_id])
                place = self.db.places[place_id]
                self.assertEqual(place['displayPrecision'], 'representative-area')
                self.assertIn(scope[-1], place['localNames'].split('|'))
        self.assertEqual(self.ids('JP', '鳥取県', '福部駅'), [])
        self.assertEqual(self.ids('JP', '東京'), [])
        self.assertEqual(self.ids('KP', '함경도'), [])
        self.assertEqual(self.ids('UZ', 'Chirchiq vohasi'), [])
        for country in ('TH', 'VN', 'CN', 'UZ'):
            self.assertEqual(self.db.resolve(dict(country=country, region='', locality='',
                                                  precision='country')), ((), 'Country only'))

    def test_source_manifest(self):
        manifest = read_csv('wikidata.csv')
        ids = {'wikidata:' + s['qid'] for s in manifest}
        self.assertEqual(len(ids), len(manifest))
        self.assertEqual(ids, {i for i in self.db.places if i.startswith('wikidata:')})
        for source in manifest:
            place = self.db.places['wikidata:' + source['qid']]
            self.assertEqual(place['country'], source['country'])
            self.assertIn('CC0', place['attribution'])
            self.assertEqual(source['url'], 'https://www.wikidata.org/wiki/Special:EntityData/'
                             + source['qid'] + '.json?revision=' + source['revision'])

    def test_reporting_areas(self):
        areas = {
            '天津市和平区': 'CN.28.', '上海市嘉定区': 'CN.23.',
            '临沂市沂水县': 'CN.25.3713.', '临沂市兰山区': 'CN.25.3713.',
            '上海市浦东新区': 'CN.23.', '四川省三台县': 'CN.32.5107.',
            '北京市海淀区': 'CN.22.', '山西省襄汾县': 'CN.24.1410.',
            '四川省合江县': 'CN.32.5105.',
        }
        for name, parent in areas.items():
            with self.subTest(name=name):
                pid, = self.ids('CN', name)
                place = self.db.places[pid]
                self.assertTrue(place['adminCodes'].startswith(parent))
                self.assertEqual(place['type'], 'ADM3')
                self.assertEqual(place['displayPrecision'], 'representative-area')
                self.assertEqual(self.ids('CN', '', name), [])
        self.assertEqual(self.ids('CN', '和平区'), [])
        self.assertEqual(self.ids('CN', '兰陵县卞庄街道'), ['wikidata:Q10909647'])
        self.assertEqual(self.ids('CN', '兰陵县', '磨山镇'), ['wikidata:Q14797231'])
        self.assertEqual(self.ids('CN', '兰陵县', '卞庄街道'), [])
        self.assertEqual(self.ids('CN', '', '浙江省金华市'), self.ids('CN', '浙江', '金華'))

    def test_follow_on_scope(self):
        self.assertEqual(self.ids('IN', 'ಕರ್ನಾಟಕ'), self.ids('IN', 'Karnataka'))
        self.assertEqual(self.ids('IN', 'South India'), self.ids('IN', 'தென்னிந்தியா'))
        self.assertEqual(self.ids('KR', '제주도'), ['wikidata:Q29151'])
        for name in ('전라도', '충청도'):
            pid, = self.ids('KR', name)
            self.assertEqual(self.db.places[pid]['type'], 'RGN')
        for country, region in [('JP', '三隈川、大野川流域'), ('KR', '서울·경기')]:
            match = self.db.matches[country, region, '', 'region']
            self.assertEqual(match['placeIds'], '')
            self.assertIn('Composite', match['reason'])

    def test_western_scope(self):
        area_ids = {
            ('DE', 'Göppingen'): 'geonames:2919053',
            ('DE', 'Altkreis Schwäbisch Gmünd'): 'wikidata:Q1803457',
            ('DE', 'Region Hannover'): 'geonames:3221033',
            ('DE', 'Bayern', 'Hof'): 'geonames:6556728',
            ('DE', 'Franken', 'Wallenfels'): 'geonames:6558321',
            ('IT', 'Salento'): 'geonames:3168677',
            ('IT', 'Südtirol'): 'geonames:3181912',
            ('IT', 'Province of Perugia'): 'geonames:3171179',
            ('IT', 'Umbria', 'Spoleto'): 'geonames:6541116',
            ('ES', 'Galicia', 'San Cristovo de Cea'): 'geonames:3110731',
            ('PT', '', 'Valpaços'): 'geonames:8010648',
            ('TR', 'Trabzon'): 'geonames:738647',
        }
        for scope, place_id in area_ids.items():
            with self.subTest(scope=scope):
                self.assertEqual(self.ids(*scope), [place_id])
                place = self.db.places[place_id]
                self.assertEqual(place['displayPrecision'], 'representative-area')
                for field in ('attribution', 'sourceUrl', 'retrieved', 'modified', 'type'):
                    self.assertTrue(place[field])
        self.assertEqual(self.ids('DE', '', 'Göppingen'), [])
        self.assertEqual(self.ids('TR', 'Trabzon', 'Vakfıkebir'), [])
        self.assertEqual(self.ids('IT', '', 'Milano'), self.ids('IT', 'Lombardia', 'Milano'))
        for country, region in [('DE', 'um Frankfurt herum'), ('TN', 'Southern Tunisia'),
                                ('PL', 'Carpathians'), ('ES', 'Mungia area, Basque Country')]:
            match = self.db.matches[country, region, '', 'region']
            self.assertEqual(match['placeIds'], '')
            self.assertTrue(match['reason'])

    def test_polish_provinces(self):
        regions = [m for k, m in self.db.matches.items() if k[0] == 'PL' and k[3] == 'region']
        units = [p for m in regions for p in self.db.resolve(m)[0]]
        self.assertEqual(len({p['adminCodes'] for p in units}), 16)
        self.assertTrue(all(p['type'] == 'ADM1' for p in units))
        self.assertEqual(self.ids('PL', 'łódzkie'), ['geonames:3337493'])
        self.assertEqual(self.ids('PL', 'lubelskie'), ['geonames:858785'])
        self.assertEqual(self.ids('PL', 'lubuskie'), ['geonames:3337494'])

    def test_settlement_credits_and_observation_scope(self):
        publications = {r['publication']: r for r in read_csv('settlement_publications.csv')}
        evidence = read_csv('settlement_evidence.csv')
        self.assertEqual(len(evidence), 13)
        supported = set()
        for row in evidence:
            article = publications[row['publication']]
            self.assertTrue(all(article.values()))
            self.assertTrue(row['referenceUrl'].startswith('https://'))
            places, reason = self.db.resolve(row)
            if row['country'] == 'MX':
                self.assertEqual(row['scope'], 'Producer interview community')
            if reason:
                self.assertIn(row['locality'], {'Joga', 'Quiotepec', 'Jaguapiru'})
                self.assertFalse(row['ADM1'] or row['ADM2'])
                continue
            place, = places
            self.assertEqual(place['displayPrecision'], 'representative-settlement')
            self.assertIn(place['type'], {'PPL', 'PPLA2'})
            self.assertTrue(row['ADM1'] and row['ADM2'])
            supported.add(place['placeId'])
        self.assertEqual(len(supported), 10)

    def test_settlement_ambiguity(self):
        self.assertEqual(self.ids('MX', 'Puebla', 'Coxcatlán'), ['geonames:3530150'])
        self.assertEqual(self.ids('MX', 'San Luis Potosí', 'Coxcatlán'), [])
        self.assertEqual(self.ids('MX', 'Oaxaca', 'Quiotepec'), [])
        self.assertEqual(self.ids('NG', 'Ogun · Yewa North', 'Joga'), [])
        self.assertEqual(self.ids('NG', 'Ogun · Yewa North', 'Iboro'), ['geonames:2339204'])
        self.assertEqual(self.ids('BR', 'Dourados, Mato Grosso do Sul', 'Jaguapiru'), [])
        self.assertEqual(self.ids('BR', 'Mato Grosso', 'Barra do Bugres'), [])
        pid, = self.ids('AR', 'Jujuy', 'Maimara')
        self.assertEqual(self.db.places[pid]['name'], 'Maimará')

    def test_boundary_holes_and_islands(self):
        from settlement_check import contains
        polygons = dict(type='MultiPolygon', coordinates=[
            [[[0, 0], [6, 0], [6, 6], [0, 6], [0, 0]],
             [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]]],
            [[[8, 0], [10, 0], [10, 2], [8, 2], [8, 0]]],
        ])
        self.assertTrue(contains(polygons, 1, 1))
        self.assertTrue(contains(polygons, 9, 1))
        self.assertFalse(contains(polygons, 3, 3))
        self.assertFalse(contains(polygons, 7, 1))
