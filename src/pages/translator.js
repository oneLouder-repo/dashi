import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { LANGUAGES } from '../i18n/languages.js';
import en from '../i18n/en/index.js';

/**
 * Platform admin → Translations (alpha 0.9 stage 10): every interface string with its
 * translation, area by area. A reviewer approves a string (the approval keeps the text it
 * approved, so a later change shows up again) or writes a note on what to fix; the notes
 * download as a CSV to fold back into the catalogues. Platform admin stays English.
 *
 *   Translator({ call })   call(method, path, body) → the platform admin's API helper
 */
const PAGE = 60;
const plain = (v) => (v == null ? '' : typeof v === 'string' ? v : Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(' / '));
const areaOf = (key) => key.split('.')[0];
const csvCell = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;

export function Translator({ call }) {
  const box = h('div', {}, h('p', { class: 'muted' }, 'Loading the catalogues…'));
  const langs = LANGUAGES.filter((l) => l.id !== 'en' && l.status !== 'building');
  const state = { lang: langs[0]?.id ?? 'fr', area: '', show: 'all', q: '', page: 0 };
  let cat = {}; let review = {};

  const loadLang = async () => {
    cat = (await import(`../i18n/${state.lang}/index.js`)).default;
    review = await call('GET', '/api/admin/translations');
    draw();
  };
  const mine = () => (review[state.lang] ??= { approved: {}, notes: {} });
  const statusOf = (key) => {
    const text = plain(cat[key]);
    if (!text) return 'missing';
    if (mine().notes[key]) return 'note';
    return mine().approved[key] === text ? 'approved' : 'draft';
  };
  const save = async (changes) => { review = await call('PUT', '/api/admin/translations', { lang: state.lang, changes }); };

  function draw() {
    const keys = Object.keys(en);
    const areas = [...new Set(keys.map(areaOf))].sort();
    const tally = (list) => list.reduce((t, k) => { t[statusOf(k)]++; return t; }, { approved: 0, draft: 0, note: 0, missing: 0 });
    const all = tally(keys);
    const pct = (t, n) => (n ? Math.round(((n - t.missing) / n) * 100) : 0);
    const q = state.q.trim().toLowerCase();
    const shown = keys.filter((k) => (!state.area || areaOf(k) === state.area)
      && (state.show === 'all' || statusOf(k) === state.show)
      && (!q || k.toLowerCase().includes(q) || plain(en[k]).toLowerCase().includes(q) || plain(cat[k]).toLowerCase().includes(q)));
    const pages = Math.max(1, Math.ceil(shown.length / PAGE));
    state.page = Math.min(state.page, pages - 1);
    const slice = shown.slice(state.page * PAGE, state.page * PAGE + PAGE);

    const areaRows = areas.map((a) => {
      const list = keys.filter((k) => areaOf(k) === a);
      const t = tally(list);
      return h('tr', { class: state.area === a ? 'on' : '' },
        h('th', { scope: 'row' }, h('button', { type: 'button', class: 'link', onclick: () => { state.area = state.area === a ? '' : a; state.page = 0; draw(); } }, a)),
        h('td', {}, String(list.length)), h('td', {}, `${pct(t, list.length)}%`), h('td', {}, String(t.approved)), h('td', {}, String(t.note)));
    });

    const row = (k) => {
      const st = statusOf(k);
      const text = plain(cat[k]);
      const note = h('input', { class: 'input input-sm w-full', value: mine().notes[k] ?? '', placeholder: 'What to fix (optional)', 'aria-label': `Note on ${k}` });
      note.addEventListener('change', async () => { await save([{ key: k, note: note.value }]); draw(); });
      const ok = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: st === 'approved', disabled: !text, 'aria-label': `Approve ${k}` });
      ok.addEventListener('change', async () => { await save([{ key: k, approved: ok.checked, text }]); draw(); });
      return h('tr', { class: `tr-${st}` },
        h('td', {}, ok),
        h('td', {}, h('code', { class: 'small' }, k), h('div', {}, plain(en[k]))),
        h('td', { lang: state.lang }, text || h('span', { class: 'muted' }, 'Not translated: English shows')),
        h('td', {}, note));
    };

    const approvePage = h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
      const changes = slice.filter((k) => statusOf(k) === 'draft').map((k) => ({ key: k, approved: true, text: plain(cat[k]) }));
      if (changes.length) { await save(changes); draw(); }
    } }, icon('check', 14), 'Approve this page');
    const download = h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => {
      const notes = Object.entries(mine().notes);
      const csv = ['key,english,translation,note', ...notes.map(([k, n]) => [k, plain(en[k]), plain(cat[k]), n].map(csvCell).join(','))].join('\n');
      const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `dashi-${state.lang}-notes.csv` });
      a.click();
    } }, icon('download', 14), `Download notes (${Object.keys(mine().notes).length})`);

    const search = h('input', { class: 'input input-sm', type: 'search', value: state.q, placeholder: 'Search keys, English or translation', 'aria-label': 'Search strings' });
    search.addEventListener('change', () => { state.q = search.value; state.page = 0; draw(); });
    const lang = h('select', { class: 'select select-sm', 'aria-label': 'Language' }, options(langs.map((l) => ({ id: l.id, label: `${l.name} (${l.english})` })), state.lang));
    lang.addEventListener('change', () => { state.lang = lang.value; loadLang(); });
    const show = h('select', { class: 'select select-sm', 'aria-label': 'Show' }, options([
      { id: 'all', label: 'Every string' }, { id: 'draft', label: 'Not yet approved' }, { id: 'note', label: 'With a note' }, { id: 'approved', label: 'Approved' }, { id: 'missing', label: 'Not translated' },
    ], state.show));
    show.addEventListener('change', () => { state.show = show.value; state.page = 0; draw(); });
    const pager = h('div', { class: 'inline-form' },
      h('button', { type: 'button', class: 'btn btn-xs', disabled: state.page === 0, onclick: () => { state.page--; draw(); } }, 'Previous'),
      h('span', { class: 'small muted' }, `Page ${state.page + 1} of ${pages} · ${shown.length} strings`),
      h('button', { type: 'button', class: 'btn btn-xs', disabled: state.page >= pages - 1, onclick: () => { state.page++; draw(); } }, 'Next'));

    box.replaceChildren(
      h('h2', {}, 'Translations'),
      h('p', { class: 'muted small cc-lede' }, 'Every interface string and its translation. Approve the ones that read well; write a note on any that need fixing, then download the notes to fold back into src/i18n. An approval keeps the text it approved, so a string that changes later asks again.'),
      h('div', { class: 'stats stats-border platform-stats' },
        h('div', { class: 'stat' }, h('div', { class: 'stat-title' }, 'Translated'), h('div', { class: 'stat-value' }, `${pct(all, keys.length)}%`), h('div', { class: 'stat-desc' }, `${keys.length - all.missing} of ${keys.length} strings`)),
        h('div', { class: 'stat' }, h('div', { class: 'stat-title' }, 'Approved'), h('div', { class: 'stat-value' }, String(all.approved)), h('div', { class: 'stat-desc' }, `${all.draft} still drafts`)),
        h('div', { class: 'stat' }, h('div', { class: 'stat-title' }, 'Notes'), h('div', { class: 'stat-value' }, String(all.note)), h('div', { class: 'stat-desc' }, 'to fold back in'))),
      h('section', { class: 'cc-card' }, h('h3', {}, 'By area'), h('p', { class: 'muted small' }, 'Pick an area to see only its strings.'),
        h('div', { class: 'table-scroll' }, h('table', { class: 'table table-sm tr-areas' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Area'), h('th', {}, 'Strings'), h('th', {}, 'Translated'), h('th', {}, 'Approved'), h('th', {}, 'Notes'))),
          h('tbody', {}, areaRows)))),
      h('section', { class: 'cc-card' },
        h('div', { class: 'inline-form tr-tools' }, lang, show, search, state.area && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => { state.area = ''; draw(); } }, `${state.area} ×`), approvePage, download),
        h('div', { class: 'table-scroll' }, h('table', { class: 'table table-sm tr-table' },
          h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr-only' }, 'Approved')), h('th', {}, 'Key and English'), h('th', {}, 'Translation'), h('th', {}, 'Note'))),
          h('tbody', {}, slice.map(row)))),
        pager));
  }

  loadLang().catch((err) => box.replaceChildren(h('p', { class: 'text-error' }, err.message)));
  return box;
}
