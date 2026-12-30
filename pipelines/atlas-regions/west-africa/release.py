"""West African culinary associations and attached observations, CC BY 4.0."""
import csv
import json
from pathlib import Path

COUNTRIES = {'BJ': 'Benin', 'BF': 'Burkina Faso', 'CI': 'Côte d’Ivoire', 'GH': 'Ghana',
             'TG': 'Togo', 'ML': 'Mali', 'NG': 'Nigeria', 'SN': 'Senegal'}


def read(name):
    with Path(__file__).with_name(name + '.csv').open(encoding='utf-8', newline='') as f:
        return list(csv.DictReader(f))


def apply(features):
    sources = {c['key']: c for c in read('sources')}
    records = {f['id']: f['properties'] for f in features}
    for row in read('foods'):
        key, food, action = row['id'], row['foodId'], row['action']
        ref, country, name = row['ref'], row['cc'], row['name']
        parent = records[ref] if ref else None
        if action in ('association', 'note') and (not parent or parent['foodId'] != food):
            raise ValueError(key)
        citations = []
        for use in row['citations'].split(';'):
            work, section = use.split(':', 1)
            citations.append(dict(sources[work], locator=section, roles=[row['role']]))
        source = citations[0]
        evidence = dict(id=key, foodId=food, action=action, referenceId=ref, name=name,
                        aliases=[], language=row['language'], country=country, region=row['region'],
                        locality='', precision=row['precision'], placeRole=row['role'],
                        description=row['fact'], uncertainty=row['limit'], citations=citations,
                        locator=' · '.join(c['locator'] for c in citations))
        if action == 'note':
            if parent['country'] != country:
                raise ValueError(key)
            parent.setdefault('westAfricaNotes', []).append(dict(evidence, basis=row['role']))
            continue
        category = row['category']
        p = dict(recordId=key, foodId=food, foodName=name, localName=name, language=row['language'],
                 country=country, continent='Africa', place=row['region'] or COUNTRIES[country],
                 precision=row['precision'], kind='tradition' if action == 'association' else action,
                 category=category, substrate='Plants' if category == 'Roots' else 'Grain',
                 ingredients=row['ingredients'], process='Unspecified', timeGroup='Unknown',
                 context=row["fact"], verified=source['verifiedOn'],
                 citation=' · '.join((source['credit'], source['title'], source['sourceUrl'])),
                 source='West African studies',
                 sourceUrl=source['articleUrl'], licence=source['licenseUrl'], westAfrica=evidence)
        if action == 'variety':
            p['parentId'] = evidence['parentId'] = parent['foodId']
        records[key] = p
        features.append(dict(type='Feature', id=key, geometry=None, properties=p))


def download(features, directory):
    rows = []
    for f in features:
        p = f['properties']
        for ev in [p.get("westAfrica"), *p.get('westAfricaNotes', [])]:
            if ev:
                rows.append(dict(recordId=f['id'], foodId=p['foodId'], evidence=ev))
    if len(rows) != 34 or len({r['evidence']['id'] for r in rows}) != 34:
        raise ValueError('Incomplete West African evidence')
    (directory / 'fermentation-atlas-africa-west.json').write_text(
        json.dumps(rows, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n', encoding='utf-8')
