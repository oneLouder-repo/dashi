import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Wordmark } from '../ui/Wordmark.js';
import { summaryOf } from '../learning/badges.js';
import { t } from '../i18n/index.js';

/**
 * The public check page for a Dashi badge (alpha 0.8, stage 2): badge.html?id=<badge> on any
 * Dashi address. No sign-in. It asks the server to check the signature against the platform's
 * public key and says, in plain words, whether the badge is real, what it was for and who
 * vouched for it. It never shows who earned it: the badge names them only by a hashed email.
 */
const app = document.querySelector('#app');
const id = new URLSearchParams(location.search).get('id') ?? '';
const frame = (...kids) => app.replaceChildren(h('div', { class: 'cw bdg' }, h('header', { class: 'cw-top' }, Wordmark(20), h('span', { class: 'cw-top-label' }, t('learn.main.badgeCheck'))), ...kids));

async function main() {
  if (!/^bdg_[\w-]+$/.test(id)) return frame(h('p', { class: 'lx-note' }, t('learn.main.thisLinkDoesntPointTo')));
  frame(h('p', { class: 'lx-note' }, t('learn.main.checking')));
  let b;
  try {
    const res = await fetch(`/api/badges/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No badge with that address');
    b = await res.json();
  } catch (e) { return frame(h('p', { class: 'lx-note' }, e.message)); }
  const s = summaryOf(b.credential);
  const state = b.check.ok ? 'good' : b.check.signed ? 'back' : 'bad';
  const verdict = {
    good: [icon('check', 18), 'This badge is real. Dashi signed it, and nothing in it has changed since.'],
    back: [icon('alert', 18), `This badge was signed by Dashi, but ${b.check.why.charAt(0).toLowerCase()}${b.check.why.slice(1)}${b.revoked?.reason ? `: ${b.revoked.reason}` : ''}.`],
    bad: [icon('alert', 18), `This badge doesn’t check out. ${b.check.why}.`],
  }[state];
  frame(
    h('p', { class: `bdg-verdict ${state}`, role: 'status' }, ...verdict),
    h('article', { class: 'ln-bdg got bdg-card' },
      h('div', { class: 'ln-bdg-seal', 'aria-hidden': 'true' }, icon('seal', 34)),
      h('div', { class: 'ln-bdg-text' },
        h('h1', {}, s.name),
        s.from && h('p', { class: 'ln-bdg-from' }, t('learn.main.fromSignedByOn', { from: s.from, issuer: s.issuer, issuedOn: s.issuedOn })),
        s.description && h('p', {}, s.description),
        s.criteria && h('p', {}, h('b', {}, t('learn.main.whatItTook')), s.criteria),
        s.skills.length > 0 && h('p', { class: 'ln-bdg-skills' }, s.skills.map((k) => h('span', { class: 'ln-chip' }, k))))),
    h('details', { class: 'bdg-tech' }, h('summary', {}, t('learn.main.forTheTechnicallyMinded')),
      h('p', {}, t('learn.main.anOpenBadges30'),
        h('a', { href: '/api/badges/key' }, '/api/badges/key'), t('learn.main.andTheIssuerAt'), h('a', { href: '/api/badges/issuer' }, '/api/badges/issuer'), '.'),
      h('pre', {}, JSON.stringify(b.credential, null, 2))));
}
main();
