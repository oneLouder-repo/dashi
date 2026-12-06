/**
 * Tamarack national network (d, 2026-12-05): the sample for a Tamarack
 * Institute pitch. Marked Example throughout.
 *
 *   tamarack            Tamarack Institute (Example): the hub account (Network plan)
 *   tam-<member>        member orgs, each a light account linked to the hub
 *
 * Every member org is one pin on the national Place map and one actor on
 * Tamarack's ecosystem map, drawn on the "macro at the centre" lens:
 * Tamarack at the centre (Macro), the five networks for change and their
 * communities of practice (CoPs) on the Macro / Meso border, and the member
 * orgs on the Meso / Micro border. Each org is in one or more CoPs.
 *
 * What is real and what is made up:
 *   - The five networks and the named CoPs are from Tamarack's public pages
 *     (checked 2026-12-05; sources on each entry below).
 *   - Climate Transitions members are named on Tamarack's cohort pages
 *     (2022, 2023, 2024), so those orgs, places and years are real.
 *   - Youth Futures places are named publicly, their lead orgs are not:
 *     those orgs are named after their place and marked Example.
 *   - Ending Poverty names three members in case studies; the rest, and all
 *     of Building Belonging and Wealth Building, are Example.
 *   - Every link by fund, project or person is made up for the pitch and
 *     tagged Example. People are roles, never real names.
 */
import { tamarackPractice } from './tamarackPractice.js';
import { migrateOrg } from '../org.js';
import { migratePlace } from '../../place/model.js';
import { CANADA_MAP } from '../../place/basemaps.js';
import { createMap, ops, applyOp } from '../../core/ops.js';
import { mapEntry, mapDocName } from '../maps.js';
import { spreadNotes } from './actuaFigjam.js';
import { migratePages } from '../pages.js';

export const TAMARACK_MAP_ID = 'map-tamarack-national';
const SRC = {
  site: 'https://www.tamarackcommunity.ca/communitiesendingpoverty',
  belonging: 'https://www.tamarackcommunity.ca/communities-building-belonging',
  cct: 'https://www.tamarackcommunity.ca/communityclimatetransitions',
  cct22: 'https://www.tamarackcommunity.ca/articles/19-trailblazing-communities-using-collective-impact-to-advance-an-equitable-climate-transition',
  cct23: 'https://www.tamarackcommunity.ca/articles/community-climate-transitions-welcomes-30-communities-to-the-network',
  cct24: 'https://www.tamarackcommunity.ca/articles/tamarack-welcomes-23-communities-to-the-community-climate-transitions-network',
  cbyf: 'https://www.tamarackcommunity.ca/communitiesbuildingyouthfutures',
  cbyf25: 'https://www.tamarackcommunity.ca/articles/the-cbyf-journey-celebrating-impact-and-looking-ahead',
  hamilton: 'https://www.tamarackcommunity.ca/case-studies/the-hamilton-roundtable-for-poverty-reduction-two-decades-of-systems-change-collaborative-leadership-and-national-impact',
  calgary: 'https://www.tamarackcommunity.ca/case-studies/20-years-of-impact-in-hamilton-and-calgary',
  tricities: 'https://www.tamarackcommunity.ca/case-studies/co-discovering-belonging',
};

/** The five networks for change (Tamarack's site lists five; d's brief said four, asked in the plan). */
export const TAMARACK_NETWORKS = [
  { id: 'poverty', name: 'Ending Poverty', colour: 'orange', about: 'Communities Ending Poverty: 90+ local roundtables reaching 400+ municipalities.', source: SRC.site },
  { id: 'climate', name: 'Climate Transitions', colour: 'teal', about: 'Community Climate Transitions: communities using collective impact for an equitable climate transition.', source: SRC.cct },
  { id: 'youth', name: 'Youth Futures', colour: 'violet', about: 'Communities Building Youth Futures: youth-led community change, 20 communities in the first cohort.', source: SRC.cbyf },
  { id: 'belonging', name: 'Building Belonging', colour: 'green', about: 'Communities Building Belonging: neighbourhoods, belonging and community safety.', source: SRC.belonging },
  { id: 'wealth', name: 'Wealth Building', colour: 'amber', about: 'Community Wealth Building: the newest network for change.', source: SRC.site },
];

/** Communities of practice, each inside one network. `example` = not named on Tamarack's pages. */
export const TAMARACK_COPS = [
  { id: 'cop-bc-poverty', net: 'poverty', name: 'BC Poverty Reduction CoP', source: SRC.site },
  { id: 'cop-anti-racism', net: 'poverty', name: 'Anti-Racism CoP', source: SRC.site },
  { id: 'cop-mid-ontario', net: 'poverty', name: 'Mid-Ontario Rural CoP', source: SRC.site },
  { id: 'cop-ontario-climate', net: 'climate', name: 'Ontario Climate CoP', source: SRC.cct },
  { id: 'cop-adaptation', net: 'climate', name: 'Municipal Adaptation CoP', source: SRC.cct },
  { id: 'cop-climatic', net: 'climate', name: 'Cohorte ClimatIC', source: SRC.cct23 },
  { id: 'cop-pathways', net: 'youth', name: 'Pathways for Youth Employment', source: SRC.cbyf25 },
  { id: 'cop-youth-led', net: 'youth', name: 'Youth-led change circle', example: true },
  { id: 'cop-neighbourhood', net: 'belonging', name: 'Neighbourhood Learning Community', source: SRC.belonging },
  { id: 'cop-emergency', net: 'belonging', name: 'Community’s Role in Emergency Preparedness', source: SRC.belonging },
  { id: 'cop-wealth-circle', net: 'wealth', name: 'Community wealth building circle', example: true },
];
const copById = Object.fromEntries(TAMARACK_COPS.map((c) => [c.id, c]));
const netById = Object.fromEntries(TAMARACK_NETWORKS.map((n) => [n.id, n]));

/**
 * Member orgs: [slug, name, place, province, lat, lng, cops, year, source | null].
 * A null source means the org (or its name) is an Example.
 * @type {[string, string, string, string, number, number, string[], number, string | null][]}
 */
const MEMBERS = [
  // Climate Transitions: named on Tamarack's cohort pages.
  ['new-glasgow', 'Town of New Glasgow', 'New Glasgow', 'NS', 45.59, -62.65, ['cop-adaptation'], 2024, SRC.cct24],
  ['eac', 'Ecology Action Centre', 'Halifax', 'NS', 44.65, -63.57, ['cop-adaptation', 'cop-wealth-circle'], 2023, SRC.cct23],
  ['fredericton-hub', 'Fredericton Community Climate Hub', 'Fredericton', 'NB', 45.96, -66.64, ['cop-adaptation'], 2024, SRC.cct24],
  ['caraquet', 'Ville de Caraquet', 'Caraquet', 'NB', 47.79, -64.94, ['cop-climatic'], 2023, SRC.cct23],
  ['climat-montreal', 'Partenariat Climat Montréal', 'Montréal', 'QC', 45.5, -73.57, ['cop-climatic'], 2022, SRC.cct22],
  ['gatineau', 'Ville de Gatineau', 'Gatineau', 'QC', 45.48, -75.7, ['cop-climatic', 'cop-adaptation'], 2023, SRC.cct23],
  ['climate-london', 'Climate Action London', 'London', 'ON', 42.98, -81.25, ['cop-ontario-climate'], 2022, SRC.cct22],
  ['nw-climate', 'Northwest Climate Collaborative', 'Thunder Bay', 'ON', 48.38, -89.25, ['cop-ontario-climate'], 2024, SRC.cct24],
  ['mb-eco', 'Manitoba Eco-Network', 'Winnipeg', 'MB', 49.9, -97.14, ['cop-adaptation'], 2024, SRC.cct24],
  ['regina', 'City of Regina', 'Regina', 'SK', 50.45, -104.61, ['cop-adaptation'], 2023, SRC.cct23],
  ['env-lethbridge', 'Environment Lethbridge', 'Lethbridge', 'AB', 49.69, -112.84, ['cop-adaptation'], 2024, SRC.cct24],
  ['canmore', 'Town of Canmore', 'Canmore', 'AB', 51.09, -115.36, ['cop-adaptation'], 2022, SRC.cct22],
  ['clayoquot', 'Clayoquot Biosphere Trust', 'Tofino', 'BC', 49.15, -125.9, ['cop-adaptation', 'cop-youth-led'], 2024, SRC.cct24],
  ['salt-spring', 'Transition Salt Spring', 'Salt Spring Island', 'BC', 48.85, -123.5, ['cop-adaptation'], 2022, SRC.cct22],
  // Youth Futures: places are public, lead orgs are not.
  ['yf-yellowknife', 'Yellowknife Youth Futures Table', 'Yellowknife', 'NT', 62.45, -114.37, ['cop-pathways'], 2025, null],
  ['yf-whitehorse', 'Yukon Youth Futures Table', 'Whitehorse', 'YT', 60.72, -135.06, ['cop-pathways', 'cop-youth-led'], 2025, null],
  ['yf-grande-prairie', 'Grande Prairie Youth Futures Table', 'Grande Prairie', 'AB', 55.17, -118.8, ['cop-pathways', 'cop-bc-poverty'], 2025, null],
  ['yf-sudbury', 'Sudbury Youth Futures Table', 'Sudbury', 'ON', 46.49, -80.99, ['cop-pathways', 'cop-mid-ontario'], 2025, null],
  ['yf-chatham-kent', 'Chatham-Kent Youth Futures Table', 'Chatham', 'ON', 42.4, -82.19, ['cop-pathways'], 2025, null],
  ['yf-moncton', 'Moncton Youth Futures Table', 'Moncton', 'NB', 46.09, -64.78, ['cop-pathways', 'cop-anti-racism'], 2025, null],
  ['yf-portage', 'Portage la Prairie Youth Futures Table', 'Portage la Prairie', 'MB', 49.97, -98.29, ['cop-youth-led'], 2020, null],
  ['yf-prince-albert', 'Prince Albert Youth Futures Table', 'Prince Albert', 'SK', 53.2, -105.75, ['cop-youth-led'], 2020, null],
  ['yf-corner-brook', 'Corner Brook Youth Futures Table', 'Corner Brook', 'NL', 48.95, -57.95, ['cop-youth-led'], 2020, null],
  ['yf-digby', 'Digby Youth Futures Table', 'Digby', 'NS', 44.62, -65.76, ['cop-youth-led'], 2020, null],
  ['yf-alberni', 'Alberni-Clayoquot Youth Futures Table', 'Port Alberni', 'BC', 49.23, -124.8, ['cop-youth-led', 'cop-bc-poverty'], 2020, null],
  // Ending Poverty: three named in Tamarack case studies, the rest Example.
  ['hamilton-roundtable', 'Hamilton Roundtable for Poverty Reduction', 'Hamilton', 'ON', 43.26, -79.87, ['cop-mid-ontario', 'cop-anti-racism'], 2002, SRC.hamilton],
  ['vibrant-calgary', 'Vibrant Communities Calgary', 'Calgary', 'AB', 51.05, -114.07, ['cop-anti-racism'], 2002, SRC.calgary],
  ['winnipeg-prc', 'Winnipeg Poverty Reduction Council', 'Winnipeg', 'MB', 49.89, -97.13, ['cop-anti-racism', 'cop-wealth-circle'], 2009, SRC.site],
  ['ep-saint-john', 'Saint John Poverty Roundtable', 'Saint John', 'NB', 45.27, -66.06, ['cop-anti-racism'], 2010, null],
  ['ep-charlottetown', 'Charlottetown Poverty Roundtable', 'Charlottetown', 'PE', 46.24, -63.13, ['cop-anti-racism'], 2016, null],
  ['ep-st-johns', 'St. John’s Poverty Roundtable', 'St. John’s', 'NL', 47.56, -52.71, ['cop-anti-racism', 'cop-wealth-circle'], 2015, null],
  ['ep-kamloops', 'Kamloops Poverty Roundtable', 'Kamloops', 'BC', 50.67, -120.33, ['cop-bc-poverty'], 2018, null],
  ['ep-peterborough', 'Peterborough Poverty Roundtable', 'Peterborough', 'ON', 44.3, -78.32, ['cop-mid-ontario'], 2017, null],
  ['ep-iqaluit', 'Iqaluit Poverty Roundtable', 'Iqaluit', 'NU', 63.75, -68.52, ['cop-youth-led', 'cop-anti-racism'], 2021, null],
  // Building Belonging and Wealth Building.
  ['tri-cities', 'Tri-Cities Intergenerational Belonging Project', 'Coquitlam', 'BC', 49.28, -122.79, ['cop-neighbourhood'], 2021, SRC.tricities],
  ['bb-sherbrooke', 'Sherbrooke Neighbourhood Table', 'Sherbrooke', 'QC', 45.4, -71.89, ['cop-neighbourhood', 'cop-emergency'], 2022, null],
  ['bb-edmonton', 'Edmonton Neighbourhood Belonging Table', 'Edmonton', 'AB', 53.55, -113.49, ['cop-neighbourhood', 'cop-emergency'], 2022, null],
  ['bb-kitchener', 'Waterloo Region Belonging Table', 'Kitchener', 'ON', 43.45, -80.49, ['cop-emergency', 'cop-neighbourhood'], 2023, null],
  ['wb-saskatoon', 'Saskatoon Community Wealth Table', 'Saskatoon', 'SK', 52.13, -106.67, ['cop-wealth-circle'], 2025, null],
  ['wb-victoria', 'Victoria Community Wealth Table', 'Victoria', 'BC', 48.43, -123.37, ['cop-wealth-circle', 'cop-neighbourhood'], 2025, null],
];

/** Example funds: who funds whom. Made up, except the youth employment funder named on the CBYF page. */
export const TAMARACK_FUNDS = [
  { id: 'fund-ssl', name: 'Government of Canada, Support for Student Learning Program', example: false, source: SRC.cbyf25,
    to: ['yf-yellowknife', 'yf-whitehorse', 'yf-grande-prairie', 'yf-sudbury', 'yf-chatham-kent', 'yf-moncton'] },
  { id: 'fund-atlantic', name: 'Atlantic Shoreline Fund (Example)', example: true, to: ['new-glasgow', 'eac', 'fredericton-hub', 'ep-charlottetown', 'yf-digby'] },
  { id: 'fund-prairie', name: 'Prairie Commons Foundation (Example)', example: true, to: ['mb-eco', 'winnipeg-prc', 'regina', 'wb-saskatoon', 'yf-portage'] },
  { id: 'fund-north', name: 'Northern Lights Community Fund (Example)', example: true, to: ['yf-yellowknife', 'ep-iqaluit', 'nw-climate'] },
  { id: 'fund-belonging', name: 'Neighbours First Foundation (Example)', example: true, to: ['tri-cities', 'bb-sherbrooke', 'bb-edmonton', 'bb-kitchener'] },
];

/** Example ties between orgs: [a, b, kind, label]. kind: project | person. */
export const TAMARACK_TIES = [
  ['climate-london', 'hamilton-roundtable', 'project', 'Shared project: heat and housing in Ontario cities (Example)'],
  ['eac', 'ep-st-johns', 'project', 'Shared project: Atlantic energy poverty study (Example)'],
  ['mb-eco', 'winnipeg-prc', 'project', 'Shared project: warm homes, low bills (Example)'],
  ['clayoquot', 'yf-alberni', 'project', 'Shared project: youth climate stewards (Example)'],
  ['caraquet', 'yf-moncton', 'project', 'Shared project: bilingual youth climate summit (Example)'],
  ['env-lethbridge', 'vibrant-calgary', 'person', 'Shared person: a board member sits on both (Example)'],
  ['bb-kitchener', 'climate-london', 'person', 'Shared person: a staff member moved between them (Example)'],
  ['tri-cities', 'ep-kamloops', 'person', 'Shared person: a facilitator works with both (Example)'],
  ['wb-victoria', 'salt-spring', 'project', 'Shared project: local food procurement (Example)'],
  ['gatineau', 'bb-sherbrooke', 'person', 'Shared person: a city planner on both tables (Example)'],
];

// Read from tamarackcommunity.ca (2026-12-05): deep slate-blue header, buttons and
// text (#273f4f), maroon links (#973041), warm gold highlight (#f0b151), plum and
// soft greys behind cards. Body type there is Sora, headings a display face.
export const TAMARACK_COLOURS = {
  primary: '#273f4f', 'primary-content': '#ffffff',
  secondary: '#973041', 'secondary-content': '#ffffff',
  accent: '#f0b151', 'accent-content': '#273f4f',
  neutral: '#6a555b', 'neutral-content': '#ffffff',
  'base-100': '#ffffff', 'base-200': '#f5f5f5', 'base-300': '#eeeeee', 'base-content': '#273f4f',
};

/** Member entries, as objects. */
export const TAMARACK_MEMBERS = MEMBERS.map(([slug, name, place, prov, lat, lng, cops, year, source]) => ({
  id: `org-tam-${slug}`, slug: `tam-${slug}`, key: slug, name, place, prov, lat, lng, cops, year, source, example: !source,
  nets: [...new Set(cops.map((c) => copById[c].net))],
}));
const memberByKey = Object.fromEntries(TAMARACK_MEMBERS.map((m) => [m.key, m]));

export const about = (m) => `${m.name}, ${m.place}, ${m.prov}. In ${m.cops.map((c) => copById[c].name).join(' and ')} (${m.nets.map((n) => netById[n].name).join(', ')}) since ${m.year}. ${m.example ? 'Example: this org is made up for the Tamarack pitch, at a real place.' : 'Named on Tamarack’s public pages.'}`;

/* ---------------------------------------------------------------- the hub org */

/** The public network site (Web): the map, a page per network, and how to join. */
export const TAMARACK_SITE = {
  id: 'site-network', name: 'Networks for change', url: 'https://networks.example', visibility: 'public',
  shows: 'Every member org on one map, by network and community of practice (Example)',
  home: { kind: 'page', slug: 'home' },
  look: { template: 'harbour', masthead: { preset: 'canopy', image: null, height: 's', focus: 50 }, type: 'sans', header: 'over' },
};


export function tamarackOrg() {
  const org = migrateOrg({
    id: 'org-tamarack',
    name: 'Tamarack Institute (Example)',
    description: 'Example for a pitch: Tamarack’s networks for change on one national map. Five networks, their communities of practice, and member orgs across Canada, each org one pin.',
    mission: 'Communities across Canada learning together to end poverty, build belonging, build wealth, grow youth futures and make an equitable climate transition.',
    contact: { email: '', phone: '', website: 'https://www.tamarackcommunity.ca', address: 'Waterloo, ON' },
    theme: { palette: 'custom', base: 'light', shape: 'rounded', colors: TAMARACK_COLOURS },
    plugins: { place: true, mapper: true, rhizome: true, graph: true, hub: true, pages: true, practice: true, podcasts: false },
    staff: {
      'tam-lead': { id: 'tam-lead', name: 'Example Network Lead', title: 'Networks for change lead (Example)', roleId: 'admin', teamIds: ['t-tam'], interests: ['networks', 'communities of practice'] },
      'tam-learning': { id: 'tam-learning', name: 'Example Learning Lead', title: 'Learning and evaluation (Example)', roleId: 'lead', teamIds: ['t-tam'], interests: ['kitchen-table learning'] },
    },
    teams: { 't-tam': { id: 't-tam', name: 'Networks team', color: '#273f4f' } },
    sites: { [TAMARACK_SITE.id]: TAMARACK_SITE },
  });
  org.network = { share: { people: false, eco: false, mobilize: false, library: [] } };
  return org;
}

/* ---------------------------------------------------------------- the ecosystem map */

// Depths on the shared lens scale: 0–0.333 Macro (centre), 0.333–0.667 Meso, 0.667–1 Micro.
const DEPTH = { tamarack: 0, network: 0.29, cop: 0.38, orgIn: 0.63, orgOut: 0.71, fund: 0.88 };
const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Spread (−1…1, angle around the centre) for each network's sector, in the
 * order above, wide in proportion to the orgs placed in it.
 */
const firstNet = (m) => copById[m.cops[0]].net;
const WEIGHTS = TAMARACK_NETWORKS.map((n) => Math.max(2, TAMARACK_MEMBERS.filter((m) => firstNet(m) === n.id).length));
const sectorOf = (i) => {
  const total = WEIGHTS.reduce((a, b) => a + b, 0);
  const before = WEIGHTS.slice(0, i).reduce((a, b) => a + b, 0);
  return [-1 + (2 * before) / total, -1 + (2 * (before + WEIGHTS[i])) / total];
};

export const actorIdOf = (m) => `actor-tam-${m.key}`;

export function tamarackMap() {
  const map = { ...createMap({ name: TAMARACK_MAP_ENTRY.title, lensId: 'macro-meso-micro' }), id: TAMARACK_MAP_ID };
  const base = map.layers[0].id;
  map.layers[0].name = 'Networks and communities of practice';
  const layer = (id, name) => applyOp(map, ops.addLayer(/** @type {any} */ ({ id, name })));
  layer('layer-tam-members', 'Member orgs');
  layer('layer-tam-funds', 'Funds (mostly Example)');
  layer('layer-tam-ties', 'Shared projects and people (Example)');

  applyOp(map, ops.addActor({
    id: 'actor-tam-hub', label: 'Tamarack Institute', kind: 'agent', category: 'ally', place: { depth: DEPTH.tamarack, spread: 0 }, layerId: base,
    meta: { description: 'The hub: convenes the networks for change.', tags: ['hub', 'Example'], source: 'https://www.tamarackcommunity.ca' },
  }));
  TAMARACK_NETWORKS.forEach((n, i) => {
    const [a, b] = sectorOf(i);
    applyOp(map, ops.addActor({
      id: `actor-tam-net-${n.id}`, label: n.name, category: 'ally', place: { depth: DEPTH.network, spread: r3((a + b) / 2) }, w: 150, h: 84, layerId: base,
      meta: { description: n.about, tags: ['network for change', n.name], colour: n.colour, source: n.source, network: n.id },
    }));
    applyOp(map, ops.addConnector({ id: `conn-tam-net-${n.id}`, from: { actorId: `actor-tam-net-${n.id}` }, to: { actorId: 'actor-tam-hub' }, type: 'relationship', label: 'convened by', strength: 4, layerId: base }));
    const cops = TAMARACK_COPS.filter((c) => c.net === n.id);
    cops.forEach((c, j) => {
      applyOp(map, ops.addActor({
        id: `actor-tam-${c.id}`, label: c.example ? `${c.name} (Example)` : c.name, category: 'community',
        place: { depth: DEPTH.cop, spread: r3(a + ((j + 0.5) / cops.length) * (b - a)) }, w: 150, h: 84, layerId: base,
        meta: { description: `A community of practice in ${n.name}.${c.example ? ' Example: not named on Tamarack’s pages.' : ''}`, tags: ['community of practice', n.name, ...(c.example ? ['Example'] : [])], source: c.source ?? null, network: n.id, cop: c.id },
      }));
      applyOp(map, ops.addConnector({ id: `conn-tam-${c.id}`, from: { actorId: `actor-tam-${c.id}` }, to: { actorId: `actor-tam-net-${n.id}` }, type: 'relationship', label: 'part of', strength: 3, layerId: base }));
    });
  });

  // Member orgs sit in their first network's sector, alternating just inside Meso and just inside Micro.
  TAMARACK_NETWORKS.forEach((n, i) => {
    const [a, b] = sectorOf(i);
    const here = TAMARACK_MEMBERS.filter((m) => firstNet(m) === n.id);
    here.forEach((m, j) => {
      applyOp(map, ops.addActor({
        id: actorIdOf(m), label: m.name, category: m.example ? 'other' : 'community',
        place: { depth: j % 2 ? DEPTH.orgOut : DEPTH.orgIn, spread: r3(a + ((j + 0.5) / here.length) * (b - a)) }, w: 150, h: 84, layerId: 'layer-tam-members',
        meta: {
          description: about(m), tags: [...m.nets.map((x) => netById[x].name), ...m.cops.map((c) => copById[c].name), m.prov, ...(m.example ? ['Example'] : [])],
          orgId: m.id, place: m.place, province: m.prov, since: m.year, source: m.source, cops: m.cops, networks: m.nets,
        },
      }));
      for (const c of m.cops) applyOp(map, ops.addConnector({ id: `conn-tam-${m.key}-${c}`, from: { actorId: actorIdOf(m) }, to: { actorId: `actor-tam-${c}` }, type: 'relationship', label: 'member', strength: 2, layerId: 'layer-tam-members' }));
    });
  });

  TAMARACK_FUNDS.forEach((f, i) => {
    applyOp(map, ops.addActor({
      id: `actor-tam-${f.id}`, label: f.name, category: 'resource', place: { depth: DEPTH.fund, spread: r3(-0.9 + i * 0.45) }, w: 150, h: 84, layerId: 'layer-tam-funds',
      meta: { description: f.example ? 'Example funder, made up for the pitch.' : 'Named as the funder on Tamarack’s Youth Futures page.', tags: ['fund', ...(f.example ? ['Example'] : [])], source: f.source ?? null, fund: f.id },
    }));
    for (const k of f.to) applyOp(map, ops.addConnector({ id: `conn-tam-${f.id}-${k}`, from: { actorId: `actor-tam-${f.id}` }, to: { actorId: actorIdOf(memberByKey[k]) }, type: 'resource-flow', label: 'funds', strength: 2, layerId: 'layer-tam-funds', meta: { basis: f.example ? 'example' : 'documented' } }));
  });
  // Nudge overlapping notes apart, each staying in its own ring; Tamarack stays at the centre.
  const places = spreadNotes(Object.values(map.actors).map((a) => ({ id: a.id, place: a.place, bucket: null, fixed: a.kind === 'agent' })));
  for (const [id, place] of Object.entries(places)) map.actors[id].place = place;
  for (const [x, y, kind, label] of TAMARACK_TIES) {
    applyOp(map, ops.addConnector({ id: `conn-tam-tie-${x}-${y}`, from: { actorId: actorIdOf(memberByKey[x]) }, to: { actorId: actorIdOf(memberByKey[y]) }, type: kind === 'project' ? 'learning' : 'information', label, strength: 2, layerId: 'layer-tam-ties', meta: { basis: 'example', tie: kind } }));
  }
  return map;
}

export const TAMARACK_MAP_ENTRY = {
  id: TAMARACK_MAP_ID,
  title: 'Tamarack networks for change (Example)',
  description: 'Tamarack at the centre, the five networks and their communities of practice on the Macro / Meso border, member orgs on the Meso / Micro border. Funds and shared projects and people are mostly Example.',
  ownerId: 'tam-lead',
  memberIds: ['tam-learning'],
};

/* ---------------------------------------------------------------- the national Place map */

const PROVINCES = { NL: 'Newfoundland and Labrador', PE: 'Prince Edward Island', NS: 'Nova Scotia', NB: 'New Brunswick', QC: 'Quebec', ON: 'Ontario', MB: 'Manitoba', SK: 'Saskatchewan', AB: 'Alberta', BC: 'British Columbia', YT: 'Yukon', NT: 'Northwest Territories', NU: 'Nunavut' };
const slugOf = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');

/** One pin per org (its actor on the map), a place per town, and a data layer per network. */
export function tamarackPlace() {
  const places = {};
  const town = (name, prov, lat, lng) => {
    const id = `town-${slugOf(name)}`;
    places[id] ??= { id, name, kind: 'community', geo: { lat, lng }, description: `${name}, ${prov}.`, tags: [prov] };
    return id;
  };
  const pins = {};
  const hubTown = town('Waterloo', 'ON', 43.46, -80.52);
  pins[`actor:${TAMARACK_MAP_ID}/actor-tam-hub`] = { placeId: hubTown, lat: 43.46, lng: -80.52, note: 'Tamarack Institute, the hub (Example account).' };
  for (const m of TAMARACK_MEMBERS) {
    pins[`actor:${TAMARACK_MAP_ID}/${actorIdOf(m)}`] = { placeId: town(m.place, m.prov, m.lat, m.lng), lat: m.lat, lng: m.lng, note: about(m) };
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  const data = {};
  for (const n of TAMARACK_NETWORKS) {
    const members = TAMARACK_MEMBERS.filter((m) => m.nets.includes(n.id));
    data[`data-tam-${n.id}`] = {
      id: `data-tam-${n.id}`, name: n.name, colour: n.colour, on: false, source: 'geojson', addedAt: '2026-12-05', public: true, group: n.id,
      note: `${members.length} member orgs in ${n.name}.`,
      features: members.map((m) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [r2(m.lng), r2(m.lat)] },
        properties: {
          name: m.name, place: `${m.place}, ${m.prov}`, province: PROVINCES[m.prov], cops: m.cops.filter((c) => copById[c].net === n.id).map((c) => copById[c].name).join('; '),
          since: String(m.year), basis: m.example ? 'Example' : `since ${m.year}`, about: about(m), ...(m.source ? { url: m.source } : {}),
        },
      })),
    };
  }
  return migratePlace({
    basemap: 'drawn',
    drawn: CANADA_MAP,
    view: { lat: 57, lng: -96, zoom: 2.8, labelZoom: 4.6, siteZoom: 7, placeZoom: 7, regionZoom: 4.5 },
    places, pins, data,
    // The network site shows the map: the network layers, never pins.
    publicMap: true,
    layers: { areas: { on: false }, links: { on: true }, serves: { on: false }, places: { on: false }, actors: { on: true }, assets: { on: false } },
  });
}

/* ---------------------------------------------------------------- the network site's pages */

const SITE_AT = '2026-12-05';
const sitePage = (id, title, summary, body, more = {}) => [id, {
  id, kind: 'page', siteId: TAMARACK_SITE.id, title, slug: more.slug ?? id, summary, body, cover: null,
  status: 'published', publishedAt: SITE_AT, authorId: null, inNav: true, order: 0, ...more,
}];

export function tamarackPages() {
  const page = (slug) => `?site=${TAMARACK_SITE.id}&page=${slug}`;
  const inNet = (id) => TAMARACK_MEMBERS.filter((m) => m.nets.includes(id));
  const netPage = (n, i) => {
    const cops = TAMARACK_COPS.filter((c) => c.net === n.id);
    return sitePage(`pg-tam-${n.id}`, n.name, n.about, `${n.about}

[[map:${n.id}]]

## Communities of practice

${cops.map((c) => `- **${c.name}**${c.example ? ' (Example)' : ''}: ${inNet(n.id).filter((m) => m.cops.includes(c.id)).length} member orgs`).join('\n')}

[Tamarack’s page for ${n.name}](${n.source})`, { order: 1 + i, slug: n.id });
  };
  return migratePages({ id: 'pages', pages: Object.fromEntries([
    sitePage('pg-tam-home', 'Networks for change', 'Every member org on one map (Example).', `## One map, five networks

Each dot is a member org; its colours are the networks it’s in. Click a dot for its communities of practice and how long it has been a member. This is an Example for a pitch: orgs named on Tamarack’s public pages are real, and the rest are marked Example.

[[map:place]]

## The networks

${TAMARACK_NETWORKS.map((n) => `- **[${n.name}](${page(n.id)})**: ${inNet(n.id).length} member orgs.`).join('\n')}`, { slug: 'home', inNav: false, order: -1 }),
    ...TAMARACK_NETWORKS.map(netPage),
  ]) });
}

/* ---------------------------------------------------------------- documents and client entries */

export function tamarackDocs() {
  return {
    org: tamarackOrg(),
    maps: { maps: { [TAMARACK_MAP_ID]: mapEntry(TAMARACK_MAP_ENTRY) } },
    [mapDocName(TAMARACK_MAP_ID)]: tamarackMap(),
    place: tamarackPlace(),
    pages: tamarackPages(),
    practice: tamarackPractice(),
  };
}

/** A member org's light account: who it is, where, its CoPs as tags, and what it shares with the hub. */
export function tamarackMemberDocs(m) {
  const org = migrateOrg({
    id: m.id, name: m.name, description: about(m), mission: '',
    contact: { email: '', phone: '', website: '', address: `${m.place}, ${m.prov}` },
    theme: { palette: 'custom', base: 'light', shape: 'rounded', colors: TAMARACK_COLOURS },
    plugins: { place: true },
    staff: { [`${m.slug}-contact`]: { id: `${m.slug}-contact`, name: 'Example Contact', title: 'Network contact (Example)', roleId: 'admin', teamIds: [], interests: m.cops.map((c) => copById[c].name) } },
  });
  org.tags = [...m.nets.map((n) => netById[n].name), ...m.cops.map((c) => copById[c].name), ...(m.example ? ['Example'] : [])];
  org.network = { share: { people: false, eco: false, mobilize: false, library: [] } };
  return { org };
}

/** @type {{ id: string, slug: string, name: string, plan: string, docs: () => any, bundle?: () => any }[]} */
export const TAMARACK_CLIENTS = [
  { id: 'org-tamarack', slug: 'tamarack', name: 'Tamarack Institute (Example)', plan: 'network', docs: tamarackDocs },
  ...TAMARACK_MEMBERS.map((m) => ({ id: m.id, slug: m.slug, name: m.name, plan: 'basic', docs: () => tamarackMemberDocs(m) })),
];

/** Tamarack is the hub of every member org. */
export const TAMARACK_LINKS = TAMARACK_MEMBERS.map((m) => ['org-tamarack', m.id]);
