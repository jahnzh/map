"""Verify the opt-in Italian place records against local CC BY geographic data.

See sources.csv and italy/boundaries.csv for downloads, checksums and dates.
Run with the directory holding IT.zip and the three boundary files.
"""
import hashlib
import json
from pathlib import Path

from bread_check import contains
from gazetteer import display, records
from lookup import read_csv


def checked(directory, filename, source):
    path = directory / filename
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != source['sha256']:
            raise ValueError(f'Changed geographic input {filename}')
    return path


def verify(directory):
    places = {p['placeId']: p for p in read_csv('italy/places.csv')}
    expected = {r['placeId']: r for r in read_csv('italy/containment.csv')}
    if places.keys() != expected.keys():
        raise ValueError('Containment and place IDs disagree')
    source, = (s for s in read_csv('sources.csv') if s['country'] == 'IT')
    remaining = set(places)
    for record in records(checked(directory, 'IT.zip', source)):
        pid = 'geonames:' + record[0]
        if pid in remaining:
            candidate = display(record, source['retrieved'])
            candidate['localNames'] = places[pid]['localNames']
            if candidate != places[pid] or not set(candidate['localNames'].split('|')).issubset(
                    record[1:3] + record[3].split(',')):
                raise ValueError(f'GeoNames mismatch for {pid}')
            remaining.remove(pid)
    if remaining:
        raise ValueError(f'Missing GeoNames records {remaining}')
    layers = read_csv('italy/boundaries.csv')
    if sorted(s['level'] for s in layers) != ['municipality', 'province', 'region']:
        raise ValueError('Expected three administrative levels')
    for layer in layers:
        path = checked(directory, layer['file'], layer)
        features = json.loads(path.read_bytes())['features']
        for pid, place in places.items():
            x, y = float(place['displayLon']), float(place['displayLat'])
            hits = [f['properties']['shapeName'] for f in features
                    if contains(f['geometry'], x, y)]
            unit = expected[pid][layer['level']]
            if hits != [unit]:
                raise ValueError(f'{pid} expected {unit}, found {hits}')
        del features
    print('Verified GeoNames source and three administrative levels for', len(places), 'points')


if __name__ == '__main__':
    import sys
    verify(Path(sys.argv[1]))
