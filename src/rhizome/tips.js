import { t } from '../i18n/index.js';
/**
 * Rhizome's built-in tip library (Rhizome stage 2): short tips in plain
 * words, each filed under a theme, with where the idea comes from. A rule
 * names a tip; the engine fills in its {placeholders} from what matched:
 *
 *   {name} {map} {zone} {from} {to} {rel} {count} {items} {value} {label}
 *
 * The tip harvester (a later stage) adds reviewed packs alongside these, and
 * an org's own tips sit apart from both, so a refresh never touches them.
 * Tips here are our own summaries: sources are named, never copied.
 */
export const TIP_PACK_VERSION = '2026.11';

export const SOURCES = {
  meadows: 'Donella Meadows, “Leverage Points: Places to Intervene in a System” (1999)',
  water: 'Kania, Kramer and Senge, “The Water of Systems Change” (FSG, 2018)',
  abcd: 'Kretzmann and McKnight, “Building Communities from the Inside Out” (1993)',
  holley: 'June Holley, “Network Weaver Handbook” (2012)',
  soar: 'Stavros and Hinrichs, “The Thin Book of SOAR” (2009)',
  toc: 'Weiss, “Nothing as Practical as Good Theory” (1995), and the theory of change practice that followed',
  impact: 'Kania and Kramer, “Collective Impact” (Stanford Social Innovation Review, 2011)',
  place: 'Tamarack Institute, place-based approaches to community change (tamarackcommunity.ca), with Kretzmann and McKnight’s asset maps',
  hygiene: 'Everyday planning practice: every goal needs an owner, a measure, a date and work behind it',
};

export const TIPS = [
  // Network weaving
  { id: 'net-bridge', theme: 'network', source: 'holley', text: t('rhizome.tips.nameIsTheOnlyWay') },
  { id: 'net-hub', theme: 'network', source: 'holley', text: t('rhizome.tips.nameIsOneOfYour') },
  { id: 'net-isolates', theme: 'network', source: 'holley', text: t('rhizome.tips.countActorsOnYourMaps') },
  { id: 'net-weave', theme: 'network', source: 'holley', text: t('rhizome.tips.onMapLabelHaveActors') },
  { id: 'net-reciprocity', theme: 'network', source: 'holley', text: t('rhizome.tips.countResourceFlowsRunOne') },
  { id: 'net-hub-unplanned', theme: 'impact', source: 'impact', text: t('rhizome.tips.nameIsOneOfYour2') },
  // Leverage and power
  { id: 'lev-gatekeeper', theme: 'leverage', source: 'meadows', text: t('rhizome.tips.nameIsAGatekeeperYou') },
  { id: 'lev-problem-central', theme: 'leverage', source: 'meadows', text: t('rhizome.tips.nameIsMarkedAsA') },
  { id: 'water-power', theme: 'water', source: 'water', text: t('rhizome.tips.powerFlowsOneWayIn') },
  { id: 'water-zone', theme: 'water', source: 'water', text: t('rhizome.tips.nobodyOnMapSitsIn') },
  // Equity
  { id: 'eq-community-thin', theme: 'equity', source: 'abcd', text: t('rhizome.tips.nameIsACommunityActor') },
  // Strategy hygiene
  { id: 'hyg-hollow-objective', theme: 'hygiene', source: 'hygiene', text: t('rhizome.tips.nameHasNoWorkplanAnywhere') },
  { id: 'hyg-hollow-goal', theme: 'hygiene', source: 'hygiene', text: t('rhizome.tips.theGoalNameHasNo') },
  { id: 'hyg-unstaffed', theme: 'hygiene', source: 'hygiene', text: t('rhizome.tips.countWorkplansHaveNobodyNamed') },
  { id: 'hyg-overdue', theme: 'hygiene', source: 'hygiene', text: t('rhizome.tips.nameEndedValueDaysAgo') },
  { id: 'hyg-blocked', theme: 'hygiene', source: 'hygiene', text: t('rhizome.tips.nameHasValueBlockedTasks') },
  { id: 'hyg-no-measure', theme: 'hygiene', source: 'hygiene', text: t('rhizome.tips.theObjectiveNameHasNo') },
  // ABCD
  { id: 'abcd-unused', theme: 'abcd', source: 'abcd', text: t('rhizome.tips.countAssetsArentUsedBy') },
  { id: 'abcd-thin', theme: 'abcd', source: 'abcd', text: t('rhizome.tips.youHaveFewLabelAssets') },
  // SOAR
  { id: 'soar-loose', theme: 'soar', source: 'soar', text: t('rhizome.tips.countSoarIdeasWereNever') },
  { id: 'soar-strengths', theme: 'soar', source: 'soar', text: t('rhizome.tips.theStrengthNameIsntWired') },
  // Place-based development
  { id: 'place-unplaced', theme: 'place', source: 'place', text: t('rhizome.tips.countActorsAndAssetsHave') },
  // Theory of change
  { id: 'toc-untested', theme: 'toc', source: 'toc', text: t('rhizome.tips.countLinksInYourTheory') },
];
export const tipById = Object.fromEntries(TIPS.map((tt) => [tt.id, tt]));

/** Fill a tip's placeholders. Missing values drop out cleanly. */
export function fillTip(text, vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null || vars[k] === '' ? '' : String(vars[k])))
    .replace(/\s+([,.:])/g, '$1').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}
