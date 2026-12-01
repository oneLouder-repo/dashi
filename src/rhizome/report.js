/**
 * The report pack (Rhizome output): the reason to run a process at all.
 * One document an org can print, save as a PDF and hand round, with what
 * Rhizome found, the tips and their sources, the links to read, the data
 * behind it, and how to read it.
 *
 * buildReport(...) is pure: it gathers the sections as data, and the Report
 * tab lays them out on paper. Sections, each of which can be left out:
 *
 *   summary   at a glance: counts, change since the baseline, findings by theme, the top three
 *   findings  every finding (or the top N), grouped by theme, each with its tip, what it's about,
 *             why it was raised, where the idea comes from, and links to read more
 *   data      the network's most central actors, the calibration, the ABCD balance, the signals
 *   reading   a reading list for the themes the findings touch
 *   tips      your own tips and approved harvested tips on those themes
 *   help      how to read the report, the words it uses, and where to go next in Dashi
 *   rules     the rules that ran (an appendix)
 */
import { runAnalysis, ruleById, analysisById, describeCheck, OPS } from './rules.js';
import { SOURCES, tipById } from './tips.js';
import { SIGNALS } from './measures.js';
import { themeById, SECTORS, sinceBaseline } from './setup.js';
import { resourcesFor, harvestSourceById } from './harvestSources.js';
import { readingFor, sourceLabel } from './harvest.js';
import { factCounts, typeLabel } from './facts.js';
import { ABCD } from '../platform/assetHub.js';
import { locale, t } from '../i18n/index.js';

export const REPORT_SECTIONS = [
  { id: 'summary', label: t('rhizome.report.atAGlance') },
  { id: 'findings', label: t('rhizome.report.findingsAndTips') },
  { id: 'data', label: t('rhizome.report.theDataBehindIt') },
  { id: 'reading', label: t('rhizome.report.readingList') },
  { id: 'tips', label: t('rhizome.report.moreTipsOnTheseThemes') },
  { id: 'help', label: t('rhizome.report.howToReadThisReport') },
  { id: 'rules', label: t('rhizome.report.appendixTheRulesThatRan') },
];
export const defaultReportOptions = () => ({ scope: 'set', limit: 25, sections: REPORT_SECTIONS.map((s) => s.id), title: '' });

const plural = (count, word, _plural = null) => t(`rhizome.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });

/**
 * Build the report. `ctx` is the rules context ({ facts, measures, calibration,
 * profile, plugins, customRules, custom }); `doc` the Rhizome instance;
 * `opts` = { scope: 'set' | analysisId, limit, sections, title };
 * `extras` = { tipsDoc, now, orgName }.
 */
export function buildReport(ctx, doc, opts = defaultReportOptions(), { tipsDoc = null, now = new Date().toISOString(), orgName = '' } = {}) {
  const want = new Set(opts.sections ?? REPORT_SECTIONS.map((s) => s.id));
  const analyses = { ...analysisById, ...(ctx.custom ?? {}) };
  const ids = opts.scope === 'set' || !analyses[opts.scope] ? (doc.analyses ?? Object.keys(analysisById)).filter((a) => analyses[a]) : [opts.scope];
  const all = runAnalysis(ids, ctx, { dismissed: doc.dismissed ?? {} });
  const findings = all.slice(0, Math.max(1, opts.limit ?? 25));
  const ruleOf = (id) => ruleById[id] ?? ctx.customRules?.[id];
  const E = ctx.facts.entities;
  const themesHit = [...new Set(findings.map((f) => ruleOf(f.ruleId)?.theme).filter(Boolean))];
  const profile = doc.profile ?? null;

  const report = {
    meta: {
      title: opts.title?.trim() || t('rhizome.auto.report.whatRhizomeFoundFor', { x: orgName || t('rhizome.auto.report.yourOrganisation') }),
      org: orgName, at: now, date: now.slice(0, 10),
      analyses: ids.map((id) => ({ id, name: analyses[id].name, blurb: analyses[id].blurb ?? '' })),
      profile: profile ? {
        sector: SECTORS.find((s) => s.id === profile.sector)?.label ?? profile.sector,
        serves: profile.serves ?? '', focus: profile.focus ?? [],
        themes: (profile.themes ?? []).map((tt) => themeById[tt]?.label ?? tt),
      } : null,
      total: all.length, shown: findings.length, dismissed: Object.keys(doc.dismissed ?? {}).length,
      baseline: doc.baseline?.at?.slice(0, 10) ?? null,
    },
    sections: [],
  };

  if (want.has('summary')) {
    const fc = factCounts(ctx.facts);
    const delta = sinceBaseline(doc, ctx.measures);
    const byTheme = {};
    for (const f of all) { const tt = ruleOf(f.ruleId)?.theme ?? 'other'; byTheme[tt] = (byTheme[tt] ?? 0) + 1; }
    report.sections.push({
      id: 'summary', title: t('rhizome.report.atAGlance'),
      stats: [
        { label: 'things', value: fc.entities, delta: delta.entities ?? 0 },
        { label: t('rhizome.report.tiesBetweenThem'), value: fc.relations },
        { label: t('rhizome.report.actorsOnMaps'), value: ctx.measures.counts.actors },
        { label: t('rhizome.report.mapLinks'), value: ctx.measures.counts.links, delta: delta.links ?? 0 },
        { label: 'assets', value: ctx.measures.counts.assets, delta: delta.assets ?? 0 },
        { label: 'findings', value: all.length },
      ],
      themes: Object.entries(byTheme).sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ id, label: themeById[id]?.label ?? id, count })),
      // The best finding from each rule, so "start here" shows a spread, not one rule three times.
      top: findings.filter((f, i) => findings.findIndex((x) => x.ruleId === f.ruleId) === i).slice(0, 3).map((f) => ({ title: f.title, text: f.text, score: f.score })),
    });
  }

  if (want.has('findings')) {
    const groups = [];
    for (const f of findings) {
      const rule = ruleOf(f.ruleId);
      const theme = rule?.theme ?? 'other';
      let g = groups.find((x) => x.theme === theme);
      if (!g) groups.push((g = { theme, label: themeById[theme]?.label ?? theme, blurb: themeById[theme]?.blurb ?? '', items: [] }));
      const tip = tipById[rule?.say];
      // One block per rule: its best finding in full, the rest listed under it.
      const same = g.items.find((x) => x.ruleId === f.ruleId);
      if (same) { same.also.push({ name: f.rows?.[0]?.name ?? f.title, score: f.score }); continue; }
      g.items.push({
        ruleId: f.ruleId, also: [],
        id: f.id, title: f.title, text: f.text, score: f.score, own: !!rule?.own,
        about: f.items.slice(0, 8).map((id) => ({ id, name: E[id]?.name ?? id, type: typeLabel(E[id]?.type ?? '') })), more: Math.max(0, f.items.length - 8),
        why: (f.why?.checks ?? []).map((c) => t('rhizome.auto.report.here', { describeCheck: describeCheck(c), x: c.got ?? 'none' })),
        looked: rule?.from?.list ? `the “${rule.from.list}” measure` : t('rhizome.auto.report.every', { toLowerCase: typeLabel(rule?.from?.type ?? '').toLowerCase() }),
        source: tip ? SOURCES[tip.source] ?? null : null,
        read: resourcesFor(theme).slice(0, 2).map((s) => ({ title: s.title, author: s.author, url: s.url })),
      });
    }
    report.sections.push({ id: 'findings', title: t('rhizome.report.findingsAndTips'), groups, more: all.length - findings.length });
  }

  if (want.has('data')) {
    const actors = Object.entries(ctx.measures.actors).sort((a, b) => b[1].betweenness - a[1].betweenness || b[1].degree - a[1].degree).slice(0, 12)
      .map(([id, a]) => ({ name: E[id]?.name ?? id, map: E[`map:${E[id]?.attrs.mapId}`]?.name ?? '', zone: E[id]?.attrs.zoneLabel ?? '', links: a.degree, betweenness: a.betweenness, cut: !!a.cut }));
    const cal = doc.calibration ?? ctx.calibration ?? ctx.measures.calibration;
    const abcdMax = Math.max(1, ...Object.values(ctx.measures.abcd));
    report.sections.push({
      id: 'data', title: t('rhizome.report.theDataBehindIt'),
      actors,
      calibration: ['degree', 'betweenness'].map((k) => ({ label: k === 'degree' ? t('rhizome.report.linksPerActor') : t('rhizome.report.betweenness'), ...(cal?.[k] ?? {}) })),
      abcd: ABCD.map((tt) => ({ label: tt.label, color: tt.color, count: ctx.measures.abcd[tt.id] ?? 0, share: (ctx.measures.abcd[tt.id] ?? 0) / abcdMax })),
      signals: SIGNALS.filter((s) => !ctx.plugins || ctx.plugins.has(s.source)).map((s) => ({ label: s.label, why: s.why, count: (ctx.measures.lists[s.id] ?? []).length })),
    });
  }

  if (want.has('reading')) {
    const ids2 = [...new Set([...themesHit.flatMap((tt) => resourcesFor(tt).map((s) => s.id)), ...(doc.reading ?? readingFor(profile))])].slice(0, 12);
    report.sections.push({ id: 'reading', title: t('rhizome.report.readingList'), items: ids2.map((id) => harvestSourceById[id]).filter(Boolean).map((s) => ({ title: s.title, author: s.author, year: s.year, kind: s.kind, url: s.url, idea: s.points?.[0] ?? '', theme: themeById[s.theme]?.label ?? s.theme })) });
  }

  if (want.has('tips')) {
    const own = Object.values(doc.ownTips ?? {}).filter((tt) => !themesHit.length || themesHit.includes(tt.theme));
    const harvested = (tipsDoc?.approved ?? []).filter((tt) => tt.visibility !== 'private' && (!themesHit.length || themesHit.includes(tt.theme))).slice(0, 12);
    report.sections.push({ id: 'tips', title: t('rhizome.report.moreTipsOnTheseThemes'),
      own: own.map((tt) => ({ text: tt.text, theme: themeById[tt.theme]?.label ?? tt.theme, source: tt.source || '' })),
      harvested: harvested.map((tt) => ({ text: tt.text, theme: themeById[tt.theme]?.label ?? tt.theme, source: sourceLabel(tt.source) })) });
  }

  if (want.has('help')) {
    report.sections.push({ id: 'help', title: t('rhizome.report.howToReadThisReport'),
      steps: [
        'Each finding comes from a rule: what it looked for, how it was scored, and a tip in plain words. The score (0 to 1) ranks them; it is not a grade.',
        t('rhizome.auto.report.thresholdsSuchAsFewLinks'),
        t('rhizome.auto.report.aFindingIsAPrompt'),
        t('rhizome.auto.report.pickTwoOrThreeFindings'),
        t('rhizome.auto.report.runItAgainAfterYou'),
      ],
      words: [
        [t('rhizome.main.singlePointOfFailure'), t('rhizome.auto.report.anActorWhoseLossWould')],
        [t('rhizome.auto.main.hub'), t('rhizome.auto.report.anActorInYourTop')],
        [t('rhizome.report.betweenness'), t('rhizome.auto.report.howOftenAnActorSits')],
        [t('rhizome.auto.main.oneWayFlow'), t('rhizome.auto.report.resourcesInformationOrPowerThat')],
        [t('rhizome.auto.main.zoneGap'), t('rhizome.auto.report.aPartOfAMaps')],
        [t('rhizome.main.calibration'), t('rhizome.auto.report.cutOffsWorkedOutFrom')],
      ],
      next: [
        [t('rhizome.labView.ecosystem'), t('rhizome.auto.report.fixLinksAndActorsOn')], ['Plan', t('rhizome.auto.report.giveObjectivesWorkPeopleAnd')],
        [t('rhizome.facts.assets'), t('rhizome.auto.report.addWhatTheCommunityAlready')], [t('rhizome.auto.report.rhizomeRack'), t('rhizome.auto.report.buildYourOwnRulesThen')],
      ],
    });
  }

  if (want.has('rules')) {
    const ruleIds = [...new Set(ids.flatMap((a) => analyses[a].rules))];
    report.sections.push({ id: 'rules', title: t('rhizome.report.appendixTheRulesThatRan'),
      rules: ruleIds.map((id) => ruleOf(id)).filter(Boolean).map((r) => ({
        name: r.name, theme: themeById[r.theme]?.label ?? r.theme, own: !!r.own,
        looks: r.from.list ? r.from.list : t('rhizome.auto.report.every', { toLowerCase: typeLabel(r.from.type).toLowerCase() }),
        when: r.when.length ? r.when.map((c) => `${c.field} ${OPS[c.op]?.label ?? c.op} ${c.pct ? t('rhizome.auto.main.your', { pct: c.pct }) : c.value ?? ''}`.trim()).join('; ') : t('rhizome.auto.report.everythingInIt'),
        found: all.filter((f) => f.ruleId === r.id).length,
      })) });
  }

  report.meta.summaryLine = t('rhizome.auto.report.from', { plural: plural(all.length, 'finding'), plural2: plural(ids.length, 'analysis', 'analyses'), x: findings.length < all.length ? t('rhizome.auto.report.theTopShown', { length: findings.length }) : '' });
  return report;
}

/** The report as plain text (Markdown), for pasting into an email or a doc. */
export function reportToMarkdown(r) {
  const out = [`# ${r.meta.title}`, '', `${r.meta.org} · ${r.meta.date} · ${r.meta.summaryLine}`, ''];
  for (const s of r.sections) {
    out.push(`## ${s.title}`, '');
    if (s.id === 'summary') { out.push(s.stats.map((x) => `- ${x.value.toLocaleString(locale())} ${x.label}`).join('\n'), ''); s.top.forEach((tt, i) => out.push(`${i + 1}. **${tt.title}**: ${tt.text}`)); out.push(''); }
    if (s.id === 'findings') for (const g of s.groups) { out.push(`### ${g.label}`, ''); for (const f of g.items) { out.push(t('rhizome.auto.report.score', { title: f.title, score: f.score }), '', f.text, ''); if (f.read.length) out.push(t('rhizome.auto.report.readMore', { join: f.read.map((x) => `[${x.title}](${x.url})`).join(', ') }), ''); } }
    if (s.id === 'data') { out.push('| Actor | Map | Links | Betweenness |', '|---|---|---|---|', ...s.actors.map((a) => `| ${a.name}${a.cut ? ` ${t('rhizome.auto.report.singlePoint')}` : ''} | ${a.map} | ${a.links} | ${a.betweenness} |`), ''); }
    if (s.id === 'reading') out.push(...s.items.map((x) => `- [${x.title}](${x.url ?? ''}), ${x.author}${x.year ? ` (${x.year})` : ''}: ${x.idea}`), '');
    if (s.id === 'tips') out.push(...[...s.own, ...s.harvested].map((tt) => `- ${tt.text} (${tt.theme})`), '');
    if (s.id === 'help') out.push(...s.steps.map((x) => `- ${x}`), '');
    if (s.id === 'rules') out.push(...s.rules.map((x) => `- **${x.name}** (${x.theme}): ${x.looks}; when ${x.when}; ${x.found} found`), '');
  }
  return out.join('\n');
}
