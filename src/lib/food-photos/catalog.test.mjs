import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { catalog, key } from './catalog.ts';
import photos from '../../../pipelines/food-photos/ledger.json' with { type: 'json' };

const lookup = catalog(photos);
const seen = new Set();
for (const atlas of ['bread', 'fermentation']) {
  const ref = process.env[atlas.toUpperCase() + '_SNAPSHOT'];
  const load = name => {
    const path = 'public/data/' + name;
    return JSON.parse(ref ? execFileSync('git', ['show', ref + ':' + path], { maxBuffer: 4e6 })
      : readFileSync(new URL('../../../' + path, import.meta.url)));
  };
  const root = load(atlas + '-atlas.geojson');
  const parts = atlas === 'bread'
    ? Array.from({ length: load('bread-atlas.json').parts - 1 }, (_, i) => 'bread-atlas-' + (i + 1) + '.geojson')
    : root.parts ?? [];
  const rows = [root, ...parts.map(load)].flatMap(data => data.features);
  const illustrated = rows.filter(f => lookup(f.properties));
  for (const { properties: p } of illustrated) seen.add(key(p));
  const distinct = entries => new Set(entries.map(f => f.properties.foodId)).size;
  test(atlas + ' coverage and association safety', t => {
    t.diagnostic(`${distinct(illustrated)}/${distinct(rows)} food IDs, ${illustrated.length}/${rows.length} records, ${illustrated.filter(f => !f.geometry).length} without pins`);
    const first = rows.map(f => f.properties).sort((a, b) => a.foodName.localeCompare(b.foodName))[0];
    t.diagnostic('First result ' + first.foodName + (lookup(first) ? ' illustrated' : ' text only'));
    assert.ok(illustrated.some(f => !f.geometry));
    assert.ok(illustrated.some(f => f.geometry));
    assert.equal(new Set(illustrated.map(f => f.properties.continent)).size, 6);
    for (const { properties: p } of illustrated) {
      assert.equal(lookup(p).foodId, p.foodId);
      assert.ok(!p.designation && p.kind !== 'product' && p.nondairy?.action !== 'enrich');
      assert.equal(lookup({ ...p, foodId: 'different' }), undefined);
      assert.equal(lookup({ ...p, designation: true }), undefined);
      assert.equal(lookup({ ...p, nondairy: { action: 'enrich' } }), undefined);
      assert.equal(lookup({ ...p, kind: 'product' }), undefined);
      assert.equal(lookup({ ...p, id: 'new', recordId: 'new' }), undefined);
    }
  });
}

test('each photo has explicit reachable associations and reuse terms', () => {
  assert.throws(() => catalog([...photos, photos[0]]), /Conflicting/);
  for (const p of photos) {
    assert.match(p.id, /^[a-z0-9-]+$/);
    assert.match(p.sha256, /^[a-f0-9]{64}$/);
    if (p.foodId === 'adobe-bread') {
      assert.deepEqual(p.records, ['bread/next-adobe-bread']);
      assert.equal(p.author, 'Milton E. Porter');
      assert.equal(p.alt, 'Pueblo bread loaves in a metal basin');
      assert.equal(p.license, 'Public domain (US)');
      assert.equal(p.licenseUrl, 'https://www.copyright.gov/circs/circ15a.pdf');
      assert.equal(p.source, 'https://blogs.loc.gov/families/2025/09/great-baking-bread-cakes-and-more-from-the-library-of-congress/');
      assert.equal(p.sha256, 'f2ffda87aaf542422c6b5c1cec772bdb0cadd5f4756543b20c8b243fbcde1094');
      assert.match(p.example, /Pueblo bread.*New Mexico.*1907/);
    } else {
      assert.match(p.licenseUrl, /^https:\/\/creativecommons.org\//);
      assert.match(p.license, /^CC( BY(-SA)? |0)/);
      assert.match(p.source, /^https:\/\/(commons.wikimedia.org\/wiki\/File:|doi.org\/)/);
    }
    assert.ok(p.alt && p.author && p.title && p.changes && p.retrieved && p.download);
    assert.ok(p.records.length);
    for (const record of p.records) assert.ok(seen.has(record), record);
  }
});

test('each approved image has exactly three bounded local WebP files', () => {
  const dir = new URL('../../../public/food-photos/', import.meta.url);
  const files = new Set(readdirSync(dir));
  for (const p of photos) for (const size of ['thumb', 'panel', 'large']) {
    const file = p.id + '-' + size + '.webp';
    assert.ok(files.delete(file), file);
    const data = readFileSync(new URL(file, dir));
    assert.equal(data.toString('ascii', 8, 12), 'WEBP');
    assert.ok(data.length < (size === 'thumb' ? 40000 : 800000), file);
  }
  assert.deepEqual([...files], []);
});

test('shared food IDs support independent reviewed examples without fallback', () => {
  const base = photos.find(p => p.foodId === 'injera');
  const [first, second] = base.records;
  const override = { ...base, id: 'alternate', records: [second] };
  const resolve = catalog([{ ...base, records: [first] }, override]);
  const subject = id => ({ foodId: base.foodId, id: id.split('/')[1] });
  assert.equal(resolve(subject(first)).id, base.id);
  assert.equal(resolve(subject(second)), override);
  assert.equal(resolve(subject('bread/other')), undefined);
  assert.equal(resolve({ foodId: base.foodId, recordId: first.split('/')[1] }), undefined);
  assert.equal(resolve({ ...subject(first), foodId: 'unrelated', asia: { foodId: 'injera' } }), undefined);
});

test('requested credits and regional examples stay attached to the approved record', () => {
  const forRecord = id => photos.find(photo => photo.records.includes(id));
  const crepe = forRecord('bread/asia-east-bread-banh-xeo');
  assert.equal(crepe.authorUrl, 'https://www.hungryhuy.com/');
  assert.equal(crepe.author, 'HungryHuy');
  assert.ok(crepe.adjacentCredit);
  const muffin = forRecord('bread/world-english-muffin');
  assert.equal(muffin.author, 'Sarah Stierch');
  assert.equal(muffin.license, 'CC BY 4.0');
  assert.ok(muffin.adjacentCredit);
  assert.match(forRecord('fermentation/tapai-west-java').example, /Malaysian tapai pulut/);
  assert.match(forRecord('fermentation/tarhana-turkey').example, /yogurt.*Cretan/);
});
