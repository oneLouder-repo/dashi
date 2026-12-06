/**
 * Dashi National (Tamarack stage 5b): orgs that opt in publish a card, and
 * the platform admin and hubs see every card, grouped by hub. Cards are
 * copies made when an admin says so (src/platform/national.js builds them),
 * so nobody reading National ever reads an org's own documents.
 *
 *   GET    /api/national/mine   my card: whether it is out, and what it says (or would say)
 *   PUT    /api/national/mine   { choices }  admin: opt in, or refresh the card with these choices
 *   DELETE /api/national/mine   admin: withdraw (the card is deleted)
 *   GET    /api/national        platform admin, or an admin of a hub: every card, the hubs, and bridges
 *
 * Every change goes in the audit log.
 */
import { HttpError, json, readJson } from './http.js';
import { buildCard, cleanChoices, defaultChoices } from '../src/platform/national.js';

export const NATIONAL_SCHEMA = [
  `CREATE TABLE national_cards (
     org_id TEXT PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
     card TEXT NOT NULL, choices TEXT NOT NULL DEFAULT '{}', shared_at TEXT NOT NULL, shared_by TEXT)`,
];

/** Opt an org in straight away with every choice on (the example seeds use this; people use the page). */
export function optInNational(q, now, org, orgDoc, practiceDoc) {
  const card = buildCard(org, orgDoc, practiceDoc, defaultChoices());
  q('INSERT INTO national_cards (org_id, card, choices, shared_at, shared_by) VALUES (?, ?, ?, ?, NULL) ON CONFLICT (org_id) DO UPDATE SET card = excluded.card, choices = excluded.choices, shared_at = excluded.shared_at')
    .run(org.id, JSON.stringify(card), JSON.stringify(defaultChoices()), now());
}

/**
 * @param {{ q: (sql: string) => any, now: () => string, orgById: (id: string) => any, readDoc: (orgId: string, name: string) => any,
 *   liveLinks: () => { hubId: string, memberId: string, status: string }[], mayUse: (a: any, pluginId: string) => boolean,
 *   audit: (a: any, action: string, target?: any, detail?: any, req?: any) => void }} deps
 */
export function nationalRoutes({ q, now, orgById, readDoc, liveLinks, mayUse, audit }) {
  /** Each member's group: the top of its hub chain, so a hub inside a bigger network groups with it (a member of two hubs too). */
  const activeHubs = () => {
    const up = {};
    for (const l of liveLinks()) if (l.status === 'active' && !up[l.memberId]) up[l.memberId] = l.hubId;
    const top = (id) => { const seen = new Set([id]); let at = up[id]; while (up[at] && !seen.has(up[at])) { seen.add(at); at = up[at]; } return at; };
    return Object.fromEntries(Object.keys(up).map((m) => [m, top(m)]).filter(([m, h]) => m !== h));
  };
  const isHub = (orgId) => Object.values(activeHubs()).includes(orgId);
  const mineFor = (a) => {
    const row = q('SELECT * FROM national_cards WHERE org_id = ?').get(a.org.id);
    const choices = row ? cleanChoices(JSON.parse(row.choices)) : defaultChoices();
    const draft = (c) => buildCard(a.org, readDoc(a.org.id, 'org'), mayUse(a, 'practice') ? readDoc(a.org.id, 'practice') : null, c);
    return { optedIn: !!row, sharedAt: row?.shared_at ?? null, choices, card: row ? JSON.parse(row.card) : draft(choices), preview: draft(defaultChoices()), isHub: isHub(a.org.id) };
  };

  async function handle(req, res, a, path) {
    if (!path.startsWith('/api/national')) return false;
    const method = req.method;

    if (path === '/api/national/mine') {
      if (!a.org || !a.member) throw new HttpError(401, 'Sign in to your organisation first');
      if (method === 'GET') return json(res, 200, mineFor(a));
      if (!a.canAdmin) throw new HttpError(403, 'Only your organisation’s admins can change what it shares nationally');
      if (method === 'PUT') {
        const body = await readJson(req, 2_000);
        const choices = cleanChoices(body?.choices);
        const card = buildCard(a.org, readDoc(a.org.id, 'org'), mayUse(a, 'practice') ? readDoc(a.org.id, 'practice') : null, choices);
        q('INSERT INTO national_cards (org_id, card, choices, shared_at, shared_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT (org_id) DO UPDATE SET card = excluded.card, choices = excluded.choices, shared_at = excluded.shared_at, shared_by = excluded.shared_by')
          .run(a.org.id, JSON.stringify(card), JSON.stringify(choices), now(), a.user?.id ?? null);
        audit(a, 'national.share', a.org.slug, { choices }, req);
        return json(res, 200, mineFor(a));
      }
      if (method === 'DELETE') {
        q('DELETE FROM national_cards WHERE org_id = ?').run(a.org.id);
        audit(a, 'national.withdraw', a.org.slug, null, req);
        return json(res, 200, mineFor(a));
      }
    }

    if (path === '/api/national' && method === 'GET') {
      if (!a.user) throw new HttpError(401, 'Sign in first');
      const hubOf = activeHubs();
      const asHub = !a.isSuper && a.org && a.canAdmin && Object.values(hubOf).includes(a.org.id);
      if (!a.isSuper && !asHub) throw new HttpError(403, 'Dashi National is open to the platform admin and to hubs');
      const cards = q('SELECT c.org_id, c.card, c.shared_at FROM national_cards c JOIN orgs o ON o.id = c.org_id WHERE o.status = ?').all('active')
        .map((r) => ({ orgId: r.org_id, card: JSON.parse(r.card), sharedAt: r.shared_at }));
      const hubIds = [...new Set(Object.values(hubOf))];
      const hubs = Object.fromEntries(hubIds.map((id) => [id, orgById(id)?.name ?? id]));
      // Only links between orgs that both opted in, or to a hub, say anything here.
      const shown = new Set(cards.map((c) => c.orgId));
      const links = Object.fromEntries(Object.entries(hubOf).filter(([m]) => shown.has(m)));
      return json(res, 200, { cards, hubOf: links, hubs, viewer: a.isSuper ? 'super' : 'hub', me: a.org?.id ?? null });
    }
    return false;
  }
  return { handle };
}
