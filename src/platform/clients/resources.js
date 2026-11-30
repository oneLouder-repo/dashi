/**
 * Example toolboxes for Web Resources (pre-beta), for two of the made-up client orgs:
 *
 *   Kestrel Bay Community Foundation   one public toolbox on its main site (so its Resources page
 *                                      is that toolbox), and one for the board portal only
 *   Halcyon Ocean Observatory (hub)    three themed public toolboxes, and one board-only toolbox on
 *                                      a members portal for its board (added here if it has none)
 *
 * Cards are made from what each org already has (pages, articles, dashboards, episodes, places, its
 * plan document, Lyceum courses, library documents for the board), found by id or by title, so a
 * source that isn't there is simply left out. Every toolbox is marked as an example.
 *
 *   resourcesFor(orgId, read)  { resources, org? }  for a CLIENT_TOPUPS entry
 */
import { blankResources, sourcesOf, itemFromSource, toolboxSlug, migrateResources } from '../resources.js';
import { LYCEUM_SEED, lyceumId } from './lyceum.js';

const AT = '2026-11-30T09:00:00.000Z';
const lyceumCarts = () => LYCEUM_SEED.map((s) => ({ id: lyceumId(s.key), title: s.cartridge.title, summary: s.cartridge.summary, status: 'published' }));

/**
 * A spec: [{ id, title, summary, siteId, visibility, featured?, terms?, cards: [[pick, extra]] }].
 * A pick is 'kind:id', or 'kind~words' to find a source of that kind whose title has those words.
 */
const KESTREL = [
  { id: 'tb-kestrel-giving', title: 'Community giving toolkit', siteId: 'site-main', visibility: 'public',
    summary: 'Example · Free things to help neighbours give, fund and learn together: our data, our plan, short courses and stories from the bay.',
    terms: { topics: ['Local giving'], audiences: [] },
    cards: [
      ['dashboard:dash-kestrel-0', { topics: ['Fundraising', 'Community'], audiences: ['Community members', 'Funders'], level: 'intro', featured: true }],
      ['page:pg-vital', { type: 'tool', topics: ['Data and evaluation', 'Community'], audiences: ['Community members', 'Partners'], level: 'intro' }],
      ['article:blog-vital', { topics: ['Data and evaluation'], audiences: ['Community members'], level: 'intro' }],
      ['plan~Strategic Plan', { topics: ['Planning', 'Governance'], audiences: ['Partners', 'Funders'], level: 'practising' }],
      ['lyceum:lyc_ex_ai-lit-1', { topics: ['AI', 'Learning'], audiences: ['Staff', 'Volunteers'], level: 'intro', featured: true }],
      ['lyceum:lyc_ex_ai-lit-2', { topics: ['AI', 'Equity'], audiences: ['Staff', 'Volunteers'], level: 'practising' }],
      ['lyceum:lyc_ex_ai-lit-rules', { topics: ['AI', 'Governance'], audiences: ['Boards', 'Staff'], level: 'practising' }],
      ['article:blog-legacy', { topics: ['Fundraising', 'Local giving'], audiences: ['Community members'], level: 'intro' }],
      ['article:blog-youth', { topics: ['Youth', 'Local giving'], audiences: ['Young people', 'Educators'], level: 'intro' }],
      ['article:blog-housing', { type: 'tool', topics: ['Data and evaluation', 'Equity'], audiences: ['Partners'], level: 'practising' }],
      ['show:pod-kestrel-1', { topics: ['Local giving', 'Community'], audiences: ['Community members'], level: 'intro' }],
      ['episode:ep-kestrel-0-1', { topics: ['Fundraising'], audiences: ['Funders', 'Boards'], level: 'practising' }],
      ['episode:ep-kestrel-0-2', { topics: ['Youth', 'Governance'], audiences: ['Young people', 'Boards'], level: 'intro' }],
      ['place:cove-road-hall', { topics: ['Community'], audiences: ['Community members'], level: 'intro' }],
      ['dashboard:dash-kestrel-2', { topics: ['Fundraising'], audiences: ['Funders', 'Boards'], level: 'advanced' }],
    ] },
  { id: 'tb-kestrel-board', title: 'Board orientation kit', siteId: 'site-board', visibility: 'board',
    summary: 'Example · For new and returning directors: the reports, numbers and short courses that make the first year easier. Members only.',
    cards: [
      ['library~Annual report', { topics: ['Governance'], audiences: ['Boards'], level: 'intro', featured: true }],
      ['library~Endowment statement', { topics: ['Fundraising', 'Governance'], audiences: ['Boards'], level: 'practising' }],
      ['library~Grants awarded', { topics: ['Governance'], audiences: ['Boards'], level: 'intro' }],
      ['library~Donor survey', { topics: ['Data and evaluation'], audiences: ['Boards'], level: 'practising' }],
      ['dashboard:dash-kestrel-3', { topics: ['Equity', 'Community'], audiences: ['Boards'], level: 'practising' }],
      ['plan~Strategic Plan', { topics: ['Planning', 'Governance'], audiences: ['Boards'], level: 'intro' }],
      ['lyceum:lyc_ex_ai-lit-rules', { topics: ['AI', 'Governance'], audiences: ['Boards'], level: 'practising' }],
    ] },
];

const HALCYON = [
  { id: 'tb-halcyon-classroom', title: 'Ocean literacy for classrooms', siteId: 'site-main', visibility: 'public', featured: true,
    summary: 'Example · Courses, episodes and maps teachers can use tomorrow: real ocean data, told plainly, for middle school to first year.',
    terms: { topics: ['Ocean science'], audiences: ['Teachers'] },
    cards: [
      ['lyceum:lyc_ex_glodap', { topics: ['Ocean science', 'Data and evaluation'], audiences: ['Educators'], level: 'intro', featured: true }],
      ['lyceum:lyc_ex_waterlab1', { topics: ['Ocean science', 'Learning'], audiences: ['Educators', 'Young people'], level: 'practising' }],
      ['lyceum:lyc_ex_shorelab', { topics: ['Ocean science', 'Community'], audiences: ['Community members', 'Educators'], level: 'intro' }],
      ['episode:ep-halcyon-0-1', { topics: ['Learning'], audiences: ['Educators'], level: 'intro' }],
      ['episode:ep-halcyon-0-2', { topics: ['Ocean science'], audiences: ['Young people'], level: 'intro' }],
      ['place:sea-labrador', { topics: ['Ocean science', 'Environment'], audiences: ['Educators', 'Young people'], level: 'intro' }],
      ['place:sea-scotian', { topics: ['Ocean science', 'Environment'], audiences: ['Educators'], level: 'intro' }],
    ] },
  { id: 'tb-halcyon-data', title: 'Open ocean data', siteId: 'site-main', visibility: 'public',
    summary: 'Example · The dashboards and data behind our work, open to partners, researchers and anyone curious.',
    terms: { topics: ['Ocean science'], audiences: ['Researchers'] },
    cards: [
      ['dashboard:dash-halcyon-1', { topics: ['Data and evaluation', 'Ocean science'], audiences: ['Partners', 'Researchers'], level: 'practising', featured: true }],
      ['dashboard:dash-halcyon-0', { topics: ['Ocean science', 'Environment'], audiences: ['Community members'], level: 'intro' }],
      ['lyceum:lyc_ex_waterlab2', { topics: ['Data and evaluation'], audiences: ['Researchers', 'Educators'], level: 'advanced' }],
      ['page:pg-data', { type: 'tool', topics: ['Data and evaluation'], audiences: ['Partners'], level: 'intro' }],
    ] },
  { id: 'tb-halcyon-sea', title: 'Life at sea', siteId: 'site-main', visibility: 'public',
    summary: 'Example · What a cruise is really like, from the people who sail: episodes and stories from the moorings and the ship.',
    cards: [
      ['show:pod-halcyon-1', { topics: ['Ocean science', 'Community'], audiences: ['Community members'], level: 'intro', featured: true }],
      ['episode:ep-halcyon-0-3', { topics: ['Ocean science'], audiences: ['Community members'], level: 'intro' }],
      ['episode:ep-halcyon-0-4', { topics: ['Ocean science', 'Youth'], audiences: ['Young people'], level: 'intro' }],
      ['place:sea-davis', { topics: ['Environment'], audiences: ['Community members'], level: 'intro' }],
      ['page:pg-involved', { type: 'link', topics: ['Community'], audiences: ['Volunteers'], level: 'intro' }],
    ] },
  { id: 'tb-halcyon-board', title: 'Board and funder pack', siteId: 'site-board', visibility: 'board',
    summary: 'Example · Cruise reports, the ship time proposal and our plan, for the board and the network’s members. Members only.',
    cards: [
      ['plan~Strategic Plan', { topics: ['Planning', 'Governance'], audiences: ['Boards'], level: 'intro', featured: true }],
      ['library~Annual report', { topics: ['Governance'], audiences: ['Boards', 'Funders'], level: 'intro' }],
      ['library~Ship time proposal', { topics: ['Planning'], audiences: ['Boards'], level: 'practising' }],
      ['library~Cruise report', { topics: ['Ocean science'], audiences: ['Boards'], level: 'practising' }],
      ['dashboard:dash-halcyon-2', { topics: ['Data and evaluation'], audiences: ['Boards'], level: 'practising' }],
    ] },
];

/** The board portal Halcyon's board toolbox lives on. */
const HALCYON_BOARD = { id: 'site-board', name: 'Board portal', url: '', visibility: 'private', shows: 'Example · Papers, plans and reports for the board and network members' };

function build(specs, docs) {
  const doc = blankResources();
  const sources = sourcesOf({ ...docs, lyceum: lyceumCarts() }, AT.slice(0, 10), { board: true });
  const find = (pick) => {
    const exact = /^(\w+):(.+)$/.exec(pick);
    if (exact) return sources.find((s) => s.kind === exact[1] && s.ref.id === exact[2]);
    const [kind, words] = pick.split('~');
    return sources.find((s) => s.kind === kind && s.title.toLowerCase().includes(words.toLowerCase()));
  };
  specs.forEach((spec, n) => {
    if (!docs.org?.sites?.[spec.siteId]) return;
    const { cards, ...tb } = spec;
    doc.toolboxes[tb.id] = { terms: { topics: [], audiences: [] }, featured: false, ...tb, slug: toolboxSlug(doc, tb.title), status: 'published', cover: null, order: n, createdAt: AT, updatedAt: AT };
    cards.forEach(([pick, extra], i) => {
      const src = find(pick);
      if (!src) return;
      const id = `${tb.id.replace(/^tb-/, 'rs-')}-${i}`;
      doc.items[id] = { ...itemFromSource(src, tb.id, { order: i, now: AT }), status: 'published', ...extra, id };
    });
  });
  return migrateResources(doc);
}

/** What CLIENT_TOPUPS writes: the resources document, and Halcyon's board portal when it has none. */
export function resourcesFor(orgId, read) {
  if (Object.keys(read('resources')?.toolboxes ?? {}).length) return {};
  const org = read('org');
  if (!org) return {};
  const out = {};
  let sites = org.sites ?? {};
  if (orgId === 'org-halcyon' && !sites[HALCYON_BOARD.id]) {
    sites = { ...sites, [HALCYON_BOARD.id]: HALCYON_BOARD };
    out.org = { ...org, sites };
  }
  const docs = { org: { ...org, sites }, pages: read('pages'), dashboards: read('dashboards'), podcasts: read('podcasts'), place: read('place'), plandocs: read('plandocs'), library: read('library') };
  out.resources = build(orgId === 'org-halcyon' ? HALCYON : KESTREL, docs);
  return out;
}
