"""Verify reviewed CC0 Wikidata structured claims against pinned entity JSON.

https://www.wikidata.org/wiki/Wikidata:Licensing, retrieved 2026-12-29.
Run with a directory containing Q<number>.json files from wikidata.csv.
"""
import json
from pathlib import Path
import sys
import unicodedata

from lookup import Lookup


def claim_values(entity, prop):
    return [claim['mainsnak']['datavalue']['value']
            for claim in entity['claims'][prop]
            if claim['rank'] != 'deprecated' and claim['mainsnak']['snaktype'] == 'value']


def display(entity, source, labels):
    qid = source['qid']
    if entity['id'] != qid or str(entity['lastrevid']) != source['revision']:
        raise ValueError(f'Unexpected Wikidata revision for {qid}')
    if source['countryItem'] not in {v['id'] for v in claim_values(entity, 'P17')}:
        raise ValueError(f'Country mismatch for {qid}')
    point, = claim_values(entity, 'P625')
    if point['globe'] != 'http://www.wikidata.org/entity/Q2':
        raise ValueError(f'Unexpected globe for {qid}')
    name = entity['labels']['en']['value']
    lang = source['language']
    labels.add(entity['labels'][lang]['value'])
    return dict(placeId='wikidata:' + qid, country=source['country'],
                adminCodes=source['country'], type=source['type'], name=name,
                asciiName=unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode(),
                displayLat=str(point["latitude"]),
                displayLon=str(point['longitude']), displayPrecision='representative-area',
                sourceUrl='https://www.wikidata.org/wiki/' + qid,
                modified=entity['modified'][:10], retrieved=source['retrieved'],
                attribution='Wikidata CC0 https://creativecommons.org/publicdomain/zero/1.0/',
                localNames='|'.join(sorted(labels)))


def verify(directory, *supplements):
    db = Lookup(*supplements)
    remaining = {i for i in db.places if i.startswith('wikidata:')}
    for source in db.index('wikidata.csv', lambda row: row['qid']).values():
        qid = source['qid']
        entity = json.loads((directory / (qid + '.json')).read_text(encoding='utf8'))
        place_id = 'wikidata:' + qid
        labels = {k[2] or k[1] for k, m in db.matches.items() if m['placeIds'] == place_id}
        if display(entity['entities'][qid], source, labels) != db.places[place_id]:
            raise ValueError(f'Changed record for {qid}')
        remaining.remove(place_id)
    if remaining:
        raise ValueError(f'Missing records: {remaining}')
    print('Verified all pinned Wikidata records')


if __name__ == '__main__':
    verify(Path(sys.argv[1]), *sys.argv[2:])
