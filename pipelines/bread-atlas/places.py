"""Regenerate public domain Natural Earth country label points from a pinned input."""
import csv
import hashlib
import json
import sys
from pathlib import Path

SOURCE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson'
DIGEST = '239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255'


def extract(path):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError('Review Natural Earth update before replacing digest')
    rows = []
    for feature in json.loads(data)['features']:
        p = feature['properties']
        a2, a3 = p['ISO_A2_EH'], p['ISO_A3_EH']
        if len(a2) != 2 or a3 != p['ADM0_A3'] or not a2.isalpha():
            continue
        rows.append((a2, a3, p['ADMIN'], p['CONTINENT'], round(p['LABEL_X'], 3), round(p['LABEL_Y'], 3)))
    with Path(__file__).with_name('places.csv').open('w', newline='', encoding='utf8') as f:
        writer = csv.writer(f, lineterminator='\n')
        writer.writerow(['id', 'iso3', 'countryName', 'continent', 'lon', 'lat'])
        writer.writerows(sorted(rows))


if __name__ == '__main__':
    extract(Path(sys.argv[1]))
