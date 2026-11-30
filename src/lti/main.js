import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Wordmark } from '../ui/Wordmark.js';
import { outline } from '../learning/lyceum.js';
import { Block } from '../lyceum/cwBlock.js';

/**
 * A Dashi course inside an LMS (LTI 1.3, alpha 0.8): lti.html?s=<launch token>, framed by the LMS.
 * A course link shows the course week by week, with a "Done" mark on each part; the score goes back to
 * the LMS's grade column when it has one. A teacher adding Dashi content picks a course here instead.
 * No Dashi sign-in: the launch token is the key, and it lasts a working day.
 */
const app = document.querySelector('#app');
const token = new URLSearchParams(location.search).get('s') ?? '';
const call = async (method, path, body) => {
  const res = await fetch(`/api/lti/session/${encodeURIComponent(token)}${path}`, { method, headers: { 'x-toolbox': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? 'Something went wrong');
  return out;
};
const frame = (org, ...kids) => app.replaceChildren(h('div', { class: 'cw lti' },
  h('header', { class: 'cw-top' }, Wordmark(18), h('span', { class: 'cw-top-label' }, org ? `${org} · in your LMS` : 'In your LMS')), ...kids));
const oops = (msg) => frame('', h('section', { class: 'cw-card' }, h('h1', {}, 'This can’t open'), h('p', {}, msg)));

function Course(s) {
  const done = new Set(s.done);
  const counts = new Set(s.counts);
  const status = h('p', { class: 'lti-status', role: 'status' });
  const bar = h('i', {});
  const tally = h('b', {});
  const paint = () => {
    const n = s.counts.filter((id) => done.has(id)).length;
    tally.textContent = `${n} of ${s.counts.length}`;
    bar.style.setProperty('--w', `${s.counts.length ? (n / s.counts.length) * 100 : 0}%`);
  };
  const Mark = (b) => {
    const btn = h('button', { type: 'button', class: 'btn btn-sm lti-done', 'aria-pressed': String(done.has(b.id)) },
      h('span', { class: 'lti-done-box', 'aria-hidden': 'true' }, icon('check', 13)), 'Done');
    btn.onclick = async () => {
      const on = !done.has(b.id);
      btn.disabled = true;
      try {
        const r = await call('POST', '/done', { blockId: b.id, done: on });
        done.clear(); for (const id of r.done) done.add(id);
        btn.setAttribute('aria-pressed', String(done.has(b.id)));
        paint();
        status.textContent = r.grade?.note ? `Saved here. ${r.grade.note}; it will go with your next mark.` : s.grades ? 'Saved, and sent to your grade.' : 'Saved.';
      } catch (e) { status.textContent = e.message; } finally { btn.disabled = false; }
    };
    return counts.has(b.id) ? btn : h('span', { class: 'lti-optional' }, 'Optional');
  };
  const c = s.course;
  const weeks = outline(c);
  paint();
  frame(s.org.name,
    h('section', { class: 'cw-hero' },
      h('h1', {}, c.title),
      c.subtitle && h('p', { class: 'cw-sub' }, c.subtitle),
      c.summary && h('p', { class: 'cw-summary' }, c.summary),
      h('div', { class: 'lti-progress' }, h('span', {}, tally, ' parts done'), h('span', { class: 'lti-bar', 'aria-hidden': 'true' }, bar),
        h('small', {}, s.grades ? 'Your LMS gets your score as you go.' : 'Your progress is kept for next time.')),
      status),
    weeks.length > 1 && h('nav', { class: 'cw-toc', 'aria-label': 'Weeks' }, weeks.map((w) => h('a', { href: `#w${w.week}` }, w.label))),
    weeks.map((w) => h('section', { class: 'cw-week', id: `w${w.week}` }, h('h2', {}, w.label), w.blocks.map((b) => Block(b, Mark(b), { needsNote: 'This part uses media kept in Dashi that can’t show inside the LMS yet. Ask your teacher where to find it.' })))),
    h('footer', { class: 'cw-foot' }, h('p', { class: 'cw-note' }, 'Dashi knows you only by the id your LMS gives it: no name and no email.'),
      s.returnUrl && h('p', {}, h('a', { href: s.returnUrl, target: '_top' }, 'Back to the course in your LMS'))));
}

function Picker(s) {
  const status = h('p', { class: 'lti-status', role: 'status' });
  const add = async (c) => {
    status.textContent = `Adding “${c.title}”…`;
    try {
      const r = await call('POST', '/pick', { cartridgeId: c.id });
      // The LMS wants the signed answer posted back to it as a form, in this same frame.
      const f = h('form', { method: 'post', action: r.returnUrl }, h('input', { type: 'hidden', name: 'JWT', value: r.jwt }));
      document.body.append(f);
      f.submit();
    } catch (e) { status.textContent = e.message; }
  };
  frame(s.org.name,
    h('section', { class: 'cw-hero' }, h('h1', {}, 'Pick a Dashi course'),
      h('p', { class: 'cw-summary' }, 'It opens inside your LMS course, and learners’ marks go to its grade column. Only published courses show here.'), status),
    s.used ? h('p', { class: 'cw-note' }, 'A course was already picked in this window. Start again from your LMS to add another.')
      : s.courses.length ? h('ul', { class: 'lti-pick' }, s.courses.map((c) => h('li', {},
        h('div', {}, h('b', {}, c.title), h('small', {}, `${c.parts} part${c.parts === 1 ? '' : 's'} count toward the grade`), c.summary && h('p', {}, c.summary)),
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => add(c) }, icon('plus', 14), 'Add'))))
        : h('p', { class: 'cw-note' }, 'No courses are published in Teach yet.'));
}

async function start() {
  if (!token) return oops('Open this from a course in your LMS.');
  try {
    const s = await call('GET', '');
    document.title = s.kind === 'resource' ? `${s.course.title} · Dashi` : 'Pick a Dashi course';
    return s.kind === 'resource' ? Course(s) : Picker(s);
  } catch (e) { return oops(e.message); }
}
start();
