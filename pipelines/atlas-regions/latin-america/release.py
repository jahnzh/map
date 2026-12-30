"""Offline culinary accounts checked 2026-12-30. See the edition-specific -sources.csv files for URLs and terms."""
import csv
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent
EDITIONS = {
    'latin-america': ('CC BY 4.0', 50),
    'shuar': ('CC BY 3.0', 1),
    'barbados': ('Public domain historical text', 4),
    'puerto-rico': ('CC BY-SA 4.0', 1),
    'cuba-history': ('Public domain historical text', 9),
    'grenada': ('Public domain historical text (US)', 1),
    'haiti': ('Original factual summary · ILO source terms', 1),
    'island-accounts': ('CC BY-SA 4.0', 2),
}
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
    rights, count = EDITIONS[edition]
    credits = read(edition + '-sources')
    sources = {s['id']: s for s in credits}
    rows = read(edition)
    check(len(rows) == count and len(sources) == len(credits), edition)
    check({item.split(':')[0] for row in rows for item in row['citations'].split('|')} == sources.keys(), edition)
    for s in credits:
        expected = rights
        if edition == 'cuba-history' and s['id'] in ('suarez', 'spelling', 'form', 'cowley'):
            expected += ' (US)'
        check(s['license'] == expected and s['sourceUrl'].startswith('https://') and
              all(s[k] for k in ('authors', 'sourceTitle', 'changes', 'verifiedOn')), s['id'])
        if rights == 'CC BY-SA 4.0':
            check(s['licenseUrl'] == 'https://creativecommons.org/licenses/by-sa/4.0/' and
                  s['history'].endswith('action=history') and s['revision'].isdigit() and
                  s['sourceUrl'] == s['revisionUrl'] and s['revisionUrl'].endswith('oldid=' + s['revision']), s['id'])
        elif edition == 'haiti':
            check(not s['licenseUrl'] and s['termsUrl'] == 'https://www.ilo.org/rights-and-permissions'
                  and s['sourceUrl'].startswith('https://www.ilo.org/') and s['language'] in ('en', 'es'), s['id'])
        elif rights.startswith('Public domain historical text'):
            check(not s['licenseUrl'] and s['termsUrl'].startswith('https://') and s['publication'], s['id'])
        else:
            check(s['licenseUrl'] == f'https://creativecommons.org/licenses/by/{rights.split()[-1]}/' and
                  s['sourceUrl'].startswith('https://doi.org/') and s['publication'], s['id'])
    for row in rows:
        citations = []
        for item in row['citations'].split('|'):
            key, locator = item.split(':', 1)
            s = sources[key]
            check(locator and s['license'] == row['rights'], row['id'])
            credit = ' · '.join(filter(None, [s['authors'], s['publication']]))
            citations.append(dict(s, credit=credit, title=s['sourceTitle'],
                                  articleUrl=s.get('articleUrl', s['sourceUrl']), roles=['culinary evidence'],
                                  locator=locator,
                                  revision=s.get('revision', ''), revisionUrl=s.get('revisionUrl', '')))
        ev = dict(row, aliases=json.loads(row['aliases']), scope=row['role'], citations=citations,
                  locator=' · '.join(c['locator'] for c in citations))
        if edition in ('barbados', 'puerto-rico'):
            historic = edition == 'barbados'
            check(ev['country'] == ('BB' if historic else 'PR') and ev['precision'] == 'country'
                  and ev['id'].startswith('cb-') and ev['category'] == 'Beverages'
                  and bool(ev['period']) == historic, ev['id'])
            ev['historical'] = historic
            if ev['aliases']:
                ev['scopedAliases'] = [{'alias': a, 'scope': 'Historical English spelling'} for a in ev['aliases']]
        if edition in ('cuba-history', 'island-accounts'):
            historical = edition == 'cuba-history'
            location = (ev['country'], ev['region'], ev['locality'])
            if historical:
                check(location == ('CU', '', '') and ev['period'] in ('1836', '1876', '1921', '1928'), ev['id'])
                if ev['aliases']:
                    ev['scopedAliases'] = [{'alias': a, 'scope': 'Historical Spanish spelling'} for a in ev['aliases']]
            else:
                places = {'is-cu-pru': ('CU', 'Eastern Cuba', ''), 'is-do-mabi': ('DO', '', 'El Seibo')}
                check(not ev['period'] and places.get(ev['id']) == location, ev['id'])
            check(ev['category'] == 'Beverages' and ev['language'] == 'es', ev['id'])
            ev['historical'] = historical
        if edition == 'haiti':
            check((ev['id'], ev['country'], ev['period'], ev['referenceId']) ==
                  ('ht24-cacao', 'HT', '2023', 'gd20-cacao'), ev['id'])
            ev['historical'] = False
        if edition == 'grenada':
            check((ev['id'], ev['country'], ev['period']) == ('gd20-cacao', 'GD', '1920'), ev['id'])
            ev['historical'] = True
        if ev['id'] == 'lac-br-marajo':
            ev['scopedAliases'] = [{'alias': 'Marajó cheese', 'scope': 'English name'}]
        yield ev


def apply(features, countries):
    records = {f['id']: f['properties'] for f in features}
    names = {p['foodId']: p['foodName'] for p in records.values()}
    taken = set(records)
    rows = [e for edition in EDITIONS for e in accounts(edition)]
    check(Counter(e['action'] for e in rows) ==
          dict(tradition=14, family=4, variety=7, association=9, note=35), 'actions')
    # Resolve the Colombian starch association before attaching the Cauca account.
    for e in sorted(rows, key=lambda x: x['action'] == 'note'):
        key, food, action = e['id'], e['foodId'], e['action']
        country = countries[e['country']]
        precision = 'locality' if e['locality'] else 'region' if e['region'] else 'country'
        check(key.startswith(('lac-', 'cb-', 'is-', 'cu36-', 'gd20-', 'ht24-')) and key not in taken and e['precision'] == precision and
              not {'lat', 'lon'} & e.keys(), key)
        taken.add(key)
        if action in ('note', 'association', 'variety'):
            ref = records[e['referenceId']]
            check(ref['foodId'] == (e['parentId'] or food) and ref['category'] == e['category'], key)
        if action == 'note':
            check(ref['foodId'] == food and ref['country'] == e['country'], key)
            ref.setdefault('latinNotes', []).append(e)
            continue
        municipality = key == 'is-do-mabi'
        check(bool(e['locality']) == municipality and e['rights'] != 'CC BY 3.0', key)
        if municipality:
            check((food, e['name'], e['country'], e['locality']) == ('mauby-bark', 'Mabí', 'DO', 'El Seibo'), key)
        if action != 'association':
            check(food not in names, key)
            names[food] = LABELS.get(food, e['name'])
            if e['parentId'] == 'queijo-minas':
                names[food] += ' (Minas cheese)'
        first = e['citations'][0]
        # The bare Colombian homonyms belong only to their own evidence.
        local = names[food] if food in ('masato-cereal-colombia', 'kumis-colombia') else e['name']
        place = 'El Seibo municipality' if municipality else e['region']
        kind = 'tradition' if action == 'association' else action
        if key == 'ht24-cacao':
            kind = ref['kind']  # Same ingredient family, different geographic evidence.
        p = dict(recordId=key, foodId=food, foodName=local if municipality else names[food], localName=local, latin=e,
                 language=e['language'], aliases=e['aliases'], country=e['country'], continent=country['continent'],
                 place=', '.join(filter(None, [place, country['place']])), precision=precision,
                 category=e['category'], kind=kind,
                 substrate=e['substrate'], ingredients=e['ingredients'], process='Unspecified', timeGroup='Unknown',
                 context=(e['description'] + ' ' + e['uncertainty']).strip(), source=first['credit'],
                 verified=e['verifiedOn'], sourceUrl=first['sourceUrl'], licence=first['licenseUrl'],
                 citation=' · '.join(f"{c['credit']}, {c['title']}, {c['locator']} {c['sourceUrl']}"
                                     for c in e['citations']))
        if not p['licence']:
            del p['licence']
        if e['parentId']:
            p['parentId'] = e['parentId']
        records[key] = p
        features.append(dict(type='Feature', id=key, geometry=None, properties=p))


def downloads(features, directory):
    for edition, (_, count) in EDITIONS.items():
        # Editions can share terms. Route by membership, never by licence alone.
        terms = {r['id']: r['rights'] for r in read(edition)}
        rows = []
        for f in features:
            p = f['properties']
            for e in ([p['latin']] if 'latin' in p else []) + p.get('latinNotes', []):
                if e['id'] in terms:
                    check(e['rights'] == terms[e['id']], e['id'])
                    rows.append(dict(recordId=f['id'], foodId=p['foodId'], evidence=e))
        data = json.dumps(rows, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n'
        check(len(rows) == count and len(data.encode()) <= 3_000_000, edition)
        (directory / f'fermentation-atlas-{edition}.json').write_text(data, encoding='utf-8')
