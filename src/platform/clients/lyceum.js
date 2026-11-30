/**
 * Example carts for the Lyceum (alpha 0.5), shared by the made-up client orgs:
 * water lab courses from the Halcyon ocean network, head-office-to-local
 * courses from the two made-up federations, and open AI literacy courses from
 * the Actua test org. Every one is marked as an example. They are shelf rows
 * only (server/lyceum.js shareCart); the orgs' own Teach documents stay as they are.
 *
 *   LYCEUM_SEED [{ key, orgId, licence, subjects, level, next: [keys], from: key | null, cartridge, badge? }]
 *
 * Alpha 0.8 stage 6: the four AI literacy courses, open with signed badges, shared by the made-up
 * Kestrel Bay Community Foundation. The fourth is built from example rules, not any org's real ones.
 */
import { blankCartridge, addBlock } from '../../learning/cartridge.js';
import { aiLiteracyCartridges } from '../../ai/path.js';

/** The fixed shelf id for an example cart, so links between them are known up front. */
export const lyceumId = (key) => `lyc_ex_${key}`;

/**
 * A cartridge from a compact list: [type, day, title, body?, extra?]. Block ids are
 * fixed (key + index) so the seed is the same every time.
 */
function cart(key, { title, subtitle, summary, kind = 'course', weeks = 4, hoursPerWeek = 2, competencies = [] }, blocks) {
  let c = { ...blankCartridge({ title, kind, weeks }), id: `crt_${key}`, subtitle: `Example · ${subtitle}`, summary, hoursPerWeek, status: 'published', version: 1,
    competencies: competencies.map((name, i) => ({ id: `cmp_${key}_${i}`, name, framework: '', level: '' })) };
  blocks.forEach(([type, start, t, body = '', extra = {}], i) => {
    ({ cartridge: c } = addBlock(c, /** @type {any} */ ({ id: `blk_${key}_${i}`, type, start, title: t, body, ...extra })));
  });
  return c;
}
const quiz = (q, options, answer) => ({ settings: { questions: [{ q, options, answer }] } });

/** Example rules for the open "AI rules" course: what a small non-profit might write down. */
const EXAMPLE_RULES = [
  { useCase: 'Drafting a newsletter or social post from our own notes', light: 'Green', safeguards: 'a person reads it before it goes out' },
  { useCase: 'Summarising a public report', light: 'Green', safeguards: 'check every figure against the report' },
  { useCase: 'Anything with a client’s name, story or case notes', light: 'Red', words: ['case note', 'client file', 'intake'] },
  { useCase: 'Shortlisting grant applicants or job candidates', light: 'Amber', words: ['shortlist', 'rank applicants', 'screen candidates'] },
];
const LITERACY_SHELF = {
  crt_ai1: { key: 'ai-lit-1', next: ['ai-lit-2'] },
  crt_ai2: { key: 'ai-lit-2', next: ['ai-lit-3'] },
  crt_ai3: { key: 'ai-lit-3', next: ['ai-lit-rules'] },
  crt_ai_rules: { key: 'ai-lit-rules', next: [] },
};
export const LYCEUM_SEED = [
  /* ---------------------------------------------------------- the ocean network */
  {
    key: 'waterlab1', orgId: 'org-teaching', licence: 'CC BY 4.0', subjects: ['stem', 'climate', 'data'], level: 'intro', next: ['waterlab2'], from: null,
    cartridge: cart('waterlab1', {
      title: 'Water Lab 1: Sampling seawater for carbon', subtitle: 'A hands-on lab course for college and first-year students',
      summary: 'Four weeks at the bench and on the wharf: why the ocean’s carbon matters, how to take a clean seawater sample, keep it good on the way back, and write down everything the next person needs.',
      weeks: 4, hoursPerWeek: 3, competencies: ['Seawater sampling', 'Lab safety', 'Carbonate chemistry basics'],
    }, [
      ['announce', -7, 'Before the first lab', 'Bring closed-toe shoes and a notebook you don’t mind getting wet. We meet at the teaching lab, then walk to the wharf.'],
      ['lesson', 0, 'Why the ocean’s carbon matters', 'The ocean has taken up roughly a quarter of the carbon dioxide people have released. That changes its chemistry: more dissolved carbon, lower pH, and less carbonate for shells. This course is about measuring that change well, one bottle at a time.'],
      ['reading', 1, 'The carbonate system in plain words', 'Four numbers describe seawater carbon: dissolved inorganic carbon (DIC), total alkalinity, pH and the partial pressure of CO₂. Measure any two and you can work out the other two. We will measure DIC and alkalinity.'],
      ['quiz', 3, 'Check: the four numbers', '', quiz('How many of the four carbonate numbers do you need to measure to work out the rest?', ['One', 'Two', 'All four'], 1)],
      ['lesson', 7, 'Lab safety at the wharf and the bench', 'Life jackets on the wharf, always two people at the rail, and mercuric chloride (the poison we add to stop the bottle’s biology) handled only in the fume hood with gloves and goggles.'],
      ['live', 8, 'Sampling day on the wharf', 'We take duplicate samples from the Niskin bottle: rinse three times, fill from the bottom without bubbles, leave a headspace, poison, grease the stopper, and tape it shut.'],
      ['assignment', 9, 'Your sampling log', 'Hand in your log sheet: bottle numbers, time, depth, temperature, who sampled, and anything odd. A good log lets a stranger trust your sample.', { settings: { handIn: 'doc' } }],
      ['reflection', 14, 'What could spoil a sample?', 'List three things that could change a bottle’s carbon between the wharf and the lab, and how the method guards against each.'],
      ['peer', 16, 'Swap logs', 'Read a classmate’s log as if you were the analyst. Could you use their sample? What would you ask them?'],
      ['discussion', 21, 'Who uses these numbers?', 'Fishers, shellfish growers, modellers, policy people. Pick one and say what a trustworthy number lets them do.'],
    ]),
  },
  {
    key: 'waterlab2', orgId: 'org-labsea', licence: 'CC BY 4.0', subjects: ['stem', 'data', 'climate'], level: 'practice', next: ['glodap'], from: null,
    cartridge: cart('waterlab2', {
      title: 'Water Lab 2: From bottle to dataset', subtitle: 'DIC and alkalinity analysis, quality control and sharing',
      summary: 'Three weeks taking the bottles from Water Lab 1 through the analysers: running reference materials, flagging what looks wrong, and preparing a dataset another lab could use.',
      weeks: 3, hoursPerWeek: 4, competencies: ['Carbonate chemistry basics', 'Data quality control', 'Open data practice'],
    }, [
      ['lesson', 0, 'How the analysers work', 'DIC: acidify the sample and measure the CO₂ that comes off. Alkalinity: titrate with acid and find the end point. Both are only as good as their calibration.'],
      ['live', 1, 'Running reference materials', 'Every run starts and ends with a certified reference material. If it drifts, the run doesn’t count.'],
      ['resource', 2, 'QC flag sheet', 'The WOCE-style flags we use: 2 good, 3 questionable, 4 bad, 9 not sampled. Write down why for every flag that isn’t 2.'],
      ['quiz', 7, 'Check: flags', '', quiz('A duplicate pair differs by much more than the method’s precision. What flag do both get until you know why?', ['2 (good)', '3 (questionable)', '9 (not sampled)'], 1)],
      ['assignment', 8, 'Flag a real run', 'You get a run with three planted problems. Find them, flag them and say why.'],
      ['lesson', 14, 'Sharing a dataset well', 'Units, methods, who did what, flags and their reasons, and a licence. A dataset nobody can understand is not open, even if it is online.'],
      ['milestone', 18, 'Dataset handed in', 'Your cleaned dataset, with its methods note, ready for the class archive.'],
    ]),
  },
  {
    key: 'glodap', orgId: 'org-halcyon', licence: 'CC BY 4.0', subjects: ['data', 'climate', 'facilitation'], level: 'deep', next: [], from: null,
    cartridge: cart('glodap', {
      title: 'Reading the ocean’s carbon: open data for educators', subtitle: 'Using global ocean carbon data in your own teaching',
      summary: 'Two weeks for teachers and outreach staff: find the open ocean carbon data for your own coast, make one honest chart from it, and turn it into a lesson your learners can question.',
      weeks: 2, hoursPerWeek: 2, competencies: ['Open data practice', 'Teaching with real data'],
    }, [
      ['lesson', 0, 'What the global datasets are', 'Ship-based measurements from many countries, checked against each other and gathered into open collections. They are why we can say how the ocean is changing, not just guess.'],
      ['resource', 1, 'A starter extract for the Labrador Sea', 'A small, tidy extract with DIC, alkalinity, temperature and depth, ready for a spreadsheet.'],
      ['lesson', 3, 'One honest chart', 'Depth goes down the page. Say where and when the data are from. Don’t smooth away the gaps: the gaps are part of the story.'],
      ['assignment', 7, 'Your lesson from the data', 'A one-page lesson plan built on your chart, with one question your learners can answer from the data and one they can’t.'],
      ['meetup', 10, 'Swap lessons', 'An hour with other educators to try each other’s lessons.'],
    ]),
  },
  {
    key: 'shorelab', orgId: 'org-acid', licence: 'CC BY-SA 4.0', subjects: ['community', 'climate', 'stem'], level: 'intro', next: [], from: 'waterlab1',
    cartridge: cart('shorelab', {
      title: 'Community water lab: pH on the shore', subtitle: 'Water Lab 1, adapted for shellfish growers and community groups',
      summary: 'Water Lab 1 reshaped for people who work the shore: low-cost pH and temperature sensors, a monthly sampling walk, and a shared log that growers and scientists both trust.',
      weeks: 4, hoursPerWeek: 1, competencies: ['Seawater sampling', 'Citizen science ethics'],
    }, [
      ['lesson', 0, 'Why your shore’s pH matters', 'Young shellfish build their shells from carbonate in the water. When the water turns more acidic, that gets harder. Your readings help growers plan and scientists see the coast in detail.'],
      ['video', 1, 'Setting up a low-cost sensor', 'Calibrating with two buffers, checking it against a reference, and where to clip it so it stays wet at low tide.'],
      ['live', 7, 'First sampling walk', 'We meet at the slipway at low tide and take readings at three marked spots.'],
      ['lesson', 8, 'Whose data is it?', 'Agree before you start: who keeps the readings, who may use them, and how growers are credited. Data from someone’s lease belongs to the arrangement you made with them.'],
      ['checkin', 14, 'How is the walk going?', 'Is the time of day working for you? Anything getting in the way?'],
      ['discussion', 21, 'What did we see this month?', 'Post your readings and anything you noticed on the shore.'],
    ]),
  },

  /* ---------------------------------------------- federations: head office to local */
  {
    key: 'sf-plainplans', orgId: 'org-shared-futures', licence: 'CC BY 4.0', subjects: ['governance', 'community', 'facilitation'], level: 'practice', next: [], from: null,
    cartridge: cart('sf-plainplans', {
      title: 'Long-term plans in plain language', subtitle: 'From Headquarters to regional and local offices',
      summary: 'A cascade course: Headquarters briefs regional managers, regional offices run a facilitator session, and each local office runs a community planning evening using the same plain-language kit.',
      weeks: 6, hoursPerWeek: 2, competencies: ['Plain-language writing', 'Facilitating a community planning session'],
    }, [
      ['announce', -7, 'How this course travels', 'Weeks 1–2 are for regional managers, weeks 3–4 for regional facilitators, weeks 5–6 for local offices. Each level runs it for the next.'],
      ['live', 0, 'Headquarters briefing for regional managers', 'Why plain language, what the national framework asks of every office, and what each region decides for itself.'],
      ['lesson', 1, 'Plain language, the five habits', 'Say who does what. Use the words people use. One idea a sentence. Numbers people can picture. Test it on someone outside the office.'],
      ['assignment', 3, 'Rewrite one national paragraph', 'Take one paragraph of the national framework and rewrite it for your region’s communities. Keep the meaning; lose the jargon.'],
      ['resource', 14, 'Regional facilitator kit', 'Slides, a run sheet for a two-hour session, and the plain-language checklist, ready to adapt.'],
      ['live', 15, 'Regional facilitator session', 'Each regional office runs this for its local office staff, using the kit.'],
      ['lesson', 28, 'Running a community planning evening', 'Welcome, the thirty-year question, three tables, report back, and what happens next. Keep promises small and keep them.'],
      ['milestone', 35, 'Local evening held', 'Each local office runs one evening and sends back three things they heard.'],
      ['reflection', 38, 'What we heard, and what we’ll change', 'What surprised you? What will your office do differently?'],
    ]),
  },
  {
    key: 'sf-atlantic', orgId: 'org-shared-atl', licence: 'CC BY 4.0', subjects: ['governance', 'community', 'facilitation'], level: 'practice', next: [], from: 'sf-plainplans',
    cartridge: cart('sf-atlantic', {
      title: 'Long-term plans in plain language: Atlantic edition', subtitle: 'The national course, adapted by the Atlantic Regional Office',
      summary: 'The Headquarters course with an Atlantic layer: small coastal and rural communities, both official languages at every table, and planning evenings timed around the fishing season.',
      weeks: 6, hoursPerWeek: 2, competencies: ['Plain-language writing', 'Facilitating a community planning session'],
    }, [
      ['live', 0, 'Regional briefing', 'What changes for Atlantic communities: distance, seasons, and two languages in one room.'],
      ['lesson', 1, 'Plain language in both official languages', 'Write each piece in both languages from the start, not one translated from the other.'],
      ['resource', 14, 'Atlantic facilitator kit', 'The national kit, with a fishing-season calendar and bilingual table cards.'],
      ['live', 15, 'Facilitator session for Moncton and St. John’s', 'Run by the regional office for its local offices.'],
      ['milestone', 35, 'Local evening held', 'Each office runs one evening and sends back three things they heard.'],
    ]),
  },
  {
    key: 'gn-newleaders', orgId: 'org-neighbours-hq', licence: 'CC BY-NC 4.0', subjects: ['volunteers', 'governance', 'community'], level: 'intro', next: ['gn-trainers'], from: null,
    cartridge: cart('gn-newleaders', {
      title: 'New club leaders: your first year', subtitle: 'From the national office, run by districts for their clubs',
      summary: 'Everything a new club president or secretary needs in the first year: running a good meeting, looking after volunteers, the money, and when to ask the district for help.',
      kind: 'self', weeks: 4, hoursPerWeek: 1, competencies: ['Running a club meeting', 'Volunteer care'],
    }, [
      ['lesson', 0, 'Your first meeting', 'Start on time, end on time, one thing decided. Thank someone by name.'],
      ['slideshow', 1, 'A good meeting in five minutes', 'A short slideshow from the national office.'],
      ['lesson', 7, 'Looking after volunteers', 'Ask people for something specific. Say thank you in public. Notice who has gone quiet.'],
      ['quiz', 9, 'Check: meetings and volunteers', '', quiz('A volunteer has missed three meetings. What’s a good first step?', ['Remove them from the list', 'Call and ask how they are', 'Mention it at the next meeting'], 1)],
      ['lesson', 14, 'The club’s money', 'Two signatures, a simple monthly report, and receipts for everything.'],
      ['office', 21, 'Ask your district', 'Monthly drop-in with your district lead.'],
    ]),
  },
  {
    key: 'gn-trainers', orgId: 'org-neighbours-dat', licence: 'CC BY-NC 4.0', subjects: ['volunteers', 'facilitation'], level: 'practice', next: [], from: null,
    cartridge: cart('gn-trainers', {
      title: 'Passing it on: a guide for district trainers', subtitle: 'How the Atlantic District runs the new-leaders course for its clubs',
      summary: 'For district trainers who run “New club leaders” locally: how to gather new leaders from small clubs far apart, keep it friendly, and follow up so nobody is left on their own.',
      kind: 'workshop', weeks: 2, hoursPerWeek: 2, competencies: ['Volunteer care', 'Facilitating adult learning'],
    }, [
      ['lesson', 0, 'Who is in the room', 'New leaders are volunteers with day jobs. Keep sessions short, practical and kind.'],
      ['live', 2, 'Practice run', 'Run the first session of the new-leaders course with other trainers as your club.'],
      ['feedback', 4, 'Feedback on your practice run', 'One thing that worked, one thing to try next time.'],
      ['email', 10, 'A follow-up note to each new leader', 'A short personal note a week later: how did your first meeting go?'],
    ]),
  },

  /* ---------------------------------------------------- open AI courses for anyone */
  {
    key: 'ai-everyone', orgId: 'org-actua-ai', licence: 'CC BY 4.0', subjects: ['ai', 'stem'], level: 'intro', next: ['ai-instructors', 'ai-fairness'], from: null,
    cartridge: cart('ai-everyone', {
      title: 'AI for everyone: what it is and what it isn’t', subtitle: 'An open course for youth, families and anyone curious',
      summary: 'Three short weeks, open to anyone: how today’s AI tools learn from examples, what they are good and bad at, how to spot AI-made content, and how to use them without giving away more than you mean to.',
      kind: 'open', weeks: 3, hoursPerWeek: 1, competencies: ['AI basics', 'Spotting AI-made content', 'Privacy with AI tools'],
    }, [
      ['lesson', 0, 'Learning from examples', 'An AI model learns patterns from huge numbers of examples. It doesn’t look things up or understand the way you do; it predicts what usually comes next.'],
      ['quiz', 2, 'Check: how it learns', '', quiz('When a chatbot answers a question, what is it mostly doing?', ['Looking the answer up in a database', 'Predicting likely words from patterns it learned', 'Asking a person'], 1)],
      ['lesson', 7, 'Good at, bad at', 'Good at drafts, summaries and patterns. Bad at facts it hasn’t seen, counting, and knowing when it’s wrong. Always check anything that matters.'],
      ['flashcards', 8, 'Spot the AI-made picture', 'Hands, text in the background, reflections and shadows: the places AI images still slip.', { settings: { cards: [{ front: 'Look at the hands', back: 'Extra or merged fingers are a common slip.' }, { front: 'Read the signs', back: 'Background text is often nonsense.' }] } }],
      ['lesson', 14, 'What you give away', 'Anything you type may be kept. Leave out names, addresses, school details and anything you wouldn’t post publicly.'],
      ['reflection', 16, 'One way I’ll use AI, one way I won’t', 'Write one of each, and why.'],
      ['poll', 18, 'Where do you use AI already?', 'One answer each: school, work, fun, not at all.'],
    ]),
  },
  {
    key: 'ai-instructors', orgId: 'org-actua-ai', licence: 'CC BY 4.0', subjects: ['ai', 'stem', 'facilitation'], level: 'practice', next: [], from: null,
    cartridge: cart('ai-instructors', {
      title: 'Teaching AI with care: for camp and club instructors', subtitle: 'For STEM instructors and volunteers who lead youth activities',
      summary: 'Four weeks for instructors: run hands-on AI activities with youth, keep their data safe, talk honestly about what AI can’t do, and make sure every learner sees themselves in the work.',
      kind: 'pd', weeks: 4, hoursPerWeek: 2, competencies: ['AI basics', 'Inclusive facilitation', 'Privacy with AI tools'],
    }, [
      ['lesson', 0, 'Start unplugged', 'Begin with a sorting game on paper: learners become the model, then the training data. Screens come second.'],
      ['case', 2, 'A camp day that went sideways', 'A face-filter activity upset two learners. What went wrong, and what would you do instead?'],
      ['lesson', 7, 'Youth data, kept safe', 'No accounts for under-13s on adult tools, no faces or names in training data, and a plan for deleting everything after camp.'],
      ['live', 9, 'Practice an activity', 'Try a one-hour activity with other instructors as your group.'],
      ['peer', 14, 'Peer review your activity plan', 'Swap plans: is it hands-on, safe and welcoming to everyone?'],
      ['lesson', 21, 'Every learner sees themselves', 'Use examples from many communities, invite learners’ own questions, and name who is missing from the data.'],
    ]),
  },
  {
    key: 'ai-fairness', orgId: 'org-actua-ai', licence: 'CC BY-SA 4.0', subjects: ['ai', 'equity'], level: 'intro', next: [], from: null,
    cartridge: cart('ai-fairness', {
      title: 'Youth, AI and fairness: a workshop kit', subtitle: 'A ready-to-run 90-minute workshop for schools and libraries',
      summary: 'A one-session kit for anyone to run: learners build a tiny classifier from cards, discover it treats some groups unfairly, and work out why. Slides, cards and a facilitator script included.',
      kind: 'workshop', weeks: 1, hoursPerWeek: 2, competencies: ['Algorithmic fairness', 'AI basics'],
    }, [
      ['resource', 0, 'Facilitator script and card set', 'Print the cards, read the script once, and you are ready.'],
      ['lesson', 0, 'Build a classifier from cards', 'Groups sort picture cards into “yes” and “no” to teach a pretend model a rule. Then they test it on new cards.'],
      ['discussion', 1, 'Who did our model get wrong?', 'Which cards did it get wrong, and what was missing from the examples it learned from?'],
      ['reflection', 2, 'Where else could this happen?', 'Name one real system where unfair examples could lead to unfair results.'],
    ]),
  },
  ...openAiLiteracy(),
];

/** The four AI literacy courses as open carts with badges (Example). */
function openAiLiteracy() {
  return aiLiteracyCartridges(null, { rules: EXAMPLE_RULES, issuer: 'Kestrel Bay Community Foundation' }).map((c) => {
    const shelf = LITERACY_SHELF[c.id];
    const rules = c.id === 'crt_ai_rules';
    const cartridge = {
      ...c, id: `crt_${shelf.key.replace(/-/g, '_')}`,
      ...(rules ? { title: 'AI Literacy 4: Rules worth writing down', summary: 'Example rules a small organisation might write for AI, each in one plain sentence: what’s fine, what waits for a person, and what never goes in. Then a short check, and a nudge to write your own.' } : {}),
      subtitle: `Example · ${c.subtitle}`,
      credential: { ...c.credential, name: rules ? 'AI Literacy 4: Rules worth writing down' : c.credential?.name ?? c.title },
    };
    return { key: shelf.key, orgId: 'org-kestrel', licence: 'CC BY 4.0', subjects: ['ai', 'governance'], level: 'intro', next: shelf.next, from: null, badge: true, cartridge };
  });
}
