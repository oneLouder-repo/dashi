import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { PLUGINS } from '../plugins.js';
import { LIMITS, FEATURES, PLAN_IDS, PLAN_PLUGINS, GRASSROOTS, DEFAULT_PLANS, allPlans, grassrootsPrice } from '../platform/plans.js';
import { siteContent } from '../platform/salesSite.js';
import { Markdown } from '../ui/markdown.js';
import { LEGAL_KINDS, LEGAL_DEFAULTS, fillLegal } from '../platform/legal.js';
import { Commons } from './commons.js';
import { t, locale, currentLanguage, platformChoices } from '../i18n/index.js';

/**
 * Dashi's own public site, on the root domain: the home page (for anyone
 * not signed in), Plans and pricing, About, Sign up and Contact. One
 * address for everyone: visitors find out and sign up, members sign in
 * and are sent to their org, and the platform admin runs it all.
 *
 *   salesPage(root, page)   page: 'home' | 'pricing' | 'about' | 'signup' | 'contact' | 'legal' | 'commons'
 *
 * The words come from the platform document "site" (edited in Platform
 * admin → Sales site), the plans and prices from "plans".
 */
const pluginOf = (id) => PLUGINS.find((p) => p.id === id);
/** Canadian dollars by default; a visitor can switch the pricing page to US dollars. */
let currency = 'cad';
try { currency = localStorage.getItem('dashi.currency') === 'usd' ? 'usd' : 'cad'; } catch { /* private window */ }
const monthlyOf = (p) => (currency === 'usd' ? p.price.usdMonthly ?? p.price.monthly : p.price.monthly);
const yearlyOf = (p) => (currency === 'usd' ? p.price.usdYearly ?? p.price.yearly : p.price.yearly);
const money = (n) => (currentLanguage() === 'fr'
  ? `${(n % 1 ? n.toFixed(2) : String(n)).replace('.', ',')} $${currency === 'usd' ? ' US' : ' CA'}`
  : `${currency === 'usd' ? 'US$' : 'C$'}${n % 1 ? n.toFixed(2) : n}`);
/** A budget line: C$250,000 or 250 000 $ CA. */
const bigMoney = (n, cur) => (currentLanguage() === 'fr' ? `${n.toLocaleString(locale())} $ ${cur === 'usd' ? 'US' : 'CA'}` : `${cur === 'usd' ? 'US$' : 'C$'}${n.toLocaleString(locale())}`);
/** A plan's words: the translation while the admin kept the default, else what the admin wrote. */
const planWord = (p, field) => {
  const def = DEFAULT_PLANS[p.id];
  const mine = field === 'note' ? p.price.note : p[field];
  return def && mine === (field === 'note' ? def.price.note : def[field]) ? t(`sales.plan.${p.id}.${field}`) : mine;
};
const limitLabel = (l) => t(`sales.limit.${l.id}`);
const featureLabel = (f) => t(`sales.feature.${f.id}`);
/** A limit as the pricing table shows it: no limit, 1 GB, 1.8 million. */
function amount(v, l) {
  if (v == null) return t('sales.amount.none');
  const num = (x) => x.toLocaleString(locale(), { maximumFractionDigits: 1 });
  if (l?.unit === 'MB') return v >= 1024 ? t('sales.amount.gb', { x: num(v / 1024) }) : t('sales.amount.mb', { x: num(v) });
  if (l?.unit === 'K') return v >= 1000 ? t('sales.amount.million', { x: num(v / 1000) }) : t('sales.amount.thousand', { x: num(v) });
  return num(v);
}
const fmtPrice = (p) => (p.price.monthly == null ? t('sales.plan.custom.note') : p.price.monthly === 0 ? t('sales.auto.sales.free') : money(monthlyOf(p)));

async function platformInfo() {
  try {
    const res = await fetch('/api/platform');
    if (res.ok) return await res.json();
  } catch { /* the local prototype has no server */ }
  return { plans: allPlans(), site: siteContent(undefined, currentLanguage()), signup: true, baseDomain: 'dashi.ca', tax: { label: 'HST' } };
}

/* The bar and the footer match Dashi's home page (home.html, built with the taste kit): one opaque 72px
   bar with a hairline, the mark and the name, four plain words, Sign in and the one Start free button. */
const Logo = () => h('a', { href: '/', class: 'sales-logo', 'aria-label': t('sales.auto.sales.dashiHome') }, h('img', { src: '/media/brand/dashi-mark.svg', alt: '', width: 24, height: 24 }), 'Dashi');

/** EN | FR: the visitor's pick for Dashi's own pages, kept on this device (server/app.js ?lang=). */
function LangSwitch() {
  const other = platformChoices().find((l) => l.id !== currentLanguage() && (l.id === 'en' || l.id === 'fr'));
  if (!other) return null;
  return h('a', { class: 'sales-signin sales-lang', href: `?lang=${other.id}`, hreflang: other.id, lang: other.id, 'aria-label': other.name }, other.id.toUpperCase());
}

function Header(page, user) {
  const link = (href, label, id) => h('a', { href, class: page === id ? 'on' : '', 'aria-current': page === id ? 'page' : null }, label);
  return h('header', { class: 'sales-head' },
    h('div', { class: 'sales-bar' },
      Logo(),
      h('nav', { class: 'sales-nav', 'aria-label': 'Dashi' },
        link('/#plan', t('sales.auto.sales.product'), 'home'), link('/safe-ai.html', 'AI', 'ai'), link('/commons.html', t('sales.auto.sales.commons'), 'commons'), link('/pricing.html', t('sales.auto.sales.pricing'), 'pricing'), link('/about.html', t('sales.title.about'), 'about'), link('/contact.html', t('sales.title.contact'), 'contact')),
      h('span', { class: 'spacer' }),
      LangSwitch(),
      user
        ? h('a', { class: 'btn sales-btn', href: '/' }, t('sales.auto.sales.yourOrganisations'))
        : [h('a', { class: 'sales-signin', href: '/login.html?next=/' }, t('sales.auto.sales.signIn')), h('a', { class: 'btn btn-primary sales-btn', href: '/signup.html' }, t('sales.head.startFree'))]));
}

function Footer(site) {
  const col = (title, links) => h('div', { class: 'sales-foot-col' }, h('h3', {}, title), h('ul', {}, links.map(([href, label]) => h('li', {}, h('a', { href }, label)))));
  return h('footer', { class: 'sales-foot' },
    h('div', { class: 'sales-foot-grid' },
      h('div', { class: 'sales-foot-lede' }, Logo(), h('p', {}, t('sales.auto.sales.planningAndImpactSoftwareFor'))),
      col(t('sales.auto.sales.product'), [['/#plan', t('sales.auto.sales.strategy')], ['/#library', t('sales.auto.sales.library')], ['/#publish', t('sales.limit.dashboards')], ['/safe-ai.html', t('sales.auto.sales.aiTools')], ['/commons.html', t('sales.auto.sales.theCommons')]]),
      col(t('sales.auto.sales.plans'), [['/pricing.html', t('sales.auto.sales.pricing')], ['/signup.html', t('sales.auto.sales.signUp')], ['/login.html?next=/', t('sales.auto.sales.signIn')]]),
      col(t('sales.auto.sales.company'), [['/about.html', t('sales.title.about')], ['/about.html#security', t('sales.legal.security.short')], ['/contact.html', t('sales.title.contact')]]),
      col(t('sales.title.legal'), LEGAL_KINDS.map((k) => [`/legal.html?doc=${k.id}`, t(`sales.legal.${k.id}.short`)]))),
    h('p', { class: 'sales-foot-legal' }, t('sales.auto.sales.dashi', { getFullYear: new Date().getFullYear(), email: site.contact.email })));
}

/* -------------------------------------------------------------- home */
function Home({ site, plans }) {
  const { hero } = site;
  return [
    h('section', { class: 'sales-hero' },
      h('div', {},
        h('p', { class: 'eyebrow' }, hero.eyebrow),
        h('h1', {}, hero.title),
        h('p', { class: 'lede' }, hero.text),
        h('div', { class: 'cta-row' },
          h('a', { class: 'btn btn-primary', href: '/signup.html' }, hero.cta),
          h('a', { class: 'btn', href: '/pricing.html' }, t('sales.auto.sales.seePlans')))),
      HeroShot()),
    h('section', { class: 'sales-points' },
      site.points.map((pt) => {
        const p = pluginOf(pt.plugin);
        return h('article', { class: 'sales-point', style: p?.tone ? `--tone:${p.tone}` : '' },
          h('span', { class: 'tone-tile' }, icon(p?.icon ?? 'star', 22)),
          h('h3', {}, pt.title), h('p', {}, pt.text));
      })),
    h('section', { class: 'sales-trust' }, site.trust.map((t) => h('div', {}, icon('check', 18), h('strong', {}, t.title), h('p', {}, t.text)))),
    h('section', { class: 'sales-plans-band' },
      h('h2', {}, t('sales.auto.sales.aPlanForEverySize')),
      PlanCards(plans, { compact: true }),
      h('p', { class: 'center' }, h('a', { href: '/pricing.html' }, t('sales.auto.sales.compareEverythingInEachPlan')))),
  ];
}

/** The real Dashi: the ecosystem mapper from the Kestrel Bay demo, in a window. */
function HeroShot() {
  return h('figure', { class: 'sales-hero-shot' },
    h('div', { class: 'sales-hero-bar', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    h('img', { src: '/media/home/ui-ecosystem.webp', width: 1600, height: 956, alt: t('sales.auto.sales.dashisEcosystemMapForA'), fetchpriority: 'high', decoding: 'async' }));
}

/* ----------------------------------------------------------- pricing */
let taxLabel = 'HST';
function PlanCards(plans, { compact = false } = {}) {
  return h('div', { class: 'plan-cards' }, PLAN_IDS.map((id) => {
    const p = plans[id];
    const line = (k) => {
      const v = p.limits[k];
      if (k === 'storageMb') return t('sales.card.storage', { amount: amount(v, { unit: 'MB' }) });
      if (v === 0) return null;
      return v == null ? t(`sales.card.unlimited.${k}`) : t(`sales.card.count.${k}`, { n: v });
    };
    const key = ['users', 'maps', 'plans', 'dashboards', 'storageMb'].map(line).filter(Boolean);
    return h('article', { class: `plan-card ${id === 'standard' ? 'featured' : ''}` },
      id === 'standard' && h('span', { class: 'badge badge-primary badge-sm plan-flag' }, t('sales.auto.sales.mostChosen')),
      h('h3', {}, planWord(p, 'label')),
      h('p', { class: 'plan-price' }, h('strong', {}, fmtPrice(p)), p.price.monthly ? h('span', {}, ` ${planWord(p, 'note')}`) : null),
      p.price.monthly ? h('p', { class: 'plan-tax' }, yearlyOf(p) ? t('sales.auto.sales.orAYearTwoMonths', { money: money(yearlyOf(p)), x: currency === 'usd' ? t('sales.auto.sales.taxIncluded') : t('sales.auto.sales.includes2', { taxLabel }) }) : t('sales.auto.sales.includes', { taxLabel })) : null,
      GRASSROOTS.plans.includes(id) && monthlyOf(p) ? h('p', { class: 'plan-grass' }, t('sales.auto.sales.grassrootsRateAMonth', { money: money(grassrootsPrice(monthlyOf(p))) })) : null,
      h('p', { class: 'plan-tag' }, planWord(p, 'tagline')),
      !compact && h('ul', { class: 'plan-list' },
        key.map((t) => h('li', {}, icon('check', 14), t)),
        p.features.socialLogin && h('li', {}, icon('check', 14), t('sales.auto.sales.googleFacebookAndMicrosoftSign')),
        p.features.customDomain && h('li', {}, icon('check', 14), t('sales.auto.sales.yourOwnDomain')),
        p.features.liveSocial && h('li', {}, icon('check', 14), t('sales.auto.sales.postToBlueskyMastodonAnd')),
        p.features.linkedOrgs && h('li', {}, icon('check', 14), t('sales.auto.sales.linkedOrganisations'))),
      h('a', { class: `btn btn-sm ${id === 'standard' ? 'btn-primary' : ''}`, href: id === 'custom' ? '/contact.html?plan=custom' : `/signup.html?plan=${id}` }, id === 'custom' ? t('sales.auto.sales.talkToUs') : id === 'free' ? t('sales.title.signup') : t('sales.auto.sales.startWith', { planWord: planWord(p, 'label') })));
  }));
}

function Pricing({ plans, site }) {
  const cards = PlanCards(plans);
  function CurrencyPicker() {
    return h('div', { class: 'cur-pick', role: 'group', 'aria-label': t('sales.auto.sales.currency') }, ['cad', 'usd'].map((c) => h('button', {
      type: 'button', class: currency === c ? 'on' : '', 'aria-pressed': String(currency === c),
      onclick: () => {
        currency = c;
        try { localStorage.setItem('dashi.currency', c); } catch { /* fine */ }
        // Redraw the cards section in place; the comparison table has no prices.
        cards.closest('.sales-section')?.replaceWith(Pricing({ plans, site })[0]);
      },
    }, c === 'cad' ? 'CAD' : 'USD')));
  }
  const yes = h('span', { class: 'yes' }, icon('check', 16), h('span', { class: 'sr-only' }, t('sales.auto.sales.included')));
  const no = () => h('span', { class: 'no', 'aria-label': t('sales.auto.sales.notIncluded') }, '—');
  return [
    h('section', { class: 'sales-section' },
      h('h1', {}, t('sales.title.pricing')),
      h('p', { class: 'lede' }, currency === 'usd' ? String(site.pricingNote).replace(/Canadian dollars/i, 'US dollars').replace(/dollars canadiens/i, 'dollars américains') : site.pricingNote),
      CurrencyPicker(),
      cards,
      h('p', { class: 'plan-grass-note' }, icon('spark', 15), ' ', t('sales.grassNote', { percent: GRASSROOTS.percent, budget: currency === 'usd' ? bigMoney(GRASSROOTS.budgetUsd, 'usd') : bigMoney(GRASSROOTS.budgetCad, 'cad') }))),
    h('section', { class: 'sales-section' },
      h('h2', {}, t('sales.auto.sales.everythingInEachPlan')),
      h('div', { class: 'table-scroll' }, h('table', { class: 'compare-table' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), PLAN_IDS.map((id) => h('th', { scope: 'col' }, planWord(plans[id], 'label'))))),
        h('tbody', {},
          h('tr', { class: 'group' }, h('th', { colspan: PLAN_IDS.length + 1 }, t('sales.auto.sales.plugins'))),
          PLAN_PLUGINS.map((pid) => h('tr', {}, h('th', { scope: 'row' }, pluginOf(pid)?.name ?? pid), PLAN_IDS.map((id) => h('td', {}, plans[id].plugins[pid] ? yes.cloneNode(true) : no())))),
          h('tr', { class: 'group' }, h('th', { colspan: PLAN_IDS.length + 1 }, t('sales.auto.sales.howMuch'))),
          LIMITS.map((l) => h('tr', {}, h('th', { scope: 'row' }, limitLabel(l)), PLAN_IDS.map((id) => h('td', {}, plans[id].limits[l.id] === 0 ? no() : amount(plans[id].limits[l.id], l))))),
          h('tr', { class: 'group' }, h('th', { colspan: PLAN_IDS.length + 1 }, t('sales.auto.sales.features'))),
          h('tr', {}, h('th', { scope: 'row' }, t('sales.auto.sales.address')), PLAN_IDS.map((id) => h('td', {}, plans[id].features.customDomain ? t('sales.auto.sales.yourOwnDomainAndYourorg') : 'yourorg.dashi.ca'))),
          FEATURES.filter((f) => f.id !== 'customDomain').map((f) => h('tr', {}, h('th', { scope: 'row' }, featureLabel(f)), PLAN_IDS.map((id) => h('td', {}, plans[id].features[f.id] ? yes.cloneNode(true) : no())))))))),
  ];
}

/* ------------------------------------------------------------- about */
function About({ site }) {
  const a = site.about;
  return [
    h('section', { class: 'sales-section narrow' },
      h('h1', {}, a.title),
      h('p', { class: 'lede' }, a.intro),
      a.sections.map((s) => h('div', { class: 'about-block', id: /security/i.test(s.title) ? 'security' : null }, h('h2', {}, s.title), h('p', {}, s.text))),
      h('h2', {}, t('sales.auto.sales.questions')),
      h('div', { class: 'faq' }, a.faq.map((f) => h('details', {}, h('summary', {}, f.q), h('p', {}, f.a))))),
  ];
}

/* ------------------------------------------------------------ sign-up */
function Signup({ plans, signup, baseDomain }, user) {
  if (!signup) return [h('section', { class: 'sales-section narrow' }, h('h1', {}, t('sales.auto.sales.signUpIsClosedFor')), h('p', {}, `${t('sales.auto.sales.wereOpeningDashiToA')} `, h('a', { href: '/contact.html' }, t('sales.auto.sales.writeToUs')), ` ${t('sales.auto.sales.andWellBeInTouch')}`))];
  const params = new URLSearchParams(location.search);
  const want = PLAN_IDS.includes(params.get('plan')) ? params.get('plan') : 'free';
  const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 40);
  const f = {
    orgName: h('input', { class: 'input', name: 'orgName', required: true, placeholder: t('sales.auto.sales.riverbendCommunityFoodHub'), autocomplete: 'organization' }),
    slug: h('input', { class: 'input', name: 'slug', required: true, pattern: '[a-z0-9-]+', placeholder: t('sales.slugExample') }),
    name: h('input', { class: 'input', name: 'name', required: !user, autocomplete: 'name' }),
    email: h('input', { class: 'input', name: 'email', type: 'email', required: !user, autocomplete: 'email' }),
    password: h('input', { class: 'input', name: 'password', type: 'password', minlength: 10, required: !user, autocomplete: 'new-password' }),
    plan: h('select', { class: 'select', name: 'plan' }, PLAN_IDS.filter((id) => id !== 'custom').map((id) => h('option', { value: id, selected: id === want }, `${planWord(plans[id], 'label')} (${fmtPrice(plans[id])}${plans[id].price.monthly ? ` ${t('sales.plan.network.note')}` : ''})`))),
    website: h('input', { name: 'website', tabindex: -1, autocomplete: 'off', class: 'hp', 'aria-hidden': 'true' }),
  };
  let edited = false;
  f.orgName.addEventListener('input', () => { if (!edited) f.slug.value = slugify(f.orgName.value); });
  f.slug.addEventListener('input', () => { edited = true; });
  const msg = h('p', { class: 'form-msg', role: 'alert' });
  const field = (label, el, hint) => h('label', { class: 'field' }, h('span', {}, label), el, hint && h('small', { class: 'muted' }, hint));
  const accept = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'accept', required: true });
  const grassroots = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'grassroots' });
  const form = h('form', { class: 'signup-form', onsubmit: async (e) => {
    e.preventDefault();
    msg.textContent = '';
    const body = { ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), accept: accept.checked, grassroots: grassroots.checked };
    try {
      const res = await fetch('/api/signup', { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify(body) });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error ?? t('sales.auto.sales.thatDidntWorkTryAgain'));
      form.replaceWith(h('div', { class: 'signup-done' },
        h('h2', {}, t('sales.auto.sales.isReady', { name: out.org.name })),
        h('p', {}, `${t('sales.auto.sales.itsAddressIs', { replace: out.org.url.replace(/^https?:\/\//, '') })} `, out.plan !== 'free' ? `It starts on Seed; we’ll be in touch about ${planWord(plans[out.plan], 'label')} within two working days.` : ''),
        h('a', { class: 'btn btn-primary', href: out.open }, t('sales.auto.sales.openIt'))));
    } catch (err) { msg.textContent = err.message; }
  } },
    field(t('sales.auto.sales.organisation'), f.orgName),
    field(t('sales.auto.sales.address'), h('span', { class: 'slug-field' }, f.slug, h('span', { class: 'muted' }, `.${baseDomain}`)), t('sales.auto.sales.lettersNumbersAndDashesYou')),
    !user && [field(t('sales.auto.sales.yourName'), f.name), field(t('sales.auto.sales.email'), f.email, t('sales.auto.sales.youllSignInWithThis')), field(t('sales.auto.sales.password'), f.password, 'At least 10 characters; a short sentence works well.')],
    user && h('p', { class: 'muted' }, t('sales.signedInAs', { email: user.email })),
    field('Plan', f.plan, t('sales.auto.sales.everyOrganisationStartsOnSeed')),
    h('label', { class: 'check signup-accept' }, grassroots, h('span', {}, t('sales.grassTick', { cad: bigMoney(GRASSROOTS.budgetCad, 'cad'), usd: bigMoney(GRASSROOTS.budgetUsd, 'usd'), percent: GRASSROOTS.percent }))),
    f.website,
    h('label', { class: 'check signup-accept' }, accept, h('span', {}, `${t('sales.auto.sales.iAgreeToThe')} `, h('a', { href: '/legal.html?doc=terms', target: '_blank' }, t('sales.legal.terms.label')), ` ${t('sales.auto.sales.andThe')} `, h('a', { href: '/legal.html?doc=privacy', target: '_blank' }, t('sales.legal.privacy.label')), '.')),
    msg,
    h('button', { class: 'btn btn-primary', type: 'submit' }, t('sales.auto.sales.createOurSpace')),
    h('p', { class: 'muted small' }, `${t('sales.auto.sales.alreadyOnDashi')} `, h('a', { href: '/login.html?next=/' }, t('sales.auto.sales.signIn')), '.'));
  return [h('section', { class: 'sales-section signup' },
    h('div', {}, h('h1', {}, t('sales.auto.sales.startWithDashi')), h('p', { class: 'lede' }, t('sales.auto.sales.yourOrganisationGetsItsOwn')),
      h('ul', { class: 'plan-list' }, [t('sales.auto.sales.yourOwnAddressAndPublic'), t('sales.auto.sales.inviteYourTeamByEmail'), t('sales.auto.sales.moveUpAPlanAny')].map((t) => h('li', {}, icon('check', 14), t)))),
    form)];
}

/* ------------------------------------------------------------ contact */
function Contact({ site }) {
  const plan = new URLSearchParams(location.search).get('plan');
  const f = {
    name: h('input', { class: 'input', name: 'name', autocomplete: 'name' }),
    email: h('input', { class: 'input', name: 'email', type: 'email', required: true, autocomplete: 'email' }),
    org: h('input', { class: 'input', name: 'org', autocomplete: 'organization' }),
    message: h('textarea', { class: 'textarea', name: 'message', rows: 6, required: true }, plan === 'custom' ? `${t('sales.auto.sales.wereInterestedInTheCustom')} ` : ''),
    website: h('input', { name: 'website', tabindex: -1, autocomplete: 'off', class: 'hp', 'aria-hidden': 'true' }),
  };
  const msg = h('p', { class: 'form-msg', role: 'alert' });
  const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const form = h('form', { class: 'signup-form', onsubmit: async (e) => {
    e.preventDefault();
    const body = { ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), plan };
    const res = await fetch('/api/contact', { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify(body) }).catch(() => null);
    if (res?.ok) form.replaceWith(h('div', { class: 'signup-done' }, h('h2', {}, t('sales.auto.sales.thankYou')), h('p', {}, site.contact.note)));
    else msg.textContent = (await res?.json().catch(() => null))?.error ?? t('sales.auto.sales.thatDidntSendTryAgain');
  } }, field(t('sales.auto.sales.yourName'), f.name), field(t('sales.auto.sales.email'), f.email), field(t('sales.auto.sales.organisation'), f.org), field(t('sales.auto.sales.message'), f.message), f.website, msg, h('button', { class: 'btn btn-primary', type: 'submit' }, t('sales.auto.sales.send')));
  return [h('section', { class: 'sales-section signup' },
    h('div', {}, h('h1', {}, t('sales.auto.sales.talkToUs')), h('p', { class: 'lede' }, t('sales.auto.sales.aboutTheCustomPlanA')), h('p', {}, t('sales.auto.sales.orEmail', { email: site.contact.email, note: site.contact.note }))),
    form)];
}

/* -------------------------------------------------------------- legal */
/** Terms, privacy, accessibility and data processing: the current version, with earlier ones a click away. */
function Legal() {
  const params = new URLSearchParams(location.search);
  const kind = LEGAL_KINDS.find((k) => k.id === params.get('doc')) ?? LEGAL_KINDS[0];
  const body = h('article', { class: 'legal-body' }, h('p', { class: 'muted' }, t('sales.auto.sales.loading')));
  const meta = h('p', { class: 'muted small' });
  fetch(`/api/legal/${kind.id}${params.get('v') ? `?v=${encodeURIComponent(params.get('v'))}` : ''}`).then((r) => (r.ok ? r.json() : Promise.reject())).catch(() => ({ body: fillLegal(LEGAL_DEFAULTS[kind.id]), v: 1, latest: 1, versions: [] })).then((d) => {
    document.title = t('sales.auto.sales.dashi2', { x: t(`sales.legal.${kind.id}.label`) });
    meta.replaceChildren(t('sales.auto.sales.version', { v: d.v, x: d.at ? `, ${new Date(d.at).toLocaleDateString(locale(), { year: 'numeric', month: 'long', day: 'numeric' })}` : '' }),
      d.v !== d.latest ? [` ${t('sales.auto.sales.anEarlierVersion')} `, h('a', { href: `?doc=${kind.id}` }, t('sales.auto.sales.seeTheCurrentOne'))] : '',
      d.versions?.length > 1 ? [' · ', h('details', { class: 'legal-versions' }, h('summary', {}, t('sales.auto.sales.earlierVersions')), h('ul', {}, d.versions.slice().reverse().map((x) => h('li', {}, h('a', { href: `?doc=${kind.id}&v=${x.v}` }, t('sales.auto.sales.version2', { v: x.v })), x.at ? ` · ${x.at.slice(0, 10)}` : '', x.note ? ` · ${x.note}` : ''))))] : '');
    body.replaceChildren(Markdown(d.body));
  });
  return [h('section', { class: 'sales-section legal' },
    h('nav', { class: 'legal-tabs', 'aria-label': t('sales.auto.sales.legalPages') }, LEGAL_KINDS.map((k) => h('a', { href: `?doc=${k.id}`, class: k.id === kind.id ? 'on' : '', 'aria-current': k.id === kind.id ? 'page' : null }, t(`sales.legal.${k.id}.label`)))),
    h('h1', {}, t(`sales.legal.${kind.id}.label`)), meta, body)];
}

const PAGES = { home: Home, pricing: Pricing, about: About, signup: Signup, contact: Contact, legal: Legal, commons: Commons };
const TITLES = () => ({ home: 'Dashi', pricing: `${t('sales.title.pricing')} · Dashi`, about: `${t('sales.title.about')} · Dashi`, signup: `${t('sales.title.signup')} · Dashi`, contact: `${t('sales.title.contact')} · Dashi`, legal: `${t('sales.title.legal')} · Dashi`, commons: `${t('sales.title.commons')} · Dashi` });

export async function salesPage(root, page, user = null) {
  const info = await platformInfo();
  taxLabel = info.tax?.label ?? 'HST';
  // The tax's own name in French: TVH for HST, and so on.
  if (currentLanguage() === 'fr') taxLabel = { HST: 'TVH', GST: 'TPS', PST: 'TVP', QST: 'TVQ' }[taxLabel] ?? taxLabel;
  document.body.className = 'sales-page';
  document.title = TITLES()[page];
  root.replaceChildren(Header(page, user), h('main', { class: 'sales-main' }, PAGES[page](info, user)), Footer(info.site));
}

// Opened as its own page (pricing.html and the rest): the page says which.
const own = document.body?.dataset.salesPage;
if (own) {
  let user = null;
  try { user = (await (await fetch('/api/session')).json()).user; } catch { /* no server */ }
  salesPage(document.querySelector('#app'), own, user);
}
