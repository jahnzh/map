"""Offline regional imports and licence-specific downloads. See atlas-regions/*/README.md."""
import json
from importlib import import_module

prefix = f"{__package__}." if __package__ else ""
asia = import_module(prefix + "asia_release")
west = import_module(prefix + "atlas-regions.west-cleared.west_release")


def apply(atlas, items, countries):
    asia.apply(atlas, items, countries)
    lookup = asia.geo.Lookup()
    for name in west.COLLECTIONS:
        west.apply(atlas, items, countries, name, lookup)


def downloads(atlas, items, directory):
    """Keep evidence on its own terms, separate from the host record and its coordinates."""
    groups = {'asia-wiki': [], 'asia-maff': [], 'west-wiki': [], 'west-core': []}
    if atlas == 'fermentation':
        groups['west-cider'] = []
    for item in items:
        props = item['properties']
        for group in ('asia', 'west'):
            evidence = props.get(group)
            if not evidence:
                continue
            if group == 'asia':
                rights = {source['rights'] for source in evidence['citations']}
                # Preserve the full credit chain, including separately licensed supplements.
                release = 'asia-' + (next(iter(rights)) if len(rights) == 1 else 'mixed')
                if release not in ('asia-wiki', 'asia-maff', 'asia-cc-by', 'asia-cn-notice', 'asia-mixed'):
                    raise ValueError(f'Unreviewed evidence terms for {item["id"]}')
                groups.setdefault(release, [])
            elif props.get('designation'):
                release = 'west-cider'
            else:
                release = 'west-wiki' if evidence['id'].startswith('west-wiki-') else 'west-core'
            groups[release].append(dict(recordId=item['id'], foodId=props['foodId'], evidence=evidence))
    if atlas == 'bread':
        groups['glossary'] = [r['west'] for r in west.package('wiki').values()
                              if r['relation'] == 'glossary']
    else:
        groups['areas'] = west.area_package()
    for group, records in groups.items():
        target = directory / f'{atlas}-atlas-{group}.json'
        target.write_text(json.dumps(records, ensure_ascii=False, sort_keys=True,
                                     separators=(',', ':')) + '\n', encoding='utf-8')
