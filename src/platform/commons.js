import { itemsOf, hrefOf, migrateResources, filterItems } from './resources.js';

/**
 * The Dashi Commons (Web Resources, stage 4): one shelf, on Dashi's own site, of the toolboxes orgs
 * have chosen to share platform-wide ("Share in the Dashi commons", off by default).
 *
 * Nothing is copied. The server reads each org's PUBLIC documents (server/public.js), so the Commons
 * only ever shows what that org's own public Resources page already shows, and every card credits
 * the org and links back to its site. A toolbox shows at once; the platform admin can hide one, with
 * a reason the org sees, and can't edit it.
 *
 * Open courses stay on the Lyceum: a card that points to a Lyceum cart links to it there, so
 * learning has one home and the Commons doesn't duplicate it.
 *
 *   commonsEntries({ orgId, org, pub, base, hidden })   one org's shared toolboxes → [Entry]
 *   Entry { key, orgId, org: { name, url }, toolbox: { id, title, slug, summary, cover, accent }, url, hidden?,
 *           items: [{ id, title, summary, type, cover, topics, audiences, level, licence, url, href, lyceumId }] }
 *   searchCommons(entries, { q, type, topic, audience, level, org })   the entries, each with only its matching cards
 */

/** One org's toolboxes shared in the Commons, from its public documents. `base` is its site's address. */
export function commonsEntries({ orgId, org, pub, base, hidden = {} }) {
  const r = pub?.resources;
  if (!r || !org) return [];
  const d = migrateResources(r);
  const root = String(base ?? '').replace(/\/+$/, '');
  const abs = (href) => (!href ? null : /^https?:\/\//.test(href) ? href : `${root}${href.startsWith('/') ? '' : '/'}${href}`);
  return Object.values(d.toolboxes)
    .filter((tb) => tb.commons && tb.status === 'published' && tb.visibility === 'public')
    .map((tb) => {
      const link = (params) => `?${new URLSearchParams({ site: tb.siteId, ...params })}`;
      const pageOf = (params) => abs(`/${link({ view: 'resources', toolbox: tb.slug, ...params })}`);
      const items = itemsOf(d, tb.id, { published: true }).map((x) => ({
        id: x.id, title: x.title, summary: x.summary, type: x.type, cover: typeof x.cover === 'string' && /^(https:\/\/|data:image\/(png|jpeg|webp|gif);)/.test(x.cover) ? x.cover : null,
        topics: x.topics, audiences: x.audiences, level: x.level, licence: x.licence,
        url: pageOf({ res: x.id }), href: abs(hrefOf(x, pub, link)), lyceumId: x.ref.kind === 'lyceum' ? x.ref.id : null,
      }));
      const h = hidden[tb.id];
      return {
        key: `${orgId}:${tb.id}`, orgId, org: { name: org.name, url: abs(`/${link({})}`) },
        toolbox: { id: tb.id, title: tb.title, slug: tb.slug, summary: tb.summary, cover: tb.look?.masthead?.image?.startsWith?.('https://') ? tb.look.masthead.image : null, accent: tb.look?.accent ?? null, updatedAt: tb.updatedAt },
        url: pageOf({}), items, ...(h ? { hidden: { reason: h.reason, at: h.at } } : {}),
      };
    })
    .filter((e) => e.items.length);
}

/** Search and filter across the Commons: entries keep only matching cards, and drop when none match. */
export function searchCommons(entries, { q = '', type = '', topic = '', audience = '', level = '', org = '' } = {}) {
  return entries
    .filter((e) => !org || e.orgId === org)
    .map((e) => ({ ...e, items: filterItems(e.items, { q, type, topic, audience, level }) }))
    .filter((e) => e.items.length || (!q && !type && !topic && !audience && !level));
}

/** The toolboxes in the Commons that hold a Lyceum cart, for the cart's page on the shelf. */
export const toolboxesWithCart = (entries, cartId) => entries.filter((e) => e.items.some((x) => x.lyceumId === cartId))
  .map((e) => ({ title: e.toolbox.title, url: e.url, org: e.org.name }));
