/**
 * The words on Dashi's own public site (the root domain): the home page,
 * the details page and the pricing page. These are the defaults; the
 * platform admin edits them (Platform admin → Sales site), stored as the
 * platform document "site". Plans and prices come from plans.js.
 */
export const DEFAULT_SITE = {
  hero: {
    eyebrow: 'For nonprofits and the networks around them',
    title: 'Plan, map, measure and tell your story, in one place',
    text: 'Dashi brings a small organisation’s strategy, ecosystem map, impact data, documents, podcast and public website together, so the work and the story of the work stay in step.',
    cta: 'Start free',
  },
  points: [
    { title: 'See your ecosystem', text: 'Map the partners, funders, communities and relationships around your work, and the gaps in them.', plugin: 'mapper' },
    { title: 'Plan together', text: 'Build a strategic plan with your team and board: a shared SOAR whiteboard, objectives, goals and workplans.', plugin: 'studio' },
    { title: 'Keep the work moving', text: 'Workplans, tasks and timelines that roll up to the goals they serve.', plugin: 'strategy' },
    { title: 'Show your impact', text: 'Dashboards, data stories and impact calculators from your own program data, private or public.', plugin: 'palette' },
    { title: 'Keep what you know', text: 'A document library with proper references, annotated bibliographies and weekly briefs.', plugin: 'library' },
    { title: 'Find your voice', text: 'A podcast station for your community, with a feed for every podcast app.', plugin: 'podcasts' },
    { title: 'Publish it all', text: 'A public website in your colours that updates itself as the work does.', plugin: 'pages' },
  ],
  trust: [
    { title: 'Hosted in Canada', text: 'Your data lives on servers in Toronto.' },
    { title: 'Private by default', text: 'Nothing is public until you publish it. Passwords and sign-in tokens are never stored as text.' },
    { title: 'Built for small teams', text: 'No consultants needed. If you can use a spreadsheet, you can use Dashi.' },
  ],
  about: {
    title: 'About Dashi',
    intro: 'Dashi is a platform for small nonprofits, social enterprises and the networks they belong to. It started from a simple frustration: the strategy lives in one document, the data in a spreadsheet, the partners in someone’s head, and the website is always out of date.',
    sections: [
      { title: 'How it works', text: 'Each organisation gets its own space at its own address, such as riverbend.dashi.ca, or from the Community plan up, its own domain. Staff sign in to plan and work; visitors see only what the organisation publishes: its site, its dashboards and its podcast.' },
      { title: 'Plugins', text: 'Dashi is made of plugins: the ecosystem mapper, strategy and work, the planning studio, the data workbench, the document library, podcasts and public sites. Each plan includes a set of them, and an organisation can switch off what it doesn’t use.' },
      { title: 'Security and privacy', text: 'Passwords are stored as salted hashes, sign-in tokens as one-way hashes, and every page is protected against the common web attacks. The platform runs a security audit on itself and takes a backup every day. Data is hosted in Canada and never sold or shared.' },
      { title: 'Who runs it', text: 'Dashi is run as a social enterprise. Revenue from paid plans keeps the free plan free for the smallest groups.' },
    ],
    faq: [
      { q: 'Is the Seed plan really free?', a: 'Yes. It has limits (three people, one plan, one map, one dashboard, one public site) but no time limit and no card needed.' },
      { q: 'Can we move up or down a plan?', a: 'Any time. Nothing is deleted if you move down; you just can’t add more than the smaller plan allows.' },
      { q: 'Can we use our own domain?', a: 'From the Community plan up. You keep managing your own DNS; Dashi tells you exactly which two records to add and checks them for you.' },
      { q: 'Can we get our data out?', a: 'Yes. Program data exports as CSV, documents as Word, PDF or Markdown, and podcasts as standard feeds and zip archives.' },
    ],
  },
  pricingNote: 'Start free and move up when you need more. Prices are in Canadian dollars.',
  contact: { email: 'hello@dashi.ca', note: 'We usually answer within two working days.' },
};

/** The same words in Canadian French (alpha 0.9 stage 9): a draft for review. */
export const DEFAULT_SITE_FR = {
  hero: {
    eyebrow: 'Pour les organismes sans but lucratif et les réseaux qui les entourent',
    title: 'Planifiez, cartographiez, mesurez et racontez votre histoire, au même endroit',
    text: 'Dashi réunit la stratégie, la carte d’écosystème, les données d’impact, les documents, le balado et le site Web public d’un petit organisme, pour que le travail et le récit du travail avancent ensemble.',
    cta: 'Commencer gratuitement',
  },
  points: [
    { title: 'Voyez votre écosystème', text: 'Cartographiez les partenaires, les bailleurs de fonds, les communautés et les relations autour de votre travail, et ce qui y manque.', plugin: 'mapper' },
    { title: 'Planifiez ensemble', text: 'Bâtissez un plan stratégique avec votre équipe et votre CA : un tableau SOAR partagé, des objectifs, des buts et des plans de travail.', plugin: 'studio' },
    { title: 'Faites avancer le travail', text: 'Des plans de travail, des tâches et des échéanciers reliés aux buts qu’ils servent.', plugin: 'strategy' },
    { title: 'Montrez votre impact', text: 'Des tableaux de bord, des récits de données et des calculateurs d’impact tirés de vos propres données de programme, privés ou publics.', plugin: 'palette' },
    { title: 'Gardez ce que vous savez', text: 'Une bibliothèque de documents avec de vraies références, des bibliographies annotées et des notes hebdomadaires.', plugin: 'library' },
    { title: 'Trouvez votre voix', text: 'Une station de balados pour votre communauté, avec un fil pour chaque application de balados.', plugin: 'podcasts' },
    { title: 'Publiez le tout', text: 'Un site Web public à vos couleurs qui se met à jour au rythme du travail.', plugin: 'pages' },
  ],
  trust: [
    { title: 'Hébergé au Canada', text: 'Vos données sont sur des serveurs à Toronto.' },
    { title: 'Privé par défaut', text: 'Rien n’est public tant que vous ne le publiez pas. Les mots de passe et les jetons de connexion ne sont jamais conservés en clair.' },
    { title: 'Conçu pour les petites équipes', text: 'Pas besoin de consultants. Si vous savez utiliser un tableur, vous savez utiliser Dashi.' },
  ],
  about: {
    title: 'À propos de Dashi',
    intro: 'Dashi est une plateforme pour les petits organismes sans but lucratif, les entreprises sociales et les réseaux dont ils font partie. Elle est née d’une frustration simple : la stratégie vit dans un document, les données dans un tableur, les partenaires dans la tête de quelqu’un, et le site Web n’est jamais à jour.',
    sections: [
      { title: 'Comment ça fonctionne', text: 'Chaque organisme obtient son propre espace à sa propre adresse, comme riverbend.dashi.ca, ou, à partir du forfait Communauté, son propre domaine. Le personnel se connecte pour planifier et travailler; les visiteurs ne voient que ce que l’organisme publie : son site, ses tableaux de bord et son balado.' },
      { title: 'Modules', text: 'Dashi est fait de modules : la carte d’écosystème, la stratégie et le travail, le studio de planification, l’atelier de données, la bibliothèque de documents, les balados et les sites publics. Chaque forfait en comprend un ensemble, et un organisme peut désactiver ce qu’il n’utilise pas.' },
      { title: 'Sécurité et confidentialité', text: 'Les mots de passe sont conservés sous forme de hachages salés, les jetons de connexion sous forme de hachages à sens unique, et chaque page est protégée contre les attaques Web courantes. La plateforme fait sa propre vérification de sécurité et une sauvegarde chaque jour. Les données sont hébergées au Canada et ne sont jamais vendues ni partagées.' },
      { title: 'Qui l’exploite', text: 'Dashi est exploité comme une entreprise sociale. Les revenus des forfaits payants gardent le forfait gratuit gratuit pour les plus petits groupes.' },
    ],
    faq: [
      { q: 'Le forfait Semence est-il vraiment gratuit?', a: 'Oui. Il a des limites (trois personnes, un plan, une carte, un tableau de bord, un site public), mais aucune limite de temps et aucune carte requise.' },
      { q: 'Pouvons-nous changer de forfait?', a: 'En tout temps. Rien n’est supprimé si vous descendez; vous ne pouvez simplement pas ajouter plus que ce que permet le plus petit forfait.' },
      { q: 'Pouvons-nous utiliser notre propre domaine?', a: 'À partir du forfait Communauté. Vous continuez de gérer votre propre DNS; Dashi vous dit exactement quels deux enregistrements ajouter et les vérifie pour vous.' },
      { q: 'Pouvons-nous récupérer nos données?', a: 'Oui. Les données de programme s’exportent en CSV, les documents en Word, PDF ou Markdown, et les balados en fils standards et en archives zip.' },
    ],
  },
  pricingNote: 'Commencez gratuitement et montez de forfait quand vous avez besoin de plus. Les prix sont en dollars canadiens.',
  contact: { email: 'hello@dashi.ca', note: 'Nous répondons habituellement en deux jours ouvrables.' },
};

/**
 * The admin's saved words over the defaults, section by section. The admin writes in English for now:
 * a French reader gets the French defaults, with only the contact address carried over.
 */
export function siteContent(saved = {}, lang = 'en') {
  if (lang === 'fr') {
    const out = structuredClone(DEFAULT_SITE_FR);
    if (saved?.contact?.email) out.contact.email = saved.contact.email;
    return out;
  }
  const out = structuredClone(DEFAULT_SITE);
  for (const [k, v] of Object.entries(saved ?? {})) if (k in out && v != null) out[k] = typeof v === 'object' && !Array.isArray(v) ? { ...out[k], ...v } : v;
  return out;
}
