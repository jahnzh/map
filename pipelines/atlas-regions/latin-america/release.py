"""Offline culinary accounts checked 2026-12-30. See both -sources.csv files for URLs and terms."""
import csv
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent
EDITIONS = {'latin-america': ('4.0', 50), 'shuar': ('3.0', 1)}
LABELS = {
    'masato-cereal-colombia': 'Masato (Colombia, maize or rice)',
    'kumis-colombia': 'Kumis (Colombia, cow’s milk)',
    'cassava-sour-starch': 'Sour cassava starch',
}


def read(name):
    with (ROOT / (name + '.csv')).open(encoding='utf-8', newline='') as stream:
        return list(csv.DictReader(stream))


def check(condition, key):
    if not condition:
        raise ValueError(f'Invalid culinary account: {key}')


def accounts(edition):
    version, count = EDITIONS[edition]
    credits = read(edition + '-sources')
    sources = {s['id']: s for s in credits}
    rows = read(edition)
    check(len(rows) == count and len(sources) == len(credits), edition)
    check({item.split(':')[0] for row in rows for item in row['citations'].split('|')} == sources.keys(), edition)
    for s in credits:
        check(s['license'] == 'CC BY ' + version and
              s['licenseUrl'] == f'https://creativecommons.org/licenses/by/{version}/' and
              s['sourceUrl'].startswith('https://doi.org/') and
              all(s[k] for k in ('authors', 'publication', 'sourceTitle', 'changes', 'verifiedOn')), s['id'])
    for row in rows:
        citations = []
        for item in row['citations'].split('|'):
            key, locator = item.split(':', 1)
            s = sources[key]
            check(locator and s['license'] == row['rights'], row['id'])
            citations.append(dict(s, credit=s['authors'] + ' · ' + s['publication'], title=s['sourceTitle'],
                                  articleUrl=s['sourceUrl'], roles=['culinary evidence'], locator=locator,
                                  revision='', revisionUrl=''))
        ev = dict(row, aliases=json.loads(row['aliases']), scope=row['role'], citations=citations,
                  locator=' · '.join(c['locator'] for c in citations))
        if ev['id'] == 'lac-br-marajo':
            ev['scopedAliases'] = [{'alias': 'Marajó cheese', 'scope': 'English name'}]
        yield ev


def apply(features, countries):
    records = {f['id']: f['properties'] for f in features}
    names = {p['foodId']: p['foodName'] for p in records.values()}
    taken = set(records)
    rows = [e for edition in EDITIONS for e in accounts(edition)]
    check(Counter(e['action'] for e in rows) ==
          dict(tradition=8, family=2, variety=6, association=6, note=29), 'actions')
    # Resolve the Colombian starch association before attaching the Cauca account.
    for e in sorted(rows, key=lambda x: x['action'] == 'note'):
        key, food, action = e['id'], e['foodId'], e['action']
        country = countries[e['country']]
        precision = 'locality' if e['locality'] else 'region' if e['region'] else 'country'
        check(key.startswith('lac-') and key not in taken and e['precision'] == precision and
              not {'lat', 'lon'} & e.keys(), key)
        taken.add(key)
        if action in ('note', 'association', 'variety'):
            ref = records[e['referenceId']]
            check(ref['foodId'] == (e['parentId'] or food) and ref['category'] == e['category'], key)
        if action == 'note':
            check(ref['foodId'] == food and ref['country'] == e['country'], key)
            ref.setdefault('latinNotes', []).append(e)
            continue
        check(not e['locality'] and e['rights'] == 'CC BY 4.0', key)
        if action != 'association':
            check(food not in names, key)
            names[food] = LABELS.get(food, e['name'])
            if e['parentId'] == 'queijo-minas':
                names[food] += ' (Minas cheese)'
        first = e['citations'][0]
        # The bare Colombian homonyms belong only to their own evidence.
        local = names[food] if food in ('masato-cereal-colombia', 'kumis-colombia') else e['name']
        p = dict(recordId=key, foodId=food, foodName=names[food], localName=local, latin=e,
                 language=e['language'], aliases=e['aliases'], country=e['country'], continent=country['continent'],
                 place=', '.join(filter(None, [e['region'], country['place']])), precision=precision,
                 category=e['category'], kind='tradition' if action == 'association' else action,
                 substrate=e['substrate'], ingredients=e['ingredients'], process='Unspecified', timeGroup='Unknown',
                 context=(e['description'] + ' ' + e['uncertainty']).strip(), source=first['credit'],
                 verified=e['verifiedOn'], sourceUrl=first['sourceUrl'], licence=first['licenseUrl'],
                 citation=' · '.join(f"{c['credit']}, {c['title']}, {c['locator']} {c['sourceUrl']}"
                                     for c in e['citations']))
        if e['parentId']:
            p['parentId'] = e['parentId']
        records[key] = p
        features.append(dict(type='Feature', id=key, geometry=None, properties=p))


def downloads(features, directory):
    for edition, (version, count) in EDITIONS.items():
        rows = []
        for f in features:
            p = f['properties']
            for e in ([p['latin']] if 'latin' in p else []) + p.get('latinNotes', []):
                if e['rights'] == 'CC BY ' + version:
                    rows.append(dict(recordId=f['id'], foodId=p['foodId'], evidence=e))
        data = json.dumps(rows, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n'
        check(len(rows) == count and len(data.encode()) <= 3_000_000, edition)
        (directory / f'fermentation-atlas-{edition}.json').write_text(data, encoding='utf-8')
