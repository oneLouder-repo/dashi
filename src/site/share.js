import { t } from '../i18n/index.js';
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
 *   ShareBar({ url, title, text, embed, height, maxWidth })   embed: the address to frame, or null for no embed; maxWidth 0 = full width
 */

const MASTODON_KEY = 'dashi.share.mastodon';
const remembered = () => { try { return localStorage.getItem(MASTODON_KEY) ?? ''; } catch { return ''; } };
const remember = (v) => { try { localStorage.setItem(MASTODON_KEY, v); } catch { /* private window */ } };

/** Copy text, saying so in `status`. */
export async function copyText(text, status, done = t('site.auto.share.copied')) {
  try {
    await navigator.clipboard.writeText(text);
    if (status) status.textContent = done;
  } catch {
    if (status) status.textContent = t('site.auto.share.selectTheWordsAndCopy');
  }
}

/** Ask for the visitor's Mastodon server once (it's remembered on this device), then open a new post there. */
export async function shareToMastodon(text) {
  const server = await uiPrompt(t('site.auto.share.yourMastodonServer'), remembered(), {
    title: t('site.auto.share.shareOnMastodon'), ok: t('site.auto.share.openMastodon'), placeholder: 'mastodon.social',
    help: t('site.auto.share.eachMastodonAccountLivesOn'),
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
    title: t('site.auto.share.qrCode'), message: t('site.auto.share.forPostersSlidesAndHandouts'),
    build: () => {
      const box = h('div', { class: 'share-qr' });
      const dl = h('button', { type: 'button', class: 'btn btn-sm', disabled: true }, icon('download', 14), t('site.auto.share.saveAsSvg'));
      qrSvg(url, t('site.auto.share.qrCodeThatOpens', { title })).then((svg) => {
        box.prepend(svg);
        dl.disabled = false;
        dl.onclick = () => save(new Blob([svg.outerHTML], { type: 'image/svg+xml' }), `${fileName(title)}-qr.svg`);
      }).catch(() => { box.textContent = t('site.auto.share.theQrCodeCouldntBe'); });
      return h('div', { class: 'share-qr-wrap' }, box, h('small', { class: 'muted share-url' }, url.replace(/^https?:\/\//, '')), dl);
    },
  });
}

function showEmbed(src, title, height, maxWidth) {
  const code = embedSnippet(src, title, { height, maxWidth });
  return uiPanel({
    title: t('site.auto.share.showItOnAnotherSite'), message: t('site.auto.share.pasteThisWhereTheOther'),
    build: () => {
      const status = h('span', { class: 'muted', role: 'status' });
      const area = h('textarea', { class: 'textarea share-code', readonly: true, rows: 4, 'aria-label': t('site.auto.share.embedCode'), onfocus: (e) => e.target.select() }, code);
      return h('div', { class: 'share-embed' }, area,
        h('div', { class: 'share-embed-row' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => copyText(code, status, t('site.auto.share.codeCopied')) }, icon('copy', 14), t('site.auto.share.copyTheCode')), status));
    },
  });
}

/** The share bar: a row of small buttons, the same size whatever is pressed. */
export function ShareBar({ url, title, text = '', embed = null, height = 480, maxWidth = 640 }) {
  const status = h('span', { class: 'share-status muted', role: 'status' });
  const words = text || title;
  const links = Object.fromEntries(shareLinks(url, words).map((l) => [l.id, l]));
  const out = (id, glyph, label) => h('a', { class: 'share-btn', href: links[id].href, target: '_blank', rel: 'noopener', title: t('site.auto.share.shareOn', { label }) },
    icon(glyph, 15), h('span', {}, label), h('span', { class: 'sr-only' }, ` ${t('site.auto.share.opensInANewTab')}`));
  const btn = (glyph, label, onclick, tip = label) => h('button', { type: 'button', class: 'share-btn', onclick, title: tip }, icon(glyph, 15), h('span', {}, label));
  return h('div', { class: 'share-bar', role: 'group', 'aria-label': t('site.auto.share.share') },
    h('span', { class: 'share-label' }, icon('share', 14), t('site.auto.share.share')),
    btn('link', t('site.auto.share.copyLink'), () => copyText(url, status, t('site.auto.share.linkCopied'))),
    out('bluesky', 'chats', 'Bluesky'),
    btn('chats', 'Mastodon', () => shareToMastodon(`${words} ${url}`), t('site.auto.share.shareOnMastodon')),
    out('linkedin', 'people', 'LinkedIn'),
    out('facebook', 'users', 'Facebook'),
    h('a', { class: 'share-btn', href: links.email.href, title: t('site.auto.share.sendByEmail') }, icon('mail', 15), h('span', {}, t('site.auto.share.email'))),
    btn('tiles', t('site.auto.share.qrCode'), () => showQr(url, title)),
    embed && btn('code', t('site.auto.share.embed'), () => showEmbed(embed, title, height, maxWidth), t('site.auto.share.showItOnAnotherSite')),
    status);
}
