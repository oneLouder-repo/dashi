/**
 * Two made-up federations for alpha 0.6 "Networks" (d, 2026-11-28): test
 * contexts for a hub org and the orgs under it. Everything here is made up:
 * the organisations, the people, the plans and the numbers. Real cities are
 * named only as places.
 *
 *   shared-futures      Office of Shared Futures Canada: a fictional federal-style office.
 *                       Headquarters in Ottawa, 5 regional offices, 2 local offices each
 *                       (16 orgs). Formal styling. The hub pays for every office.
 *   neighbours-hq       Good Neighbours Service Clubs of Canada: a fictional national
 *                       service club, in the shape many service clubs use: national,
 *                       districts, zones, clubs. Zones are groupings, not orgs, so 1 + 3 + 12
 *                       = 16 orgs. Clubs pay their own plan, with a national subsidy
 *                       program for small clubs.
 *
 * Each org gets its people, its plan (aligned to the national framework) and
 * its `hub` document: the federation itself on the hub, and on every other
 * org where it sits, what it has adopted, and its own local touches.
 */
import { migrateOrg } from '../org.js';
import { seedStrategy } from '../strategySeed.js';
import { migrateStrategy } from '../strategy.js';
import { blankHub, publishDown, adopt } from '../federation.js';
import { addKit } from '../campaignKit.js';
import { blankSocial } from '../social.js';

/* ---------------------------------------------------------------- people */

const FIRST = ['Anouk', 'Bernard', 'Chantal', 'Desmond', 'Élodie', 'Farid', 'Geneviève', 'Harlan', 'Isabeau', 'Jasper', 'Kateri', 'Lucien', 'Mireille', 'Nasir', 'Odette', 'Percy', 'Rosalind', 'Séverin', 'Tamsin', 'Ulric', 'Valérie', 'Wendell', 'Yolande', 'Zephyr', 'Annika', 'Barnaby', 'Céleste', 'Dorian', 'Estelle', 'Fergus'];
const LAST = ['Abernathy', 'Beaulieu', 'Carmichael', 'Delorme', 'Ellison', 'Fontaine', 'Gagné', 'Holloway', 'Imbeault', 'Jardine', 'Kirkland', 'Lachance', 'Merriweather', 'Nadeau', 'Ouellette', 'Prescott', 'Quesnel', 'Rowntree', 'St-Pierre', 'Tremblay-Hart', 'Underhill', 'Villeneuve', 'Wainwright', 'Yelland'];
let dealt = 0;
const nextName = () => { const i = dealt++; return `${FIRST[i % FIRST.length]} ${LAST[(i * 5 + Math.floor(i / FIRST.length)) % LAST.length]}`; };
const emailOf = (name, slug) => `${name.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/[\s-]+/g, '.')}@${slug}.example`;

/* ------------------------------------------------------------ the shapes */

const SF_COLOURS = {
  primary: '#26364f', 'primary-content': '#ffffff',
  secondary: '#5b6b7f', 'secondary-content': '#ffffff',
  accent: '#a8833a', 'accent-content': '#1b1406',
  neutral: '#1b2433', 'neutral-content': '#f1f3f6',
  'base-100': '#ffffff', 'base-200': '#f3f4f6', 'base-300': '#dcdfe4', 'base-content': '#1b2433',
};
const GN_COLOURS = {
  primary: '#1d6b4f', 'primary-content': '#ffffff',
  secondary: '#e0a526', 'secondary-content': '#1d1606',
  accent: '#c2412d', 'accent-content': '#ffffff',
  neutral: '#1f2a24', 'neutral-content': '#f2f5f1',
  'base-100': '#ffffff', 'base-200': '#f4f6f2', 'base-300': '#dde3da', 'base-content': '#1f2a24',
};

/**
 * A federation: its levels, its units (top down, each [key, name, city, children]),
 * how billing works, its brand, and the national framework.
 */
export const FEDERATIONS = [
  {
    key: 'sf', hubSlug: 'shared-futures', name: 'Office of Shared Futures Canada',
    about: 'A fictional federal-style office that helps communities plan for the long term: grants, plain-language guidance and local offices across Canada. Made up for testing.',
    levels: [{ id: 'national', name: 'Headquarters', plural: 'Headquarters' }, { id: 'region', name: 'Regional office', plural: 'Regional offices' }, { id: 'local', name: 'Local office', plural: 'Local offices' }],
    tree: ['hq', 'Headquarters', 'Ottawa, ON', [
      ['atl', 'Atlantic Regional Office', 'Halifax, NS', [['mon', 'Moncton Office', 'Moncton, NB'], ['stj', 'St. John’s Office', 'St. John’s, NL']]],
      ['qc', 'Quebec Regional Office', 'Montréal, QC', [['qcc', 'Québec City Office', 'Québec, QC'], ['she', 'Sherbrooke Office', 'Sherbrooke, QC']]],
      ['on', 'Ontario Regional Office', 'Toronto, ON', [['sud', 'Sudbury Office', 'Sudbury, ON'], ['lon', 'London Office', 'London, ON']]],
      ['pr', 'Prairies Regional Office', 'Winnipeg, MB', [['reg', 'Regina Office', 'Regina, SK'], ['edm', 'Edmonton Office', 'Edmonton, AB']]],
      ['pn', 'Pacific and North Regional Office', 'Vancouver, BC', [['kel', 'Kelowna Office', 'Kelowna, BC'], ['whi', 'Whitehorse Office', 'Whitehorse, YT']]],
    ]],
    orgLevels: ['national', 'region', 'local'],
    costShare: { mode: 'hub', programs: {} },
    plans: { national: 'custom', region: 'standard', local: 'standard' },
    colours: SF_COLOURS, fonts: 'serif headings, sans body', tone: 'formal, plain language, bilingual labels',
    people: {
      national: [['Executive Director', 'admin'], ['Director, Regional Operations', 'lead'], ['Director, Policy and Planning', 'lead'], ['Manager, Communications', 'lead'], ['Senior Analyst, Performance', 'staff'], ['Learning and Development Lead', 'staff']],
      region: [['Regional Director', 'admin'], ['Manager, Programs', 'lead'], ['Communications Officer', 'staff']],
      local: [['Office Manager', 'admin'], ['Community Liaison Officer', 'staff'], ['Client Services Officer', 'staff']],
    },
    framework: {
      title: 'Shared Futures framework 2027–2030', mission: 'Help every community in Canada plan for the long term, in plain language.', vision: 'Communities that can see thirty years ahead, and act now.', values: 'Service · Plain language · Fairness · Both official languages',
      objectives: [
        { id: 'sf-n1', title: 'Every community has a long-term plan', measure: ['Communities with a current long-term plan', 'communities', '400'] },
        { id: 'sf-n2', title: 'Guidance people can use', measure: ['Guides rated clear by readers', '%', '85'] },
        { id: 'sf-n3', title: 'Fair access to grants', measure: ['Grant dollars reaching rural and northern communities', '%', '40'] },
      ],
    },
    local: (u) => [
      { title: `${u.name}: local priorities`, alignsTo: null, goal: 'A plan clinic every month' },
    ],
    campaign: { title: 'Plan Ahead Week, 4 to 8 May 2027', window: ['2027-05-04', '2027-05-08'], posts: [
      { id: 'p1', day: 0, time: '09:00', text: 'Plan Ahead Week starts today. The {office} runs a free plan clinic in {town} all week: drop in, or write to {contact}.' },
      { id: 'p2', day: 2, time: '12:00', text: 'Thirty years is closer than it sounds. Five questions to start {town}’s long-term plan, from the {office}.' },
      { id: 'p3', day: 4, time: '16:00', text: 'Thank you to everyone in {town} who joined Plan Ahead Week.' },
    ] },
    // A campaign the hub is still drafting in Social, to send down as a kit from the Hub.
    drafting: { title: 'Plain Language Month, October 2027', posts: [['2027-10-01T09:00', 'October is Plain Language Month. Every guide we publish this month is written for everyone.'], ['2027-10-15T09:00', 'Halfway through Plain Language Month: tell us which guide helped you most.']] },
  },
  {
    key: 'gn', hubSlug: 'neighbours-hq', name: 'Good Neighbours Service Clubs of Canada',
    about: 'A fictional national service club: volunteers in local clubs raising money and lending a hand where they live. Shaped like many service clubs (national, districts, zones, clubs). Made up for testing.',
    levels: [{ id: 'national', name: 'National', plural: 'National' }, { id: 'district', name: 'District', plural: 'Districts' }, { id: 'zone', name: 'Zone', plural: 'Zones' }, { id: 'club', name: 'Club', plural: 'Clubs' }],
    tree: ['nat', 'National Office', 'Cambridge, ON', [
      ['dat', 'Atlantic District', 'Truro, NS', [
        ['z-ns', 'Nova Scotia Zone', null, [['c-ant', 'Antigonish Club', 'Antigonish, NS'], ['c-yar', 'Yarmouth Club', 'Yarmouth, NS']]],
        ['z-nb', 'New Brunswick and PEI Zone', null, [['c-fre', 'Fredericton Club', 'Fredericton, NB'], ['c-sum', 'Summerside Club', 'Summerside, PE']]],
      ]],
      ['dce', 'Central District', 'Kingston, ON', [
        ['z-eo', 'Eastern Ontario Zone', null, [['c-bel', 'Belleville Club', 'Belleville, ON'], ['c-cor', 'Cornwall Club', 'Cornwall, ON']]],
        ['z-no', 'Northern Ontario Zone', null, [['c-tim', 'Timmins Club', 'Timmins, ON'], ['c-thb', 'Thunder Bay Club', 'Thunder Bay, ON']]],
      ]],
      ['dwe', 'Western District', 'Saskatoon, SK', [
        ['z-pr', 'Prairie Zone', null, [['c-bra', 'Brandon Club', 'Brandon, MB'], ['c-mjw', 'Moose Jaw Club', 'Moose Jaw, SK']]],
        ['z-bc', 'BC and Alberta Zone', null, [['c-kam', 'Kamloops Club', 'Kamloops, BC'], ['c-red', 'Red Deer Club', 'Red Deer, AB']]],
      ]],
    ]],
    orgLevels: ['national', 'district', 'club'],
    costShare: { mode: 'shared', programs: { 'p-small': { id: 'p-small', name: 'Small club support', pct: 25, tiers: [{ upTo: 25000, pct: 50 }, { upTo: 100000, pct: 25 }, { pct: 10 }] } } },
    plans: { national: 'network', district: 'basic', club: 'basic' },
    colours: GN_COLOURS, fonts: 'friendly rounded sans', tone: 'warm, volunteer voice',
    people: {
      national: [['Executive Director', 'admin'], ['National President (volunteer)', 'lead'], ['Manager, Club Services', 'lead'], ['Communications Coordinator', 'staff'], ['Fund Development Officer', 'staff']],
      district: [['District Governor (volunteer)', 'admin'], ['District Secretary (volunteer)', 'staff']],
      club: [['Club President', 'admin'], ['Club Secretary', 'staff'], ['Service Projects Chair', 'staff']],
    },
    framework: {
      title: 'Good Neighbours national plan 2027–2029', mission: 'Neighbours helping neighbours, in every community with a club.', vision: 'A club within reach of every Canadian who wants to serve.', values: 'Fellowship · Service · Local first · Fun',
      objectives: [
        { id: 'gn-n1', title: 'Grow our clubs', measure: ['Active members', 'people', '6000'] },
        { id: 'gn-n2', title: 'Serve where we live', measure: ['Volunteer hours a year', 'hours', '250000'] },
        { id: 'gn-n3', title: 'Raise money for our national cause', measure: ['Dollars raised for the national cause', 'CAD', '1500000'] },
      ],
    },
    local: (u) => [
      { title: `${u.name}: our town`, alignsTo: null, goal: 'A summer festival booth and a winter coat drive' },
    ],
    campaign: { title: 'Good Neighbour Day, 13 June 2027', window: ['2027-06-11', '2027-06-14'], posts: [
      { id: 'p1', day: 0, time: '10:00', text: 'Saturday is Good Neighbour Day. Come say hello to the {office} at the {town} market.' },
      { id: 'p2', day: 1, time: '18:00', text: 'What does a good neighbour do? Tell the {office}, and tag {town}.' },
      { id: 'p3', day: 3, time: '11:00', text: 'Thank you, {town} neighbours: here is what your club did on Good Neighbour Day.' },
    ] },
    drafting: { title: 'Winter Coat Drive, December 2027', posts: [['2027-12-01T10:00', 'Our winter coat drive starts today. Every club takes clean, warm coats all month.'], ['2027-12-20T10:00', 'Last week of the coat drive: thank you for keeping your neighbours warm.']] },
  },
];

/* ------------------------------------------------------------ the units */

/** Every unit of a federation, flattened: { id, key, name, city, levelId, parentId, orgId, slug }. */
export function unitsOf(f) {
  const out = [];
  const walk = ([key, name, city, kids = []], depth, parentId) => {
    const levelId = f.levels.at(depth).id;
    const id = `${f.key}-${key}`;
    const isOrg = f.orgLevels.includes(levelId);
    const slug = depth === 0 ? f.hubSlug : `${f.hubSlug.split('-')[0]}-${key.replace(/^[a-z]-/, '')}`;
    out.push({ id, key, name, city, levelId, parentId, orgId: isOrg ? `org-${slug}` : null, slug: isOrg ? slug : null });
    for (const k of kids) walk(k, depth + 1, id);
  };
  walk(f.tree, 0, null);
  return out;
}

/** The nearest unit above with its own org: who a unit links to and reports up to. */
function orgAbove(units, u) {
  for (let p = units.find((x) => x.id === u.parentId); p; p = units.find((x) => x.id === p.parentId)) if (p.orgId) return p;
  return null;
}

/** Linked orgs, each to the nearest org above it: [hub, member]. */
export const FEDERATION_LINKS = FEDERATIONS.flatMap((f) => { const us = unitsOf(f); return us.filter((u) => u.orgId && u.parentId).map((u) => [orgAbove(us, u).orgId, u.orgId]); });

/* -------------------------------------------------------------- the docs */

const budgetOf = (u) => (u.levelId === 'club' ? [18000, 40000, 22000, 75000, 30000, 140000, 12000, 26000, 52000, 21000, 95000, 34000].at(Math.abs([...u.id].reduce((s, c) => s + c.charCodeAt(0), 0)) % 12) : null);

/** The federation as the hub holds it: levels, units, billing, brand and what it has published down. */
export function hubFederation(f) {
  const doc = blankHub(f.name);
  doc.levels = f.levels.map((l) => ({ ...l }));
  doc.costShare = structuredClone(f.costShare);
  doc.brand = { locked: ['logo', 'palette', 'fonts'], kit: { palette: 'custom', colours: f.colours, fonts: f.fonts, tone: f.tone, logo: `${f.hubSlug}-logo` } };
  for (const u of unitsOf(f)) {
    doc.units[u.id] = { id: u.id, name: u.name, levelId: u.levelId, parentId: u.parentId, orgId: u.orgId, city: u.city, programId: f.costShare.mode === 'shared' && u.levelId === 'club' && budgetOf(u) <= 100000 ? 'p-small' : null, budget: budgetOf(u) };
  }
  const fw = { objectives: f.framework.objectives.map(({ id, title, measure }) => ({ id, title, measure: { name: measure[0], unit: measure[1], target: measure[2] } })), mission: f.framework.mission, vision: f.framework.vision, values: f.framework.values, title: f.framework.title };
  publishDown(doc, { id: 'brand', kind: 'brand', title: `${f.name} brand kit`, payload: doc.brand.kit }, { now: '2026-10-01T14:00:00Z' });
  publishDown(doc, { id: 'framework', kind: 'plan-framework', title: f.framework.title, payload: fw }, { now: '2026-10-15T14:00:00Z' });
  // A second publish, so some offices are a version behind.
  publishDown(doc, { id: 'framework', kind: 'plan-framework', title: f.framework.title, payload: fw }, { now: '2026-11-20T14:00:00Z' });
  publishDown(doc, { id: 'campaign', kind: 'campaign', title: f.campaign.title, payload: { window: f.campaign.window, posts: f.campaign.posts } }, { now: '2026-11-25T14:00:00Z' });
  return doc;
}

/** Which published items each org has taken: everyone the brand, most the framework (some on version 1), a few the campaign. */
function adoptedFor(hub, i) {
  let a = adopt({}, { ...hub.published.brand }, '2026-10-05T12:00:00Z');
  a = adopt(a, { ...hub.published.framework, version: i % 3 === 0 ? 1 : 2 }, '2026-11-01T12:00:00Z');
  return a;
}

/**
 * Each office's Social queue: a hub drafting its next campaign; one office in
 * four has already added the hub's campaign kit to its queue.
 */
function socialFor(f, u, i, fed, local) {
  const social = blankSocial();
  social.channels = { bluesky: { network: 'bluesky', handle: `@${u.slug}.example`, connected: true, live: false, connectedAt: '2026-11-01T12:00:00Z', auto: false } };
  let n = 0;
  const uid = () => `post_${u.slug}_${++n}`;
  if (!u.parentId) {
    for (const [at, text] of f.drafting.posts) {
      const id = uid();
      social.posts[id] = { id, kind: 'note', title: f.drafting.title, text, source: null, media: null, networks: ['bluesky'], perNetwork: {}, status: 'scheduled', scheduledAt: new Date(at).toISOString(), postedAt: null, results: {}, createdBy: null, createdAt: '2026-11-20T12:00:00Z', campaign: f.drafting.title };
    }
  } else if (i % 4 === 1) {
    Object.assign(social.posts, addKit(social, fed.published.campaign, local, { now: '2026-11-27T12:00:00Z', networks: ['bluesky'], uid }).posts);
  }
  return social;
}

/** An office's share of a national target: a fortieth of a count; a percentage stays the same. */
const localTarget = (o) => (o.measure[1] === '%' ? o.measure[2] : String(Math.max(1, Math.round(Number(o.measure[2]) / 40))));

/**
 * Each office's monthly values for its two aligned measures, June to
 * November 2026, so the hub's roll-up has something to add up. One office
 * in seven hasn't reported yet. Made-up numbers.
 */
function dataFor(f, u, i) {
  const series = {};
  if (!u.parentId || i % 7 === 3) return { id: `data-${u.slug}`, series };
  const months = ['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'];
  const hash = [...u.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 9973, 7);
  f.framework.objectives.slice(0, 2).forEach((o, j) => {
    const target = Number(localTarget(o));
    const pct = o.measure[1] === '%';
    const reach = 0.45 + ((hash + j * 37) % 60) / 100; // 45% to 104% of target by November
    const id = `m-${u.id}-${j}`;
    series[id] = { id, points: months.map((date, k) => {
      const t = (k + 1) / months.length;
      const v = pct ? target * (reach - 0.1 + 0.1 * t) : target * reach * (0.55 + 0.45 * t);
      return { date, value: pct ? Math.round(Math.min(100, v)) : Math.max(0, Math.round(v)) };
    }) };
  });
  return { id: `data-${u.slug}`, series };
}

function strategyFor(f, u) {
  const isHub = !u.parentId;
  const objectives = isHub
    ? f.framework.objectives.map((o) => ({ type: 'objective', id: o.id, title: o.title, measures: [{ id: `m-${o.id}`, name: o.measure[0], unit: o.measure[1], target: o.measure[2] }], children: [] }))
    : [
      ...f.framework.objectives.slice(0, 2).map((o, j) => ({ type: 'objective', title: `${o.title}, in ${u.city?.split(',')[0] ?? u.name}`, alignsTo: o.id, measures: [{ id: `m-${u.id}-${j}`, name: o.measure[0], unit: o.measure[1], target: localTarget(o) }], children: [] })),
      ...f.local(u).map((l) => ({ type: 'objective', title: l.title, measures: [], children: [{ type: 'goal', title: l.goal, measures: [], children: [] }] })),
    ];
  return migrateStrategy(seedStrategy(/** @type {any} */ ({
    type: 'framework', title: isHub ? f.framework.title : `${u.name} plan`, mission: f.framework.mission, vision: f.framework.vision, values: f.framework.values,
    children: [{ type: 'plan', title: isHub ? 'National plan 2027' : `${u.name}: 2027`, start: '2027-01-01', end: '2027-12-31', theme: isHub ? 'Year one of the framework' : 'Aligned to the national framework', children: objectives }],
  }), `strategy-${u.slug}`));
}

const fedOf = (orgId) => FEDERATIONS.find((f) => unitsOf(f).some((u) => u.orgId === orgId));

/** One org's documents: its people, plan, measure values, hub document and Social queue. */
export function federationDocs(orgId) {
  const f = fedOf(orgId);
  const units = unitsOf(f);
  const u = units.find((x) => x.orgId === orgId);
  const i = units.filter((x) => x.orgId).indexOf(u);
  dealt = i * 6 + (f.key === 'gn' ? 97 : 0);
  const team = `t-${u.slug}`;
  const staff = Object.fromEntries((f.people[u.levelId] ?? []).map(([title, roleId], j) => {
    const name = nextName();
    const id = `${u.slug}-${j + 1}`;
    return [id, { id, name, title, roleId, teamIds: [team], interests: [], email: emailOf(name, u.slug), avatar: null, location: u.city ?? '' }];
  }));
  const isHub = !u.parentId;
  const org = migrateOrg({
    id: orgId, name: isHub ? f.name : `${f.name}: ${u.name}`, description: f.about, mission: f.framework.mission,
    contact: { email: `hello@${u.slug}.example`, phone: '', website: `https://${u.slug}.example`, address: u.city ?? '' },
    theme: { palette: 'custom', base: 'light', shape: f.key === 'sf' ? 'square' : 'rounded', colors: f.colours },
    plugins: { hub: true, place: true, social: true },
    staff,
    teams: { [team]: { id: team, name: u.name, color: f.colours.primary } },
  });
  // Most offices share their plan measures up for the roll-up; one in six hasn't switched it on.
  org.network = { share: { people: true, eco: false, mobilize: false, measures: i % 6 !== 5, library: [] } };
  const fed = hubFederation(f);
  const above = orgAbove(units, u);
  const hub = isHub ? fed : { ...blankHub(f.name), memberOf: { hubOrgId: units[0].orgId, unitId: u.id, reportsTo: above?.orgId ?? null }, adopted: adoptedFor(fed, i), local: { name: u.name, contacts: org.contact, photos: [] } };
  const local = { office: u.name, town: (u.city ?? '').split(',')[0], contact: org.contact.email };
  return { org, strategy: strategyFor(f, u), data: dataFor(f, u, i), hub, social: socialFor(f, u, i, fed, local) };
}

/** @type {{ id: string, slug: string, name: string, plan: string, docs: () => any, bundle?: () => any }[]} */
export const FEDERATION_CLIENTS = FEDERATIONS.flatMap((f) => unitsOf(f).filter((u) => u.orgId).map((u) => ({
  id: u.orgId, slug: u.slug, name: u.parentId ? `${f.name}: ${u.name}` : f.name, plan: f.plans[u.levelId], docs: () => federationDocs(u.orgId),
})));
