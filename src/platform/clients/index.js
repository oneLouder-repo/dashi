/**
 * Client orgs: real organisations set up on a test platform of their own
 * (TEST_PLATFORM=clients), instead of the six made-up test orgs.
 *
 *   sjr.<base>       Social Justice Radio: a podcast station with its whole archive
 *   actua-ai.<base>  Strategic AI at Actua: plan, ecosystem map, bibliography and files
 *   kestrel.<base>   Kestrel Bay Community Foundation (made up, alpha 0.3): the biggest test org,
 *                    every plugin on, a busy public portal, a board site and the Social Media Integrator
 *   coalition.<base> Shared Ground Canada (made up): the example Place project, a nation-wide coalition with a hub org
 *   halcyon.<base>   Halcyon Ocean Observatory (made up, alpha 0.5): a national ocean agency, the hub of nine linked
 *                    orgs (labsea-carbon, davis-moorings, …) and a member of a global commons; see halcyon.js
 *   shared-futures.<base>  Office of Shared Futures Canada (made up, alpha 0.6): a formal federation, HQ, five regional
 *                    offices and their local offices; see federations.js
 *   neighbours-hq.<base>   Good Neighbours Service Clubs of Canada (made up, alpha 0.6): a service-club federation,
 *                    national, districts, zones (groupings only) and clubs, with a shared-cost subsidy program
 *   tidemark-law.<base>    Tidemark Law (made up): a six-person law office, for the law NS AI profile; see sectorOrgs.js
 *   fernhill-health.<base> Fernhill Community Health Clinic (made up): a nine-person clinic, for the health profile
 *   driftwood-rce.<base>   Driftwood Regional Centre for Education (made up): a small school board office, for the education profile
 *   saltbox-hardware.<base> Saltbox Hardware and Supply (made up): a small hardware store, for the small business (FIBO) profile
 *   tamarack.<base>  Tamarack Institute (Example, 2026-12-05): a pitch sample, the hub of 40 member orgs (tam-*) in five
 *                    networks for change and their communities of practice; see tamarack.js
 *
 * Each builder is a pure function of public sources, so the server seeds
 * the same documents every time. See docs/INTAKE.md for turning this into
 * an intake script any new client can run.
 */
import { sjrDocs } from './sjr.js';
import { addKestrelStories, kestrelCommunityDoc } from './kestrelStories.js';
import { migrateAssets, blankAssets } from '../assetHub.js';
import { seedPlanDocs } from '../plandocs.js';
import { actuaDocs } from './actua.js';
import { actuaFigjamMap, FIGJAM_MAP_ENTRY } from './actuaFigjam.js';
import { mapEntry, mapDocName } from '../maps.js';
import { kestrelBundle } from './kestrel.js';
import { coalitionDocs } from './coalition.js';
import { TAMARACK_CLIENTS, TAMARACK_LINKS } from './tamarack.js';
import { HALCYON_CLIENTS, HALCYON_LINKS } from './halcyon.js';
import { SECTOR_CLIENTS } from './sectorOrgs.js';
import { FEDERATION_CLIENTS, FEDERATION_LINKS, CONVENE_SEED } from './federations.js';
import { seedKestrelEco } from '../../eoviz/kestrel.js';
import { actuaMobilize, addMobilizeGoals } from '../../mobilize/actua.js';
import { addStage2 } from '../../mobilize/actua2.js';
import { addAcademic } from '../../mobilize/actua3.js';
import { migrateStrategy } from '../strategy.js';
import { resourcesFor, partsFor, packsFor, commonsFor } from './resources.js';

/**
 * A fresh start for testing (0.2, PR 9): when this mark changes, the client
 * test platform puts these documents back to their seeded versions on its
 * next start (after saving a copy in the data folder's backups), or empties
 * the collections named in `clear`. Bump it in
 * a PR that should start clean; restarts within a PR keep your work.
 * Only the client test platform (npm run clients) does this, never a hosted server.
 */
export const CLIENT_RESET = {
  mark: 'a03-pr8',
  // Whole documents put back to their seeded versions.
  docs: {},
  // Collections emptied inside a document, keeping the rest (alpha 0.3 PR 8: a blank theory of change in every client org, SOAR and Assemble kept).
  clear: Object.fromEntries(['org-sjr', 'org-actua-ai', 'org-kestrel'].map((id) => [id, { studio: ['toc', 'tocLinks'] }])),
};

/**
 * Top-ups: small additions to client orgs that are already set up, made once
 * each (kept in platform_docs 'clients-topups'), without resetting anything.
 * `run(read)` gets the org's documents by name and returns the ones to write.
 */
export const CLIENT_TOPUPS = [
  { id: 'a03-plandoc-stories', org: 'org-kestrel', label: 'story cards and a community update', run: (read) => {
    const assets = addKestrelStories(migrateAssets(read('assets') ?? blankAssets()));
    const out = { assets };
    const strategy = read('strategy');
    const plandocs = read('plandocs');
    // No plan documents yet: the designer makes the first one when it opens; just add the community update beside it.
    const docs = plandocs ?? (strategy ? seedPlanDocs(strategy, read('data'), read('org')) : null);
    if (docs && !docs.docs?.['pd-kestrel-community']) {
      const update = kestrelCommunityDoc(strategy, read('data'), read('org'), assets);
      if (update) { docs.docs[update.id] = update; out.plandocs = docs; }
    }
    return out;
  } },
  // EoViz stage 1 (alpha 0.4): Kestrel's two partners and their files, for a Kestrel set up before EoViz.
  { id: 'a04-eoviz', org: 'org-kestrel', label: 'EoViz demo data', run: (read) => {
    const eco = read('eco');
    const org = read('org');
    const out = {};
    if (!eco || !Object.keys(eco.sites ?? {}).length) out.eco = seedKestrelEco();
    if (org && org.plugins?.eoviz == null) out.org = { ...org, plugins: { ...(org.plugins ?? {}), eoviz: true } };
    return out;
  } },
  // Mobilize stage 1 (alpha 0.5): switched on for Actua, with a starting set of knowledge objects and two plan goals for the loop to feed.
  { id: 'a05-mobilize', org: 'org-actua-ai', label: 'Mobilize starting set', run: (read) => {
    const org = read('org');
    const strategy = read('strategy');
    const out = {};
    if (strategy) { addMobilizeGoals(strategy); out.strategy = migrateStrategy(strategy); }
    if (!Object.keys(read('mobilize')?.objects ?? {}).length) out.mobilize = actuaMobilize(out.strategy ?? strategy);
    if (org && org.plugins?.mobilize == null) out.org = { ...org, plugins: { ...(org.plugins ?? {}), mobilize: true } };
    return out;
  } },
  // Mobilize stage 2: the two-year strategy (window, deliverables, practice rhythm, reach) over an Actua seeded at stage 1.
  { id: 'a05-mobilize-2', org: 'org-actua-ai', label: 'Mobilize two-year strategy', run: (read) => {
    const mobilize = read('mobilize');
    if (!mobilize || !Object.keys(mobilize.objects ?? {}).length) return {};
    return { mobilize: addStage2(mobilize, read('strategy')) };
  } },
  // The FigJam board from Actua's mapping sessions, rebuilt as a second map beside the AI literacy one.
  { id: 'a04-actua-figjam', org: 'org-actua-ai', label: 'mapping sessions board', run: (read) => {
    const index = read('maps') ?? { maps: {} };
    if (index.maps?.[FIGJAM_MAP_ENTRY.id]) return {};
    return { maps: { ...index, maps: { ...index.maps, [FIGJAM_MAP_ENTRY.id]: mapEntry(FIGJAM_MAP_ENTRY) } }, [mapDocName(FIGJAM_MAP_ENTRY.id)]: actuaFigjamMap() };
  } },
  { id: 'a06-mobilize-academic', org: 'org-actua-ai', label: 'Mobilize academic stream (example calls)', run: (read) => {
    const mobilize = read('mobilize');
    if (!mobilize || !Object.keys(mobilize.objects ?? {}).length) return {};
    return { mobilize: addAcademic(mobilize) };
  } },
  // Web Resources (pre-beta): example toolboxes, one public and one board-only for Kestrel, four for the Halcyon hub.
  { id: 'web-resources-kestrel', org: 'org-kestrel', label: 'example Resources toolboxes', run: (read) => resourcesFor('org-kestrel', read) },
  { id: 'web-resources-halcyon', org: 'org-halcyon', label: 'example Resources toolboxes and a board portal', run: (read) => resourcesFor('org-halcyon', read) },
  // Web Resources stage 2: one-pagers, sections and threads, manifest versions and looks for the Example toolboxes made before it.
  { id: 'web-resources-parts-kestrel', org: 'org-kestrel', label: 'example toolbox one-pagers, sections and looks', run: partsFor },
  { id: 'web-resources-parts-halcyon', org: 'org-halcyon', label: 'example toolbox one-pagers, sections and looks', run: partsFor },
  // Web Resources stage 3: three Example social packs in Kestrel's giving toolbox, from its Social posts.
  { id: 'web-resources-packs-kestrel', org: 'org-kestrel', label: 'example social packs', run: packsFor },
  // Web Resources stage 4: the Example public toolboxes shared in the Dashi Commons.
  { id: 'web-resources-commons-kestrel', org: 'org-kestrel', label: 'example toolbox shared in the Commons', run: commonsFor },
  { id: 'web-resources-commons-halcyon', org: 'org-halcyon', label: 'example toolboxes shared in the Commons', run: commonsFor },
];

export const CLIENT_ORGS = [
  { id: 'org-sjr', slug: 'sjr', name: 'Social Justice Radio', plan: 'standard', docs: sjrDocs },
  { id: 'org-actua-ai', slug: 'actua-ai', name: 'Strategic AI at Actua', plan: 'custom', docs: actuaDocs },
  { id: 'org-kestrel', slug: 'kestrel', name: 'Kestrel Bay Community Foundation', plan: 'custom', docs: () => kestrelBundle().docs, bundle: kestrelBundle },
  { id: 'org-coalition', slug: 'coalition', name: 'Shared Ground Canada', plan: 'custom', docs: coalitionDocs },
  ...HALCYON_CLIENTS,
  ...FEDERATION_CLIENTS,
  ...SECTOR_CLIENTS,
  ...TAMARACK_CLIENTS,
];

/** Linked organisations among the client orgs: [hub, member], made active when either org is first seeded. */
export const CLIENT_LINKS = [...HALCYON_LINKS, ...FEDERATION_LINKS, ...TAMARACK_LINKS];
/**
 * Example orgs opted in to Dashi National (Tamarack stage 5b), so its page has something to show: the Tamarack
 * network, the Halcyon ocean network and Kestrel Bay on its own. Each opts in once, when it is new.
 */
export const CLIENT_NATIONAL = [...new Set([...TAMARACK_LINKS.flat(), ...HALCYON_LINKS.flat(), 'org-kestrel'])];
/** Convene sign-ups and board posts for the seeded events (they live on the server, not in a document). */
export const CLIENT_CONVENE = CONVENE_SEED;
