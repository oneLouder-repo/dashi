import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Wordmark } from '../ui/Wordmark.js';
import { endOf } from '../platform/convene.js';
import { locale } from '../i18n/index.js';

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
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'No such event');
    e = await res.json();
  } catch (err) { return frame(h('h1', {}, 'This event isn’t here'), h('p', { class: 'jn-note' }, `${err.message}. Check the link with whoever sent it.`)); }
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
    h('p', { class: 'jn-when' }, icon('calendar', 16), h('span', {}, day(e.start), h('br'), `${time(e.start)}${end ? ` to ${time(end)}` : ''}${e.tz ? ` (${e.tz})` : ''}`)),
    e.place && h('p', { class: 'jn-when' }, icon('pin', 16), h('span', {}, e.place)),
    e.about && h('div', { class: 'jn-about' }, e.about.split(/\n{2,}/).map((p) => h('p', {}, p))),
    !e.open ? h('p', { class: 'jn-note' }, 'Sign-up has closed.')
      : full ? h('p', { class: 'jn-note' }, 'This event is full. Ask the host about a waiting list.')
        : h('form', { class: 'jn-form', onsubmit: async (ev) => {
          ev.preventDefault();
          status.textContent = 'Signing you up…';
          const res = await fetch('/api/convene/public/register', { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify({ id, name: name.value, email: email.value, consent: consent.checked }) });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) { status.textContent = out.error ?? 'That didn’t work. Try again in a moment.'; return; }
          frame(h('small', { class: 'jn-host' }, e.host.name), h('h1', {}, 'You’re signed up'), h('p', {}, `See you at ${e.title}, ${day(e.start)}.`), h('p', { class: 'jn-note' }, `${e.host.name} has your name and email for this event, and sends the details. You haven’t joined ${e.host.name} or made an account.`));
        } },
          h('h2', {}, 'Sign up as a guest'),
          h('label', { class: 'jn-field' }, h('span', {}, 'Your name'), name),
          h('label', { class: 'jn-field' }, h('span', {}, 'Your email'), email),
          h('label', { class: 'jn-consent' }, consent, h('span', {}, `${e.host.name} may keep my name and email to run this event and send me its details.`)),
          h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, 'Sign me up'),
          status,
          h('p', { class: 'jn-note' }, 'Already on Dashi? Sign up from Convene in your own organisation instead.')));
}
start();
