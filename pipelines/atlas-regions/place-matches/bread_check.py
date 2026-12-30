"""Replay the reviewed Bread keys and optional offline containment checks.

See bread_boundaries.csv for exact polygon snapshots, dates and credits.
The polygons only check point locations. They supply no display coordinates.
"""
import csv
import hashlib
import json
from pathlib import Path

from lookup import Lookup, key, read_csv


def in_ring(x, y, ring):
    inside = False
    for a, b in zip(ring, ring[1:]):
        if (a[1] > y) != (b[1] > y):
            if x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]):
                inside = not inside
    return inside


def contains(geometry, x, y):
    polygons = geometry['coordinates']
    if geometry['type'] == 'Polygon':
        polygons = [polygons]
    elif geometry['type'] != 'MultiPolygon':
        raise ValueError(geometry['type'])
    return any(in_ring(x, y, p[0]) and not any(in_ring(x, y, h) for h in p[1:])
               for p in polygons)


def decisions_for(batch):
    return read_csv('bread_decisions.csv' if batch == 'bread94' else 'northern/decisions.csv')


def inventory(paths, batch='bread94'):
    """Read only the selected IDs from one or more local exports."""
    decisions = {r['id']: r for r in decisions_for(batch)}
    seen = set()
    for path in paths:
        with path.open(encoding='utf8', newline='') as stream:
            for row in csv.DictReader(stream):
                if row['id'] not in decisions:
                    continue
                if row['id'] in seen or key(row) != key(decisions[row['id']]):
                    raise ValueError(f"Duplicate or changed key for {row['id']}")
                seen.add(row['id'])
    if seen != decisions.keys():
        raise ValueError(f'Missing approved keys {decisions.keys() - seen}')
    print('Verified', len(seen), 'approved keys')


def boundaries(directory, batch='bread94'):
    db = Lookup(batch)
    pending = {r['placeId']: r for r in decisions_for(batch) if r['placeId']}
    count = len(pending)
    for source in read_csv('bread_boundaries.csv'):
        if not any(row['file'] == source['file'] for row in pending.values()):
            continue
        path = directory / source['file']
        with path.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != source['sha256']:
                raise ValueError(f'Changed snapshot {path}')
        features = json.loads(path.read_bytes())['features']
        for pid, row in list(pending.items()):
            if row['file'] != source['file']:
                continue
            point = db.places[pid]
            x, y = float(point['displayLon']), float(point['displayLat'])
            field = 'name' if path.name.startswith('10m_') else 'shapeName'
            hits = [f['properties'][field] for f in features
                    if f['properties'].get('iso_a2', row['country']) == row['country']
                    and contains(f['geometry'], x, y)]
            if hits != [row['containingUnit']]:
                raise ValueError(f'{pid} expected {row["containingUnit"]}, found {hits}')
            del pending[pid]
        del features
    if pending:
        raise ValueError(f'Missing containment checks for {list(pending)}')
    print('Verified containment for', count, 'distinct display points')


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--batch', choices=('bread94', 'northern'), default='bread94')
    parser.add_argument('--inventory', nargs='+', type=Path)
    parser.add_argument('--boundaries', type=Path)
    args = parser.parse_args()
    if args.inventory:
        inventory(args.inventory, args.batch)
    if args.boundaries:
        boundaries(args.boundaries, args.batch)
    if not args.inventory and not args.boundaries:
        parser.error('supply --inventory and/or --boundaries')
