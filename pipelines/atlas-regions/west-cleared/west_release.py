"""Offline Western imports. Each collection has its own source ledger and terms.

See sources.csv and wiki/sources.csv for per-source links, dates and notices.
Import with importlib.import_module('pipelines.atlas-regions.west-cleared.west_release').
"""
import argparse
import hashlib
import json
from urllib.parse import urlsplit
from collections import Counter

if __package__:
    from .verify import ROOT, index, read, require, verify
else:
    from verify import ROOT, index, read, require, verify

COLLECTIONS = ('core', 'cider', 'wiki')
MANIFESTS = {
    'SHA256SUMS': 'f0f801d292fb8f25424e257728adb46f869baac86da75a17eeb1542d784f61f4',
    'wiki/SHA256SUMS': 'f5238863f6d75fc91b4d649705cc582dc1bc9b765a4cda743ca3a406d67bc51a',
}
# Pass these rules to the Bread lead's fingerprint check before loading product children.
BREAD_PARENTS = {
    'world-' + food: dict(action='parent', target=food, reviewedRowSha256=digest)
    for food, digest in {
        'mollete': 'c2569d0d9abf1ac468bf79889e52036ee55d196bf9b879ecc55abc95e8791975',
        'pa-de-pages': 'c79c6a2b6c37611725f53f3366a206aee9c4a534bd1a81a8f09377dc51238901',
        'panettone': '3b951b6be6ac6706c1dccedc897c404bda4e71a04ed241059b70335d5ee10691',
        'piadina': 'b03c685ab2defdd09f420dd6326ca2bd6b2acbdf3f23ba9a59c716ca99e88f5d',
    }.items()
}
ATTACH = {
    'west-cleared-bread-ftira': 'world-ftira',
    'west-cleared-bread-fougasse': 'world-fougasse',
    'west-cleared-fermentation-ftira': 'ftira-mt',
}
CANONICAL = {'bialy': 'Bialy', 'cider': 'Cider', 'berliner-weisse': 'Berliner Weisse'}
FERMENTATION = {
    'bread': ('Cereals', 'Grain'), 'beer': ('Beverages', 'Grain'),
    'dairy': ('Dairy', 'Milk'), 'pickle': ('Vegetables & plants', 'Plants'),
    'beverage': ('Beverages', 'Plants'), 'cider': ('Beverages', 'Plants'),
    'seeds': ('Vegetables & plants', 'Plants'),
}
FIELDS = ('id foodId name aliases language kind parentId category country region '
          'locality precision description uncertainty verifiedOn').split()


def citation(source, roles, verified):
    url = source['sourceUrl']
    return dict(source, title=source.get('sourceTitle', source.get('title')),
                articleUrl=url, roles=roles, verifiedOn=verified,
                revision=source.get('revision', ''), revisionUrl=source.get('revisionUrl', ''))


def normalize(row, atlas, relation, target, attrs, credits):
    ev = {k: row[k] for k in FIELDS}
    ev.update(aliases=json.loads(row['aliases']), locator=attrs['locator'], citations=credits,
              attributes=attrs)
    if atlas == 'fermentation' and ev['parentId'] == 'pretzel':
        ev['parentAtlas'] = 'bread'
    return dict(atlas=atlas, relation=relation, targetId=target, west=ev)


def core_entries(collection):
    groups = verify()
    for batch in (('bread', 'fermentation') if collection == 'core' else ('cider',)):
        for item in groups[batch]:
            row = item['record']
            attrs = json.loads(row['attributes'])
            roles = {'sourceUrl': row['sourceUrl'], 'placeSource': row['placeSource']}
            if 'relatedSource' in attrs:
                roles['relatedSource'] = attrs['relatedSource']
            sources = index(item['credits'], 'sourceUrl')
            credits = [citation(sources[url], [k for k, v in roles.items() if v == url],
                                row['verifiedOn']) for url in dict.fromkeys(roles.values())]
            target = ATTACH.get(row['id'], '')
            relation = 'evidence' if target else 'association'
            if batch == 'cider':
                relation = 'designation'
            yield normalize(row, 'fermentation' if batch == 'cider' else batch,
                            relation, target, attrs, credits)


def wiki_entries():
    folder = ROOT / 'wiki'
    for line in (folder / 'SHA256SUMS').read_text(encoding='utf-8').splitlines():
        digest, name = line.split('  ')
        require(hashlib.sha256((folder / name).read_bytes()).hexdigest() == digest, name)
    sources = index(read('wiki/sources.csv'), 'sourceUrl')
    rows = read('wiki/records.csv')
    require(set(sources) == {r['sourceUrl'] for r in rows}, 'Wikimedia credits')
    for row in rows:
        url = row['sourceUrl']
        s = sources[url]
        page = urlsplit(url)
        base = f'https://{page.netloc}/w/index.php' if page.fragment else url
        require(s['licenseUrl'] == 'https://creativecommons.org/licenses/by-sa/4.0/'
                and s['revision'].isdigit() and s['revisionUrl'] == base + '?oldid=' + s['revision']
                and 'contributors' in s['credit'] and s['changes'] and row['locator'], row['id'])
        credits = [citation(s, ['sourceUrl', 'placeSource'], row['verifiedOn'])]
        attrs = {'locator': row['locator']}
        if row['leaven']:
            attrs['leaven'] = row['leaven']
        yield normalize(row, row['atlas'], row['relation'], row['targetId'], attrs, credits)


def area_package():
    """Separate department evidence keyed by the same product IDs as the designations."""
    result = {}
    for item in verify()['areas']:
        row = item['record']
        citations = [citation(source, [role], '2026-12-29')
                     for source, role in zip(item['credits'], ('productArea', 'departments'), strict=True)]
        result[row['productId']] = dict(row, departments=json.loads(row['departments']),
                                        citations=citations)
    return result


def package(collection):
    """Row-keyed export. A glossary term is searchable but has no food identity."""
    require(collection in COLLECTIONS, collection)
    manifest = 'wiki/SHA256SUMS' if collection == 'wiki' else 'SHA256SUMS'
    require(hashlib.sha256((ROOT / manifest).read_bytes()).hexdigest() == MANIFESTS[manifest],
            'Recheck changed release ' + collection)
    entries = wiki_entries() if collection == 'wiki' else core_entries(collection)
    result = {}
    for entry in entries:
        ev = entry['west']
        key = ev['id']
        require(key not in result and bool(ev['foodId']) == (entry['relation'] != 'glossary'), key)
        require(bool(entry['targetId']) == (entry['relation'] == 'evidence'), key)
        result[key] = entry
    return result


def properties(atlas, entry, country):
    ev = entry['west']
    source = ev['citations'][0]
    attrs = ev['attributes']
    food = ev['foodId']
    bread = atlas == 'bread'
    place = ev['locality'] or ev['region'] or country['countryName' if bread else 'place']
    props = dict(west=ev, foodId=food, foodName=CANONICAL.get(food, ev['name']),
                 country=country['iso3'] if bread else ev['country'], continent=country['continent'],
                 language=ev['language'], precision=ev['precision'], sourceUrl=source['sourceUrl'],
                 citation=' · '.join([source['title'], ev['locator'], source['sourceUrl']]))
    if ev['parentId'] and ev.get('parentAtlas', atlas) == atlas:
        props['parentId'] = ev['parentId']
    if bread:
        props.update(id=ev['id'], entry=ev['kind'], city=place, sourceTitle=source['title'],
                     category=ev['category'].capitalize(), note=ev['description'],
                     checked=ev['verifiedOn'], uncertainty=ev['uncertainty'],
                     licenseUrl=source['licenseUrl'], localName=' · '.join(ev['aliases']))
        props.update({k: attrs[k] for k in ('leaven', 'heat', 'shape', 'grain') if k in attrs})
    else:
        category, substrate = FERMENTATION[ev['category']]
        props.update(recordId=ev['id'], place=place, localName=ev['name'], aliases=ev['aliases'],
                     context=ev['description'] + ' ' + ev['uncertainty'], source=source['credit'],
                     licence=source['licenseUrl'], kind=ev['kind'], verified=ev['verifiedOn'],
                     category=category, substrate=substrate, timeGroup='Unknown',
                     ingredients=attrs.get('ingredients', 'Unknown'),
                     process=attrs.get('process', 'Bread & batter' if ev['category'] == 'bread'
                                       else 'Unspecified'))
        if entry['relation'] == 'designation':
            props.update(category='Cider designations', designation=True)
    return props


def display(ev, lookup):
    if lookup is None or ev['precision'] == 'country':
        return None
    matches, reason = lookup.resolve(ev)
    if not matches:
        ev['unmapped'] = reason
        return None
    point, = matches
    key = tuple(ev[k] for k in ('country', 'region', 'locality', 'precision'))
    basis = lookup.matches[key]['basis']
    lon, lat = float(point['displayLon']), float(point['displayLat'])
    require(point['country'] == ev['country'] and -180 <= lon <= 180 and -90 <= lat <= 90
            and basis and point['sourceUrl'].startswith('https://'), ev['id'])
    ev['display'] = dict(point, basis=basis, licenseUrl=point['attribution'].split()[-1],
                         changes='Selected a representative display location for the named area.')
    return dict(type='Point', coordinates=[lon, lat])


def apply(atlas, items, countries, collection, lookup=None):
    """Attach one collection after lead construction, preserving existing geometry and labels."""
    require(atlas in ('bread', 'fermentation'), atlas)
    existing = index(items, 'id')
    known = {item['properties']['foodId'] for item in items}
    additions, attachments = [], []
    for key, entry in package(collection).items():
        if entry['atlas'] != atlas or entry['relation'] == 'glossary':
            continue
        ev = entry['west']
        food = ev['foodId']
        country = countries[ev['country']]
        geometry = display(ev, lookup)
        if entry['targetId']:
            target = existing[entry['targetId']]['properties']
            code = country['iso3'] if atlas == 'bread' else ev['country']
            require(target['foodId'] == food and target['country'] == code and 'west' not in target
                    and target['foodName'] == CANONICAL.get(food, ev['name']), key)
            attachments.append((target, ev))
            continue
        if entry['relation'] == 'family':
            require(food == 'cider' and food in known and not any(
                x['properties']['foodId'] == food and x['properties']['country'] == ev['country']
                for x in items), key)
        else:
            require(food not in known, key)
        require(key not in existing, key)
        known.add(food)
        props = properties(atlas, entry, country)
        if geometry:
            point = ev['display']
            props.update(coordinateUrl=point['sourceUrl'], coordinateCredit=point['attribution'],
                         displayPrecision=point['displayPrecision'])
        additions.append(dict(type='Feature', id=key, geometry=geometry, properties=props))
    for target, ev in attachments:
        target['west'] = ev
    items.extend(additions)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export', choices=(*COLLECTIONS, 'areas'))
    args = parser.parse_args()
    if args.export == 'areas':
        print(json.dumps(area_package(), sort_keys=True, ensure_ascii=False))
    elif args.export:
        print(json.dumps(package(args.export), sort_keys=True, ensure_ascii=False))
    else:
        for name in COLLECTIONS:
            print(name, Counter((e['atlas'], e['relation']) for e in package(name).values()))
