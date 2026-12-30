"""Offline culinary evidence, checked 2026-12-30. Source URLs and terms in each -sources.csv."""
import csv
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent
BY = 'https://creativecommons.org/licenses/by/4.0/'
EDITIONS = {
    'africa': (BY, {'new': 2, 'association': 3, 'support': 18}),
    'sudan': ('', {'new': 1}),
}


def read(name):
    with (ROOT / (name + '.csv')).open(encoding='utf-8', newline='') as stream:
        return list(csv.DictReader(stream))


def check(condition, key):
    if not condition:
        raise ValueError(f'Invalid food evidence: {key}')


def evidence(row, sources):
    citations = []
    for item in row['citations'].split('|'):
        key, locator = item.split(':', 1)
        source = sources[key]
        check(locator and source['sourceUrl'].startswith('https://'), row['id'])
        roles = ['name comparison'] if row['id'] == 'af88-gh-dawadawa' and key == 'ml' else ['culinary evidence']
        citations.append(dict(source, locator=locator, articleUrl=source['sourceUrl'],
                              revision='', revisionUrl='', roles=roles))
    aliases = [row['otherReportedName']] if row['otherReportedName'] else []
    return dict(row, aliases=aliases, citations=citations, scope=row['role'],
                locator=' · '.join(c['locator'] for c in citations))


def apply(features, countries):
    records = {f['id']: f['properties'] for f in features}
    names = {p['foodId']: p['foodName'] for p in records.values()}
    taken = set(records)
    for edition, (license_url, counts) in EDITIONS.items():
        credits = read(edition + '-sources')
        sources = {s['id']: s for s in credits}
        check(len(sources) == len(credits), edition)
        for s in credits:
            check(all(s[k] for k in ('credit', 'notice', 'changes', 'title', 'license', 'verifiedOn'))
                  and s['licenseUrl'] == license_url, s['id'])
        rows = read(edition)
        check(Counter(r['action'] for r in rows) == counts, edition)
        check({part.split(':')[0] for r in rows for part in r['citations'].split('|')} == sources.keys(), edition)
        for r in rows:
            key, food, ref = r['id'], r['foodId'], r['referenceId']
            country = countries[r['country']]
            precision = 'locality' if r['locality'] else 'region' if r['region'] else 'country'
            check(key not in taken and r['language'] == 'und' and r['precision'] == precision
                  and country['continent'] == 'Africa' and not {'lat', 'lon'} & r.keys(), key)
            taken.add(key)
            ev = evidence(r, sources)
            if r['action'] == 'new':
                check(not ref and food not in names, key)
                names[food] = r['name']
            else:
                check(ref in records and records[ref]['foodId'] == food
                      and records[ref]['category'] == r['category'], key)
            if r['action'] == 'support':
                records[ref].setdefault('africaNotes', []).append(ev)
                continue
            first = ev['citations'][0]
            check(not r['locality'], key)
            p = dict(recordId=key, foodId=food, foodName=names[food], localName=r['name'],
                     aliases=ev['aliases'], language='und', kind='tradition', country=r['country'],
                     continent='Africa', place=', '.join(filter(None, [r['region'], country['place']])),
                     precision=precision, category=r['category'], africa=ev,
                     substrate='Seafood' if r['category'] == 'Fish & seafood' else 'Beans',
                     ingredients='Unknown', process='Unspecified', timeGroup='Unknown',
                     context=r['description'] + ' ' + r['uncertainty'], source=first['credit'],
                     verified=first['verifiedOn'], sourceUrl=first['sourceUrl'],
                     citation=' · '.join(f"{c['credit']}, {c['title']}, {c['locator']} {c['sourceUrl']}"
                                         for c in ev['citations']))
            if license_url:
                p['licence'] = license_url
            records[key] = p
            features.append(dict(type='Feature', id=key, geometry=None, properties=p))


def downloads(features, directory):
    groups = {url: [] for url, _ in EDITIONS.values()}
    for feature in features:
        p = feature['properties']
        for ev in ([p['africa']] if 'africa' in p else []) + p.get('africaNotes', []):
            group = groups[ev['citations'][0]['licenseUrl']]
            group.append(dict(recordId=feature['id'], foodId=p['foodId'], evidence=ev))
    for name, (url, counts) in EDITIONS.items():
        rows = groups[url]
        check(len(rows) == sum(counts.values()), name)
        data = json.dumps(rows, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n'
        check(len(data.encode()) <= 3_000_000, name)
        (directory / f'fermentation-atlas-{name}.json').write_text(data, encoding='utf-8')
