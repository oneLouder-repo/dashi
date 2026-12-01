import { h } from './dom.js';
import { icon } from './icons.js';
import { RippleMark } from './Wordmark.js';
import { enabledPlugins, orderPlugins, canOpen, orgUses, currentWho, toneFor, topOf, PLUGINS } from '../plugins.js';
import { ROLES, initials } from '../platform/org.js';
import { orgLogoUrl, markOnDocs } from '../platform/orgMark.js';
import { monogramColours } from './avatars.js';
import { FeedbackButton, version } from './Support.js';
import { NetLight } from './netlight.js';
import { toast } from './toast.js';
import { uiAlert, uiPrompt } from './dialog.js';
import { SearchBox, wireSearchKey } from './SearchBox.js';
import { setPlugin } from './crumbs.js';
import { LanguageSwitch } from './LanguageSwitch.js';
import { session } from '../platform/storage.js';
import { orgList, openOrg, createOrg, currentUser, signInAs, can, signOut, signedInUser, platformUrl } from '../platform/session.js';
import { t } from '../i18n/index.js';

/**
 * The header shared by every page, in two rows:
 *
 *   top    the dashi mark (with the server-call light, for the platform
 *          admin), the open organisation, then search, help and your profile (which holds the organisation
 *          switcher, settings, "view as" and sign out)
 *   bar    the org's plugins, each with its icon and full name (the open
 *          one is lit; nothing changes size when you switch)
 *
 * Accounts are mocked locally: "Sign in as" picks a staff record, so you
 * can see the platform as anyone.
 */
export function Shell(el, { current, org }) {
  const me = currentUser(org);
  const role = ROLES.find((r) => r.id === me?.roleId);
  const account = signedInUser();
  // A sub-plugin's pages belong to its parent: the parent's tab is lit and its colour used.
  const home = topOf(current);
  const link = (id, href, label, iconName) => {
    const on = id === home;
    return h('a', { href, class: `shell-link${on ? ' active' : ''}`, style: `--tone:${toneFor(id)}`, 'aria-current': on ? 'page' : null },
      icon(iconName, 18), h('span', {}, label));
  };
  const orgs = orgList();
  const switcher = orgs.length > 1 || can.manageOrgs();

  // The page takes its plugin's colour (buttons, links, highlights).
  document.body.dataset.plugin = current;
  document.body.style.setProperty('--color-primary', toneFor(home));
  el.classList.add('shell');
  el.replaceChildren(
    h('div', { class: 'shell-top' },
      h('a', { class: 'shell-home', href: 'index.html', title: t('shell.shell.dashiHome') }, RippleMark(30), h('span', { class: 'shell-word' }, 'dashi'), StageBadge()),
      // The server-call light: for the platform admin only, a bare light beside the logo (click for the recent calls).
      account?.isSuper && (netLight ??= NetLight({ compact: true })),
      h('span', { class: 'shell-slash', 'aria-hidden': 'true' }, '/'),
      h('a', { class: 'shell-orgname', href: 'org.html', title: t('shell.shell.orgSettingsOf', { org: org.name }) }, org.name),
      h('span', { class: 'shell-gap' }),
      SearchBox(org),
      h('a', { class: `shell-icon${current === 'help' ? ' active' : ''}`, href: 'help.html', 'aria-label': t('shell.shell.help'), 'data-tip': t('shell.shell.help') }, icon('question', 19)),
      LanguageSwitch(),
      h('details', { class: 'dropdown dropdown-end shell-user' },
        // Named by hidden text, not aria-label, so the name and what shows never disagree (the initials are aria-hidden).
        h('summary', { title: t('shell.shell.yourProfile') }, Avatar(me, 30), h('span', { class: 'sr-only' }, t('shell.shell.yourProfileAndOrganisations'))),
        h('ul', { class: 'menu dropdown-content shell-menu' },
          h('li', { class: 'shell-me' }, h('div', {}, Avatar(me, 36), h('span', {}, h('strong', {}, me?.name ?? t('shell.shell.notSignedIn')), h('small', {}, [role?.label, account?.email].filter(Boolean).join(' · '))))),
          h('li', {}, h('a', { href: 'me.html' }, icon('person', 16), t('shell.shell.myProfileAndWork'))),
          h('li', {}, h('a', { href: 'org.html' }, icon('settings', 16), t('shell.shell.organisationSettings'))),
          switcher && [
            h('li', { class: 'menu-title' }, account?.isSuper ? t('shell.shell.organisationsPlatformAdmin') : t('shell.shell.organisations')),
            orgs.map((o) => h('li', {}, h('button', { class: o.id === org.id ? 'menu-active' : '', onclick: () => o.id !== org.id && openOrg(o.id) }, h('span', { class: 'shell-org-dot' }, initials(o.name)), o.name))),
            can.manageOrgs() && (platformUrl()
              ? h('li', {}, h('a', { href: platformUrl() }, icon('shield', 16), t('shell.shell.platformAdmin')))
              : h('li', {}, h('button', { onclick: async () => {
                  const name = await uiPrompt(t('shell.shell.nameOfTheNewOrganisation'), '', { title: t('shell.shell.newOrganisation2'), ok: t('shell.shell.create') });
                  if (name?.trim()) { createOrg(name.trim()); location.assign('org.html'); }
                } }, icon('plus', 16), t('shell.shell.newOrganisation')))),
          ],
          can.viewAs() && [
            h('li', { class: 'menu-title' }, account ? t('shell.shell.viewAsToSeeWhat') : t('shell.shell.signInAsMockAccounts')),
            Object.values(org.staff).sort((a, b) => a.name.localeCompare(b.name)).map((s) =>
              h('li', {}, h('button', { class: s.id === me?.id ? 'menu-active' : '', onclick: async () => {
                try { await signInAs(org.id, s.id); location.reload(); } catch (err) { uiAlert(err.message, { title: t('shell.shell.couldntSwitch') }); }
              } }, Avatar(s, 20), s.name)))],
          can.signOut() && h('li', { class: 'shell-out' }, h('button', { onclick: signOut }, icon('swap', 16), t('shell.shell.signOut')))))),
    PluginBar(org, link),
  );
  wireSearchKey();
  RoleGate(org, current, role);
  setPlugin(current);
  // Pages draw the header again on every change; the listeners below go on once.
  if (wired) return;
  wired = true;
  FeedbackButton();
  if (session()?.staging) StagingBanner();
  if (session()?.banner) MaintenanceBanner(session().banner);
  if (session()?.legalDue?.length) LegalPrompt(session().legalDue);
  // The "confirm your email" note is paused until Dashi goes live (VerifyNote below).
  SkipLink(); // last, so it lands first in the page
  // A small note in the bottom-left corner when a change is saved, or when it couldn't be.
  // "Saved" shows on the save light in the header; a failure also gets a note.
  window.addEventListener('toolbox:save-failed', (e) => toast(t('shell.notSaved', { why: e.detail.why }), 'error'));
  window.addEventListener('toolbox:save-conflict', (e) => conflictBanner(e.detail));
  // Close a menu when clicking elsewhere.
  document.addEventListener('click', (e) => {
    for (const d of document.querySelectorAll('.shell details[open]')) if (!d.contains(e.target)) d.open = false;
  });
}
let wired = false;
let netLight = null;

/**
 * The plugin bar keeps to one row. Plugins that don't fit go into a
 * "More" menu at its end, as a grid of tiles; the plugin you're in always
 * stays on the bar (it takes the last place that fits). It is measured
 * again whenever the bar changes width, so it works at any screen size and
 * with any number of plugins switched on.
 */
export function PluginBar(org, link) {
  const plugins = orderPlugins(org, enabledPlugins(org).filter((p) => p.nav !== false && !p.parent));
  const links = plugins.map((p) => link(p.id, p.href, p.name, p.icon));
  const tiles = h('div', { class: 'shell-more-grid' });
  const count = h('b', { class: 'shell-more-count' });
  const more = h('details', { class: 'dropdown dropdown-end shell-more' },
    h('summary', { class: 'shell-link', style: '--tone:#5b6270', title: t('shell.shell.morePlugins'), 'aria-label': t('shell.shell.morePlugins') }, icon('sec-plugins', 18), h('span', {}, t('shell.shell.more')), count),
    h('div', { class: 'dropdown-content shell-more-menu' },
      h('p', { class: 'shell-more-title' }, t('shell.shell.morePlugins')),
      tiles,
      h('a', { class: 'shell-more-manage', href: 'org.html#plugins' }, icon('settings', 15), t('shell.shell.organisationPlugins'))));
  const nav = h('nav', { class: 'shell-bar', 'aria-label': t('shell.shell.plugins') },
    link('home', 'index.html', t('shell.home'), 'sec-home'),
    h('span', { class: 'shell-bar-sep', 'aria-hidden': 'true' }),
    links, more);
  const fits = () => nav.scrollWidth <= nav.clientWidth + 1;
  const fit = () => {
    if (!nav.isConnected || !nav.clientWidth) return;
    for (const a of links) a.hidden = false;
    more.hidden = true;
    if (fits()) return;
    more.hidden = false;
    const active = links.find((a) => a.classList.contains('active'));
    // Hide from the end, keeping the plugin you're in.
    for (let i = links.length - 1; i >= 0 && !fits(); i--) if (links[i] !== active) links[i].hidden = true;
    // Still too wide (a very narrow screen): the active one goes last of all.
    if (!fits() && active) active.hidden = true;
    const hidden = plugins.filter((_, i) => links[i].hidden);
    count.textContent = hidden.length;
    tiles.replaceChildren(...hidden.map((p) => link(p.id, p.href, p.name, p.icon)));
    more.querySelector('summary').classList.toggle('holds-active', !!active?.hidden);
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => requestAnimationFrame(fit)).observe(nav);
  requestAnimationFrame(fit);
  document.fonts?.ready?.then(fit);
  return nav;
}

/**
 * A plugin this person can't open: switched off for the org, inside a
 * parent that is off, or left out of their role or for them alone
 * (Organisation → Plugins). Say so kindly over the page, with a way home.
 * The server already withholds the plugin's documents (platform/access.js).
 */
function RoleGate(org, current, role) {
  const p = PLUGINS.find((x) => x.id === current);
  const blocked = p && !p.core && !canOpen(org, p.id);
  document.querySelector('.role-gate')?.remove();
  if (!blocked) return;
  const forOrg = !orgUses(org, p.id);
  const forMe = !forOrg && org.pluginPeople?.[p.id]?.[currentWho(org).staffId] === false;
  document.body.append(h('div', { class: 'role-gate', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'role-gate-title' },
    h('div', { class: 'role-gate-card', style: `--tone:${p.tone}` },
      h('span', { class: 'role-gate-icon', 'aria-hidden': 'true' }, icon(p.icon, 26)),
      h('h1', { id: 'role-gate-title' }, forOrg ? t('shell.gate.offTitle', { plugin: p.name }) : t('shell.gate.notYoursTitle', { plugin: p.name })),
      h('p', {}, forOrg
        ? t('shell.gate.offBody', { plugin: p.name })
        : forMe ? t('shell.gate.offForYou', { plugin: p.name })
        : role?.label ? t('shell.gate.notInRole', { plugin: p.name, role: role.label }) : t('shell.gate.notInYourRole', { plugin: p.name })),
      h('a', { class: 'btn btn-primary', href: 'index.html' }, t('shell.shell.backToYourDashboard')))));
}

/** For keyboards: the first Tab stop jumps past the header to the page's main content. */
function SkipLink() {
  const main = document.querySelector('main');
  if (!main) return;
  if (!main.id) main.id = 'main';
  if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
  document.body.prepend(h('a', { class: 'skip-link', href: `#${main.id}` }, t('shell.shell.skipToContent')));
}

/** "alpha" beside the wordmark, and the version number after it while Dashi is in alpha or beta. */
function StageBadge() {
  const v = version();
  const stage = /alpha|beta/.exec(v)?.[0];
  if (!stage) return null;
  const title = t('shell.shell.stageTitle', { version: v });
  return [h('span', { class: 'stage-badge', title }, stage), h('span', { class: 'stage-ver', title }, v.replace(/-?(alpha|beta).*$/, ''))];
}

/** A test server says so on every page. */
function StagingBanner() {
  document.body.prepend(h('div', { class: 'staging-banner', role: 'note' },
    h('strong', {}, t('shell.shell.testServer')), t('shell.shell.dataHereIsForTesting'),
    h('a', { href: 'help.html#alpha' }, t('shell.shell.testingGuide'))));
}

/** The platform admin's maintenance or incident notice (Platform admin → Health). */
function MaintenanceBanner({ text, level }) {
  document.body.prepend(h('div', { class: `maint-banner maint-${level}`, role: 'status' }, icon(level === 'warning' ? 'alert' : 'info', 15), h('span', {}, text)));
}

/** New terms or privacy policy: ask once, with links to read them. */
function LegalPrompt(due) {
  const names = { terms: t('shell.legal.terms'), privacy: t('shell.legal.privacy') };
  const bar = h('div', { class: 'legal-prompt', role: 'dialog', 'aria-label': t('shell.shell.updatedTerms') },
    h('span', {}, t('shell.shell.weveUpdatedOur'), due.map((d, i) => [i ? t('shell.legal.and') : '', h('a', { href: `/legal.html?doc=${d.kind}`, target: '_blank' }, names[d.kind] ?? d.kind)]), t('shell.legal.pleaseAccept')),
    h('button', { class: 'btn btn-sm btn-primary', onclick: async () => {
      const res = await fetch('/api/legal/accept', { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: '{}' });
      if (res.ok) bar.remove(); else toast(t('shell.shell.thatDidntSaveTryAgain'), 'error');
    } }, t('shell.shell.iAccept')));
  document.body.append(bar);
}


/** Someone else saved the same document: say so until the page is reloaded. */
function conflictBanner({ why }) {
  if (document.querySelector('.conflict-banner')) return;
  document.body.append(h('div', { class: 'alert alert-warning conflict-banner', role: 'alert' },
    h('span', {}, why ?? t('shell.shell.someoneElseSavedChangesHere')),
    h('button', { class: 'btn btn-sm', onclick: () => location.reload() }, t('shell.shell.reload'))));
}

/**
 * A person's picture, or their initials as a monogram: deep type on a pale
 * wheel tint picked by name (always at least 4.5:1, see src/ui/avatars.js).
 */
export function Avatar(person, size = 28) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px`;
  if (person?.avatar) return h('img', { class: 'avatar-img', src: person.avatar, alt: '', width: size, height: size, decoding: 'async', style });
  const c = monogramColours(person?.name ?? '');
  return h('span', { class: 'avatar-initials', style: `${style};background:${c.bg};color:${c.fg};--avatar-ring:${c.ring}`, 'aria-hidden': 'true' }, initials(person?.name));
}

/** The org's logo, or the mark drawn from its name (see platform/orgMark.js). */
export function Logo(org, size = 28) {
  const style = `width:${size}px;height:${size}px`;
  return h('img', { class: `logo-img${org.logo ? '' : ' logo-mark'}`, src: orgLogoUrl(org), alt: t('shell.logoOf', { org: org.name }), width: size, height: size, style });
}

/**
 * The small mark on the back of a document or report: the org's logo (or
 * drawn mark) and its name. Null when the org turned it off in its profile.
 */
export function BackMark(org) {
  if (!org || !markOnDocs(org)) return null;
  return h('div', { class: 'back-mark' }, h('img', { src: orgLogoUrl(org), alt: t('shell.logoOf', { org: org.name }), height: 32 }), h('span', {}, org.name));
}

export { toast } from './toast.js';
