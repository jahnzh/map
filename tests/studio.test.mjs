// node --test tests/studio.test.mjs (Node 22.18+)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isReady, layers, origin, project, selected } from '../src/studio/project.ts';

import { graphicsAvailable } from '../src/studio/launch.ts';

const ids = layers.map(l => l.id);
const signal = new AbortController().signal;

test('only literal deployed layer choices are accepted', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  for (const bad of [[], ['local'], ['bread-atlas', 'bread-atlas'], ['__proto__'], ['../../views.local'],
    ['https://user:pass@localhost/'], ['bread-atlas?token=x'], ['bread-atlas', 'other'], [null]]) {
    assert.throws(() => selected(bad));
    await assert.rejects(project(bad, signal, 500));
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(selected(ids).map(l => l.id), ids);
  for (const malformed of [null, 'bread-atlas', {}, 1]) assert.throws(() => selected(malformed));
});

test('usable graphics require a live context or a device, and probes are released', async () => {
  const webgl = () => null;
  const broken = async () => { throw Error('unavailable'); };
  for (const gpu of [undefined, { requestAdapter: async () => null }, { requestAdapter: broken },
    { requestAdapter: async () => ({ requestDevice: broken }) }])
    assert.equal(await graphicsAvailable({ webgl, gpu }), false);
  let destroyed = 0;
  const gpu = { requestAdapter: async () => ({ requestDevice: async () => ({ destroy: () => destroyed++ }) }) };
  assert.equal(await graphicsAvailable({ webgl, gpu }), true);
  assert.equal(destroyed, 1);
  const live = () => ({ isContextLost: () => false, getExtension: () => ({ loseContext: () => destroyed++ }) });
  assert.equal(await graphicsAvailable({ webgl: live, gpu }), true);
  assert.equal(destroyed, 2);
});

test('ready is exclusive to the active frame, exact origin and protocol', () => {
  const source = {};
  const ready = { origin, source, data: { rustgis: 'ready' } };
  assert.equal(isReady(ready, source), true);
  for (const overrides of [{ origin: 'null' }, { origin: origin + '.invalid' }, { source: {} },
    ...[null, 'ready', [], { rustgis: 'ready', text: 'other' }, { rustgis: 'project' },
      Object.create({ rustgis: 'ready' })].map(data => ({ data }))])
    assert.equal(isReady({ ...ready, ...overrides }, source), false);
  assert.equal(isReady({ ...ready, source: null }, null), false);
});

test('current public snapshots retain every row, attribute, point and null geometry', async t => {
  const data = new Map();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /^https:\/\/jahnzh\.github\.io\/map\/data\/(bread-atlas|fermentation-atlas|microbial-world-of-food|a-thousand-lighthouses|ancient-world|languages)\.geojson$/);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    const file = new URL(url).pathname.split('/').pop();
    const body = JSON.parse(await readFile(new URL('../public/data/' + file, import.meta.url)));
    const expected = structuredClone(body.features);
    if (file === 'fermentation-atlas.geojson') {
      for (const { properties: p } of expected) {
        if (p.source === 'FermDB' || p.source === 'Dairy inventory') p.citation += ' · ' + p.sourceUrl;
        for (const e of [p.maghreb, ...(p.maghrebNotes ?? [])].filter(Boolean)) {
          for (const c of e.citations) Object.assign(c, body.maghrebCredits[c.key]);
        }
      }
    }
    data.set(file, expected);
    return { ok: true, json: async () => body };
  });
  const map = JSON.parse(await project(ids, signal, 1280)).maps[0];
  assert.equal(map.layers.length, ids.length);
  for (const [i, { dataset, credit }] of map.layers.entries()) {
    const source = data.get((layers[i].file ?? layers[i].id) + '.geojson');
    assert.ok(credit.includes(layers[i].source));
    if (layers[i].id === 'a-thousand-lighthouses') {
      assert.match(credit, /© OpenStreetMap contributors/);
      assert.match(credit, /opendatacommons.org/);
      assert.match(credit, /planet-/);
    }
    if (layers[i].id === 'world-languages') assert.match(credit, /Glottolog 5.4 CLDF · CC BY 4.0/);
    assert.equal(dataset.features.length, source.length);
    const keys = dataset.fields.map(f => f.name);
    for (const [j, row] of source.entries()) {
      const { geometry, attrs } = dataset.features[j];
      if (!row.geometry) assert.equal(geometry, null);
      else assert.deepEqual([geometry.Point.x, geometry.Point.y], row.geometry.coordinates);
      for (const [key, v] of Object.entries(row.properties)) {
        const value = attrs[keys.indexOf(key)];
        if (v == null) assert.equal(value, 'Null');
        else if (!['string', 'number'].includes(typeof v)) assert.deepEqual(JSON.parse(value.Text), v);
        else assert.equal(value.Float ?? value.Text, v);
      }
    }
  }
});

test('invalid snapshots fail closed', async t => {
  let body;
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => body }));
  body = { type: 'FeatureCollection', parts: ['second.geojson'], features: [{ type: 'Feature', geometry: null, properties: {} }] };
  await assert.rejects(project(['fermentation-atlas'], signal, 500), /complete Fermentation/);
  for (const geometry of [{ type: 'LineString' }, { type: 'Point', coordinates: [0, 91] },
    { type: 'Point', coordinates: ['1', 2] }, { type: 'Point', coordinates: [Infinity, -1] }]) {
    body = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties: {} }] };
    await assert.rejects(project([ids[0]], signal, 500));
  }
});

test('new tab gets only allowed IDs, once, without an opener or URL data', async t => {
  const { openStudioTab, receiveSelection } = await import('../src/studio/launch.ts');
  const opened = [];
  const location = { hash: '', pathname: '/map/' };
  const history = { replaceState: () => { location.hash = ''; } };
  const window = { open: (...args) => opened.push(args) };
  for (const [name, value] of Object.entries({ location, history, window })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else delete globalThis[name];
    });
  }
  assert.throws(() => openStudioTab(['local']));
  assert.equal(opened.length, 0);
  openStudioTab(ids);
  const [[url, target, features]] = opened;
  assert.match(url, /^\?studio#studio-[a-f0-9-]{36}$/);
  assert.equal(target, '_blank');
  assert.equal(features, 'noopener,noreferrer');
  location.hash = url.slice(url.indexOf('#'));
  assert.deepEqual(await receiveSelection(), ids);
  assert.deepEqual(await receiveSelection(), []);
  location.hash = '#studio-bread-atlas&data=local';
  assert.deepEqual(await receiveSelection(), []);
});

test('narrow projects keep complete attribution outside the drawing in a portable table', async t => {
  t.mock.method(globalThis, 'fetch', async url => ({
    ok: true,
    json: async () => JSON.parse(await readFile(new URL('../public/data/' + url.split('/').pop(), import.meta.url))),
  }));
  for (const width of [360, 390]) {
    const { maps, tables } = JSON.parse(await project(['a-thousand-lighthouses', 'world-languages'], signal, width));
    assert.match(maps[0].layers[0].credit, /© OpenStreetMap contributors/);
    assert.match(maps[0].layers[1].credit, /Glottolog 5.4 CLDF/);
    assert.match(tables[0].features[0].attrs[1].Text, /planet-261214/);
    assert.match(tables[0].features[1].attrs[2].Text, /studio-credits.html#glottolog/);
    assert.ok(maps[0].camera.res * width > 40075000);
  }
});
