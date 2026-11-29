/**
 * The Actua ecosystem map from the 2026 mapping sessions, rebuilt from the
 * FigJam board "Actua Ecosystem Map" that Actua's senior leadership filled in
 * with Tamarack.
 *
 * Source: d's FigJam export (PDF of the board, CSV of the 105 stickies with
 * who wrote them). Text is verbatim from the CSV; positions are the top-left
 * of each sticky's text on the PDF page, in PDF points.
 *
 * How the board maps onto Dashi:
 *   - The board's four corners are the report's four actor buckets: key
 *     allies (top left), problem makers (top right), resource providers
 *     (bottom left) and "others?" (bottom right). The salmon stickies in the
 *     resource corner are priority youth groups, so they become Community.
 *   - The board's target runs the other way from Dashi's usual rings: Macro
 *     is at the centre beside Actua's logo, then Meso, then Micro at the
 *     edge. So the map opens on the "macro at the centre" lens, which draws
 *     the same tiers on the same depth scale, just outward. Stickies outside
 *     the target sit in the outer part of the Micro ring. Switch to the
 *     usual Micro / Meso / Macro lens and everything keeps its tier.
 *   - Angle around the centre is kept, so every sticky stays in its corner.
 *   - The board drew no relationships apart from one arrow with a question
 *     mark. A few strong ones are added as speculative links on their own
 *     layer, to test with Actua.
 */
import { createMap, ops, applyOp } from '../../core/ops.js';

export const FIGJAM_MAP_ID = 'map-actua-figjam';

// The board's target, in PDF points: its centre (Actua's logo) and the outer
// radius of each band, inside out: the white disc and dark ring (Macro), the
// middle ring (Meso) and the light ring (Micro).
const CENTRE = { x: 2581, y: 1415 };
const RINGS = { macro: 465, meso: 690, micro: 902 };
const FAR = 1790; // the board's farthest corner

/** Sticky colours on the board, kept on each actor so the original grouping isn't lost. */
const COLOURS = { g: 'green', p: 'pink', y: 'yellow', b: 'blue', s: 'salmon' };

/** [x, y, text, created by, colour], from the export. */
export const STICKIES = [
  [2623, 190, "Faculty/NM relationships", "Marliina Pollard", "p"],
  [1637, 205, "Scientific Societies (e.g. PEO)", "Tracy Ross", "g"],
  [2113, 218, "Informal science learning movement", "Tracy Ross", "g"],
  [1943, 260, "SSF Recipients", "Marliina Pollard", "p"],
  [2299, 302, "Skill development movement", "Tracy Ross", "g"],
  [2368, 375, "65% of canadians are going to participate in AI for all by 2035.", "Tracy Ross", "b"],
  [2237, 414, "Social justice movement - equity in education.", "Tracy Ross", "g"],
  [1369, 422, "Police & RCMP", "Jenifer Spencer", "g"],
  [1669, 431, "Mental Health/Kids Health organizations", "Marliina Pollard", "p"],
  [3325, 452, "SSF Recipients", "Marliina Pollard", "p"],
  [2043, 494, "Deans & Presidents", "Jenifer Spencer", "g"],
  [2616, 552, "Leaders who are developing “their own” solutions to local programs.", "Tracy Ross", "y"],
  [2340, 580, "Youth - elementary", "Marliina Pollard", "p"],
  [2889, 619, "Ministerial leaders who feel blocked by jurisdictional (Evan Solomon)", "Tracy Ross", "b"],
  [2206, 625, "Teacher champions", "Jenifer Spencer", "g"],
  [2071, 639, "Recruitment officers", "Tracy Ross", "g"],
  [1491, 642, "Libraries", "Jenifer Spencer", "y"],
  [1681, 665, "Indigenous organizations, AFN, Friendship Centres", "Anonymous (Visitor)", "y"],
  [2389, 666, "Youth - High school", "Tracy Ross", "p"],
  [1899, 671, "Alumni - instructors", "Marliina Pollard", "p"],
  [2011, 728, "Post-secondary fundraisers", "Jenifer Spencer", "g"],
  [3042, 731, "Post-secondary leaders (DEANS) who feel we haven’t been successful in making change, or who have to make tough decisions to shift their support for nm initiatives", "Tracy Ross", "y"],
  [2588, 749, "New entities who suck up resources that we might have otherwise gotten", "Val (Visitor)", "b"],
  [3259, 771, "Haters - teachers, parents, youth, random people", "Marliina Pollard", "p"],
  [2729, 781, "Tech companies who are moving to delivering their own AI literacy programs", "Val (Visitor)", "b"],
  [2039, 794, "PSE students - Instructors", "Jenifer Spencer", "g"],
  [2207, 794, "K-12 schools", "Jenifer Spencer", "g"],
  [2369, 797, "High School / Elementary student clubs - e.g. SHSM", "Tracy Ross", "g"],
  [2832, 800, "AI Institutes - federally mandated and delivering their own programs & absorbing $$", "Val (Visitor)", "b"],
  [1613, 825, "Board Members & Past board members", "Marliina Pollard", "p"],
  [1323, 874, "Disability advocates", "Tracy Ross", "g"],
  [1839, 874, "FAculty and thought leader champions", "Tracy Ross", "g"],
  [2220, 885, "Teacher unions and (System leader) associations", "Jenifer Spencer", "g"],
  [1933, 900, "Network member directors", "Jenifer Spencer", "g"],
  [2097, 922, "PSE - Student groups (e.g. NSBE)", "Tracy Ross", "g"],
  [3114, 943, "Anti-science or single-issue voices", "mark.zwicker", "g"],
  [3306, 981, "Social Media (making it harder to build STEM literacy)", "Jenifer Spencer", "g"],
  [1679, 982, "Alumni - Parents", "Tracy Ross", "p"],
  [2937, 993, "Other STEM outreach organizations at PSE who are not members", "Tracy Ross", "b"],
  [2621, 999, "Federal government -- when they pass unfavourable policies/programs", "Val (Visitor)", "b"],
  [2335, 1014, "School boards", "Jenifer Spencer", "g"],
  [1861, 1017, "Women in STEM advocates", "Tracy Ross", "g"],
  [2054, 1019, "Non-network members (STEAM PEI & Visions)", "Marliina Pollard", "g"],
  [2257, 1092, "Peer organizations", "Val (Visitor)", "b"],
  [2755, 1096, "School boards - PD freezes / dictating other priority areas", "Marliina Pollard", "b"],
  [1336, 1114, "Indigenous leaders", "Tracy Ross", "g"],
  [1508, 1114, "Newcomer support organisations", "Tracy Ross", "g"],
  [1711, 1114, "Parents", "Jenifer Spencer", "g"],
  [3060, 1134, "Orgs we see as complimentary but aren’t interested in working with us", "Marliina Pollard", "b"],
  [1885, 1142, "Community organizations", "Jenifer Spencer", "g"],
  [2208, 1166, "National PSE orgs - .e.g Universities Canada, CICAn, NIUSLA,", "Tracy Ross", "b"],
  [3280, 1204, "Anti-AI movement (parents, youth, Indigenous communities)", "Jenifer Spencer", "g"],
  [1523, 1205, "Black youth empowerment advocates.", "Tracy Ross", "g"],
  [2424, 1207, "International groups/ contacts", "Tracy Ross", "g"],
  [2098, 1220, "Media", "Tracy Ross", "g"],
  [1966, 1221, "Parent Advocacy Orgs", "Tracy Ross", "g"],
  [1337, 1244, "Indigenous Regional governments", "Jenifer Spencer", "g"],
  [2335, 1258, "Host communities", "Jenifer Spencer", "b"],
  [1819, 1264, "Subject matter organizations", "Jenifer Spencer", "g"],
  [3083, 1290, "Competitor orgs", "Val (Visitor)", "b"],
  [2219, 1303, "OECD Skill Development", "Anonymous (Visitor)", "b"],
  [1682, 1307, "Scientists and technologist volunteers/ mentors", "Jenifer Spencer", "g"],
  [1888, 1323, "Research Networks - e.g. CIFAR", "Marliina Pollard", "y"],
  [2127, 1354, "US/UK STEM orgs", "Anonymous (Visitor)", "b"],
  [1546, 1358, "Tech workers who feel what we do is key?", "Tracy Ross", "b"],
  [3069, 1365, "New energy in movements led by folks we’re not close to - i.e. Social Innovation -", "Tracy Ross", "g"],
  [2105, 1472, "Research Networks -e.g. CIFAR,", "Tracy Ross", "p"],
  [1707, 1487, "Faculty - time and committment", "Tracy Ross", "p"],
  [1917, 1487, "Provincial scientific societies (e.g. APEGGA, PEO)", "Tracy Ross", "p"],
  [1422, 1551, "Delivery partners", "Marliina Pollard", "p"],
  [2076, 1611, "Regional Indigenous orgs (Inuvialuit, Kakivak, Kitikmeot, etc.)", "Tracy Ross", "p"],
  [2184, 1643, "Trade Associations", "Jenifer Spencer", "y"],
  [1901, 1646, "Host Communities - space and time and committment", "Tracy Ross", "p"],
  [2045, 1661, "Corporations - global networks", "Tracy Ross", "y"],
  [1713, 1664, "Indigenous leaders - influence", "Marliina Pollard", "p"],
  [2350, 1682, "Federal government - party in power", "Tracy Ross", "b"],
  [2856, 1687, "Corporations who are not yet our partners", "Val (Visitor)", "b"],
  [1483, 1743, "Foundations", "Val (Visitor)", "b"],
  [1387, 1777, "Social Media Companies", "Val (Visitor)", "b"],
  [1931, 1777, "Corporations - cash and influence", "Jennifer (Visitor)", "p"],
  [2188, 1778, "Innovation clusters - cash", "Val (Visitor)", "b"],
  [2213, 1831, "ESDC, ISED - cash", "Val (Visitor)", "b"],
  [1742, 1835, "Corporate Individuals ( time, influence, expertise, persona donations)", "Tracy Ross", "y"],
  [2078, 1845, "AI Institutes - time and influence", "Val (Visitor)", "b"],
  [2376, 1846, "University and DEAN assns - time and influence", "Tracy Ross", "y"],
  [2151, 1915, "Who is at the meso level for ESDC? Why cant we crack this?", "mark.zwicker", "g"],
  [2496, 1915, "Teacher unions - associations - space time", "Tracy Ross", "p"],
  [1435, 1935, "Provincial governments", "Val (Visitor)", "b"],
  [1933, 1962, "Key aI - researchers - time as speakers, advocates.", "Tracy Ross", "b"],
  [2360, 1968, "Post Secondary Organisations - In kind and Cash", "Tracy Ross", "p"],
  [2497, 2005, "School boards (e.g. For-credit rpograms)", "Tracy Ross", "p"],
  [2114, 2095, "Individual MPs", "Tracy Ross", "b"],
  [2345, 2096, "Directors - time and committment", "Tracy Ross", "p"],
  [1767, 2103, "Instructor and director Alumni", "Anonymous (Visitor)", "y"],
  [2500, 2138, "Teachers / Subject matter experts", "Marliina Pollard", "p"],
  [2317, 2171, "Instructors - time and committment", "Tracy Ross", "p"],
  [1485, 2173, "Board members & their personal networks", "Marliina Pollard", "p"],
  [2172, 2239, "Parents - cash for camp, effort to commit, influence, and schlep their children, write the testimonials...", "Tracy Ross", "p"],
  [2356, 2239, "Youth - participation", "Tracy Ross", "p"],
  [1647, 2254, "Girls", "Tracy Ross", "s"],
  [1796, 2341, "Black Youth", "Tracy Ross", "s"],
  [1548, 2372, "Indigenous youth", "Tracy Ross", "s"],
  [1934, 2462, "Youth with Disabilities", "Tracy Ross", "s"],
  [1695, 2463, "Newcomer youth", "Tracy Ross", "s"],
  [2120, 2464, "Federal Government", "Val (Visitor)", "b"],
];

/** Strong relationships the board implies but didn't draw: [from, to, type, label]. All speculative. */
const LINKS = [
  ['Individual MPs', 'Federal government - party in power', 'power', '? (the one arrow drawn on the board)'],
  ['Federal government - party in power', 'ESDC, ISED - cash', 'power', 'Sets the budgets'],
  ['ESDC, ISED - cash', 'Actua', 'resource-flow', 'Program funding (e.g. CanCode)'],
  ['Foundations', 'Actua', 'resource-flow', 'Grants'],
  ['Corporations - cash and influence', 'Actua', 'resource-flow', 'Sponsorship'],
  ['Actua', 'Network member directors', 'relationship', 'Member network'],
  ['PSE students - Instructors', 'Youth - High school', 'learning', 'Camps, clubs and workshops'],
  ['PSE students - Instructors', 'Youth - elementary', 'learning', 'Camps, clubs and workshops'],
  ['Alumni - instructors', 'Instructor and director Alumni', 'learning', 'Campers become instructors'],
  ['Alumni - Parents', 'Parents', 'relationship', 'Instructors become parents of campers'],
  ['Parent Advocacy Orgs', 'Parents', 'relationship', 'A route to families'],
  ['Teacher champions', 'K-12 schools', 'learning', 'Carry practice into classrooms'],
  // The same actor on the board twice, in different corners: the tensions the report says to work with.
  ['School boards', 'School boards - PD freezes / dictating other priority areas', 'relationship', 'Same actor, two roles (tension)'],
  ['Federal Government', 'Federal government -- when they pass unfavourable policies/programs', 'relationship', 'Same actor, two roles (tension)'],
  ['AI Institutes - time and influence', 'AI Institutes - federally mandated and delivering their own programs & absorbing $$', 'relationship', 'Same actor, two roles (tension)'],
  ['Social Media Companies', 'Social Media (making it harder to build STEM literacy)', 'relationship', 'Same actor, two roles (tension)'],
  ['Teacher unions and (System leader) associations', 'Teacher unions - associations - space time', 'relationship', 'Same actor, two roles'],
];

const BUCKETS = {
  ally: 'Key allies, complementary movements',
  problem: 'Opponents and problem makers, competitors',
  resource: 'Resource providers, key stakeholders',
  other: 'Others?',
};

const lerp = (v, [a, b], [c, d]) => c + ((Math.min(Math.max(v, a), b) - a) / (b - a || 1)) * (d - c);

/** Board points → { depth, spread } on the shared lens scale (see lenses/index.js): further out on the board is deeper. */
export function boardPlace(x, y) {
  const dx = x - CENTRE.x;
  const dy = y - CENTRE.y;
  const r = Math.hypot(dx, dy);
  // Depth: 0–0.333 Macro, 0.333–0.667 Meso, 0.667–1 Micro.
  const depth = r <= RINGS.macro ? lerp(r, [0, RINGS.macro], [0.04, 0.31])
    : r <= RINGS.meso ? lerp(r, [RINGS.macro, RINGS.meso], [0.36, 0.64])
      : r <= RINGS.micro ? lerp(r, [RINGS.meso, RINGS.micro], [0.69, 0.8])
        : lerp(r, [RINGS.micro, FAR], [0.81, 0.97]);
  return { depth: Math.round(depth * 1000) / 1000, spread: Math.round((Math.atan2(dx, -dy) / Math.PI) * 1000) / 1000 };
}

/** The board's tier for a sticky, read straight off its ring. */
export function boardTier(x, y) {
  const r = Math.hypot(x - CENTRE.x, y - CENTRE.y);
  return r <= RINGS.macro ? 'macro' : r <= RINGS.meso ? 'meso' : r <= RINGS.micro ? 'micro' : 'outside';
}

/** The board's corner a sticky sits in. */
export function bucketOf(x, y) {
  if (y < CENTRE.y) return x < CENTRE.x ? 'ally' : 'problem';
  return x < CENTRE.x ? 'resource' : 'other';
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const TIER_LABEL = { macro: 'Macro ring', meso: 'Meso ring', micro: 'Micro ring', outside: 'outside the rings' };

/*
 * The board's stickies were packed tighter than Dashi's sticky notes can sit,
 * so after placing them we nudge overlapping notes apart, each staying in its
 * own ring and its own corner. The rings here mirror lenses/macro-meso-micro.json.
 */
const LENS_RINGS = [
  { inner: 0, outer: 380, d0: 0, d1: 0.333 }, // Macro
  { inner: 380, outer: 680, d0: 0.333, d1: 0.667 }, // Meso
  { inner: 680, outer: 1250, d0: 0.667, d1: 1 }, // Micro
];
const NOTE = { w: 150, h: 84 };
const ringOf = (depth) => LENS_RINGS.find((g) => depth >= g.d0 && depth <= g.d1) ?? LENS_RINGS[2];
const QUADRANT = { ally: [-0.5, 0], problem: [0, 0.5], other: [0.5, 1], resource: [-1, -0.5] };

export function spreadNotes(notes, rounds = 800) {
  const pts = notes.map((n) => {
    const { inner, outer, d0, d1 } = ringOf(n.place.depth);
    const r = inner + ((n.place.depth - d0) / (d1 - d0)) * (outer - inner);
    const a = n.place.spread * Math.PI;
    return { ...n, ring: ringOf(n.place.depth), x: r * Math.sin(a), y: -r * Math.cos(a) };
  });
  const keep = (p) => {
    const { inner, outer } = p.ring;
    let r = Math.hypot(p.x, p.y);
    let a = Math.atan2(p.x, -p.y) / Math.PI;
    const pad = NOTE.h / 2 + 10;
    r = Math.min(Math.max(r, inner + (inner ? pad : 0)), outer - pad);
    const q = QUADRANT[p.bucket];
    if (q) {
      const m = Math.min(0.2, (NOTE.w / 2 + 8) / Math.max(r, 1) / Math.PI);
      a = Math.min(Math.max(a, q[0] + m), q[1] - m);
    }
    p.x = r * Math.sin(a * Math.PI);
    p.y = -r * Math.cos(a * Math.PI);
  };
  for (let k = 0; k < rounds; k++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const p = pts[i];
        const q = pts[j];
        const ox = NOTE.w + 12 - Math.abs(p.x - q.x);
        const oy = NOTE.h + 12 - Math.abs(p.y - q.y);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        // Push apart along the shorter overlap, a little at a time.
        if (ox < oy) { const d = (ox / 2 + 0.5) * Math.sign(p.x - q.x || i - j) * 0.5; if (!p.fixed) p.x += d; if (!q.fixed) q.x -= d; }
        else { const d = (oy / 2 + 0.5) * Math.sign(p.y - q.y || i - j) * 0.5; if (!p.fixed) p.y += d; if (!q.fixed) q.y -= d; }
      }
    }
    for (const p of pts) if (!p.fixed) keep(p);
    if (!moved) break;
  }
  return Object.fromEntries(pts.map((p) => {
    const { inner, outer, d0, d1 } = p.ring;
    const r = Math.hypot(p.x, p.y);
    const depth = d0 + ((Math.min(Math.max(r, inner), outer) - inner) / (outer - inner)) * (d1 - d0);
    return [p.id, { depth: Math.round(depth * 1000) / 1000, spread: Math.round((Math.atan2(p.x, -p.y) / Math.PI) * 1000) / 1000 }];
  }));
}

export function actuaFigjamMap() {
  const map = { ...createMap({ name: FIGJAM_MAP_ENTRY.title, lensId: 'macro-meso-micro' }), id: FIGJAM_MAP_ID };
  const layerId = map.layers[0].id;
  map.layers[0].name = 'Session stickies';
  applyOp(map, ops.addLayer(/** @type {any} */ ({ id: 'layer-fj-speculative', name: 'Speculative links (to test)' })));
  // Actua sat at the centre of the board: depth 0, the centre of the macro-at-the-centre lens.
  applyOp(map, ops.addActor({
    id: 'actor-fj-actua', label: 'Actua', kind: 'agent', category: 'ally', place: { depth: 0, spread: 0 }, layerId,
    meta: { description: 'Youth, STEM, Innovation. The centre of the board.', notes: 'At the centre of the FigJam board, beside the Macro ring.' },
  }));
  const byLabel = { Actua: 'actor-fj-actua' };
  const used = new Set();
  for (const [x, y, text, author, colour] of STICKIES) {
    const bucket = bucketOf(x, y);
    const tier = boardTier(x, y);
    let id = `actor-fj-${slug(text)}`;
    while (used.has(id)) id += '-2';
    used.add(id);
    applyOp(map, ops.addActor({
      id, label: text, category: colour === 's' ? 'community' : bucket, place: boardPlace(x, y), w: 150, h: 84, layerId,
      meta: {
        description: '',
        notes: `FigJam board: “${BUCKETS[bucket]}” corner, ${TIER_LABEL[tier]}, ${COLOURS[colour]} sticky by ${author}.`,
        sticky: COLOURS[colour], bucket, boardTier: tier, author, board: { x, y }, source: 'figjam',
      },
    }));
    byLabel[text] ??= id;
  }
  const places = spreadNotes(Object.values(map.actors).map((a) => ({ id: a.id, place: a.place, bucket: a.meta.bucket, fixed: a.kind === 'agent' })));
  for (const [id, place] of Object.entries(places)) map.actors[id].place = place;
  for (const [from, to, type, label] of LINKS) {
    if (!byLabel[from] || !byLabel[to]) throw new Error(`Actua board link: no sticky “${byLabel[from] ? to : from}”`);
    applyOp(map, ops.addConnector({ id: `conn-fj-${slug(from)}-${slug(to)}`.slice(0, 90), from: { actorId: byLabel[from] }, to: { actorId: byLabel[to] }, type, label, strength: 1, layerId: 'layer-fj-speculative', meta: { basis: 'speculative', source: from === 'Individual MPs' ? 'Arrow drawn on the FigJam board' : 'Speculative: implied by the board, not drawn' } }));
  }
  return map;
}

export const FIGJAM_MAP_ENTRY = {
  id: FIGJAM_MAP_ID,
  title: 'Actua ecosystem map (mapping sessions)',
  description: 'The FigJam board from the 2026 mapping sessions, rebuilt: allies, problem makers, resource providers and others on the Micro / Meso / Macro rings. Links are speculative.',
  ownerId: 'a-research',
  memberIds: ['a-ceo', 'a-vpo', 'a-vpd', 'a-comms', 'a-ai', 'a-network', 'a-advisor'],
};
