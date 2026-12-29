"""Run from the repository root with python3 pipelines/fermentation-atlas/audit.py."""
import json
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parents[2]
path = root/'public/data/fermentation-atlas.geojson'
snapshot = json.loads(path.read_bytes())
entries = snapshot['features']
for filename in snapshot.get('parts', []):
    entries.extend(json.loads(path.with_name(filename).read_bytes())['features'])


def summarize(features):
    rows = [f['properties'] for f in features]
    sites = Counter(tuple(f['geometry']['coordinates']) for f in features if f['geometry'])
    print('records',len(rows),'food IDs',len({p['foodId'] for p in rows}),
          'countries/territories',len({p['country'] for p in rows} - {''}))
    print('points', len(sites), 'shared', sum(n > 1 for n in sites.values()), 'largest', max(sites.values()))
    print('distinct aliases per food', len({(p['foodId'], a) for p in rows for a in p.get('aliases',[])}))
    print('designations',sum(bool(p.get('designation')) for p in rows))
    for k in ('continent','category','kind','precision','language','source','substrate','process','timeGroup'):
        print(k, dict(sorted(Counter(p[k] for p in rows).items())))
    for region in sorted({p['continent'] for p in rows}):
        print(region,dict(Counter(p['category'] for p in rows if p['continent']==region)))


print('Curated baseline with retrospective tags')
summarize([f for f in entries if f['properties']['source']=='Curated'])
print('Current release')
summarize(entries)
