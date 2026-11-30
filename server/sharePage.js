/**
 * Link previews and embeds for public sites (Web Resources, stage 3).
 *
 * site.html is one page for every address, drawn in the browser, so a link pasted into Bluesky,
 * LinkedIn, Mastodon, a chat or an email would only ever show the org's name. Here the server
 * writes the preview into the page's head before sending it: the title, the summary and the
 * cover of what the address shows, from the PUBLIC documents only (server/public.js), so a
 * preview never says more than the page does to a visitor.
 *
 *   ?view=resources[&toolbox=<slug>][&res=<id>]   that toolbox's or card's title, summary and cover
 *   anything else                                  the org's name and description
 *   &embed=1                                       the page may be framed by any site (an embed)
 *
 * A cover stored as a picture in the document (data:image/…) can't go in a preview as it is, so
 * the preview points at /og/cover, which sends that picture as a file.
 */
import { resourceMeta } from '../src/platform/resources.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

/**
 * What the preview says, for an address on a site.   previewOf(pub, params, origin) → { title, description, image, siteName }
 * `origin` is the site's own address (https://kestrel.dashiapp.ca), for pictures given as paths.
 */
export function previewOf(pub, params, origin) {
  const org = pub?.org;
  if (!org) return null;
  const siteName = org.name ?? '';
  const site = org.sites?.[params.site] ?? Object.values(org.sites ?? {}).find((s) => s.visibility === 'public');
  // A members portal says only its name; what's behind sign-in stays there.
  if (site?.visibility === 'private') return { title: `${site.name} · ${siteName}`, description: 'Members only. Sign in to see it.', image: null, siteName };
  const meta = params.view === 'resources' ? resourceMeta(pub, params) : null;
  let image = null;
  if (meta?.image && /^https:\/\//.test(meta.image)) image = meta.image;
  else if (meta?.image?.startsWith('/')) image = `${origin}${meta.image}`;
  else if (meta?.image?.startsWith('data:image/') && meta.id) image = `${origin}/og/cover?${new URLSearchParams({ [meta.kind]: meta.id })}`;
  if (meta) return { title: `${meta.title} · ${siteName}`, description: clip(meta.description, 300), image, siteName };
  return { title: siteName, description: clip(org.description || org.mission || '', 300), image: null, siteName };
}

/** site.html with the preview in its head.   withPreview(html, preview, url) */
export function withPreview(html, p, url) {
  if (!p) return html;
  const tags = [
    `<meta name="description" content="${esc(p.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(p.siteName)}" />`,
    `<meta property="og:title" content="${esc(p.title)}" />`,
    `<meta property="og:description" content="${esc(p.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    p.image && `<meta property="og:image" content="${esc(p.image)}" />`,
    `<meta name="twitter:card" content="${p.image ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(p.title)}" />`,
    `<meta name="twitter:description" content="${esc(p.description)}" />`,
    p.image && `<meta name="twitter:image" content="${esc(p.image)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
  ].filter(Boolean).join('\n    ');
  return html.replace(/<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>\n    ${tags}`);
}

const COVER_TYPES = { 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1, 'image/gif': 1 };
/**
 * A toolbox's or card's cover picture, from the public documents, as bytes.   coverOf(pub, { res }) → { type, body } | null
 * Only base64 pictures of the four ordinary kinds (never SVG, which can carry script).
 */
/** @param {any} pub @param {{ res?: string | null, toolbox?: string | null }} [which] */
export function coverOf(pub, { res = null, toolbox = null } = {}) {
  const d = pub?.resources;
  if (!d) return null;
  let src = null;
  if (res) { const r = d.items?.[res]; const pk = r?.ref?.kind === 'pack' ? d.packs?.[r.ref.id] : null; src = r?.cover || pk?.cover; }
  else if (toolbox) { const tb = d.toolboxes?.[toolbox]; src = tb?.look?.masthead?.image || tb?.cover; }
  const m = typeof src === 'string' && src.match(/^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m || !COVER_TYPES[m[1]]) return null;
  return { type: m[1], body: Buffer.from(m[2], 'base64') };
}
