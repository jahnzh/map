#!/usr/bin/env python3
"""Build 100 cultural records from two independent hand-checked CSVs, offline.

Retrieved 2026-12-27. English Wikipedia contributors, https://en.wikipedia.org/wiki/
+ article in each CSV (food facts and place header coordinates respectively).
Additional ja: entries use Japanese Wikipedia, https://ja.wikipedia.org/wiki/ + title.
Máfil local label: Spanish Wikipedia contributors, https://es.wikipedia.org/wiki/Sidra
(Chile, 2026-12-27). Original summaries and classifications, rounded coordinates. Data CC BY-SA 4.0,
https://creativecommons.org/licenses/by-sa/4.0/ under section 7 of
https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en. No media reused.
Frontiers papers (full URLs in PAPERS, also checked 2026-12-27) are CC BY.
See README for scope, attribution, editorial decisions and refresh instructions.
"""
import csv
import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote

ROOT = Path(__file__).resolve().parent.parent
INPUT = ROOT / 'pipelines/fermentation-atlas'
OUT = ROOT / 'public/data/fermentation-atlas.geojson'
PAPERS = {
    'study': ('Kinema • regional context and time · Kharnaior & Tamang (2022)',
              'https://www.frontiersin.org/journals/microbiology/articles/10.3389/fmicb.2022.868383/full'),
    'review': ('Kimchi • ingredients and standards · Mukherjee et al. (2022)',
               'https://www.frontiersin.org/journals/nutrition/articles/10.3389/fnut.2022.902642/full'),
}


def write_geojson(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8")
    kb = path.stat().st_size / 1024
    print(f"  ✓ {path.relative_to(ROOT)} ({len(features):,} features, {kb:.1f} KB)")


def rows(name):
    with (INPUT / f'{name}.csv').open(encoding='utf-8', newline='') as stream:
        yield from csv.DictReader(stream)


def wiki(article):
    lang, _, page = article.rpartition(':')
    lang = lang or 'en'
    if lang not in ('en', 'ja', 'es'):
        raise ValueError(article)
    page = unquote(page)
    return page.replace('_', ' '), f'https://{lang}.wikipedia.org/wiki/{quote(page, safe="(),")}'


def time_group(duration):
    """Index the reported units. Never convert a minimum into a typical value."""
    if not duration:
        return 'Unknown'
    units = re.findall(r'hour|overnight|day|week|month|year', duration)
    if not units:
        raise ValueError(duration)
    if len(set(units)) > 1:
        return 'Mixed units'
    return 'Hours / overnight' if units[0] in ('hour', 'overnight') else units[0].title() + 's'


def records():
    places = {r['article']: r for r in rows('places')}
    names, seen = {}, set()
    for row in rows('traditions'):
        key, food = row['recordId'], row['foodId']
        if key in seen or not all(re.fullmatch('[a-z0-9]+(-[a-z0-9]+)*', s) for s in (key, food)):
            raise ValueError(key)
        seen.add(key)
        if names.setdefault(food, row['foodName']) != row['foodName']:
            raise ValueError(food)
        place = places[row.pop('anchor')]
        point = [round(float(place[k]), 4) for k in ('longitude', 'latitude')]
        if not (-180 <= point[0] <= 180 and -90 <= point[1] <= 90):
            raise ValueError(place)
        title, source = wiki(row.pop('article'))
        extra = row.pop('additional')
        if extra:
            if extra in PAPERS:
                label, url = PAPERS[extra]
            else:
                name, url = wiki(extra)
                credit = {'ja': 'Japanese account', 'es': 'Local name · Spanish Wikipedia contributors'}
                label = credit.get(extra.rpartition(':')[0], 'Producer') + ' · ' + name
            row.update(extraLabel=label, extraUrl=url)
        row.update(kind='tradition', verified='2026-12-27', place=place['place'],
                   precision=place['precision'], coordinateUrl=wiki(place['article'])[1],
                   timeGroup=time_group(row['duration']), sourceUrl=source,
                   citation=f'Wikipedia contributors · {title} · {source}')
        yield {'type': 'Feature', 'id': key, 'geometry': {'type': 'Point', 'coordinates': point},
               'properties': {k: v for k, v in row.items() if v}}


def build_fermentation_atlas():
    write_geojson(OUT, list(records()))


if __name__ == '__main__':
    build_fermentation_atlas()
