"""Offline checks and credited JSON Lines export. See sources.csv for dates, URLs and terms."""
import argparse
import csv
import hashlib
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RELEASES = {'bread': 'bread.csv', 'fermentation': 'fermentation.csv',
            'cider': 'west-cider/fermentation.csv'}
FIELDS = ('id foodId kind parentId name language aliases country region locality precision '
          'lat lon placeSource category description attributes sourceTitle sourceUrl rights '
          'verifiedOn uncertainty').split()


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def read(file):
    with (ROOT / file).open(encoding='utf-8', newline='') as stream:
        return list(csv.DictReader(stream))


def index(rows, field):
    keyed = {r[field]: r for r in rows}
    require(len(keyed) == len(rows) and '' not in keyed, field)
    return keyed


def verify(evidence=None):
    for line in (ROOT / 'SHA256SUMS').read_text().splitlines():
        digest, file = line.split('  ')
        require(hashlib.sha256((ROOT / file).read_bytes()).hexdigest() == digest, file)
    ledger = index(read('sources.csv'), 'rights')
    links = index(list(ledger.values()), 'sourceUrl')
    for key, s in ledger.items():
        require(all(s[k] for k in ('credit', 'changes', 'edition', 'sourceTitle', 'license')), key)
        date.fromisoformat(s['retrievedOn'])
        for field in ('termsUrl', 'sourceUrl', 'licenseUrl', 'resourceUrl'):
            if field == 'resourceUrl' and not s[field]:
                continue
            if field == 'licenseUrl' and key in ('afyon', 'trabzon'):
                continue
            require(re.fullmatch(r'https://\S+', s[field]), key)
        if s['sourceUrl'].startswith('https://doi.org/'):
            require(s['notice'] and '©' in s['credit'] and 'MDPI' in s['credit'], key)
        if evidence and s['sha256']:
            with (evidence / key).open('rb') as stream:
                require(hashlib.file_digest(stream, 'sha256').hexdigest() == s['sha256'], key)

    ids, labels, foods, products = set(), {}, {}, set()
    output = {}
    for release, file in RELEASES.items():
        batch = output[release] = []
        for r in read(file):
            key, food = r['id'], r['foodId']
            require(list(r) == FIELDS and None not in r.values(), key)
            prefix = 'west-cider-fermentation' if release == 'cider' else 'west-cleared-' + release
            require(key == prefix + '-' + food and key not in ids, key)
            ids.add(key)
            require(re.fullmatch('[a-z0-9]+(-[a-z0-9]+)*', food), key)
            require(re.fullmatch('[A-Z]{2}', r['country']) and not r['lat'] and not r['lon'], key)
            level = 'locality' if r['locality'] else 'region' if r['region'] else 'country'
            require(r['precision'] == level and r['placeSource'] in links, key)
            attrs, aliases = json.loads(r['attributes']), json.loads(r['aliases'])
            require(attrs['locator'] and r['description'] and r['uncertainty'], key)
            require(isinstance(aliases, list) and food != r['parentId'], key)
            identity = (r['name'], r['country'], r['region'], r['locality'], r['language'], aliases)
            require(foods.setdefault(food, identity) == identity, key)
            for name in [r['name'], *aliases]:
                folded = ''.join(c for c in unicodedata.normalize('NFKD', name.casefold()) if c.isalnum())
                require(folded and labels.setdefault(folded, food) == food, key)
            source = ledger[r['rights']]
            require(all(source[k] == r[k] for k in ('sourceTitle', 'sourceUrl')), key)
            require(date.fromisoformat(r['verifiedOn']) >= date.fromisoformat(source['retrievedOn']), key)
            credits = [source]
            if 'relatedSource' in attrs:
                credits.append(links[attrs['relatedSource']])
            if release == 'cider':
                require(source['rights'] == 'inao-siqo' and r['parentId'] == 'cider', key)
                require(r['kind'] == 'product' and attrs['scope'] == 'cider-designation', key)
                for p in attrs['products']:
                    require(p['productId'] not in products and p['denominationId'], key)
                    products.add(p['productId'])
            else:
                require(source['license'] == 'CC BY 4.0', key)
            batch.append(dict(record=r, credits=credits))
    areas = index(read('areas.csv'), 'productId')
    require(products == areas.keys() and len(products) == 7, 'area joins')
    output['areas'] = []
    for r in areas.values():
        require('communeCodes' not in r and json.loads(r['departments']), r)
        credits = [ledger[r[k]] for k in ('rights', 'coverageRights')]
        require(all(s['license'] == 'Licence Ouverte' for s in credits), r)
        output['areas'].append(dict(record=r, credits=credits))
    require([len(output[k]) for k in RELEASES] == [78, 40, 6], 'release size')
    if evidence:
        from evidence import check_evidence
        check_evidence(evidence, output)
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--evidence', type=Path, help='Optional local files named by ledger key')
    parser.add_argument('--export', choices=[*RELEASES, 'areas'])
    args = parser.parse_args()
    releases = verify(args.evidence)
    if args.export:
        for item in releases[args.export]:
            print(json.dumps(item, ensure_ascii=False, sort_keys=True))
    else:
        for label in RELEASES:
            rows = [item['record'] for item in releases[label]]
            print(label, len(rows))
            for field in ('category', 'rights', 'country', 'precision'):
                print(field, dict(Counter(r[field] for r in rows)))
