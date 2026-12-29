"""Cross-check selected records against local, hash-verified editions."""
import csv
import json
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile


def polish_sheet(file):
    with ZipFile(file) as book:
        strings = [''.join(x.itertext()) for x in ET.fromstring(book.read('xl/sharedStrings.xml'))]
        sheet = ET.fromstring(book.read('xl/worksheets/sheet1.xml'))
    return {int(row.get('r')): [strings[int(cell.findtext('{*}v'))].strip() for cell in row[:3]]
            for row in sheet.findall('.//{*}row') if int(row.get('r')) > 1}


def check_evidence(directory, releases):
    with (directory / 'umbria').open(encoding='utf-8', newline='') as stream:
        umbria = list(csv.reader(stream, delimiter=';'))
    poland = polish_sheet(directory / 'pl450')
    for batch in ('bread', 'fermentation'):
        for item in releases[batch]:
            row = item['record']
            locator = json.loads(row['attributes'])['locator']
            if row['rights'] == 'pl450':
                number = int(re.search(r'row (\d+)', locator)[1])
                province, _, name = poland[number]
                if (row['region'], row['name']) != (province, name):
                    raise ValueError(row['id'])
            if row['rights'] == 'umbria':
                number = int(re.search(r'record (\d+)', locator)[1])
                if umbria[number][0].casefold() != row['name'].casefold():
                    raise ValueError(row['id'])

    with (directory / 'inao-siqo').open(encoding='utf-8-sig', newline='') as stream:
        products = {r['idproduit']: r for r in csv.DictReader(stream) if r['categorie'] == 'Cidre'}
    for item in releases['cider']:
        row = item['record']
        attrs = json.loads(row['attributes'])
        for product in attrs['products']:
            source = products[product['productId']]
            if (source['id_appellation'] != attrs['appellationId']
                    or source['signe_ue'].strip() != attrs['designation']
                    or source['id_denomination_geo'] != product['denominationId']
                    or source['denomination'] != product['denomination']
                    or source['appellation'].split(' ou ')[0] != row['name']):
                raise ValueError(row['id'])

    areas = {item['record']['productId']: item['record'] for item in releases['areas']}
    with (directory / 'inao-bridge').open(encoding='cp1252', newline='') as stream:
        matches = [(r['IdProduit'], r['IDA'], r['Aire geographique'])
                   for r in csv.DictReader(stream, delimiter=';') if r['IdProduit'] in areas]
    if sorted(matches) != sorted((p, r['areaId'], r['area']) for p, r in areas.items()):
        raise ValueError('Product to area bridge')
    for key in ('inao-ao', 'inao-ig'):
        departments = {r['areaId']: set() for r in areas.values() if r['coverageRights'] == key}
        with (directory / key).open(encoding='cp1252', newline='') as stream:
            for entry in csv.DictReader(stream, delimiter=';'):
                if entry['IDA'] in departments:
                    departments[entry['IDA']].add(entry['Département'])
        for row in areas.values():
            if row['coverageRights'] == key:
                if sorted(departments[row['areaId']]) != json.loads(row['departments']):
                    raise ValueError(row['area'])
