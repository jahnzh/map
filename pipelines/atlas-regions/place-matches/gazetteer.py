"""Read local GeoNames country dumps and audit the curated records.

https://download.geonames.org/export/dump/ (2026-12-29), GeoNames CC BY 4.0.
See sources.csv for exact downloads. No network access or inventory dependency.
"""
import hashlib
import io
import sys
import unicodedata
import zipfile
from pathlib import Path

from lookup import Lookup


def records(archive):
    with zipfile.ZipFile(archive) as z, z.open(archive.stem + '.txt') as src:
        for line in io.TextIOWrapper(src, encoding='utf8'):
            row = line.rstrip('\n').split('\t')
            if len(row) != 19 or row[8] != archive.stem:
                raise ValueError(f'Unexpected GeoNames row in {archive}')
            yield row


def display(row, retrieved):
    scope = '.'.join([row[8], *row[10:14]]).rstrip('.')
    area = not row[7].startswith('PPL')
    return dict(placeId='geonames:' + row[0], country=row[8], adminCodes=scope,
                type=row[7], name=row[1], asciiName=row[2],
                displayLat=row[4], displayLon=row[5],
                displayPrecision='representative-area' if area else 'representative-settlement',
                sourceUrl='https://www.geonames.org/' + row[0] + '/',
                modified=row[18], retrieved=retrieved,
                attribution='GeoNames CC BY 4.0 https://creativecommons.org/licenses/by/4.0/')


def normalized(name):
    return unicodedata.normalize('NFC', name).strip().casefold()


class AdminIndex:
    """Exact primary or ASCII name within a supplied country and administrative level."""

    def __init__(self, rows, retrieved):
        self.index = {}
        for row in rows:
            if row[7] not in ('ADM1', 'ADM2', 'ADM3', 'ADM4'):
                continue
            place = display(row, retrieved)
            for name in set(map(normalized, row[1:3])):
                if name:
                    self.index.setdefault((row[8], row[7], name), []).append(place)

    def find(self, country, level, name, *, parent=None, code=None):
        matches = self.index.get((country, level, normalized(name)), [])
        if parent:
            matches = [p for p in matches if p['adminCodes'].startswith(parent + '.')]
        if code:
            matches = [p for p in matches if len(p["adminCodes"].split(".")) == int(level[-1]) + 1
                       and p["adminCodes"].split(".")[-1] == code]
        if len(matches) > 1:
            return None, 'Multiple administrative units'
        if not matches:
            return None, 'No exact name within supplied scope'
        return matches[0], ''


def verify(directory, *supplements):
    db = Lookup(*supplements)
    remaining = {i: p for i, p in db.places.items() if i.startswith("geonames:")}
    count = len(remaining)
    for source in db.index('sources.csv', lambda row: row['country']).values():
        path = directory / (source['country'] + '.zip')
        with path.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != source['sha256']:
                raise ValueError(f'Archive differs from reviewed snapshot: {path}')
        for row in records(path):
            place_id = 'geonames:' + row[0]
            if place_id in remaining:
                expected = remaining.pop(place_id)
                labels = expected.pop("localNames").split("|")
                allowed = set(row[1:3] + row[3].split(","))
                allowed.update(k[2] or k[1] for k, m in db.matches.items()
                               if m["placeIds"] == place_id)
                if expected != display(row, source["retrieved"]) or set(labels) - allowed:
                    raise ValueError(f"Changed record: {place_id} {set(labels) - allowed}")
    if remaining:
        raise ValueError(f'Missing records: {list(remaining)}')
    print('Verified', count, 'GeoNames records')


if __name__ == '__main__':
    verify(Path(sys.argv[1]), *sys.argv[2:])
