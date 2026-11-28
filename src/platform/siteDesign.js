/**
 * How a public site is designed (Web → Look and feel): a template
 * (the composition of every page), a masthead banner across the top, and
 * the type. Colours and shapes come from the org's theme (themes.js), so
 * every template wears the org's own palette.
 *
 * site.look = {
 *   template: 'harbour' | 'commons' | 'journal' | 'field' | 'signal'           (classic)
 *           | 'fjord' | 'atelier' | 'linen' | 'birch' | 'stream' | 'echo'       (Nordic, alpha 0.4.2)
 *   masthead: { preset: <MASTHEADS id> | 'upload' | 'none', image: dataUrl | null, height: 's' | 'm' | 'l', focus: 0..100 },
 *   type: 'sans' | 'serif' | 'rounded' | 'grotesk',
 *   header: 'light' | 'solid' | 'over',          (harbour: over the banner by default)
 *   hero,                                         older sites: band | soft | plain, read as a template
 * }
 * Pure data, so the server and tests can read it.
 */
export const TEMPLATES = [
  { id: 'harbour', label: 'Harbour', blurb: 'A full-width banner with your mission set over it, then calm white sections.', hero: 'masthead', collection: 'classic' },
  { id: 'commons', label: 'Commons', blurb: 'A colour band with the banner beside your words. Friendly and familiar.', hero: 'band', collection: 'classic' },
  { id: 'journal', label: 'Journal', blurb: 'A centred nameplate, fine rules and serif headings, like a community paper.', hero: 'plain', collection: 'classic' },
  { id: 'field', label: 'Field notes', blurb: 'Warm paper, a rounded banner card and soft tints. Unhurried.', hero: 'soft', collection: 'classic' },
  { id: 'signal', label: 'Signal', blurb: 'Deep colour, big numbers and bold type. For reports that need to land.', hero: 'band', collection: 'classic' },
  // Nordic: modern, minimal and quiet. Paper-white ground, hairline rules, light large type,
  // and the org's colour kept for small marks. Each is shaped for one kind of site.
  { id: 'fjord', label: 'Fjord', kind: 'Organisation', blurb: 'Your mission in large, light type, a wide picture below, numbers between fine rules.', hero: 'plain', collection: 'nordic', type: 'grotesk', masthead: 'tide' },
  { id: 'atelier', label: 'Atelier', kind: 'Portfolio', blurb: 'A short statement, then the work: big pictures in an open two-column grid.', hero: 'plain', collection: 'nordic', type: 'grotesk', masthead: 'contours' },
  { id: 'linen', label: 'Linen', kind: 'Blog', blurb: 'One calm reading column, serif headings, posts listed by date.', hero: 'plain', collection: 'nordic', type: 'serif', masthead: 'none' },
  { id: 'birch', label: 'Birch', kind: 'Personal', blurb: 'A round portrait, your name and a few lines about you, centred and still.', hero: 'plain', collection: 'nordic', type: 'sans', masthead: 'canopy' },
  { id: 'stream', label: 'Stream', kind: 'Social home', blurb: 'A profile with a cover, your links stacked as buttons, news as a feed.', hero: 'plain', collection: 'nordic', type: 'sans', masthead: 'ripples' },
  { id: 'echo', label: 'Echo', kind: 'Show', blurb: 'Square cover art beside the show’s name, episodes in a quiet list.', hero: 'plain', collection: 'nordic', type: 'grotesk', masthead: 'river' },
];
export const COLLECTIONS = [
  { id: 'classic', label: 'Classic', blurb: 'Colourful and familiar' },
  { id: 'nordic', label: 'Nordic', blurb: 'Modern, minimal, lots of white space' },
];
export const templateById = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));

/** Banners drawn in the org's own colours (src/site/mastheads.js), plus your own picture. */
export const MASTHEADS = [
  { id: 'ripples', label: 'Ripples', blurb: 'Rings spreading on still water' },
  { id: 'hills', label: 'Hills at dawn', blurb: 'Layered hills under a low sun' },
  { id: 'canopy', label: 'Canopy', blurb: 'A forest edge against the sky' },
  { id: 'river', label: 'River', blurb: 'A river winding through fields, from above' },
  { id: 'contours', label: 'Contours', blurb: 'Topographic lines, like a trail map' },
  { id: 'confluence', label: 'Confluence', blurb: 'People and groups, joined up' },
  { id: 'tide', label: 'Tide', blurb: 'Long waves rolling in' },
  { id: 'prairie', label: 'Prairie', blurb: 'Fields to the horizon, a wide sky' },
];
export const MASTHEAD_HEIGHTS = [{ id: 's', label: 'Slim' }, { id: 'm', label: 'Medium' }, { id: 'l', label: 'Tall' }];

export const SITE_FONTS = [
  { id: 'sans', label: 'Clean sans', blurb: 'Plain and modern' },
  { id: 'serif', label: 'Warm serif', blurb: 'Bookish headings' },
  { id: 'rounded', label: 'Friendly', blurb: 'Soft, rounded letters' },
  { id: 'grotesk', label: 'Bold grotesk', blurb: 'Tight, confident headings' },
];
export const HEADERS = [
  { id: 'light', label: 'Light', blurb: 'White bar, coloured links' },
  { id: 'solid', label: 'Solid', blurb: 'A bar in your main colour' },
  { id: 'over', label: 'Over the banner', blurb: 'See-through, on top of the banner' },
];

const LEGACY = { band: 'commons', soft: 'field', plain: 'journal' };

/** A site's design, with defaults filled in (older sites only had hero and type). */
export function siteDesign(site) {
  const look = site?.look ?? {};
  const template = templateById[look.template] ? look.template : LEGACY[look.hero] ?? 'harbour';
  const t = templateById[template];
  const set = Object.fromEntries(Object.entries(look.masthead ?? {}).filter(([, v]) => v !== undefined));
  /** @type {Record<string, any>} */
  const masthead = { preset: t.masthead ?? (template === 'journal' ? 'contours' : 'ripples'), image: null, height: template === 'harbour' ? 'l' : 'm', focus: 50, ...set };
  if (masthead.preset === 'upload' && !masthead.image) masthead.preset = 'ripples';
  const type = SITE_FONTS.some((f) => f.id === look.type) ? look.type : t.type ?? (template === 'journal' ? 'serif' : 'sans');
  const header = HEADERS.some((x) => x.id === look.header) ? look.header : template === 'harbour' ? 'over' : template === 'signal' ? 'solid' : 'light';
  return { template, masthead, type, header, hero: t.hero, collection: t.collection };
}

/**
 * A look switched to another template: the template's own header, type and
 * banner come with it, but a picture of your own stays.
 */
export function templateLook(look = {}, template) {
  const own = look?.masthead?.preset === 'upload' && look.masthead.image;
  return { ...(look ?? {}), template, header: undefined, type: undefined, masthead: own ? look.masthead : { ...(look?.masthead ?? {}), preset: undefined, height: undefined } };
}

/** The template a podcast station's pages wear: its own (Listen → Public station) or, with 'site', its site's. */
export function stationTemplate(station, site) {
  const own = station?.look?.template;
  return own && own !== 'site' && templateById[own] ? own : siteDesign(site).template;
}
