import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { uiPanel, uiPrompt } from '../ui/dialog.js';
import { shareLinks, mastodonServer, mastodonShare, embedSnippet } from '../platform/resources.js';

/**
 * Sharing on public pages (Web Resources, stage 3): copy the link, open a new post on Bluesky,
 * Mastodon, LinkedIn or Facebook with the link in it, email it, show a QR code, or copy a snippet
 * that shows the card on another site. Nothing is sent from Dashi: each network's own page opens
 * and the visitor posts from their own account. The QR code is drawn here, in the page.
 *
 *   ShareBar({ url, title, text, embed })   embed: the address to frame, or null for no embed
 */

const MASTODON_KEY = 'dashi.share.mastodon';
const remembered = () => { try { return localStorage.getItem(MASTODON_KEY) ?? ''; } catch { return ''; } };
const remember = (v) => { try { localStorage.setItem(MASTODON_KEY, v); } catch { /* private window */ } };

/** Copy text, saying so in `status`. */
export async function copyText(text, status, done = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    if (status) status.textContent = done;
  } catch {
    if (status) status.textContent = 'Select the words and copy them';
  }
}

/** Ask for the visitor's Mastodon server once (it's remembered on this device), then open a new post there. */
export async function shareToMastodon(text) {
  const server = await uiPrompt('Your Mastodon server', remembered(), {
    title: 'Share on Mastodon', ok: 'Open Mastodon', placeholder: 'mastodon.social',
    help: 'Each Mastodon account lives on a server, like mastodon.social or mstdn.ca. It stays on this device only.',
  });
  if (server == null) return;
  const s = mastodonServer(server);
  if (!s) return;
  remember(s);
  window.open(mastodonShare(s, text), '_blank', 'noopener');
}

/** A QR code for `text` as an SVG: black squares on white, with a quiet border (made here, nothing sent anywhere). */
export async function qrSvg(text, label) {
  const { default: qrcode } = await import('../../vendor/qrcode/qrcode.js');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`);
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
  svg.setAttribute('xmlns', NS);
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', '#fff');
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000'); path.setAttribute('shape-rendering', 'crispEdges');
  svg.append(bg, path);
  return svg;
}

const save = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const fileName = (title) => String(title).toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'dashi';

function showQr(url, title) {
  return uiPanel({
    title: 'QR code', message: 'For posters, slides and handouts. It opens this page.',
    build: () => {
      const box = h('div', { class: 'share-qr' });
      const dl = h('button', { type: 'button', class: 'btn btn-sm', disabled: true }, icon('download', 14), 'Save as SVG');
      qrSvg(url, `QR code that opens ${title}`).then((svg) => {
        box.prepend(svg);
        dl.disabled = false;
        dl.onclick = () => save(new Blob([svg.outerHTML], { type: 'image/svg+xml' }), `${fileName(title)}-qr.svg`);
      }).catch(() => { box.textContent = 'The QR code couldn’t be drawn here.'; });
      return h('div', { class: 'share-qr-wrap' }, box, h('small', { class: 'muted share-url' }, url.replace(/^https?:\/\//, '')), dl);
    },
  });
}

function showEmbed(src, title, height) {
  const code = embedSnippet(src, title, { height });
  return uiPanel({
    title: 'Show it on another site', message: 'Paste this where the other site takes HTML. It shows the card, kept up to date from here.',
    build: () => {
      const status = h('span', { class: 'muted', role: 'status' });
      const area = h('textarea', { class: 'textarea share-code', readonly: true, rows: 4, 'aria-label': 'Embed code', onfocus: (e) => e.target.select() }, code);
      return h('div', { class: 'share-embed' }, area,
        h('div', { class: 'share-embed-row' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => copyText(code, status, 'Code copied') }, icon('copy', 14), 'Copy the code'), status));
    },
  });
}

/** The share bar: a row of small buttons, the same size whatever is pressed. */
export function ShareBar({ url, title, text = '', embed = null, height = 480 }) {
  const status = h('span', { class: 'share-status muted', role: 'status' });
  const words = text || title;
  const links = Object.fromEntries(shareLinks(url, words).map((l) => [l.id, l]));
  const out = (id, glyph, label) => h('a', { class: 'share-btn', href: links[id].href, target: '_blank', rel: 'noopener', title: `Share on ${label}` },
    icon(glyph, 15), h('span', {}, label), h('span', { class: 'sr-only' }, ' (opens in a new tab)'));
  const btn = (glyph, label, onclick, tip = label) => h('button', { type: 'button', class: 'share-btn', onclick, title: tip }, icon(glyph, 15), h('span', {}, label));
  return h('div', { class: 'share-bar', role: 'group', 'aria-label': 'Share' },
    h('span', { class: 'share-label' }, icon('share', 14), 'Share'),
    btn('link', 'Copy link', () => copyText(url, status, 'Link copied')),
    out('bluesky', 'chats', 'Bluesky'),
    btn('chats', 'Mastodon', () => shareToMastodon(`${words} ${url}`), 'Share on Mastodon'),
    out('linkedin', 'people', 'LinkedIn'),
    out('facebook', 'users', 'Facebook'),
    h('a', { class: 'share-btn', href: links.email.href, title: 'Send by email' }, icon('mail', 15), h('span', {}, 'Email')),
    btn('tiles', 'QR code', () => showQr(url, title)),
    embed && btn('code', 'Embed', () => showEmbed(embed, title, height), 'Show it on another site'),
    status);
}
