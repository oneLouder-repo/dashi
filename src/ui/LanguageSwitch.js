import { h } from './dom.js';
import { t, currentLanguage, languageChoices, setLanguage, platformChoices, orgLanguageSettings } from '../i18n/index.js';
import { toast } from './toast.js';

/**
 * Language controls (alpha 0.9).
 *
 *   LanguageSwitch()        the header's "EN | FR": one button per language the
 *                           org allows (a menu past three). Nothing when there's one.
 *   LanguagePicker()        a labelled select for Me.
 *   OrgLanguages(org, set)  the org admin's settings: the default and the list.
 *
 * Picking a language saves it with the person's account and reloads the page.
 */
const pick = async (id) => {
  if (id === currentLanguage()) return;
  try { await setLanguage(id); } catch (err) { toast(err.message, 'error'); }
};

export function LanguageSwitch() {
  const langs = languageChoices();
  if (langs.length < 2) return null;
  const now = currentLanguage();
  if (langs.length > 3) {
    return h('select', { class: 'select select-xs shell-lang-select', 'aria-label': t('shell.lang.choose'), onchange: (e) => pick(e.target.value) },
      langs.map((l) => h('option', { value: l.id, selected: l.id === now, lang: l.id }, l.name)));
  }
  return h('div', { class: 'shell-lang', role: 'group', 'aria-label': t('shell.lang.choose') },
    langs.map((l) => h('button', { type: 'button', class: `shell-lang-btn${l.id === now ? ' on' : ''}`, lang: l.id, 'aria-pressed': String(l.id === now), title: l.name, onclick: () => pick(l.id) }, l.id.toUpperCase())));
}

export function LanguagePicker() {
  const langs = languageChoices();
  if (langs.length < 2) return null;
  const now = currentLanguage();
  return h('label', { class: 'lang-picker' }, h('span', {}, t('shell.lang.label')),
    h('select', { class: 'select select-sm', onchange: (e) => pick(e.target.value) },
      langs.map((l) => h('option', { value: l.id, selected: l.id === now, lang: l.id }, l.name))));
}

/** The org admin's language settings, saved into the org document with `set(key, value)`. */
export function OrgLanguages(org, set, { canEdit = true } = {}) {
  const offered = platformChoices();
  const cur = orgLanguageSettings(org);
  const save = (next) => set('languages', next);
  const toggle = (id, on) => {
    const allowed = offered.map((l) => l.id).filter((x) => (x === id ? on : cur.allowed.includes(x)));
    if (!allowed.length) return toast(t('shell.lang.needOne'), 'error');
    save({ default: allowed.includes(cur.default) ? cur.default : allowed[0], allowed });
  };
  return h('section', { class: 'panel org-languages' },
    h('h2', {}, t('shell.lang.orgTitle')),
    h('p', { class: 'muted' }, t('shell.lang.orgLede')),
    offered.length < 2 && h('p', { class: 'muted small' }, t('shell.lang.onlyOne')),
    h('fieldset', { class: 'org-lang-list', disabled: !canEdit },
      h('legend', { class: 'small' }, t('shell.lang.allowed')),
      offered.map((l) => h('label', { class: 'label org-lang-row' },
        h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: cur.allowed.includes(l.id), onchange: (e) => toggle(l.id, e.target.checked) }),
        h('span', { lang: l.id }, l.name)))),
    h('label', { class: 'field' }, h('span', { class: 'label-text' }, t('shell.lang.default')),
      h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => save({ ...cur, default: e.target.value }) },
        cur.allowed.map((id) => offered.find((l) => l.id === id)).filter(Boolean).map((l) => h('option', { value: l.id, selected: l.id === cur.default, lang: l.id }, l.name)))),
    h('p', { class: 'muted small' }, t('shell.lang.orgNote')));
}
