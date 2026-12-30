"""Country and valley evidence. Preserve independent terms for each attachment."""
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
    rows = [(edition, r) for edition in ('by', 'by-sa') for r in read(edition)]
    # Families precede their country associations, then named forms and notes.
    order = dict(family=0, tradition=0, association=1, variety=2, note=3, alias=3)
    for edition, r in sorted(rows, key=lambda pair: order[pair[1]['action']]):
        rid, food, action, country = (r[k] for k in ('id', 'foodId', 'action', 'country'))
        if (rid in seen or not rid.startswith(country.lower() + '-') or
                r['precision'] not in ('region', 'country') or not r['fact'].strip()):
            raise ValueError(rid)
        seen.add(rid)
        citations = []
        for item in r['citations'].split('|'):
            key, locator = item.split(':', 1)
            citations.append(cite(sources[key], locator, edition))
        first = citations[0]
        ref = records[r['reference']] if r['reference'] else None
        ev = dict(id=rid, foodId=food, action=action, referenceId=r['reference'],
                  name=r['name'], language=r['language'], aliases=[], country=country,
                  region=r['place'] if r['precision'] == 'region' else '', locality='',
                  precision=r['precision'], placeRole=r['role'], description=r['fact'],
                  uncertainty='', locator=' · '.join(c['locator'] for c in citations),
                  citations=citations, adaptationLicense=first['license'])
        if action in ('note', 'alias'):
            if not ref or ref['foodId'] != food or ref['country'] != country:
                raise ValueError(rid)
            ref.setdefault('centralNotes', []).append(ev)
            continue
        if action == 'association':
            if not ref or ref['foodId'] != food or ref['country'] == country:
                raise ValueError(rid)
            title = ref['foodName']
        else:
            if food in foods or bool(ref) != (action == 'variety'):
                raise ValueError(rid)
            if ref:
                if ref['country'] != country:
                    raise ValueError(rid)
                ev['parentId'] = ref['foodId']
            title = {'chalap': 'Chalap', 'katyk': 'Katyk'}.get(food, r['name'])
        foods.add(food)
        props = dict(recordId=rid, foodId=food, foodName=title, localName=r['name'],
                     kind='tradition' if action == 'association' else action,
                     country=country, place=r['place'], continent='Asia', precision=r['precision'],
                     language=r['language'], category=r['category'],
                     substrate={'Cereals': 'Grain', 'Beverages': 'Grain', 'Dairy': 'Milk'}[r['category']],
                     ingredients=r['category'], process='Unspecified', timeGroup='Unknown',
                     context=r['fact'], verified=first['verifiedOn'], source='Central Asia',
                     sourceUrl=first['articleUrl'], licence=first['licenseUrl'], central=ev,
                     citation=first['credit'] + ' · ' + first['title'] + ' · ' + first['sourceUrl'])
        if 'parentId' in ev:
            props['parentId'] = ev['parentId']
        records[rid] = props
        features.append(dict(type='Feature', id=rid, geometry=None, properties=props))


def downloads(features, directory):
    groups = {'CC BY 4.0': [], 'CC BY-SA 4.0': []}
    for f in features:
        p = f['properties']
        for ev in [p.get('central'), *p.get('centralNotes', [])]:
            if ev:
                groups[ev['adaptationLicense']].append(dict(recordId=f['id'], evidence=ev))
    for edition, rows in zip(('by', 'by-sa'), groups.values()):
        path = directory / f'fermentation-atlas-central-{edition}.json'
        path.write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
