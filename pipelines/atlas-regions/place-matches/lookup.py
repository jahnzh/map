"""Offline geographic crosswalk for reviewed association names."""
import csv
from pathlib import Path

HERE = Path(__file__).resolve().parent
KEY = ('country', 'region', 'locality', 'precision')


def key(row):
    return tuple(row[k] for k in KEY)


def read_csv(name):
    with (HERE / name).open(encoding='utf8', newline='') as stream:
        return list(csv.DictReader(stream))


class Lookup:
    def __init__(self, *supplements):
        self.supplements = supplements
        self.places = self.index('places.csv', lambda p: p['placeId'])
        self.matches = self.index('matches.csv', key)

    def index(self, name, identify):
        result = {}
        for folder in ('', *self.supplements):
            for row in read_csv(Path(folder) / name):
                identity = identify(row)
                if result.setdefault(identity, row) != row:
                    raise ValueError(f'Conflicting {name} record for {identity}')
        return result

    def resolve(self, row):
        """Return (tuple of representative records, reason). Never overwrite input."""
        if key(row) == ("CN", "福建", "莆田", "locality"):
            return (), "Only the wider 莆田地区 association is supported"
        match = self.matches.get(key(row))
        if not match:
            return (), 'Country only' if row['precision'] == 'country' else 'Unreviewed key'
        return tuple(self.places[i] for i in match['placeIds'].split('|') if i), match['reason']


def report(stream, *supplements):
    from collections import Counter
    lookup = Lookup(*supplements)
    counts = Counter()
    matched = set()
    places = set()
    for row in csv.DictReader(stream):
        records, reason = lookup.resolve(row)
        if records:
            matched.add(key(row))
            places.update(p['placeId'] for p in records)
        counts[row['precision'], 'unresolved' if reason else 'matched'] += 1
    print(len(matched), 'matched keys,', len(places), 'places', dict(counts))


if __name__ == '__main__':
    import sys
    report(sys.stdin, *sys.argv[1:])
