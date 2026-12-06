import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sweep, applyImport, undoImport, rowsFromFile, templateRows, toCsv, cleanCell, parseCoord, mapHeaders } from '../src/practice/importer.js';
import { blankPractice, migratePractice, COLUMNS, membersOf, provinceCode } from '../src/practice/model.js';
import { readXlsx } from '../src/core/xlsxRead.js';
import { xlsx } from '../src/core/office.js';
import { tamarackPractice } from '../src/platform/clients/tamarackPractice.js';
import en from '../src/i18n/en/practice.js';
import fr from '../src/i18n/fr/practice.js';

const base = () => {
  const doc = blankPractice();
  doc.networks.climate = { id: 'climate', name: 'Climate Transitions' };
  doc.cops['cop-adaptation'] = { id: 'cop-adaptation', name: 'Municipal Adaptation CoP', networkId: 'climate', supports: [], gatherings: [], stewards: [] };
  return migratePractice(doc);
};
const csv = (text) => rowsFromFile('m.csv', new TextEncoder().encode(text));

test('importer: headers match in English, French or by alias, and unknown columns are named', () => {
  const { columns, unknown } = mapHeaders(['Nom de l’organisme', 'Municipalité', 'Prov.', 'N4C', 'Favourite colour'], { name: ['Organisation'] });
  assert.equal(columns.name, 0);
  assert.equal(columns.town, 1);
  assert.equal(columns.province, 2);
  assert.equal(columns.networks, 3);
  assert.deepEqual(unknown, ['Favourite colour']);
});

test('importer: cells are made safe (formulas, markup, hidden characters, garbled accents)', () => {
  assert.deepEqual(cleanCell('=HYPERLINK("x")').did, ['formula']);
  assert.equal(cleanCell('<b>Bold</b> text').value, 'Bold text');
  assert.equal(cleanCell('Ville de QuÃ©bec').value, 'Ville de Québec');
  assert.equal(cleanCell('a\u0007b​c').value, 'abc');
  assert.equal(cleanCell('x'.repeat(50), 10).value.length, 10);
});

test('importer: coordinates in decimals, comma decimals and degrees', () => {
  assert.equal(parseCoord('44.65'), 44.65);
  assert.equal(parseCoord('-63,57'), -63.57);
  assert.ok(Math.abs(parseCoord('46° 48′ N') - 46.8) < 0.001);
  assert.ok(Math.abs(parseCoord('71° 12′ W') + 71.2) < 0.001);
  assert.equal(provinceCode('Nouvelle-Écosse'), 'NS');
});

test('importer: the sweep tidies messy rows, flags what it cannot fix and leaves out the unsafe', async () => {
  const rows = await csv([
    'Organisation,Town,Province,Latitude,Longitude,Networks,Communities of practice,Member since,Website,Connections',
    'Ecology Action Centre,Halifax,Nova Scotia,44.65,63.57,Climate Transitions,municipal adaptation cop,2023,ecologyaction.ca,fund: Atlantic Shoreline Fund',
    '=Bad Org,Moncton,NB,-64.78,46.09,,,20233,javascript:alert(1),friend: Bob',
    'Ville de Québec,Québec,QC,,,Wealth Building,Wealth circle,2024,,',
    'Ecology Action Centre,Halifax,NS,,,,,,,',
    ',Nowhere,ZZ,0,0,,,,,',
  ].join('\n'));
  const s = sweep(rows, base(), { year: 2026 });
  const [eac, bad, quebec, dup, none] = s.rows;
  assert.equal(eac.action, 'add');
  assert.equal(eac.data.lng, -63.57, 'lost minus sign put back');
  assert.equal(eac.data.url, 'https://ecologyaction.ca');
  assert.deepEqual(eac.data.cops, ['cop-adaptation'], 'CoP matched however it is spelled');
  assert.deepEqual(eac.data.links, [{ kind: 'fund', name: 'Atlantic Shoreline Fund' }]);
  assert.equal(bad.data.name, 'Bad Org');
  assert.deepEqual([bad.data.lat, bad.data.lng], [46.09, -64.78], 'swapped');
  assert.equal(bad.data.since, null, '20233 is not a year');
  assert.equal(bad.data.url, '', 'javascript: links never get through');
  for (const code of ['formula', 'swapped', 'badYear', 'unsafeUrl', 'badLink']) assert.ok(bad.issues.some((x) => x.code === code), code);
  assert.equal(quebec.data.lat, null);
  assert.ok(quebec.issues.some((x) => x.code === 'noSpot'), 'a town with no member there yet has no spot');
  assert.deepEqual(s.newNetworks.map((n) => n.name), ['Wealth Building']);
  assert.deepEqual(s.newCops.map((c) => c.name), ['Wealth circle']);
  assert.equal(dup.action, 'skip');
  assert.equal(none.action, 'skip');
  assert.ok(none.issues.some((x) => x.code === 'noName' && x.level === 'error'));
  assert.equal(s.summary.add, 3);
  assert.equal(s.summary.skip, 2);
});

test('importer: apply adds and updates without blanking, and undo puts everything back', async () => {
  let doc = base();
  doc.members.m1 = { id: 'm1', name: 'Ecology Action Centre', town: 'Halifax', province: 'NS', lat: 44.6, lng: -63.5, about: 'Kept', networks: ['climate'], cops: [], tags: [], links: [], url: '' };
  doc = migratePractice(doc);
  const rows = await csv('Organisation,Town,Description,Communities of practice\nEcology Action Centre,Halifax,,Municipal Adaptation CoP\nNew Org,Truro,New,Brand new circle\n');
  const s = sweep(rows, doc);
  assert.equal(s.rows[0].action, 'update');
  const after = applyImport(doc, s, { file: 'm.csv', by: 'Test', at: '2026-12-06T12:00:00Z' });
  assert.equal(after.members.m1.about, 'Kept', 'a blank cell never wipes what is there');
  assert.deepEqual(after.members.m1.cops, ['cop-adaptation']);
  assert.equal(Object.keys(after.members).length, 2);
  assert.equal(Object.keys(after.cops).length, 2);
  assert.equal(after.imports.length, 1);
  const undone = undoImport(after, after.imports[0].id);
  assert.equal(Object.keys(undone.members).length, 1);
  assert.deepEqual(undone.members.m1.cops, []);
  assert.equal(Object.keys(undone.cops).length, 1, 'the CoP the import made goes too');
  assert.equal(undone.imports.length, 0);
});

test('importer: the template round-trips through Excel and CSV', async () => {
  const rows = templateRows((id) => en[`practice.col.${id}.label`]);
  assert.equal(rows[0].length, COLUMNS.length);
  const book = await xlsx([{ name: 'Members', rows }]);
  const back = await readXlsx(book instanceof Uint8Array ? book : new Uint8Array(await book.arrayBuffer()));
  assert.deepEqual(back[0], rows[0]);
  const s = sweep(back, base());
  assert.equal(s.missingColumns.length, 0);
  assert.equal(s.summary.add, rows.length - 1);
  const fromCsv = await csv(toCsv(rows));
  assert.deepEqual(fromCsv[1], rows[1].map(String));
  // A French header row works in an English page too.
  const frRows = templateRows((id) => fr[`practice.col.${id}.label`]);
  assert.equal(sweep(frRows, base(), { labels: Object.fromEntries(COLUMNS.map((c) => [c.id, [fr[`practice.col.${c.id}.label`]]])) }).missingColumns.length, 0);
});

test('practice: the Tamarack example has CoPs in Climate Transitions and Wealth Building, members in them and kits', () => {
  const doc = migratePractice(tamarackPractice());
  assert.ok(Object.keys(doc.members).length >= 30);
  const nets = Object.values(doc.networks).map((n) => n.name);
  assert.ok(nets.some((n) => /Climate/.test(n)) && nets.some((n) => /Wealth/.test(n)));
  for (const c of Object.values(doc.cops)) assert.ok(c.example || c.source, `${c.name} is marked Example or says where it comes from`);
  assert.ok(Object.values(doc.cops).every((c) => membersOf(doc, c.id).length > 0), 'every CoP has members');
  assert.ok(Object.keys(doc.kits).length >= 3);
  for (const m of Object.values(doc.members)) for (const c of m.cops) assert.ok(doc.cops[c], `${m.name} → ${c}`);
});

test('practice: English and French catalogues have the same keys', () => {
  assert.deepEqual(Object.keys(fr).sort(), Object.keys(en).sort());
});

test('graph fit: Collaborate facts land on the map actors of the same name, and add only what no map holds', async () => {
  const { tamarackDocs, TAMARACK_MAP_ID } = await import('../src/platform/clients/tamarack.js');
  const { mapDocName } = await import('../src/platform/maps.js');
  const { buildFacts } = await import('../src/rhizome/facts.js');
  await import('../src/rhizome/adapters.js');
  const { networkOf } = await import('../src/place/network.js');
  const d = tamarackDocs();
  const docs = { org: d.org, maps: d.maps, mapContents: { [TAMARACK_MAP_ID]: d[mapDocName(TAMARACK_MAP_ID)] }, place: d.place, practice: d.practice };
  const without = buildFacts(docs, { plugins: new Set(['mapper', 'place']) });
  const facts = buildFacts(docs, { plugins: new Set(['mapper', 'place', 'practice']) });
  const fresh = Object.values(facts.entities).filter((e) => e.source === 'practice');
  assert.ok(!fresh.some((e) => e.type === 'actor'), 'every Tamarack member is already a map actor');
  assert.ok(facts.relations.some((r) => r.source === 'practice' && r.rel === 'member of'));
  const a = networkOf(without, d.place);
  const b = networkOf(facts, d.place);
  assert.equal(b.orgs.size, a.orgs.size, 'no org counted twice');
  assert.ok(b.groups.size >= a.groups.size);
  // A member no map holds becomes its own org entity, with its spot.
  const p = migratePractice(d.practice);
  p.members.zz = { id: 'zz', name: 'Brand New Org', town: 'Truro', province: 'NS', lat: 45.36, lng: -63.28, networks: [], cops: ['cop-adaptation'], tags: [], links: [{ kind: 'fund', name: 'A New Fund' }] };
  const f2 = buildFacts({ ...docs, practice: p }, { plugins: new Set(['mapper', 'place', 'practice']) });
  assert.equal(f2.entities['member:zz'].type, 'actor');
  assert.equal(f2.entities['member:zz'].attrs.geo.lat, 45.36);
  assert.ok(f2.relations.some((r) => r.from === 'member:zz' && r.rel === 'funded by'));
  assert.ok(f2.relations.some((r) => r.from === 'member:zz' && r.rel === 'member of'));
});

test('Dashi National: cards carry names only, group by hub with independents last, and bridges cross groups', async () => {
  const { buildCard, groupByHub, bridgesOf, searchCards } = await import('../src/platform/national.js');
  const practice = migratePractice(tamarackPractice());
  const card = buildCard({ name: 'Tamarack Institute (Example)', slug: 'tamarack' }, { description: 'Hub', contact: { address: 'Waterloo, ON', website: 'https://example.org' }, tags: ['climate', 'Example'], staff: { a: { name: 'Secret' } } }, practice);
  assert.equal(card.example, true);
  assert.deepEqual(card.tags, ['climate'], 'the Example tag stays home');
  assert.ok(card.cops.length > 5 && card.networks.length === 5);
  assert.ok(!JSON.stringify(card).includes('Secret'), 'no people');
  assert.ok(!JSON.stringify(card).includes(Object.values(practice.members)[0].name), 'no members');
  const off = buildCard({ name: 'X', slug: 'x' }, { description: 'Hidden', tags: ['a'] }, practice, { about: false, tags: false, practice: false });
  assert.deepEqual([off.about, off.tags, off.cops], [undefined, [], []]);
  const cards = [
    { orgId: 'h', card: { name: 'Hub', tags: [], networks: [], cops: [] } },
    { orgId: 'm', card: { name: 'Member', tags: ['coastal'], networks: [], cops: ['Adaptation'] } },
    { orgId: 's', card: { name: 'Solo', where: 'Truro', tags: ['Coastal'], networks: [], cops: [] } },
  ];
  const groups = groupByHub(cards, { m: 'h' }, (id) => ({ h: 'Hub' })[id]);
  assert.deepEqual(groups.map((g) => g.hubId), ['h', null]);
  assert.deepEqual(groups[0].cards.map((c) => c.orgId), ['h', 'm'], 'the hub leads its group');
  assert.deepEqual(bridgesOf(cards, { m: 'h' }), [{ a: 'm', b: 's', shared: ['coastal'] }]);
  assert.deepEqual(searchCards(cards, 'truro').map((c) => c.orgId), ['s']);
});
