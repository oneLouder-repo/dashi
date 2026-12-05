import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { initials } from '../platform/org.js';
import { COST_SHARE_MODES, parseOffices, buildFederation, checkLevels } from '../platform/federation.js';
import { locale, t } from '../i18n/index.js';

/**
 * Federations (platform admin, alpha 0.6): every federation at a glance, and
 * setting a new one up in one go: the hub org, an org for each office, their
 * Hub documents and the links between them.
 *
 *   Federations({ call, plans, open, done })
 *     call   (method, url, body) => Promise   the platform's fetch helper
 *     plans  [{ id, label }]                  plan choices
 *     open   (org) => href                    opens an org as the platform admin
 *     done   () => Promise                    reloads the console after a create
 *
 * The offices are written as an indented outline (parseOffices); the page
 * shows what will be made, addresses included, before anything is.
 */
const LEVEL_SETS = {
  2: [['National office', 'National office'], ['Branch', 'Branches']],
  3: [['National office', 'National office'], ['Region', 'Regions'], ['Branch', 'Branches']],
  4: [['National office', 'National office'], ['Region', 'Regions'], ['District', 'Districts'], ['Branch', 'Branches']],
};
const EXAMPLE = 'Atlantic Region\n  Halifax\n  Moncton\nPrairies (grouping)\n  Regina\n  Saskatoon';
const n = (count, word, plural = `${word}s`) => `${Number(count).toLocaleString(locale())} ${count === 1 ? word : plural}`;
const slugOf = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const KIND = { brand: 'Brand kit', 'plan-framework': 'Plan framework', campaign: 'Campaign', course: 'Course' };

export function Federations({ call, plans, open, done }) {
  const list = h('div', { class: 'fa-list' }, h('p', { class: 'muted' }, 'Looking for federations…'));
  const planLabel = (id) => plans.find((p) => p.id === id)?.label ?? id;

  call('GET', '/api/admin/federations').then((feds) => {
    list.replaceChildren(...(feds.length ? feds.map(Row) : [h('p', { class: 'muted' }, 'No federations yet. Set one up below.')]));
    if (!feds.length) form.open = true;
  }).catch((err) => list.replaceChildren(h('p', { class: 'note' }, err.message)));

  function Row(f) {
    const pct = f.branchOrgs ? Math.round((f.joined / f.branchOrgs) * 100) : 0;
    return h('article', { class: 'fa-row' },
      h('span', { class: 'logo-initials fa-mark', 'aria-hidden': 'true' }, initials(f.name)),
      h('div', { class: 'fa-main' },
        h('strong', {}, f.name),
        h('small', { class: 'muted' }, `${f.hub.url.replace(/^https?:\/\//, '').replace(/\/$/, '')} · ${planLabel(f.hub.plan)}${f.hub.status !== 'active' ? ` · ${f.hub.status}` : ''}`),
        h('div', { class: 'fa-levels' }, f.levels.map((l) => h('span', { class: 'fa-chip' }, h('b', {}, String(l.n)), ` ${l.name}`)))),
      h('div', { class: 'fa-linked' },
        h('span', { class: 'fa-meter', role: 'img', 'aria-label': `${f.joined} of ${f.branchOrgs} offices linked` }, h('i', { style: `width:${pct}%` })),
        h('small', {}, `${f.joined} of ${n(f.branchOrgs, 'office')} linked`),
        h('small', { class: 'muted' }, COST_SHARE_MODES.find((m) => m.id === f.mode)?.label ?? '')),
      h('div', { class: 'fa-sent' },
        h('small', { class: 'muted' }, f.published.length ? 'Sent down' : 'Nothing sent down yet'),
        f.published.slice(0, 4).map((i) => h('small', {}, `${KIND[i.kind] ?? i.kind}: ${i.title} (v${i.version})`))),
      h('a', { class: 'btn btn-xs', href: `${open(f.hub)}`.replace('next=/', 'next=/hub.html') }, icon('sec-hub', 13), 'Open the hub'));
  }

  /* ---------------------------------------------------------- set one up */

  const f = {
    name: h('input', { class: 'input input-sm', name: 'fed-name', placeholder: 'Federation name, e.g. Harbour Clubs of Canada', required: true }),
    slug: h('input', { class: 'input input-sm', name: 'fed-slug', placeholder: 'hub address', required: true, pattern: '[a-z0-9\\-]+', maxlength: 30 }),
    hubPlan: h('select', { class: 'select select-sm', name: 'fed-hub-plan', 'aria-label': 'The hub’s plan' }, options(plans, 'network')),
    adminEmail: h('input', { class: 'input input-sm', type: 'email', name: 'fed-admin-email', placeholder: 'The hub admin’s email (optional)' }),
    adminName: h('input', { class: 'input input-sm', name: 'fed-admin-name', placeholder: 'Their name' }),
    depth: h('select', { class: 'select select-sm', name: 'fed-depth', 'aria-label': 'How many levels' }, options([{ id: '2', label: '2 levels' }, { id: '3', label: '3 levels' }, { id: '4', label: '4 levels' }], '3')),
    outline: h('textarea', { class: 'textarea textarea-sm fa-outline', name: 'fed-outline', rows: 12, spellcheck: 'false', placeholder: EXAMPLE, 'aria-label': 'Offices, one per line, indented under the one above' }),
  };
  let slugEdited = false;
  let levels = [];
  const planOf = {};
  let mode = 'branch';
  const levelBox = h('div', { class: 'fa-level-rows' });
  const preview = h('div', { class: 'fa-preview', 'aria-live': 'polite' });
  const make = h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, icon('plus', 14), 'Set it up');
  const status = h('p', { class: 'small muted' });

  const drawLevels = () => {
    const set = LEVEL_SETS[f.depth.value];
    levels = set.map(([name, plural], i) => ({ id: levels[i]?.id ?? `level${i + 1}`, name: levels[i]?.name ?? name, plural: levels[i]?.plural ?? plural })).slice(0, set.length);
    levelBox.replaceChildren(...levels.map((l, i) => h('div', { class: 'fa-level' },
      h('span', { class: 'fa-step' }, String(i + 1)),
      h('input', { class: 'input input-xs', value: l.name, 'aria-label': `Level ${i + 1}, one`, oninput: (e) => { l.name = e.target.value; draw(); } }),
      h('input', { class: 'input input-xs', value: l.plural, 'aria-label': `Level ${i + 1}, many`, oninput: (e) => { l.plural = e.target.value; draw(); } }),
      i === 0 ? h('small', { class: 'muted' }, 'The hub') : h('select', { class: 'select select-xs', 'aria-label': `Plan for each ${l.name}`, onchange: (e) => { planOf[l.id] = e.target.value; draw(); } }, options(plans.filter((p) => p.id !== 'custom'), planOf[l.id] ?? 'basic')))));
  };

  function draw() {
    const name = f.name.value.trim() || 'Your federation';
    const hubSlug = f.slug.value.trim() || 'hub';
    const lp = checkLevels(levels);
    const { offices, problems } = parseOffices(f.outline.value, levels);
    const all = [...lp, ...problems];
    const plans = Object.fromEntries(levels.map((l) => [l.id, planOf[l.id] ?? 'basic']));
    const fed = buildFederation({ name, hubSlug, levels, offices, mode, plans, hubPlan: f.hubPlan.value });
    const seed = levels.slice(1).filter((l) => plans[l.id] === 'free' && offices.some((o) => o.levelId === l.id));
    const kids = (key) => offices.filter((o) => (o.parentKey ?? 'hub') === key);
    const orgOf = new Map(fed.orgs.map((o) => [o.key, o]));
    const Node = (o) => h('li', {},
      h('span', { class: o.grouping ? 'fa-group' : '' }, o.name),
      h('small', { class: 'muted' }, o.grouping ? ' grouping, no org' : ` ${orgOf.get(o.key)?.slug ?? ''}`),
      kids(o.key).length > 0 && h('ul', {}, kids(o.key).map(Node)));
    const counts = levels.slice(1).map((l) => ({ l, k: offices.filter((o) => o.levelId === l.id).length })).filter((c) => c.k);
    preview.replaceChildren(
      all.length ? h('ul', { class: 'fa-problems' }, all.map((p) => h('li', {}, icon('warn', 13), p))) : null,
      offices.length ? h('p', { class: 'small' }, h('strong', {}, `Makes ${n(fed.orgs.length, 'organisation')}`), `: the hub, ${counts.map((c) => `${c.k} ${(c.k === 1 ? c.l.name : c.l.plural).toLowerCase()}`).join(', ')}${offices.some((o) => o.grouping) ? `, of which ${n(offices.filter((o) => o.grouping).length, 'grouping')} with no org of its own` : ''}. Each links to the nearest org above it.`) : h('p', { class: 'small muted' }, 'Write the offices on the left to see what will be made.'),
      seed.length ? h('p', { class: 'small fa-warn' }, icon('warn', 13), `The Seed plan doesn’t include the Hub, so ${seed.map((l) => l.plural.toLowerCase()).join(' and ')} on Seed won’t see what the hub sends down.`) : null,
      offices.length ? h('ul', { class: 'fa-tree' }, h('li', {}, h('strong', {}, name), h('small', { class: 'muted' }, ` ${hubSlug}`), h('ul', {}, kids('hub').map(Node)))) : null);
    make.disabled = !!all.length || !offices.length || !f.name.value.trim() || !f.slug.value.trim();
  }

  f.name.addEventListener('input', () => { if (!slugEdited) f.slug.value = slugOf(f.name.value); draw(); });
  f.slug.addEventListener('input', () => { slugEdited = true; draw(); });
  f.outline.addEventListener('input', draw);
  f.hubPlan.addEventListener('change', draw);
  f.depth.addEventListener('change', () => { drawLevels(); draw(); });
  // Tab indents in the outline instead of leaving it.
  f.outline.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b, value } = f.outline;
    const start = value.lastIndexOf('\n', a - 1) + 1;
    if (e.shiftKey) {
      if (value.startsWith('  ', start)) { f.outline.value = value.slice(0, start) + value.slice(start + 2); f.outline.selectionStart = f.outline.selectionEnd = Math.max(start, a - 2); }
    } else { f.outline.value = `${value.slice(0, start)}  ${value.slice(start)}`; f.outline.selectionStart = a + 2; f.outline.selectionEnd = b + 2; }
    draw();
  });

  const modes = h('div', { class: 'fa-modes', role: 'radiogroup', 'aria-label': 'Who pays' }, COST_SHARE_MODES.filter((m) => m.id !== 'shared').map((m) => h('label', { class: 'fa-mode' },
    h('input', { type: 'radio', name: 'fed-mode', value: m.id, checked: m.id === mode, onchange: () => { mode = m.id; draw(); } }), m.label)));

  const form = h('details', { class: 'fa-new' },
    h('summary', {}, icon('plus', 14), 'Set up a federation'),
    h('form', { class: 'fa-form', onsubmit: async (e) => {
      e.preventDefault();
      make.disabled = true;
      status.textContent = 'Making the organisations…';
      try {
        const out = await call('POST', '/api/admin/federations', {
          name: f.name.value, slug: f.slug.value, hubPlan: f.hubPlan.value, adminEmail: f.adminEmail.value || null, adminName: f.adminName.value || null,
          levels, plans: Object.fromEntries(levels.map((l) => [l.id, planOf[l.id] ?? 'basic'])), mode, outline: f.outline.value,
        });
        status.textContent = `Done: ${n(out.orgs, 'organisation')}, linked.`;
        await done();
      } catch (err) { status.textContent = err.message; make.disabled = false; }
    } },
      h('div', { class: 'fa-cols' },
        h('div', { class: 'fa-col' },
          h('h3', {}, 'The hub'),
          f.name, h('span', { class: 'slug-field' }, f.slug, h('span', { class: 'muted' }, `.${location.host}`)),
          h('div', { class: 'fa-pair' }, f.adminEmail, f.adminName),
          h('label', { class: 'fa-inline' }, h('span', { class: 'small' }, 'The hub’s plan'), f.hubPlan),
          h('h3', {}, 'Levels'),
          h('label', { class: 'fa-inline' }, h('span', { class: 'small' }, 'From the hub down'), f.depth),
          levelBox,
          h('p', { class: 'small muted' }, 'Each level’s name for one and for many, and the plan each office below the hub starts on. Change plans one by one later, on Organisations.'),
          h('h3', {}, 'Who pays'),
          modes,
          h('p', { class: 'small muted' }, 'Subsidy programs are set up on the hub, under Hub → Billing.')),
        h('div', { class: 'fa-col' },
          h('h3', {}, 'Offices'),
          h('p', { class: 'small muted' }, 'One office per line. Indent an office under the one it reports to (Tab works). End a line with “(grouping)” for a level with no org of its own, like a zone.'),
          f.outline,
          h('div', { class: 'fa-actions' }, make, status))),
      h('h3', {}, 'What will be made'),
      preview));

  drawLevels();
  draw();
  return h('div', { class: 'fa' },
    h('h2', {}, 'Federations'),
    h('p', { class: 'muted small cc-lede' }, 'A hub and the offices under it, each its own organisation. The hub sends down a brand, a plan framework and campaigns; offices adopt them and share measures up. Each hub runs its own federation in the Hub plugin.'),
    list,
    form,
    ExampleNetworks({ call, done }));
}

/**
 * Example networks (2026-12-05): put the Tamarack pitch example on this platform, a live one included,
 * so its public network map can be tried on a real address (a HubSpot page can't frame localhost).
 */
function ExampleNetworks({ call, done }) {
  const status = h('span', { class: 'small muted', role: 'status' });
  const members = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm' });
  const add = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, icon('plus', 14), t('plugins.examples.add'));
  const link = h('a', { class: 'btn btn-sm btn-ghost', hidden: true, target: '_blank', rel: 'noopener' }, icon('export', 14), t('plugins.examples.open'));
  const show = (r) => {
    if (r.url) { link.href = r.url; link.hidden = false; }
    if (r.exists) status.textContent = t('plugins.examples.there', { n: r.members, of: r.of });
  };
  call('GET', '/api/admin/examples/tamarack').then(show).catch(() => {});
  add.onclick = async () => {
    add.disabled = true;
    status.textContent = t('plugins.examples.adding');
    try {
      const r = await call('POST', '/api/admin/examples/tamarack', { members: members.checked });
      status.textContent = t('plugins.examples.added', { n: r.made });
      show(r);
      await done?.();
    } catch (err) { status.textContent = err.message; } finally { add.disabled = false; }
  };
  return h('section', { class: 'fa-examples' },
    h('h3', {}, t('plugins.examples.title')),
    h('p', { class: 'small muted' }, t('plugins.examples.about')),
    h('label', { class: 'fa-inline' }, members, h('span', { class: 'small' }, t('plugins.examples.withMembers'))),
    h('div', { class: 'fa-actions' }, add, link, status));
}
