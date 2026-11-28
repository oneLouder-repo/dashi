/**
 * Campaign kits (alpha 0.6 Networks): a hub sends a timed social campaign
 * down; each branch adds it to its own Social queue as drafts, fills in its
 * local details, edits what it likes and schedules it. Pure: Social, the Hub
 * and the server share it.
 *
 *   payload (a published item of kind 'campaign') = {
 *     window: [startDate, endDate],                 'YYYY-MM-DD'
 *     posts: [KitPost | string],                    a plain string = one post, a day apart
 *   }
 *   KitPost = { id, day, time, text, networks? }    day: 0 = the window's first day; time 'HH:MM' local
 *
 * Text can carry {office}, {town} and {contact}, filled from the branch.
 * Each draft remembers where it came from: post.kit = { itemId, version, postId, edited }.
 */

export const KIT_FIELDS = [
  { id: 'office', label: 'Office name', example: 'Yarmouth Club' },
  { id: 'town', label: 'Town', example: 'Yarmouth' },
  { id: 'contact', label: 'Contact', example: 'hello@yarmouth.example' },
];

/** The kit's posts in one shape, whatever was sent. */
export function kitPostsOf(payload) {
  const posts = Array.isArray(payload?.posts) ? payload.posts : [];
  return posts.map((p, i) => (typeof p === 'string'
    ? { id: `p${i + 1}`, day: i, time: '10:00', text: p, networks: null }
    : { id: p.id ?? `p${i + 1}`, day: Number(p.day) || 0, time: /^\d\d:\d\d$/.test(p.time ?? '') ? p.time : '10:00', text: String(p.text ?? ''), networks: Array.isArray(p.networks) ? p.networks : null }));
}

/** Fill {office}, {town} and {contact}; unknown or empty ones are left showing, so they're easy to spot. */
export const fillLocal = (text, local = {}) => String(text).replace(/\{(office|town|contact)\}/g, (m, k) => (local[k] ? String(local[k]) : m));

/** Placeholders still waiting for a value. */
export const missingLocal = (text) => [...new Set([...String(text).matchAll(/\{(office|town|contact)\}/g)].map((m) => m[1]))];

/** When a kit post goes out: the window's first day plus its day offset, at its time (as written, no zone). */
export function kitWhen(payload, post) {
  const start = payload?.window?.[0];
  if (!/^\d{4}-\d\d-\d\d$/.test(start ?? '')) return null;
  const d = new Date(`${start}T${post.time}:00`);
  d.setDate(d.getDate() + post.day);
  return d.toISOString();
}

/** Which version of each kit a Social doc has taken: { [itemId]: { version, at } }, for the hub's adoption counts. */
export function kitAdoption(social) {
  const out = {};
  for (const p of Object.values(social?.posts ?? {})) {
    const k = p.kit;
    if (!k?.itemId) continue;
    if (!out[k.itemId] || out[k.itemId].version < k.version) out[k.itemId] = { version: k.version, at: p.createdAt ?? null };
  }
  return out;
}

/** This kit's drafts already in the queue, by kit post id. */
const mine = (social, itemId) => new Map(Object.values(social?.posts ?? {}).filter((p) => p.kit?.itemId === itemId).map((p) => [p.kit.postId, p]));

/**
 * Adds a kit's posts to a Social doc as drafts, or brings them up to a newer
 * version. A draft the branch has edited, scheduled or posted is never
 * overwritten. Returns { posts: { [id]: Post } to write, added, updated, kept }.
 * @param {any} social
 * @param {{ id: string, title: string, version: number, payload: any }} item
 * @param {{ office?: string, town?: string, contact?: string }} local
 * @param {{ now?: string, networks?: string[], by?: string | null, uid?: (p: string) => string }} [opts]
 */
export function addKit(social, item, local, { now = new Date().toISOString(), networks = [], by = null, uid = (p) => `${p}_${globalThis.crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}` } = {}) {
  const have = mine(social, item.id);
  const out = {};
  let added = 0, updated = 0, kept = 0;
  const all = kitPostsOf(item.payload);
  for (const [i, kp] of all.entries()) {
    const text = fillLocal(kp.text, local);
    const was = have.get(kp.id);
    const fresh = { kind: 'note', title: `${item.title}: ${i + 1} of ${all.length}`, text, scheduledAt: kitWhen(item.payload, kp), campaign: item.title, kit: { itemId: item.id, version: item.version, postId: kp.id, edited: false } };
    if (!was) {
      const id = uid('post');
      out[id] = { id, source: null, media: null, networks: kp.networks ?? networks, perNetwork: {}, status: 'draft', postedAt: null, results: {}, createdBy: by, createdAt: now, ...fresh };
      added++;
    } else if (was.status === 'draft' && !was.kit.edited && was.kit.version < item.version) {
      out[was.id] = { ...was, ...fresh, networks: was.networks };
      updated++;
    } else kept++;
  }
  return { posts: out, added, updated, kept };
}

/** Where a branch stands on a kit, from its own Social queue: 'new' | 'current' | 'behind'. */
export function kitState(social, item) {
  const a = kitAdoption(social)[item.id];
  return !a ? 'new' : a.version >= item.version ? 'current' : 'behind';
}

/**
 * A kit from the hub's own Social posts that share a campaign name: their
 * days counted from the first one, their times kept. Returns a payload.
 */
export function kitFromPosts(posts, { window = null } = {}) {
  const dated = posts.filter((p) => p.scheduledAt).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const undated = posts.filter((p) => !p.scheduledAt);
  const first = dated[0] ? new Date(dated[0].scheduledAt) : null;
  const day0 = first ? Date.UTC(first.getFullYear(), first.getMonth(), first.getDate()) : 0;
  const pad = (x) => String(x).padStart(2, '0');
  const kitPosts = [
    ...dated.map((p, i) => {
      const d = new Date(p.scheduledAt);
      return { id: `p${i + 1}`, day: Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - day0) / 864e5), time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, text: p.text, networks: p.networks?.length ? p.networks : null };
    }),
    ...undated.map((p, i) => ({ id: `p${dated.length + i + 1}`, day: 0, time: '10:00', text: p.text, networks: p.networks?.length ? p.networks : null })),
  ];
  const last = kitPosts.reduce((m, p) => Math.max(m, p.day), 0);
  const startDate = first ? `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(first.getDate())}` : null;
  const end = startDate ? new Date(`${startDate}T12:00:00`) : null;
  if (end) end.setDate(end.getDate() + last);
  return { window: window ?? (startDate ? [startDate, `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`] : null), posts: kitPosts };
}
