"""Replay pinned, openly licensed food heritage exports. See README.md for terms."""
import argparse
import csv
import hashlib
import io
import json
import re
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
REPORT = HERE.parent / 'raw/fermentation'
CACHE = REPORT / 'cache'
NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_'
FERM = 'https://raw.githubusercontent.com/bokulich-lab/FermDB/eac47170923d63b6063c0f32eda644f2f63f75f1/FermDB_data.tsv'
DAIRY = 'https://pmc-oa-opendata.s3.amazonaws.com/PMC9658602.1/nutrients-14-04581-s001.zip'
COUNTRIES = '50m_admin_0_countries'
REGIONS = '10m_admin_1_states_provinces_lakes'
TOWNS = '10m_populated_places_simple'
FILES = {
    'FermDB_data.tsv': (FERM, 'c8cccf87d060111bfb9c82aded21f2a1bde4fdc925fe06df8d3d894ea721f568'),
    'dairy.zip': (DAIRY, '3f21e8c873fa67809083ab0c84f350c2adeb2177d4cfad53dda6ca0e984bbdf6'),
    COUNTRIES+'.json': (NE+COUNTRIES+'.geojson', '3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb'),
    REGIONS+'.json': (NE+REGIONS+'.geojson', 'ff5e330cf097a639cc413ab849814d605ba76307235e3a9eba5d1aa0491beba1'),
    TOWNS+'.json': (NE+TOWNS+'.geojson', 'fd3fa867a320cbd5c5b6bb5bc550afeec2939fb2cef688e508007282a55ac42f'),
}


def fetch(download):
    for name, (url, digest) in FILES.items():
        path = CACHE / name
        if download and not path.exists():
            CACHE.mkdir(parents=True, exist_ok=True)
            time.sleep(3)
            request = urllib.request.Request(url, headers={'User-Agent': 'FoodAtlas/1.0 (+https://github.com/jahnzh/map)'})
            with urllib.request.urlopen(request, timeout=90) as response:
                content = response.read()
            if hashlib.sha256(content).hexdigest() != digest:
                raise ValueError('Review changed source ' + name)
            path.with_suffix('.part').write_bytes(content)
            path.with_suffix('.part').replace(path)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('Cache mismatch ' + name)


def key(text):
    ascii_name = unicodedata.normalize('NFKD', text.casefold()).encode('ascii', 'ignore').decode()
    return re.sub('[^a-z0-9]+', '-', ascii_name).strip('-')


def write(path, rows):
    with path.open('w', newline='', encoding='utf-8') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def properties(name):
    return [f['properties'] for f in json.loads((CACHE / (name+'.json')).read_bytes())['features']]


# Explicit equivalents for region labels in Table S1. No name-based geocoding.
EQUIVALENTS = {
    'Ligury': 'Liguria', 'Piedmont': 'Piemonte', 'Lombardy': 'Lombardia',
    'Sardinia': 'Sardegna', 'Aosta Valley': "Valle d'Aosta", 'Tuscany': 'Toscana',
    'Puglia': 'Apulia', 'Friuli Venezia Giulia': 'Friuli-Venezia Giulia',
    'lazio': 'Lazio', 'South Tyrol': 'Bozen', 'Trentino': 'Trento',
    'Andalucia': 'Andalucía', 'Aragon': 'Aragón', 'Catalonia': 'Cataluña',
    'Canary Islands': 'Canary Is.', 'Balearic Islands': 'Islas Baleares',
    'Castile and León': 'Castilla y León', 'Castile-La Mancha': 'Castilla-La Mancha',
    'Navarre': 'Foral de Navarra', 'Valencian comunity': 'Valenciana',
    'Acceglio, Piedmont': 'Piemonte', 'Province of Imperia, Ligury': 'Imperia',
}


class Geography:
    def __init__(self):
        self.anchors = {}
        self.countries = {}
        self.codes = {}
        self.areas = properties(REGIONS)
        self.towns = properties(TOWNS)
        for p in properties(COUNTRIES):
            code = p['ISO_A2_EH']
            number = int(p['UN_A3'])
            if number < 0 and code != 'NO':
                continue
            self.codes[578 if code == 'NO' else number] = code
            self.countries[code] = p

    def locate(self, code, area='', town=''):
        country = self.countries[code]
        place = country['NAME_EN']
        precision = 'country'
        lon, lat = country['LABEL_X'], country['LABEL_Y']
        if area or town:
            label = EQUIVALENTS.get(area, area) if area else town
            precision = 'locality' if town else 'region'
            source = self.towns if town else self.areas
            points = [a for a in source if a['iso_a2'] == code and a['name'] == label]
            if not town and code in ('IT', 'ES'):
                group = [a for a in source if a['iso_a2'] == code and a['region'] == label]
                if group:
                    points = group
            if not points or (town and len(points) != 1):
                raise ValueError((code, label, len(points)))
            # Medoid keeps island groups on a sourced land label.
            def distance(p):
                return sum((p['longitude']-q['longitude'])**2 +
                           (p['latitude']-q['latitude'])**2 for q in points)
            p = min(points, key=distance)
            lon, lat = p['longitude'], p['latitude']
            place = label + ', ' + country['NAME_EN']
        anchor = code + ('-' + key(place) if area or town else '')
        continent = country['CONTINENT']
        if code in ('TR', 'CY', 'AM', 'GE', 'AZ'):
            continent = 'Asia'
        row = dict(anchor=anchor, place=place, country=code, continent=continent,
                   precision=precision, lon=round(lon, 4), lat=round(lat, 4))
        if self.anchors.setdefault(anchor, row) != row:
            raise ValueError(anchor)
        return anchor


# Zero-based data records in the pinned TSV, including quoted multiline rows.
# Blocks represent issues which cannot be resolved by the inventory alone.
BASELINE = {9,14,24,32,45,67,78,79,91,111,113,132,137,141,143,146,147,171,172,173,184,
            189,194,195,197,205,209,211,225,233,236,259,264,265,269,273,275,278,279,285,
            289,294,302,325,337,352,364,377,380,387,390,397,428,430,433,442,447,458,466,
            471,475,499,511,514,525,531,534,539,540,543,544,571,588}
OVERLAP = {47,56,150,223,280,321,384,388,418,519,522,530,567}
HOLD = {2,4,28,37,58,68,87,99,103,118,121,154,176,191,193,219,238,261,272,303,311,332,
        395,407,410,412,422,427,444,456,457,508,541,550,559,577,579,593}
# Prefer more precise Table S1 records for these dairy names.
DAIRY_MATCH = {73,94,95,177,323,326,451}
TOWN = {52:'Berlin', 71:'Madiun', 167:'Togiak', 348:'Lille', 461:'Da Lat', 485:'Shaoxing'}
AREA = {0:'Nagaland', 30:'Manipur', 49:'Mizoram', 70:'Vorarlberg', 101:'Odisha',
        122:'Himachal Pradesh', 125:'Alaska', 126:'Salerno', 159:'Odisha',
        174:'East Flanders', 175:'West Flanders', 193:'Sikkim', 196:'Gotland',
        204:'Yogyakarta', 214:'Gujarat', 215:'Manipur', 216:'Manipur',
        218:'Arunachal Pradesh', 254:'Friesland', 267:'Gujarat', 287:'Tirol',
        295:'Jämtland', 316:'Meghalaya', 320:'Madeira', 356:'Vorarlberg',
        363:'Cuneo', 379:'Nagaland', 382:'Manipur', 406:'Matera', 421:'Arunachal Pradesh',
        439:'Assam', 450:'Minas Gerais', 459:'Nagaland', 472:'Parma', 478:'Glarus',
        488:'Akita', 501:'Manipur', 503:'Sikkim', 510:'Nottinghamshire', 515:'Yunnan',
        546:'Alaska', 564:'Savoie', 572:'Meghalaya', 573:'Meghalaya', 583:'Fribourg',
        590:'Västerbotten', 596:'Jiangsu', 597:'Cornwall', 598:'Hunan', 600:'Chongqing'}
LANG = {
    'ja': [17,213,227,293,351,373,488,490,527,569], 'am': [33], 'el':[18,201,202,203,263,284,329],
    'it':[41,83], 'de':[52,62,70,346,385,507,538,558], 'ro':[65], 'ko':[107,164,242,340,367,464,492,502],
    'es':[127,452,486], 'fr':[129,130,162,586], 'fa':[144,368], 'iu':[226], 'my':[300],
    'th':[344,370,371,400,429,467], 'bn':[353], 'cs':[396], 'hr':[401], 'fi':[426],
    'vi':[461], 'ru':[463,500], 'lv':[474], 'ne':[482,496], 'tr':[484,529], 'bg':[498],
    'zh':[170,515,553,598], 'ka':[521], 'ms':[545], 'jv':[547], 'hu':[592], 'sk':[601],
}
TAGS = {i: lang for lang, ids in LANG.items() for i in ids}
NAMES = {18:'αναρή', 33:'አይብ', 127:'Champús', 213:'浜納豆', 293:'くさや', 329:'μανούρι', 368:'نان',
         463:'ряженка', 521:'სულგუნი', 527:'沢庵', 601:'Žinčica'}
# Pinned Original Name cells with explicit language or country distinctions.
COUNTRY_NAMES = {
    (463, 'RU'): ('ru', ['ряженка']), (463, 'BY'): ('be', ['ражанка']),
    (463, 'UA'): ('uk', ['ряжанка']),
    (527, 'JP'): ('ja', ['沢庵', '沢庵漬け', 'Takuan-zuke']),
    (527, 'KR'): ('ko', ['단무지', 'Danmuji']),
    (601, 'SK'): ('sk', ['Žinčica']), (601, 'CZ'): ('cs', ['Žinčice']),
    (601, 'PL'): ('pl', ['Żentyca']),
}


# Conservative class labels. Never infer detailed production methods from ingredients.
def classify(i, category, ingredients):
    if i in {0,106,213,214,262,267,410,419,421}:
        category = 'fermented legumes'
    if i in {253,260}:
        category = 'fermented vegetables'
    substrate = {
        'cheese':'Milk', 'yogurt':'Milk', 'dairy product':'Milk', 'fermented meat':'Other',
        'fermented legumes':'Beans', 'fermented cereal':'Grain', 'fermented fish':'Seafood',
        'fermented vegetables':'Plants', 'fermented roots':'Plants', 'fermented fruit':'Plants',
    }.get(category)
    if not substrate:
        main = ingredients.split(',')[0].lower()
        substrate = ('Grain' if re.search('rice|sorghum|corn|wheat|barley|millet', main) else
                     'Other' if main == 'honey' else 'Milk' if 'milk' in main else 'Plants')
    if i in {57,318,389,391}:
        substrate = 'Plants'
    if i in {5,34,35,41,50,57,76,126,242,255,262,306,340,367,371,381,391,394,413,436,
             443,464,488,504,536,547,553,573,574,598}:
        return substrate, 'Condiments'
    if i in {17,31,51,65,112,139,145,221,253,283,291,301,328,351,361,374,408,532,552,560,562} or 'beverage' in category or category in {'beer','wine'}:
        return substrate, 'Beverages'
    if category in ('cheese', 'fermented fruit', 'fermented roots'):
        return substrate, {'cheese':'Cheese', 'fermented fruit':'Fruit', 'fermented roots':'Roots'}[category]
    return substrate, {'Milk':'Dairy', 'Beans':'Legumes', 'Seafood':'Fish & seafood',
                       'Other':'Meat', 'Grain':'Cereals', 'Plants':'Vegetables & plants'}[substrate]


def dairy_rows():
    """Use only the classification list and food/place columns of the public supplement."""
    with ZipFile(CACHE/'dairy.zip') as archive:
        data = archive.read('Table S1_List of dairy products.xlsx')
    with ZipFile(io.BytesIO(data)) as workbook:
        def read(name):
            return ET.fromstring(workbook.read('xl/'+name+'.xml'))

        strings = [''.join(t.text or '' for t in cell.findall('.//{*}t'))
                   for cell in read('sharedStrings')]

        def sheet(n):
            for row in read(f'worksheets/sheet{n}').find('{*}sheetData'):
                cells = {}
                for c in row:
                    column = c.get('r').rstrip('0123456789')
                    if column not in list('ABCEF'):
                        continue
                    value = c.findtext('{*}v') or ''
                    cells[column] = (strings[int(value)] if c.get('t') == 's' else value).strip()
                yield int(row.get('r')), cells

        index = {v['A'].casefold():v['B'] for i, v in sheet(7) if i > 2 and v.get('A') and v.get('B')}
        print('S1 classified labels', len(index))
        for n in range(1, 7):
            for i, cells in sheet(n):
                name = cells.get('C', '')
                if name and name != 'Product name':
                    yield n, i, name, cells, index.get(name.casefold())


# A country label by itself is too weak to distinguish hundreds of Italian
# variants. The island-wide Ireland worksheet cannot establish jurisdiction.
# Grade names, including Austrian Schilfwein, are not separate food traditions.
WINE_GRADES = {156,479,507,568}
# Secondary labels with unresolved scope stay out. Two verified synonyms
# contribute aliases and citations on the primary record instead.
DAIRY_HOLD = {'S3.62','S3.291','S5.438','S5.497'}
DAIRY_ALIASES = {'S5.127':'Moncenisio', 'S5.318':'Caciocavallo ragusano'}
ALIAS_ROWS = {'S5.96','S3.118'}
MILKS = {
    'Hungary':'HU', 'Ethiopia':'ET', 'Algeria':'DZ', 'Greece':'GR', 'Denmark':'DK',
    'United States':'US', 'Iran':'IR', 'India':'IN', 'Mexico':'MX', 'Rwanda':'RW',
    'Lebanon':'LB', 'Jordan':'JO', 'Kenya':'KE', 'Tanzania':'TZ', 'Latvia':'LV',
    'Romania':'RO', 'Egypt':'EG', 'Norway':'NO', 'Germany':'DE', 'Sweden':'SE',
    'Azerbaijan':'AZ', 'Slovakia':'SK', 'Nicaragua':'NI', 'Dominican Republic':'DO',
}
EXCLUDE = set("""
queso-cabrales queso-tronchon queso-patamulo queso-idiazabal brie camembert-de-normandie
roquefort gorgonzola parmigiano-reggiano taleggio grana-padano mozzarella-di-bufala-campana
cashel-blue durrus-cheese gubbeen milleens dilliskus daru natural-goats-log bo-rua-farm
tipo-dolce tipo-fresco tipo-stagionato pecorini provole pannerone-lodigiano maggot-cheese
formaggio-marcio-or-casu-marzu pojna-enfumegada madonie-provola taleggio-bergamasco
trifulin raviggiolu sbrinz reblochon toblach-or-toblacher-stangenkase
bulgarian-milk huruud dadiah churpi matsoni arkhi maziwa-mtindi
""".lower().split())


def run():
    geo = Geography()
    ledger, output = [], []
    seen = set()

    def record(ref, name, state):
        ledger.append(dict(ref=ref, name=name, status=state))

    def add(ref, name, aliases, lang, kind, anchor, substrate, category, ingredients, method='', note=''):
        food = key(name)
        if not food or (food, anchor) in seen:
            raise ValueError((ref, food, anchor))
        seen.add((food, anchor))
        output.append(dict(ref=ref, foodId=food, foodName=name, aliases=json.dumps(aliases, ensure_ascii=False),
                           language=lang, kind=kind, anchor=anchor, substrate=substrate, category=category,
                           ingredients=ingredients, process=method or 'Unspecified', context=note))

    with (CACHE/'FermDB_data.tsv').open(encoding='utf-8', newline='') as stream:
        rows = list(csv.DictReader(stream, delimiter='\t'))
    for i, x in enumerate(rows):
        ref = f'F{i}'
        name, *aliases = [s.strip() for s in x['Product'].split(',')]
        if i in {10,44,124,152,210,248,329}:
            aliases = []  # Includes related but distinct varieties or obsolete terminology.
        if i in BASELINE | OVERLAP | DAIRY_MATCH | {566}:
            record(ref, name, 'overlap / alias review')
            continue
        if i in WINE_GRADES:
            record(ref, name, 'wine grade')
            continue
        if i in HOLD or not x['Raw material ontology'].strip() or not (x['Reference'] or x['Webpage reference']):
            record(ref, name, 'method, name, material or geography uncertain')
            continue
        codes = [geo.codes[int(n)] for n in x['Country_code'].split(',')]
        if len(codes) != len(set(codes)) or len(codes) != len(x['Country'].split(',')):
            raise ValueError(ref)
        if i == 127:
            # Explicitly named in both the description and Guerra et al., section 2.3.2.
            codes.extend(['EC', 'PE'])
            aliases.append(name)
            name = 'Champús'
        original = NAMES.get(i, x['Original Name'] if i in TAGS else '')
        if i == 368:
            original = 'نان,नान,নান,ډوډی'
        labels = list(dict.fromkeys(t.strip() for t in original.split(',') + aliases
                                    if t.strip() and t.strip() != name))
        material = ', '.join(w.strip() for w in x['Raw material ontology'].split(','))
        material = material.replace('plaintain','plantain').replace('crustecean','crustacean')
        substrate, category = classify(i, x['Category'], material)
        method, note = {
            6:('Brewing', 'The Nigerian drink is described as cloudy and sparkling.'),
            86:('Brewing', 'FermDB locates this cereal drink in southwestern Uganda.'),
            101:('Bread & batter', 'The Odisha pancake combines rice and black gram in a fermented batter.'),
            127:('Brewing', 'The Colombian account describes a lightly alcoholic maize drink.'),
            180:('Bread & batter', 'The Maltese account describes a ring-shaped sourdough.'),
            222:('Cereal fermentation', 'The Sudanese sorghum preparation has a dough-like consistency.'),
            322:('Cereal fermentation', 'FermDB describes a sour southern African porridge.'),
            330:('Bread & batter', 'Steaming gives this Chinese wheat bread its form.'),
            367:('Fish curing', 'The Korean anchovy preparation is also served as a side dish.'),
            368:('Bread & batter', 'The cited account covers leavened flatbread made with fermented wheat dough.'),
            386:('Cultured milk', 'FermDB compares this West African cultured milk to yogurt.'),
            406:('Bread & batter', 'The Matera account describes a durum wheat sourdough.'),
            448:('Rice cultures', 'This entry covers the lightly fermented version of the Philippine steamed rice cake.'),
            464:('Fish curing', 'The Korean account distinguishes this shrimp preparation within jeotgal.'),
            485:('Brewing', 'The account associates this rice drink with Jianhu Lake in Shaoxing.'),
        }.get(i, ('',''))
        for code in codes:
            area, town = AREA.get(i,''), TOWN.get(i,'')
            if i == 23 and code == 'IN':
                area = 'Nagaland'
            if i == 333 and code == 'IN':
                area = 'Sikkim'
            if (area or town) and (area or town) not in x['Description']:
                raise ValueError((i, area, town))
            anchor = geo.locate(code, area, town)
            kind = 'family' if i in {46,117,123,170,242,373,569} else 'variety' if i in {34,35,367,464} else 'tradition'
            search = labels
            lang = TAGS.get(i, 'und')
            if len(codes) > 1 and i != 127:
                # A language tag or script from a multi-country source is not
                # evidence that the same label is used in every country.
                lang = 'und'
            if (i, code) in COUNTRY_NAMES:
                lang, search = COUNTRY_NAMES[i, code]
            if i == 170:
                search = labels if code == 'CN' else ['Dark Tea']
                lang = 'zh' if code == 'CN' else 'und'
            if i == 127 and code != 'CO':
                search = []
                material = 'Cereals (including maize)'
                note = ('The Ecuadorian review describes champús among festive fermented drinks.' if code == 'EC'
                        else 'Guerra et al. include Peru in the range of this cereal drink. Recipes vary.')
            add(ref, name, search, lang, kind, anchor, substrate, category, material, method, note)
        record(ref, name, 'accepted')

    foods = {row['foodId'] for row in output}
    with (HERE/'traditions.csv').open(encoding='utf-8') as stream:
        foods.update(row['foodId'] for row in csv.DictReader(stream))
    for n, i, name, cells, classification in dairy_rows():
        ref = f'S{n}.{i}'
        country, area, milk = (cells.get(k,'') for k in 'BFE')
        if classification not in ('cheese','fermented milk','yogurt'):
            record(ref, name, 'no classified S1 match')
            continue
        if key(name) in foods | EXCLUDE or re.search(r'\b(see|synonym|ricotta|cacioricotta|mascarpone)\b', name, re.I):
            record(ref, name, 'overlap, generic or method review')
            continue
        if n == 4:
            record(ref, name, 'island label lacks jurisdiction')
            continue
        if ref in ALIAS_ROWS or ref in DAIRY_HOLD:
            record(ref, name, 'merged alias' if ref in ALIAS_ROWS else 'unresolved identity')
            continue
        ingredients = 'Milk'
        lang = 'und'
        if n in (1,3,5) and area and ',' not in area and area not in {'Basque Country and Navarre','South Italy'}:
            code = {'Spain':'ES','Italy':'IT'}[country]
            if name.startswith('Queso '):
                lang = 'es'
            if name.startswith('Formatge '):
                lang = 'ca'
            if name.startswith(('Formaggio ', 'Pecorino ', 'Caciotta ', 'Toma di ', 'Caprino ')):
                lang = 'it'
            anchor = geo.locate(code, area)
        elif n == 6 and country in MILKS and classification in ('fermented milk','yogurt'):
            anchor = geo.locate(MILKS[country])
        else:
            record(ref, name, 'needs geographic or product review')
            continue
        foods.add(key(name))
        aliases = [DAIRY_ALIASES[ref]] if ref in DAIRY_ALIASES else []
        add(ref, name, aliases, lang, 'product', anchor, 'Milk',
            'Cheese' if classification == 'cheese' else 'Dairy', ingredients)
        record(ref, name, 'accepted')

    REPORT.mkdir(exist_ok=True, parents=True)
    write(REPORT/'review.csv', ledger)
    print('Candidates', len(ledger), Counter((r['ref'][0],r['status']) for r in ledger))
    for code, areas in {'MX':['Colima','México','Sonora','Sinaloa','Chiapas'],
                        'ET':['Amhara','Tigray','Oromiya','Gambela Peoples',
                              'Southern Nations, Nationalities and Peoples']}.items():
        for area in areas:
            geo.locate(code, area)
    geo.locate('ET', town='Addis Ababa')
    for code in sorted(geo.countries):
        if code.isalpha() and len(code) == 2:
            geo.locate(code)
    write(HERE/'anchors.csv', sorted(geo.anchors.values(), key=lambda r:r['anchor']))
    # Preserve food-level links while opening the cited country first.
    preferred = {'champus':'EC', 'nunu':'NG', 'mahewu':'ZA', 'naan':'PK'}
    write(HERE/'inventory.csv', sorted(output, key=lambda r:(
        r['foodId'], r['anchor'] != preferred.get(r['foodId']), r['anchor'])))
    print('Associations',len(output))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download', action='store_true', help='fetch only missing exports')
    parser.add_argument('--cache', type=Path, default=CACHE, help='directory for pinned source exports')
    args = parser.parse_args()
    CACHE = args.cache
    fetch(args.download)
    run()
