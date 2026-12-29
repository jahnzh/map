"""Offline coverage comparison. Run from the repository root."""
import json
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[2]
data = root / 'public/data'
parts = json.loads((data / 'bread-atlas.json').read_text())['parts']
records = [r for i in range(parts)
           for r in json.loads((data / ('bread-atlas' + (f'-{i}' if i else '') + '.geojson')).read_text())['features']]
for label, features in [('baseline', records[:53]), ('current', records)]:
    rows = [f['properties'] for f in features]
    coords = Counter(tuple(f['geometry']['coordinates']) for f in features if f['geometry'])
    print(label, len(rows), 'records', len(set(r['foodId'] for r in rows)), 'food IDs',
          len(set(r['country'] for r in rows)), 'countries', len(coords), 'positions',
          sum(n > 1 for n in coords.values()), 'shared positions', max(coords.values()), 'max records per position')
    for k in ('continent', 'entry', 'precision', 'category', 'language', 'heat', 'leaven'):
        print(k, dict(sorted(Counter(r.get(k, 'Unknown') for r in rows).items())))
    print('primary sources', dict(Counter(urlsplit(r['sourceUrl']).hostname for r in rows)),
          len(set(r['sourceUrl'] for r in rows)), 'URLs',
          sum('title=List_of_breads&' in r['sourceUrl'] for r in rows), 'list-dependent')
    print('named alternates', sum('localName' in r for r in rows), 'non-Latin names',
          sum(any(ord(c) > 0x2ff for c in r.get('localName', '').replace(' · ', '')) for r in rows))
    print('bakeries', sum('bakery' in r for r in rows), 'recipe overlays', sum('hydration' in r for r in rows))
