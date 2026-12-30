import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { displayName, predicate } from './index.ts';
import { regionalLinks } from '../../lib/atlas-evidence.ts';
import { peers } from './peers.ts';
import { catalog } from '../../lib/food-photos/catalog.ts';
import photos from '../../../pipelines/food-photos/ledger.json' with { type: 'json' };

const read = suffix => JSON.parse(readFileSync(new URL('../../../public/data/bread-atlas' + suffix, import.meta.url)));
const all = read('.geojson').features;
const rows = all.filter(f => f.id.startsWith('labels-'));
const get = key => rows.find(f => f.id === 'labels-' + key).properties;
const search = query => rows.filter(f => predicate({ query })(f.properties)).map(f => f.id.slice(7)).sort();

test('regional records preserve shared keys without inheriting photographs or peer links', () => {
  assert.equal(rows.length, 38);
  const foods = new Set(rows.map(f => f.properties.foodId));
  assert.equal(foods.size, 27);
  assert.deepEqual([...foods].filter(id => all.some(f => !f.properties.regional && f.properties.foodId === id)).sort(),
    ['chapati', 'cornbread', 'pan-de-yuca', 'paratha', 'portuguese-sweet-bread', 'roti']);
  const lookup = catalog(photos);
  for (const { properties: p, geometry } of rows) {
    const e = p.regional;
    assert.equal(lookup(p), undefined);
    assert.ok(!peers.some(peer => peer.foods.includes(p.foodId)));
    assert.equal(!!geometry, !!e.display);
    if (e.precision === 'country') assert.equal(geometry, null);
    if (!geometry) assert.equal(p.coordinateUrl, undefined);
    for (const query of [e.name, ...e.aliases, e.region, e.locality].filter(Boolean))
      assert.ok(predicate({ query })(p), query);
  }
  assert.equal(get('mu-paratha').continent, 'Africa');
  assert.equal(get('us-cornbread').regional.region, 'North Carolina');
});

test('local names stay within their documented food and place', () => {
  assert.deepEqual(search('عيش بلدى'), ['eg-eish-baladi']);
  assert.deepEqual(search('paraoa parai'), ['nz-paraoa-parai']);
  assert.deepEqual(get('nz-paraoa-parai').regional.aliases, []);
  assert.ok(search('fry bread').includes('nz-paraoa-parai'));
  assert.deepEqual(search('Farata'), ['mu-paratha']);
  assert.deepEqual(search('Buss up shut'), ['tt-paratha']);
  assert.deepEqual(search('Malay roti'), ['za-paratha']);
  assert.deepEqual(search('Pandeyuca'), ['co-pan-de-yuca']);
  assert.deepEqual(search('Massa sovada'), ['us-portuguese-sweet-bread']);
  assert.deepEqual(search('Mohlefe'), ['ls-monepola-oa-poone-e-ncha']);
  assert.doesNotMatch(get('sr-roti').note, /festiv/i);
  assert.doesNotMatch(get('do-pan-sobao').note, /soft/i);
  const sz = get('sz-mieliebrood');
  assert.equal(sz.foodName, get('za-mieliebrood').foodName);
  assert.equal(displayName(sz), 'Mealie bread');
  assert.equal(sz.language, 'en');
  assert.equal(sz.regional.canonicalLanguage, 'af');
  assert.match(get('ls-senkhoana').note, /heavy, cohesive/);
});

test('each regional download carries its own evidence and reuse terms', () => {
  const ids = new Set();
  for (const [unit, count, license] of [['regional-wiki', 29, 'CC BY-SA 4.0'], ['basotho-by', 9, 'CC BY 4.0']]) {
    const entries = read('-' + unit + '.json');
    assert.equal(entries.length, count);
    for (const { recordId, foodId, evidence } of entries) {
      assert.ok(!ids.has(recordId));
      ids.add(recordId);
      const row = rows.find(f => f.id === recordId).properties;
      assert.equal(row.foodId, foodId);
      assert.deepEqual(row.regional, evidence);
      const links = regionalLinks(evidence);
      for (const c of evidence.citations) {
        assert.equal(c.license, license);
        assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.credit)));
        assert.ok(links.some(l => l.url === c.licenseUrl && l.label.includes(c.changes)));
        for (const url of [c.history, c.accessUrl, c.revisionUrl, c.sourceUrl].filter(Boolean))
          assert.ok(links.some(l => l.url === url));
        if (unit === 'basotho-by') {
          assert.match(c.credit, /Nkhabutlane.*de Kock.*du Rand/);
          assert.equal(c.sourceUrl, 'https://doi.org/10.1186/s42779-019-0012-8');
          assert.ok(c.locator);
        } else assert.ok(c.history && c.revisionUrl);
      }
    }
  }
});

test('one protected municipal bread has a separate factual download and no inferred links', () => {
  const id = 'eu-gi-bread-it-pane-casareccio-genzano';
  const f = all.find(row => row.id === id);
  const p = f.properties, e = p.regional;
  assert.deepEqual(read('-eu-gi-facts.json'), [{ recordId: id, foodId: p.foodId, evidence: e }]);
  assert.equal(p.foodId, 'it-pane-casareccio-genzano');
  assert.equal(f.geometry, null);
  assert.equal(e.currentMakerEligible, false);
  assert.equal(p.entry, 'product');
  assert.equal(e.placeRole, 'production area');
  assert.equal(e.registration.status, 'REGISTERED');
  assert.equal(e.registration.registrationDate, '1997-11-25');
  assert.match(e.registration.notice, /certification rights/);
  assert.match(p.uncertainty, /No producer or individual loaf/);
  assert.deepEqual(e.aliases, []);
  for (const field of ['parentId', 'localName', 'leaven', 'coordinateUrl', 'bakery', 'designation', 'recipe'])
    assert.equal(p[field], undefined);
  for (const query of ['PGI-IT-1553', 'EUGI00000013334', 'Pane casareccio Genzano', 'Genzano di Roma Lazio'])
    assert.deepEqual(all.filter(row => predicate({ query })(row.properties)).map(row => row.id), [id]);
  const italian = all.filter(row => predicate({ entry: 'product', countryName: 'Italy', continent: 'Europe' })(row.properties));
  assert.deepEqual(italian.map(row => row.properties.foodId).sort(), ['it-pane-casareccio-genzano', 'it-piadina-romagnola']);
  assert.equal(all.filter(row => row.properties.entry === 'product').length, 55);
  assert.equal(catalog(photos)(p), undefined);
  assert.ok(!peers.some(peer => peer.foods.includes(p.foodId)));
  const links = regionalLinks(e);
  assert.equal(e.citations.length, 5);
  for (const c of e.citations) {
    assert.ok(links.some(l => l.url === c.sourceUrl && l.label.includes(c.credit) && l.label.includes(c.locator)));
    assert.ok(links.some(l => l.label.includes(c.changes)));
  }
  assert.ok(links.some(l => l.url === 'https://commission.europa.eu/legal-notice_en'));
  assert.ok(!links.some(l => l.url.includes('by-sa')));
  assert.ok(e.citations.slice(1).every(c => !c.licenseUrl));
  for (const group of ['western', 'regional-wiki', 'west-core', 'west-wiki'])
    assert.ok(!read('-' + group + '.json').some(row => row.recordId === id));
});
