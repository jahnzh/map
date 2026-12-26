"""The Invisible Ocean • stdlib snapshot of Argo GDAC, downloaded 2026-12-26 UTC.
Argo (2000). Argo float data and metadata from Global Data Assembly Centre
(Argo GDAC). SEANOE. https://doi.org/10.17882/42182 • CC BY 4.0
https://www.seanoe.org/data/00311/42182/ • https://creativecommons.org/licenses/by/4.0/
These data were collected and made freely available by the international Argo
project and the national programs that contribute to it. https://argo.ucsd.edu/
https://argo.ucsd.edu/data/how-to-use-argo-files/ explains delayed-mode QC.

Curated across basins for sustained coverage and movement in 2021–22 using
https://data-argo.ifremer.fr/ar_index_global_prof.txt.gz (discovery only).
Frozen identifiers and SHA-256 in invisible-ocean/floats.csv. Input template
https://data-argo.ifremer.fr/dac/{dac}/{wmo}/{wmo}_prof.nc is mutable.
Use --refresh to explicitly accept updated bytes and rewrite the manifest.
Keep pipelines/raw/invisible-ocean on external storage (~203 MB).
"""
import argparse
import csv
import hashlib
import json
import math
import struct
import urllib.request
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'pipelines/raw/invisible-ocean'
MANIFEST = ROOT / 'pipelines/invisible-ocean/floats.csv'
OUT = ROOT / 'public/data/invisible-ocean.json'
UA = "MapGlobeExplorer/1.0 (https://github.com/jahnzh/map)"
EPOCH = datetime(1950, 1, 1)
START = datetime(2021, 1, 1)
END = datetime(2023, 1, 1)


class Profiles:
    """Read fixed-size NetCDF classic (CDF-1) variables, one profile at a time."""
    def __init__(self, data):
        if data[:8] != b'CDF\x01\0\0\0\0':
            raise ValueError('Expected classic NetCDF without record variables')
        self.data = data
        offset = 8

        def uint():
            nonlocal offset
            value, = struct.unpack_from('>I', data, offset)
            offset += 4
            return value

        def block(length):
            nonlocal offset
            start = offset
            offset += (length + 3) & ~3
            return data[start:start + length]

        def entries(tag):
            actual, count = uint(), uint()
            if (actual, count) != (0, 0) and actual != tag:
                raise ValueError('Unexpected NetCDF header')
            for _ in range(count):
                yield block(uint()).decode()

        def attributes():
            for _ in entries(12):
                block((0, 1, 1, 2, 4, 4, 8)[uint()] * uint())

        dims = {name: uint() for name in entries(10)}
        sizes = list(dims.values())
        self.count = dims['N_PROF']
        attributes()
        self.fields = {}
        for name in entries(11):
            ids = [uint() for _ in range(uint())]
            # N_PROF is the outer dimension of the station variables.
            if ids and ids[0] == list(dims).index('N_PROF'):
                ids = ids[1:]
            width = math.prod(sizes[d] for d in ids)
            attributes()
            kind, _, start = uint(), uint(), uint()
            fmt = struct.Struct(f'>{width}{" bshifd"[kind]}')
            self.fields[name] = start, fmt

    def row(self, key, i=0):
        start, fmt = self.fields[key]
        return fmt.unpack_from(self.data, start + i * fmt.size)


# Local conservative caps on reported adjustment uncertainty, not Argo standards.
PARAMS = [('PRES', 0, 2100, 5), ('TEMP', -3, 42, .02), ('PSAL', 0, 42, .05)]


def levels(file, i, counts):
    columns = []
    for key, lo, hi, limit in PARAMS:
        field = key + '_ADJUSTED'
        values = file.row(field, i)
        flags = file.row(field + '_QC', i)[0]
        errors = file.row(field + '_ERROR', i)
        columns.append([v if flag == ord('1') and lo <= v <= hi and 0 <= err <= limit else None
                        for v, flag, err in zip(values, flags, errors, strict=True)])
    # Shallowest valid paired observation per bin, finer near the surface.
    bins = {}
    for p, t, s in zip(*columns, strict=True):
        if None in (p, t, s):
            continue
        counts['paired'] += 1
        bin_id = p // 10 if p < 200 else 20 + (p - 200) // 50
        if bin_id not in bins or p < bins[bin_id][0]:
            bins[bin_id] = (p, t, s)
    counts['shown'] += len(bins)
    return [[round(p, 1), round(t, 3), round(s, 3)] for p, t, s in sorted(bins.values())]


def extract(file, wmo, counts):
    assert file.row('REFERENCE_DATE_TIME')[0] == b'19500101000000'
    fixes = []
    cycles = set()
    for i in range(file.count):
        def get(key):
            return file.row(key, i)[0]

        if not (START - EPOCH).days <= get('JULD') < (END - EPOCH).days:
            continue
        counts['in window'] += 1
        assert get('PLATFORM_NUMBER').strip().decode() == wmo
        if (get('DIRECTION') != b'A' or get('DATA_MODE') != b'D'
                or not get('VERTICAL_SAMPLING_SCHEME').startswith(b'Primary')):
            counts['direction/mode/scheme'] += 1
            continue
        lon, lat = get('LONGITUDE'), get('LATITUDE')
        if (get('JULD_QC') != b'1' or get('POSITION_QC') != b'1'
                or not (-180 <= lon <= 180 and -90 <= lat <= 90)):
            counts['time/position'] += 1
            continue
        cycle = get('CYCLE_NUMBER')
        if cycle in cycles:
            raise ValueError(f'Check duplicate ascent {wmo}/{cycle}')
        cycles.add(cycle)
        samples = levels(file, i, counts)
        counts['fixes'] += 1
        counts['empty'] += not samples
        date = EPOCH + timedelta(days=get('JULD'))
        fixes.append(dict(date=date.isoformat(timespec='seconds') + 'Z', cycle=cycle,
                          xy=[round(lon, 4), round(lat, 4)], samples=samples))
    if not fixes:
        raise ValueError(f'No usable fixes for {wmo}')
    return sorted(fixes, key=lambda f: f['date'])


def build_invisible_ocean(refresh=False):
    RAW.mkdir(parents=True, exist_ok=True)
    with MANIFEST.open() as f:
        rows = list(csv.DictReader(f))
    floats = []
    counts = Counter()
    for row in rows:
        wmo = row['wmo']
        name = f'{wmo}_prof.nc'
        url = f"https://data-argo.ifremer.fr/dac/{row['dac']}/{wmo}/{name}"
        path = RAW / name
        if refresh or not path.exists():
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=90) as resp:
                data = resp.read()
        else:
            data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if digest != row['sha256'] and not refresh:
            raise ValueError(f'{url} changed. Restore frozen cache or rerun with --refresh.')
        fixes = extract(Profiles(data), wmo, counts)
        if refresh and path.exists() and path.read_bytes() != data:
            old = hashlib.sha256(path.read_bytes()).hexdigest()
            path.rename(RAW / f'{old}-{name}')
        if not path.exists():
            path.write_bytes(data)
        row['sha256'] = digest
        floats.append(dict(wmo=wmo, sourceUrl=url, fixes=fixes))
        print(wmo, len(fixes), sum(bool(f['samples']) for f in fixes), fixes[0]['date'], fixes[-1]['date'])
    text = json.dumps(floats, separators=(',', ':'), allow_nan=False)
    if len(text) > 3_000_000:
        raise ValueError('Snapshot exceeds budget')
    OUT.write_text(text, encoding='utf-8')
    if refresh:
        with MANIFEST.open('w') as f:
            writer = csv.DictWriter(f, fieldnames=rows[0].keys(), lineterminator='\n')
            writer.writeheader()
            writer.writerows(rows)
    print(len(floats), 'floats', counts, OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--refresh', action='store_true')
    build_invisible_ocean(parser.parse_args().refresh)
