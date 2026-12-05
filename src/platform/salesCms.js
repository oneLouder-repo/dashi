/**
 * The sales site's page editor (Platform admin → Sales site → Pages): Dashi's own hand-built public
 * pages (home.html, safe-ai.html and their French copies) cut into parts an admin can change without
 * touching the files: the main menu, the sections in order, and the closing footer.
 *
 * The files stay the source. A saved version is kept per page and language in the platform document
 * "salesPages" as { sections: [{ key, html, hidden }], nav: [{ label, href, menu }], cta, footer };
 * the server puts it back into the file's shell (composePage) for every visitor. Restoring the
 * original just drops the saved version. The same code runs in the browser for the live preview.
 */

/** The pages the editor knows, by name: the file and its French copy. */
export const CMS_PAGES = {
  home: { file: 'home.html', fr: 'home.fr.html', path: '/' },
  'safe-ai': { file: 'safe-ai.html', fr: 'safe-ai.fr.html', path: '/safe-ai.html' },
};
export const CMS_LANGS = ['en', 'fr'];
export const pageFile = (page, lang) => (lang === 'fr' ? CMS_PAGES[page].fr : CMS_PAGES[page].file);

const MAX_SECTIONS = 40;
const MAX_HTML = 200_000;

/**
 * Where an element opened at `from` (the index of its `<tag`) closes: the index just past its end tag,
 * counting nested tags of the same name. -1 if it never closes.
 */
export function closeOf(html, from, tag) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = from;
  let depth = 0;
  for (let m; (m = re.exec(html));) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return re.lastIndex;
  }
  return -1;
}

/** The top-level elements named `tag` in a stretch of HTML, in order, with where each starts and ends. */
function topLevel(html, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b`, 'gi');
  for (let m; (m = re.exec(html));) {
    const end = closeOf(html, m.index, tag);
    if (end < 0) break;
    out.push({ start: m.index, end, html: html.slice(m.index, end) });
    re.lastIndex = end;
  }
  return out;
}

/** The inside of the first element whose opening tag matches `open` (a regex source), and where it sits. */
function inner(html, open, tag) {
  const m = new RegExp(open, 'i').exec(html);
  if (!m) return null;
  const end = closeOf(html, m.index, tag);
  if (end < 0) return null;
  const from = m.index + m[0].length;
  const to = html.lastIndexOf('<', end - 1);
  return { from, to, html: html.slice(from, to) };
}

const MAIN = '<main\\b[^>]*>';
const NAV = '<nav\\b[^>]*class="[^"]*\\bnav__links\\b[^"]*"[^>]*>';
const CTA = /<a class="btn btn--primary" href="([^"]*)">([^<]*)<\/a>(\s*<\/div>\s*<button class="nav__toggle")/;

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
export const escText = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escText(s).replace(/"/g, '&quot;');
const textOf = (html) => decode(html.replace(/<svg\b[\s\S]*?<\/svg>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

let n = 0;
/** A fresh key for a section in the list (not its HTML id). */
export const newKey = () => `s${Date.now().toString(36)}${(n++).toString(36)}`;

/** One menu item from its `<div class="nav__item">`: the link's words and address, and its dropdown if any. */
function navItem(html) {
  const a = /<a\b[^>]*class="[^"]*\bnav__link\b[^"]*"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i.exec(html);
  const at = html.search(/<div\b[^>]*class="nav__menu"/i);
  const menu = at < 0 ? null : html.slice(at, closeOf(html, at, 'div'));
  return { label: a ? textOf(a[2]) : '', href: a ? decode(a[1]) : '#', menu, ...(a && /aria-current="page"/.test(a[0]) && { current: true }) };
}

/** Cut a page file into the parts the editor shows. */
export function splitPage(html) {
  const main = inner(html, MAIN, 'main');
  const nav = inner(html, NAV, 'nav');
  const foot = /<footer\b/i.exec(html);
  const cta = CTA.exec(html);
  return {
    sections: main ? topLevel(main.html, 'section').map((s) => ({ key: sectionId(s.html) || (sectionGround(s.html) === 'hero' ? 'hero' : newKey()), html: s.html, hidden: false })) : [],
    nav: nav ? topLevel(nav.html, 'div').map((d) => navItem(d.html)) : [],
    cta: cta ? { label: decode(cta[2]), href: decode(cta[1]) } : null,
    footer: foot ? html.slice(foot.index, closeOf(html, foot.index, 'footer')) : null,
  };
}

const CHEV = '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The main menu's items back as the kit's markup (a dropdown keeps its panel as it was). */
export function renderNav(items) {
  return '\n' + items.map((it) => it.menu
    ? `      <div class="nav__item">\n        <a class="nav__link" href="${escAttr(it.href)}">${escText(it.label)} ${CHEV}</a>\n        ${it.menu}\n      </div>`
    : `      <div class="nav__item"><a class="nav__link" href="${escAttr(it.href)}"${it.current ? ' aria-current="page"' : ''}>${escText(it.label)}</a></div>`).join('\n') + '\n    ';
}

/** A saved version put back into the page file's shell: the menu, the button, the sections and the footer. */
export function composePage(shell, saved) {
  let html = shell;
  if (saved.nav) {
    const nav = inner(html, NAV, 'nav');
    if (nav) html = html.slice(0, nav.from) + renderNav(saved.nav) + html.slice(nav.to);
  }
  if (saved.cta?.label) html = html.replace(CTA, (m, href, label, rest) => `<a class="btn btn--primary" href="${escAttr(saved.cta.href || href)}">${escText(saved.cta.label)}</a>${rest}`);
  if (saved.sections) {
    const main = inner(html, MAIN, 'main');
    if (main) {
      const body = saved.sections.filter((s) => !s.hidden).map((s) => `  ${s.html.trim()}`).join('\n\n');
      html = html.slice(0, main.from) + '\n' + body + '\n' + (/\n\s*\n\s*$/.test(main.html) ? '\n' : '') + html.slice(main.to);
    }
  }
  if (saved.footer) {
    const at = html.search(/<footer\b/i);
    if (at >= 0) html = html.slice(0, at) + saved.footer.trim() + html.slice(closeOf(html, at, 'footer'));
  }
  return html;
}

/** The section's HTML id (`<section id="plan">`), or '' if it has none. */
export function sectionId(html) {
  const open = /^<section\b[^>]*>/i.exec(html.trim())?.[0] ?? '';
  return /\bid="([^"]+)"/.exec(open)?.[1] ?? '';
}

/** A name for a section in the list: its first heading's words, else its id. */
export function sectionTitle(html) {
  const h = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(html);
  return (h && textOf(h[1])) || sectionId(html) || '';
}

/** Which ground a section sits on (the kit's ground-* classes; a hero is its own). */
export function sectionGround(html) {
  const cls = /^<section\b[^>]*class="([^"]*)"/i.exec(html.trim())?.[1] ?? '';
  if (/\bhero\b/.test(cls)) return 'hero';
  return /\bground-(surface|inverse|brand)\b/.exec(cls)?.[1] ?? 'base';
}

/** The same section on another ground: swaps the ground-* class on its opening tag. */
export function withGround(html, ground) {
  return html.replace(/^(\s*<section\b[^>]*?)(?:\sclass="([^"]*)")?(?=[\s>])/i, (m, head, cls) => {
    const kept = String(cls ?? '').split(/\s+/).filter((c) => c && !/^ground-/.test(c));
    if (ground !== 'base') kept.push(`ground-${ground}`);
    return `${head.replace(/\sclass="[^"]*"/, '')} class="${kept.join(' ')}"`;
  });
}

/**
 * Only the platform admin saves here, but saved HTML is served to every visitor, so it is cleaned the
 * same way every time: no scripts, frames, plug-ins or forms, no on* handlers, no javascript: links,
 * and none of the editor's own marks.
 */
export function cleanHtml(html, { keep = [] } = {}) {
  const BAD = ['script', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link', 'noscript', 'template', 'style'].filter((x) => !keep.includes(x)).join('|');
  const cleanTag = (tag) => {
    let out = tag, was;
    do {
      was = out;
      out = out
        .replace(/[\s/]on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, ' ')
        .replace(/[\s/](href|src|action|formaction|xlink:href)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (m, attr, v) => (/^["']?\s*(javascript|vbscript|data):/i.test(v.replace(/[\s\p{Cc}]/gu, '')) ? ' ' : m))
        .replace(/\s(contenteditable|spellcheck|data-cms-[\w-]+)(="[^"]*")?(?=[\s/>])/gi, '');
    } while (out !== was);
    return out;
  };
  let out = String(html ?? '').slice(0, MAX_HTML), was;
  // Repeat until nothing changes, so a tag hidden inside another (<scr<script>ipt>) can't survive one pass.
  do {
    was = out;
    out = out
      .replace(new RegExp(`<(${BAD})\\b[\\s\\S]*?(<\\/\\1[^>]*>|$)`, 'gi'), '')
      .replace(new RegExp(`<\\/?(${BAD})\\b[^>]*>?`, 'gi'), '')
      .replace(/<[a-z][^>]*>/gi, cleanTag);
  } while (out !== was);
  return out;
}

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const safeHref = (v) => { const s = str(v, 500); return /^\s*(javascript|vbscript|data):/i.test(s) ? '#' : s || '#'; };

/** A saved version from the editor, checked: anything not shaped right is dropped or refused. */
export function cleanSaved(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.sections)) throw new Error('Not a page');
  const seen = new Set();
  const sections = body.sections.slice(0, MAX_SECTIONS).map((s) => {
    let key = str(s?.key, 60).replace(/[^\w-]/g, '') || newKey();
    while (seen.has(key)) key = newKey();
    seen.add(key);
    const html = cleanHtml(s?.html).trim();
    return /^<section\b/i.test(html) && /<\/section>$/i.test(html) ? { key, html, hidden: !!s?.hidden } : null;
  }).filter(Boolean);
  const nav = Array.isArray(body.nav) ? body.nav.slice(0, 12).map((it) => ({
    label: str(it?.label, 60), href: safeHref(it?.href), ...(it?.current && { current: true }),
    menu: it?.menu && /^<div\b[^>]*class="nav__menu"/i.test(String(it.menu)) ? cleanHtml(it.menu) : null,
  })).filter((it) => it.label) : null;
  const cta = body.cta && str(body.cta.label, 40) ? { label: str(body.cta.label, 40), href: safeHref(body.cta.href) } : null;
  const footer = typeof body.footer === 'string' && /^\s*<footer\b/i.test(body.footer) ? cleanHtml(body.footer) : null;
  return { sections, nav, cta, footer };
}

/**
 * New sections to start from, built from the kit the pages already use (the taste kit's grid, stacks,
 * grounds and buttons), so a new section sits in the page like the hand-built ones. Words are
 * placeholders in the page's language.
 */
export const SECTION_TEMPLATES = [
  { id: 'text', html: (w, id) => `<section class="section" id="${id}" aria-labelledby="${id}-h">
    <div class="wrap">
      <div class="grid">
        <h2 class="span-5" id="${id}-h">${w.heading}</h2>
        <div class="span-6 start-7 stack-4">
          <p class="muted">${w.para}</p>
          <p class="muted">${w.para2}</p>
        </div>
      </div>
    </div>
  </section>` },
  { id: 'statement', html: (w, id) => `<section class="section statement" id="${id}" aria-labelledby="${id}-h">
    <div class="wrap">
      <div class="section-head">
        <h2 id="${id}-h">${w.statement}</h2>
        <p class="t-lead">${w.lead}</p>
      </div>
    </div>
  </section>` },
  { id: 'points', html: (w, id) => `<section class="section" id="${id}" aria-labelledby="${id}-h">
    <div class="wrap stack-8">
      <h2 id="${id}-h">${w.heading}</h2>
      <div class="grid">
        <div class="span-4 stack-3"><h3>${w.point1}</h3><p class="muted">${w.pointText}</p></div>
        <div class="span-4 stack-3"><h3>${w.point2}</h3><p class="muted">${w.pointText}</p></div>
        <div class="span-4 stack-3"><h3>${w.point3}</h3><p class="muted">${w.pointText}</p></div>
      </div>
    </div>
  </section>` },
  { id: 'list', html: (w, id) => `<section class="section ground-surface" id="${id}" aria-labelledby="${id}-h">
    <div class="wrap">
      <div class="grid">
        <div class="span-5 stack-6">
          <h2 id="${id}-h">${w.heading}</h2>
          <p class="t-lead">${w.lead}</p>
        </div>
        <ul class="span-6 start-7 stack-3">
          <li>${w.item1}</li>
          <li>${w.item2}</li>
          <li>${w.item3}</li>
        </ul>
      </div>
    </div>
  </section>` },
  { id: 'action', html: (w, id) => `<section class="section ground-inverse" id="${id}" aria-labelledby="${id}-h">
    <div class="wrap">
      <div class="section-head stack-6">
        <h2 id="${id}-h">${w.action}</h2>
        <p class="t-lead">${w.lead}</p>
        <div class="btn-row"><a class="btn btn--primary" href="/signup.html">${w.button}</a></div>
      </div>
    </div>
  </section>` },
];

/** A new section from a template, with an id the page doesn't use yet. */
export function sectionFrom(templateId, words, taken = []) {
  const tpl = SECTION_TEMPLATES.find((x) => x.id === templateId) ?? SECTION_TEMPLATES[0];
  let id = tpl.id, i = 2;
  while (taken.includes(id)) id = `${tpl.id}-${i++}`;
  return { key: newKey(), html: tpl.html(words, id), hidden: false };
}

/** A copy of a section, with its ids (and the aria references to them) made new. */
export function duplicateSection(section, taken = []) {
  const ids = [...section.html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  let html = section.html;
  for (const id of ids) {
    let nid = `${id}-copy`, i = 2;
    while (taken.includes(nid) || ids.includes(nid)) nid = `${id}-copy${i++}`;
    taken = [...taken, nid];
    html = html.replace(new RegExp(`(\\s(?:id|aria-labelledby|aria-describedby|for)=")${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g'), `$1${nid}"`);
  }
  return { key: newKey(), html, hidden: false };
}

/** Every HTML id used in a list of sections (so new ones don't clash). */
export const idsIn = (sections) => sections.flatMap((s) => [...s.html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

/** Placeholder words for new sections, in the page's own language (they are page content, not the editor's). */
export const TEMPLATE_WORDS = {
  en: {
    heading: 'A heading that says one thing', para: 'Write two or three plain sentences here. Say what changes for the reader, not what the feature is called.',
    para2: 'A second paragraph can add a detail or an example.', statement: 'One line worth stopping for', lead: 'A short line under it that backs it up.',
    point1: 'First point', point2: 'Second point', point3: 'Third point', pointText: 'One or two sentences on this point.',
    item1: 'Something people get', item2: 'Something else they get', item3: 'A third thing', action: 'Ready when you are', button: 'Start free',
  },
  fr: {
    heading: 'Un titre qui dit une seule chose', para: 'Écrivez ici deux ou trois phrases simples. Dites ce qui change pour la personne qui lit, pas le nom de la fonction.',
    para2: 'Un deuxième paragraphe peut ajouter un détail ou un exemple.', statement: 'Une phrase qui mérite qu’on s’y arrête', lead: 'Une courte phrase dessous qui l’appuie.',
    point1: 'Premier point', point2: 'Deuxième point', point3: 'Troisième point', pointText: 'Une ou deux phrases sur ce point.',
    item1: 'Ce que les gens obtiennent', item2: 'Autre chose qu’ils obtiennent', item3: 'Une troisième chose', action: 'Prêts quand vous l’êtes', button: 'Commencer gratuitement',
  },
};
