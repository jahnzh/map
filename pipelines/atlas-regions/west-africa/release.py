"""West and Central African culinary associations and attached names and observations, CC BY 3.0, CC BY 4.0 and CC BY-SA 4.0."""
import csv
import json
from pathlib import Path

COUNTRIES = {'BJ': 'Benin', 'BF': 'Burkina Faso', 'CI': 'Côte d’Ivoire', 'GH': 'Ghana',
             'TG': 'Togo', 'ML': 'Mali', 'NG': 'Nigeria', 'SN': 'Senegal', 'GW': 'Guinea-Bissau',
             'GN': 'Guinea', 'SL': 'Sierra Leone', 'CV': 'Cabo Verde', 'GM': 'The Gambia', 'LR': 'Liberia',
             'NE': 'Niger', 'TD': 'Chad', 'CM': 'Cameroon'}


def read(name):
    with Path(__file__).with_name(name + '.csv').open(encoding='utf-8', newline='') as f:
        rows = list(csv.DictReader(f))
    # Preserve the original citation shape on works without an upstream history.
    for row in rows:
        if name == 'revisions' and row.get('earlierHistory') == '':
            del row['earlierHistory']
    return rows


def apply(features):
    apply_edition(features, 'foods', 'sources', 'West African studies')
    apply_edition(features, 'inventories', 'revisions', 'West African inventories')
    apply_edition(features, 'regional', 'regional-sources', 'West African inventories')
    apply_edition(features, 'ouagadougou', 'ouagadougou-sources', 'West African studies')
    apply_edition(features, 'sahel', 'sahel-sources', 'West African culinary and language inventories')
    apply_edition(features, 'liberia', 'liberia-sources', 'West African studies')
    apply_edition(features, 'central', 'central-sources', 'Central African culinary inventories')


def apply_edition(features, foods, credits, label):
    sources = {c['key']: c for c in read(credits)}
    records = {f['id']: f['properties'] for f in features}
    for row in read(foods):
        key, food, action = row['id'], row['foodId'], row['action']
        ref, country, name = row['ref'], row['cc'], row['name']
        parent = records[ref] if ref else None
        if action in ('association', 'note', 'alias') and (not parent or parent['foodId'] != food):
            raise ValueError(key)
        citations = []
        for use in row['citations'].split(';'):
            work, section = use.split(':', 1)
            citations.append(dict(sources[work], locator=section, roles=[row['role']]))
        source = citations[0]
        evidence = dict(id=key, foodId=food, action=action, referenceId=ref, name=name,
                        aliases=[], language=row['language'], country=country, region=row['region'],
                        locality=row.get('locality', ''), precision=row['precision'], placeRole=row['role'],
                        description=row['fact'], uncertainty=row['limit'], citations=citations,
                        locator=' · '.join(c['locator'] for c in citations))
        if action in ('alias', 'note'):
            if parent['country'] != country:
                raise ValueError(key)
            parent.setdefault('westAfricaNotes', []).append(dict(evidence, basis=row['role']))
            continue
        category = row['category']
        p = dict(recordId=key, foodId=food, foodName=name, localName=name, language=row['language'],
                 country=country, continent='Africa', place=row['region'] or COUNTRIES[country],
                 precision=row['precision'], kind='tradition' if action == 'association' else action,
                 category=category, substrate='Plants' if category == 'Roots' or food in {'palm-wine', 'canjira', 'manecom'} else 'Grain',
                 ingredients=row['ingredients'], process='Unspecified', timeGroup='Unknown',
                 context=row["fact"], verified=source['verifiedOn'],
                 citation=' · '.join((source['credit'], source['title'], source['sourceUrl'])),
                 source=label,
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
    # A record may contain attachments from a different edition.
    by_id = {r['evidence']['id']: r for r in rows}
    if len(by_id) != len(rows):
        raise ValueError('Duplicate African inventory evidence')
    for ledger, suffix, count, licence in (
        ('foods', 'africa-west', 34, 'CC BY 4.0'),
        ('inventories', 'africa-west-by-sa', 33, 'CC BY-SA 4.0'),
        ('regional', 'africa-west-regional', 11, 'CC BY-SA 4.0'),
        ('central', 'africa-central', 4, 'CC BY-SA 4.0'),
        ('sahel', 'africa-west-sahel', 8, 'CC BY-SA 4.0'),
        ('liberia', 'africa-west-liberia', 1, 'CC BY 4.0'),
        ('ouagadougou', 'africa-west-dolo', 1, 'CC BY 3.0'),
    ):
        ids = {r['id'] for r in read(ledger)}
        edition = [by_id.pop(r['evidence']['id']) for r in rows if r['evidence']['id'] in ids]
        if len(edition) != count or len(ids) != count or any(
                c['license'] != licence for r in edition for c in r['evidence']['citations']):
            raise ValueError(f'Incomplete or mixed African inventory evidence in {ledger}')
        (directory / f'fermentation-atlas-{suffix}.json').write_text(
            json.dumps(edition, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n', encoding='utf-8')
    if by_id:
        raise ValueError('Unassigned African inventory evidence')
