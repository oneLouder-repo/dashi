/**
 * Rhizome's tabs, shared by its own page and the Graph tab (graph.html),
 * which moved in from the asset manager in alpha 0.4. Rhizome has many
 * tabs: the everyday ones sit on the row, and Measures, Set-up and About
 * start in the More menu (ui/fitTabs.js), as do any that don't fit.
 *
 *   rhizomeTabs(page)   page = 'rhizome' | 'graph': the hrefs work from either page
 */
import { linkTo } from '../plugins.js';
import { t } from '../i18n/index.js';

export const RHIZOME_TABS = [
  { id: 'home', label: t('rhizome.main.home'), icon: 'home' },
  { id: 'analyses', label: t('rhizome.outputView.analyses'), icon: 'spark' },
  // The Lab took the Rack's place in alpha 0.4.x; the Rack is one of its experiments (#rack still works).
  { id: 'lab', label: t('rhizome.main.lab'), icon: 'flask' },
  { id: 'graph', label: t('rhizome.main.graph'), icon: 'sec-graph', page: 'graph' },
  { id: 'report', label: t('rhizome.main.report'), icon: 'file' },
  { id: 'facts', label: t('rhizome.main.facts'), icon: 'sec-rhizome' },
  { id: 'tips', label: t('rhizome.main.tips'), icon: 'book' },
  { id: 'measures', label: t('rhizome.main.measures'), icon: 'chart', more: true },
  { id: 'setup', label: t('rhizome.main.setUp'), icon: 'settings', more: true },
  { id: 'about', label: t('rhizome.main.about'), icon: 'help', more: true },
];

export function rhizomeTabs(page = 'rhizome') {
  return RHIZOME_TABS.map((tt) => {
    // The Graph tab is its own page; it goes with the graph sub-plugin, so it is left out when that is off.
    if (tt.page === 'graph') { const href = page === 'graph' ? '#explore' : linkTo('graph', '#explore'); return href && { ...tt, href }; }
    return { ...tt, href: page === 'rhizome' ? `#${tt.id}` : linkTo('rhizome', `#${tt.id}`) };
  }).filter(Boolean);
}
