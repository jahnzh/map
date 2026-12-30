"""Text-only Maghreb evidence. Keep author credits separate from per-use locators."""
import csv
import json
from pathlib import Path


def read(name):
    with Path(__file__).with_name(name + '.csv').open(encoding='utf-8', newline='') as stream:
        yield from csv.DictReader(stream)


def apply(features, cite):
    records = {f['id']: f['properties'] for f in features}
    foods = {p['foodId'] for p in records.values()}
    sources = {s['key']: s for s in read('sources')}
    seen = set(records)
    # Earlier associations in both licence layers can receive later notes.
    for name, edition in [('by', 'by'), ('by-sa', 'by-sa'), ('follow-by', 'by'), ('follow-by-sa', 'by-sa')]:
        for r in read(name):
            rid, food, action, country = (r[k] for k in ('id', 'foodId', 'action', 'country'))
            if (rid in seen or not rid.startswith(country.lower() + '-') or
                    country not in {'MA', 'DZ', 'LY', 'MR', 'TN'} or not r['fact'].strip()):
                raise ValueError(rid)
            seen.add(rid)
            citations = []
            for item in r['citations'].split('|'):
                key, locator = item.split(':', 1)
                credit = cite(sources[key], locator, edition)
                if sources[key]['pdf']:
                    credit.update(sourceUrl=sources[key]['pdf'])
                citations.append(dict(credit, key=key, roles=[r['role']]))
            first = citations[0]
            ref = records[r['reference']] if r['reference'] else None
            place, precision = r['place'], r['precision']
            ev = dict(id=rid, foodId=food, action=action, referenceId=r['reference'],
                      name=r['name'], language=r['language'], aliases=[], country=country,
                      region=place if precision == 'region' else '',
                      locality=place if precision == 'locality' else '',
                      precision=precision, placeRole=r['role'], description=r['fact'],
                      uncertainty=r['limit'], locator=' · '.join(c['locator'] for c in citations),
                      citations=citations, adaptationLicense=first['license'])
            if action in ('note', 'alias'):
                if (not ref or ref['foodId'] != food or ref['country'] != country or
                        precision not in ('country', 'region', 'locality')):
                    raise ValueError(rid)
                ref.setdefault('maghrebNotes', []).append(ev)
                continue
            if precision not in ('region', 'country') or (ref and ref['category'] != r['category']):
                raise ValueError(rid)
            if action == 'association':
                if not ref or ref['foodId'] != food or ref['country'] == country:
                    raise ValueError(rid)
                # Lesfeng is Algerian. Use each sibling's own name even in clients that show only foodName.
                title = r['name'] if food == 'sfenj' else ref['foodName']
            else:
                if food in foods or bool(ref) != (action == 'variety'):
                    raise ValueError(rid)
                if ref:
                    if ref['country'] != country:
                        raise ValueError(rid)
                    ev['parentId'] = ref['foodId']
                title = r['name']
            foods.add(food)
            substrate = {'Cereals': 'Grain', 'Dairy': 'Milk', 'Cheese': 'Milk',
                         'Meat': 'Other', 'Vegetables & plants': 'Plants'}[r['category']]
            p = dict(recordId=rid, foodId=food, foodName=title, localName=r['name'],
                     kind='tradition' if action == 'association' else action,
                     country=country, place=place, continent='Africa', precision=precision,
                     language=r['language'], category=r['category'], substrate=substrate,
                     ingredients=r['category'], process='Unspecified', timeGroup='Unknown',
                     context=r['fact'], verified=first['verifiedOn'], source='Maghreb',
                     sourceUrl=first['articleUrl'], licence=first['licenseUrl'], maghreb=ev,
                     citation=first['credit'] + ' · ' + first['title'])
            if 'parentId' in ev:
                p['parentId'] = ev['parentId']
            records[rid] = p
            features.append(dict(type='Feature', id=rid, geometry=None, properties=p))


def evidence(features):
    for f in features:
        p = f['properties']
        for ev in [p.get('maghreb'), *p.get('maghrebNotes', [])]:
            if ev:
                yield dict(recordId=f['id'], evidence=ev)


def downloads(features, directory):
    for edition, license in [('by', 'CC BY 4.0'), ('by-sa', 'CC BY-SA 4.0')]:
        rows = [r for r in evidence(features) if r['evidence']['adaptationLicense'] == license]
        path = directory / f'fermentation-atlas-maghreb-{edition}.json'
        path.write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


def compact(features):
    """After independent downloads, replace repeated source fields in place."""
    credits = {}
    for row in evidence(features):
        for c in row['evidence']['citations']:
            credit = {k: c.pop(k) for k in list(c) if k not in ('key', 'roles', 'locator')}
            if credits.setdefault(c['key'], credit) != credit:
                raise ValueError(c['key'])
    return credits
