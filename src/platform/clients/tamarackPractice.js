/**
 * Tamarack's Communities of Practice document (Example, stage 4): the five networks, their CoPs,
 * the 40 member orgs with their ties, and kitchen-table kits. The build-out is deepest where
 * d asked for it: Climate Transitions and Community Wealth Building (supports, gatherings, kits).
 * Everything made up is marked Example; named orgs and CoPs come from Tamarack's public pages.
 */
import { TAMARACK_NETWORKS, TAMARACK_COPS, TAMARACK_MEMBERS, TAMARACK_FUNDS, TAMARACK_TIES, about } from './tamarack.js';
import { migratePractice } from '../../practice/model.js';

const EX = ' (Example)';

/** Supports, gatherings and rhythm for the CoPs that the pitch shows in depth. */
const DEPTH = {
  'cop-adaptation': {
    theme: 'Adapting municipal services, land use and infrastructure to climate risk',
    rhythm: 'monthly', stewards: ['Example Network Lead', 'A rotating host community'],
    supports: [
      { id: 's-risk-scan', kind: 'tool', title: `Climate risk scan worksheet${EX}` },
      { id: 's-heat-kit', kind: 'cart', title: `Heat on our street: a kitchen-table course${EX}` },
      { id: 's-cct', kind: 'link', title: 'Community Climate Transitions network', url: 'https://www.tamarackcommunity.ca/communityclimatetransitions' },
      { id: 's-peer', kind: 'person', title: `Peer coach: a planner from a past cohort${EX}` },
    ],
    gatherings: [
      { id: 'g-ad-1', date: '2026-11-12', title: `Cooling centres that people use${EX}`, kitId: 'kit-heat-street', notes: 'Shared three cooling-centre maps; Regina and Lethbridge to compare notes.' },
      { id: 'g-ad-2', date: '2027-01-14', title: `Flood maps and who gets told${EX}`, kitId: null, notes: '' },
      { id: 'g-ad-3', date: '2027-02-11', title: `Heat on our street, round two${EX}`, kitId: 'kit-heat-street', notes: '' },
    ],
  },
  'cop-ontario-climate': {
    theme: 'Ontario communities pooling climate plans and funding asks',
    rhythm: 'monthly', stewards: ['Climate Action London (host)'],
    supports: [{ id: 's-on-asks', kind: 'tool', title: `Shared funding-ask tracker${EX}` }],
    gatherings: [{ id: 'g-on-1', date: '2027-01-21', title: `Joint ask to the province${EX}`, kitId: null, notes: '' }],
  },
  'cop-climatic': {
    theme: 'Cohorte francophone : transition climatique équitable',
    rhythm: 'monthly', stewards: ['Partenariat Climat Montréal (hôte)'],
    supports: [{ id: 's-climatic', kind: 'link', title: 'Cohorte ClimatIC (Tamarack)', url: 'https://www.tamarackcommunity.ca/articles/community-climate-transitions-welcomes-30-communities-to-the-network' }],
    gatherings: [{ id: 'g-cl-1', date: '2027-01-28', title: `Rencontre de la cohorte${EX}`, kitId: null, notes: '' }],
  },
  'cop-wealth-circle': {
    theme: 'Local ownership, anchor spending and community land',
    rhythm: 'fortnightly', stewards: ['Example Learning Lead'],
    supports: [
      { id: 's-anchor', kind: 'tool', title: `Anchor institution spending map${EX}` },
      { id: 's-clt', kind: 'tool', title: `Community land trust starter${EX}` },
      { id: 's-main-street', kind: 'cart', title: `Who owns our main street? A kitchen-table course${EX}` },
      { id: 's-wb-peer', kind: 'person', title: `Peer coach: a co-op developer${EX}` },
    ],
    gatherings: [
      { id: 'g-wb-1', date: '2026-11-26', title: `Mapping where the money leaves${EX}`, kitId: 'kit-main-street', notes: 'Saskatoon and Victoria to try the anchor spending map with their hospitals.' },
      { id: 'g-wb-2', date: '2027-01-07', title: `Community land: first steps${EX}`, kitId: null, notes: '' },
      { id: 'g-wb-3', date: '2027-01-21', title: `Who owns our main street?${EX}`, kitId: 'kit-main-street', notes: '' },
    ],
  },
};

const KITS = {
  'kit-first-circle': {
    title: `Starting a kitchen-table circle${EX}`, minutes: 60, copIds: [],
    about: 'For any CoP: a first gathering around a table, so people know why they came and what they bring.',
    steps: [
      { title: 'Welcome and whose land we are on', minutes: 10, prompt: 'Who are you, and what brought you to this table?' },
      { title: 'What we each bring', minutes: 15, prompt: 'One thing your community knows how to do well.' },
      { title: 'A question we share', minutes: 20, prompt: 'What do we keep running into, alone?' },
      { title: 'How we keep meeting', minutes: 15, prompt: 'When, where, and who hosts next time?' },
    ],
  },
  'kit-heat-street': {
    title: `Heat on our street${EX}`, minutes: 90, copIds: ['cop-adaptation', 'cop-ontario-climate'],
    about: 'A kitchen-table gathering on extreme heat: where people go to cool off, who is left out, and what neighbours can do together.',
    steps: [
      { title: 'Welcome', minutes: 10, prompt: 'Your hottest day last summer: where were you?' },
      { title: 'Map where people cool off', minutes: 20, prompt: 'Mark libraries, rinks, shade, and the places nobody goes.' },
      { title: 'Who is left out', minutes: 20, prompt: 'Who could not get to any of them?' },
      { title: 'What we could do together', minutes: 25, prompt: 'One thing for the next heat wave that needs more than one of us.' },
      { title: 'Next steps', minutes: 15, prompt: 'Who takes what back to council or to their organisation?' },
    ],
  },
  'kit-main-street': {
    title: `Who owns our main street?${EX}`, minutes: 90, copIds: ['cop-wealth-circle'],
    about: 'A kitchen-table gathering on local ownership: walk the block on paper, follow the money, and pick one purchase to bring home.',
    steps: [
      { title: 'Welcome', minutes: 10, prompt: 'A shop you miss, and why it closed.' },
      { title: 'Walk the block', minutes: 20, prompt: 'List the businesses on one block. Who owns each one, and where do they live?' },
      { title: 'Follow the money', minutes: 25, prompt: 'Where does a dollar spent here end up?' },
      { title: 'One purchase to bring home', minutes: 25, prompt: 'What could an anchor institution buy locally instead?' },
      { title: 'Next steps', minutes: 10, prompt: 'Who will we ask, and when do we meet again?' },
    ],
  },
};

const memberIdOf = (key) => `mem-tam-${key}`;

export function tamarackPractice() {
  const networks = Object.fromEntries(TAMARACK_NETWORKS.map((n) => [n.id, { id: n.id, name: n.name, colour: n.colour, about: n.about, source: n.source }]));
  const cops = Object.fromEntries(TAMARACK_COPS.map((c) => {
    const d = DEPTH[c.id] ?? {};
    return [c.id, {
      id: c.id, name: c.example ? `${c.name}${EX}` : c.name, networkId: c.net, theme: d.theme ?? '', about: c.example ? 'Example: not named on Tamarack’s pages.' : '',
      rhythm: d.rhythm ?? 'monthly', status: 'active', stewards: d.stewards ?? [], supports: d.supports ?? [], gatherings: d.gatherings ?? [],
      example: !!c.example, source: c.source ?? null,
    }];
  }));
  const byKey = Object.fromEntries(TAMARACK_MEMBERS.map((m) => [m.key, m]));
  const members = Object.fromEntries(TAMARACK_MEMBERS.map((m) => {
    const links = [
      ...TAMARACK_FUNDS.filter((f) => f.to.includes(m.key)).map((f) => ({ kind: 'fund', name: f.name })),
      ...TAMARACK_TIES.filter(([x, y]) => x === m.key || y === m.key).map(([x, y, kind, label]) => ({ kind, name: `${byKey[x === m.key ? y : x].name}: ${label}` })),
    ];
    return [memberIdOf(m.key), {
      id: memberIdOf(m.key), name: m.name, town: m.place, province: m.prov, lat: m.lat, lng: m.lng, about: about(m),
      networks: m.nets, cops: m.cops, since: m.year, url: m.source ?? '', tags: m.example ? ['Example'] : [], links, example: m.example, source: 'seed',
    }];
  }));
  const kits = Object.fromEntries(Object.entries(KITS).map(([id, k]) => [id, { id, ...k, cartId: null, example: true }]));
  return migratePractice({ networks, cops, members, kits, imports: [] });
}
