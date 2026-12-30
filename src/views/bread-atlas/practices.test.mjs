import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predicate, displayName } from './index.ts';
import { peers } from './peers.ts';
import { relatedFoods } from '../fermentation-atlas/atlas.ts';
import { sameAssociation, regionalLinks, uniqueLinks } from '../../lib/atlas-evidence.ts';
import { catalog } from '../../lib/food-photos/catalog.ts';
import ledger from '../../../pipelines/food-photos/ledger.json' with { type: 'json' };

const read = name => JSON.parse(readFileSync(new URL('../../../public/data/' + name, import.meta.url)));
const all = read('bread-atlas.geojson').features;
const added = all.filter(f => f.id.startsWith('queue-'));
const record = key => all.find(f => f.id === key).properties;
const search = query => all.filter(f => predicate({ query })(f.properties)).map(f => f.id);

test('text-only practices keep native spellings, separate photo membership and all source links', () => {
  const photo = catalog(ledger);
  const evidence = read('bread-atlas-practices.json');
  assert.equal(added.length, 31);
  assert.equal(new Set(added.map(f => f.properties.foodId)).size, 16);
  assert.equal(evidence.length, added.length);
  assert.equal(evidence.flatMap(r => r.evidence.citations).length, 43);
  for (const { id, geometry, properties: p } of added) {
    const e = p.regional;
    assert.equal(geometry, null);
    assert.equal(e.display, undefined);
    assert.equal(p.coordinateUrl, undefined);
    assert.equal(photo(p), undefined);
    assert.equal(displayName(p), e.name);
    assert.deepEqual(evidence.find(r => r.recordId === id), { recordId: id, foodId: p.foodId, evidence: e });
    for (const query of [e.name, ...e.aliases, p.foodName, e.region, e.locality, p.countryName].filter(Boolean))
      assert.ok(predicate({ query })(p), id + ' ' + query);
    const links = regionalLinks(e);
    for (const c of e.citations) {
      assert.equal(c.license, 'CC BY-SA 4.0');
      for (const url of [c.revisionUrl, c.history, c.articleUrl, c.licenseUrl, c.termsUrl, c.accessUrl])
        assert.ok(links.some(link => link.url === url), url);
      assert.ok(links.some(link => link.label.includes(c.credit) && link.label.includes(c.locator)));
    }
  }
  for (const spelling of ['মোগলাই পরোটা', 'মোঘলাই পরোটা', 'মুঘলাই পরোটা'])
    assert.deepEqual(search(spelling), ['queue-in-mughlai-paratha']);
  assert.deepEqual(search('تندوری روٹی'), ['queue-pk-tandoori-roti']);
  assert.deepEqual(search('Murthal'), ['queue-in-paratha-murthal']);
  const murthal = record('queue-in-paratha-murthal');
  assert.deepEqual([murthal.foodId, murthal.entry, murthal.category], ['paratha', 'tradition', 'Flatbread']);
  assert.equal(murthal.parentId, undefined);
  assert.deepEqual(murthal.regional.aliases, []);
});

test('Gujarati phulka is scoped to one chapati association', () => {
  const p = record('queue-in-phulka-rotli');
  assert.deepEqual([p.foodName, p.foodId, p.language, p.regional.region], ['Chapati', 'chapati', 'gu', 'Gujarat']);
  assert.deepEqual(p.regional.aliases, ['Phulka rotli']);
  for (const q of ['ફૂલકા રોટલી', 'Phulka rotli']) assert.deepEqual(search(q), [p.id]);
  assert.deepEqual(p.regional.citations.map(c => c.revision), ['1390120528', '655330']);
  assert.match(p.regional.citations[1].locator, /caption.*ફૂલકા રોટલી/);
  assert.equal(record('asia-east-bread-rotlo').foodId, 'rotlo');
});

test('naming evidence has independent credits and does not extend an association', () => {
  const tiger = record('world-tiger-bread'), swazi = record('labels-sz-mieliebrood');
  assert.equal(tiger.country, 'NLD');
  assert.deepEqual(search('San Francisco Bay Area'), [tiger.id]);
  assert.deepEqual(search('Sinkhwa semmbila lesibilisiwe'), [swazi.id]);
  assert.equal(displayName(swazi), 'Mealie bread');
  assert.equal(swazi.foodName, 'Mieliebrood');
  assert.deepEqual(swazi.regional.aliases, []);
  assert.equal(swazi.nameNote.language, 'ss');
  assert.equal(swazi.regional.citations[0].license, 'CC BY-SA 4.0');
  for (const [slug, p] of [['tiger-name', tiger], ['swazi-name', swazi]]) {
    assert.deepEqual(read('bread-atlas-' + slug + '.json'), p.nameNote);
    assert.equal(p.nameNote.id, p.id);
    assert.equal(p.nameNote.foodId, p.foodId);
  }
  const refs = tiger.nameNote.citations;
  assert.deepEqual(refs.map(c => c.revision), ['1392348959', '1385237201', '5394820']);
  const links = uniqueLinks(regionalLinks(tiger.nameNote));
  for (const ref of refs) {
    assert.equal(ref.license, 'CC BY-SA 4.0');
    for (const url of [ref.history, ref.articleUrl, ref.revisionUrl, ref.termsUrl, ref.licenseUrl])
      assert.equal(links.filter(link => link.url === url).length, 1);
    assert.ok(links.some(link => link.label.includes(ref.credit) && link.label.includes(ref.locator)));
  }
  assert.deepEqual(links.find(l => l.url === 'https://creativecommons.org/licenses/by-sa/3.0/'),
    { label: refs[2].legacyNotice, url: refs[2].legacyLicenseUrl });
  assert.match(refs[2].legacyNotice, /CC BY-SA 3.0.*history/);
  assert.equal(swazi.nameNote.citations.length, 1);
  assert.deepEqual(search('Dutch Crunch'), [tiger.id]);
  const [c] = swazi.nameNote.citations;
  assert.match(c.articleUrl, /#page=22$/);
  assert.match(c.licenseUrl, /#page=3$/);
  assert.match(c.credit, /European Union 2019/);
  assert.match(c.license, /2011\/833\/EU/);
});

test('Vienna stays paired in both directions, New York and Laterza remain separate', () => {
  const ferment = read('fermentation-atlas.geojson').features;
  const target = id => ferment.find(f => f.properties.foodId === id).properties;
  const kaiser = target('at-kaisersemmel');
  const vienna = record('west-wiki-bread-at-kaisersemmel');
  assert.ok(sameAssociation(vienna, kaiser));
  assert.equal(relatedFoods('bread-atlas', kaiser, [{ properties: vienna }]).length, 1);
  for (const f of added) {
    const p = f.properties;
    assert.ok(!ferment.some(t => sameAssociation(p, t.properties)), f.id);
    assert.ok(!peers.some(peer => peer.foods.includes(p.foodId) && p.foodId !== kaiser.foodId));
  }
  for (const id of ['at-kaisersemmel', 'pane-di-laterza'])
    assert.deepEqual(relatedFoods('bread-atlas', target(id), added), []);
  assert.equal(all.find(f => f.properties.foodId === 'pumpernickel').id, 'pumpernickel-deu');
});
