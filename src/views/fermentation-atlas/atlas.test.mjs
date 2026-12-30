// node --test src/views/fermentation-atlas/atlas.test.mjs (Node 24)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expandCredits, familyName, isComparison, camera, clusters, groupSites, orderedResults, site, clearFood, deepLink, focusId, matches, relatedFoods, requestedFood, reset } from './atlas.ts';

const { features } = JSON.parse(readFileSync(new URL('../../../public/data/fermentation-atlas.geojson', import.meta.url)));
function navigate(food, view = 'fermentation-atlas') {
  globalThis.location = new URL(`https://example.org/map/?view=${view}&tag=one&food=${food}&tag=two#map`);
  globalThis.history = {
    state: { keep: true },
    replaceState(state, _, url) {
      assert.equal(state, this.state);
      globalThis.location = url;
    },
  };
  return requestedFood(location.searchParams);
}

test('initial invalid, empty and ambiguous IDs are removed before interaction', () => {
  for (const value of ['bad-id', '', 'injera&food=kimchi']) {
    assert.equal(deepLink(features, navigate(value)), undefined);
    assert.equal(location.href, 'https://example.org/map/?view=fermentation-atlas&tag=one&tag=two#map');
    assert.equal(deepLink(features, requestedFood(location.searchParams)), undefined);
  }
});

test('style reload retains valid focus and clearing leaves other URL state alone', () => {
  const id = navigate('injera');
  assert.equal(deepLink(features, id).properties.foodName, 'Injera');
  assert.equal(matches(features, { ...reset, food: id }).length, 2);
  clearFood(id);
  assert.equal(deepLink(features, id).properties.foodId, 'injera');
  clearFood();
  assert.equal(location.href, 'https://example.org/map/?view=fermentation-atlas&tag=one&tag=two#map');
  assert.equal(deepLink(features, id), undefined);
});

test('switching views discards our outgoing filter and rejects inherited IDs', () => {
  const id = navigate('injera');
  navigate('kimchi', 'microbial-world-of-food');
  clearFood(id);
  assert.equal(location.searchParams.get('food'), 'kimchi');
  const other = navigate('injera', 'bread-atlas');
  clearFood(id);
  assert.equal(location.searchParams.has('food'), false);
  navigate('injera');
  assert.equal(deepLink(features, other), undefined);
  assert.equal(location.searchParams.has('food'), false);
});

test('only link to documented sibling records, including individually catalogued rye breads', () => {
  const targets = ['rye-sourdough', 'pumpernickel', 'borodinsky'].map(foodId => ({ properties: { foodId } }));
  const entries = features.filter(f => f.properties.foodId === 'rye-sourdough');
  const links = entries.map(f => relatedFoods('bread-atlas', f.properties, targets).map(t => t.foodId));
  assert.deepEqual(links, [['rye-sourdough'], ['rye-sourdough', 'pumpernickel'], ['rye-sourdough', 'borodinsky']]);
  assert.deepEqual(relatedFoods('bread-atlas', entries[1].properties, []), []);
  assert.deepEqual(relatedFoods('microbial-world-of-food', entries[2].properties, targets).map(t => t.foodId), ['rye-sourdough']);
});

test('default, filtered and expanded clusters conserve every association', () => {
  assert.deepEqual(matches(features, reset), features);
  const sites = groupSites(features);
  assert.equal(groupSites(features.filter(f => !f.id.startsWith('asia-east-') && !f.id.startsWith('west-') && !f.properties.nondairy)).size, 234);
  const largest = [...sites.values()].sort((a,b) => b.length - a.length)[0];
  assert.equal(largest.length, 90);
  for (const [key, group] of sites) {
    assert.deepEqual(matches(features, {...reset, site:key}), group);
  }
  const ids = features.filter(f => f.geometry).map(f => f.id).sort();
  for (const zoom of [0,1.96,2.5,4,6,10,12]) {
    const groups = clusters(sites, zoom, largest[0]);
    assert.deepEqual(groups.flatMap(g => g.entries.map(e => e.id)).sort(), ids);
    for (const {entries, expand} of groups) {
      if (expand) {
        assert.ok(expand > zoom);
        assert.ok(clusters(groupSites(entries), expand).length > 1);
      } else assert.equal(new Set(entries.map(site)).size, 1);
    }
    assert.equal(groups.find(g => g.entries.includes(largest[0])).entries.length,90);
  }
  for (const facet of ['kind','process','substrate','precision','category','continent','timeGroup']) {
    const options = new Set(features.map(e => e.properties[facet]));
    const count = [...options].reduce((sum, value) => sum + matches(features,{...reset,[facet]:value}).length,0);
    assert.equal(count,features.length,facet);
  }
});

test('local text, diacritics, aliases, token order and filters', () => {
  for (const [query,food] of [['馒头','mantou'],['饅頭','mantou'],['甘酒','amazake'],['막걸리','makgeolli'],
    ['نان','naan'],['नान','naan'],['လက်ဖက်','lahpet'],['김치','kimchi'],['แก',''],['tequila missing',''],
    ['champus ecuador','champus'],['Mageu','mahewu'],['ethiopia እንጀራ','injera'],['axone','aakhone']]) {
    const hits = matches(features,{...reset,query});
    if (food) assert.ok(hits.some(e=>e.properties.foodId === food),query);
    else assert.equal(hits.length,0,query);
  }
  assert.equal(matches(features,{...reset,continent:'Europe',query:'馒头'}).length,0);
});

test('incoming food links open the documented sibling geography and retain every variant', () => {
  const countries = {agadagidi:'NG', bushera:'UG', champus:'EC CO PE', hussuwa:'SD',
    mahewu:'ZA ZW', nunu:'NG BF GH', mantou:'CN', naan:'PK AF IN IR'};
  for (const [id, codes] of Object.entries(countries)) {
    const focus = deepLink(features,navigate(id));
    assert.equal(focus.properties.country,codes.split(' ')[0]);
    assert.deepEqual(Array.from(new Set(matches(features,{...reset,food:id}).map(e=>e.properties.country))), codes.split(' '));
    const view = ['mantou','naan'].includes(id) ? 'bread-atlas' : 'microbial-world-of-food';
    const sibling = JSON.parse(readFileSync(new URL('../../../public/data/'+view+'.geojson',import.meta.url)));
    const [result] = relatedFoods(view,focus.properties,sibling.features);
    assert.equal(result.foodName,focus.properties.foodName);
  }
});

test('designation scope stays independent of nationwide food and method filters', () => {
  const labels = matches(features, {...reset,scope:'designations'});
  const foods = matches(features, {...reset,scope:'foods'});
  assert.equal(labels.length, 6);
  assert.equal(foods.length, 1707);
  assert.ok(labels.every(f => !f.geometry && f.properties.parentId === 'cider' && f.properties.designation));
  assert.deepEqual(foods, features.filter(f => !f.properties.designation));
  assert.equal(matches(features, {...reset,scope:'designations',substrate:'Grain'}).length, 0);
});

test('Odisha evidence requires a corresponding Bread snapshot entry to enable its link', () => {
  const p = features.find(f=>f.properties.foodId==='chakuli-pitha').properties;
  assert.equal(p.place, 'Odisha, India');
  assert.equal(p.process,'Bread & batter');
  assert.deepEqual(relatedFoods('bread-atlas',p,[]),[]);
  const bread = JSON.parse(readFileSync(new URL('../../../public/data/bread-atlas.geojson', import.meta.url)));
  assert.equal(relatedFoods('bread-atlas',p,bread.features)[0].foodId,'chakuli-pitha');
  assert.deepEqual(relatedFoods('bread-atlas',{...p,place:'Kerala'},bread.features),[]);
});

test('country-specific labels and merged names resolve without duplicate pins', () => {
  for (const [query, expected] of [['Colombian Champus','champus-co'], ['黑茶','fermented-tea-cn'],
    ['단무지','takuan-kr'], ['沢庵','takuan-jp'], ['ражанка','ryazhenka-by'],
    ['ряжанка','ryazhenka-ua'], ['Żentyca','zincica-pl'], ['浜納豆','hamanatto-jp'], ['Moncenisio','murianengo-it-piemonte-italy'],
    ['Caciocavallo ragusano','ragusano-it-sicily-italy']]) {
    assert.deepEqual(matches(features, {...reset, query}).map(e => e.id), [expected]);
  }
});

test('supporting records keep local terms and place claims scoped', () => {
  const find = query => matches(features, { ...reset, query }).filter(f => f.properties.nondairy);
  assert.deepEqual(find('pulque rojo').map(f => f.properties.place), ['Coxcatlán', 'Quiotepec']);
  assert.deepEqual(find('kai-kai').map(f => f.properties.place), ['Niger Delta']);
  assert.deepEqual(find('omu ibe').map(f => f.properties.place), ['Middle Belt']);
  assert.deepEqual(find('togosh'), []);
  assert.deepEqual(find('Fute'), []);
  for (const [query, place] of [['garri yellow', 'Southeastern Nigeria'], ['garri white', 'Southwestern Nigeria'],
    ['Maimara', 'Maimará'], ['Jaguapiru', 'Jaguapiru'], ['Joga', 'Joga'], ['Quiotepec', 'Quiotepec']]) {
    const hits = find(query);
    assert.deepEqual(hits.map(f => f.properties.place), [place]);
    assert.equal(Boolean(hits[0].geometry), place === 'Maimará');
  }
  assert.equal(find('interview').filter(f => f.geometry).length, 6);
  const supporting = matches(features, { ...reset, scope: 'enrichments' });
  assert.equal(supporting.length, 28);
  assert.equal(groupSites(supporting).size, 6);
  assert.equal(matches(features, { ...reset, scope: 'associations' }).length, 1679);
  assert.equal(matches(features, { ...reset, food: 'garri' }).length, 6);
  assert.equal(deepLink(features, navigate('garri')).id, 'garri-ghana');
  assert.equal(deepLink(features, navigate('iru')).id, 'iru-west-africa');
  assert.equal(matches(features, { ...reset, food: 'agadagidi' }).length, 2);
  assert.equal(deepLink(features, navigate('agadagidi')).id, 'agadagidi-ng');
});

test('every practice stays reachable by name, place and region with or without a pin', () => {
  const records = features.filter(f => f.properties.nondairy);
  assert.equal(records.length, 56);
  assert.equal(records.filter(f => !f.geometry).length, 46);
  for (const entry of records) {
    const p = entry.properties;
    const scope = p.nondairy.action === 'enrich' ? 'enrichments' : 'associations';
    const filters = { ...reset, scope, continent: p.continent, category: p.category };
    for (const query of [p.localName, p.place]) {
      assert.ok(matches(features, { ...filters, query }).includes(entry), entry.id + ' · ' + query);
    }
    assert.ok(matches(features, { ...filters, food: p.foodId }).includes(entry));
    if (p.nondairy.referenceId) assert.ok(features.some(f => f.id === p.nondairy.referenceId));
  }
});

test('combined inventory preserves Asian reporting and observation roles alongside settlement references', () => {
  const associations = matches(features, { ...reset, scope: 'associations' });
  assert.equal(groupSites(features).size, 356);
  assert.equal(groupSites(associations).size, 350);
  assert.equal(associations.filter(f => !f.geometry).length, 311);
  const supports = matches(features, { ...reset, scope: 'enrichments' });
  assert.equal(supports.filter(f => !f.geometry).length, 22);
  assert.equal(associations.filter(f => f.properties.nondairy && !f.geometry).length, 24);
  for (const [query, role, mapped] of [
    ['独流老醋', 'reporting_jurisdiction', false],
    ['金华酒', 'reporting_jurisdiction', true],
    ['सिड्डू', 'survey_observation', false],
    ['Panisagar market', 'market_presence', false],
  ]) {
    const hits = matches(associations, { ...reset, query });
    assert.ok(hits.some(f => f.properties.asia?.placeRole === role && !!f.geometry === mapped), query);
    assert.equal(matches(supports, { ...reset, query }).length, 0);
  }
});

test('African food names and individual observations preserve the broader geography', () => {
  const find = query => matches(features, { ...reset, query });
  for (const [name, id] of [
    ['Kalgu', 'iru-west-africa'], ['Adjamé', 'af88-ci-adjuevan'], ['Korhogo', 'af88-ci-soumbara'],
    ['Somasso', 'af88-ml-soumbala'], ['Netetu', 'af88-sn-netetu'], ['Siljo', 'af88-et-siljo'],
  ]) {
    const hit = find(name).find(f => f.id === id);
    assert.ok(hit, name);
    assert.equal(hit.geometry, null);
  }
  assert.equal(find('Kalgu Sunyani').length, 0);
  const family = matches(features, { ...reset, food: 'soumbala' });
  assert.equal(family[0].id, 'soumbala-bf');
  assert.equal(family.length, 4);
});

test('Terkeen finds the unpinned Sudanese consumption account with its own notice', () => {
  const hits = matches(features, { ...reset, query: 'Terkeen Red Sea State' });
  assert.deepEqual(hits.map(f => f.id), ['af88-sd-maloha']);
  assert.equal(hits[0].geometry, null);
  assert.equal(hits[0].properties.licence, undefined);
  assert.equal(hits[0].properties.africa.citations[0].licenseUrl, '');
});

test('Colombian namesakes have independent searches, links and photo membership', async () => {
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const json = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const photo = catalog(json('pipelines/food-photos/ledger.json'));
  const find = query => matches(features, { ...reset, query });
  for (const [name, food, other, title] of [
    ['Masato', 'masato-cereal-colombia', 'masato-peru', 'Masato (Colombia, maize or rice)'],
    ['Kumis', 'kumis-colombia', 'kumis-mongolia', 'Kumis (Colombia, cow’s milk)'],
  ]) {
    const current = deepLink(features, navigate(food));
    const previous = features.find(f => f.id === other);
    assert.deepEqual(find(name).map(f => f.id).sort(), [other, current.id, ...(name === 'Kumis' ? ['kg-kymyz', 'kz-kumis', 'uz-kumis'] : [])].sort());
    assert.equal(current.properties.foodName, title);
    assert.equal(current.properties.latin.name, name);
    assert.deepEqual(find(title), [current]);
    assert.deepEqual(matches(features, { ...reset, food }), [current]);
    assert.equal(deepLink(features, navigate(previous.properties.foodId)), previous);
    for (const view of ['bread-atlas', 'microbial-world-of-food']) {
      assert.deepEqual(relatedFoods(view, current.properties, json('public/data/' + view + '.geojson').features), []);
    }
    assert.equal(photo(current.properties), undefined);
    assert.equal(photo(previous.properties)?.id, name === 'Kumis' ? 'kumis-495933a5' : undefined);
  }
  for (const query of ['Айраг', 'Airag', 'Masato de yuca', 'Koumiss']) {
    assert.ok(!find(query).some(f => f.properties.country === 'CO'));
  }
  assert.ok(features.filter(f => f.properties.latin).every(f => !photo(f.properties)));
});

test('Latin American and Caribbean study references stay text-only', () => {
  for (const [query, id] of [
    ['Cundinamarca-Tolima', 'lac-co-masato'], ['Flamstead', 'lac-jm-roots'],
    ['Pifo', 'chicha-de-jora-ec'], ['Cross-Cutucu', 'chicha-cassava-ec'],
    ['Acapulco', 'lac-mx-tuba'], ['Tena', 'lac-ec-chonta'],
  ]) {
    const hit = matches(features, { ...reset, query }).find(f => f.id === id);
    assert.equal(hit.geometry, null);
    const anchor = features.find(f => f.id === id);
    if (anchor.geometry) assert.equal(matches(features, { ...reset, query, site: site(anchor) }).length, 0);
  }
});

test('Caribbean spellings, publication years and indirect evidence remain scoped', () => {
  const find = query => matches(features, { ...reset, query });
  const names = query => find(query).map(f => f.id).sort();
  for (const query of ['Mobby', 'Mobbie', 'red and white']) {
    assert.deepEqual(names(query), ['cb-bb-mobby']);
  }
  for (const query of ['Maví', 'mavi']) assert.deepEqual(names(query), ['cb-pr-mavi']);
  assert.deepEqual(names('1657'), ['cb-bb-mobby', 'cb-bb-perino']);
  assert.deepEqual(names('1750'), ['cb-bb-cowow', 'cb-bb-mobby']);
  assert.deepEqual(names('Perino Barbados'), ['cb-bb-perino']);
  assert.ok(names('Perino').includes('cb-bb-perino'));
  const rows = find('Barbados');
  assert.equal(rows.length, 3);
  assert.ok(rows.every(f => f.properties.latin.historical && !f.geometry));
  assert.match(find('Perino Barbados')[0].properties.context, /Fermentation is inferred/);
  assert.deepEqual(find('Maví')[0].properties.aliases, []);
});

test('new Caribbean IDs focus only the intended unillustrated record and have no peers', () => {
  const json = name => JSON.parse(readFileSync(new URL('../../../public/data/' + name + '.geojson', import.meta.url)));
  const rows = features.filter(f => f.id.startsWith('cb-'));
  assert.equal(rows.length, 4);
  // Photo membership for all latin entries is checked against the ledger above.
  for (const entry of rows) {
    assert.equal(entry.geometry, null);
    assert.equal(deepLink(features, navigate(entry.properties.foodId)), entry);
    for (const name of ['bread-atlas', 'microbial-world-of-food']) {
      assert.deepEqual(relatedFoods(name, entry.properties, json(name).features), []);
    }
  }
});

test('island spellings, family focus, geographic limits and regional record links', () => {
  const ids = query => matches(features, { ...reset, query }).map(f => f.id);
  for (const [query, id] of [
    ['Maví', 'cb-pr-mavi'], ['Mavi', 'cb-pr-mavi'], ['Mabí El Seibo', 'is-do-mabi'],
    ['Mabi municipality', 'is-do-mabi'], ['Prú oriental', 'is-cu-pru'], ['Pru Cuba', 'is-cu-pru'],
    ['Garapina', 'is-cu-garapina'], ['Garapiña', 'is-cu-garapina'], ['Chicha Cuba', 'is-cu-chicha'],
    ['Zambumbia', 'is-cu-sambumbia'], ['Frucanga', 'is-cu-frucanga'],
  ]) assert.deepEqual(ids(query), [id], query);
  assert.deepEqual(ids('Sambumbia').sort(), ['is-cu-frucanga', 'is-cu-sambumbia']);
  assert.ok(!ids('Mabí').includes('is-cu-pru'));
  assert.deepEqual(ids('Mauby'), ['cb-pr-mavi', 'is-do-mabi']);
  assert.equal(deepLink(features, navigate('mauby-bark')).id, 'cb-pr-mavi');
  const siblings = ['bread-atlas', 'microbial-world-of-food'].map(name =>
    [name, JSON.parse(readFileSync(new URL('../../../public/data/' + name + '.geojson', import.meta.url))).features]);
  const additions = features.filter(f => f.id.startsWith('is-'));
  assert.equal(additions.length, 6);
  for (const row of additions) {
    assert.equal(row.geometry, null);
    assert.equal(deepLink(features, navigate(focusId(row.properties))), row);
    for (const [name, records] of siblings) assert.deepEqual(relatedFoods(name, row.properties, records), []);
  }
});

test('cacao links reopen their country without implying Colombian sample coverage', () => {
  const family = features.filter(f => f.properties.foodId === 'cacao');
  assert.deepEqual(family.map(f => f.id), ['gd20-cacao', 'ht24-cacao']);
  const siblings = ['bread-atlas', 'microbial-world-of-food'].map(name =>
    [name, JSON.parse(readFileSync(new URL('../../../public/data/' + name + '.geojson', import.meta.url))).features]);
  for (const f of family) {
    assert.equal(f.geometry, null);
    assert.equal(f.properties.foodName, 'Fermented cacao beans');
    assert.equal(focusId(f.properties), f.id);
    assert.equal(deepLink(features, navigate(f.id)), f);
    assert.deepEqual(matches(features, { ...reset, query: 'cacao ' + f.properties.place }), [f]);
    for (const [view, records] of siblings) assert.deepEqual(relatedFoods(view, f.properties, records), []);
  }
  const [chicha] = matches(features, { ...reset, query: 'melado Cuba' });
  assert.equal(chicha.id, 'is-cu-chicha');
  assert.equal(chicha.properties.ingredients, 'Maize');
  assert.match(chicha.properties.latinNotes[0].scope, /Different historical meaning/);
});

test('popoe retains its historical scope without a pin, photo or peer', async () => {
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const read = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const item = deepLink(features, navigate('popoe'));
  assert.equal(item.id, 'pf-mangareva-popoe');
  assert.equal(item.geometry, null);
  const p = item.properties;
  assert.equal(p.foodName, 'popoe');
  assert.equal(p.place, 'Mangareva Islands, French Polynesia');
  assert.equal(p.process, 'Unspecified');
  assert.equal(catalog(read('pipelines/food-photos/ledger.json'))(p), undefined);
  for (const view of ['bread-atlas', 'microbial-world-of-food']) {
    assert.deepEqual(relatedFoods(view, p, read('public/data/' + view + '.geojson').features), []);
  }
  for (const query of ['popoe', 'Mangareva Islands', 'Flexner historical breadfruit']) {
    const hits = matches(features, { ...reset, scope: 'associations', continent: 'Oceania',
      category: 'Vegetables & plants', query });
    assert.deepEqual(hits, [item]);
    assert.equal(groupSites(hits).size, 0);
  }
});

test('Southeast Asian associations reopen independently without inherited photos or peers', async () => {
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const json = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const photo = catalog(json('pipelines/food-photos/ledger.json'));
  const peers = ['bread-atlas', 'microbial-world-of-food'].map(view =>
    [view, json('public/data/' + view + '.geojson').features]);
  const added = features.filter(f => f.properties.sea);
  assert.equal(added.length, 55);
  for (const f of added) {
    const p = f.properties;
    assert.equal(deepLink(features, navigate(focusId(p))), f);
    assert.equal(f.geometry, null);
    assert.equal(photo(p), undefined);
    assert.ok(matches(features, { ...reset, query: p.localName, category: p.category, continent: 'Asia' }).includes(f));
    for (const [view, records] of peers) assert.deepEqual(relatedFoods(view, p, records), []);
  }
  for (const [food, record] of Object.entries({
    'fish-sauce': 'fish-sauce-phu-quoc', kapi: 'kapi-th', angkak: 'angkak-cn',
    pekasam: 'asia-east-fermentation-pekasam', tapai: 'tapai-west-java', tempoyak: 'tempoyak-id',
  })) assert.equal(deepLink(features, navigate(food)).id, record);
  assert.ok(photo(deepLink(features, navigate('tapai')).properties)?.example);
  const market = matches(features, { ...reset, query: 'Flamboyan' });
  assert.equal(market.length, 4);
  for (const entry of market) {
    assert.equal(entry.geometry, null);
    assert.equal(photo(entry.properties), undefined);
  }
});

test('regional search distinguishes local food names and comparative evidence', () => {
  const find = query => matches(features, { ...reset, query }).map(f => f.id);
  for (const [query, id] of Object.entries({
    'Spey chrouk': 'sea-kh-mustard', 'Spey chrourk': 'sea-kh-mustard',
    'Chao Pangkep': 'sea-id-chao', 'Budu pakis': 'sea-bn-pakis', 'Sukang tuba': 'sea-ph-tuba',
    'Sukang irok': 'sea-ph-kaong', 'Peuyeum Bandung': 'sea-id-peuyeum', 'Tapai singkong': 'sea-id-peuyeum',
    'Tapai ubi kayu': 'sea-my-ubi', 'Tapai pulut Brunei': 'sea-bn-pulut', 'Tapai pulut Malaysia': 'sea-my-pulut',
    'Khanom chin': 'khanom-jeen-th', Kanomjeen: 'khanom-jeen-th', 'Taire Malaysia': 'sea-my-tairu',
    'Taina Malaysia': 'sea-my-tairu', Tairu: 'sea-my-tairu', 'Tempoyak Brunei': 'sea-bn-tempoyak',
  })) assert.deepEqual(find(query), [id], query);
  // Free substring search also finds the ending of Saint-Nectaire.
  for (const query of ['Taire', 'Taina']) {
    const results = matches(features, { ...reset, query });
    assert.equal(orderedResults(results, query)[0].id, 'sea-my-tairu');
  }
  assert.deepEqual(find('ប្រហុក').sort(), ['kh-sach', 'prahok-kh']);
  assert.deepEqual(find('กะปิ'), ['kapi-th']);
  const thai = features.find(f => f.id === 'khanom-jeen-th').properties;
  assert.equal(thai.aliases.filter(a => a === 'Khanom chin').length, 1);
  assert.equal(thai.seaNotes.find(n => n.name === 'Khanom chin').action, 'note');
});

test('displayed roles match only their own evidence and never turn sales into pins', () => {
  const ids = ['cincalok-id', 'mandai-id', 'tempoyak-id', 'terasi-id'];
  const search = (query, controls = {}) => matches(features, { ...reset, query, ...controls });
  for (const query of ['market sale only', 'Market sale', 'Pontianak market sale only', 'Flamboyan sale']) {
    const hits = search(query);
    assert.deepEqual(hits.map(f => f.id).sort(), ids);
    assert.equal(groupSites(hits).size, 0);
    for (const selection of ids) {
      const selected = search(query, { selection }).find(f => f.id === selection);
      assert.equal(selected.properties.noteOnly, true);
      assert.equal(selected.geometry, null);
      assert.equal(camera(selected), undefined);
      const parent = features.find(f => f.id === selection);
      assert.ok(parent.geometry);
      assert.deepEqual(search(query, { site: site(parent) }), []);
    }
  }
  for (const term of ['origin', 'Ningsih', 'Metode', 'ប្រហុក']) {
    assert.deepEqual(search('market sale only ' + term), []);
  }
  const row = features.find(f => f.id === ids[0]);
  const note = row.properties.seaNotes.find(n => n.locality === 'Pontianak');
  const other = { ...note, placeRole: 'separate_observation', locality: 'Elsewhere', description: '' };
  const entries = [{ ...row, properties: { ...row.properties, seaNotes: [note, other] } }];
  assert.equal(matches(entries, { ...reset, query: 'separate observation' })[0].geometry, null);
  assert.deepEqual(matches(entries, { ...reset, query: 'market sale only Elsewhere' }), []);
  assert.deepEqual(matches(entries, { ...reset, query: 'separate observation Flamboyan' }), []);
});

test('Appam family membership alone cannot grant a regional peer or photograph', async () => {
  const { sameAssociation } = await import('../../lib/atlas-evidence.ts');
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const json = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const photo = catalog(json('pipelines/food-photos/ledger.json'));
  const bread = json('public/data/bread-atlas.geojson').features.find(f => f.id === 'world-appam');
  const sg = { foodId: 'appam', foodName: 'Appam', country: 'SG', recordId: 'fixture-sg', sea: { id: 'fixture-sg' } };
  assert.deepEqual(relatedFoods('bread-atlas', sg, [bread]), []);
  assert.equal(sameAssociation(bread.properties, sg), false);
  assert.equal(sameAssociation(bread.properties, { ...sg, country: 'LK' }), false);
  assert.equal(photo(sg), undefined);
  assert.ok(photo(bread.properties));
  const family = features.filter(f => ['appam-kerala', 'appam-sri-lanka'].includes(f.id));
  assert.deepEqual(family.map(f => f.id), ['appam-kerala', 'appam-sri-lanka']);
  for (const { properties: p } of family) {
    assert.ok(photo(p));
    assert.ok(sameAssociation(bread.properties, p));
    assert.equal(relatedFoods('bread-atlas', p, [bread])[0].foodId, 'appam');
    assert.equal(sameAssociation({ ...bread.properties, country: 'SGP' }, p), false);
    assert.equal(sameAssociation(bread.properties, { ...p, country: 'SG' }), false);
  }
  const synthetic = { id: sg.recordId, properties: sg, geometry: null };
  assert.equal(deepLink([synthetic, ...family], navigate(focusId(sg))), synthetic);
  assert.equal(deepLink([synthetic, ...family], navigate('appam')), family[0]);
  assert.equal(deepLink([synthetic], navigate('appam')), undefined);
});

test('local terms preserve script, country, ingredient and serving distinctions', () => {
  const search = query => matches(features, { ...reset, query });
  const ids = query => search(query).map(f => f.id).sort();
  for (const [id, terms] of Object.entries({
    'la-sen': ['ເສັ້ນເຂົ້າປຸ້ນ', 'Khao poon'],
    'kh-noodles': ['នំបញ្ចុក', 'Num banhchok', 'Num Banh Chok'],
    'kh-sach': ['ប្រហុកសាច់', 'Prahok sach'],
    'kh-palm': ['ទឹកត្នោតជូរ', 'tœ̆k tnaot cuu'],
    'sg-poh': ['Chye poh', 'Cai poh'], 'tl-piti': ['Tua piti'],
    'nam-pla-la': ['ນ້ຳປາ'], 'sea-kh-kapi': ['កាពិ'], 'sea-kh-teuk': ['ទឹកត្រី'],
  })) for (const term of terms) assert.deepEqual(ids(term), [id], term);
  assert.deepEqual(ids('ເສັນເຂົ້າປຸ້ນ'), []);
  assert.deepEqual(ids('នំបញ្ចក'), []);
  assert.deepEqual(ids('Tapai pulut'), ['sea-bn-pulut', 'sea-my-pulut', 'sg-pulut']);
  const names = search('Nam pa');
  assert.equal(orderedResults(names, 'Nam pa')[0].id, 'nam-pla-la');
  assert.ok(!names.some(f => f.id === 'nam-pla-th'));
  for (const term of ['菜脯', '菜餔', '蝦醬雞', 'Som moo', 'Som phak kad', 'Num banhchok Kampot']) {
    const hits = search(term);
    assert.ok(hits.some(f => f.properties.noteOnly && !f.geometry), term);
    assert.ok(hits.every(f => !f.properties.seaNotes?.some(n => n.name === term && n.action !== 'note')));
  }
  const market = ids('Flamboyan');
  for (const term of ['market sale only', 'Flamboyan market sale only', 'February 2024 market sale only']) {
    assert.deepEqual(ids(term), market);
  }
  assert.equal(ids('sale').length, 9);
  assert.ok(ids('sale').includes('wf-cv-manecom'));
  assert.deepEqual(ids('Flamboyan Singapore'), []);
  for (const scope of ['designations', 'enrichments']) {
    assert.deepEqual(matches(features, { ...reset, scope, query: 'market sale only' }), []);
  }
});

test('Singapore Appam has a direct landing and a local spelling independent of the family link', async () => {
  const { sameAssociation } = await import('../../lib/atlas-evidence.ts');
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const json = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const photo = catalog(json('pipelines/food-photos/ledger.json'));
  const bread = json('public/data/bread-atlas.geojson').features.find(f => f.id === 'world-appam').properties;
  const sg = features.find(f => f.id === 'sg-appam');
  const family = features.filter(f => f.properties.foodId === 'appam').reverse();
  const ids = query => matches(features, { ...reset, query }).map(f => f.id);
  assert.deepEqual(ids('Appom'), ['sg-appam']);
  assert.deepEqual(ids('Appam').filter(id => family.some(f => f.id === id)).sort(),
    ['appam-kerala', 'appam-sri-lanka', 'sg-appam']);
  assert.equal(sg.properties.seaNotes[0].name, 'Appom');
  assert.equal(sg.properties.seaNotes[0].action, 'alias');
  assert.equal(focusId(sg.properties), 'sg-appam');
  assert.equal(deepLink(family, navigate('sg-appam')), sg);
  assert.equal(deepLink(family, navigate('appam')).id, 'appam-kerala');
  const offers = records => records.some(({ properties: p }) =>
    p.foodName === bread.foodName && sameAssociation(bread, p));
  assert.ok(offers(family));
  assert.ok(!offers([sg]));
  assert.equal(photo(sg.properties), undefined);
  assert.ok(photo(bread));
  for (const row of family.filter(f => f !== sg)) assert.ok(photo(row.properties));
});

test('regional additions cannot take over established links or unrelated peers', async () => {
  const { sameAssociation } = await import('../../lib/atlas-evidence.ts');
  const { peers } = await import('../bread-atlas/peers.ts');
  const { related } = await import('../microbial-world-of-food/atlas.ts');
  const rows = view => JSON.parse(readFileSync(new URL('../../../public/data/' + view + '.geojson', import.meta.url))).features;
  const bread = rows('bread-atlas');
  const microbes = rows('microbial-world-of-food');
  const destinations = {
    kumis: 'kumis-mongolia', boza: 'boza-istanbul', ayran: 'asia-east-fermentation-ayran',
    kefir: 'kefir-north-caucasus', maksym: 'asia-east-fermentation-maksym',
    kurut: 'asia-east-fermentation-kurut', yogurt: 'yogurt-istanbul',
  };
  const regional = (recordId, foodId) => features.find(f => f.id === recordId) ??
    { id: recordId, properties: { recordId, foodId, central: { id: recordId } } };
  const additions = Object.entries(destinations).map(([id, target]) =>
    features.find(f => f.properties.central && f.properties.foodId === id) ?? regional('new-' + target, id));
  for (const order of [[...additions, ...features], [...features, ...additions].reverse(), [...features, ...additions]]) {
    for (const [id, target] of Object.entries(destinations)) {
      assert.equal(deepLink(order, navigate(id))?.id, target);
    }
    for (const row of additions) assert.equal(deepLink(order, navigate(focusId(row.properties))), row);
    for (const id of ['kefir', 'yogurt']) {
      const back = related(id, new URL('https://example.org/map/')).find(l => new URL(l.url).searchParams.get('view') === 'fermentation-atlas');
      const target = deepLink(order, navigate(new URL(back.url).searchParams.get('food')));
      assert.equal(target.id, destinations[id]);
      assert.equal(relatedFoods('microbial-world-of-food', target.properties, microbes).length, 1);
    }
  }
  for (const [record, food] of [['kg-kefir','kefir'], ['tj-yaghnob','yogurt']]) {
    assert.deepEqual(relatedFoods('microbial-world-of-food', regional(record, food).properties, microbes), []);
  }
  const obi = regional('uz-obi', 'obi-non').properties;
  assert.deepEqual(relatedFoods('bread-atlas', obi, bread), []);
  assert.equal(sameAssociation(bread.find(f => f.properties.foodId === 'obi-non').properties, obi), false);
  assert.ok(!peers.find(p => p.slug === 'fermentation-atlas').foods.includes('obi-non'));
  const kz = features.find(f => f.id === 'asia-east-fermentation-baursak').properties;
  assert.equal(relatedFoods('bread-atlas', kz, bread).length, 1);
});

test('Central Asian results keep record links, named forms and note scope', async () => {
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const json = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const photo = catalog(json('pipelines/food-photos/ledger.json'));
  const peers = ['bread-atlas', 'microbial-world-of-food'].map(view =>
    [view, json('public/data/' + view + '.geojson').features]);
  const rows = features.filter(f => f.properties.central);
  assert.equal(rows.length, 29);
  const reversed = [...features].reverse();
  for (const f of rows) {
    const p = f.properties;
    assert.equal(deepLink(reversed, navigate(focusId(p))), f);
    assert.equal(photo(p), undefined);
    assert.equal(f.geometry, null);
    for (const [view, records] of peers) assert.deepEqual(relatedFoods(view, p, records), []);
  }
  for (const [food, id] of Object.entries({ chalap: 'kg-chalap', katyk: 'kz-katyk', suzma: 'uz-suzma' })) {
    assert.equal(deepLink(reversed, navigate(food)).id, id);
  }
  const find = query => orderedResults(matches(reversed, { ...reset, query, continent: 'Asia' }), query);
  for (const [term, id] of Object.entries({
    'Кымыз': 'kg-kymyz', 'Қымыз': 'kz-kumis', 'Бозо': 'kg-bozo', 'Шалап': 'kz-chalap',
    'чолоб': 'tj-cholob', 'Сүзбе': 'kz-suzma', 'Сүзбе құрт': 'kz-suzbe', 'мақсым': 'kz-maksym',
  })) assert.equal(find(term)[0].id, id);
  assert.equal(orderedResults(matches(features, { ...reset, query: 'obi-non' }), 'obi-non')[0].id, 'uz-obi');
  assert.deepEqual(find('Сүзбe'), []); // Latin e
  assert.deepEqual(find('winter Turkestan'), []);
  for (const [query, ids] of [
    ['Jarma', ['asia-east-fermentation-maksym']], ['Жарма', ['asia-east-fermentation-maksym']],
    ['chalob', ['uz-katyk']], ['Сары қымыз', ['kz-kumis']], ['Zarafshan', ['tj-kurut']],
    ['Turkestan', ['chal-kz', 'kz-kumis']],
  ]) {
    const hits = find(query);
    assert.deepEqual(hits.map(f => f.id).sort(), ids);
    assert.ok(hits.every(f => !f.geometry && f.properties.noteOnly));
    assert.deepEqual(matches(features, { ...reset, query, site: site(features.find(f => f.id === 'chal-kz')) }), []);
  }
});

test('Baursak keeps its Kazakhstan landing without taking over regional links', async () => {
  const kz = features.find(f => f.id === 'asia-east-fermentation-baursak');
  const siblings = ['first', 'second'].map(id => ({
    id, geometry: null, properties: {
      recordId: id, foodId: 'baursak', place: id, precision: 'region', central: { id, aliases: [] },
    },
  }));
  const family = [siblings[0], kz, siblings[1]];
  for (const order of [family, family.toReversed(), [kz, ...siblings], [...siblings, kz]]) {
    assert.equal(deepLink(order, navigate('baursak'))?.id, kz.id);
    for (const row of siblings) assert.equal(deepLink(order, navigate(focusId(row.properties))), row);
  }
  assert.equal(deepLink(siblings, navigate('baursak')), undefined);
  assert.deepEqual(matches(family, { ...reset, food: 'baursak', precision: 'region' }), siblings);
  assert.deepEqual(matches(family, { ...reset, query: 'Baursak second' }), [siblings[1]]);

  const { sameAssociation } = await import('../../lib/atlas-evidence.ts');
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const json = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const photo = catalog(json('pipelines/food-photos/ledger.json'));
  const bread = json('public/data/bread-atlas.geojson').features.find(f => f.id === 'asia-east-bread-baursak');
  assert.deepEqual(family.filter(f => sameAssociation(bread.properties, f.properties)), [kz]);
  assert.equal(relatedFoods('bread-atlas', kz.properties, [bread])[0].foodId, 'baursak');
  assert.ok(photo(kz.properties));
  for (const row of siblings) {
    assert.deepEqual(relatedFoods('bread-atlas', row.properties, [bread]), []);
    assert.equal(photo(row.properties), undefined);
  }
});

test('country spellings stay scoped and reorderings preserve family destinations', () => {
  const search = query => orderedResults(matches(features, { ...reset, query }), query);
  const ids = query => search(query).map(f => f.id);
  for (const [id, terms] of Object.entries({
    'tm-pisme': ['pişme', 'pisme', 'Pishme'], 'tm-gatyk': ['gatyk'], 'tm-suzme': ['süzme', 'suzme'],
    'kg-new-bread': ['боорсок', 'boorsok', 'boorsoq'],
    'uz-kumis': ['qimiz', 'қимиз'], 'kz-kumis': ['қымыз'], 'uz-katyk': ['qatiq'],
    'uz-ayran': ['ayron'], 'uz-kurut': ['qurut', 'қурут Uzbekistan'],
    'asia-east-fermentation-baursak': ['Бауырсақ'],
  })) {
    for (const term of terms) assert.deepEqual(ids(term), [id], term);
  }
  assert.equal(ids('çal')[0], 'chal-tm');
  assert.equal(ids('qurt')[0], 'uz-kurut');
  assert.deepEqual(ids('қурут').sort(), ['tj-kurut', 'uz-kurut']);
  assert.deepEqual(ids('chalop'), []);
  assert.deepEqual(ids('agaran'), ['chal-tm']);
  assert.ok(search('agaran')[0].properties.noteOnly);
  assert.equal(search('agaran')[0].geometry, null);
  assert.deepEqual(matches(features, { ...reset, query: 'agaran', site: site(features.find(f => f.id === 'chal-tm')) }), []);
  assert.deepEqual(ids('Baursak').sort(), ['asia-east-fermentation-baursak', 'kg-new-bread', 'tm-pisme']);
  const family = features.filter(f => f.properties.foodId === 'baursak');
  const kgOnly = family.filter(f => f.id !== 'tm-pisme');
  for (const order of [family, family.toReversed(), kgOnly, kgOnly.toReversed()]) {
    assert.equal(deepLink(order, navigate('baursak')).id, 'asia-east-fermentation-baursak');
    for (const f of order) assert.equal(deepLink(order, navigate(focusId(f.properties))), f);
  }
});

test('Maghreb family defaults and explicit records survive reordered associations', () => {
  for (const [foodId, id] of Object.entries({
    leben:'leben-cy', 'laban-rayeb':'laban-rayeb-eg', 'dz-smen':'west-cleared-fermentation-dz-smen',
    zebda:'dz-zebda', jben:'dz-jben', klila:'dz-klila', kadid:'tn-kadid', baghrir:'dz-baghrir',
  })) {
    const row = recordId => ({ properties: { foodId, recordId, maghreb: {id:recordId} } });
    const target = features.find(f => f.id === id) ?? row(id);
    const other = row('other-' + foodId);
    for (const entries of [[target,other], [other,target]]) {
      assert.equal(deepLink(entries, navigate(foodId)), target);
      assert.equal(deepLink(entries, navigate(focusId(other.properties))), other);
    }
    assert.equal(deepLink([other], navigate(foodId)), undefined);
  }
});
test('Leben returns preserve the selected country', () => {
  for (const id of ['leben-ma','leben-tn']) {
    const e = features.find(f => f.id === id);
    assert.equal(deepLink(features, navigate(focusId(e.properties))), e);
  }
});
test('optional Arabic vocalization does not change the displayed name', () => {
  const e = {properties:{foodName:'كسكس الحْمُوم', localName:'المزيْت'}};
  for (const query of ['كسكس الحموم','المزيت']) assert.deepEqual(matches([e], {query}), [e]);
  assert.equal(e.properties.foodName,'كسكس الحْمُوم');
});

test('Maghreb names, specific links, photo membership and licence layers', async () => {
  const { expandCredits } = await import('./atlas.ts');
  const { breadPeer } = await import('../../lib/atlas-evidence.ts');
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const json = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const root = json('public/data/fermentation-atlas.geojson');
  const rows = expandCredits(root, root.features);
  const photo = catalog(json('pipelines/food-photos/ledger.json'));
  const bread = json('public/data/bread-atlas.geojson').features;
  const associations = rows.filter(f => f.properties.maghreb);
  assert.equal(associations.length, 46);
  const peers = ['dz-baghrir','dz-matloue','dz-eddar','ma-batbout'];
  for (const f of associations) {
    const p = f.properties;
    assert.equal(photo(p), undefined);
    assert.equal(f.geometry, null);
    const hits = bread.filter(b => breadPeer(b.properties, p));
    assert.equal(hits.length, Number(peers.includes(f.id)), f.id);
    assert.deepEqual(relatedFoods('bread-atlas',p,bread).map(x => x.foodName), hits.map(b => b.properties.foodName));
    for (const order of [rows, [...rows].reverse(), [...rows].sort((a,b) => a.id.localeCompare(b.id))]) {
      assert.equal(deepLink(order,navigate(focusId(p))), f);
      if (hits.length) assert.equal(deepLink(order,navigate(p.foodId)), f);
    }
  }
  for (const layer of ['by','by-sa']) {
    for (const {recordId, evidence} of json('public/data/fermentation-atlas-maghreb-' + layer + '.json')) {
      const p = rows.find(f => f.id === recordId).properties;
      const restored = [p.maghreb, ...(p.maghrebNotes ?? [])].find(e => e?.id === evidence.id);
      assert.deepEqual(restored, evidence);
    }
  }
  const search = query => orderedResults(matches(rows,{query,continent:'Africa'}),query);
  for (const [term,id] of Object.entries({
    'كسكس الحموم':'dz-hamoum','كسكس الحْمُوم':'dz-hamoum','المزيت':'dz-hamoum',
    'المزيْت':'dz-hamoum', hatita:'ma-baghrir','حتيته':'ma-baghrir',thighrifine:'dz-baghrir',
    'تيبوجاجين':'dz-baghrir','زريك':'mr-zrig','زريق':'mr-zrig', ighi:'dz-lben',ikkil:'dz-raib',
  })) {
    const hits = search(term);
    assert.equal(hits[0].id,id,term);
    assert.deepEqual(hits.filter(f => f.properties.maghreb).map(f => f.id), [id],term);
  }
  assert.deepEqual(search('البغرير').map(f => f.id).sort(), ['dz-baghrir','ma-baghrir']);
  const hoggar = search('Hoggar').find(f => f.id === 'aoules-dz');
  assert.ok(hoggar.properties.noteOnly);
  assert.equal(hoggar.geometry,null);
  assert.equal(photo(hoggar.properties),undefined);
});

test('inventory links survive both label formats and repeated cached reads', () => {
  const root = JSON.parse(readFileSync(new URL('../../../public/data/fermentation-atlas.geojson', import.meta.url)));
  const original = structuredClone(root);
  const expanded = expandCredits(root, root.features);
  const inventory = expanded.filter(f => ['FermDB', 'Dairy inventory'].includes(f.properties.source));
  assert.equal(inventory.length, 1059);
  for (const { properties: p } of inventory) {
    assert.ok(p.citation.endsWith(' · ' + p.sourceUrl));
    assert.equal(p.citation.split(p.sourceUrl).length, 2);
  }
  assert.deepEqual(expandCredits(root, expanded), expanded);
  assert.deepEqual(root, original);
  assert.throws(() => expandCredits({ ...root, maghrebCredits: {} }, root.features), /Missing citation/);
});

test('Sfenj keeps a stable default and each record has its own regional title', () => {
  const family = features.filter(f => f.properties.foodId === 'sfenj');
  const microbial = JSON.parse(readFileSync(new URL('../../../public/data/microbial-world-of-food.geojson', import.meta.url))).features;
  assert.equal(family.length, 4);
  for (const order of [family, [...family].reverse()]) {
    assert.equal(deepLink(order, navigate('sfenj')).id, 'dz-lesfeng');
    for (const f of order) {
      assert.equal(deepLink(order, navigate(f.id)), f);
      assert.equal(f.properties.foodName, f.properties.localName);
      assert.deepEqual(relatedFoods('microbial-world-of-food', f.properties, microbial), []);
    }
    const search = query => orderedResults(matches(order, { ...reset, query }), query).map(f => f.id);
    assert.deepEqual(search('Lesfeng'), ['dz-lesfeng']);
    assert.equal(search('Sfenj')[0], 'ma-sfenj');
    assert.deepEqual(search('سِفْنز'), ['ly-sfinz']);
    assert.deepEqual(search('البمبلوني'), ['tn-bambalouni']);
    assert.deepEqual(search('Tifenjiyin'), ['ma-sfenj']);
  }
  assert.equal(deepLink(family.filter(f => f.id !== 'dz-lesfeng'), navigate('sfenj')), undefined);
});

test('contrast passages supply no aliases or geographic matches', () => {
  const notes = features.flatMap(f => f.properties.maghrebNotes ?? []);
  assert.deepEqual(notes.filter(isComparison).map(n => n.id).sort(), ['dz-ighi-use', 'dz-tiklitt', 'mr-walata']);
  const search = query => matches(features, { ...reset, query }).map(f => f.id);
  for (const term of ['Oualata', 'Tiklitt', 'Ibn Battuta']) assert.deepEqual(search(term), []);
  assert.ok(search('ighi').includes('dz-lben'));
  assert.ok(search('Tighrifin').includes('dz-baghrir'));
  assert.match(notes.find(n => n.id === 'mr-walata').uncertainty, /French rendering/);
  assert.equal(notes.find(n => n.id === 'ly-sfinz-meal').action, 'note');
});

test('West African family defaults and regional returns are independent of row order', () => {
  for (const [foodId, id] of Object.entries({
    mawe:'mawe-bj', fura:'fura-ng', ogi:'ogi-nigeria', agbelima:'agbelima-bj',
    attieke:'attieke-ivory-coast', garri:'garri-ghana', degue:'degue-bf', otika:'otika-ng',
  })) {
    const target = features.find(f => f.id === id);
    assert.ok(target);
    const sibling = prefix => ({ properties: { foodId, recordId: prefix + foodId, africa: { id: prefix + foodId } } });
    const left = sibling('wf-aa-'), right = sibling('wf-zz-');
    for (const rows of [[left,target,right],[right,target,left],[target,left,right]]) {
      assert.equal(deepLink(rows, navigate(foodId)), target);
      for (const f of [left,right]) {
        assert.equal(focusId(f.properties), f.properties.recordId);
        assert.equal(deepLink(rows, navigate(focusId(f.properties))), f);
      }
    }
    assert.equal(deepLink([left,right], navigate(foodId)), undefined);
  }
});

test('West African rows retain exact scope, references, search and inline credits', async () => {
  const { breadPeer, regionalLinks } = await import('../../lib/atlas-evidence.ts');
  const { catalog } = await import('../../lib/food-photos/catalog.ts');
  const read = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));
  const photo = catalog(read('pipelines/food-photos/ledger.json'));
  const bread = read('public/data/bread-atlas.geojson').features;
  const microbial = read('public/data/microbial-world-of-food.geojson').features;
  const additions = features.filter(f => f.properties.westAfrica);
  assert.equal(additions.length, 68);
  const defaults = new Map(features.map(f => [f.properties.foodId, f.id]).reverse());
  const orders = [features, [...features].reverse(), [...features].sort((a,b) => a.id.localeCompare(b.id))];
  for (const rows of orders) {
    for (const [family, id] of Object.entries({
      'palm-wine': 'wf-sl-poyo',
      aklui: 'wf-bj-aklui', dolo: 'wf-bf-dolo', kenkey: 'kenkey-ghana', tchoukoutou: 'tchoukoutou-bj',
    })) {
      assert.equal(deepLink(rows, navigate(family)).id, id);
      assert.equal(familyName(rows, family), features.find(f => f.id === id).properties.foodName);
    }
  }
  for (const f of additions) {
    const p = f.properties;
    assert.equal(f.geometry, null);
    assert.equal(photo(p), undefined);
    assert.ok(!bread.some(b => breadPeer(b.properties,p)));
    assert.deepEqual(relatedFoods('bread-atlas',p,bread), []);
    assert.deepEqual(relatedFoods('microbial-world-of-food',p,microbial), []);
    assert.ok(matches(features,{query:p.foodName}).includes(f));
    for (const rows of orders) {
      assert.equal(deepLink(rows,navigate(focusId(p))), f);
      assert.equal(deepLink(rows,navigate(p.foodId)).id, defaults.get(p.foodId));
    }
  }
  for (const id of ['attieke-ivory-coast','garri-ghana','kenkey-ghana']) {
    assert.ok(photo(features.find(f => f.id === id).properties));
  }
  const hits = query => matches(features,{query}).filter(f => f.properties.westAfrica).map(f => f.id);
  assert.deepEqual(hits('Dassa'), ['wf-bj-sohia']);
  assert.deepEqual(hits('Ikpinle'), ['wf-bj-sohoui']);
  assert.deepEqual(hits('Dègèr'), []);
  assert.deepEqual(hits('Sohia.F.Da'), []);
  assert.deepEqual(hits('Brukina'), ['wf-gh-brukina']);
  const exported = read('public/data/fermentation-atlas-africa-west.json');
  assert.equal(exported.length, 34);
  const inventories = read('public/data/fermentation-atlas-africa-west-by-sa.json');
  assert.equal(inventories.length, 33);
  for (const {evidence} of inventories) {
    const links = regionalLinks(evidence);
    for (const c of evidence.citations) {
      for (const key of ['revisionUrl', 'articleUrl', 'history', 'termsUrl', 'licenseUrl']) {
        assert.ok(links.some(link => link.url === c[key]));
      }
      assert.ok(links.some(link => link.label.includes(c.credit) && link.label.includes(c.locator)));
    }
  }
  for (const {recordId, evidence} of exported) {
    const p = features.find(f => f.id === recordId).properties;
    assert.deepEqual(p.westAfrica ?? p.westAfricaNotes.find(n => n.id === evidence.id), evidence);
    assert.ok(regionalLinks(evidence).every(l => l.url.startsWith('https://')));
  }
});

test('West African alternate names stay attached to their own records', () => {
  const query = (query, extra = {}) => matches(features, {query, ...extra});
  assert.deepEqual(query('Bandji').map(f => f.id).sort(), ['wf-ci-bandji', 'wf-gn-tougui']);
  const [seung] = query('Seung');
  assert.equal(seung.id, 'wf-sn-bunuk');
  assert.equal(seung.properties.noteOnly, true);
  assert.equal(seung.properties.westAfricaNotes[0].precision, 'country');
  const [kom] = query(' come ');
  assert.deepEqual(query('come').map(f => f.id), ['wf-tg-kom']);
  assert.equal(kom.properties.noteOnly, true);
  assert.equal(kom.geometry, null);
  assert.deepEqual(query('come', {continent:'Europe'}), []);
  assert.deepEqual(query('come', {scope:'designations'}), []);
  for (const term of ['Kome', 'Come', 'COME', 'come Togo']) {
    assert.ok(!query(term).some(f => f.id === kom.id));
  }
  assert.deepEqual(query('Tchapalo').filter(f => f.id === 'wf-bf-dolo').map(f => f.properties.noteOnly), [true]);
  for (const f of features) {
    for (const e of f.properties.westAfricaNotes ?? []) {
      if (e.action === 'alias') assert.ok(query(e.name).some(hit => hit.id === f.id), e.name);
    }
  }
});

test('West African palm wine accounts do not identify Nigerian samples', async () => {
  const { related } = await import('../microbial-world-of-food/atlas.ts');
  const samples = JSON.parse(readFileSync(new URL('../../../public/data/microbial-world-of-food.geojson', import.meta.url))).features;
  const base = new URL('https://example.org/map/');
  const destination = 'microbial-world-of-food';
  const ids = new Set(samples.map(f => f.properties.foodId));
  const reverse = [...ids].filter(id => related(id,base).some(l => new URL(l.url).searchParams.get('view') === 'fermentation-atlas'));
  assert.equal(reverse.length, 18);
  assert.deepEqual(related('palm-wine', base), []);
  const palms = features.filter(f => f.properties.foodId === 'palm-wine');
  assert.equal(palms.length, 10);
  for (const f of palms) assert.deepEqual(relatedFoods(destination, f.properties, samples), []);
  const scoped = {foodId: 'palm-wine', country: 'NG', westAfrica: {}};
  assert.deepEqual(relatedFoods(destination, scoped, samples), []);
  assert.equal(relatedFoods(destination, {...scoped, westAfrica: undefined}, samples).length, 1);
  const orders = rows => [rows, [...rows].reverse(), [...rows].sort((a,b) => a.id.localeCompare(b.id))];
  const expected = features.filter(f => relatedFoods(destination, f.properties, samples).length).map(f => f.id).sort();
  assert.equal(expected.length, 30);
  for (const [i, rows] of orders(features).entries()) {
    const peers = orders(samples)[i];
    const matches = rows.filter(f => relatedFoods(destination, f.properties, peers).length);
    assert.deepEqual(matches.map(f => f.id).sort(), expected);
    for (const id of reverse) assert.equal(deepLink(rows, navigate(id)).properties.foodId, id);
  }
});

test('West African dessert names, area spellings and survey credits stay scoped', async () => {
  const { regionalLinks } = await import('../../lib/atlas-evidence.ts');
  const ids = query => matches(features, {query}).map(f => f.id).sort();
  assert.deepEqual(ids('Thiakry'), ['degue-bf', 'wf-gm-chakery', 'wf-sn-thiakry']);
  assert.deepEqual(ids('Manecon'), ['wf-cv-manecom']);
  assert.deepEqual(ids('Lakh'), ['wf-ml-sangle', 'wf-sn-lakh']);
  const byId = id => features.find(f => f.id === id).properties;
  for (const id of ['wf-lr-palm', 'wf-gm-palm']) {
    const row = byId(id);
    assert.equal(row.localName, 'Palm wine');
    assert.equal(row.place, id === 'wf-lr-palm' ? 'Liberia' : 'The Gambia');
  }
  const links = regionalLinks(byId('wf-gm-palm').westAfrica);
  assert.ok(links.some(l => l.url.endsWith('/by-sa/3.0/')));
  assert.ok(links.some(l => l.url.endsWith('/by-sa/4.0/')));
  const survey = regionalLinks(byId('wf-bf-dolo').westAfricaNotes.find(e => e.id === 'bf-dolo'));
  assert.ok(survey.some(l => l.url.endsWith('#page=2')));
  assert.ok(survey.some(l => l.url.endsWith('/by/3.0/')));
});

test('Malian spellings keep their regional destination and Lakh opens in Senegal', () => {
  const mali = features.find(f => f.id === 'degue-ml');
  const senegal = features.find(f => f.id === 'wf-sn-lakh');
  const sibling = features.find(f => f.id === 'wf-ml-sangle');
  for (const rows of [features, [...features].reverse(), [...features].sort((a, b) => a.id.localeCompare(b.id))]) {
    assert.equal(focusId(mali.properties), mali.id);
    assert.equal(deepLink(rows, navigate('degue-ml')), mali);
    assert.equal(deepLink(rows, navigate('degue')).id, 'degue-bf');
    assert.equal(deepLink(rows, navigate('lakh')), senegal);
    assert.equal(familyName(rows, 'lakh'), 'Lakh');
    assert.equal(deepLink(rows, navigate(sibling.id)), sibling);
  }
});

test('Niger vocabulary and sales, dessert names and earlier credits remain scoped', async () => {
  const { regionalLinks } = await import('../../lib/atlas-evidence.ts');
  const ids = query => matches(features, { query }).map(f => f.id);
  const row = id => features.find(f => f.id === id).properties;
  assert.deepEqual(ids('foura'), ['wf-ne-fura']);
  assert.deepEqual(ids('Laax'), ['wf-sn-lakh']);
  assert.deepEqual(ids('Sangle'), ['wf-ml-sangle']);
  assert.equal(row('wf-ml-sangle').localName, 'Sanglé');
  assert.ok(ids('Hausa vocabulary').includes('wf-ne-fura'));
  assert.deepEqual(ids('drink sale only'), ['wf-ne-degue']);
  assert.ok(ids('Dégué').includes('degue-ml'));
  assert.ok(!ids('Dégué').includes('wf-bf-gapal'));
  assert.equal(row('degue-ml').westAfricaNotes.find(e => e.id === 'ml-degue').name, 'Dégué');
  assert.ok(regionalLinks(row('wf-ml-sangle').westAfrica).some(l => l.url.includes('Ngalakh&action=history')));
  assert.ok(regionalLinks(row('wf-ne-degue').westAfrica).some(l => l.url.endsWith('/by-sa/3.0/')));
  assert.ok(regionalLinks(row('wf-lr-garri').westAfricaNotes.find(e => e.id === 'lr-gari-study'))
    .some(l => l.url.endsWith('#page=2')));
});

test('Bilbil defaults to Chad while both regional destinations remain explicit', () => {
  const fixture = id => features.find(f => f.id === id);
  const chad = fixture('wf-td-bilbil'), cameroon = fixture('wf-cm-bilbil');
  assert.equal(chad.properties.place, 'Southern Chad');
  assert.equal(cameroon.properties.place, 'Northern Cameroon');
  assert.deepEqual(matches(features, {query: 'madide foule'}).map(f => f.id), ['wf-td-madide']);
  for (const rows of [[cameroon, chad], [chad, cameroon]]) {
    assert.equal(deepLink(rows, navigate('bilbil')), chad);
    for (const row of rows) assert.equal(deepLink(rows, navigate(focusId(row.properties))), row);
  }
  assert.equal(deepLink([cameroon], navigate('bilbil')), undefined);
});

test('Vin de palme retains the Italian Legmi contributors in the panel and download', async () => {
  const { regionalLinks } = await import('../../lib/atlas-evidence.ts');
  const path = '../../../public/data/fermentation-atlas-africa-west-by-sa.json';
  const rows = JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const earlier = 'https://it.wikipedia.org/wiki/Legmi?action=history';
  const ids = [];
  for (const {recordId, evidence} of rows) {
    if (!evidence.citations.some(c => c.key === 'pfr')) continue;
    ids.push(evidence.id);
    const p = features.find(f => f.id === recordId).properties;
    const inline = [p.westAfrica, ...(p.westAfricaNotes ?? [])].find(e => e?.id === evidence.id);
    assert.deepEqual(inline, evidence);
    assert.match(inline.citations.find(c => c.key === 'pfr').notice, /Italian Wikipedia.*Legmi/);
    assert.ok(regionalLinks(inline).some(l => l.url === earlier));
  }
  assert.deepEqual(ids.sort(), ['wf-ci-bandji', 'wf-gh-nsafufuo', 'wf-gn-bandji', 'wf-gn-tougui',
    'wf-sl-poyo', 'wf-sn-bunuk', 'wf-sn-seung', 'wf-tg-deha']);
});
