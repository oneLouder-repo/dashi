import { t } from '../i18n/index.js';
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
  { id: 'harbour', label: t('web.siteDesign.harbour'), blurb: t('web.siteDesign.aFullWidthBannerWith'), hero: 'masthead', collection: 'classic' },
  { id: 'commons', label: t('web.siteDesign.commons'), blurb: t('web.siteDesign.aColourBandWithThe'), hero: 'band', collection: 'classic' },
  { id: 'journal', label: t('web.siteDesign.journal'), blurb: t('web.siteDesign.aCentredNameplateFineRules'), hero: 'plain', collection: 'classic' },
  { id: 'field', label: t('web.siteDesign.fieldNotes'), blurb: t('web.siteDesign.warmPaperARoundedBanner'), hero: 'soft', collection: 'classic' },
  { id: 'signal', label: t('web.siteDesign.signal'), blurb: t('web.siteDesign.deepColourBigNumbersAnd'), hero: 'band', collection: 'classic' },
  // Nordic: modern, minimal and quiet. Paper-white ground, hairline rules, light large type,
  // and the org's colour kept for small marks. Each is shaped for one kind of site.
  { id: 'fjord', label: t('web.siteDesign.fjord'), kind: t('web.siteDesign.kindOrganisation'), blurb: t('web.siteDesign.yourMissionInLargeLight'), hero: 'plain', collection: 'nordic', type: 'grotesk', masthead: 'tide' },
  { id: 'atelier', label: t('web.siteDesign.atelier'), kind: t('web.siteDesign.kindPortfolio'), blurb: t('web.siteDesign.aShortStatementThenThe'), hero: 'plain', collection: 'nordic', type: 'grotesk', masthead: 'contours' },
  { id: 'linen', label: t('web.siteDesign.linen'), kind: t('web.siteDesign.kindBlog'), blurb: t('web.siteDesign.oneCalmReadingColumnSerif'), hero: 'plain', collection: 'nordic', type: 'serif', masthead: 'none' },
  { id: 'birch', label: t('web.siteDesign.birch'), kind: t('web.siteDesign.kindPersonal'), blurb: t('web.siteDesign.aRoundPortraitYourName'), hero: 'plain', collection: 'nordic', type: 'sans', masthead: 'canopy' },
  { id: 'stream', label: t('web.siteDesign.stream'), kind: t('web.siteDesign.kindSocialHome'), blurb: t('web.siteDesign.aProfileWithACover'), hero: 'plain', collection: 'nordic', type: 'sans', masthead: 'ripples' },
  { id: 'echo', label: t('web.siteDesign.echo'), kind: t('web.siteDesign.kindShow'), blurb: t('web.siteDesign.squareCoverArtBesideThe'), hero: 'plain', collection: 'nordic', type: 'grotesk', masthead: 'river' },
];
export const COLLECTIONS = [
  { id: 'classic', label: t('web.siteDesign.classic'), blurb: t('web.siteDesign.colourfulAndFamiliar') },
  { id: 'nordic', label: t('web.siteDesign.nordic'), blurb: t('web.siteDesign.modernMinimalLotsOfWhite') },
];
export const templateById = Object.fromEntries(TEMPLATES.map((tt) => [tt.id, tt]));

/** Banners drawn in the org's own colours (src/site/mastheads.js), plus your own picture. */
export const MASTHEADS = [
  { id: 'ripples', label: t('web.siteDesign.ripples'), blurb: t('web.siteDesign.ringsSpreadingOnStillWater') },
  { id: 'hills', label: t('web.siteDesign.hillsAtDawn'), blurb: t('web.siteDesign.layeredHillsUnderALow') },
  { id: 'canopy', label: t('web.siteDesign.canopy'), blurb: t('web.siteDesign.aForestEdgeAgainstThe') },
  { id: 'river', label: t('web.siteDesign.river'), blurb: t('web.siteDesign.aRiverWindingThroughFields') },
  { id: 'contours', label: t('web.siteDesign.contours'), blurb: t('web.siteDesign.topographicLinesLikeATrail') },
  { id: 'confluence', label: t('web.siteDesign.confluence'), blurb: t('web.siteDesign.peopleAndGroupsJoinedUp') },
  { id: 'tide', label: t('web.siteDesign.tide'), blurb: t('web.siteDesign.longWavesRollingIn') },
  { id: 'prairie', label: t('web.siteDesign.prairie'), blurb: t('web.siteDesign.fieldsToTheHorizonA') },
];
export const MASTHEAD_HEIGHTS = [{ id: 's', label: t('web.siteDesign.slim') }, { id: 'm', label: t('web.siteDesign.medium') }, { id: 'l', label: t('web.siteDesign.tall') }];

export const SITE_FONTS = [
  { id: 'sans', label: t('web.siteDesign.cleanSans'), blurb: t('web.siteDesign.plainAndModern') },
  { id: 'serif', label: t('web.siteDesign.warmSerif'), blurb: t('web.siteDesign.bookishHeadings') },
  { id: 'rounded', label: t('web.siteDesign.friendly'), blurb: t('web.siteDesign.softRoundedLetters') },
  { id: 'grotesk', label: t('web.siteDesign.boldGrotesk'), blurb: t('web.siteDesign.tightConfidentHeadings') },
];
export const HEADERS = [
  { id: 'light', label: t('web.siteDesign.light'), blurb: t('web.siteDesign.whiteBarColouredLinks') },
  { id: 'solid', label: t('web.siteDesign.solid'), blurb: t('web.siteDesign.aBarInYourMain') },
  { id: 'over', label: t('web.siteDesign.overTheBanner'), blurb: t('web.siteDesign.seeThroughOnTopOf') },
];

const LEGACY = { band: 'commons', soft: 'field', plain: 'journal' };

/** A site's design, with defaults filled in (older sites only had hero and type). */
export function siteDesign(site) {
  const look = site?.look ?? {};
  const template = templateById[look.template] ? look.template : LEGACY[look.hero] ?? 'harbour';
  const tt = templateById[template];
  const set = Object.fromEntries(Object.entries(look.masthead ?? {}).filter(([, v]) => v !== undefined));
  /** @type {Record<string, any>} */
  const masthead = { preset: tt.masthead ?? (template === 'journal' ? 'contours' : 'ripples'), image: null, height: template === 'harbour' ? 'l' : 'm', focus: 50, ...set };
  if (masthead.preset === 'upload' && !masthead.image) masthead.preset = 'ripples';
  const type = SITE_FONTS.some((f) => f.id === look.type) ? look.type : tt.type ?? (template === 'journal' ? 'serif' : 'sans');
  const header = HEADERS.some((x) => x.id === look.header) ? look.header : template === 'harbour' ? 'over' : template === 'signal' ? 'solid' : 'light';
  return { template, masthead, type, header, hero: tt.hero, collection: tt.collection };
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
