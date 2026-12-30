#!/usr/bin/env python3
"""Build the curated baseline and reviewed inventory offline.
FermDB (28 Dec 2026), Zinno et al. Table S1 and Guerra et al. (29 Dec 2026)
are CC BY 4.0. Natural Earth labels (28 Dec) are public domain.
Latin America and Caribbean (30 Dec 2026) adds 22 associations and 28 notes
under CC BY 4.0, plus one Shuar note under CC BY 3.0. Full URLs and credits
are in atlas-regions/latin-america/*-sources.csv.
Barbados historical summaries and the separate Puerto Rico CC BY-SA 4.0
adaptation use the same directory's source ledgers (30 December 2026).
Cuban historical editions and separately credited Spanish Wikipedia records
for eastern Cuba and El Seibo use cuba-history and island-accounts there.
Pichardo (1836) and Knapp (1920) summaries checked 30 December 2026.
See cuba-history and grenada source ledgers for public domain scope.
Haiti project facts and ILO terms checked 30 December 2026 in haiti-sources.csv.
Flexner, p. 76, https://pacificarchaeology.org/index.php/journal/article/view/347
checked 2026-12-30, CC BY 4.0. Historical summary in mangareva.csv.
Wiktionary, Wikipedia and Wikivoyage (CC BY-SA 4.0) and Awoyale et al. (CC BY 4.0)
checked 30 December 2026. URLs and notices in atlas-regions/west-africa/{sahel,liberia}-sources.csv.
Central African Wikipedia inventories (CC BY-SA 4.0), checked 30 December 2026.
See atlas-regions/west-africa/central-sources.csv for URLs and notices.
West African studies checked 30 December 2026. CC BY 4.0 credits and URLs in atlas-regions/west-africa/sources.csv.
Regional Wikipedia and Wikivoyage accounts (CC BY-SA 4.0) and the Ouagadougou survey (CC BY 3.0)
checked 30 December 2026. URLs and notices in atlas-regions/west-africa/{regional,ouagadougou}-sources.csv.
West African Wikipedia inventories checked 30 December 2026. CC BY-SA 4.0 URLs in atlas-regions/west-africa/revisions.csv.
Maghreb evidence checked 30 December 2026. URLs and CC BY and CC BY-SA 4.0 credits in atlas-regions/maghreb/sources.csv.
Central Asian evidence checked 30 December 2026. URLs, CC BY and CC BY-SA 4.0 credits in atlas-regions/central-asia/sources.csv.
Southeast Asian culinary evidence checked 30 December 2026. See atlas-regions/southeast-asia/sources.csv and local-sources.csv for article URLs and separate CC BY and CC BY-SA 4.0 notices.
See fermentation-atlas/README.md for URLs, pinned editions and transformations.

Retrieved 2026-12-27. English Wikipedia contributors, https://en.wikipedia.org/wiki/
+ article in each CSV (food facts and place header coordinates respectively).
Additional ja: entries use Japanese Wikipedia, https://ja.wikipedia.org/wiki/ + title.
Máfil local label: Spanish Wikipedia contributors, https://es.wikipedia.org/wiki/Sidra
(Chile, 2026-12-27). Original summaries and classifications, rounded coordinates. Data CC BY-SA 4.0,
https://creativecommons.org/licenses/by-sa/4.0/ under section 7 of
https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en. No media reused.
Frontiers papers (full URLs in PAPERS, also checked 2026-12-27) are CC BY.
See README for scope, attribution, editorial decisions and refresh instructions.
"""
if __package__:
    from . import atlas_regions
else:
    import atlas_regions

import csv
from importlib import import_module
import hashlib
import json
import re
import unicodedata
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote, unquote

ROOT = Path(__file__).resolve().parent.parent
INPUT = ROOT / 'pipelines/fermentation-atlas'
OUT = ROOT / 'public/data/fermentation-atlas.geojson'
PAPERS = {
    'study': ('Kinema • regional context and time · Kharnaior & Tamang (2022)',
              'https://www.frontiersin.org/journals/microbiology/articles/10.3389/fmicb.2022.868383/full'),
    'review': ('Kimchi • ingredients and standards · Mukherjee et al. (2022)',
               'https://www.frontiersin.org/journals/nutrition/articles/10.3389/fnut.2022.902642/full'),
}


ROOT_MAX_BYTES = 4_000_000
DOWNLOAD_MAX_BYTES = 3_000_000


def snapshot(items):
    # Studio, direct downloads and sibling atlases read a single URL.
    # Never put a partial collection at that address.
    return dict(type='FeatureCollection', features=items, maghrebCredits=maghreb.compact(items))


def rows(name):
    with (INPUT / f'{name}.csv').open(encoding='utf-8', newline='') as stream:
        yield from csv.DictReader(stream)


def wiki(article):
    lang, _, page = article.rpartition(':')
    lang = lang or 'en'
    if lang not in ('en', 'ja', 'es'):
        raise ValueError(article)
    page = unquote(page)
    return page.replace('_', ' '), f'https://{lang}.wikipedia.org/wiki/{quote(page, safe="(),")}'


def time_group(duration):
    """Index the reported units. Never convert a minimum into a typical value."""
    if not duration:
        return 'Unknown'
    units = re.findall(r'hour|overnight|day|week|month|year', duration)
    if not units:
        raise ValueError(duration)
    if len(set(units)) > 1:
        return 'Mixed units'
    return 'Hours / overnight' if units[0] in ('hour', 'overnight') else units[0].title() + 's'


def baseline():
    places = {r['article']: r for r in rows('places')}
    names, seen = {}, set()
    for row in rows('traditions'):
        key, food = row['recordId'], row['foodId']
        if key in seen or not all(re.fullmatch('[a-z0-9]+(-[a-z0-9]+)*', s) for s in (key, food)):
            raise ValueError(key)
        seen.add(key)
        if names.setdefault(food, row['foodName']) != row['foodName']:
            raise ValueError(food)
        place = places[row.pop('anchor')]
        point = [round(float(place[k]), 4) for k in ('longitude', 'latitude')]
        if not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90):
            raise ValueError(place)
        title, source = wiki(row.pop('article'))
        extra = row.pop('additional')
        if extra:
            if extra in PAPERS:
                label, url = PAPERS[extra]
            else:
                name, url = wiki(extra)
                credit = {'ja': 'Japanese account', 'es': 'Local name · Spanish Wikipedia contributors'}
                label = credit.get(extra.rpartition(':')[0], 'Producer') + ' · ' + name
            row.update(extraLabel=label, extraUrl=url)
        row.update(kind='tradition', verified='2026-12-27', place=place['place'],
                   precision=place['precision'], coordinateUrl=wiki(place['article'])[1],
                   timeGroup=time_group(row['duration']), sourceUrl=source,
                   citation=f'Wikipedia contributors · {title} · {source}')
        yield {'type': 'Feature', 'id': key, 'geometry': {'type': 'Point', 'coordinates': point},
               'properties': {k: v for k, v in row.items() if v}}


NE = 'https://github.com/nvkelso/natural-earth-vector/blob/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_'
FERM = 'https://github.com/bokulich-lab/FermDB/blob/eac47170923d63b6063c0f32eda644f2f63f75f1/FermDB_data.tsv'
FDF = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9658602/#app1-nutrients-14-04581'
BY = 'https://creativecommons.org/licenses/by/4.0/'
SA = 'https://creativecommons.org/licenses/by-sa/4.0/'
SUBSTRATES = {'Grain','Beans','Milk','Plants','Seafood','Other'}
KINDS = {'family','variety','tradition','recipe','product','venue'}
LANGUAGES = {
    'ja':'miso natto sake funazushi katsuobushi', 'zh':'puer doubanjiang douchi suan-cai',
    'ko':'kimchi doenjang gochujang makgeolli', 'th':'pla-ra khao-mak', 'ar':'fesikh',
    'am':'tella tej', 'hy':'matzoon', 'mn':'kumis', 'el':'feta', 'ne':'gundruk',
    'vi':'fish-sauce nem-chua', 'is':'hakarl skyr', 'es':'curtido chicha chicha-de-jora masato',
    'mi':'rewena', 'sv':'filmjolk surstromming', 'fr':'roquefort camembert gruyere',
    'it':'gorgonzola parmigiano-reggiano', 'fi':'sahti viili', 'nl':'gouda',
}


def baseline_category(p):
    if p['foodId'] in ('iru','garum','fish-sauce','gochujang','doenjang','miso','doubanjiang','bagoong'):
        return 'Condiments'
    if p['foodId'] in ('garri','attieke','poi'):
        return 'Roots'
    if p['process'] == 'Brewing':
        return 'Beverages'
    if p['process'] == 'Cheese ripening':
        return 'Cheese'
    return {'Plants':'Vegetables & plants', 'Grain':'Cereals', 'Milk':'Dairy', 'Beans':'Legumes',
            'Seafood':'Fish & seafood', 'Other':'Meat'}[p['substrate']]


def anchor_fields(a):
    file = {'locality':'10m_populated_places_simple', 'region':'10m_admin_1_states_provinces_lakes',
            'country':'50m_admin_0_countries'}[a['precision']]
    return dict(place=a['place'], country=a['country'], continent=a['continent'], precision=a['precision'],
                coordinateUrl=NE + file + '.geojson', coordinateCredit='Natural Earth')


def feature(p, lon, lat):
    point = [round(float(lon),4), round(float(lat),4)]
    if not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90):
        raise ValueError(p['recordId'])
    return dict(type='Feature', id=p['recordId'], geometry=dict(type='Point', coordinates=point), properties=p)


def curated(anchors):
    codes = {r['article']:r['country'] for r in rows('baseline')}
    language = {food:lang for lang, foods in LANGUAGES.items() for food in foods.split()}
    for f, original in zip(baseline(), rows('traditions'), strict=True):
        p = f['properties']
        code = codes[original['anchor']]
        continent = anchors[code]['continent'] if code else ('Asia' if p['place']=='Korea' else 'Africa')
        lang = {'injera-eritrea':'ti', 'injera-ethiopia':'am',
                'rye-sourdough-moscow':'ru','rye-sourdough-denmark':'da',
                'rye-sourdough-westphalia':'de'}.get(f['id'],language.get(p['foodId'],'und'))
        p.update(country=code, continent=continent, language=lang, category=baseline_category(p),
                 source='Curated', coordinateCredit='Wikipedia contributors', licence=SA)
        shared = {'Asturias':'ES-asturias-spain', 'Gujarat':'IN-gujarat-india',
                  'Lombardy':'IT-lombardia-italy', 'Province_of_Parma':'IT-parma-italy',
                  'Yunnan':'CN-yunnan-people-s-republic-of-china', 'Greenland':'GL',
                  'Amhara_Region':'ET-amhara-ethiopia', 'Chiapas':'MX-chiapas-mexico'}
        if p['precision'] == 'country' or original['anchor'] in shared:
            a = anchors[shared.get(original['anchor'], code)]
            p['legacyUrl'] = p['coordinateUrl']
            p['legacyPlace'] = p['place']
            p.update(anchor_fields(a))
            if code == 'GL':
                p['precision'] = 'region'
            f = feature(p, a['lon'], a['lat'])
        yield f


# Only attested names are displayed as local. Search synonyms have no
# geographical implication, even when a source lists several scripts.
LOCAL_NAMES = {
    ('F463', 'RU'): 'ряженка', ('F463', 'BY'): 'ражанка', ('F463', 'UA'): 'ряжанка',
    ('F527', 'JP'): '沢庵', ('F527', 'KR'): '단무지',
    ('F601', 'SK'): 'Žinčica', ('F601', 'CZ'): 'Žinčice', ('F601', 'PL'): 'Żentyca',
    ('F170', 'CN'): '黑茶', ('F213', 'JP'): '浜納豆', ('F330', 'CN'): '馒头',
    ('F17', 'JP'): '甘酒', ('F33', 'ET'): 'አይብ', ('F107', 'KR'): '청국장',
    ('F242', 'KR'): '젓갈', ('F300', 'MM'): 'လက်ဖက်', ('F340', 'KR'): '메주',
    ('F351', 'JP'): '味醂', ('F464', 'KR'): '새우젓', ('F502', 'KR'): '소주',
}


def inventory(anchors):
    for row in rows('inventory'):
        a = anchors[row.pop('anchor')]
        ref = row.pop('ref')
        ferm = ref.startswith('F')
        if ferm:
            source = 'FermDB'
            label = f'Hernández-Velázquez et al. · FermDB · record {int(ref[1:])+1}'
            url = FERM
        else:
            source = 'Dairy inventory'
            sheet, line = ref[1:].split('.')
            label = f'Zinno et al. (2022) · FDF-DB · Table S1, sheet {sheet}, row {line}'
            url = FDF
        aliases = json.loads(row.pop('aliases'))
        if ref == 'S5.127':
            label += ' and sheet 5, row 96'
            row.update(extraLabel='Regione Piemonte · Murianengo o Moncenisio',
                       extraUrl='https://www.piemonteagri.it/qualita/it/prodotti/formaggi/672-murianengo-o-moncenisio')
        if ref == 'S5.318':
            label += ' and sheet 3, row 118'
            row.update(extraLabel='Consorzio Ragusano · Scheda tecnica, p. 1',
                       extraUrl='https://www.consorzioragusanodop.it/wp-content/uploads/2025/03/Scheda-tecnica.pdf')
        if ref == 'F213':
            row.update(extraLabel='Japanese name · ヤマヤ醤油',
                       extraUrl='https://ymy.co.jp/hamanatto.php')
        if ref == 'F330':
            aliases.extend(['馒头','饅頭'])
            row.update(language='zh', extraLabel='Chinese name · Wikipedia contributors · CC BY-SA 4.0',
                       extraUrl='https://zh.wikipedia.org/wiki/%E9%A6%92%E5%A4%B4')
        if ref == 'F127':
            row.update(extraLabel='Guerra et al. (2022) · §2.3.2 · CC BY 4.0',
                       extraUrl='https://doi.org/10.3390/foods11131854')
        if ref in ('F34','F35'):
            row['parentId'] = 'bagoong'
        if ref in ('F367','F464'):
            row['parentId'] = 'jeotgal'
        row.update(anchor_fields(a))
        local = LOCAL_NAMES.get((ref, row['country']))
        if local and local not in aliases:
            raise ValueError(f'{ref}: local name missing from source labels')
        row.update(recordId=f"{row['foodId']}-{a['anchor'].lower()}", verified='2026-12-29',
                   source=source, sourceUrl=url, citation=label, licence=BY,
                   localName=local or row['foodName'], aliases=aliases, timeGroup='Unknown')
        if not row['context']:
            row['context'] = ('The dairy inventory lists this product here. Its specific method is unverified.'
                              if not ferm else 'FermDB lists this association. Ingredients vary across accounts.')
        yield feature(row, a['lon'], a['lat'])


ARTICLES = {
    'ecu': ('Guerra et al. (2022)', '10.3390/foods11131854'),
    'mex': ('Ojeda-Linares et al. (2021)', '10.3390/foods10102390'),
    'hawaz': ('Hawaz et al. (2025)', '10.1111/1541-4337.70137'),
    'fentie': ('Fentie et al. (2020)', '10.3390/foods9121781'),
}


def reviews(anchors):
    for row in rows('reviews'):
        author, doi = ARTICLES[row.pop('article')]
        locator = row.pop('locator')
        url = 'https://doi.org/' + doi
        for anchor in row['anchors'].split():
            p = {k:v for k,v in row.items() if k != 'anchors' and v}
            if anchor == 'EC-otavalo':
                a = dict(lon=-78.2667, lat=0.2333)
                p.update(place='Otavalo, Ecuador', precision='locality', country='EC', continent='South America',
                         coordinateCredit='Wikidata P625 · CC0',
                         coordinateUrl='https://www.wikidata.org/wiki/Q1020794?oldid=2575269684')
            else:
                a = anchors[anchor]
                p.update(anchor_fields(a))
            if p['foodId'] in ('areke','keribo','korefe','booka','shamita','cheka','borde'):
                p.update(extraLabel='Mulaw et al. (2025) · Table 1',extraUrl='https://doi.org/10.3389/fnut.2025.1519547')
            aliases = {'orubisi':['Amarwa'], 'denge':['Dengclua'], 'areke':['Areki'],
                       'chicha-de-yamor':['Seven-grains chicha']}.get(p['foodId'],[])
            p.update(recordId=p['foodId']+'-'+anchor.lower(), source='Regional reviews',
                     verified='2026-12-29', sourceUrl=url, licence=BY, citation=f'{author} · {locator} · {url}',
                     localName=p['foodName'], aliases=aliases, kind='variety' if p.get('parentId') else 'tradition',
                     process='Brewing' if p['category']=='Beverages' else 'Unspecified', timeGroup='Unknown')
            yield feature(p,a['lon'],a['lat'])


def fingerprint(row):
    return hashlib.sha256(json.dumps(row, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def regional(directory, anchors, approvals, existing=None):
    """Only explicitly reviewed IDs with ledger, licence and attribute mapping enter the build."""
    targets = {f['id']:f['properties'] for f in existing or []}
    for path in sorted(directory.glob('*/fermentation.csv')):
        with path.open(encoding='utf-8-sig', newline='') as stream:
            for r in csv.DictReader(stream):
                if r['id'] not in approvals:
                    continue
                approval = approvals.pop(r['id'])
                # Cleaned regional exports can retain the ID prefix of an earlier edition.
                directory_ok = (approval['directory'] == path.parent.name if approval.get('directory')
                                else r['id'].startswith(path.parent.name + '-'))
                if (fingerprint(r) != approval['sha256'] or not directory_ok or not r['rights'] or
                        r['rights'] != approval['rights'] or not r['placeSource'].startswith('https://')):
                    raise ValueError(r['id'])
                attrs = json.loads(r['attributes'])
                aliases = json.loads(r['aliases'])
                if (not isinstance(attrs, dict) or not isinstance(aliases, list) or
                        bool(r['lat']) != bool(r['lon']) or not r['sourceTitle'].strip() or
                        date.fromisoformat(r['verifiedOn']) > date.today() or
                        not all(isinstance(attrs.get(k,''),str) for k in ('ingredients','process'))):
                    raise ValueError(r['id'])
                if approval.get('attachTo'):
                    target = targets[approval['attachTo']]
                    if (target['country'] != r['country'] or target['foodId'] != (approval.get('canonicalId') or r['foodId'])
                            or not r['sourceUrl'].startswith('https://') or not approval['licence'].startswith('https://')):
                        raise ValueError(r['id'])
                    target.setdefault('evidence', []).append(dict(label=r['sourceTitle']+' · '+r['name'],
                        url=r['sourceUrl'], licence=approval['licence'], placeUrl=r['placeSource'],
                        verified=r['verifiedOn'], place=r['locality'] or r['region'] or r['country']))
                    target['aliases'] = list(dict.fromkeys([*target.get('aliases',[]),r['name'],*aliases]))
                    continue
                a = anchors[r['country']]
                place = r['locality'] or r['region'] or a['place']
                if r['lat']:
                    if r['precision'] == 'venue' and r['kind'] != 'venue':
                        raise ValueError(r['id'])
                    if r['precision'] == 'locality' and not r['locality']:
                        raise ValueError(r['id'])
                    point = [r['lon'], r['lat']]
                    geography = dict(place=place, precision=r['precision'], continent=a['continent'],
                                     country=r['country'], coordinateUrl=r['placeSource'], coordinateCredit=r['rights'])
                else:
                    if r['precision'] == 'unknown':
                        raise ValueError(r['id']+' needs a reviewed location')
                    if approval.get('anchor'):
                        a = anchors[approval['anchor']]
                        if a['country'] != r['country']:
                            raise ValueError(r['id'])
                    point = [a['lon'], a['lat']]
                    geography = anchor_fields(a)
                p = dict(**geography, recordId=r['id'], foodId=approval.get('canonicalId') or r['foodId'], parentId=r['parentId'],
                         kind=r['kind'], language=r['language'], aliases=aliases,
                         localName=r['name'], foodName=approval['foodName'], category=r['category'],
                         substrate=approval['substrate'], ingredients=attrs.get('ingredients','Unknown'),
                         process=attrs.get('process','Unspecified'), timeGroup='Unknown',
                         context=' '.join([place, r['description'], r['uncertainty']]).strip(),
                         verified=r['verifiedOn'], source='Regional', sourceUrl=r['sourceUrl'],
                         citation=r['sourceTitle']+' · '+r['sourceUrl']+' · '+r['rights'],
                         extraLabel='Place evidence', extraUrl=r['placeSource'], licence=approval['licence'])
                if approval.get('scope') in ('wine-designation','cider-designation'):
                    if r['kind'] != 'product':
                        raise ValueError(r['id'])
                    p.update(category=approval['scope'].split('-')[0].title()+' designations', designation=True)
                yield feature(p,*point)
    if approvals:
        raise ValueError('Missing approved records: '+str(list(approvals)))


def normalized(s):
    return ''.join(c for c in unicodedata.normalize('NFKD',s.casefold()) if c.isalnum())


# Compare family names without replacing a scoped local title.
WEST_TITLES = {
    'wf-ml-sangle': ('ML', 'lakh', 'Sanglé', 'Lakh'),
    'wf-gm-chakery': ('GM', 'degue', 'Chakery', 'Degue'),
    'wf-sn-thiakry': ('SN', 'degue', 'Thiakry', 'Degue'),
    'wf-gm-palm': ('GM', 'palm-wine', 'Palm wine', 'Poyo'),
    'wf-lr-palm': ('LR', 'palm-wine', 'Palm wine', 'Poyo'),
    'wf-gh-brukina': ('GH', 'degue', 'Brukina', 'Degue'),
    'wf-bj-gari': ('BJ', 'garri', 'Gari', 'Garri'),
    'wf-ci-degue': ('CI', 'degue', 'Dègué', 'Degue'),
    'wf-tg-kom': ('TG', 'kenkey', 'Kom', 'Kenkey'),
    'wf-tg-aklui': ('TG', 'aklui', 'Aklui zogbon', 'Aklui'),
    'wf-sl-poyo': ('SL', 'palm-wine', 'Poyo', 'Poyo'),
    'wf-sn-bunuk': ('SN', 'palm-wine', 'bunuk', 'Poyo'),
    'wf-ci-bandji': ('CI', 'palm-wine', 'Bandji', 'Poyo'),
    'wf-gn-tougui': ('GN', 'palm-wine', 'tougui yé', 'Poyo'),
    'wf-tg-deha': ('TG', 'palm-wine', 'Dé-ha', 'Poyo'),
    'wf-gh-nsafufuo': ('GH', 'palm-wine', 'nsafufuo', 'Poyo'),
    'wf-gw-vinho': ('GW', 'palm-wine', 'Vinho de palma', 'Poyo'),
    'wf-ng-mmanya': ('NG', 'palm-wine', 'Mmanya nkwụ', 'Poyo'),
    'wf-ci-tchapalo': ('CI', 'dolo', 'Tchapalo', 'Dolo'),
}


def validate(features):
    ids, foods, associations, labels = set(), {}, set(), {}
    for f in features:
        p = f['properties']
        food, record = p['foodId'], p['recordId']
        if record in ids or not all(re.fullmatch('[a-z0-9]+(-[a-z0-9]+)*',s)
                                    for s in (food,record,p.get('parentId') or food)):
            raise ValueError(record)
        ids.add(record)
        # The Dominican and Puerto Rican forms share a family but have different local titles.
        title = p['foodName']
        if record == 'is-do-mabi':
            if (food, title, p['country']) != ('mauby-bark', 'Mabí', 'DO'):
                raise ValueError(record)
            title = 'Maví'
        if record in WEST_TITLES:
            cc, family, local, title = WEST_TITLES[record]
            if (f['id'], p['country'], food, p['foodName'], p['localName']) != (record, cc, family, local, local):
                raise ValueError(record)
        if food == 'sfenj':
            # The regional titles are not aliases in the other countries.
            regional = {'dz-lesfeng': ('DZ', 'Lesfeng'), 'ly-sfinz': ('LY', 'سفنز'),
                        'ma-sfenj': ('MA', 'Sfenj'), 'tn-bambalouni': ('TN', 'البمبالوني')}
            if regional.get(record) != (p['country'], title) or p['localName'] != title:
                raise ValueError(record)
            title = 'Lesfeng'
        if (foods.setdefault(food, title) != title or p['kind'] not in KINDS or
                p['substrate'] not in SUBSTRATES or p['precision'] not in ('country','region','locality','venue') or
                not re.fullmatch('[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*',p['language']) or
                date.fromisoformat(p['verified']) > date.today() or
                not all(p[k].strip() for k in ('place','category','foodName','citation','context')) or
                not all(re.fullmatch(r'https://[^\s]+',v) for k,v in p.items() if k.endswith('Url') or k=='licence')):
            raise ValueError(record)
        association = (food,p['place'],p['kind'])
        if association in associations or not isinstance(p.get('aliases',[]),list):
            raise ValueError(record)
        associations.add(association)
        unknown = p.get('asia', {}).get('language') == 'en' and not p['localName']
        for label in [p['foodName'], *([] if unknown else [p['localName']]), *p.get('aliases',[])]:
            if not isinstance(label,str) or not label.strip():
                raise ValueError(record)
            identifier = normalized(label)
            # A named designation and a food may be homonyms.
            if p.get('designation'):
                identifier = 'designation:' + identifier
            if identifier == 'fil' and food in {'filmjolk', 'viili'}:
                continue  # Shared Nordic label in the original sources
            if identifier and labels.setdefault(identifier,food) != food:
                raise ValueError((record,label,labels[identifier]))
    for f in features:
        p = f['properties']
        if p.get('parentId') and (p['parentId'] == p['foodId'] or p['parentId'] not in foods):
            raise ValueError(p['recordId'])


nondairy = import_module(atlas_regions.prefix + 'atlas-regions.nondairy.release')
africa = import_module(atlas_regions.prefix + "atlas-regions.africa-foods.release")
latin = import_module(atlas_regions.prefix + "atlas-regions.latin-america.release")
sea = import_module(atlas_regions.prefix + "atlas-regions.southeast-asia.release")
west_africa = import_module(atlas_regions.prefix + "atlas-regions.west-africa.release")
maghreb = import_module(atlas_regions.prefix + "atlas-regions.maghreb.release")
central = import_module(atlas_regions.prefix + "atlas-regions.central-asia.release")


def mangareva(anchors):
    row, = rows('mangareva')
    country = anchors[row['country']]
    key, food, name = row['id'], row['foodId'], row['name']
    if (not all(row.values()) or row['country'] != 'PF' or row['region'] != 'Mangareva Islands'
            or row['licenseUrl'] != 'https://creativecommons.org/licenses/by/4.0/'
            or row['license'] != 'CC BY 4.0' or row['ingredients'] != 'Usually breadfruit'):
        raise ValueError(key)
    credit = f"{row['author']}, {row['publication']}"
    citation = {k: row[k] for k in ('author', 'title', 'publication', 'recordDate', 'firstOnline',
                                    'locator', 'doi', 'sourceUrl', 'articleUrl', 'license',
                                    'licenseUrl', 'changes', 'verifiedOn')}
    citation.update(credit=credit, roles=['Historical food use'], revision='', revisionUrl='',
                    accessUrl='https://doi.org/' + row['doi'])
    place = f"{row['region']}, {country['place']}"
    evidence = {k: row[k] for k in ('id', 'foodId', 'name', 'country', 'region', 'scope',
                                   'description', 'ingredients', 'uncertainty', 'locator')}
    evidence.update(place=place, historical=True, language='und', aliases=[], locality='',
                    precision='region', citations=[citation])
    props = dict(recordId=key, foodId=food, foodName=name, localName=name, language='und',
                 place=place, country=row['country'], continent=country['continent'], precision='region',
                 kind='tradition', category='Vegetables & plants', substrate='Plants',
                 ingredients=row['ingredients'], process='Unspecified', timeGroup='Unknown',
                 context=row['description'], oceania=evidence, verified=row['verifiedOn'],
                 source=credit, sourceUrl=row['sourceUrl'], licence=row['licenseUrl'],
                 citation=f"{credit}, {row['title']}, {row['locator']} {row['sourceUrl']}")
    return dict(type='Feature', id=key, geometry=None, properties=props)


def records():
    anchors = {a['anchor']:a for a in rows('anchors')}
    approved = {r['id']:r for r in rows('approved')}
    features = [*curated(anchors), *inventory(anchors), *reviews(anchors)]
    extra = list(regional(INPUT.parent/'atlas-regions',anchors,approved,features))
    features.extend(sorted(extra, key=lambda f: bool(f['properties'].get('designation'))))
    atlas_regions.apply("fermentation", features, anchors)
    features.extend(nondairy.records(features, anchors))
    africa.apply(features, anchors)
    latin.apply(features, anchors)
    features.append(mangareva(anchors))
    sea.apply(features)
    central.apply(features, sea.local_credit)
    maghreb.apply(features, sea.local_credit)
    west_africa.apply(features)
    validate(features)
    return features


def write_release(items, directory):
    atlas_regions.downloads("fermentation", items, directory)
    nondairy.download(items, directory)
    africa.downloads(items, directory)
    west_africa.download(items, directory)
    latin.downloads(items, directory)
    evidence, = (f['properties']['oceania'] for f in items if 'oceania' in f['properties'])
    download = [dict(recordId=evidence['id'], foodId=evidence['foodId'], evidence=evidence)]
    (directory / 'fermentation-atlas-mangareva.json').write_text(
        json.dumps(download, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n', encoding='utf-8')
    sea.downloads(items, directory)
    central.downloads(items, directory)
    maghreb.downloads(items, directory)
    text = json.dumps(snapshot(items), ensure_ascii=False, separators=(',', ':'))
    (directory / OUT.name).write_bytes(text.encode('utf-8'))


def build_fermentation_atlas():
    items = records()
    # Check the final UTF-8 bytes of every file before replacing any output.
    with TemporaryDirectory(dir=OUT.parent) as staging:
        directory = Path(staging)
        write_release(items, directory)
        files = sorted(directory.iterdir(), key=lambda path: (path.name == OUT.name, path.name))
        for path in files:
            size = path.stat().st_size
            limit = ROOT_MAX_BYTES if path.name == OUT.name else DOWNLOAD_MAX_BYTES
            if size > limit:
                raise ValueError(f'{path.name} is {size:,} bytes, exceeds {limit:,} byte limit')
        for path in files:
            path.replace(OUT.parent / path.name)
    print(f'  ✓ {OUT.name} ({len(items):,} features, {OUT.stat().st_size:,} bytes)')


if __name__ == '__main__':
    build_fermentation_atlas()
