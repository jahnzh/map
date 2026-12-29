"""Offline CC BY 4.0 evidence and GeoNames references, 2026-12-29.
See sources.csv and ../place-matches/settlement_publications.csv for credits.
"""
import json
from collections import Counter
from importlib import import_module

from . import validate as inputs

geo = import_module(__package__.rsplit('.', 1)[0] + '.place-matches.lookup')
check = inputs.check


def placement(row, decision, lookup, settlements, publications, evidence):
    """Text-only evidence cannot acquire a point, even if a future lookup expands."""
    if decision['placement'] == 'text-only':
        return None
    key = geo.key(row)
    location = settlements.pop(key)
    check(location['publication'] == row['placeSource'] == row['sourceUrl'], row['id'])
    origin = publications[location['publication']]
    check(origin['licenseUrl'] == inputs.LICENSE, row['id'])
    evidence.update(settlement=location, publication=origin)
    points, reason = lookup.resolve(row)
    check(key in lookup.matches and len(points) <= 1 and bool(points) != bool(reason), row['id'])
    if not points:
        evidence['unmapped'] = reason
        return None
    point, = points
    check(point['country'] == row['country'] and point['displayPrecision'] == 'representative-settlement'
          and point['attribution'].endswith(inputs.LICENSE), row['id'])
    evidence['display'] = dict(point, basis=lookup.matches[key]['basis'], licenseUrl=inputs.LICENSE,
                               changes='Selected a settlement reference. Coordinates unchanged.')
    return dict(type='Point', coordinates=[float(point[k]) for k in ('displayLon', 'displayLat')])


def substrate(row):
    # Only group materials documented for this association. Other includes unknown.
    food = row['foodId']
    if food in ('gyagawere', 'momoni', 'lanhouin'):
        return 'Seafood'
    if food in ('iru', 'iru-pete', 'okpehe', 'ugba'):
        return 'Beans'
    if row['category'] == 'Cereals' or food in ('kunun-zaki', 'burukutu', 'chicha', 'calugi'):
        return 'Grain'
    if row['category'] == 'Roots' or food in ('colonche', 'agadagidi', 'ogiri', 'taruba',
                                             'yakupa', 'tiquira', 'caicuma', 'caxiri', 'tucupi'):
        return 'Plants'
    if food == 'ogogoro' and row['region'] == 'Niger Delta':
        return 'Plants'
    return 'Other'


def records(features, countries):
    rows, actions, credits, terms = inputs.load_inputs()
    base = [f['properties'] for f in features]
    inputs.validate(rows, actions, credits, terms, inputs.original(base))
    decisions, sources = map(inputs.keyed, (actions, credits))
    known = {p['foodId']: p['foodName'] for p in base}
    check(not (inputs.NEW | {'iru-pete'}) & known.keys(), 'Reconcile non-dairy identity overlap')
    lookup = geo.Lookup()
    settlements = {geo.key(r): r for r in geo.read_csv('settlement_evidence.csv')}
    publications = {r['publication']: r for r in geo.read_csv('settlement_publications.csv')}
    pins = Counter()
    for row in rows:
        rid, food, cc = row['id'], row['foodId'], row['country']
        action = decisions[rid]
        attrs = json.loads(row['attributes'])
        source = sources[row['rights']]
        citation = dict(source, articleUrl=source['sourceUrl'], roles=['food', 'place'],
                        notice=source['copyright'], revision='', revisionUrl='')
        fields = 'id foodId name language country region locality precision description uncertainty category kind parentId'
        ev = {k: row[k] for k in fields.split()}
        ev.update(action, **attrs, citations=[citation], aliases=[],
                  terms=[t for t in terms if t['id'] == rid or (t['scope'] == 'article' and t['foodId'] == food)])
        geometry = placement(row, action, lookup, settlements, publications, ev)
        if geometry:
            pins[cc] += 1
            ev['scope'] = {'MX': 'Producer interview location', 'NG': 'Village production documented in a study',
                           'AR': 'Non-commercial production studied in town'}[cc]
        place = attrs.get('displayLocality') or row['locality'] or row['region'] or countries[cc]['place']
        props = dict(recordId=rid, foodId=food, foodName=known.get(food, row['name']),
                     localName=row['name'], language=row['language'], kind=row['kind'],
                     country=cc, continent=countries[cc]['continent'], place=place,
                     precision=row['precision'], category=row['category'], substrate=substrate(row),
                     process='Unspecified', ingredients='Unknown', timeGroup='Unknown',
                     context=row['description'] + ' ' + row['uncertainty'], nondairy=ev,
                     verified=row['verifiedOn'], source=source['credit'], sourceUrl=row['sourceUrl'],
                     licence=source['licenseUrl'], citation=' · '.join((source['credit'], source['title'],
                     attrs['locator'], row['sourceUrl'])))
        if row['parentId']:
            props['parentId'] = row['parentId']
        if geometry:
            point = ev['display']
            props.update(coordinateUrl=point['sourceUrl'], coordinateCredit=point['attribution'],
                         displayPrecision=point['displayPrecision'])
        yield dict(type='Feature', id=rid, properties=props, geometry=geometry)
    check(not settlements and pins == {'MX': 6, 'NG': 2, 'AR': 2}, 'Settlement decisions changed')


def download(items, directory):
    records = [dict(recordId=f['id'], foodId=f['properties']['foodId'], evidence=f['properties']['nondairy'])
               for f in items if 'nondairy' in f['properties']]
    data = json.dumps(records, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n'
    check(len(records) == 56 and len(data.encode()) <= 3_000_000, 'Unexpected non-dairy export')
    (directory / 'fermentation-atlas-nondairy.json').write_text(data, encoding='utf-8')
