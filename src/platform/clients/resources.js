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
 *   partsFor(read)             { resources }        stage 2: one-pagers, sections and threads, versions, looks
 *   packsFor(read)             { resources }        stage 3: Kestrel's Example social packs, from its Social posts
 *   commonsFor(read)           { resources }        stage 4: the Example public toolboxes shared in the Dashi Commons
 */
import { blankResources, sourcesOf, itemFromSource, toolboxSlug, migrateResources, migratePack } from '../resources.js';

const V1 = '2026-11-02T09:00:00.000Z';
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
    // Stage 4: Example public toolboxes are shared in the Dashi Commons, so it has something to show.
    doc.toolboxes[tb.id] = { terms: { topics: [], audiences: [] }, featured: false, ...tb, slug: toolboxSlug(doc, tb.title), status: 'published', commons: tb.visibility !== 'board', cover: null, order: n, createdAt: AT, updatedAt: AT };
    cards.forEach(([pick, extra], i) => {
      const src = find(pick);
      if (!src) return;
      const id = `${tb.id.replace(/^tb-/, 'rs-')}-${i}`;
      doc.items[id] = { ...itemFromSource(src, tb.id, { order: i, now: AT }), status: 'published', ...extra, id };
    });
  });
  return migrateResources(doc);
}

/**
 * Stage 2: each Example toolbox's parts. Sections list card numbers (their place in the toolbox's
 * spec above). Wheel accents: 5 coral, 6 orchid, 8 blue, 9 teal, 10 green.
 */
const PARTS = {
  'tb-kestrel-giving': {
    arrange: 'sections',
    sections: [
      { id: 'sec-learn', title: 'Learn together', intro: 'Short, free courses for staff and volunteers.', view: 'grid', accent: 8, cards: [4, 5, 6] },
      { id: 'sec-data', title: 'Know the bay', intro: 'Our numbers, our plan, and what they say.', view: 'grid', accent: 9, cards: [0, 1, 2, 9, 14, 3] },
      { id: 'sec-stories', title: 'Stories from the bay', intro: 'Neighbours, in their own words.', view: 'carousel', accent: 5, cards: [7, 8, 10, 11, 12, 13] },
    ],
    onePager: {
      forWho: 'Example · Neighbours, donors, grant partners and the volunteers who make the bay work.',
      helpsWith: 'Seeing how the bay is doing, giving where it counts, and learning to use AI with care.',
      howTo: 'Start with Know the bay. Take a course when you have an hour. Pass any card on with its link.',
      madeBy: 'Kestrel Bay Community Foundation staff, with the youth panel and our grant partners.',
    },
    versions: [{ version: 1, at: V1, note: 'The first cards: our data, our plan and stories.', count: 9 }, { version: 2, at: AT, note: 'Added the AI Literacy courses.', count: 15 }],
    look: { template: 'gallery', accent: 9, masthead: { kind: 'site', words: 'Everything here is free. Take what helps, and pass it on.' },
      culture: { welcome: 'Example · Welcome. Everything here is free to use and share. Take what helps, and tell us what’s missing.', languages: 'English',
        acknowledgement: 'Example · Kestrel Bay sits on land cared for by Indigenous peoples long before the foundation began. An organisation writes its own acknowledgement, in its own words and with the people whose land it is.' },
      cards: { ratio: '16/9', density: 'cosy' } },
  },
  'tb-kestrel-board': {
    arrange: 'thread',
    onePager: {
      forWho: 'Example · New and returning directors of the foundation.',
      helpsWith: 'Your first year: the money, the grants, the plan and how we decide.',
      howTo: 'Follow the steps in order before your first meeting, and tick each one off as you go.',
      madeBy: 'The governance committee and the executive director.',
    },
    look: { template: 'path', accent: 8, masthead: { kind: 'plain', words: 'Your first year on the board, one step at a time.' } },
  },
  'tb-halcyon-classroom': {
    arrange: 'thread',
    onePager: {
      forWho: 'Example · Teachers and outreach staff, from middle school to first-year college.',
      helpsWith: 'Bringing real ocean data and real sampling into a class, without a ship.',
      howTo: 'Follow the path: the educators’ course first, then a lab, then the episodes and maps with your class.',
      madeBy: 'Halcyon’s education team and the member labs of the network.',
    },
    versions: [{ version: 1, at: AT, note: 'The first path for classrooms.', count: 7 }],
    look: { template: 'path', accent: 9, type: 'rounded', scale: 'l', masthead: { kind: 'pattern', words: 'Real ocean data, told plainly, for any classroom.' },
      culture: { welcome: 'Example · Bienvenue, welcome. Every course here is free, and every dataset is open.', languages: 'English and French' } },
  },
  'tb-halcyon-data': {
    arrange: 'all',
    onePager: { forWho: 'Example · Partners, researchers and anyone curious.', helpsWith: 'Finding and reading the network’s open data.', howTo: 'Open a dashboard, or take the course on reading the data.', madeBy: 'Halcyon’s data centre.' },
    look: { template: 'magazine', accent: 8, type: 'grotesk', cards: { ratio: '4/3' } },
  },
  'tb-halcyon-sea': {
    arrange: 'sections',
    sections: [
      { id: 'sec-listen', title: 'Listen', intro: 'From the moorings and the mess.', view: 'carousel', accent: 6, cards: [0, 1, 2] },
      { id: 'sec-aboard', title: 'Come aboard', intro: 'Where we sail, and how to join us.', view: 'list', accent: 10, cards: [3, 4] },
    ],
    onePager: { forWho: 'Example · Anyone who wonders what a research cruise is like.', helpsWith: 'Life at sea, from the people who sail.', howTo: 'Start with an episode.', madeBy: 'The crew and scientists of the Halcyon.' },
    look: { template: 'shelf', accent: 6, masthead: { kind: 'plain' }, culture: { dividers: true } },
  },
  'tb-halcyon-board': {
    arrange: 'thread',
    onePager: { forWho: 'Example · The board and the network’s members.', helpsWith: 'Reading the plan, the reports and the ship time proposal before a meeting.', howTo: 'Read in order; the plan first.', madeBy: 'The director’s office.' },
    look: { template: 'path', accent: 8, masthead: { kind: 'plain' } },
  },
};

/** Add the parts to the Example toolboxes that don't have them yet (never over an org's own changes). */
function addParts(doc) {
  const d = migrateResources(doc);
  let changed = false;
  for (const [id, part] of Object.entries(PARTS)) {
    const tb = d.toolboxes[id];
    if (!tb || tb.sections.length || tb.arrange !== 'all' || Object.values(tb.onePager).some(Boolean)) continue;
    changed = true;
    d.toolboxes[id] = {
      ...tb, arrange: part.arrange, onePager: part.onePager,
      sections: (part.sections ?? []).map((sec) => ({ id: sec.id, title: sec.title, intro: sec.intro, view: sec.view, accent: sec.accent })),
      manifest: part.versions ? { version: part.versions[part.versions.length - 1].version, versions: part.versions } : tb.manifest,
      look: { ...tb.look, ...part.look, masthead: { ...tb.look.masthead, ...part.look.masthead }, cards: { ...tb.look.cards, ...part.look.cards }, culture: { ...tb.look.culture, ...part.look.culture } },
    };
    for (const sec of part.sections ?? []) {
      for (const n of sec.cards) {
        const item = d.items[`${id.replace(/^tb-/, 'rs-')}-${n}`];
        if (item) item.sectionId = sec.id;
      }
    }
  }
  return changed ? migrateResources(d) : null;
}

/** What the stage 2 top-up writes. */
export function partsFor(read) {
  const doc = read('resources');
  if (!doc) return {};
  const out = addParts(doc);
  return out ? { resources: out } : {};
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
  const built = build(orgId === 'org-halcyon' ? HALCYON : KESTREL, docs);
  out.resources = addParts(built) ?? built;
  return out;
}

/**
 * Stage 3: three Example social packs for Kestrel's giving toolbox, in their own section, made from
 * the org's own Social posts (Giving Tuesday, the Neighbourhood Fund, Vital Signs) with words fitted
 * to each network. Added once, and only when the toolbox has no packs yet.
 */
const KESTREL_PACKS = [
  { id: 'pack-kestrel-giving-tuesday', fromPost: 'post-n-0', title: 'Giving Tuesday, December 1', link: 'https://kestrelbay.example/give',
    intro: 'Example · Help us spread the word: every gift to a local fund on Giving Tuesday is matched 25 cents on the dollar.',
    hashtags: ['GivingTuesday', 'KestrelBay'],
    posts: {
      bluesky: 'Giving Tuesday is December 1. Every gift to a Kestrel Bay fund is matched 25 cents on the dollar. 🌊',
      mastodon: 'Giving Tuesday is December 1. Every gift to a local fund at the Kestrel Bay Community Foundation is matched 25 cents on the dollar, so a little goes further for halls, gardens and the youth panel.',
      linkedin: 'Giving Tuesday is December 1.\n\nThis year, every gift to a local fund at the Kestrel Bay Community Foundation is matched 25 cents on the dollar. Halls, gardens, the youth panel and the food bank all have funds you can choose.\n\nIf your workplace matches gifts too, that’s three times the help.',
      facebook: 'Giving Tuesday is December 1! Every gift to a local fund is matched 25 cents on the dollar. Pick the fund closest to your heart: the hall, the gardens, the youth panel or the food bank.',
      instagram: 'Giving Tuesday is December 1 🌊 Every gift to a local fund is matched 25 cents on the dollar. Link in our bio.',
    } },
  { id: 'pack-kestrel-neighbourhood', fromPost: 'post-n-2', title: 'The Neighbourhood Fund opens January 5', link: 'https://kestrelbay.example/grants',
    intro: 'Example · Grants of up to $20,000 for halls, gardens and gatherings. Pass it to a group that should apply.',
    hashtags: ['KestrelBay', 'GiveLocal'],
    posts: {
      bluesky: 'The Neighbourhood Fund opens January 5: up to $20,000 for halls, gardens and gatherings in Kestrel Bay. Know a group that should apply?',
      mastodon: 'The Neighbourhood Fund opens January 5: grants of up to $20,000 for halls, gardens and gatherings in Kestrel Bay. Small groups welcome, no charity number needed. Know one that should apply? Pass this on.',
      linkedin: 'The Neighbourhood Fund opens January 5.\n\nGrants of up to $20,000 for community halls, gardens and gatherings across Kestrel Bay. Small and new groups are welcome, and you don’t need a charity number to apply.\n\nIf you sit on a board or volunteer with a group that could use it, please pass this on.',
      facebook: 'Grants of up to $20,000 for halls, gardens and gatherings! The Neighbourhood Fund opens January 5. Tag a group that should apply.',
      instagram: 'Up to $20,000 for your hall, garden or gathering 🌱 The Neighbourhood Fund opens January 5. Tag a group that should apply!',
    } },
  { id: 'pack-kestrel-vital-signs', fromPost: 'post-a-0', title: 'Vital Signs 2026', link: 'https://kestrelbay.example/vital-signs',
    intro: 'Example · How the bay is doing this year, in numbers anyone can read. Share it with your neighbours, your board or your class.',
    hashtags: ['VitalSigns', 'KestrelBay'],
    posts: {
      bluesky: 'How is Kestrel Bay doing? Vital Signs 2026 is out: housing, food, belonging and work, in numbers anyone can read.',
      mastodon: 'How is Kestrel Bay doing? Vital Signs 2026 is out: housing, food, belonging and work, in numbers anyone can read, with a table under every chart.',
      linkedin: 'Vital Signs 2026 is out.\n\nOur yearly check-up on Kestrel Bay: housing, food, belonging and work, in numbers anyone can read. Every chart has a table under it, and the data is free to reuse.\n\nWe’d love to hear what stands out to you.',
      facebook: 'How is Kestrel Bay doing? Our Vital Signs 2026 report is out, with housing, food, belonging and work in numbers anyone can read.',
      instagram: 'Vital Signs 2026 is out 📊 How the bay is doing, in numbers anyone can read. Link in our bio.',
    } },
];

export function packsFor(read) {
  const doc = read('resources');
  if (!doc) return {};
  const d = migrateResources(doc);
  const tb = d.toolboxes['tb-kestrel-giving'];
  if (!tb || Object.keys(d.packs).length) return {};
  const social = read('social');
  const cards = [];
  for (const spec of KESTREL_PACKS) {
    const post = social?.posts?.[spec.fromPost];
    d.packs[spec.id] = migratePack({ ...spec, fromPost: post ? post.id : null, createdAt: AT, updatedAt: AT });
    const id = spec.id.replace(/^pack-/, 'rs-pack-');
    d.items[id] = { id, toolboxId: tb.id, ref: { kind: 'pack', id: spec.id }, type: 'social', title: spec.title, summary: spec.intro, cover: null,
      topics: ['Communications', 'Community'], audiences: ['Community members', 'Partners'], level: 'intro', licence: 'CC BY 4.0', language: 'en', status: 'published', featured: false, order: 100 + cards.length, addedAt: AT,
      sectionId: tb.arrange === 'sections' ? 'sec-share' : null };
    cards.push(id);
  }
  if (tb.arrange === 'sections' && !tb.sections.some((x) => x.id === 'sec-share')) {
    tb.sections = [...tb.sections, { id: 'sec-share', title: 'Share the news', intro: 'Example · Ready-made posts for your own accounts. Copy one, or open it on your network.', view: 'list', accent: 6 }];
  }
  return { resources: migrateResources(d) };
}

/**
 * Stage 4, for platforms seeded before it: share the Example public toolboxes in the Dashi Commons, so
 * it isn't empty until real orgs share (each is marked Example in its summary). Once only: a toolbox
 * someone has already set, either way, is left alone.
 */
export function commonsFor(read) {
  const doc = read('resources');
  if (!doc) return {};
  const raw = Object.values(doc.toolboxes ?? {});
  const fresh = raw.filter((t) => t.id?.startsWith('tb-') && t.commons === undefined && t.visibility !== 'board' && String(t.summary ?? '').startsWith('Example'));
  if (!fresh.length) return {};
  const d = structuredClone(doc);
  for (const t of fresh) d.toolboxes[t.id].commons = true;
  return { resources: migrateResources(d) };
}
