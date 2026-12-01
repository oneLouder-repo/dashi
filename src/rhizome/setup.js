/**
 * One Rhizome instance per org, and switching it on (Rhizome stage 1).
 *
 * Turning the plugin on starts a short set-up run that gets the instance
 * ready for the org's context. It shows as a checklist on the plugin's home
 * page, can be paused between steps, and can be run again.
 *
 *   rhizome doc { id: 'rhizome', version, profile, setup: { [step]: iso }, baseline, calibration, snapshots: [] }
 *
 * Facts and measures are worked out live from the org's documents (they're
 * cheap); the doc keeps only what must last: the context profile, when each
 * step ran, the calibration, and small snapshots to show change over time.
 */
import { buildFacts, factCounts } from './facts.js';
import { measureFacts } from './measures.js';
import { runAnalysis, analysesFor, ANALYSES } from './rules.js';
import './adapters.js';
import { readingFor } from './harvest.js';
import { t } from '../i18n/index.js';

export const RHIZOME_VERSION = 1;

/** Themes the tip library (stage 2) is filed under; the profile picks the ones that matter here. */
export const THEMES = [
  { id: 'network', label: t('rhizome.setup.networkWeaving'), blurb: t('rhizome.setup.hubsBridgesIsolatesAndThe') },
  { id: 'leverage', label: t('rhizome.setup.leveragePoints'), blurb: t('rhizome.setup.whereASmallShiftMoves') },
  { id: 'water', label: t('rhizome.setup.waterOfSystemsChange'), blurb: t('rhizome.setup.structuralRelationalAndTransformativeConditions') },
  { id: 'abcd', label: t('rhizome.setup.assetBasedCommunityDevelopment'), blurb: t('rhizome.setup.startFromWhatTheCommunity') },
  { id: 'soar', label: t('rhizome.setup.soarAndAppreciativeStrategy'), blurb: t('rhizome.setup.strengthsOpportunitiesAspirationsResults') },
  { id: 'toc', label: t('rhizome.setup.theoryOfChange'), blurb: t('rhizome.setup.causalBetsAssumptionsAndEvidence') },
  { id: 'impact', label: t('rhizome.setup.collectiveImpact'), blurb: t('rhizome.setup.sharedAgendasMeasuresAndBackbone') },
  { id: 'hygiene', label: t('rhizome.setup.strategyHygiene'), blurb: t('rhizome.setup.ownersMeasuresDatesAndWork') },
  { id: 'ai', label: t('rhizome.setup.aiLiteracyAndResponsibleAi'), blurb: t('rhizome.setup.understandingUsingAndQuestioningAi') },
  { id: 'curriculum', label: t('rhizome.setup.curriculumDesign'), blurb: t('rhizome.setup.learningOutcomesPathwaysAndAssessment') },
  { id: 'equity', label: t('rhizome.setup.equityOfAccess'), blurb: t('rhizome.setup.whoIsReachedWhoIs') },
  { id: 'evaluation', label: t('rhizome.setup.programEvaluation'), blurb: t('rhizome.setup.knowingWhetherItWorkedAnd') },
  { id: 'place', label: t('rhizome.setup.placeBasedDevelopment'), blurb: t('rhizome.setup.changeLedByAndFor') },
];
export const themeById = Object.fromEntries(THEMES.map((tt) => [tt.id, tt]));

export const SECTORS = [
  { id: 'foundation', label: t('rhizome.setup.communityFoundation') },
  { id: 'education', label: t('rhizome.setup.educationAndStemOutreach') },
  { id: 'media', label: t('rhizome.setup.communityMedia') },
  { id: 'nonprofit', label: t('rhizome.setup.nonprofitOrCharity') },
  { id: 'network', label: t('rhizome.setup.networkOrCoalition') },
  { id: 'public', label: t('rhizome.setup.publicSector') },
  { id: 'other', label: t('rhizome.setup.somethingElse') },
];

/** Ready-made context profiles for the two pilots. */
export const CONTEXT_PRESETS = {
  kestrel: {
    sector: 'foundation',
    focus: ['Vital Signs', 'Granting', 'Community wellbeing', 'Partnerships across sectors', 'Local leadership'],
    serves: 'Everyone who calls Kestrel Bay home, a small coastal region',
    words: ['community foundation', 'Vital Signs', 'grants', 'donors', 'endowment', 'wellbeing'],
    themes: ['network', 'abcd', 'leverage', 'impact', 'hygiene', 'place'],
  },
  'actua-ai': {
    sector: 'education',
    focus: ['AI strategy', 'Curriculum creation for STEM and AI', 'Apple AI', 'CanCode', 'Educator training'],
    serves: 'Youth across Canada, with a focus on Indigenous and underrepresented youth, and the educators who teach them',
    words: ['AI literacy', 'computational thinking', 'STEM outreach', 'curriculum', 'responsible AI'],
    themes: ['ai', 'curriculum', 'equity', 'evaluation', 'toc', 'network'],
    // Actua's map links say whether they are documented or speculative; rules weigh speculative ones lower.
    weights: { speculative: 0.5 },
  },
};

export const blankRhizome = () => ({ id: 'rhizome', version: RHIZOME_VERSION, profile: null, setup: {}, baseline: null, calibration: null, snapshots: [], analyses: null, runs: [], dismissed: {}, ownTips: {}, reading: null, patches: {}, ownRules: {} });

/** A first context profile, from what Dashi already knows about the org. */
export function profileFromOrg(org = {}, strategy = null) {
  const preset = CONTEXT_PRESETS[org.slug] ?? CONTEXT_PRESETS[String(org.id ?? '').replace(/^org-/, '')];
  if (preset) return structuredClone({ ...preset, weights: preset.weights ?? {} });
  const plans = Object.values(strategy?.nodes ?? {}).filter((n) => n.type === 'objective').map((n) => n.title).slice(0, 5);
  return { sector: 'nonprofit', focus: plans, serves: org.description ?? '', words: [], themes: ['network', 'hygiene', 'soar'], weights: {} };
}

/**
 * The set-up steps, in order. `stage` says when a step arrives: stage 1 steps
 * run now; the rest show on the checklist as coming next.
 */
export const SETUP_STEPS = [
  { id: 'switchOn', label: t('rhizome.setup.switchOn'), blurb: t('rhizome.setup.rhizomeIsOnForThis'), stage: 1 },
  { id: 'profile', label: t('rhizome.main.contextProfile'), blurb: t('rhizome.setup.sectorFocusWhoYouServe'), stage: 1 },
  { id: 'index', label: t('rhizome.setup.readInYourData'), blurb: t('rhizome.setup.buildTheFactLayerFrom'), stage: 1 },
  { id: 'calibrate', label: t('rhizome.setup.calibrate'), blurb: t('rhizome.setup.setThresholdsFromYourOwn'), stage: 1 },
  { id: 'packs', label: t('rhizome.setup.pickTipPacksAndStarter'), blurb: t('rhizome.setup.matchTheTipLibraryAnd'), stage: 2 },
  { id: 'firstRun', label: t('rhizome.setup.firstRun'), blurb: t('rhizome.setup.runTheChosenAnalysesAnd'), stage: 2 },
  { id: 'harvest', label: t('rhizome.setup.contextHarvest'), blurb: t('rhizome.setup.pickAReadingListFrom'), stage: 2, optional: true },
];
export const STAGE_NOW = 2;
export const stepsNow = () => SETUP_STEPS.filter((s) => s.stage <= STAGE_NOW && !s.optional);

/** The next step to run, or null when every step available now is done. */
export const nextStep = (doc) => stepsNow().find((s) => !doc?.setup?.[s.id]) ?? null;
export const setupDone = (doc) => !nextStep(doc);

/** A small summary of the facts and measures, kept as the baseline and in snapshots. */
export function summaryOf(facts, measures, at) {
  const fc = factCounts(facts);
  return { at, entities: fc.entities, relations: fc.relations, types: fc.types, counts: { ...measures.counts } };
}

/**
 * Run one set-up step on the doc (changed in place, and returned).
 * `docs` are the org's documents and `plugins` the plugins on (for the fact layer).
 */
export function runStep(doc, stepId, { docs = {}, plugins = null, profile = null, now = new Date().toISOString() } = {}) {
  const today = now.slice(0, 10);
  if (stepId === 'switchOn') doc.setup.switchOn = now;
  else if (stepId === 'profile') {
    doc.profile = cleanProfile(profile ?? doc.profile ?? profileFromOrg(docs.org, docs.strategy));
    doc.setup.profile = now;
  } else if (stepId === 'packs') {
    doc.analyses = analysesFor(doc.profile ?? profileFromOrg(docs.org, docs.strategy));
    doc.setup.packs = now;
  } else if (stepId === 'harvest') {
    doc.reading = readingFor(doc.profile ?? profileFromOrg(docs.org, docs.strategy));
    doc.setup.harvest = now;
  } else if (stepId === 'firstRun') {
    const facts = buildFacts(docs, { plugins });
    const m = measureFacts(facts, { today });
    const findings = runAnalysis(doc.analyses ?? ANALYSES.map((a) => a.id), { facts, measures: m, calibration: doc.calibration ?? m.calibration, profile: doc.profile, plugins }, { dismissed: doc.dismissed ?? {} });
    recordRun(doc, 'welcome', findings, now);
    doc.setup.firstRun = now;
  } else if (stepId === 'index' || stepId === 'calibrate') {
    const facts = buildFacts(docs, { plugins });
    const m = measureFacts(facts, { today });
    if (stepId === 'index') {
      doc.baseline = summaryOf(facts, m, now);
      doc.snapshots = [doc.baseline];
      doc.setup.index = now;
    } else {
      doc.calibration = { at: now, ...m.calibration };
      doc.setup.calibrate = now;
    }
  }
  return doc;
}

/** Keep a run: when, which analysis, how many findings, and the top few (the last 20 runs). */
export function recordRun(doc, analysisId, findings, now = new Date().toISOString()) {
  const run = { at: now, analysis: analysisId, count: findings.length, top: findings.slice(0, 6).map((f) => ({ id: f.id, ruleId: f.ruleId, title: f.title, text: f.text, score: f.score, items: f.items.slice(0, 6) })) };
  doc.runs = [run, ...(doc.runs ?? [])].slice(0, 20);
  return run;
}

/** Run every step available now, in order: what the test platform's seed does for Kestrel. */
export function runSetup(doc, opts = {}) {
  for (const s of stepsNow()) runStep(doc, s.id, opts);
  return doc;
}

/** Start the set-up again from the top (keeps the profile as a starting point). */
export function resetSetup(doc) {
  doc.setup = {};
  doc.baseline = null;
  doc.calibration = null;
  doc.snapshots = [];
  doc.runs = [];
  return doc;
}

/** Add a snapshot now (at most one a day, the last 24 kept). */
export function snapshot(doc, facts, measures, now = new Date().toISOString()) {
  const s = summaryOf(facts, measures, now);
  const list = (doc.snapshots ?? []).filter((x) => x.at.slice(0, 10) !== now.slice(0, 10));
  doc.snapshots = [...list, s].slice(-24);
  return s;
}

/** What changed since the baseline: { key: delta } for each count that moved. */
export function sinceBaseline(doc, measures) {
  const base = doc?.baseline?.counts;
  if (!base) return {};
  const out = {};
  for (const [k, v] of Object.entries(measures.counts)) if (base[k] != null && base[k] !== v) out[k] = v - base[k];
  return out;
}

const list = (v, n = 12) => (Array.isArray(v) ? v : String(v ?? '').split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, n);
export function cleanProfile(p = {}) {
  return {
    sector: SECTORS.some((s) => s.id === p.sector) ? p.sector : 'other',
    focus: list(p.focus),
    serves: String(p.serves ?? '').slice(0, 400),
    words: list(p.words, 24),
    themes: list(p.themes, 12).filter((tt) => themeById[tt]),
    weights: { speculative: Math.min(1, Math.max(0, Number(p.weights?.speculative ?? 1))) },
  };
}

/** Seed an instance for a test org with the set-up already run (the client platform's Kestrel). */
export function seedRhizome(docs, { now = '2026-11-22T12:00:00.000Z' } = {}) {
  const mapContents = Object.fromEntries(Object.keys(docs).filter((k) => k.startsWith('map/')).map((k) => [k.slice(4), docs[k]]));
  const all = { ...docs, mapContents };
  return runSetup(blankRhizome(), { docs: all, now, profile: profileFromOrg(docs.org, docs.strategy) });
}
