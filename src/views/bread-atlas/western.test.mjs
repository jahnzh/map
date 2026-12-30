import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predicate, displayName, foodLanding } from './index.ts';
import { peers } from './peers.ts';
import { relatedFoods } from '../fermentation-atlas/atlas.ts';
import { regionalLinks, sameAssociation } from '../../lib/atlas-evidence.ts';
import { catalog } from '../../lib/food-photos/catalog.ts';
import ledger from '../../../pipelines/food-photos/ledger.json' with { type: 'json' };

const load = file => JSON.parse(readFileSync(new URL('../../../public/data/bread-atlas' + file, import.meta.url)));
const all = load('.geojson').features;
const ferment = JSON.parse(readFileSync(new URL('../../../public/data/fermentation-atlas.geojson', import.meta.url))).features;
const added = all.filter(f => f.properties.regional && f.id.startsWith('europe-west-bread-'));
const search = query => all.filter(f => predicate({ query })(f.properties)).map(f => f.id);
const props = id => added.find(f => f.id === 'europe-west-bread-' + id).properties;

test('European bread evidence stays local to each unpinned association', () => {
  const wiki = load('-western.json');
  const region = load('-emilia-by.json');
  const campania = load('-campania-by.json');
  assert.equal(campania.length, 2);
  const sicilia = load('-sicilia.json');
  assert.equal(sicilia.length, 19);
  const records = [...wiki, ...region, ...campania, ...sicilia];
  assert.equal(wiki.length, 140);
  assert.equal(region.length, 12);
  const photo = catalog(ledger);
  assert.equal(added.length, 173);
  assert.equal(new Set(added.map(f => f.properties.foodId)).size, 150);
  assert.equal(records.length, added.length);
  assert.equal(new Set(wiki.flatMap(r => r.evidence.citations.map(c => c.revision).filter(Boolean))).size, 117);
  assert.equal(records.flatMap(r => r.evidence.aliases).length, 67);
  assert.equal(records.filter(r => r.evidence.precision === 'region').length, 62);
  assert.equal(records.filter(r => r.evidence.associationOnly).length, 33);
  for (const { id, properties: p, geometry } of added) {
    const e = p.regional;
    assert.equal(geometry, null);
    assert.equal(p.coordinateUrl, undefined);
    assert.equal(e.display, undefined);
    assert.equal(photo(p), undefined);
    if (peers.some(peer => peer.foods.includes(p.foodId))) {
      assert.equal(p.foodId, 'at-kaisersemmel');
      assert.ok(!ferment.some(f => sameAssociation(p, f.properties)));
    }
    assert.equal(displayName(p), e.name);
    assert.deepEqual(records.find(r => r.recordId === id), {recordId: id, foodId: p.foodId, evidence: e});
    assert.deepEqual(e.scopedAliases.map(a => a.alias), e.aliases);
    for (const alias of e.scopedAliases) {
      assert.ok(alias.scope);
      if (alias.alias === 'chała') assert.ok(search(alias.alias).includes(id));
      else assert.deepEqual(search(alias.alias), [id]);
    }
    for (const q of [e.name, e.region, e.locality].filter(Boolean)) assert.ok(search(q).includes(id));
    const links = regionalLinks(e);
    for (const c of e.citations) {
      if (c.credit === 'Comune di Bisceglie' || c.credit === 'Comune di Ozieri') {
        assert.equal(id, c.credit === 'Comune di Ozieri'
          ? 'europe-west-bread-it-spianata-ozieri-ozieri'
          : 'europe-west-bread-it-calzone-bisceglie-bisceglie');
        assert.equal(c.license, 'CC BY 4.0');
        assert.equal(c.licenseUrl, 'https://creativecommons.org/licenses/by/4.0/');
        assert.ok(!c.history && !c.revisionUrl && !c.revision);
        assert.ok(links.some(l => l.url === c.articleUrl && [c.credit, c.title, c.locator, c.updated].every(t => l.label.includes(t))));
        assert.ok(links.some(l => l.url === c.termsUrl));
        assert.ok(links.some(l => l.url === c.licenseUrl && l.label.includes(c.changes)));
        continue;
      }
      if (c.credit.startsWith('Buccheri Antica')) {
        assert.equal(p.city, 'Buccheri');
        assert.equal(c.licenseUrl, 'https://www.buccheriantica.it/notelegali.htm');
        assert.match(c.license, /declares public domain/);
        assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.credit)));
        assert.ok(links.some(l => l.url === c.licenseUrl && l.label.includes(c.changes)));
        continue;
      }
      if (c.credit === 'Comune di Trapani') {
        assert.equal(p.city, 'Trapani');
        assert.equal(c.license, 'CC BY 4.0');
        assert.ok(!c.updated && c.articleUrl.endsWith('#page=2'));
        assert.ok(links.some(l => l.url === c.articleUrl && l.label.includes(c.locator)));
        assert.ok(links.some(l => l.url === c.licenseUrl && l.label.includes(c.changes)));
        continue;
      }
      if ([...region, ...campania].some(record => record.recordId === id)) {
        assert.equal(c.license, 'CC BY 4.0');
        assert.equal(c.licenseUrl, 'https://creativecommons.org/licenses/by/4.0/');
        if (region.some(r => r.recordId === id)) assert.equal(c.credit, 'Regione Emilia-Romagna, Agricoltura, caccia e pesca');
        assert.equal(c.articleUrl, c.sourceUrl);
        assert.equal(c.verifiedOn, '2026-12-30');
        assert.equal(c.retrievedOn, c.verifiedOn);
        assert.ok(!c.history && !c.revision && !c.revisionUrl && !c.edition);
        assert.ok(links.some(l => l.url === c.sourceUrl && [c.title, c.credit, c.locator, c.updated].every(t => t && l.label.includes(t))));
        assert.ok(links.some(l => l.url === c.licenseUrl && l.label.includes(c.changes)));
        assert.ok(links.some(l => l.url === c.termsUrl));
        continue;
      }
      assert.equal(c.license, 'CC BY-SA 4.0');
      const freshCuddura = c.revision === '153906868' && e.region === 'Calabria';
      assert.equal(c.retrievedOn, !freshCuddura && ['153906868', '138357235', '153284593', '148970442', '153224774', '153828961'].includes(c.revision) ? '2026-12-29' : '2026-12-30');
      assert.ok(c.credit && c.changes && c.locator);
      for (const url of [c.articleUrl, c.accessUrl, c.history, c.revisionUrl, c.termsUrl, c.licenseUrl])
        assert.ok(links.some(l => l.url === url));
      assert.ok(links.some(l => l.label.includes(c.credit) && l.label.includes(c.locator)));
    }
  }
});

test('Sicilian, Sardinian and Savona food identities preserve their scope', () => {
  const a = props('it-cudduruni'), b = props('it-cudduruni-siracusa');
  assert.deepEqual(search('Cuḍḍuruni').sort(), [a.id, b.id].sort());
  for (const p of [a, b]) {
    assert.equal(p.foodId, 'it-cudduruni');
    assert.equal(p.parentId, 'focaccia');
  }
  assert.match(a.note, /hollows.*olives/);
  assert.match(b.note, /filled.*Lentini, Carlentini and Melilli/);
  assert.doesNotMatch(b.note, /potato/i);
  const legacy = all.filter(f => f.properties.west?.citations.some(c => c.revision === '153906868'));
  assert.equal(legacy.length, 3);
  for (const f of legacy)
    assert.equal(f.properties.west.citations[0].revisionUrl, 'https://it.wikipedia.org/w/index.php?oldid=153906868');
  const sardinia = added.filter(f => f.properties.foodId === 'farinata');
  assert.deepEqual(sardinia.map(f => displayName(f.properties)), ['Fainè', 'Fainò tabarchina']);
  assert.ok(sardinia.every(f => f.properties.foodName === 'Farinata' && f.properties.regional.associationOnly));
  assert.ok(catalog(ledger)(all.find(f => f.id === 'world-farinata').properties));
  assert.equal(props('it-farinata-bianca').foodId, 'it-farinata-bianca');
  assert.equal(props('it-farinata-bianca').parentId, undefined);
  assert.deepEqual(search('Koza prostynska'), [props('pl-koza-prostynska').id]);
});

test('Polish family searches return separate text associations and local spellings', () => {
  for (const [food, name, primary, count] of [
    ['pl-pierogi-pieczone', 'Pierogi pieczone', 'Lubelskie', 6],
    ['pl-drozdzowka', 'Drożdżówka', 'Wielkopolska', 3],
  ]) {
    const rows = all.filter(f => predicate({ food })(f.properties));
    assert.equal(rows.length, count);
    assert.deepEqual(search(name), rows.map(f => f.id));
    assert.deepEqual(rows.filter(f => !f.properties.regional.associationOnly)
      .map(f => f.properties.regional.region), [primary]);
    assert.ok(rows.every(f => f.properties.entry === 'family' && !f.properties.parentId));
  }
  for (const [name, place] of [['szneka', 'wielkopolska'], ['bulka slodka', 'podlasie'], ['koloczyki', 'slask']])
    assert.deepEqual(search(name), [props('pl-drozdzowka-' + place).id]);
  assert.match(props('pl-drozdzowka-podlasie').uncertainty, /dead link/);
  assert.deepEqual(search('Pierogi Wlodawy'), [props('pl-pierogi-pieczone-okolice-wlodawy').id]);
  const country = props('pl-korowaj');
  assert.deepEqual([country.city, country.precision, country.regional.scope], ['Poland', 'country', 'Polska']);
  assert.equal(props('it-brazadel-dla-cros').language, 'und');
  assert.deepEqual(props('it-brazadel-dla-cros').regional.citations.map(c => c.revision), ['153715077', '153213587']);
});

test('Buchteln and regional Italian forms keep local names and distinct associations', () => {
  const family = ['osterreich', 'bayern', 'cechy'].map(key => props('buchteln-' + key));
  assert.deepEqual(search('Buchteln'), family.map(p => p.id));
  assert.ok(family.every(p => p.foodName === 'Buchteln' && p.entry === 'family'));
  assert.equal(displayName(family[2]), 'Buchty');
  assert.equal(family[2].language, 'cs');
  assert.deepEqual(search('buchta'), [family[2].id]);
  assert.deepEqual(search('Rohrnudeln'), [family[1].id]);
  assert.equal(search('Piada fritta').length, 2);
  assert.deepEqual(search('schiaccina fritta'), [props('it-piada-fritta-bagno-di-romagna').id]);
  const sweet = all.filter(f => f.properties.foodId === 'it-panina-aretino');
  assert.equal(sweet.length, 2);
  assert.deepEqual(search('Panina dolce'), [sweet.find(f => f.properties.regional).id]);
  assert.equal(props('it-panina-pepata-alta-valle-del-savio').parentId, undefined);
  for (const key of ['piadotto', 'piada-nella-cenere', 'piada-unta']) {
    const e = props('it-' + key + '-romagna').regional;
    assert.equal(e.historical, true);
    assert.equal(e.currentMakerEligible, false);
    assert.match(e.description, /historical/);
  }
});

test('Italian local names retain their place, spelling and source scope', () => {
  const lucca = props('it-buccellato-di-lucca-lucca');
  assert.deepEqual(search('Lucca').sort(), [lucca.id, props('it-pane-lucchese-lucca').id,
    props('it-pasimata-lucchese-lucchese').id].sort());
  assert.deepEqual(lucca.regional.citations.map(c => [c.title, c.roles[0]]),
    [['Lucca', 'primary'], ['Buccellato di Lucca', 'supplement']]);
  const ring = props('it-bossola-chioggia-chioggia');
  assert.equal(ring.category, 'Ring');
  assert.equal(displayName(ring), 'Bossolà');
  assert.deepEqual(search('Bossola'), [ring.id]);
  for (const [alias, place, language] of [['costedda', 'Villasimius', 'sc'], ['picciddèt', 'Castelluccio Inferiore', 'und']]) {
    const [id] = search(alias);
    const p = added.find(f => f.id === id).properties;
    assert.equal(p.language, language);
    assert.deepEqual(p.regional.scopedAliases, [{ alias, scope: place }]);
    assert.equal(p.regional.citations[0].language, 'it');
  }
  assert.equal(displayName(props('it-nfasciateddu-buccheri-buccheri')), '’nfasciateddu');
  assert.equal(props('it-colomba-pasquale-italia').regional.precision, 'country');
  assert.match(props('it-pizzolo-sortino-sortino').uncertainty, /Solarino/);
  for (const key of ['criscioletta-cascio-cascio', 'sa-costedda-villasimius',
    'pitticella-frittuwi-sant-agata-di-esaro', 'pizzolo-sortino-sortino'])
    assert.equal(props('it-' + key).parentId, 'focaccia');
});

test('Polish Rogal shares the Kipferl key with Austria and keeps its own evidence', () => {
  const pl = props('kifli-polska');
  const matches = all.filter(f => predicate({ food: 'kifli' })(f.properties));
  const ids = ['world-kifli', pl.id];
  assert.deepEqual(matches.map(f => f.id), ids);
  assert.deepEqual(search('Kifli'), ids);
  assert.deepEqual(search('Kipferl'), ids);
  for (const term of ['Rogal', 'Rogal Poland', 'Kipferl Poland', 'Kifli Polska'])
    assert.deepEqual(search(term), [pl.id]);
  assert.deepEqual(search('Kipferl Austria'), ['world-kifli']);
  assert.deepEqual(search('Rogal Austria'), []);
  assert.deepEqual(search('Čechy'), search('Cechy'));
  assert.deepEqual([pl.foodName, pl.localName, pl.language, pl.country, pl.city, pl.category, pl.entry],
    ['Kipferl', 'Rogal', 'pl', 'POL', 'Poland', 'Roll', 'variety']);
  const e = pl.regional;
  assert.deepEqual([e.canonicalName, e.canonicalLanguage, e.scope, e.precision, e.associationOnly],
    ['Kipferl', 'de', 'Polska', 'country', true]);
  assert.deepEqual(e.aliases, []);
  assert.deepEqual(e.citations.map(c => [c.language, c.roles[0]]), [['pl', 'primary'], ['en', 'supplement']]);
  assert.equal(pl.parentId, undefined);
  assert.equal(pl.leaven, undefined);
  const austria = matches[0].properties;
  assert.equal(austria.leaven, 'Yeast');
  assert.ok(catalog(ledger)(austria));
  assert.equal(catalog(ledger)(pl), undefined);
});

test('local names retain their own category and regional scope', () => {
  for (const [key, name, city, category, language, parent] of [
    ['cabbucio-trapanese', 'Cabbucio', 'Trapanese', 'Bread', 'it'],
    ['pane-squaratu-di-marsala-marsala', 'Pane squaratu di Marsala', 'Marsala', 'Ceremonial', 'it'],
    ['brioscia-cco-tuppu-catania-e-dintorni', 'Brioscia cco tuppu', 'Catania e dintorni', 'Enriched', 'und', 'brioche'],
    ['cuccalar-valle-dei-mocheni', 'Cuccalar', 'Valle dei Mocheni', 'Flatbread', 'it'],
  ]) {
    const row = props('it-' + key);
    assert.deepEqual([row.foodName, row.city, row.category, row.language, row.parentId],
      [name, city, category, language, parent]);
    assert.equal(row.regional.citations[0].language, 'it');
    assert.deepEqual(row.regional.aliases, []);
    assert.deepEqual(search(name), [row.id]);
    assert.ok(predicate({ countryName: 'Italy', continent: 'Europe', category })(row));
  }
  assert.deepEqual(search('Cabbucio Marsala'), []);
});

test('the Trapanese feast bread and the Sicily variety have independent landings', () => {
  const child = props('it-muffuletta-di-san-martino-trapanese');
  const parent = all.find(f => f.id === 'next-muffuletta').properties;
  const landing = food => all.filter(f => predicate({ food })(f.properties)).map(f => f.id);
  assert.equal(parent.entry, 'variety');
  assert.equal(child.parentId, parent.foodId);
  assert.deepEqual(landing('muffuletta'), [parent.id]);
  assert.deepEqual(landing('it-muffuletta-di-san-martino'), [child.id]);
  assert.deepEqual(search('Muffuletta'), [parent.id, child.id]);
  assert.deepEqual(search('Muffuletta Trapanese'), [child.id]);
  assert.deepEqual(search('Muffuletta Sicily'), [parent.id]);
  assert.deepEqual(search('Muffuletta Monte Colombo'), []);
  assert.deepEqual(child.regional.aliases, []);
  assert.match(child.note, /anise/);
  assert.doesNotMatch(child.note, /sesame|sandwich/i);
  assert.ok(!predicate({ food: parent.foodId })(child));
  assert.ok(!predicate({ food: child.foodId })(parent));
});

test('Italian bread names stay within their documented culinary and geographic scope', () => {
  for (const [key, category, city, revisions] of [
    ['miseria-parmense-parmense', 'Bread', 'Parmense', ['153421305']],
    ['brustengolo-umbro-umbria', 'Sweet bread', 'Umbria', ['146124583']],
    ['arvoltolo-perugino', 'Fried', 'Perugino', ['151531364', '152089397']],
    ['pane-di-terni-terni', 'Bread', 'Terni', ['153954135', '152089397']],
    ['pizza-dolce-di-pasqua-terni-terni-e-provincia', 'Sweet bread', 'Terni e provincia', ['152089397']],
    ['pastacresciute-napoli', 'Fried', 'Napoli', ['148135212', '151656851']],
  ]) {
    const row = props('it-' + key);
    assert.deepEqual([row.entry, row.category, row.city, row.language, row.parentId],
      ['variety', category, city, 'it', undefined]);
    assert.deepEqual(row.regional.citations.map(c => c.revision), revisions);
    // "Pane" also matches the panettone comparison in the other Terni account.
    assert.ok(search(row.foodName).includes(row.id));
    assert.deepEqual(all.filter(f => predicate({ query: row.foodName, category })(f.properties))
      .map(f => f.id), [row.id]);
    assert.ok(predicate({ countryName: 'Italy', continent: 'Europe', category })(row));
    assert.ok(!predicate({ food: 'it-pizza-di-pasqua' })(row));
    assert.ok(!predicate({ food: 'it-pane-di-strettura' })(row));
  }
  const sweet = props('it-brustengolo-umbro-umbria'), fried = props('it-pastacresciute-napoli');
  assert.deepEqual(sweet.regional.scopedAliases, [{ alias: 'bustrengolo', language: 'it', scope: 'Umbria' }]);
  assert.deepEqual(fried.regional.scopedAliases, [{ alias: 'pastacrisciùte', language: 'nap', scope: 'Napoli' }]);
  assert.deepEqual(search('pastacrisciute'), [fried.id]);
  assert.deepEqual(search('bustrengolo Napoli'), []);
  assert.deepEqual(search('pastacrisciùte Umbria'), []);
  assert.match(sweet.note, /apple and raisins/);
  assert.match(fried.note, /batter/);
});

test('Fazzino and Pissalandrea keep separate local presentations under stable keys', () => {
  for (const [food, name, labels] of [
    ['it-fazzino-val-bormida', 'Fazzino', ['Fazzino', 'Lisoni', 'Lisotto di Pallare']],
    ['it-pissalandrea', 'Pissalandrea', ["Pizza all'Andrea", 'Sardenaira', 'Pisciadela']],
  ]) {
    const group = all.filter(f => predicate({ food })(f.properties)).map(f => f.properties);
    assert.deepEqual(group.map(displayName), labels);
    assert.deepEqual(search(name), group.map(p => p.id));
    assert.deepEqual(group.map(p => p.regional.associationOnly), [false, true, true]);
    for (const p of group) {
      assert.equal(p.foodName, name);
      assert.equal(p.regional.canonicalName, name);
      assert.equal(p.regional.canonicalLanguage, 'it');
      assert.equal(p.parentId, 'focaccia');
      if (p.regional.name !== name)
        assert.equal(p.localName, [p.regional.name, ...p.regional.aliases].join(' · '));
      assert.deepEqual(search(name + ' ' + p.city), [p.id]);
    }
  }
  const oneglia = props('it-pissalandrea-oneglia');
  assert.deepEqual(search('PISCIALANDREA'), [oneglia.id]);
  assert.deepEqual(search('piscialandréa Sanremo'), []);
  assert.deepEqual(search('a fugassa co-e cioule'), [props('it-focaccia-con-le-cipolle-alla-genovese-genova').id]);
  assert.deepEqual(search('focacciozza'), [props('it-focaccia-dolce-alessandrina-alessandrino').id]);
  assert.deepEqual(search('TIRÀ Cairo Montenotte'), [props('it-tira-cairo-montenotte-cairo-montenotte').id]);
  assert.deepEqual(props('it-tira-cairo-montenotte-cairo-montenotte').regional.aliases, []);
  const sanremo = props('it-pissalandrea-sanremo').regional.citations[0];
  assert.equal(sanremo.articleUrl, 'https://it.wikipedia.org/wiki/Pissalandrea');
  assert.equal(sanremo.accessUrl, 'https://it.wikipedia.org/wiki/Sardenaira');
});

test('Polish alias searches preserve individual usage areas on a single national roll', () => {
  const roll = props('pl-bulka-paryska-polska');
  assert.deepEqual([roll.city, roll.precision, roll.category], ['Poland', 'country', 'Roll']);
  assert.deepEqual(roll.regional.scopedAliases, [
    { alias: 'baton', language: 'pl', scope: 'Białystok' },
    { alias: 'kawiarka', language: 'pl', scope: 'okolice Jeleniej Góry' },
    { alias: 'kawiorka', language: 'pl', scope: 'Poznań' },
  ]);
  for (const q of ['bulka paryska', 'baton Bialystok', 'KAWIARKA Jeleniej Gory', 'kawiorka Poznań', 'Poland baton Białystok'])
    assert.deepEqual(search(q), [roll.id]);
  for (const q of ['baton Poznan', 'kawiorka Białystok', 'kawiarka Poznań'])
    assert.ok(!search(q).includes(roll.id));
  const zulik = props('pl-zulik-wojewodztwo-lodzkie');
  assert.deepEqual(search('strucla turecka lodzkie'), [zulik.id]);
  assert.deepEqual(search('ZULIK'), [zulik.id]);
  assert.deepEqual(search('Byski Puszcza Zielona'), [props('pl-byski-puszcza-zielona').id]);
});

test('local accounts retain narrow bread and ceremonial descriptions', () => {
  const lauria = props('it-pizzatulu-lauria-lauria');
  assert.deepEqual(search('Pizzatulu'), [lauria.id]);
  assert.deepEqual([lauria.foodName, lauria.language, lauria.parentId], ['Pizzàtulu', 'und', 'focaccia']);
  assert.match(lauria.note, /tomato-topped/);
  assert.match(lauria.uncertainty, /unclear/);
  const gift = props('pl-szczodraki-lubelszczyzna-lubelszczyzna');
  assert.match(gift.note, /carollers.*sugar beet/);
  assert.equal(gift.shape, undefined);
  assert.equal(gift.parentId, undefined);
  assert.deepEqual([gift.city, gift.precision], ['Lubelszczyzna', 'region']);
  const termoli = props('it-scarpelle-di-natale-termoli-termoli');
  assert.match(termoli.note, /bread dough for Christmas/);
  assert.deepEqual([termoli.category, termoli.city, termoli.precision], ['Fried', 'Termoli', 'locality']);
});

test('regional names keep their canonical identities and distinct food forms', () => {
  const braid = props('challah-polska');
  assert.deepEqual([braid.foodName, displayName(braid), braid.category], ['Chala-leipä', 'Chałka', 'Braid']);
  assert.deepEqual(search('chała').sort(), [braid.id, 'europe-west-bread-fi-chala-leipa'].sort());
  assert.deepEqual(search('chała Polska'), [braid.id]);
  const roll = props('graham-bread-osterreich');
  assert.deepEqual([roll.foodName, displayName(roll), roll.category], ['Graham bread', 'Grahamweckerl', 'Roll']);
  const loaf = props('de-kommissbrot-deutschland');
  assert.deepEqual(search('Kommißbrot'), [loaf.id]);
  assert.deepEqual(search('kommissbrot'), [loaf.id]);
  assert.equal(loaf.regional.historical, true);
  assert.equal(loaf.regional.currentMakerEligible, false);
  assert.deepEqual(loaf.regional.citations.map(c => [c.language, c.roles[0]]), [['de', 'primary'], ['pl', 'supplement']]);
  for (const q of ['Crescenta Bologna', 'Schiacciata con l’uva Toscana']) {
    const [row] = all.filter(f => predicate({query: q})(f.properties));
    assert.deepEqual([row.properties.parentId, row.properties.category], ['focaccia', 'Flatbread']);
  }
});

test('only Vienna connects to the Kaiser roll in either direction, regardless of result order', () => {
  const id = 'at-kaisersemmel';
  const target = ferment.find(f => f.properties.foodId === id).properties;
  const rolls = all.filter(f => f.properties.foodId === id);
  const vienna = 'west-wiki-bread-at-kaisersemmel';
  assert.equal(rolls.length, 3);
  assert.deepEqual(search('Kajzerka'), [props('at-kaisersemmel-krakow').id]);
  for (const rows of [rolls, [...rolls].reverse(), rolls.filter(f => f.id !== vienna)]) {
    const present = rows.some(f => f.id === vienna);
    assert.deepEqual(rows.filter(f => sameAssociation(f.properties, target)).map(f => f.id), present ? [vienna] : []);
    assert.deepEqual(relatedFoods('bread-atlas', target, rows).map(r => r.foodId), present ? [id] : []);
    assert.equal(foodLanding(rows, id)?.id, present ? vienna : undefined);
  }
});

test('local loaves, the historical Kraków ring and the linked Biłgoraj roll retain their own evidence', () => {
  for (const [id, query, place, category, revisions] of [
    ['it-pane-di-montecalvo-irpino-montecalvo-irpino', 'Pane di Montecalvo', 'Montecalvo Irpino', 'Loaf', ['153495900', '153609776']],
    ['it-pane-dei-camaldoli-napoli-napoli', 'Pane cafone napoletano', 'Napoli', 'Loaf', ['129967169']],
    ['pl-bajgiel-krakow-krakow', 'Bajgiel', 'Kraków', 'Ring', ['78577974', '81138103']],
    ['pl-kaszak-bilgoraj-bilgoraj', 'Kaszak', 'Biłgoraj', 'Roll', ['81261043', '52443967', '52755736', '80916817']],
  ]) {
    const row = props(id);
    assert.deepEqual([row.city, row.precision, row.category], [place, 'locality', category]);
    assert.deepEqual(search(query + ' ' + place), [row.id]);
    assert.equal(row.regional.associationOnly, false);
    assert.deepEqual(row.regional.citations.map(c => c.revision), revisions);
  }
  const bajgiel = props('pl-bajgiel-krakow-krakow');
  const ring = bajgiel.regional;
  assert.equal(ring.historical, true);
  assert.equal(ring.currentMakerEligible, false);
  assert.equal(bajgiel.foodId, 'pl-bajgiel-krakow');
  assert.equal(foodLanding(all, bajgiel.foodId).id, bajgiel.id);
  assert.equal(ring.description, 'Historical accounts of Kraków mention bajgle, Jewish bread rings.');
  assert.equal(bajgiel.note, ring.description);
  const exported = load('-western.json').find(r => r.recordId === bajgiel.id);
  assert.deepEqual(exported.evidence, ring);
  assert.doesNotMatch(JSON.stringify([bajgiel, exported]), /1610|childbirth|given to women|gift/i);
  assert.deepEqual(search('bajgle Krakow'), [bajgiel.id]);
  for (const term of ['1610', 'childbirth', 'gift']) assert.ok(!search(term).includes(bajgiel.id));
  assert.match(ring.citations[1].accessUrl, /Obwarzanek_krakowski$/);
  const [town, roll] = props('pl-kaszak-bilgoraj-bilgoraj').regional.citations;
  assert.match(town.locator, /kaszaki.*Kaszak \(pieczywo\).*52443967/);
  assert.equal(roll.articleUrl, 'https://pl.wikipedia.org/wiki/Kaszak_(pieczywo)');
  assert.equal(roll.roles[0], 'supplement');
  const napoli = props('it-pane-dei-camaldoli-napoli-napoli').regional;
  assert.deepEqual(napoli.scopedAliases, [{alias: 'Pane cafone napoletano', language: 'it', scope: 'Napoli'}]);
  assert.match(napoli.citations[0].accessUrl, /Pane_cafone$/);
});

test('Emilia-Romagna shared foods preserve default and explicit landings in either order', () => {
  const photo = catalog(ledger);
  for (const [id, original, local] of [
    ['borlengo', 'world-borlengo', 'europe-west-bread-borlengo-guiglia'],
    ['it-pagnotta-pasquale', 'europe-west-bread-it-pagnotta-pasquale-cesena-e-valle-del-savio',
      'europe-west-bread-it-pagnotta-pasquale-monte-colombo'],
  ]) {
    const rows = all.filter(f => f.properties.foodId === id);
    assert.equal(rows.length, 2);
    for (const group of [rows, [...rows].reverse()]) {
      const base = foodLanding(group, id);
      const place = foodLanding(group, local);
      assert.equal(base.id, original);
      assert.equal(place.id, local);
      assert.equal(place.properties.foodName, base.properties.foodName);
      assert.equal(place.properties.regional.associationOnly, true);
      assert.equal(photo(place.properties), undefined);
      assert.equal(Boolean(photo(base.properties)), id === 'borlengo');
      assert.equal(foodLanding([place], id), undefined);
    }
  }
  const parish = props('it-pagnotta-pasquale-monte-colombo').regional;
  assert.equal(parish.canonicalName, 'Pagnotta pasquale');
  assert.equal(parish.canonicalLanguage, 'it');
  assert.equal(parish.historical, true);
  assert.equal(parish.currentMakerEligible, false);
  assert.match(parish.description, /former Monte Colombo parish before 1934/);
  assert.ok(!props('it-pagnotta-pasquale-cesena-e-valle-del-savio').regional.historical);
  assert.deepEqual(search('burlang'), ['europe-west-bread-borlengo-guiglia']);
  assert.equal(search('Borlengo').length, 2);
});

test('Val Tidone and Tuscan names open only their documented place and edition', () => {
  for (const [key, query, city, category, revision] of [
    ['it-bataro-val-tidone-val-tidone-piacenza', 'batarò', 'Val Tidone, Piacenza', 'Flatbread', undefined],
    ['it-pasimata-lucchese-lucchese', 'Pasimata', 'Lucchese', 'Sweet bread', '150033487'],
    ['it-ciaffagnoni-manciano-manciano', 'Ciaffagnoni', 'Manciano', 'Pancake', '153988557'],
  ]) {
    const p = props(key);
    assert.deepEqual(search(query), [p.id]);
    assert.equal(p.city, city);
    assert.equal(p.category, category);
    assert.equal(p.regional.precision, city === 'Manciano' ? 'locality' : 'region');
    assert.equal(p.regional.citations.length, 1);
    assert.equal(p.regional.citations[0].revision, revision);
    assert.equal(foodLanding(all, p.foodId).id, p.id);
    assert.equal(foodLanding(all, p.id).id, p.id);
    assert.equal(p.regional.associationOnly, false);
    assert.deepEqual(p.regional.aliases, revision ? [] : ['batarò']);
  }
  assert.deepEqual(search('bataro'), search('batarò'));
  assert.equal(search('Val Tidone').length, 2);
  assert.equal(search('Lucchese').length, 2);
});

test('Puglia and Basilicata regional links and photo ownership stay distinct from the food defaults', () => {
  const photo = catalog(ledger);
  for (const [food, original, place] of [
    ['it-puccia', 'west-wiki-bread-it-puccia', 'it-puccia-brindisi'],
    ['focaccia', 'focaccia-ita', 'focaccia-fasano'],
    ['focaccia', 'focaccia-ita', 'focaccia-potenza'],
  ]) {
    const local = props(place);
    const rows = all.filter(f => f.properties.foodId === food);
    assert.equal(rows.length, food === 'focaccia' ? 3 : 2);
    for (const group of [rows, [...rows].reverse()]) {
      const base = foodLanding(group, food);
      assert.equal(base.id, original);
      assert.equal(foodLanding(group, local.id).properties, local);
      assert.equal(foodLanding(group, food).id, original);
      assert.ok(photo(base.properties));
      assert.equal(photo(local), undefined);
      assert.equal(local.regional.associationOnly, true);
      assert.equal(foodLanding([rows.find(f => f.id === local.id)], food), undefined);
    }
  }
  const fasano = props('focaccia-fasano').regional;
  assert.equal(fasano.canonicalLanguage, 'und');
  assert.equal(fasano.language, 'it');
  const bitonto = props('it-focaccia-patate-bitonto-bitonto');
  assert.match(bitonto.note, /potato in the dough/);
  assert.doesNotMatch(bitonto.note, /tomato/i);
  for (const q of ["pèttl'", 'Pizza Schett', 'Pizza a Vamp', 'focaccia a origano', 'fecàzze', 'cùcle', 'pane con le olive']) {
    const [id, ...rest] = search(q);
    assert.deepEqual(rest, []);
    assert.ok(all.find(f => f.id === id).properties.regional.aliases.includes(q));
  }
});

test('Bisceglie preserves the local name and both source notices in the Western download', () => {
  const p = props('it-calzone-bisceglie-bisceglie');
  assert.deepEqual(search('u calzaune'), [p.id]);
  const entry = load('-western.json').find(r => r.recordId === p.id);
  const [article, town] = entry.evidence.citations;
  assert.equal(entry.evidence.citations.length, 2);
  assert.equal(article.revision, '153741191');
  assert.equal(article.license, 'CC BY-SA 4.0');
  assert.equal(town.credit, 'Comune di Bisceglie');
  assert.equal(town.updated, '11/06/2025');
  assert.match(town.locator, /CUCINA TIPICA/);
  assert.equal(p.parentId, 'focaccia');
});

test('Campania and Ceglie records retain the local evidence, credits and direct links', () => {
  for (const [id, credit, version] of [
    ['it-sciusciello-pellezzano-pellezzano', 'Comune di Pellezzano', '2026-08-06 16:35'],
    ['it-pane-di-calitri-calitri', 'Comunità Montana Alta Irpinia', '2025-03-19 16:49'],
    ['it-pane-di-panicocoli-villaricca', 'Villaricca — it.wikipedia.org contributors', '152993368'],
    ['it-focaccia-cegliese-ceglie-messapica', 'Ceglie Messapica — it.wikipedia.org contributors', '153412826'],
  ]) {
    const p = props(id);
    const e = p.regional;
    assert.equal(e.precision, 'locality');
    assert.deepEqual(e.aliases, []);
    assert.equal(e.citations.length, 1);
    const [c] = e.citations;
    assert.equal(c.credit, credit);
    assert.equal(c.updated ?? c.revision, version);
    assert.equal(c.articleUrl, p.sourceUrl);
    assert.ok(c.roles.includes("placeSource"));
    assert.ok(p.citation.includes(c.credit));
    assert.equal(foodLanding(all, p.id).id, p.id);
    assert.equal(foodLanding(all, p.foodId).id, p.id);
    for (const query of [e.name, e.locality]) assert.deepEqual(search(query), [p.id]);
  }
  assert.equal(props('it-focaccia-cegliese-ceglie-messapica').parentId, 'focaccia');
  assert.match(props('it-pane-di-panicocoli-villaricca').note, /formerly called Panicocoli/);
  assert.equal(props('it-pane-di-calitri-calitri').note, 'Pane di Calitri is a round loaf with a lengthwise cut.');
});

test('Basilicata keeps the Potenza name local and the potato bread regional', () => {
  const potenza = props('focaccia-potenza');
  assert.equal(potenza.foodName, 'Focaccia');
  assert.equal(potenza.localName, 'u’ rucc’l’');
  assert.equal(potenza.regional.language, 'und');
  assert.equal(potenza.category, 'Flatbread');
  assert.deepEqual(search('u’ rucc’l’'), [potenza.id]);
  const potato = props('it-pane-di-patata-di-san-severino-lucano-cucina-lucana');
  assert.equal(potato.precision, 'region');
  assert.equal(potato.city, 'Basilicata');
  assert.equal(potato.regional.locality, '');
  assert.equal(potato.parentId, 'potato-bread');
  const maize = props('it-carchiola-avigliano');
  assert.equal(maize.parentId, 'focaccia');
  assert.deepEqual(search('Carchiola'), [maize.id]);
  for (const [p, revision] of [
    [maize, '153390551'], [potenza, '153609209'],
    [props('it-pane-di-trecchina-trecchina'), '153539742'], [potato, '153072510'],
  ]) {
    assert.equal(p.regional.region, 'Basilicata');
    assert.deepEqual(p.regional.aliases, []);
    assert.equal(p.regional.citations.length, 1);
    const [c] = p.regional.citations;
    assert.equal(c.revision, revision);
    assert.equal(c.credit, c.title + ' — it.wikipedia.org contributors');
    assert.equal(c.articleUrl, p.sourceUrl);
    assert.equal(foodLanding(all, p.id).id, p.id);
    if (p !== potenza) assert.equal(foodLanding(all, p.foodId).id, p.id);
  }
});

test('a Nuoro account cannot replace the established Pane carasau landing', () => {
  const original = all.find(f => f.id === 'world-pane-carasau');
  const id = 'europe-west-bread-pane-carasau-nuoro';
  const nuoro = { id, properties: { id, foodId: 'pane-carasau', regional: { id } } };
  for (const rows of [[original, nuoro], [nuoro, original]]) {
    assert.equal(foodLanding(rows, 'pane-carasau').id, original.id);
    assert.equal(foodLanding(rows, id).id, id);
  }
  assert.equal(foodLanding([nuoro], 'pane-carasau'), undefined);
});

test('Sardinian place links and local names keep the original Pane carasau photo isolated', () => {
  const photo = catalog(ledger);
  const rows = all.filter(f => f.properties.foodId === 'pane-carasau');
  assert.equal(rows.length, 4);
  const original = 'world-pane-carasau';
  const locals = ['bitti', 'dorgali', 'nuoro'].map(town => props('pane-carasau-' + town));
  const shuffled = [rows[1], rows[3], rows[0], rows[2]];
  for (const group of [rows, [...rows].reverse(), shuffled]) {
    const base = foodLanding(group, 'pane-carasau');
    assert.equal(base.id, original);
    assert.ok(photo(base.properties));
    assert.equal(foodLanding(group.filter(f => f.id !== original), 'pane-carasau'), undefined);
    for (const p of locals) {
      assert.equal(foodLanding(group, p.id).properties, p);
      assert.equal(foodLanding(group, p.foodId).id, original);
      assert.equal(photo(p), undefined);
      assert.equal(p.regional.canonicalName, 'Pane carasau');
      assert.equal(p.regional.canonicalLanguage, 'it');
      assert.equal(p.regional.language, 'sc');
      assert.equal(p.regional.associationOnly, true);
      assert.equal(p.category, 'Flatbread');
    }
  }
  const [bitti, dorgali, nuoro] = locals;
  const ozieri = props('it-spianata-ozieri-ozieri');
  for (const [p, alias] of [[ozieri, 'pane fine'], [bitti, 'pane carasatu'], [dorgali, 'pane carasadu']]) {
    assert.deepEqual(search(alias), [p.id]);
    assert.deepEqual(p.regional.scopedAliases, [{alias, language: 'sc', scope: p.city}]);
  }
  assert.deepEqual(nuoro.regional.aliases, []);
  assert.match(nuoro.note, /bonfires/);
  const romagna = props('it-spianata-romagnola-romagna');
  assert.notEqual(ozieri.foodId, romagna.foodId);
  assert.deepEqual(search('Spianata Romagna'), [romagna.id]);
  assert.equal(ozieri.category, 'Flatbread');
  assert.match(ozieri.note, /historical/);
  assert.deepEqual(ozieri.regional.citations.map(c => c.revision ?? c.updated), ['147828595', '191304', '2026-10-07']);
  assert.deepEqual(dorgali.regional.citations.map(c => c.revision), ['152159551', '181415', '153495824']);
  assert.deepEqual(bitti.regional.citations.map(c => c.revision), ['153456213', '153495824']);
  assert.equal(nuoro.regional.citations[0].revision, '153423089');
  const cuglieri = props('it-pane-de-santu-tilippu-cuglieri');
  assert.equal(cuglieri.category, 'Bread');
  assert.equal(cuglieri.regional.citations[0].revision, '151173899');
  for (const p of [ozieri, cuglieri, ...locals]) {
    assert.equal(p.regional.region, 'Sardegna');
    assert.equal(p.precision, 'locality');
    assert.equal(p.entry, 'variety');
    assert.deepEqual(search(displayName(p) + ' ' + p.city), [p.id]);
  }
});

test('Sicilian accounts retain their own evidence and landings in any order', () => {
  const rows = load('-sicilia.json');
  assert.equal(new Set(rows.map(r => r.foodId)).size, 19);
  assert.equal(rows.flatMap(r => r.evidence.citations).length, 37);
  assert.equal(rows.flatMap(r => r.evidence.aliases).length, 9);
  assert.equal(rows.filter(r => r.evidence.precision === 'region').length, 3);
  assert.equal(search('Buccheri').length, 5);
  const shuffled = [...all.filter((_, i) => i % 2), ...all.filter((_, i) => !(i % 2))];
  for (const group of [all, [...all].reverse(), shuffled]) {
    for (const {recordId, foodId, evidence} of rows) {
      assert.equal(evidence.kind, 'variety');
      assert.equal(evidence.associationOnly, false);
      assert.equal(foodLanding(group, foodId).id, recordId);
      assert.equal(foodLanding(group, recordId).id, recordId);
      assert.ok(search(evidence.name + ' ' + evidence.scope).includes(recordId));
    }
    assert.equal(foodLanding(group, 'pane-carasau').id, 'world-pane-carasau');
    assert.equal(foodLanding(group, 'focaccia').id, 'focaccia-ita');
    assert.equal(foodLanding(group, 'it-focaccia-messinese').properties.parentId, 'focaccia');
    assert.equal(foodLanding(group, 'focaccia').id, 'focaccia-ita');
  }
  const old = props('it-canigghiottu-buccheri').regional;
  assert.equal(old.historical, true);
  assert.equal(old.currentMakerEligible, false);
  assert.equal(old.citations[2].language, 'scn');
  assert.ok(old.citations[2].roles.includes('town only'));
  assert.deepEqual(props('it-rianata-trapani').regional.citations.map(c => c.license),
    ['CC BY 4.0', 'CC BY-SA 4.0', 'CC BY-SA 4.0']);
});

test('the Lentini name stays local within a two-town bread account', () => {
  const p = props('it-pane-di-lentini');
  assert.deepEqual(search('u pani ri Lintini'), [p.id]);
  assert.deepEqual(search('u pani ri Lintini Lentini'), [p.id]);
  assert.deepEqual(search('u pani ri Lintini Carlentini'), []);
  assert.deepEqual(search('Lintini Carlentini'), []);
  assert.ok(search('Pane di Lentini Carlentini').includes(p.id));
  const [article] = p.regional.citations.filter(c => c.roles.includes('local names'));
  assert.equal(article.revision, '153899370');
  assert.deepEqual(p.regional.scopedAliases, [{alias:'u pani ri Lintini', language:'scn', scope:'Lentini'}]);
});

test('Calabrian names retain distinct bread senses and Catanzaro defaults in any order', () => {
  const places = ['Calabria', 'provincia di Vibo Valentia', 'Badolato, Caulonia e Roccella Jonica'];
  const rows = load('-western.json').filter(r => places.includes(r.evidence.region));
  assert.equal(rows.length, 16);
  assert.equal(new Set(rows.map(r => r.foodId)).size, 13);
  const sources = rows.flatMap(r => r.evidence.citations);
  assert.equal(sources.length, 31);
  assert.equal(new Set(sources.map(c => c.revision)).size, 15);
  assert.ok(sources.every(c => c.credit === c.title + ' — it.wikipedia.org contributors' && c.license === 'CC BY-SA 4.0'));
  const shuffled = [...all.filter((_, i) => i % 2), ...all.filter((_, i) => !(i % 2))];
  for (const [food, towns, category, name] of [
    ['it-cuzzupa-calabria', ['catanzaro', 'mammola'], 'Ceremonial', 'Cuzzupa'],
    ['it-pitta-calabria', ['catanzaro', 'san-giovanni-in-fiore', 'albidona'], 'Flatbread', 'Pitta'],
  ]) {
    const records = towns.map(t => props(food + '-' + t));
    for (const group of [all, [...all].reverse(), shuffled]) {
      assert.equal(foodLanding(group.filter(f => f.id !== records[0].id), food), undefined);
      for (const p of records) {
        assert.deepEqual([p.foodId, p.category, p.foodName, p.regional.canonicalLanguage], [food, category, name, 'it']);
        assert.equal(foodLanding(group, p.id).properties, p);
        assert.equal(foodLanding(group, food).properties, records[0]);
      }
    }
  }
  assert.deepEqual(search('Cuzzupe'), [props('it-cuzzupa-calabria-catanzaro').id]);
  assert.deepEqual(search('Sguta'), [props('it-cuzzupa-calabria-mammola').id]);
  assert.deepEqual(search('Nguta'), []);
  assert.deepEqual(search('Pitta provafuòrnë'), [props('it-pitta-calabria-albidona').id]);
  assert.equal(search('Pitta').length, 6);
  const vibo = props('it-pitta-vibo-valentia');
  assert.deepEqual(search('jettata'), [vibo.id]);
  assert.deepEqual([vibo.foodId, vibo.category, vibo.precision], ['it-pitta-vibo-valentia', 'Bread', 'region']);
  assert.equal(search('Pane casereccio').length, 2);
  assert.deepEqual(search('pan casalen'), [props('it-pane-casereccio-alta-val-stirone-alta-val-stirone-parma').id]);
  assert.deepEqual(search('Pane casereccio San Giovanni'), [props('it-pane-casereccio-san-giovanni-in-fiore').id]);
  assert.match(props('it-nghiuse-albidona').note, /Easter/);
  assert.doesNotMatch(props('it-cullura-san-giovanni-in-fiore').note, /Easter/);
});
