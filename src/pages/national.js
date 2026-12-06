import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { groupByHub, bridgesOf, groupBridges, searchCards, NATIONAL_CHOICES } from '../platform/national.js';
import { locale, t } from '../i18n/index.js';

/**
 * Dashi National (Tamarack stage 5b), the two pieces every page shares:
 *
 *   NationalView({ call })       every opted-in org, grouped by hub ("Independent orgs" last), a finder, and the
 *                                bridges between orgs in different groups that share a word. The platform admin's
 *                                console and a hub's Organisation → Network tab both show it.
 *   NationalOptIn({ call, admin, onOpen })   an org's own card: what it would say, the choices, opt in, update, withdraw.
 *
 * `call(method, url, body)` is the page's fetch helper. Cards are what orgs chose to publish; nothing here reads
 * an org's own documents.
 */

const Chip = (label, bar = '#2e9e8f') => h('span', { class: 'nat-chip', style: `--bar:${bar}` }, label);
const ExampleTag = (card) => (card.example ? h('span', { class: 'nat-ex' }, t('org.national.example')) : null);

/** One org's card, as others see it. */
export function CardView(card, { compact = false } = {}) {
  return h('div', { class: `nat-card${compact ? ' compact' : ''}` },
    h('div', { class: 'nat-card-top' }, h('b', {}, card.name), ExampleTag(card)),
    card.where ? h('span', { class: 'nat-where' }, icon('pin', 12), ' ', card.where) : null,
    !compact && card.about ? h('p', { class: 'nat-about' }, card.about) : null,
    card.networks.length || card.cops.length || card.tags.length ? h('div', { class: 'nat-chips' },
      card.networks.map((x) => Chip(x, '#273f4f')), card.cops.map((x) => Chip(x, '#2e9e8f')), card.tags.map((x) => Chip(x, '#b9bec7'))) : null,
    !compact && card.website ? h('a', { class: 'nat-web', href: card.website, target: '_blank', rel: 'noopener' }, card.website.replace(/^https:\/\//, '')) : null);
}

export function NationalView({ call }) {
  const box = h('div', { class: 'nat-view' }, h('p', { class: 'muted' }, t('org.national.loading')));
  let data = null;
  let query = '';
  let open = null;
  call('GET', '/api/national').then((d) => { data = d; draw(); }).catch((err) => box.replaceChildren(h('p', { class: 'note' }, err.message)));

  function draw() {
    const nameOf = (id) => data.hubs[id] ?? data.cards.find((c) => c.orgId === id)?.card.name ?? id;
    const cards = searchCards(data.cards, query);
    const groups = groupByHub(cards, data.hubOf, nameOf);
    const bridges = bridgesOf(data.cards, data.hubOf, { limit: Infinity });
    const cardName = (id) => data.cards.find((c) => c.orgId === id)?.card.name ?? id;
    const mine = (id) => bridges.filter((b) => b.a === id || b.b === id);
    const gb = groupBridges(data.cards, data.hubOf);
    const groupName = (id) => (data.hubs[id] ? t('org.national.networkOf', { name: data.hubs[id] }) : cardName(id));
    const findIn = h('label', { class: 'nat-find' }, icon('search', 14),
      h('input', { type: 'search', value: query, placeholder: t('org.national.find'), 'aria-label': t('org.national.find'), oninput: (e) => { query = e.target.value; const at = e.target.selectionStart; draw(); const el = box.querySelector('.nat-find input'); el?.focus(); el?.setSelectionRange(at, at); } }));
    box.replaceChildren(
      h('p', { class: 'nat-lede' }, t('org.national.lede', { orgs: data.cards.length, hubs: groupByHub(data.cards, data.hubOf).filter((g) => g.hubId).length })),
      h('div', { class: 'nat-bar' }, findIn, h('small', { class: 'muted' }, data.viewer === 'super' ? t('org.national.viewerSuper') : t('org.national.viewerHub'))),
      h('div', { class: 'nat-cols' },
        h('div', { class: 'nat-groups' }, groups.length ? groups.map((g) => h('section', { class: 'nat-group' },
          h('h3', {}, g.hubId ? g.hubName : t('org.national.independent'), h('small', {}, t('org.national.count', { n: g.cards.length }))),
          h('ul', {}, g.cards.map((c) => {
            const bs = mine(c.orgId);
            return h('li', { class: open === c.orgId ? 'on' : '' },
              h('button', { type: 'button', class: 'nat-row', 'aria-expanded': String(open === c.orgId), onclick: () => { open = open === c.orgId ? null : c.orgId; draw(); } },
                h('span', {}, h('b', {}, c.card.name), c.orgId === g.hubId ? h('span', { class: 'nat-hub' }, t('org.national.hub')) : null, ExampleTag(c.card)),
                h('small', {}, c.card.where ?? ''),
                bs.length ? h('span', { class: 'nat-bridges-n', title: t('org.national.bridgesTitle') }, icon('link', 12), String(bs.length)) : null),
              open === c.orgId ? h('div', { class: 'nat-open' }, CardView(c.card),
                h('p', { class: 'nat-shared-at' }, t('org.national.sharedAt', { date: new Date(c.sharedAt).toLocaleDateString(locale(), { dateStyle: 'medium' }) })),
                bs.length ? h('div', {}, h('h4', {}, t('org.national.bridgesFor')), h('ul', { class: 'nat-blist' }, bs.slice(0, 8).map((b) => h('li', {}, h('b', {}, cardName(b.a === c.orgId ? b.b : b.a)), h('small', {}, b.shared.join(', '))))), bs.length > 8 ? h('p', { class: 'muted small' }, t('org.national.more', { n: bs.length - 8 })) : null) : h('p', { class: 'muted small' }, t('org.national.noBridges'))) : null);
          })))) : h('p', { class: 'muted' }, query ? t('org.national.noMatch') : t('org.national.none'))),
        h('aside', { class: 'nat-side' },
          h('h3', {}, t('org.national.bridges')),
          h('p', { class: 'muted small' }, t('org.national.bridgesLede')),
          gb.length ? h('ol', { class: 'nat-blist' }, gb.slice(0, 20).map((g) => h('li', {},
            h('span', {}, h('b', {}, groupName(g.a)), ' ', h('span', { class: 'muted' }, '↔'), ' ', h('b', {}, groupName(g.b))),
            h('small', {}, g.words.join(', '), ' · ', t('org.national.pairs', { n: g.pairs }))))) : h('p', { class: 'muted small' }, t('org.national.noBridgesAtAll')))));
  }
  return box;
}

/** An org's own national card: off until an admin opts in; withdrawing deletes it. */
export function NationalOptIn({ call, admin, onOpen, toast }) {
  const box = h('section', { class: 'panel nat-optin' }, h('h2', {}, t('org.national.title')), h('p', { class: 'muted' }, t('org.national.loading')));
  let st = null;
  let choices = null;
  const load = () => call('GET', '/api/national/mine').then((d) => { st = d; choices = { ...d.choices }; draw(); }).catch((err) => box.replaceChildren(h('h2', {}, t('org.national.title')), h('p', { class: 'note' }, err.message)));
  const act = async (method, body, note) => { try { st = await call(method, '/api/national/mine', body); choices = { ...st.choices }; toast?.(note); draw(); } catch (err) { toast?.(err.message, 'error'); } };
  function draw() {
    const changed = NATIONAL_CHOICES.some((k) => choices[k] !== st.choices[k]);
    box.replaceChildren(
      h('h2', {}, t('org.national.title'), st.optedIn ? h('span', { class: 'badge badge-sm nat-on' }, t('org.national.on')) : null),
      h('p', { class: 'muted small' }, t('org.national.about')),
      h('ul', { class: 'nat-choices' }, NATIONAL_CHOICES.map((k) => h('li', {}, h('label', { class: 'net-check' },
        h('input', { type: 'checkbox', class: 'toggle toggle-sm', name: `nat-${k}`, checked: choices[k], disabled: !admin, onchange: (e) => { choices[k] = e.target.checked; draw(); } }),
        h('div', {}, h('strong', {}, t(`org.national.choice.${k}`)), h('p', { class: 'small muted' }, t(`org.national.choice.${k}Help`))))))),
      h('h3', {}, st.optedIn && !changed ? t('org.national.yourCard') : t('org.national.wouldSay')),
      CardView(st.optedIn && !changed ? st.card : previewWith(st, choices)),
      st.optedIn ? h('p', { class: 'small muted' }, t('org.national.sharedAt', { date: new Date(st.sharedAt).toLocaleDateString(locale(), { dateStyle: 'medium' }) })) : null,
      admin ? h('div', { class: 'nat-actions' },
        st.optedIn
          ? [h('button', { class: 'btn btn-sm btn-primary', onclick: () => act('PUT', { choices }, t('org.national.updated')) }, icon('refresh', 14), t('org.national.update')),
            h('button', { class: 'btn btn-sm btn-ghost', onclick: () => act('DELETE', null, t('org.national.withdrawn')) }, t('org.national.withdraw'))]
          : h('button', { class: 'btn btn-sm btn-primary', onclick: () => act('PUT', { choices }, t('org.national.joined')) }, icon('check', 14), t('org.national.join'))) : h('p', { class: 'small muted' }, t('org.national.adminsOnly')),
      st.isHub && onOpen ? h('button', { class: 'btn btn-sm nat-open-btn', onclick: onOpen }, icon('globe', 14), t('org.national.open')) : null);
  }
  load();
  return box;
}

/** The preview with the choices ticked now: the server's draft has every part; switched-off parts are left out here. */
function previewWith(st, c) {
  const p = st.preview;
  return { ...p, ...(c.about ? {} : { about: undefined, where: undefined, website: undefined }), tags: c.tags ? p.tags : [], networks: c.practice ? p.networks : [], cops: c.practice ? p.cops : [] };
}
