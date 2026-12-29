"""Offline review of unlocated food evidence. See sources.csv for URLs, terms and dates."""
import argparse
import csv
import hashlib
import json
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SNAPSHOT = HERE.parents[2] / 'public/data/fermentation-atlas.geojson'
FILES = ('fermentation.csv', 'dispositions.csv', 'sources.csv', 'terms.csv')
LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
NEW = set('kokoro ikwurikwu gyagawere momoni beiju puba masa-agria calugi taruba yakupa '
          'tiquira caicuma caxiri farinha-d-agua tucupi'.split())
ACTIONS = {'enrich': 28, 'new association': 10, 'new tradition': 17, 'named form': 1}


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def read(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        data = list(csv.DictReader(stream))
    check(data and all(None not in r and None not in r.values() for r in data), path.name)
    return data


def keyed(data):
    index = {r['id']: r for r in data}
    check(len(index) == len(data) and '' not in index, 'duplicate or empty ID')
    return index


def fold(text):
    return ''.join(c for c in unicodedata.normalize('NFKD', text.casefold()) if c.isalnum())


def names(row):
    aliases = row.get('aliases', [])
    if isinstance(aliases, str):
        aliases = json.loads(aliases)
    values = [row.get(k, '') for k in ('foodId', 'canonicalFoodId', 'name', 'localName', 'foodName')]
    return {fold(v) for v in values + aliases if v}


def validate(data, actions, credits, terms, baseline):
    entries, decisions, sources = map(keyed, (data, actions, credits))
    prior = {p['recordId']: p for p in baseline}
    known = {p['foodId'] for p in baseline}
    check(len(prior) == len(baseline) == 1221 and len(known) == 1078, 'unexpected baseline')
    check(set(data[0]) == set(('id foodId kind parentId name language aliases country region locality '
                               'precision lat lon placeSource category description attributes sourceTitle '
                               'sourceUrl rights verifiedOn uncertainty').split()), 'evidence schema')
    check(Counter(a['placement'] for a in actions) == {'settlement-review': 13, 'text-only': 43},
          'placement counts')
    check(Counter(r['rights'] for r in data) == {'pmc6954596': 7, 'pmc4467818': 3, 'pmc13564609': 25,
          'pmc13098314': 3, 'pmc9499260': 9, 'lima-2022': 9}, 'source counts')
    check(len(entries) == 56 and entries.keys() == decisions.keys(), 'decision coverage')
    check(len(sources) == 6 and {r['rights'] for r in data} == sources.keys(), 'credit coverage')
    for s in credits:
        check(all(s.values()) and s['licenseUrl'] == LICENSE and s['license'] == 'CC BY 4.0'
              and s['sourceUrl'].startswith('https://doi.org/'), s['id'])
    check(Counter(a['action'] for a in actions) == ACTIONS, 'dispositions')
    check(Counter(r['precision'] for r in data) == {'country': 4, 'region': 38, 'locality': 14},
          'geographic coverage')
    check(Counter(r['category'] for r in data) == {'Beverages': 25, 'Roots': 16, 'Cereals': 6,
          'Condiments': 6, 'Fish & seafood': 2, 'Legumes': 1}, 'categories')
    check(Counter(r['country'] for r in data) == {'NG': 28, 'BR': 13, 'MX': 7, 'GH': 2,
          'AR': 2, 'CO': 2, 'CI': 1, 'PE': 1}, 'country coverage')
    tuples = set()
    targets = Counter()
    associations = Counter()
    labels = defaultdict(set)
    for p in baseline:
        for token in names(p):
            labels[token].add(p['foodId'])
    for rid, r in entries.items():
        a = decisions[rid]
        food, cc = r['foodId'], r['country']
        place = r['locality'] or r['region'] or cc
        eid = f'{cc}-{food}-{fold(place)}'
        check(a['evidenceId'] == eid and rid == 'nondairy-' + eid.lower(), rid)
        check(r['precision'] == ('locality' if r['locality'] else 'region' if r['region'] else 'country'), rid)
        key = (food, cc, fold(r['region']), fold(r['locality']))
        check(key not in tuples, 'duplicate association')
        tuples.add(key)
        check(not r['lat'] and not r['lon'], 'coordinates not approved')
        settlement = r['precision'] == 'locality' and r['locality'] != 'Barra do Bugres'
        check(a['placement'] == ('settlement-review' if settlement else 'text-only'), rid)
        check(r['aliases'] == '[]', 'keep alternate terms scoped')
        check(r['name'] and r['description'] and r['uncertainty'] and r['language'] in ('es','idu','und'), rid)
        s = sources[r['rights']]
        check(r['sourceTitle'] == s['title'] and r['sourceUrl'] == r['placeSource'] == s['sourceUrl']
              and r['verifiedOn'] == s['verifiedOn'] == '2026-12-29', rid)
        attrs = json.loads(r['attributes'])
        check(attrs.get('scope') and attrs.get('locator'), rid)
        check(set(attrs) <= {'scope', 'locator', 'colour', 'displayLocality', 'spellingSource'}, rid)
        if food == 'garri':
            colour = {'Southeastern Nigeria': 'yellow', 'Southwestern Nigeria': 'white'}
            check(r['name'] == 'Garri' and attrs.get('colour') == colour.get(r['region']), rid)
        if food == 'ogiri':
            check('4.3.3' in attrs['locator'] and 'seed condiment' in r['description'], rid)
        if food == 'otika':
            check(attrs['locator'] == '§3.5' and 'alcoholic beverage' in r['description']
                  and 'grain' not in r['description'].lower(), rid)
        if r['locality'] == 'Barra do Bugres':
            check(attrs['scope'] == 'community affiliation', rid)
        if r['locality'] == 'Maimara':
            check(attrs['displayLocality'] == 'Maimará' and attrs['spellingSource'].startswith('https://'), rid)
        check(r['kind'] == ('variety' if food == 'iru-pete' else 'tradition'), rid)
        check(r['parentId'] == ('iru' if food == 'iru-pete' else ''), rid)
        check(all(labels[t] <= {food} for t in names(r)), 'baseline name collision ' + rid)
        for token in names(r):
            labels[token].add(food)
        action = a['action']
        ref = a['referenceId']
        if action == 'new tradition':
            check(not ref and food in NEW and food not in known, rid)
        elif action == 'named form':
            check(food == 'iru-pete' and food not in known and ref == 'iru-west-africa'
                  and prior[ref]['foodId'] == r['parentId'], rid)
        else:
            p = prior[ref]
            check(food == p['foodId'] and r['category'] == p['category'], rid)
            if action == 'enrich':
                check(p['country'] == cc or (ref == 'iru-west-africa' and cc == 'NG'), rid)
                targets[ref] += 1
            else:
                check(p['country'] != cc and not any(x['foodId'] == food and x['country'] == cc
                                                     for x in baseline), rid)
                associations[food] += 1
    check(associations == {'garri': 3, 'chicha': 4, 'pito': 1, 'lanhouin': 1, 'tocosh': 1},
          'reused food associations')
    check(Counter(prior[t]['precision'] for t in targets) == {'country': 17, 'region': 1}
          and targets['iru-west-africa'] == 1, 'broad coverage')
    ids = {r['foodId'] for r in data}
    check(len(ids) == 38 and ids - known == NEW | {'iru-pete'}, 'food identity counts')
    check({r['foodId'] for r in data if decisions[r['id']]['action'] == 'new tradition'} == NEW,
          'new tradition identities')
    check(len(terms) == 12 and len({(t['id'], t['term']) for t in terms}) == 12, 'term count')
    check({entries[t['id']]['locality'] for t in terms if t['term'] == 'pulque rojo'}
          == {'Coxcatlán', 'Quiotepec'}, 'scope of pulque rojo')
    check({t['term'] for t in terms if t['scope'] == 'article'} == {'Togosh', 'Fute'},
          'article-wide alternatives')
    for t in terms:
        rid = t['id']
        if t['scope'] == 'article':
            check(not rid and t['foodId'] == 'tocosh' and t['term'] in ('Togosh', 'Fute')
                  and t['rights'] == 'pmc9499260', 'article-level term')
        else:
            r = entries[rid]
            if t['term'] == 'omu ibe':
                check(t['language'] == 'igl' and r['language'] == 'idu' and r['name'] == 'Ibe', rid)
            if t['foodId'] == 'ogogoro':
                check(r['region'] == 'Niger Delta', rid)
            check(t['scope'] == 'evidence' and t['foodId'] == r['foodId']
                  and t['rights'] == r['rights'] and t['locator'] == json.loads(r['attributes'])['locator'], rid)
        check(labels[fold(t['term'])] <= {t['foodId']}, 'term collision')
    return ids


def compare(paths, data, terms):
    tokens = set().union(*(names(r) for r in data), {fold(t['term']) for t in terms})
    ids = {x['id'] for x in data}
    for path in paths:
        rows = read(path)
        if 'atlas' in rows[0]:
            rows = [r for r in rows if r['atlas'] == 'fermentation']
        elif path.name in ('enhancements.csv', 'updates.csv', 'actions.csv'):
            rows = [r for r in rows if '-fermentation-' in r['id']]
        check(rows, 'no fermentation inputs')
        for r in rows:
            check(not (tokens & names(r)), 'regional name or ID overlap ' + r['id'])
            check(r['id'] not in ids, 'regional row ID overlap')
        shared = {r.get('country') for r in rows} & {r['country'] for r in data}
        print(path.name, len(rows), 'rows, shared country codes', sorted(shared))


def original(records):
    return [p for p in records if p['source'] in ('Curated', 'FermDB', 'Dairy inventory', 'Regional reviews')]


def load_inputs():
    checksums = ''.join(f'{hashlib.sha256((HERE / name).read_bytes()).hexdigest()}  {name}\n'
                        for name in FILES)
    check(checksums == (HERE / 'SHA256SUMS').read_text(), 'input digest mismatch')
    return tuple(read(HERE / name) for name in FILES)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--snapshot', type=Path, default=SNAPSHOT)
    parser.add_argument('--compare', type=Path, nargs='+', default=[])
    args = parser.parse_args()
    data, actions, credits, terms = load_inputs()
    baseline = [f['properties'] for f in json.loads(args.snapshot.read_bytes())['features']]
    ids = validate(data, actions, credits, terms, original(baseline))
    compare(args.compare, data, terms)
    print(len(data), 'evidence rows,', len(ids), 'food IDs, 16 new, 22 reused')
    print(dict(Counter(a['action'] for a in actions)))
    print(dict(Counter(a['placement'] for a in actions)), '0 coordinates')


if __name__ == '__main__':
    main()
