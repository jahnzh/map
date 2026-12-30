"""Attach scoped Southeast Asian evidence without geocoding or copying peer metadata."""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).parent
LICENSES = {'by': 'CC BY 4.0', 'by-sa': 'CC BY-SA 4.0'}
SUBSTRATES = {'Cereals': 'Grain', 'Dairy': 'Milk', 'Legumes': 'Beans', 'Meat': 'Other',
              'Fish & seafood': 'Seafood', 'Condiments': 'Plants', 'Beverages': 'Plants',
              'Fruit': 'Plants', 'Vegetables & plants': 'Plants', 'Roots': 'Plants'}


def read(name):
    with (ROOT / (name + '.csv')).open(encoding='utf-8', newline='') as stream:
        return list(csv.DictReader(stream))


def credit(s, locator, edition):
    if (s['license'] != LICENSES[edition] or
            s['licenseUrl'] != f'https://creativecommons.org/licenses/{edition}/4.0/' or
            not all(s[k].startswith('https://') for k in ('url', 'doi', 'termsPage')) or not locator):
        raise ValueError(s['key'])
    return dict(credit=s['authors'], title=s['title'], edition=s['publication'],
                roles=['Food and place'], articleUrl=s['url'], sourceUrl=s['doi'],
                accessUrl=s['metadataUrl'], termsUrl=s['termsPage'], notice=s['termsLocator'],
                locator=s['locatorBase'] + ' · ' + locator, license=s['license'],
                licenseUrl=s['licenseUrl'], changes=s['changes'], verifiedOn=s['checked'])


def local_credit(s, locator, edition):
    urls = ('articleUrl', 'revisionUrl', 'termsUrl', 'licenseUrl')
    if (s['license'] != LICENSES[edition] or
            s['licenseUrl'] != f'https://creativecommons.org/licenses/{edition}/4.0/' or
            not all(s[k].startswith('https://') for k in urls) or not locator.strip()):
        raise ValueError(s['key'])
    c = dict(credit=s['credit'], title=s['title'], roles=['Culinary evidence'],
             articleUrl=s['articleUrl'], sourceUrl=s['articleUrl'], termsUrl=s['termsUrl'],
             notice=s['notice'], locator=locator, license=s['license'], licenseUrl=s['licenseUrl'],
             changes=s['changes'], verifiedOn=s['checked'])
    if edition == 'by-sa':
        revision = s['revisionUrl'].partition('oldid=')[2]
        if not revision.isdigit() or not s['historyUrl'].startswith('https://'):
            raise ValueError(s['key'])
        c.update(revision=revision, revisionUrl=s['revisionUrl'], history=s['historyUrl'])
    else:
        c.update(accessUrl=s['revisionUrl'])
    return c


def apply(features):
    records = {f['id']: f['properties'] for f in features}
    foods = {p['foodId'] for p in records.values()}
    seen = set(records)
    for prefix, cite in [('', credit), ('local-', local_credit)]:
        apply_collection(features, records, foods, seen, prefix, cite)


def apply_collection(features, records, foods, seen, prefix, cite):
    sources = {s['key']: s for s in read(prefix + 'sources')}
    for edition in LICENSES:
        for r in read(prefix + edition):
            rid, food, action = r['id'], r['foodId'], r['action']
            if rid in seen or not rid.startswith(r['country'].lower() + '-' if prefix else 'sea-') or not r['fact'].strip():
                raise ValueError(rid)
            seen.add(rid)
            ref = records[r['reference']] if r['reference'] else None
            citations = []
            for item in r['citations'].split('|'):
                key, locator = item.split(':', 1)
                citations.append(cite(sources[key], locator, edition))
            ev = dict(id=rid, foodId=food, action=action, referenceId=r['reference'],
                      name=r['name'], language=r['language'], aliases=[], country=r['country'],
                      region=r['place'] if r['precision'] == 'region' else '',
                      locality=r['place'] if r['precision'] == 'locality' else '',
                      precision=r['precision'], placeRole=r['role'], description=r['fact'],
                      uncertainty='', locator=' · '.join(c['locator'] for c in citations),
                      citations=citations, adaptationLicense=LICENSES[edition])
            if action in ('note', 'alias', 'native'):
                if not ref or ref['foodId'] != food or ref['country'] != r['country']:
                    raise ValueError(rid)
                ref.setdefault('seaNotes', []).append(ev)
                continue
            if r['precision'] not in ('country', 'region'):
                raise ValueError(rid)
            if action == 'association':
                if not ref or ref['foodId'] != food or ref['country'] == r['country']:
                    raise ValueError(rid)
                title = ref['foodName']
            else:
                if food in foods or action not in ('family', 'tradition', 'variety') or (ref and action != 'variety'):
                    raise ValueError(rid)
                title = 'Cassava tapai' if food == 'cassava-tapai' else r['name']
            foods.add(food)
            substrate = SUBSTRATES[r['category']]
            if food in ('fish-sauce', 'kapi', 'prahok-chhoeung', 'prahok-sach', 'har-cheong') or rid == 'sg-belacan':
                substrate = 'Seafood'
            elif food == 'tauco' and prefix:
                substrate = 'Beans'
            elif food == 'sra-peang':
                substrate = 'Grain'
            first = citations[0]
            props = dict(recordId=rid, foodId=food, foodName=title, localName=r['name'],
                         kind='tradition' if action == 'association' else action,
                         country=r['country'], place=r['place'], continent='Asia', precision=r['precision'],
                         language=r['language'], category=r['category'], substrate=substrate,
                         ingredients=r['category'], process='Unspecified', timeGroup='Unknown',
                         context=r['fact'], verified=first['verifiedOn'], source='Southeast Asia',
                         sourceUrl=first['articleUrl'], licence=first['licenseUrl'], sea=ev,
                         citation=first['credit'] + ' · ' + first['title'] + ' · ' + first['sourceUrl'])
            if action == 'variety' and ref:
                props['parentId'] = ref['foodId']
            records[rid] = props
            features.append(dict(type='Feature', id=rid, geometry=None, properties=props))


def downloads(features, directory):
    groups = {(prefix, license): [] for prefix in ('', 'local-') for license in LICENSES.values()}
    for f in features:
        p = f['properties']
        rows = ([p['sea']] if 'sea' in p else []) + p.get('seaNotes', [])
        for ev in rows:
            prefix = '' if ev['id'].startswith('sea-') else 'local-'
            groups[prefix, ev['adaptationLicense']].append(dict(recordId=f['id'], evidence=ev))
    for (prefix, license), rows in groups.items():
        edition = next(key for key, value in LICENSES.items() if value == license)
        path = directory / f'fermentation-atlas-sea-{prefix}{edition}.json'
        path.write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + '\n',
                        encoding='utf-8')
