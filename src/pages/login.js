import { h } from '../ui/dom.js';
import { Wordmark } from '../ui/Wordmark.js';
import { initials } from '../platform/org.js';
import { monogramColours } from '../ui/avatars.js';
import { t } from '../i18n/index.js';

const monogramStyle = (name, size) => { const c = monogramColours(name); return `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;background:${c.bg};color:${c.fg};--avatar-ring:${c.ring}`; };

/**
 * Sign in to the hosted platform: with Google, with an email and password,
 * or (on a test server with dev sign-in on) as anyone, to see the platform
 * as they do. Afterwards it goes back to ?next=.
 */
const app = document.querySelector('#app');
const next = new URLSearchParams(location.search).get('next') || '/';
const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify(body) });

let options;
try {
  const res = await fetch('/api/auth/options');
  if (!res.ok) throw new Error();
  options = await res.json();
} catch {
  app.replaceChildren(h('div', { class: 'login-box card' },
    h('h1', {}, t('auth.login.signInNeedsTheServer')),
    h('p', {}, t('auth.login.thisCopyIsRunningWithout'), h('a', { href: 'index.html' }, t('auth.login.openTheDashboard')), '.')));
  throw new Error(t('auth.login.noServer'));
}

/** A letter in each provider's colour, beside its name (no logos to license). */
const MARKS = { google: 'G', facebook: 'f', microsoft: '⊞' };

const message = h('p', { class: 'login-error', role: 'alert' });
const email = h('input', { class: 'input w-full', type: 'email', name: 'email', autocomplete: 'username', required: true, placeholder: t('auth.login.youExampleOrg') });
const password = h('input', { class: 'input w-full', type: 'password', name: 'password', autocomplete: 'current-password', required: true });

app.replaceChildren(h('div', { class: 'login-wrap' },
  h('div', { class: 'login-box card' },
    h('p', { class: 'eyebrow' }, Wordmark(20)),
    h('h1', {}, options.org ? t('auth.signInTo', { org: options.org.name }) : t('auth.login.signIn')),
    // Signed out for being idle (src/platform/idle.js): say why, kindly.
    new URLSearchParams(location.search).get('idle') === '1' && h('p', { class: 'login-note', role: 'status' }, t('auth.login.youWereSignedOutBecause')),
    (options.providers ?? []).map((p) => h('a', { class: `btn w-full provider-btn provider-${p.id}`, href: `/auth/${p.id}?next=${encodeURIComponent(safeNext)}` },
      h('span', { class: 'provider-mark', 'aria-hidden': 'true' }, MARKS[p.id] ?? p.label[0]), t('auth.continueWith', { provider: p.label }))),
    options.providers?.length > 0 && h('div', { class: 'divider' }, t('auth.or')),
    h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault();
      message.textContent = '';
      const res = await post('/api/auth/password', { email: email.value, password: password.value });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.needCode) CodeStep();
      else if (res.ok) location.assign(safeNext);
      else message.textContent = out.error ?? (out.needsActivation ? t('auth.login.activateResent') : t('auth.didntWork'));
    } },
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.login.email')), email),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.login.password')), password),
      message,
      h('button', { class: 'btn btn-primary w-full', type: 'submit' }, t('auth.login.signIn')),
      h('p', { class: 'small' }, h('a', { href: '/reset.html' }, t('auth.login.forgotYourPassword')))),
    h('p', { class: 'login-first' }, h('a', { href: '#first', onclick: (e) => { e.preventDefault(); FirstStep(); } }, t('auth.first.link'))),
    h('p', { class: 'muted small' }, t('auth.login.noAccountYourOrganisationsAdmin'))),
  options.dev && DevLogin(options, safeNext),
));
email.focus();
if (location.hash === '#first') FirstStep();

/**
 * First sign-in for an account an admin made (alpha 0.9, stage 7): name and a
 * password, then an activation email. The account works once its link is clicked.
 */
function FirstStep() {
  const box = document.querySelector('.login-box');
  const before = [...box.childNodes];
  const err = h('p', { class: 'login-error', role: 'alert' });
  const mail = h('input', { class: 'input w-full', type: 'email', autocomplete: 'username', required: true, value: email.value, placeholder: t('auth.login.youExampleOrg') });
  const name = h('input', { class: 'input w-full', type: 'text', autocomplete: 'name', required: true, maxlength: 120 });
  const pass = h('input', { class: 'input w-full', type: 'password', autocomplete: 'new-password', required: true, minlength: 10, 'aria-describedby': 'first-hint' });
  const back = () => { box.replaceChildren(...before); history.replaceState(null, '', location.pathname + location.search); email.focus(); };
  box.replaceChildren(
    h('p', { class: 'eyebrow' }, Wordmark(20)),
    h('h1', {}, options.org ? t('auth.first.titleOrg', { org: options.org.name }) : t('auth.first.title')),
    h('p', { class: 'muted' }, t('auth.first.intro')),
    h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      const res = await post('/api/auth/activate', { email: mail.value, name: name.value, password: pass.value });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { err.textContent = out.error ?? t('auth.didntWork'); return; }
      box.replaceChildren(
        h('p', { class: 'eyebrow' }, Wordmark(20)),
        h('h1', {}, t('auth.first.sentTitle')),
        h('p', {}, t('auth.first.sent', { email: mail.value.trim() })),
        !out.mail && h('p', { class: 'login-note', role: 'status' }, t('auth.first.noMail')),
        h('p', { class: 'muted small' }, t('auth.first.notThere')),
        h('p', { class: 'small' }, h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); back(); } }, t('auth.first.back'))));
    } },
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.login.email')), mail),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.first.name')), name),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.first.newPassword')), pass, h('small', { id: 'first-hint', class: 'muted' }, t('auth.first.passwordHint'))),
      err,
      h('button', { class: 'btn btn-primary w-full', type: 'submit' }, t('auth.first.submit'))),
    h('p', { class: 'small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); back(); } }, t('auth.first.back'))));
  (mail.value ? name : mail).focus();
}

/**
 * Two-step sign-in: after the password (or Google), a six-digit code from
 * the person's authenticator app. Until it is typed, the session has no
 * admin rights.
 */
function CodeStep() {
  const code = h('input', { class: 'input w-full code-input', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '[0-9 ]*', required: true, placeholder: '123456', 'aria-label': t('auth.login.sixDigitCode') });
  const err = h('p', { class: 'login-error', role: 'alert' });
  document.querySelector('.login-box').replaceChildren(
    h('p', { class: 'eyebrow' }, Wordmark(20)),
    h('h1', {}, t('auth.login.twoStepSignIn')),
    h('p', { class: 'muted' }, t('auth.login.typeTheSixDigitCode')),
    h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      const res = await post('/api/auth/code', { code: code.value });
      if (res.ok) location.assign(safeNext.startsWith('/login.html') ? '/' : safeNext);
      else err.textContent = (await res.json().catch(() => ({}))).error ?? t('auth.didntWork');
    } }, code, err, h('button', { class: 'btn btn-primary w-full', type: 'submit' }, t('auth.login.continue'))),
    h('p', { class: 'muted small' }, t('auth.login.lostYourPhoneAskAnother')));
  code.focus();
}
if (new URLSearchParams(location.search).get('code') === '1') {
  fetch('/api/session').then((r) => r.json()).then((s) => { if (s.needsCode) CodeStep(); else if (s.user) location.assign(safeNext); }).catch(() => {});
}

/**
 * Test sign-in (dev and staging servers): everyone, grouped so a tester can
 * pick a role quickly. The platform admin first, then this org's people by
 * role, then each other org, folded. A search box narrows all of it.
 */
function DevLogin(options, next) {
  const ORDER = ['admin', 'lead', 'staff', 'board', 'guest', 'viewer'];
  const ROLE_LABEL = { admin: t('auth.roles.admin'), lead: t('auth.roles.lead'), staff: t('auth.roles.staff'), board: t('auth.roles.board'), guest: t('auth.roles.guest'), viewer: t('auth.roles.viewer') };
  const here = options.org?.id;
  const person = (u, role) => h('li', { 'data-search': `${u.name} ${u.email} ${(u.orgs ?? []).join(' ')}`.toLowerCase() },
    h('button', { class: 'dev-user', onclick: async () => {
      const res = await post('/api/auth/dev', { userId: u.id });
      if (res.ok) location.assign(next);
    } },
      h('span', { class: 'avatar-initials', 'aria-hidden': 'true', style: monogramStyle(u.name, 30) }, initials(u.name)),
      h('span', {}, h('strong', {}, u.name, u.isSuper && h('span', { class: 'badge badge-sm badge-primary', style: 'margin-left:6px' }, t('auth.login.platformAdmin')),
        role && h('span', { class: 'badge badge-sm badge-ghost', style: 'margin-left:6px' }, role)),
        h('small', {}, [u.email, ...((u.orgs ?? []).length > 1 ? u.orgs : [])].join(' · ')))));
  const supers = options.dev.filter((u) => u.isSuper);
  const orgs = new Map();
  for (const u of options.dev) for (const m of u.memberships ?? []) {
    if (!orgs.has(m.orgId)) orgs.set(m.orgId, { name: m.org, people: [] });
    orgs.get(m.orgId).people.push({ u, role: m.role });
  }
  const byRole = (people) => ORDER.map((r) => {
    const group = people.filter((p) => p.role === r).sort((a, b) => a.u.name.localeCompare(b.u.name));
    return group.length > 0 && [h('li', { class: 'dev-role' }, `${ROLE_LABEL[r]} (${group.length})`), group.map((p) => person(p.u, r))];
  });
  const sections = [
    supers.length > 0 && h('ul', { class: 'dev-users' }, supers.map((u) => person(u))),
    here && orgs.has(here) && h('details', { class: 'dev-org', open: true },
      h('summary', {}, t('auth.here', { org: orgs.get(here).name })), h('ul', { class: 'dev-users' }, byRole(orgs.get(here).people))),
    [...orgs].filter(([id]) => id !== here).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([, o]) =>
      h('details', { class: 'dev-org', open: !here },
        h('summary', {}, `${o.name} (${o.people.length})`), h('ul', { class: 'dev-users' }, byRole(o.people)))),
  ];
  const list = h('div', { class: 'dev-groups' }, sections);
  const search = h('input', { class: 'input input-sm w-full', type: 'search', placeholder: t('auth.login.findAPersonEmailOr'), 'aria-label': t('auth.login.findATestPerson'),
    oninput: () => {
      const tt = search.value.trim().toLowerCase();
      for (const li of list.querySelectorAll('li[data-search]')) li.hidden = !!tt && !li.dataset.search.includes(tt);
      for (const d of list.querySelectorAll('details')) { if (tt) d.open = !!d.querySelector('li[data-search]:not([hidden])'); }
    } });
  return h('section', { class: 'login-box card dev-login' },
    h('h2', {}, t('auth.login.testSignIn')),
    h('p', { class: 'muted small' }, t('auth.login.thisIsATestServer')),
    search, list);
}
