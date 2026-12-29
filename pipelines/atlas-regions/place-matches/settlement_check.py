"""Replay settlement containment against local geoBoundaries gbOpen snapshots.

See settlement_boundaries.csv for the downloads, editions, attribution and terms.
The polygons are a check on the independently sourced points, never a point source.
"""
import csv
import hashlib
import json
from pathlib import Path

from lookup import Lookup, key, read_csv


def inside_ring(x, y, ring):
    inside = False
    for a, b in zip(ring, ring[1:]):
        if (a[1] > y) != (b[1] > y):
            crossing = a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
            if x < crossing:
                inside = not inside
    return inside


def contains(geometry, x, y):
    polygons = geometry['coordinates']
    if geometry['type'] == 'Polygon':
        polygons = [polygons]
    elif geometry['type'] != 'MultiPolygon':
        raise ValueError(geometry['type'])
    return any(inside_ring(x, y, p[0]) and not any(inside_ring(x, y, h) for h in p[1:])
               for p in polygons)


def verify(directory):
    db = Lookup()
    evidence = read_csv('settlement_evidence.csv')
    expected = {}
    for row in evidence:
        places, reason = db.resolve(row)
        if reason:
            if row['ADM1'] or row['ADM2']:
                raise ValueError(key(row))
            continue
        place, = places
        if place['displayPrecision'] != 'representative-settlement':
            raise ValueError(key(row))
        for level in ('ADM1', 'ADM2'):
            expected[key(row), level] = (row[level], float(place['displayLon']),
                                         float(place['displayLat']))
    count = len(expected) // 2
    for source in read_csv('settlement_boundaries.csv'):
        path = directory / source['file']
        with path.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != source['sha256']:
                raise ValueError(f'Changed boundary snapshot: {path}')
        features = json.loads(path.read_bytes())['features']
        for k, level in list(expected):
            if (k[0], level) != (source['country'], source['level']):
                continue
            name, lon, lat = expected.pop((k, level))
            hits = [f['properties']['shapeName'] for f in features
                    if contains(f['geometry'], lon, lat)]
            if hits != [name]:
                raise ValueError(f'{k} expected {name}, found {hits}')
        del features
    if expected:
        raise ValueError('Missing boundary snapshot')
    print('Verified both administrative levels for', count, 'settlements')


def verify_inventory(directory):
    """Check an optional local inventory export without referring to its Git history."""
    def index(name):
        with (directory / name).open(encoding='utf8', newline='') as stream:
            rows = list(csv.DictReader(stream))
        result = {r['id']: r for r in rows}
        if len(result) != len(rows):
            raise ValueError(f'Duplicate ids in {name}')
        return result

    records = index('fermentation.csv')
    decisions = index('dispositions.csv')
    sources = index('sources.csv')
    evidence = {key(r): r for r in read_csv('settlement_evidence.csv')}
    if records.keys() != decisions.keys():
        raise ValueError('Inventory and disposition IDs differ')
    db = Lookup()
    matched, text_only, skipped = set(), 0, 0
    for record_id, row in records.items():
        places, reason = db.resolve(row)
        placement = decisions[record_id]['placement']
        if row['lat'] or row['lon']:
            raise ValueError(f'Expected unplaced input: {record_id}')
        if placement == 'text-only' and not places:
            text_only += 1
            continue
        if placement != 'settlement-review' or key(row) not in evidence:
            raise ValueError(f'Unexpected placement: {record_id}')
        item = evidence.pop(key(row))
        if not (item['publication'] == row['placeSource'] == sources[row['rights']]['sourceUrl']):
            raise ValueError(f'Publication mismatch: {record_id}')
        if bool(places) == bool(reason) or reason == "Unreviewed key" or len(places) > 1:
            raise ValueError(f'Missing decision: {record_id}')
        if not places:
            skipped += 1
        matched.update(p['placeId'] for p in places)
        print(record_id, ','.join(p['placeId'] for p in places) or reason)
    if evidence or len(records) != 56 or text_only != 43 or len(matched) != 10 or skipped != 3:
        raise ValueError('Unexpected settlement coverage')
    print(len(matched), "distinct points,", skipped, "unresolved settlements,", text_only, "text-only rows")


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('boundaries', type=Path, nargs='?')
    parser.add_argument('--inventory', type=Path)
    args = parser.parse_args()
    if not args.boundaries and not args.inventory:
        parser.error('Supply a boundary directory or --inventory')
    if args.boundaries:
        verify(args.boundaries)
    if args.inventory:
        verify_inventory(args.inventory)
