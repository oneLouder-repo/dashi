import { h } from '../ui/dom.js';
import { Shell } from '../ui/Shell.js';
import { loadOrg } from '../platform/docs.js';
import { canOpen } from '../plugins.js';
import { t } from '../i18n/index.js';

/**
 * Groove (a personal experiment): the page's door. Only the platform admin has it
 * (`superOnly` in plugins.js); anyone else gets a plain line and the bench never loads.
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'groove', org });
const app = document.querySelector('#app');
app.classList.add('frame', 'gv-app');
const main = h('section', { class: 'palette-main gv-main' });
app.replaceChildren(main);

if (canOpen(org, 'groove')) await import('./bench.js');
else main.append(h('p', { class: 'gv-closed' }, t('groove.closed')));
