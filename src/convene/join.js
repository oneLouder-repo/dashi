import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Wordmark } from '../ui/Wordmark.js';
import { endOf } from '../platform/convene.js';
import { locale, t } from '../i18n/index.js';

/**
 * A guest's way in (Convene, alpha 0.6): join.html?id=<eventId> at the host's
 * own address. No account: a name, an email and a yes to the host keeping
 * them for this event. Only events open to anyone show here.
 */
const app = document.querySelector('#app');
const id = new URLSearchParams(location.search).get('id') ?? '';
const at = (s) => new Date(`${s}:00`);
const day = (s) => at(s).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const time = (s) => at(s).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

const frame = (...kids) => app.replaceChildren(h('div', { class: 'jn' }, h('header', { class: 'jn-head' }, Wordmark(20)), h('section', { class: 'jn-card' }, ...kids)));

async function start() {
  let e;
  try {
    const res = await fetch(`/api/convene/public?id=${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? t('learn.join.noSuchEvent'));
    e = await res.json();
  } catch (err) { return frame(h('h1', {}, t('learn.join.thisEventIsntHere')), h('p', { class: 'jn-note' }, t('learn.join.checkTheLinkWithWhoever', { message: err.message }))); }
  document.title = `${e.title} · ${e.host.name}`;
  const end = endOf(e);
  const name = h('input', { class: 'input input-sm', name: 'jn-name', autocomplete: 'name', required: true });
  const email = h('input', { class: 'input input-sm', type: 'email', name: 'jn-email', autocomplete: 'email', required: true });
  const consent = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'jn-consent' });
  const status = h('p', { class: 'jn-note', 'aria-live': 'polite' });
  const full = e.seatsLeft === 0 || e.guestSeatsLeft === 0;
  frame(
    h('small', { class: 'jn-host' }, e.host.name),
    h('h1', {}, e.title),
    h('p', { class: 'jn-when' }, icon('calendar', 16), h('span', {}, day(e.start), h('br'), `${time(e.start)}${end ? ` ${t('learn.tpl.toTime', { time: time(end) })}` : ''}${e.tz ? ` (${e.tz})` : ''}`)),
    e.place && h('p', { class: 'jn-when' }, icon('pin', 16), h('span', {}, e.place)),
    e.about && h('div', { class: 'jn-about' }, e.about.split(/\n{2,}/).map((p) => h('p', {}, p))),
    !e.open ? h('p', { class: 'jn-note' }, t('learn.join.signUpHasClosed'))
      : full ? h('p', { class: 'jn-note' }, t('learn.join.thisEventIsFullAsk'))
        : h('form', { class: 'jn-form', onsubmit: async (ev) => {
          ev.preventDefault();
          status.textContent = t('learn.join.signingYouUp');
          const res = await fetch('/api/convene/public/register', { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify({ id, name: name.value, email: email.value, consent: consent.checked }) });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) { status.textContent = out.error ?? t('learn.join.thatDidntWorkTryAgain'); return; }
          frame(h('small', { class: 'jn-host' }, e.host.name), h('h1', {}, t('learn.join.youreSignedUp')), h('p', {}, t('learn.join.seeYouAt', { title: e.title, date: day(e.start) })), h('p', { class: 'jn-note' }, t('learn.join.hasYourNameAndEmail', { name: e.host.name, name2: e.host.name })));
        } },
          h('h2', {}, t('learn.join.signUpAsAGuest')),
          h('label', { class: 'jn-field' }, h('span', {}, t('learn.join.yourName')), name),
          h('label', { class: 'jn-field' }, h('span', {}, t('learn.join.yourEmail')), email),
          h('label', { class: 'jn-consent' }, consent, h('span', {}, t('learn.join.mayKeepMyNameAnd', { name: e.host.name }))),
          h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, t('learn.join.signMeUp')),
          status,
          h('p', { class: 'jn-note' }, t('learn.join.alreadyOnDashiSignUp'))));
}
start();
