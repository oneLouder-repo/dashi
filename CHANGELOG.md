# Changelog

Dashi uses version numbers like `0.2.0-alpha` (before 0.2, `0.1.0-alpha.1` and so on). Each point version (0.2, 0.3…) is one major platform feature; 0.2.1-alpha, 0.2.2-alpha… are fixes and polish from testing. While the first number is 0, anything can change between versions. "alpha" means not yet feature complete and still likely to have bugs, but versioned, hosted and ready for invited testers. The version shows on the **alpha** badge in the header and at `/version`.



## Unreleased: social media for real (2026-12-05)

- **Facebook Pages, Instagram, Threads and LinkedIn post for real** (`server/socialApps.js`, `server/social.js`): each connects with a Connect button (OAuth) once the platform admin has added the network's developer app. Until Meta approves an app it works for the accounts added to it as testers. Threads is a new network in the list. TikTok and YouTube stay practice.
- **Platform admin → Social apps**: paste each app's ID and secret (sealed with `SOCIAL_SECRET_KEY`, never shown again) or set Fly secrets; the card gives the redirect address, the permissions and the steps. Full guide in `docs/SOCIAL-APPS.md`.
- **Web has a Social media section in its left nav** (Create a post, Queue and calendar, Posted, Channels), for people who may open the integrator.
- **Getting started** on every network's card in Channels: a drawer that walks a new organisation from making the account to connecting it, in English and French.
- A connection only finishes in the browser of the person who pressed Connect, on their organisation's address. Instagram and Threads tokens are renewed before they run out; the LinkedIn card shows when to connect again. Facebook lets you choose which Page. Pictures Instagram and Threads fetch are public for 30 minutes under an unguessable address (`/social-media/…`).
## Unreleased: video from slideshow podcasts (2026-12-05)

- **Make a video** in Social → Create a post, on any episode with a slideshow (`src/podcasts/show/video.js`): the slides timed to the sound, upright (9:16), wide (16:9) or square, the whole episode or a stretch of it. Made in the browser: the fast way with WebCodecs (H.264 and AAC in an MP4, `vendor/mp4-muxer`, MIT), or by recording the show as it plays where the browser can't. No video clips in the Studio; the slideshow format is unchanged.
- **One upload**: the video stays on the person's computer until the post is saved, scheduled or pushed, then goes to the organisation's media once (`/api/uploads` takes `kind: 'video'`, .mp4 and .webm).
- **Video posts for real**: Instagram (as a Reel), Threads and Facebook Pages fetch the video from a short-lived address; **YouTube** and **TikTok** are new Connect-button networks that are sent the file (`server/socialApps.js`). The scheduler sends a post's video on time, so scheduled Instagram, YouTube and TikTok posts no longer wait for the page. Networks that take no video get the video's still.
- Platform admin → Social apps and the Getting started guides cover YouTube and TikTok. Until Google and TikTok audit the apps, YouTube keeps uploads private and TikTok posts are "Only me".

## Unreleased: Groove, a personal experiment (2026-12-05)

- **Groove (stage 1, platform admin only).** A groovebox laid out as a rack: drag sounds from the tray onto the rack, paint steps (accents and ghost notes), 12, 16, 24 or 32 steps, tempo, MPC-style swing, a dub echo, patterns A to H and a song strip to chain them. Eleven synthesised sounds, no samples. A prompt line speaks a small pattern language (`kick x...x...`, `hat euclid 7/16`, `snare on 2 4`, `kit boom-bap`, `fill`), with seven starting kits and each pattern readable back as text. English and French.
- **`superOnly` plugins.** A plugin marked `superOnly` is listed, opened and served to the platform admin alone; the server refuses its documents to everyone else (platform/access.js).

## Unreleased: sales site page editor (2026-12-05)

- **Platform admin → Sales site → Pages** (`src/pages/salesCms.js`, `src/platform/salesCms.js`, `salescms.css`): the home and AI pages as a menu, sections and a footer. Move sections (drag or arrows), hide them, add new ones from five kit-built templates or a copy, and edit the menu links and button. Sections and the footer open in a wide drawer with a visual editor that wears the page's own styles, a formatting toolbar (paragraph/headings/quote, bold, italic, link, lists, clear, undo) and an HTML view. Live preview, desktop and phone.
- Saved per page and language in the platform doc `salesPages`; the server puts a saved version back into the file's shell for visitors (`composePage`), and Restore original drops it. Saved HTML is cleaned (no scripts, frames, handlers or javascript: links). French can start from the edited English through the French phrase list. The old words form moves to the "Other pages' words" tab.

## 0.10.0-alpha (2026-12-02): choose your AI engine

The last alpha. Claude stays the default, on Dashi's key and inside the plan's AI allowance. On Organization plans and up, an organisation can switch to Gemini (Google) or ChatGPT (OpenAI) on its own key, and that provider bills it directly. Every prompt still goes through Dashi's checks first, and only the safer copy reaches any provider. There is no quiet fallback: if the chosen engine can't answer, Dashi says so. Help gets a "New in alpha 0.10" section.

### Stage 1 (engine adapters)

- **Providers** (`src/ai/providers.js`): Claude, ChatGPT and Gemini, each with three models (top, middle, small), key shapes, seed prices from LiteLLM's open price list, and links to the provider's console, pricing and terms.
- **Adapters** (`server/engines/`): ChatGPT through OpenAI's Responses API (`store: false`) and Gemini through `generateContent`, with plain `fetch` and no new SDKs. Same shape as the Claude engine, retries on busy and server errors, and errors that never carry the key.

### Stage 2 (keys and engine, spend cap)

- **AI → Keys and engine**: an organisation admin picks the engine and model, saves that provider's key (sealed, last four characters only), ticks the provider's terms and switches. Removing the key of the engine in use puts Claude back on Dashi's key.
- **Own-key spend cap** in US dollars: warns at 80%, stops prompts at 100%.
- The platform admin's client record now separates **own keys and engine switching** (Organization plans and up) from **turnkey keys** (Network and Custom, Claude only).
- Each answer saves its provider, model and cost, priced at the rate of its day.

### Stage 3 (daily rates check)

- Once a day the server reads the LiteLLM open price list and keeps a dated price for every model organisations can pick. A price that moves more than 5x or disappears is held back for a look.
- **Platform admin → AI → AI rates**: today's rates by provider, where each came from, set a rate by hand with the provider's link (it wins until cleared), check now, and the last 14 days of changes. When reachable, the Bank of Canada's daily US dollar rate adds a Canadian-dollar estimate.

### Stage 4 (Usage tab)

- **AI → Usage** for organisation admins and AI reviewers: spend this month and where it lands at this pace, a meter against the cap or allowance, a strip of days, the ledger (tokens, answered, held, stopped, failed), spend by plugin and task, the same month priced on the other engines, by person (admins only), today's rate, and a CSV download. Counts and money only, never what anyone wrote.

### Stage 5 (Compare, the final AI tool)

- **AI → Compare** (weaveAI): one prompt, checked once, then sent to every engine the organisation has a key for, side by side. A held or stopped prompt goes to no engine. Each engine gets the model of the same tier; each answer shows tokens and cost, an agreement score, and the lines only one engine said. Claude on Dashi's key is capped at 30 Compare runs a month (a plan can change it with `limits.aiCompareRuns`).

### Stage 7 (Compare in Pipes, asking Dashi for your own keys)

- **Pipes engine blocks**: ChatGPT and Gemini blocks beside Claude, in each maker's colours. They answer only when the organisation has that engine's key (greyed in the Blocks panel and saying why on the block otherwise) and need the provider's terms ticked. They ask through the same proxy, with the same checks.
- **Compare answers block**: many engines in, one set out. The Answer block shows every engine's answer side by side, the agreement score and the lines only one engine said; the steadiest answer goes on to answer checks. A **Compare engines** scenario wires it up: prompt and frame, out to three engines, back into Compare, then Answer.
- **Ask Dashi to turn on your own keys**: an org admin on an eligible plan sends a request from AI → Keys and engine. It is a support ticket of its own kind ("AI keys request"), one open at a time. In Platform admin → Support, one press ticks the client record, replies and resolves it. The org follows it in Help → Support.
- Rhizome's mocked tools now say "AI engine (mocked)" rather than Claude.

### Known gaps

- The platform admin's AI pages are English only, as before.
- Spend comes from list prices, so it is close to the provider's bill, not exact.
- The desktop app idea is parked for beta.

## 0.9.0-alpha (2026-12-02): Dashi in Canadian French

Dashi works in Canadian French from end to end: every plugin, the server's messages, emails, public sites and Dashi's own pages, in ten stages (stage 8, seeds and examples, was skipped: organisations work in one language). The French is a first draft, not yet reviewed; the platform admin switches it on under Server settings → Languages, and reviews it in the new translator view. Help gets a "New in alpha 0.9" section; the rest of help stays English until the help refresh.

### Stage 10 (titles, starter content, overflow sweep, translator view)

- **Browser-tab titles** in French on the pages that still had English ones (Hub, Library, Graph, Place, Mobilize, EoViz, Rhizome, the data workbench, search, help, plugin pages, toolbox pages).
- **Starter content in the signing-up language**: an organisation that signs up in French gets French as its default language, a French framework name (“Cadre de …”), public site name and admin title. The AI plugin's Blank profile, which every organisation starts from, installs in French for a French organisation (its flag words gain French ones beside the English), and every profile's name and summary read in French. Plan document starters (strategic plan, annual report, funder brief…) are French too.
- **Overflow sweep**: every app page in French at desktop and phone width, compared with English. One French-only spill fixed (the Library's quick-add choices on a phone); the rest are the same in English and wait for the beta polish.
- **Translator view** (Platform admin → Translations): every string with its French, completeness by area, approve one string or a whole page, notes on what to fix downloaded as a CSV. An approval keeps the text it approved, so a later change asks again.
- Known gaps: the sector AI profiles' rules and prompts are English; the Spanish draft from the plan is not started (French first, Spanish when you want it); help is English until the help refresh.

### Stage 9 (public sites and Dashi's own pages in French)

- **Org public sites speak the org's language throughout**: the frame around what the org wrote is now French for a French org: share menus and QR codes, feedback forms, the members map, toolboxes and their one-pagers, and the podcast station (play buttons, seasons, search, downloads, show notes, dates and durations). The pages the org wrote stay in the language they were written in.
- **Dashi's own pages in French**: the home page and the AI page have French copies (`home.fr.html`, `safe-ai.fr.html`) built from the English pages by `node scripts/sales-fr.js` with the phrase list in `src/i18n/fr/salesPages.json`. Edit the English page, add any new phrase to the list, and run the script; a test fails if a copy is out of date or a phrase has no French. Pricing, about, contact, sign-up and the legal page frame use the catalogues (`src/i18n/*/sales.js`), with plan names, limits and prices in French formats (Semence, Communauté, Organisation, Réseau, Sur mesure; 39 $ CA; TVH).
- **An EN | FR switch** in the bar of every Dashi page, shown only while French is on for the platform. `?lang=fr` (or `en`) on any page keeps the visitor's pick on that device and reloads the page without it.
- The words the platform admin sets in Platform admin → Sales site stay English; a French visitor sees the French defaults, with the admin's contact address.
- Fixed: a toolbox resource page on a public site used a local name that hid the translation function, which would have broken its "opens in a new tab" note.
- Known gaps: the legal texts themselves are English; browser-tab titles on some pages and the names of seeded demo sites stay English until stage 10.

### Stage 7 (server text and email in French, account activation)

- **The server answers in the reader’s language**: all 284 messages the server sends back (errors, refusals, sign-in pages such as “That link has expired”) come in French for a French reader. The language is the person’s own pick, else the language the page is showing (the page now tells the server through a small `dashi_lang` cookie), else the org’s default, the platform’s, then the browser’s. The messages stay English in the code and the logs; `src/i18n/server/fr.js` holds the French, with `{}` for parts that change.
- **Emails in the recipient’s language**: invitations, password resets, activation, the monthly AI digest, payment notices, support replies and the org’s test email go out in the person’s own language (or their org’s default). English keeps the words the platform admin set in Platform admin → Email; French uses `src/i18n/fr/mail.js`.
- **A new email design in Dashi’s look**: the colour-wheel band across the top, the Ripple mark and name (with the organisation’s name beside it), a clear heading, one black button and the address to paste. Built with tables and inline styles so it holds in Gmail, Outlook and Apple Mail, on a phone too, with the same words in the plain-text part.
- **Account activation**: every account is activated from its email before it can sign in with a password. Someone an admin added to the staff list opens the org’s sign-in page, picks “First time here? Set up your account”, gives their name and a password, and gets an “Activate my account” email; the button activates the account and signs them in on the org’s own address, with a welcome note. Signing in before activating sends the link again (once a day) and says so. New sign-ups get the same email. Accounts that already had a password count as activated, platform admins are never held back, and Google sign-in counts as activated because Google checked the email. The first-sign-in form gives the same answer whether or not an email has an account waiting, so no one can test which emails are on a staff list.
- Stage 8 (seeds and examples) is skipped: organisations work in one language, so English demo content in a French interface is fine. Starter content a new organisation copies in (rule cards, starter prompts, form and plan templates) moves to stage 10.
- Known gaps: the AI digest’s summary lines are still English; the platform admin’s own test email and support’s internal emails stay English (platform admin is English-only); email wording the platform admin customises applies to English emails only.

### Stage 6c (Hub, dashboards, Library, Graph and the command box in French)

- **Hub in French** (Carrefour): overview, offices, brand, plan framework, campaigns, billing and the about page. About 160 strings.
- **The Data Workbench in French** (Atelier de données): dashboards and their widgets, program data, data postcards, the impact calculator, data stories, feedback forms, funder reports and the chart and palette tools. About 660 strings.
- **Library in French** (Bibliothèque): documents, files, links and references, bibliographies, tags, folders, the reader, quick add, the lexicon, the weekly brief and the newsletter text. About 530 strings.
- **Graph in French** (Graphe): graph search, loops, insights, ontology, export and the read-only API. The graph search now answers French questions too («CIFAR vers Apple», «les plus connectés», «ponts», «grappes», «îlots», «personnes»), and the legend and node kinds follow the language. About 170 strings.
- **The command box understands French**: «Qu’est-ce qui m’attend?», «Qui nous finance?», «nouvelle tâche», «Où en sommes-nous sur la portée?» and the other intents work alongside the English ones.
- **Shared tools in French**: search, commons, plugin pages, the plugin table views (AI rules, prompt library, data register) and leftover shared pieces (palette builder, sunburst, map help). In the AI table views the stored values stay English, so rules and filters keep working, and only what shows is translated.
- Fixes found along the way: the three steps on the Hub's "not yet in a federation" page showed as empty boxes in every language; the Library's quick-add row no longer squeezes its text on a phone; dashboard badges say Public or Private in the reader's language.
- Known gaps: help guides are still English, so French help search finds little until the help refresh; seeded dashboards, grants, forms and measure names stay English until stage 8, so a French question about a measure named in English needs the English word; APA citations and reference month names stay English; library rule keywords and Lab console commands stay English because they are the language; page titles in the browser tab still come from the HTML and stay English for Hub, Library, Data Workbench, Graph, Commons and plugin pages until the stage 10 sweep.

### Stage 6b (Rhizome, EoViz, Place and Mobilize in French)

- **Rhizome in French**: home and setup, the canned analyses and every rule, findings (*constats*), the graph, facts, the report, tips, measures, the rack (modules, conduits, montages, the critical AI visualiser) and the Lab (console, patch packs, communities, brokers, ties worth making, shape checks, hive plot, sound). About 1,280 strings.
- **EoViz in French**: overview, sketchbook, formats, the finder, files, windows, the ocean studio and the sea views. About 510 strings.
- **Place in French** (Lieu): the map, places, layers, drawing and imports. About 275 strings.
- **Mobilize in French** (Mobiliser): knowledge objects, pathway, deliverables, uptake, stories, roll-up, the academic stream, the loop and the funder pack labels. About 750 strings.
- Counts and summaries are real sentences with plural forms (1 lecture, 3 lectures; 1 règle, 23 règles) instead of words glued together.
- Known gaps: ocean and harvest seed text, source citations in tips, setup seeds and the neuro-claims word lists stay English until stage 8; Lab console commands (all, where, weigh, say) stay English because they are the language itself; text sent to Claude stays English; a place or drawing layer keeps the name it was given when it was created.

### Stage 6a (the AI plugin and Critique in French)

- **The AI plugin in French** (IA): home, weaveAI (Pipes and its blocks, inspector and connection panel, Muse, weaves, the NS tools, the ontology bench, practice: learning path, Prompt Gym, Spot the Slip) and temperAI (Check a prompt, the prompt log, Review, sector profiles, rule cards, the board briefing, AI tools, keys and the Claude proxy page). About 1,300 strings. A saved pipe is a *tissage*, a prompt a *requête*, the proxy the *relais*.
- **Critique in French**: the Social Media Integrator (create, queue, calendar, posted, channels, insights, campaign kits), with the shared post kinds, statuses, network shapes and kit fields translated where they show. About 230 strings.
- Counts use real plural forms throughout (1 conduit, 5 conduits; 1 requête consignée). Page titles for AI and Critique follow the language.
- Stage 6 ships in three parts because it is large: 6a (AI and Critique), 6b (Rhizome and its Lab, EoViz, Place, Mobilize), 6c (Hub, dashboards and charts, Library, command box, Graph).
- Known gaps: sector profile packs and ontology content (names, descriptions, “Example, written for Dashi”), the literacy course text and the Prompt Gym scenarios stay in English until stage 8; text sent to Claude as a system prompt stays English; the rule-card digest email and proxy messages from the server come in stage 7; the picture text on social cards (“Episode”, “ON THE BLOG”) is still English.

### Stage 5 (learning in French)

- **Teach in French** (Enseigner): cartridges, the timeline and its tracks, packs, the block drawer and every block type, the course checks (alt text, transcripts, load, many ways in, presence, holidays), learners and sharing, learning records (LRS), LTI platforms, Common Cartridge import and export labels. A cartridge is a *cartouche*, a pack a *trousse*, UDL is *CUA*.
- **Learn in French** (Apprendre): home, the catalogue, the course path, the player, quizzes, badges and the learner's record ("Vous avez terminé…").
- **Lyceum, Convene and the public learning pages**: the Lycéum shelf and learning graph, open courseware (*didacticiel ouvert*), Réunir events, sign-up and the join page, badge checking and the LTI course page. About 1,600 strings in all.
- Week labels, block groups and counts follow the language (Sem. 3, −2 sem., 1 bloc, 3 blocs), while stored values (groups, statuses, kinds) stay as English ids and are translated where they show.
- The plugin tabs' **More** menu is translated everywhere (Plus). Teach's "Today" tag on the timeline now starts at the line instead of centring on it, so longer words aren't cut off at the edge.
- Page titles for Teach, Learn, Lyceum, Convene, courseware, join, badge and LTI pages follow the language.
- Known gaps: the sample courses (triage and seed courses) stay in English until stage 8; badge JSON (Open Badges 3 types) and Common Cartridge XML stay as the standards need them; LTI launch errors come from the server (stage 7); help content waits for the help refresh; the Weave block's AI messages come with the AI plugin (stage 6).

### Stage 4 (Web and Listen in French)

- **Web in French**: the overview and its properties map, Look and feel (templates, banners, type, header styles, colour palettes and shapes), pages and news, the site page, Resources and toolboxes (types, levels, layouts, the one-pager, social packs). About 620 strings.
- **Listen in French**: home, episodes, series and seasons, the episode drawer, station details, the public station designer, the studio (tracks, editing tools, sound pads, shortcuts, recording, mixdown), audio files and the slideshow editor with its checks. About 740 strings. "Listen" is **Écoute**, podcasts are *balados*.
- Counts use real plural forms (1 épisode, 2 épisodes; 1 ébauche, 3 ébauches), and contrast figures follow the language (4,5:1).
- Shared labels that Web and Listen show now translate where they are defined: site templates and banners (siteDesign.js), palettes and shapes (themes.js), station looks (podcasts.js), page kinds (pages.js), resource types and layouts (resources.js) and the Desktop / Phone preview switch. Template names are translated too (Havre, Communs, Carnet de terrain, Bouleau…).
- Page titles for Web and Listen follow the language. The lint rule now skips plain web addresses.
- Known gaps: sample content (the STEM Voices seed episodes, sample pages, slide examples and trial shows) stays in English; a toolbox's default title and its search-engine description are still English (public site text, stage 9); the public station preview is the public site, which comes in stage 9.

### Stage 3 (Plan, the mapper and Assets in French)

- **Plan in French**: the Plan plugin, Planning Studio (SOAR board, Assemble, theory of change, results) and the plan designer, with plan levels, task statuses, quadrants, theory-of-change lanes and the people picker. About 950 strings.
- **Ecosystem mapper in French**: the board, tools, inspector, layers, loops, power and interest, then and now, live facilitation and the file menu. About 360 strings. Lens and zone names (Micro / méso / macro, the iceberg, leverage points…) come from a small data dictionary keyed by the English text (src/i18n/fr/data.js, read through `dataText()`), so the lens files stay as they are.
- **Assets in French**: the asset manager, the asset map, the Rhizome tray, the source list, ABCD types, card kinds and file sizes (Ko, Mo). About 345 strings.
- **Fix: "Move to its own layer"** in the mapper's group inspector now shows what it did: the new layer becomes active and pulses, the details dialog closes, and a note says where the group went. Pressing it again on a group that already has its own layer pulses that layer instead of making another one.
- Page titles for Plan, Studio, the mapper, Assets and the plan designer follow the language.
- New tests: every lens text has French and every French entry still matches a lens; no translated file hides `t()` behind a local `t` (that hid the mapper's Actor and Agent labels).
- Known gaps: the asset manager's activity feed keeps the English it was written in (each entry is stored as a sentence); a plan's own content (titles, seed examples) stays as written; quarter ticks on the road (Q1, Q2) are still English.

### Stage 2 (the frame in French)

French can now be switched on and used for the parts of Dashi every page shares. Plugins follow in stages 3 to 6; until then their screens stay in English inside a French frame.

- **Three levels of language choice**: the platform admin switches French on and sets the platform default (Control centre → Server settings → Languages); an org admin picks the org's languages and default (Organisation → Profile); each person picks their own with the **EN | FR** switch in the header or on My profile. On a phone the switch shows just the other language.
- **In French**: the header, plugin bar, side navigation, breadcrumbs, search, dialogs, drawers, support and feedback, idle sign-out, Home, My profile, sign-in and password pages, the org picker, all of Organisation settings (profile, people, teams, plugins, plan, billing, domain, network) and every plugin's description. About 880 strings, written in Canadian French (OQLF terms: courriel, téléverser, balado, forfait).
- **Plugin names in French, kept short** (d's call, to try out): Écosystème, Atouts, Écoute, Bibliothèque (Biblio in tight spots), Lycéum, Lieu, Carrefour, Réunir, Mobiliser, Enseigner, Apprendre, IA, Aide. Plan, Web, Rhizome, EoViz and Critique stay as they are. English keeps whatever the platform registry says.
- **Public site frame**: navigation, footer, portal pages and notices follow the org's default language. Org-written pages stay as written.
- **Short dates** (30 Nov 26 → 30 nov. 26) and the site's at-a-glance numbers follow the language.
- Page titles in HTML use `data-i18n`. Lint now guards 22 translated files; tests check `data-i18n` keys and the public-site rule.
- Known gaps, for later stages: the Ask Dashi box and its examples (stage 6), plan names, limits and features from the pricing data (stage 7), role names, and the plugin screens themselves.

### Stage 1 (groundwork)

Alpha 0.9 makes Dashi usable in Canadian French. This first stage lays the groundwork; nothing changes on screen yet, because French can't be picked until stage 2. Plan: docs/I18N.md.

- **`t()` for interface text** (src/i18n/): one catalogue file per area and language, `{slot}` filling, plurals by `Intl.PluralRules` (French counts 0 as singular), and English as the fallback for any missing string.
- **Language modules** (src/i18n/languages.js): each language's name, direction, region and status. French is listed as `building`, so nobody can pick it yet.
- **Choosing the language**: the person's own pick (kept with their account, `PUT /api/me/language`), then the org's default, then the browser's language if the org allows it, then English. The page's `lang` and `dir` follow it, for screen readers.
- **Dates and numbers follow the page's locale**: 118 `toLocaleString` calls in 59 files now use `locale()` (en-CA today, fr-CA in French) instead of a fixed `en-CA` or the browser's default. In a US-English browser, a few times now read "3:00 p.m." in the Canadian style. `fmt` offers date, time, number, money, percent, relative time and lists.
- **One session request per page**: platform/sessionFetch.js shares `/api/session` between storage.js and i18n.
- **Guards**: tests that every key used in code exists in English, that every language has English's keys, slots and plural forms, and that no file hard-codes a locale; a lint rule (scripts/eslint-i18n.js) that refuses inline text in files listed as translated in src/i18n/done.js.

### Media in a bucket

- **Uploaded files can live in a bucket** (Tigris on Fly, or any S3-compatible store) instead of the volume: `MEDIA_STORAGE=bucket`, using the bucket Litestream already has. The database stays on the volume. See DEPLOY.md, "Media in a bucket".
- **Every file keeps its Dashi address** (`/media/<id>`) and its access checks. Players, downloads and podcast apps are then sent to a 15-minute signed link; the app's own requests are streamed through Dashi.
- **The move is automatic and safe to repeat**: files land on disk, then each is copied up, checked and marked before the disk copy goes (server/media.js). `npm run media -- move` runs it by hand and shows progress; `npm run media` shows how many files are where.
- Deleting a file or an org deletes it from the bucket too. A show's offline .zip reads straight from the bucket.
- The one-shot audio upload now respects the org's storage cap, as chunked uploads already did.
- **One-time audio import** (`npm run audio:import -- --org sjr [--dry-run]`, server/audioImport.js): pulls episodes' linked audio (default: SJR's onelouder archive) into Dashi, one file at a time, checks it, links each episode to its copy (keeping the old link as `linkedUrl`), adds it to Audio files, and lists what it couldn't fetch. Respects the org's storage limit; safe to run again.
- No new dependencies: the S3 client (server/bucket.js) is about 150 lines on Node's own http and crypto, checked against the signing example in the S3 documentation.

## 0.8.6-alpha (2026-11-30): Web Resources and the Dashi Commons

Web gets **Resources**: themed toolboxes of cards an organisation gives away, which people can search, share, embed and pass on. There's also the **Dashi Commons**, one shelf on Dashi's own site of the toolboxes organisations share with everyone. This release is all four stages, plus help.

### Web Resources, stage 4: the Dashi Commons
- **Share in the Dashi Commons**, a tick box in a toolbox's Settings, is off by default and only works for public toolboxes. The Commons (`/commons.html`, linked from Dashi's home page) shows each shared toolbox with the same cards, search and filters as an org's own Resources page. Every card credits the org and opens on its site.
- **Nothing is copied.** The server works the shelf out from each org's public documents (server/commons.js, src/platform/commons.js), so the Commons never shows more than the org's own public site. The shelf is refreshed at most once a minute.
- **The Lyceum tie-in.** An open course in a shared toolbox opens on the Lyceum, its one home, and the cart's Lyceum page lists the Commons toolboxes it's in.
- **Platform admin → Commons** lists every shared toolbox. A toolbox shows at once. The platform admin can hide one only with a reason, and the org sees that reason in the toolbox's Settings and as a mark on its page. The platform admin can't edit it.
- **Add to a toolbox** is now on a Listen episode's drawer, a dashboard's top bar and a Lyceum cart. It only shows for people who can change Resources, once the org has a toolbox. Something that isn't public yet goes in as a draft card.
- Examples: the Example public toolboxes (Kestrel's giving toolkit and Halcyon's three) are shared, so the Commons isn't empty (topups `web-resources-commons-*`).
- **Help**: a new section, *Resources: toolboxes, sharing and the Commons* (HELP_VERSION 16), with eight new screenshots in media/help.
- Version 0.8.6-alpha.

### Web Resources, stage 1 (pre-beta)
- **Resources in Web**: themed toolboxes of cards that let an org share free tools, open courses, articles, episodes, maps and its plan with the world. Most orgs have one toolbox, so the public **Resources** page is that toolbox; with several, the page shows each toolbox as a large card, then the newest cards.
- The public page is built around cards. It has search (each word matches from the start of a word), filters for type, topic, audience and level, and a page for each resource with its button, a Copy link and related cards. The search and filters live in the address, so a filtered view can be shared. Chips are Dashi's small rectangles with the colour bar on the right, and cards never change size on hover.
- **The Resources tab in Web**: New toolbox, settings in a drawer (name, summary, public or board only, site, cover, its own topics and audiences), Publish, and **Add resources**. The picker groups what you can reach by plugin, says what a source still needs before it can go public, and takes links of your own (https only). Each card has its own drawer for title, summary, type, level, licence, topics, audiences, featured and order.
- **Safe by design**: visitors get only published public toolboxes on public sites, and only the cards whose source is already in the public documents (server/public.js). Library documents and board toolboxes show only on a members portal, behind sign-in.
- Examples (client test platform): Kestrel Bay gets a *Community giving toolkit* and a board-only *Board orientation kit*. The Halcyon hub gets three themed toolboxes and a board-only *Board and funder pack* on a new board portal.

### Web Resources, stage 2: toolbox parts and looks
- **Sections and threads.** A toolbox's cards can sit all together, in sections side by side, or as a thread: one numbered path to follow, with a Done tick per step and a progress bar. Ticks stay on the visitor's device, and nothing is sent anywhere. Each section has its own name, a line about it, a view (grid, list, a row to scroll, or a numbered path) and an accent. Cards in no section show last, under "More".
- **The one-pager.** Four short parts (who it's for, what it helps with, how to use it, who made it) open the toolbox. The same words make a one-page sheet to print or save as PDF, with the cover, what's inside, a QR code back to the box, the acknowledgement and the version.
- **The manifest.** Every toolbox has a version. "New version" adds a line to its history. Visitors see "What's inside" (each resource's type, licence and source) and can download it as JSON (`dashi.toolbox.manifest/1`) for another org or an LMS.
- **The look and feel designer** (Web → Resources → a toolbox → Look and feel) has a live desktop and phone preview. Choices: template (gallery, magazine, shelf, path), an accent from the 12-hue wheel, type, size and spacing, masthead (the site's banner, a cover, a pattern or words only), cards (shape, cover, spacing, what shows, chip colours), culture and place (words of welcome, a land or territory acknowledgement, languages, the org's own artwork with its credit, dividers) and print (paper, QR, cover). It starts from the site's look, and "Back to the site's look" resets it.
- **Guard rails.** A picture can't be added without words for people who can't see it. A pale accent gets a deeper shade for words and links, so text always reads at 4.5:1. Cards still never change size.
- Examples: every Example toolbox gets its parts. Kestrel's toolkit is in three sections with a welcome and an Example acknowledgement. Halcyon's classroom box is a path, its data box a magazine, and Life at sea a shelf. The board kits are threads.

### Web Resources, stage 3: sharing
- **Share bar on every toolbox and card**: Copy link, Bluesky, Mastodon, LinkedIn, Facebook, Email, a QR code (drawn in the page, saved as SVG) and Embed. Each network's own new-post page opens with the words and link filled in, and the visitor posts from their own account. Nothing is sent from Dashi. Mastodon asks for the visitor's server once and remembers it on that device only.
- **Link previews**: when a public site page is pasted anywhere, it shows its own title, summary and cover. The server writes Open Graph and Twitter tags into the page from the public documents only (server/sharePage.js). A members portal only gives its name. A cover stored in the document is served at `/og/cover`, and only as PNG, JPEG, WebP or GIF, never SVG.
- **Embeds**: `&embed=1` shows a card, or a toolbox's first three cards, on its own. Any site can frame it (`frame-ancestors *` on that address only), and its links open the full page in a new tab. Board toolboxes never embed.
- **Social packs**: a new card type with ready-made posts for Bluesky, Mastodon, LinkedIn, Facebook and Instagram. Its page is blog-style: the picture to post with (it needs words for people who can't see it), then one card per network. Each card has its words fitted to that network's length, a live count, Copy, and "Post on …". In Web, use Add resources → A social pack to start one blank or from a Social post. Visitors only get packs that a public card points to.
- Examples: Kestrel's giving toolkit gets a *Share the news* section with three Example packs (Giving Tuesday, the Neighbourhood Fund, Vital Signs 2026).

## 0.8.5-alpha (2026-11-30): one AI plugin, and the mapper refresh

The final AI stage: every AI tool in one **AI** plugin with two tools, temperAI (the guard) and weaveAI (the workbench). It brings Pipes v3, the Rule check, Graph slice and Agreement blocks, Muse, and signed-off weaves that travel into Teach, the command box and Rhizome's rack. Dashi's own site gets a page for the AI tools. The release also carries the ecosystem mapper refresh and the 0.8.1 fixes.

### Release (final AI stage 9)
- **AI warning triangle in Teach** (d's ask): a yellow road-sign triangle marks any block that is AI or links to the AI plugin. It shows on the timeline, in This course and the Blocks tray, on packs (the timeline band, the Packs tray and the pack's drawer) and on course cards ("Has AI: n blocks send learners' words to Claude"). Lyceum carts carry it too, on the shelf and on the cart page with a note that a copy stays off until your own AI lead signs it off. The checks are `isAiBlock` and `aiBlocksOf` in cartridge.js, and the triangle is drawn by `src/learning/aiMark.js`.
- New help section, **The AI plugin: temperAI and weaveAI** (HELP_VERSION 15): what's where, Pipes and the new blocks, Muse, weaves, AI in Teach with the triangle, and what the AI tools don't do. It has ten new screenshots in media/help.
- Version 0.8.5-alpha.

### The AI tools on Dashi's own site (final AI stage 8)

- New page, `/safe-ai.html` ("AI" in the bar): temperAI and weaveAI for nonprofits, schools and public offices, built with the taste kit like the home page. It covers one question start to finish (masked, checked, answered, marked, recorded), the two tools, weaves, Muse, built-in literacy, symbolically grounded AI over your own maps and graph, and Dashi as the knowledge underneath systems-change work.
- Four drawn SVG pictures with light CSS loops. Each holds its finished frame under reduced motion and on a phone, and the hero picture has its own upright layout for phones.
- An honest price table: Microsoft 365 Copilot Business, Clio, Freed and Heidi Health, using only prices published on each company's own page. Each row links to its source, and the table is dated 30 November 2026. It says plainly that these tools do different jobs.
- "What we won't tell you": no compliance or certification claim, Claude can be wrong, masked text does leave Canada for Claude, and masking can miss things.
- The home page gets an AI section with the same picture, plus links in the Product menu and the footer. The sales pages' bar and footer link to it too.
- Tests: every outside price links and is dated; no claim of compliance or certification. The page is added to the accessibility check (clean).

### Weaves travel, and Critique (final AI stage 7)

- **Weaves.** Save a pipe from Pipes or Muse as a weave (Tools › Save as a weave). The new **AI › Weaves** tab lists them; an AI lead or the admin signs each version off, and a changed pipe needs signing again. Signed weaves can travel:
  - **Teach: a Weave block.** Learners' words go through the weave and on to Claude. It keeps a copy of the signed version. Because Claude is open to the wild, the block says so plainly to the author, and runs only when: the author has ticked "I understand learners' text goes to Claude"; the weave is signed off; the course's Claude switch is on; the course has asks left under its cap (200 by default); and, on an open course or a cart from the Lyceum, an AI lead has signed it off again for open use. Learners always see the standard notice before they type, and personal details are always masked first. Teach's checks stop publishing until it is ready.
  - **The server checks the gate** from the org's own Teach document and counts every ask against the course's cap, so learners can ask without the AI plugin only through a ready Weave block.
  - **The Lyceum.** A Weave block travels with its weave only with an open-use sign-off; the author's tick never travels, and a copy needs its own org's tick and sign-off.
  - **The command box: helper packs.** Switch a weave on for the command box, then type "Plain words for families: your words" on Home. It opens the weave on the Pipes canvas with your words; nothing is sent until you press Play.
  - **Rhizome's rack: a Weave module.** Findings in, through the weave to Claude, and the answer back out as findings marked as made with AI.
- **Critical Media is now called Critique** (its id and documents stay the same). It will grow into critical reading, media and K-12 digital literacy tools beside the AI tools.
- New modules `src/ai/weaves.js` (make, run) and `src/ai/weaveGate.js` (sign-off and the Teach gate, used by the server too), `src/teach/WeaveField.js`, with tests.

### Muse, creative pipes (final AI stage 6)

- New **Muse** tab in weaveAI (AI › Muse, and a row on Home's weaveAI card). It is a Pipes canvas of its own, with its own saved patch and five creative scenarios, each with Note blocks: a volunteer call-out under a constraint deck, a possibility box for one story told many ways, a Critic at level 1 (questions only), a Devil's advocate asked three times with Agreement, and a lipogram for newsletter titles.
- New **Constraint deck** block (after the Oulipo writers): nine cards (no jargon, under n words, one metaphor from the sea or forest or kitchen…, must mention, exactly n lines, end on a question, speak to "you", no numbers, lipogram). Each card is an instruction for Claude, and the next Claude checks the answer against it; a card it didn't keep is flagged in Answer.
- New **Possibility box** block (Zwicky's morphological box): dimensions with options make a set of combinations. Pick a cell and Claude works inside it; answered cells count as explored, the option menus show how often each was used, and **Next** picks a cell in a part of the box you haven't tried.
- New **Role card** block: Muse, Critic, Librarian, Scribe or Devil's advocate, each with a job and limits, at one of five levels of the autonomy ladder (question only, suggest, draft a part, draft all, finished version). Even level 5 doesn't act on its own: a person reads it first. The answer is checked for staying on its level.
- New pure module `src/ai/muse.js`, with tests.

### The Agreement block (final AI stage 5)

- New **Agreement** block in Pipes (Claude). It asks Claude the same prompt 2 to 5 times (3 by default) and sees how far the answers agree. The steadiest answer, the one closest to all the others, goes on. A line no other answer backs up is flagged ("Only one of 3 answers says this"), since it is the likeliest to be made up, and low agreement flags the whole answer for a person to look at.
- The block says its cost up front: about n times the tokens of one ask, counted in your allowance. Each ask goes through Dashi's proxy like any other.
- New pure module `src/ai/agree.js` (agreement, contentWords, alike), with tests.

### The Graph slice block (final AI stage 4)

- New **Graph slice** block in Pipes (Meaning). Instead of your whole graph, it sends Claude only the part the prompt is about: the things the prompt names (or the concepts an ontology found), and what sits closest to them through many ties, by a personalised PageRank. Up to 30 things by default, with the ties between them as `A | relation | B` lines. Fewer tokens, and less said that wasn't asked.
- **Hidden things are never sent.** Knowledge held on its holders' terms (Mobilize) and anything marked restricted are taken out of the graph before the walk, so they can't be sent and can't be reached through. This is the same line graph health's leak check draws. The block says how many were kept out.
- New pure module `src/ai/graphSlice.js` (graphSlice, hiddenOf, personalRank), with tests.

### The Rule check block, and rules that work against each other (final AI stage 3)

- New **Rule check** block in Pipes (Filters). It runs your AI policy's rules as small logic rules: a Red rule stops the pipe before Claude, an Amber one notes that Dashi's proxy will hold it for a person, and a Green one adds its care. Words match whole and by their plain stem ("donor" meets "donors"), and by meaning too: a rule fires when an ontology found a concept with that name. After Claude it flags what the answer runs into.
- **Rule cards** now list **rules that work against each other**: one word that makes one rule say fine and another say hold or don't send (they can't both hold), a hold rule hidden by a stricter one, and hold rules with no flag words that can never fire. Each opens the cards involved.
- A rule card shows the rule **as logic**, for example `refuse(prompt) :- mentions(prompt, "donor list").`
- New pure module `src/ai/rulecheck.js` (compileRules, checkText, contradictions, ruleText), with tests.

### Pipes v3, the new editor (final AI stage 2, to try)

- **Zoom, pan and fit.** Ctrl or ⌘ + wheel zooms where you point; + and − zoom, 0 goes back to 100%, F fits every block in view (leaving room for the panels). Drag the empty canvas to pan. The zoom is remembered.
- **Panels like the mapper's.** Blocks, Connection and Overview are tool panels that dock at either edge, float anywhere, fold and hide (DockPanels), remembered per browser. A Panels menu shows them again or puts them all back.
- **Typed pipes.** Green pipes carry the prompt on its way to Claude; violet ones carry Claude's answer. Inlets show what a block reads, and the answer checks are marked "answer" in the Blocks panel. A pipe whose far end can't use what it carries yet (say, Scope check fed straight from a Prompt) is drawn amber with a "!" and a plain sentence why. Nothing is refused, so you can build in any order.
- **The Connection panel.** Pick a pipe to see what it carries, what happens at the far end, what has flowed along it (words, concepts, facts, instructions, notes, answer lines, flags) and any warning. Put a block in the middle of a pipe, or remove it. With no pipe picked it lists every pipe, the ones to look at first.
- **Overview.** A small picture of the whole canvas with the part in view; click or drag it to go there.
- **Undo and redo** for every change (⌘/Ctrl+Z, Shift+⌘/Ctrl+Z), up to 60 steps; typing in a block counts once per pause.

### One AI tool, with weaveAI and temperAI (final AI stage 1)

- The **AI** plugin now holds every AI tool, in two groups. **weaveAI** is for making with AI: Pipes, the NS tools, the Ontology bench and Practice. **temperAI** is for looking after how the organisation uses AI: Check a prompt, the prompt log, Review, Profiles, Rule cards, the board briefing, AI tools, Keys and the Claude proxy. The rules kept in temperAI are what weaveAI's guards run on.
- The **NS AI Lab** has moved off Home into weaveAI (`ai.html#pipes`, `#ns`, `#bench`). One Lab serves the three tabs, so a pipe or a question survives moving between them, and Pipes still puts its tools, scenarios and Inspector in the side nav.
- Home's Lab tab is replaced by a small **weaveAI** card. It carries whatever was typed in the command box into the Lab, and old `#lab` links on Home land on Pipes.

### Alpha 0.8 stage 3, learning records out (xAPI) and cmi5 packages in
### Ecosystem mapper refresh, stage 5 light facilitation mode

- **Facilitate**, a new side nav section, starts a live session on the open map. Members of the org who open the map join it straight away; a **Live · N here** bar sits at the top of the board. Guests come later.
- **Changes travel as small edits, not whole maps.** Each change goes to the server, which applies it with the same rules as the page, numbers it and passes it to everyone over the page's existing event stream. If two people change the same thing at once, the last one wins, per property: one person renaming a note and another moving it both keep their change. Something deleted stays deleted. No version prompts, no locks, no reload banner while a session is on.
- **Moves glide.** Someone else's move eases into place in about a quarter of a second. Your own moves stay instant, a note you're holding never moves under you (their change lands when you let go), big rearranges such as Tidy jump, and reduced motion turns the glide off.
- **Soft presence.** A dashed outline in each person's colour, with their name, shows what they have chosen. It fades when they go quiet. No cursors.
- **The facilitator's controls:** **Follow me** (everyone's view follows the facilitator's; touch the board to step out), **Spotlight** the selection, **Pause changes**, a **timed round** (optionally add-only, so people add notes and edit only their own, and optionally anonymous, so no one, the facilitator included, sees who added what), and **End the session**, which offers to save a then-and-now snapshot.
- The server keeps the map in memory during a session and saves it every couple of seconds. Routes under `/api/live/maps/:id`; the page side is `src/systems/live.js` and `src/systems/FacilitatePanel.js`, with tests.

### Ecosystem mapper refresh, stage 4 then and now, what if

- **Then and now**, in the side nav's Views, opens a tray. **Save a snapshot** of the map with an optional name ("Before the summit"); it keeps names, kinds, categories, places, roles and every link's ends, type, label, sign and strength. The newest 24 per map are kept, in their own document (`mapsnaps/<map>`), so the map stays small.
- **Compare** any snapshot with the map now or with another snapshot: how many are new, changed (and what changed: name, place, roles, sign…) and gone, each listed by name. A small nudge doesn't count as a move.
- **Show on the board** closes the tray and marks new items green and changed ones amber, with everything else stepping back. A note at the top of the board names what's gone; **Stop** or Escape clears it.
- **What if they left?** in the Inspector for an actor, and **What if this link broke?** for a link. A preview: nothing is deleted. It says what share of the shortest ways between others go through them (a broker), who would be cut off from the rest, how many pairs could no longer reach each other, how many links would go, and who would carry more. The board marks it: gone (faded), cut off (red) and carries more (blue).
- The same broker maths as Rhizome and the graph (`graphAlgo.js`); the mapper's side is `src/systems/whatIf.js` and `src/systems/snapshots.js`, with tests.

### Ecosystem mapper refresh, stage 3 lenses, roles, power and interest

- **Two new lenses.** **Iceberg**: events above the waterline; patterns, structures and mental models below it, the water darkening as it deepens, with the berg's outline behind the notes. **Three Horizons**: today's system, the transition and the future we want, with the three curves drawn across and time running left to right. Both use the shared depth scale, so actors land in the matching level when you switch. (The FSG six conditions and Meadows' leverage points were already lenses: Water of Systems Change and Twelve Leverage Points.)
- A lens region can now name its own `color`.
- **Roles on actors:** Convener, Funder, Connector and Gatekeeper, toggled as chips in the Inspector. They hang under the card as small Dashi chips (colour bar on the right) and hide when zoomed far out.
- **Power and interest**, from a new **Views** section in the side nav, opens in a tray beside the board. Drag a name onto the grid (Keep satisfied, Manage closely, Monitor, Keep informed); drag it off to take it back. Arrow keys nudge a placed name, Shift for bigger steps. **Place from roles** puts actors that have roles at a first guess: funders and gatekeepers high on power, conveners and connectors high on interest. Click a name to choose it on the board. The map itself never moves.
- Stored on the actor as `roles`, `power` and `interest` (0 to 1); every change is one undo.

### 0.8.1 fixes

- Lyceum learning graph: long cart titles no longer overlap. Labels sit in a column either side of the ring, wrap to two lines, and are spaced apart, with a thin leader to each dot.
- **Org logos everywhere they belong.** Organisation → Profile → Logo now has a few quiet choices for orgs without an uploaded logo: Dashi draws a mark from the org's name in one of 17 styles, in three sets: Classic (Monogram, Seal, Tile, Chip, Ring), Nordic (Fjord, Linen, Birch, Frost, Pebble, Aurora: calm, muted, minimal) and Bauhaus (Disc, Quarters, Stack, Diagonal, Grid, Arch, like the people avatars). Marks use the org's theme colours or a wheel triad. You choose your own letters, where they go (large and centred, small top right, small bottom left), sans or serif type, and an optional weathered print texture. The uploaded logo, or the drawn mark until there is one, shows in the header and on public sites, on the front and back of Plan designer documents (the Cover tool picks front and back, front only, back only or off), and small on the back of library PDFs, web-page exports and prints, funder reports, Rhizome report packs and the AI board briefing, see-through with no white box behind it. One tick box turns the back mark off. Logo uploads are kept sharper (640 px) for print. Word and OpenDocument exports don't carry the mark yet.

## 0.8.0-alpha (2026-11-30): learning that travels

Alpha 0.8 makes Dashi's courses travel. Badges are signed and can be checked anywhere. Learning records go to the org's own LRS. Courses move in and out as Common Cartridges. Dashi opens inside a school's LMS through LTI 1.3 and sends grades back. Open courses on the Lyceum carry badges anyone can earn. The release also gathers the AI governance work done since 0.7 (sector profiles, rule cards, graph health, the AI literacy path), the live-test preparation, and the first two stages of the Ecosystem mapper refresh. Interop follows the open standards; it hasn't been tried against a live Moodle yet.

### Alpha 0.8 stage 6, open courses with badges on the Lyceum

- **Open badges on the shelf.** When a Teach writer shares a course in the Lyceum, a new tick box (on by default) lets anyone signed in to Dashi earn its badge. They can be from any organisation.
- **Earning it.** On the courseware page, the reader marks each part that counts as Done, watches a progress bar fill, and claims the badge. Reading still needs no account; only the marks do.
- **The badge** is a signed Open Badges 3.0 credential, like the ones from stage 2:
  - the sharing organisation is named as its creator;
  - the platform key signs it;
  - the reader is named only by a salted hash of their email.

  It has the same public check page, and the sharing organisation's teachers can take it back. Each shelf cart is its own achievement, so the same course shared by two organisations makes two different badges.
- **The four AI literacy courses are on the shelf** of the test platform, open with badges, shared by the made-up Kestrel Bay Community Foundation and marked Example:
  1. Asking well
  2. Keeping people safe
  3. Checking what comes back
  4. Rules worth writing down. This one is built from example rules, not any organisation's real ones.
- **Shelf cards** show a Badge chip, and a cart's page says what it takes to earn its badge.
- **Storage:** new tables `lyceum_progress` (marks per person and cart) and a `lyceum_id` column on badges.

### Ecosystem mapper refresh, stage 2 feedback loops

- **Links can carry a sign.** In the Inspector, a link's **Effect** is *Not set*, **+ Same** (more here means more there) or **− Opposite** (more here means less there). The sign shows on a small disc near the link's head: white for +, black for −.
- **A Loops section in the side nav** lists every feedback loop on the map, shortest first. Count a loop's − links: an even number makes it **reinforcing (R)**, an odd number **balancing (B)**. Loops are tagged R1, R2, B1… as Dashi chips.
- **Choose a loop to light it**: the rest of the map dims, and an R or B badge with a circling arrow sits in its middle, the same size at any zoom. Give it a name and a note there. Escape, or choosing it again, puts the board back.
- Links with an arrow but no sign can close a loop too. Those loops are listed apart as **not yet signed**, so the list shows what's still to decide.
- Loop names and notes are kept by the loop's links, so a loop keeps its name however it's read. One undo takes a name back. New op `setLoop`; the search lives in `src/systems/loops.js` (each loop found once, at most 8 actors and 60 loops, so a dense map can't stall the board).

### Ecosystem mapper refresh, stage 1 touch-up

- **What's chosen is clear.** A chosen note gets a blue ring outside its black edge, the same thickness at any zoom. Before, the outline turned the theme's ink colour, which looked just like the edge. A chosen link gets a soft blue band. The breathing outline is gone.
- **Link labels sit on small white cards**, so they read over zones and other lines. They still hide when zoomed far out.
- **Group names are Dashi chips:** a small white card with a colour bar on the right. The frame is rounded and softer.
- **The connect handle** (the small box at a note's top-left corner) shows only on the note you point at, a chosen note, or while connecting. On touch screens it stays faintly visible.
- The look lives in one new stylesheet, `mapper.css`, loaded last on the mapper page. Same side nav, tools, shortcuts and lenses as before.

### Alpha 0.8 stage 5, Dashi inside your LMS (LTI 1.3)

- **Dashi as an LTI 1.3 tool** (Organization plan and up). Teach's Records page shows the six addresses to paste into Moodle, Canvas, Brightspace or Blackboard, with a Copy button each. Then the LMS is registered in a drawer: its platform id, client id, deployment ids and three addresses. **Test** fetches its public keys.
- **Learners open a Dashi course inside the LMS**, with no Dashi account. They read it week by week, as on the Lyceum's courseware page, and mark each part **Done**. Progress is kept for the next launch.
- **Grades go back** to the LMS's grade column through Assignment and Grade Services (one point per required part). Dashi asks for a token with a request signed by its own key.
- **Deep linking:** a teacher adding Dashi in the LMS picks a published course from a list. Dashi signs the answer.
- **Launches are checked properly.** Every launch is checked against the LMS's published keys, and so are its issuer, audience, expiry, nonce, version and deployment. The login state is used once and kept on the server, not in a cookie, so it works inside a frame.
- **Framing is limited.** Only the registered LMS addresses may frame the LTI pages; every other page still refuses to be framed.
- **Privacy:** learners are known only by the LMS's opaque id. No names or emails are asked for or kept.
- **One more platform key** (`lti_signing_key`), sealed like the badge key. An `LTI_SIGNING_KEY` env var (a PEM) wins. Key handling for both now lives in `server/platformKey.js`.
- **Limits:** built to the open standard and tested against a pretend LMS, not yet a live Moodle (d, 2026-11-30: fine for now). Parts that use media kept in Dashi (episodes, assets) say so instead of showing inside the LMS.

### Alpha 0.8 stage 4, Common Cartridge in and out

- **Export as IMS Common Cartridge 1.3** (.imscc) from a cartridge's Settings, for Moodle, Canvas, Brightspace and Blackboard. Each week becomes a module and each block an item:
  - lessons, readings and the rest become web pages;
  - links become web links;
  - quizzes with questions become QTI 1.2 multiple-choice assessments;
  - discussions become discussion topics.

  Teacher-only blocks and muted tracks stay home. The Dashi cartridge rides along inside, so Dashi to Dashi loses nothing.
- **Import a Common Cartridge** from Teach's Import button, or from the tool tray, where it is no longer a mock-up. It comes in as a draft, with the package's top items as weeks and their items as blocks, in order. Anything Dashi can't use yet, such as an LTI link to another tool, is listed rather than dropped silently.
- New small helpers: a zip reader (`src/core/unzip.js`; stored and deflated files) and a forgiving XML reader (`src/core/xml.js`).
- Built to the open standard and tested with packages Dashi makes; not yet tried against a live Moodle (d, 2026-11-30: fine for now).
- The Settings field "Credential (coming in a later stage)" is now "Badge name", since badges are signed now.

### Alpha 0.8 stage 3, learning records out (xAPI) and cmi5 packages in

- **Learning records** in Teach (Organization plan and up): link your own Learning Record Store with its address, key and secret. Each time Learn saves, new lines (joined, finished a block, answered) go there as xAPI 1.0.3 statements within a minute, in batches, retried up to six times. Statement ids come from the line, so a re-send never makes a duplicate. People are named by staff id under the org's address, never by name or email. The secret is sealed under SOCIAL_SECRET_KEY; only its last four show. Test the link, see sent, waiting and given-up counts, or forget it.
- New **cmi5 activity** block: point it at a cmi5 package hosted elsewhere and choose when it counts as done (finished, passed, both, either, or on opening). Learn opens it in a new tab with the five cmi5 launch parameters and a one-time token. Dashi plays the LMS with a small LRS (launch data, state, learner preferences, statements) and ticks the block off when the package reports back. Those ticks go on to the org's LRS too.
- New plan feature `learningInterop` (Organization, Network, Custom), which LTI will use as well.

### Alpha 0.8 stage 2, signed Open Badges

- **My badges** in Learn: finish every required part of a course and claim its badge. Dashi checks the course really is done, then signs an **Open Badges 3.0** credential (a W3C Verifiable Credential, as a VC-JWT, RS256) with one platform key.
- Each badge has a **public check page** (`badge.html?id=…`) that says in plain words whether it is real, what it was for and who vouched for it. Downloads: the signed badge (.jwt) for a wallet, and the credential as JSON.
- The person is named in the badge only by a salted hash of their email, so the check page never says who earned it.
- The org's teachers can take a badge back; the check page then says so. Issuing and taking back go in the audit log.
- The signing key is made on first use and sealed in the database under SOCIAL_SECRET_KEY, like the Stripe keys; a `BADGE_SIGNING_KEY` Fly secret (a PEM private key) wins. Only the public half is ever served (`/api/badges/key`). A saved key that can't be opened is never replaced, so issued badges keep checking out.

### Alpha 0.8 stage 1, the Teach block manager

- New **This course** tab in Teach's tool tray: every block in the course, week by week, with a search box. Tick blocks (or a whole week) and move them a week earlier or later, hide them from learners or show them again, or delete them together. Click a title to open the block. Ticks are shared with Shift-click on the timeline, so "Link into a pack" works on them too.
- The action bar and rows keep fixed heights, so nothing shifts as you tick.
- The 3-column tool tray and the steady Assets map from the follow-up list already shipped on 2026-11-27.

### Saltbox Hardware test org; co-designed kit as a placeholder

- New made-up test org **Saltbox Hardware and Supply** (`saltbox-hardware`), a family hardware store in Kestrel Bay with seven staff and its own three rules, fitted to the small business (FIBO) profile.
- The "Starter kits, co-designed" card on the Profiles shelf is now marked **Placeholder**: nothing is planned yet.

### Small business (FIBO), non-profit and municipal profiles; profiles as assets

- **Three new sector profiles** on the Profiles shelf (Organization plan and up, all marked Example):
  - **Small business**: card and bank details and staff records never sent, tax and contracts checked by an accountant or lawyer, people decide about applicants and credit. Speaks a **FIBO** slice (the EDM Council's Financial Industry Business Ontology, MIT licence: legal forms, owners, agreements, accounts, loans) and new small business words, crosswalked to FIBO.
  - **Non-profit and charity**: case notes and donor records never sent, people decide who gets help, stories only with consent, funder reports checked against your records.
  - **Municipal and local government**: residents' files and closed-session material never sent, staff and council decide permits, benefits and contract awards, the access coordinator decides on information requests.
  - Each comes with a sector guard and scope check for the NS AI bench and Pipes.
- The Indigenous-led pack is off the shelf. In its place is a "Starter kits, co-designed" card: kits written with equity-seeking groups, paid for their time and owned by them.
- **Installed profiles are assets**: each shows in the asset manager under **AI profiles**, with its version, licence, record count and who signed it off. Rhizome and graph health see them as facts. It links back to the AI plugin, where a profile is installed and changed.

### AI literacy path, near misses and the board briefing

- **Your AI literacy path** at the top of AI › Practice: pick your role (staff, team lead, board, AI lead), say Yes, Partly or Not yet to a few plain statements, and see the gaps and the courses that fill them. Answers stay with you.
- **Four AI literacy courses for Teach**, offered to everyone: Asking well, Keeping people safe, Checking what comes back, and **Our AI rules**, built from your own rules (each in a plain sentence, with a short quiz). Each ends in a badge whose description is shaped as an Open Badges 3.0 Achievement, aligned to its competencies (signing and issuing come later). The admin adds them from the path with one button, and can refresh "Our AI rules" when the rules change.
- **Near misses**: anyone can report something that nearly went wrong with AI (or did) from Rule cards: what happened, which rule it touches, who caught it, and any harm. It goes to the rule's owner or the AI leads, shows on the rule card, and is counted in the monthly digest. No prompt text is kept.
- **Board briefing** tab: one page with the AI tools in use, the rules, what happened this month, near misses, AI literacy progress and graph health. Counts and plain sentences only, no prompts and no names; prints cleanly or saves as PDF.

### AI literacy tools (Practice, Why did it say that?)

- New **AI › Practice** tab, for everyone, nothing sent or logged:
  - **Prompt Gym**: pick a scenario (general ones plus your sector's), write a prompt, and get live scores for clarity, care and grounding, with coaching from the literacy check and your own AI policy. A prompt the checks would stop scores zero for care.
  - **Spot the Slip**: an AI answer seeded with mistakes (a made-up source, a wrong date or figure, a leaked detail, an overreach). Pick the sentences you wouldn't trust, then see what you found, missed or doubted, and why each slip matters. Four rounds: a funder report, a law office note, a clinic handout, a school newsletter.
- **Why did it say that?** on every answered prompt: what went in and what was taken out first, which rules touched it, which of your field's words it landed on, what the answer brought in that the prompt didn't, and which lines to check (figures, dates, sources, and anything your sector's scope check flags).

### Graph health

- AI Home now has **Graph health**: the facts the NS AI tools give Claude (Rhizome's fact layer, over what the person can see), checked four ways, with one score out of 100 and a fix list.
  - **Shape**: Rhizome's shapes (an actor tied to nothing, a task with no workplan, a person with no title). An asset nobody has used yet isn't counted as broken.
  - **Integrity**: the same thing twice (actors and groups per map, assets per kind, a plan's parts per parent), dates that end before they start, ties to things that aren't there, loose ends.
  - **Provenance and freshness**: assets written in by hand on a plan with no record behind them, and facts untouched for a year.
  - **Leak check** (a first, simple one): held knowledge from Mobilize named in the facts, with what sits next to it, and restricted assets tied into a plan where an answer could give them away.
- Each check opens a drawer with every finding and what to do about it; leaks lead the fix list.
- Rhizome's facts now carry `updatedAt` for assets and plan items, so freshness can be checked.

### Education profile

- **Education** pack on AI › Profiles (Organization plan and up, Example): student records, program plans, discipline and "did they cheat?" never sent; grading and letters to families held for a person; lesson plans, rubrics and newsletters fine. 3 principles, 8 use rules, 3 starter prompts (rubric tied to outcomes, lesson plan with adaptations, parent newsletter), 3 register entries.
- Two new bundled vocabularies: school words (Example) and the core terms of 1EdTech CASE and Open Badges 3.0, with crosswalks between them.
- NS AI Lab: an education sector profile (masks student numbers, stops program plans and discipline; the scope check flags grades, labels and cheating claims), and two Pipes scenarios: a rubric grounded in CASE outcomes, and a student record that stays in the record.
- New Example test org: Driftwood Regional Centre for Education (made up), a small school board office with the education profile.

### Law office and Healthcare network profiles

- Two sector packs on the AI › Profiles shelf (Organization plan and up, Example): **Law office** (privilege, trust records and legal advice to the public never sent; client matters, limitation dates and research held for a person; plain-language guides and clause spotting fine) and **Healthcare network** (patient details, doses, diagnoses and mental health about a person never sent; lab results and letter templates held; handouts and outreach planning fine). Each adds 3 principles, 8 use rules, 3 starter prompts and 3 register entries, and names the vocabularies it speaks (SALI LMSS, CUAD, LegalRuleML; FHIR, LOINC, ICD-10-CA and SNOMED CT with your own licence).
- The pack that fits your organisation is marked and shown first. Each card says what it adds; the side nav lists every installed pack.
- Check a prompt now applies your AI policy rules too (an org's own and any profile's), the same way the proxy does, with red rules first. A rule whose words are all covered by another at the same level shows once, so an org's own rule beside a profile's doesn't repeat.

### AI leads picker on Rule cards

- AI leads show as chips (face, name, role, a × to remove) instead of a tick list of everyone. The admin adds a lead from a search box: type a name or role, pick with the mouse or the arrow keys and Enter. The list floats over the page, so nothing below moves, and it stays short in large orgs. Everyone else sees the chips only.

### Podcast station show and episode pages refreshed

- A show's public page (`site.html?show=…`): a calmer hero (cover, words, two actions, and RSS, download, share and listen-on as a quiet row of links instead of a stack of full-width buttons), the facts between hairlines, then the archive.
- Seasons: an index down the side, newest first, each with its years and episode count; the season showing wears the colour bar on its right edge. On a phone it becomes a strip that scrolls sideways. The season and the newest/oldest order sit in the address (`&season=14&order=oldest`), so links and reloads keep them. Play a whole season; search the show across every season.
- Episode rows: the episode number large and light, title, date and length, Dashi chips for topics (bar on the right), a play button. Descriptions that only repeat the show, season and title are left out.
- An episode's page: eyebrow with season and episode, large title, date and length in words, Play episode and Play on from here; show notes beside who is in it, topics and the series; earlier and next episodes; more from its season.
- The station's own archive (seasons layout) uses the same season index. Styles in `station.css`, which follow the Nordic tokens on a Nordic site and the app's own on a Classic one.


### AI governance, stage 2 (rule cards and AI leads)

- AI › Rule cards: every rule that can stop or hold a prompt (the org's AI policy and Dashi's own checks) as a card with one plain sentence, who looks after it, and a review date (a year on by default). Leads can edit the sentence, owner and date.
- AI leads: the admin names people as AI leads. Leads (and the admin) sign off profiles, own rules nobody else owns, answer flags, and get the monthly digest.
- "This was wrong": on Check a prompt and on stopped or held proxy answers, people can flag the rule to its owner, with a note and, only if they choose, the safer copy of their prompt. Flags show on the cards and in a list to answer and mark done.
- Monthly digest email (first week of each month, once): rules that fired, flags, reviews due and unowned rules, counts only, to the AI leads or else the admins. New table `ai_digests`; new email template "Monthly AI rules digest".
- `src/ai/rulecards.js` (pure), `test/rulecards.test.js`, `test/aiDigest.test.js`.

### AI governance, stage 1 (sector profiles)

- AI › Profiles: a shelf of sector profile packs. A pack installs principles and use rules into AI Policy Studio (the Claude proxy enforces its red and amber rules straight away), tools into the AI Use Register and starter prompts into Prompt Commons, signed off by the org admin.
- Blank (on every plan): three principles, three use rules, two starter prompts and Claude in the register. Sector packs (Organization and up) show as coming: law office, healthcare network, education, non-profit, municipal, Indigenous-led (co-designed).
- Records carry where they came from (`fromPack` with a fingerprint), so upgrades update untouched records, keep the ones the org changed, and drop what a new version dropped. Taking a pack out keeps changed records as the org's own.
- `src/ai/profiles.js` (pure) and `test/profiles.test.js`.

### Stripe checkout fix

- Checkout sessions now use Stripe API `2026-04-22.dahlia` and send `managed_payments[enabled]`, so accounts with Managed Payments switched on no longer refuse them ("Managed Payments is not supported on API version 2024-06-20"). Other Stripe calls keep `2024-06-20`.
- Payments, Tax card: new choice "Stripe Managed Payments". With it, Stripe is the merchant of record and handles sales tax; Dashi stops sending automatic tax, tax rates, tax id and address collection.
- Stripe: the org's plan now moves as soon as Checkout finishes (checkout.session.completed, paid or trial), instead of waiting for the subscription event; a subscription whose price id Dashi doesn't know still names its plan in metadata.
- Email check: the DKIM selector box takes the selector or the whole record name (…._domainkey.yourdomain).
- Payments, Tax card: its own “Save tax” button (before, only the Save under Prices saved the tax settings).

### Getting ready for the live test

- **Stripe card (Platform admin › Payments):** paste the Stripe secret key and the webhook signing secret right in the card. They are sealed on the server with `SOCIAL_SECRET_KEY` (new `platform_secrets` table) and only their last four ever come back. The card shows test or live mode, whether the webhook is signed, and where each secret comes from; **Check the key** asks Stripe whose account it is; keys can be swapped or removed, and a live key asks first. The Fly secrets `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` still win. Every save and removal goes in the audit log, never the secret.
- **Stripe sync check (Payments):** compares each organisation's plan in Dashi with its subscription in Stripe and lists the mismatches: plan differs, status out of date, a paid plan with nothing paid, a free account Stripe still charges, an unknown price, a subscription Dashi can't find, or one that belongs to no organisation. **Use Stripe's** sets the plan and billing record the way a webhook would and writes it in the billing log.
- **Idle sign-out:** anyone signed in who hasn't used Dashi for 30 minutes, in any tab, is signed out. Two minutes before, a bar offers **Stay signed in**, and the sign-in page then says kindly why it happened and returns you to where you were. The server checks too (each session's `last_seen`), so a forgotten screen or a stolen cookie can't stay signed in. While someone is busy without saving, the page tells the server now and then (`POST /api/auth/ping`). The platform admin sets the limit (0 for never, or 5 to 1,440 minutes) in **Platform admin › Server settings** and in Security; every change goes in the audit log.
- **dashi.toml:** the server's startup settings as a file (`server/settingsFile.js`; see `dashi.example.toml`). Dashi reads it from `DASHI_CONFIG`, next to package.json, or in the data folder (`/data` on Fly). Environment variables (Fly secrets) win over the file, and the file wins over the defaults. Secrets are never read from the file: the server ignores them there and says so. **Platform admin › Server settings** lists every setting, its value and where it came from, and shows whether each secret is set, never its value.
- **Fly deploy fix (PR #64):** the image now installs its production dependencies, and the Claude SDK loads on the first real call, so a server without it still starts.
- The test sign-in list no longer shows stray zeros for empty roles.
- **NS AI Lab, a Home tab:** the NS AI sandbox is no longer a floating window. Home now has two tabs, **Overview** and **NS AI Lab** (for people who can ask Claude here; `#lab` links straight to it), and the Lab keeps its sub-tabs **NS AI tools** and **Ontology bench**. Whatever is typed in the command box comes along.
- **Pipes (NS AI Lab):** a free canvas of blocks and pipes for human language, a little like Max/MSP and looser than the rack. Drag blocks out (Prompt, Note, Ontology, Your facts, Sector guard, Word filter, Frame, Ground in concepts, Claude, Scope check, Verifier, Answer), draw pipes from a block's right-hand dot to another block, and the prompt flows through them into Claude; the answer flows on to be checked and read in the Answer block. Everything runs as you change it except Claude, which waits for **Ask**. Pick a block or a pipe to see exactly what flows there: the text, concepts, findings, instructions, notes and the prompt Claude gets. Starters for plain (with your facts), law office and health clinic (Examples). Blocks move with arrow keys and join from the Details panel's "Sends to" list, so it works without a mouse. Kept in this browser only (`src/ai/pipes.js`, `src/ai/pipesUi.js`).
- **Pipes, as an editor:** laid out like the Ecosystem mapper. The canvas fills the page; the blocks sit in a floating, foldable tray (drag one onto the canvas, or click it); and while Pipes is open, Home's side nav becomes the editor's panel with **Tools** (Ask every Claude in flow order, Tidy the canvas, Clear the answers, Empty canvas), the **Inspector** for whatever block or pipe is picked, and **Scenarios**. Dragging a block no longer opens anything over the canvas. Removing a block or loading a scenario can be undone.
- **Pipes: play, reset, scope and clear.** **Play** (above the canvas, in Tools, and on each Prompt block) sends the prompt down its pipes again and asks each Claude it reaches afresh, in flow order; **Reset** clears every answer. A new **Scope** block (Watch) shows the words flowing through it on the canvas, like a print box, and passes them on unchanged: the text, the prompt so far, or the answer. Each **Answer** block has a **Clear** button that clears its screen.
- **New Pipes blocks from the semantic AI literature:** **Concept ladder** (semantic query expansion: broader terms and other names from the ontology), **Triples** (knowledge-graph prompting: the concepts as subject | relation | object), **Must cover** (an ontology-constrained check, like a SHACL shape: terms the answer must use), **Self-check** (chain-of-verification: claims become separate questions for a second Claude) and **Plain words** (reading grade, long sentences, standard terms left unexplained).
- **Scenarios to learn from (Pipes):** six patches laid out as blocks, with notes on the canvas saying what each stretch does and why: a law comms plain-language client piece; privileged material stopping the pipe; a health AI strategy board brief grounded in FHIR; a patient's details masked then stopped; chain-of-verification with two Claudes; and your facts in, Claude out, checked by the Verifier. All Examples.
- **Home › Sites tidied:** the card was titled "Public sites" but listed private ones too, in ragged columns with pill badges. It's now **Sites**, with a count ("2 public · 1 private"), and one even row per site: its name, its address and live dashboards beneath, and a Public or Private chip in a straight column on the right. Each row opens the site.

- **Custom domain workflow:** each domain in a client record carries the workflow as a checklist (`src/platform/domainSteps.js`). Steps Dashi can see (added, ownership proved, live, HTTPS, main address) tick themselves; the platform admin ticks the rest (intake, TTL, email, redirects, close-out), with who and when. **Check HTTPS** visits the domain and confirms it reaches this platform with a valid certificate, and asks Fly whether the certificate is issued. Removing a domain also removes its Fly certificate. Domain changes go in the billing log as a new **Domain** kind. The platform admin can make a live domain the main address.
- **The real Claude engine:** once a key resolves (the platform key, `ANTHROPIC_API_KEY`, or a turnkey or org key), the proxy sends the safer copy of a prompt to Claude (`server/claude.js`, official Anthropic SDK) instead of the mock. A failed call is recorded as "Claude couldn't answer" with a plain reason (key refused, rate or spend limit, out of credit, busy, timed out, network), never the key or the raw error, and nothing is counted for it. Tests and `AI_ENGINE=mock` always keep the mock.
- **NS AI tool sandbox (testing and dev):** a switch under Home's command box, for people who can ask Claude here. When it's on, **Try in the sandbox** takes what's typed in the box into a draggable window (`src/ai/sandbox.js`) with the rack's neuro-symbolic tools: Translator, Concept lens, Narrator, Verifier and Guardrail in a chain, and Round table, Critic, Tutor and Muse beside it. Each tool switches on and off and has its own controls; each shows what came out. The chain's findings go to Claude through the proxy, and Claude's answer comes back through the Verifier, so names that aren't in your facts are flagged. It's a place to try the tools, compare and build new ones before deciding where they live in the plugins. The switch, window place and settings are remembered in this browser only.
- **Ontology bench (NS AI sandbox):** a second tab in the sandbox for plugging ontologies in, trying prompts and seeing where the prompt and Claude's answer land in each ontology, drawn as a small radial tree (prompt, answer, both). Bundled: a slice of **SALI LMSS** (400 legal concepts, MIT licence), **W3C DPV** personal data categories (231, W3C Document License), **HL7 FHIR R4** resource types (CC0), and two example practice vocabularies (law office, clinic) that crosswalk plain words to the standards. Load your own file as RDF/XML (OWL or SKOS), CSV or TSV, a SNOMED CT RF2 description file, LOINC's CSV or JSON; it stays in your browser. Licensed terminologies (SNOMED CT, ICD-10-CA, LOINC) are never bundled, and the bench says where to get each one. The prompt Claude gets names the concepts in play (`src/ai/ontology.js`, `src/ai/bench.js`).
- **Sector profiles, law office and health clinic (examples, not compliance):** each has a guard that runs before a prompt goes: it takes out what never goes to an AI (a SIN, a health card number, a date of birth, a chart number), stops privileged material or a named patient with a condition, and notes sensitive personal data by its DPV category. A scope check reads the answer line by line and flags what a professional should look at: a dose, a diagnosis of a person, advice to a particular person, a promised outcome, or a case or statute to verify. Every rule carries a plain sentence saying why.
- **Two made-up client orgs:** **Tidemark Law**, a six-person general practice, and **Fernhill Community Health Clinic**, a nine-person team-care clinic, both in the made-up town of Kestrel Bay (`src/platform/clients/sectorOrgs.js`). Each has the AI tools and Rhizome on, its sector profile, and a starter AI policy whose words the proxy enforces (privileged material and trust accounts for the law office; patients and doses for the clinic). They appear on the client test platform on its next start.

## 0.7.0-alpha (2026-11-29): AI, up to the Claude key

Alpha 0.7 builds everything AI needs in Dashi up to the point a Claude API key is switched on: one proxy every prompt goes through, keys and allowances the platform admin manages, privacy by design, the org's own AI policy enforced, and Claude in the plugins. A labelled mock answers every prompt until the Stripe and Claude integration that follows. 0.7.x is fixes and polish. Help has a new **New in alpha 0.7** section.

- **The Claude proxy, mocked:** every prompt sent through Dashi goes to `POST /api/ai/ask` (server/ai.js). The server runs the literacy check again, plus a scan for held community knowledge (Mobilize objects shared on their holders' terms), which is never sent. Each prompt is recorded as a safer copy (emails, phone numbers, ID numbers, postal codes and colleagues' names taken out) and held for a person when the org's review setting says so. Only then does it reach the engine: a deterministic mock, labelled "Claude (mocked)", until a key is added. Requests are kept 90 days by default.
- **Keys (stage 2):** each organisation uses one of four key modes: the platform key (the default), turnkey (a Claude workspace and key Dashi runs for that client and bills on), their own key, or AI off. Turnkey and own keys are for Network and Custom plans. Keys are sealed on the server and only their last four characters ever come back. The platform admin sets the platform key, pauses AI across Dashi, and sees every client's key mode and monthly prompts and tokens in **Platform admin › AI and keys**, plus an **AI** tab in each client record. Where the platform admin allows it, an org admin can add their own key on the AI plugin's Keys page. Every change goes in the billing log (the new "AI key" kind). The `ANTHROPIC_API_KEY` environment variable also counts as the platform key. A mock still answers every prompt in 0.7.
- **Usage and caps (stage 3):** the proxy counts each org's answered tokens this month and checks them against the plan's AI allowance (`aiTokensK`, including an org's own limits). It warns at 80% and stops at 100%, and a plan with no allowance stops at once. Only the platform key is capped: turnkey and own keys rely on their Anthropic spend limits. Usage shows on the AI plugin's Keys page, in each client's AI tab, and in Platform admin › AI and keys, with an estimated cost at current Claude prices (Claude Opus 5.5: US$4 in and US$20 out per million tokens). Rhizome's estimates use the same prices.
- **Ask Claude in any plugin (stage 4):** one shared button and answer card (`src/ai/askUi.js`), so every AI feature goes through the same proxy and looks the same. Plain Words offers a plainer version when the text reads above grade 8, with "Use this" to swap it in. Each Prompt Commons recipe can be tried with Claude, and Rhizome's prompt drawer can send its prompt through the proxy. It shows only when the AI plugin is on for that person.
- **AI policy, enforced (stage 5):** a use rule in AI Policy Studio can list "words that flag it". The proxy reads the org's policy on every prompt (and its purpose): a red use isn't sent, and an amber use waits for a reviewer, with the rule's safeguards as the reason. The starter uses come with example words. Rules are plain data (`policyRules` in `src/ai/proxy.js`), so sector profiles can add their own later.
- **Rhizome's Claude engine (stage 6):** the Claude engine module now works. Patch findings in and write a question; the rack writes the prompt from what came in, and **ASK** sends it through the proxy. "Use this" puts the answer in the rack, one finding per line, each marked as made with AI and citing the proxy. If the input or question changes, the module says the answer is out of date. Patch a Verifier after it to check the answer against your facts. A mock answers until the Claude key is on.
- **Privacy:** the platform admin can no longer read an organisation's prompts or review its queue, only counts and usage. People can delete their own prompts. The checks now catch spelled-out emails ("jo at example dot org") and names split across spaces or lines. Check a prompt says who can read sent prompts, and that the checks can miss things.
- **AI plugin:** Check a prompt can send through the proxy and show the answer. Review lists held prompts, and a reviewer can send or decline each one in a drawer. The prompt log shows what went through the proxy. The default review setting is now "only prompts the checks stop".

## 0.6.0-alpha (2026-11-29): super admin

Alpha 0.6 gives the platform admin what it takes to look after real clients. The Stripe sync check is set aside for the Stripe and Claude integration that follows 0.7. 0.6.x is fixes and polish.

- **Client record:** in Platform admin, click an organisation's name (or open `#client/<id>`) for a drawer with everything about it:
  - **Overview:** stage, plan, status, free-account, alpha-supporter and Stripe chips, tags, a renewal countdown, address, people, last sign-in, domains, main contact, and use against the plan.
  - **People:** roles and last sign-in.
  - **Profile:** stage, renewal date, source, tags, about and contacts (the people you deal with, who may never sign in). Only platform admins see it.
  - **Notes and timeline:** notes, calls, emails and meetings, merged with billing changes, admin actions, requests, tickets and payments.
  - **Billing:** its billing state and log.
  - **Email and domains:** below.
- **Billing log:** plan, status, own-limit, free-account and alpha-supporter changes, and Stripe payments, failures, subscription and plan changes, logged as they happen. **Platform admin → Billing log** filters by organisation and kind and downloads a CSV (safe to open in a spreadsheet).
- **Email for custom clients:** each organisation can have its own sender name and reply-to. Invitations to its people go out as "Org via Dashi" from Dashi's address, or from the org's own domain once verified. Dashi's own notices stay from Dashi.
  - **Own sending domain:** paste the DKIM and Return-Path records from the email service, or set `POSTMARK_ACCOUNT_TOKEN` and get them from Postmark. **Check DNS** looks each up (and asks Postmark to verify); **Send me a test** shows how it reads.
- **Web domains from the drawer:** add a domain for a custom client, check it, switch it on, or remove it.

## 0.5.0-alpha (2026-11-29): knowledge that travels

Alpha 0.5 is Mobilize, the Lyceum, linked organisations and the EoViz ocean studio, released together with the 0.4.1 quality checks. 0.5.x is fixes and polish from testing; the next feature version is 0.6 (super admin). Help gains a **New in alpha 0.5** section with a guide to the Lyceum.

- **Lyceum** (experimental, every plan, Seed too): an open shelf of learning carts shared from Teach under open licences (CC BY, BY-SA, BY-NC, BY-NC-SA, CC0).
  - **Shelf:** search by title, organisation or competency; filter by level and subject. Each cart has a page with its outline week by week, licence, TASL credit and family.
  - **Learning graph:** carts linked by *adapted from*, *follows on to* and *teaches the same competencies*.
  - **Open courseware** (`courseware.html?id=…`): any shared cart, readable without signing in, with its licence and credit. Quizzes show their answers; nothing is recorded about readers.
  - **Teach:** share a cartridge (licence, level, up to four subjects, what it follows on to), share new versions, take it down. **Copy into Teach** makes a draft that keeps its licence and credit. Teacher-only blocks, links and private media stay home; a cart adapted from a share-alike one keeps its licence.
  - The server reads what's shared from the org's own Teach document and checks Teach permission; the public list shows open carts from active orgs only.
  - **Example carts** (client test platform, all marked Example): water lab courses from the Halcyon ocean network (one adapted by another lab), head office to regional courses for the two made-up federations, and three open AI literacy courses from the Actua test org.
- **Version beside the badge:** the version number (0.5.0) now shows beside the **alpha** badge in the header.
- **Networks, built and paused** (experimental; paused on 2026-11-28 along with Stripe group billing): the federation model (named levels, billing split and subsidy programs, publish down and adopt, brand kit), two made-up federations on the client platform (Office of Shared Futures Canada, Good Neighbours Service Clubs of Canada), the **Hub** plugin, campaign kits in Social, a roll-up of the measures offices share up, a super admin Federations page, and a first slice of **Convene** (events for many orgs, guest seats).
- **Six Nordic site looks** for Web and the Listen station (Fjord, Atelier, Linen, Birch, Stream, Echo). Their hero enters once per page load, never in previews; Look and feel thumbnails load one at a time.
- **Mobilize academic stream and funder pack:** calls with abstract word limits, CRediT authorship and a ready-to-send check (held knowledge waits for its holders' sign-off); key dates as yellow signs on the Plan roadmap, with a sign key and road book; a quarterly funder pack as a Plan designer starter.
- **People avatars:** Bauhaus marks for the test people, and wheel monograms.
- **Listen:** long episode lists fold by season; chips, not pills. **Platform admin** finds organisations among dozens.
- **Deploy:** the Docker image has CA certificates so Litestream can reach its bucket; Dependabot watches only the Node base image, no major jumps, with PRs onto dev.

- **Actua's mapping-session board, rebuilt** (client test platform): the FigJam "Actua Ecosystem Map" from the 2026 Tamarack sessions is a second map in Strategic AI at Actua. All 105 stickies from d's export, verbatim, each in its corner (key allies, problem makers, resource providers, others) and its ring, with who wrote it and its sticky colour on the card. The board had no relationships, so 17 strong ones are added as speculative links on their own layer, including the board's one arrow (MPs → party in power, "?") and the actors that appear twice in different corners (school boards, federal government, AI institutes, social media), the tensions the report says to work with. A top-up adds it to an Actua set up before it.
- **New lens: Micro / Meso / Macro (macro at the centre)**: the same three tiers on the same depth scale, drawn the way Tamarack's boards draw them, with structural change at the centre and individual practice at the edge (a roomier outer ring). Rings lenses can now say `"outward": true`. Switching between the two keeps every actor in its tier.

- **Home command box** (sideways work before the merge): ask Home in plain words, or type a name to find it. No AI and no server: a short list of intents over the documents you can already see, each checked against your plugin access.
  - Plain questions: what needs me (your tasks, overdue first, then the team's due soon), how do I… (help guides, courses, Library), who funds us (resource-flow links on your maps), our ecosystem, how are we doing on… (measures against target and a year ago), near… (Place), who is…, and new episode / add a task / write a page (quick starts). Anything else is a search.
  - Network questions, answered from Rhizome's fact layer and the Lab's methods: how is A connected to B (the shortest chain of ties, drawn step by step), who knows A (a ring of ties), who bridges groups (brokers), how does our network split (communities), who should A meet (introductions) and what's missing (shape checks). Maps are kept out of chains, and the same actor on two maps counts once.
  - The Lab from the box: start with `>` to run a Lab console command (`> people | weigh broker | top 5 | say`) with the result as a table and a sentence; `>` alone lists your Lab patches, the starter packs and rack patches; `run <name>` runs a Lab or rack patch live. Every run is read-only, with a link to open it in the Lab or the rack.
  - What needs you is the box's empty state. Example questions and your last few (kept in this browser only) show as chips. Keys: `/` to focus, Enter to answer and again to open the first result, arrows through results, Esc to clear.

- **Mobilize** (experimental, off until an org switches it on; Organization plan and up): a new plugin for moving what an organization learns to the people who can use it, and learning from what they do with it.
  - **Knowledge objects:** one finding, practice, lesson, resource or open question, held with Lavis's five questions: what, to whom, by whom, how, and with what effect. Each has evidence (library sources and where it came from, and how strong it is), links to the plan's objectives, goals and workplans, an owner and a review date.
  - **Readiness check:** an object moves from Draft to Ready to share only when the five questions, evidence, consent and review date are in place. Each failing check says what is missing.
  - **Consent first:** open, partners, internal, or held by its holders. Community and Indigenous knowledge (OCAP) can't be shared until the holders' sign-off is recorded, and held objects never show in the asset library.
  - **The loop:** make, share, listen, review. Log what comes back (counts, stories of use, pickups, decisions). Each review records what was heard and what changes. A double-loop review proposes a change to the plan, listed on the Loop page with links to the plan items.
  - **Asset library:** knowledge objects show there as live cards.
  - **Strategic AI at Actua:** Mobilize is switched on with eight knowledge objects from the AI strategy and Actua's public reports. The plan gains two goals with workplans: knowledge mobilization (a Mobilize pilot) and learning development grounded in adult education. Figures are from the reports; stories marked "Example" only show how the loop works.
  - Help gains a Mobilize section, shown on Mobilize's About tab too.
  - **Stage 2: planning and reporting a two-year strategy.** Six new tabs for a senior lead running a knowledge mobilization strategy:
    - **Pathway:** the strategy's span with a lane per stream (practice, academic, learning, internal). Each object is a bar; outputs are dots (filled when out), deliverables diamonds (large for major), reviews ticks, and a Today line. Under it, the **practice rhythm**: learning circles, review cycles, Convene sessions, clinics and Teach runs, with each past session held or not, and any quiet months ahead.
    - **Deliverables:** major and minor deliverables, each made from knowledge objects, with how much of that knowledge is ready, what it waits on, its owner and a plain state (done, late, blocked, at risk, on track). Blocked means waiting on something late or due after it.
    - **Connections:** the knowledge constellation (objects, audiences, messengers, actors reached, plan items, sources) with its gaps: audiences no messenger carries to, and key actors nothing has reached. The audience × output matrix flags under-served audiences. Ecosystem reach puts what each object reached on the ecosystem map's micro, meso and macro rings.
    - **Uptake:** what came back each funder quarter by kind, Kirkpatrick levels read from what comes back (stories are behaviour, decisions are results), by audience, signals, and an **impact pathway** per object (research, dissemination, uptake, use, impact).
    - **Stories:** stories of use and decisions as a wall, filtered by audience, level or Most Significant Change picks.
    - **Roll-up:** a quarter as a funder pack: what was shared and with whom, what came back, what changed, what the plan learned, deliverables done and due next. Copy or download it as Markdown.
    - **Output starters:** each planned output has a Start a draft button: a first draft built from the object's own words, laid out for its kind (brief, posts, episode outline, talk, poster, paper, module, story card, funder section, session plan). The draft stays with the output; copy it into the plugin that makes it. Held knowledge carries a reminder to check it with its holders.
    - **Signals on the plan:** Plan's objectives, goals and workplans show the knowledge objects linked to them or anything under them, with their signals and any double-loop proposals, for people who can open Mobilize.
    - Actua gets a two-year strategy (August 2026 to July 2028): dates on outputs, reach on its ecosystem map, 16 deliverables and six practice rhythms, as a starting draft to react to. Land-based knowledge stays with its holders: its only deliverable is a share-back on their terms.
- **Place fine-tune:** a first visit fits everything showing, data layers included. A small key on the map names the data layers showing (click one to hide it). Region labels recede so points read over them. Places gains a filter, hides the pin columns until something is pinned, and counts data-layer features.
- **Accessibility:** the top bar's profile button and the More tabs menu now have names that match what they show, and avatar initials pass AA contrast in every plugin colour.
- **Linked organisations** (the Network plan): a hub org and its member orgs. Each org stays its own space.
  - **Invite and accept:** an admin invites another org by its Dashi address, as a member or as the hub; that org's admin accepts. Either side can decline or end a link. Every step goes in the audit log.
  - **Opt-in sharing (Organisation → Network):** each kind is off until an admin switches it on, and each is filtered so only what is meant to travel goes. People: names, titles, teams and interests, never emails or phone numbers. EoViz data: partners that chose to share; a held-back site never shows where it is. Library folders: references and Dashi docs, never uploaded files. Knowledge objects: open and partners only, never held, internal or OCAP.
  - The server checks everything (`/api/network/…`): a member sees a kind only when its plugin is on in their own org, and a network is your hub, your members and your hub's other members.
  - **People across the network:** a directory of the people linked orgs share, searchable by name, title or interest.
- **The Halcyon ocean network** (made up, on the client test platform): a national ocean observatory as hub, eight member labs and a teaching commons, under a global ocean carbon commons. Sixty-six people in ten linked orgs. The hub and the Labrador Sea Carbon Lab are seeded across the plugins (plan, maps, library, Listen's *Below the Mixed Layer*, Web, a Social plan, Place with the Labrador Sea line and the Davis Strait array, Rhizome, Mobilize, and Teach's *Ocean carbon from bench to basin*).
- **EoViz ocean studio:**
  - **Ocean data:** cruises, floats and moorings in four dimensions, read from GLODAP extracts, WOCE/CCHDO bottle exchange, Argo-style float CSV and mooring CSV. Values keep their WOCE flags and collections their citations. σθ and AOU are worked out from values that pass. Mock data (labelled) for the Labrador Sea line 2014–2026, the Davis Strait moorings and four floats.
  - **Windows:** small views, each four chips (data, query, time, form: section, profile, T–S with density lines, time series, Hovmöller, scatter, map). Vary a chip to make a sibling, link windows to move their time slice together, arrange and resize, and start from a gallery. Colours keep one scale across a set's years.
  - **3D studio** (three.js r170, vendored): the windows switched on, together: a bottle cloud and a curtain along the cruise line, float ribbons, and a helix per mooring that turns once a year. Depth stretch, reset, save a picture.
  - Data shared by linked orgs shows up on Ocean data and in every window, cited to the org that holds it.

## 0.4.1-alpha (2026-11-29, released with 0.5.0): quality checks

Fixes and tooling only, no new features. Dashi stays plain JavaScript with no build step and no runtime packages; these tools are for development only and the app never loads them.

- **Lint (ESLint):** `npm run lint` checks the whole codebase for real mistakes: undefined names, unused code, unreachable branches. The code is clean, and the sweep fixed a few real bugs along the way (a duplicated key in cartridges, a dead branch in Teach, an off-by-one in a test, stray arguments).
- **Type check (TypeScript on plain JS):** `npm run typecheck` reads the code with TypeScript's checker. It started with 541 known findings, mostly loose object shapes. They are kept in `typecheck-baseline.json` as a ratchet: a file may get better but never worse, and `npm run typecheck -- --update` locks in each gain.
- **Coverage:** `npm run coverage` runs the tests and reports coverage (85.8% of lines in the code the tests load), and fails below 80%.
- **Accessibility (axe-core):** `npm run a11y` opens 21 pages, public and staff, on a throwaway seeded server and runs the WCAG 2.1 AA rules. Also a ratchet (`a11y-baseline.json`). First fixes: muted text darkened to pass contrast (about 450 findings gone), labels on two file pickers, the Mapper toolbar's list roles. The main one left is white text on the Dashi orange (3.9:1, AA wants 4.5:1), which is a brand choice to make.
- **CI:** GitHub Actions runs lint, type check, tests with coverage and the accessibility check on every push and pull request, and CodeQL scans for security problems weekly and on each PR. Dependabot now also watches the dev tools.
- `npm run check` runs lint, type check and tests together.
- **Rhizome Lab (a small experiment):** the Lab takes the Rack's place on Rhizome's tabs, and the Rack becomes one of its experiments (`#rack` still works). All read-only and in the browser:
  - **Console:** a short pipe language over the facts (`people | weigh broker | top 3 | say`), saved patches, two patch packs to install, and export or paste a pack to share.
  - **Communities:** Leiden-style (Louvain moves, then every community split into its connected parts), with modularity.
  - **Brokers:** Burt's structural holes: constraint, effective size and a broker score.
  - **Ties worth making:** Adamic–Adar link prediction, clearly labelled as guesses.
  - **Shape checks:** after W3C SHACL: actors with no ties, objectives outside a plan, people without a title.
  - **Hive plot:** people, ecosystem and work on three axes, the same network always drawn the same.
  - **Sound, *Far Beyond the Graph*:** the network heard as music, made only from its relationships. Each community is a loop. Members on the edge play as bells. The brokers carry the bass line. Likely ties play as ghost notes, marked as guesses, and saved snapshots play as a worn groove under vinyl crackle. It is synthesised in the browser with Web Audio, and you can record a take as an audio file. The score is plain data (`labSound.js`), so it is tested and can later be rendered to a file.
  - **In Teach:** a new *Lab experiment* block. The link picker gains a Rhizome Lab group with every experiment and the org's saved patches, so a course can teach with them. A patch opens the console with its command already run.

## 0.4.0-alpha (2026-11-27): learning, on a clean build

Alpha 0.4 is the learning release (Teach, Learn and what follows), opened from the `v0.3.0-alpha` tag and tested on a fresh `data-clients` seed. It ends with a last feature batch (PR #37). From here, 0.4.x is fixes from testing only, with no new features. Going live moves to 0.5. Newest first.

### The last feature batch (PR #37)

- **Deploy:** a smaller Docker image and a 90-second health-check grace on Fly.
- **Bug sweep:** no more stray "null" or "falsefalse"; slides no longer lost on the first save; the SOAR nav works with no plan; the Assets ring, the asset map, the site editor's Homepage picker and Teach's tray all fixed.
- **Small UX:** a QR code for two-step sign-in, your own plugin menu order, a larger logo, Edit and View on Web pages.
- **Listen:** an "audio" step in the episode tray (edit in the Studio, record, upload or link), recent sessions in the Studio, and a slimmer audio file tray.
- **Place stage 2:** data layers from CSV or GeoJSON, drawing points, lines and areas, and export. The map can be shared on public sites (places and the layers you mark public, never pins). Web pages embed it with `[[map:place]]`, and each community gets its own page.
- **Place example:** Shared Ground Canada, a made-up nation-wide coalition with a hub, six regional hubs and 44 local tables on a map of Canada, with a members site.
- **Teach:** link slideshows, episodes, assets and more into a block; a Preview tab; streams are now Packs.
- **Plan files:** save plans to a `.dashi-plan.json` file and open them in any org, without overwriting anything.
- **Ecosystem:** links open the map at an actor, with a zoom and a pulse.
- **Tag suggester:** suggested tags in Assets, the Library and Listen, with no AI service.
- **First-run pages:** a helpful empty state for Plan, its dashboards, the Planning Studio, the Plan designer and an empty map.
- **Social Media Integrator:** real posting to Bluesky, Mastodon and webhooks, with sealed credentials, a scheduler, and posting at most once per network.
- **Rhizome:** full answers (Read, the Teleprinter), the visualiser reads the rack's statements, "How Rhizome thinks", Rack 2.0 and nine neuro-symbolic tools (mocked until the Claude engine).
- **Help and search:** "New in alpha 0.4" help, and search finds help.
- **Billing tiers:** Seed (free), Community, Organization, Network and Custom, CAD and USD prices, a grassroots rate and alpha supporters' half-price first year.
- **Public site:** real Dashi screens on the home page, and the new tiers.
- **EoViz stage 1 (experimental):** the eco data lens: 16 instrument and data file types, the vessel workflow (CTD, bottles, dissolved carbon), a viz finder and a sketchbook.
- **Feedback forms** embed in pages with `[[form:id]]`.

### Funding report tracks

- **Reports coming up**, above Funder reports in the Data Workbench. Add a grant with its dates and how often it reports, and Dashi works out every report due: one a month after each period closes, and a final report two months after the grant ends.
- **Each report gets a six-week on-ramp**, counted back from its due date: heads up, check the data, gather the evidence, read up on the funder (optional), write the draft, review and sign off, send it. A twelve-month strip and the next four reports show where each one stands, with late steps flagged.
- **A drawer for each report** holds the steps as a checklist with their dates, a data check (stale measures, missing months, no target), **Write the draft** (Dashi's funder report draft, for that grant's work and period), and **Mark as sent**.
- Kestrel Bay has three example grants, with one report due at the end of November.
- **Reports on the Plan Gantt.** Any objective, goal or workplan that a grant funds shows a *Reports to funders* group: each report's six-week on-ramp as a band and its due date as a diamond, coloured by where it stands. Click one to open the report track.
- **My reports to funders** on My work: the reports you look after (admins and leads see every one when they look after none), with what to do now and the due date.
- Each grant can name **who looks after it**.
- **Pick the evidence** for each report in its drawer: stories, assets, Listen episodes and courses tied to the funded work. What you tick goes into the draft as an *Evidence* section, with course enrolment and completion counts.

### Managing and sharing courses

- **Six new NPO Triage courses for Kestrel Bay**, short and self-paced: Strategic Planning 1 (a SOAR and a situational analysis), Strategic Planning 2 (a draft), Board Spin-up, Fundraising Foundations, Closing a Project Well and Adult Education for Community Work. Some are assigned to teams, the board, the leads and one person, some are offered, and staff are at different points in them.
- **My courses in Learn.** Every course you're in and every one assigned to you, with filters (assigned to me, in progress, not started, finished, hidden), a search, and four ways to sort. Pin a course to the top of your lists, hide one you're done with, or leave one you chose. Courses that were due show a gentle note.
- **Assigned to you** on My learning, and **Suggested for you** at the top of the catalogue for courses offered to you, with the note that came with them.
- **Learners in Teach.** A new tab shows every published course, who it's shared with, how many it reaches, joined, progress and overdue. Each cartridge gets a *Learners* view: who it's shared with, and a list of learners you can filter, with where each one is and their date to finish by. Teach sees progress only, never notes or answers.
- **Share a course** from a drawer: assign it (with a date to finish by) or offer it, to everyone on staff, a team, a role or one person, with a note. It shows how many people that reaches before you share.

### Teach: block tray, lesson builder and streams

- **A bigger block tray.** Clicking a block opens a large tray with tabs: *Content*, *When and where*, *Access and links* and *Checks*. Content sits beside a live **What learners see** preview. *Full screen* gives it the whole window, and an *Open in…* button goes to the full editor where one exists: the Studio for slideshows, Listen for episodes, Web for pages, the Library for readings, and so on.
- **Quick editors for each kind of block**: a light text editor with a formatting bar and word count; a slideshow editor with the show picker, its slides and a note per slide; questions for quizzes; cards for flashcards; choices for polls and scenarios.
- **Lesson builder (lite).** A lesson is a short run of sections (text, picture, callout, *think about*, video) you can add, reorder and remove. Learn shows callouts and *think about* prompts in their own style.
- **Streams.** Link blocks into a stream and they move together across tracks. Drag any one of them, or the stream's bar in the new *Streams* lane; hold Alt to move one on its own. To link blocks, Shift-click them on the timeline and choose *Link into a stream*. A stream's drawer renames it, recolours it, adds or unlinks blocks, and saves it as a template.
- **Stream templates in the tool tray**: the basic slideshow stream (lesson intro, slideshow, check, discussion, wrap-up), a live session stream, an assignment stream and a week opener, plus any you save. Drag one onto the timeline, or click to add it.
- **The tool tray** now has *Blocks*, *Streams* and *Tools* tabs. A *Tool tray* item in the side nav shows or hides it. *Tools* shows six tools to come (mocked): even out the weeks, an accessibility pass, a quiz drafted from a lesson, clone for a new cohort, import a Common Cartridge, and map to competencies.
- **Nine new blocks, as previews**: Web page, Case study, Flashcards, Branching scenario, Ecosystem walk, Credential checkpoint, Quick poll, Voice note and Showcase. You can place, write and schedule them now. Learners see a simple version until each is built in full.
- **More room on the timeline**: there's always a week of space before the pre-start and after the post-end. Dropping a block there grows the run to fit.
- **Fixed:** the tool tray could end up under the plugin bar after you came back to Teach. It now always opens below the bar and sits above the page.
- Kestrel's *Strategic Planning 1* has a worked example: week 1 is linked as a stream, and its first lesson is built from sections.

### Small fixes

- **The version reads 0.4.0-alpha** on the alpha badge and at `/version`.
- **Learn takes you back to where you were.** Opening a course returns to the block you last had open, unless you'd finished it. Then it goes on to what's next.
- **Rhizome's side nav** no longer says "0 patches" before the starter patch is saved.

### Learn home and Teach: a warmer look

- **Up next is one hero card**: the block's icon in its track colour, the course, how long it takes, your progress ring, and Continue. Anything else up next sits below it.
- **Course cards have a cover** in a steady wheel colour, with the kind of course and a progress ring in place of the thin bar.
- **Teach's tracks are tinted** in their own colour, and blocks are softer: a light tint of the track colour, a solid edge, rounded corners, and a lift on hover.

### Learn: a nicer player

- **The path is a slim rail.** Weeks are chapters with a done count (3/7), blocks are stops on one line, and the block you're on is lit and scrolled into view.
- **The block is a calm stage.** A colour strip in its track's tone, a type pill with an icon, "11 of 31", a bigger title, and a readable line length.
- **A steady bar at the bottom** holds Back, Mark done and Next, and stays in reach as you scroll. Next shows the title of what comes next.
- **The course banner** shows the day, the title, and a progress ring.
- **Focus** hides the side nav, the tabs and the path, for reading. Learn remembers it in this browser.
- **Keys:** ← and → move, D marks done, F toggles focus.

### Rhizome stage 4: the critical AI visualiser

- **The AI visualiser works.** It is a full rack wide in rack B. Ask it a question about your facts and watch a tiny, see-through engine answer it in six steps, with six lane lights blinking in order:
  1. **Tokens**: filler words fade.
  2. **Meaning**: words are matched to names, types, categories, zones and measures, and words it has no match for stay grey.
  3. **Retrieval**: matches glow on a mini graph, and the glow spreads two hops along ties.
  4. **Attention**: weight bars, with sliders for closeness, links and word match.
  5. **Reasoning**: the heaviest facts run past the measure rules, as a chain.
  6. **Answer**: every phrase is linked to its facts and rules, with an evidence meter.
- **The critical lens.** At each step a note asks where it could go wrong: dropped words, words it has no match for, facts never reached, link-heavy weights that favour big organisations, and confident answers on thin evidence.
- **Controls.** Play, pause, step back and forward, jump to the start or the answer, and three speeds. Open it big in a tray. It sends its answer out as findings, so the Scope or the Claude engine can take it. It says on screen that it is a toy, not a real language model.
- **Moving modules.** The pop-up toolbar is gone, so nothing covers the Say module's chooser any more. Each module has a grab handle (top left) to drag it anywhere in either rack, with a glowing marker where it will land. There is a × (top right) to take it out. On the handle, the arrow keys move a module, and up or down sends it to the other rack.
- **A quieter badge.** The cursive script is now the small Dashi ripple mark, pressed into the faceplate in its own colour so it looks worn in.

### The rack, tightened, with set and graph modules

- **Kestrel's test shows, every time.** On a fresh `data-clients` seed the trial slideshows could vanish when the computer's voice failed. Now a failing voice falls back to music only, and one bad show no longer drops the rest. The terminal says how many were made.
- **Smaller, tighter modules.** Most modules are about a third narrower and the shelves are shorter. The starter patch's controls (Facts, three Filters, Weigh, Say) now sit on one shelf.
- **A big chunky Facts knob.** Facts is the main input, so it gets a fluted knob with a chrome skirt and a bright index line.
- **Dashi badges.** The main modules carry a cursive Dashi script at an angle. The AI visualiser gets a futuristic one (`DASHI · VIS·01`) ahead of its own stage.
- **New: Sets & graphs modules.** **Neighbours** walks one to three hops out from what comes in (ring: only the new things; ball: start and ring). **Triads** splits things into tight circles (closed) and brokers across structural holes (open). **Prism** splits rows into their three biggest communities. **Complement** gives everything of the same type that isn't coming in.
- **New displays.** **Venn**: three circles with the count in every overlap, and what's in all of them out. **Spectrum**: a segmented bar spread of one number, like a graphic equaliser. **Plotter**: a pen plotter that draws the rows and the ties between them on graph paper (blue, red or black ink). The starter patch now has a plotter beside the scope.
- **Flip.** Turn the rack round. The **power bus** shows which plugins feed this patch (lit) and which could (with their fact counts). The **wiring** shows the patch as a flow, left to right, with how many rows run along every cable, and thicker wires carry more.
- **Patching.** An output can now feed many inputs by dragging from it again, even with a plug already in it, and a cable sagging over a jack no longer gets in the way.

### Reorganisation before the next eLearning stage

- **One-word plugin names.** Strategy & Work is now **Plan**, Public Portal is now **Web**, and Podcasts is now **Listen**. Rhizome's Output tab is now **Report** (old `#output` links still land there). A platform registry still carrying an old name takes the new one.
- **Public site nav that fits.** The links stay on one line. What doesn't fit goes, last first, under **More** at the end of the bar, and the page you're on is the last to go. On a phone the nav folds into one **Menu** button with a full-width sheet. Kestrel's site at 1440px used to run 90px off the edge.
- **Tabs with a More menu.** A plugin's tabs keep to one row, like the plugin bar. Rhizome starts Measures, Set-up and About under More, and any tab that doesn't fit joins them. Every plugin gets this.
- **The graph moves into Rhizome.** The asset graph is out of experimental and out of Assets: it is now Rhizome's **Graph** tab, with Rhizome's header and side nav.
- **New: Graph → Loops.** The feedback loops drawn on your ecosystem maps (A to B to C and back to A), each drawn as a ring, with feedback links in red and learning links in green. Below them are the chains that are one link short of a loop, with the question to ask.
- **Rhizome tools in Assets.** A tray in the asset manager (left panel, **Rhizome tools**) holds a graph search with quick asks, your most connected assets, the loop count, asset checks (not sorted yet, linked to nothing), the ABCD balance, and the way to Rhizome's Report, Tips and Analyses. It only shows for people who can use Rhizome.
- **AI, one plugin (experimental).** A home for AI at your organisation, with people in charge:
  - **Check a prompt.** AI literacy checks in the browser. Personal data stops a prompt, risky uses need care, and there are tips for a better prompt and a safer copy to use.
  - **Prompt log.** Only the safer copies are kept.
  - **Review.** Human in the loop: flagged prompts wait for a person to clear them.
  - **Keys** and **Claude proxy** set out the plan. Nothing calls an AI yet.
  - AI Policy Studio, AI Use Register, Prompt Commons and Plain Words now live inside it.
- **Place: the empty street map, triaged.** Kestrel Bay is drawn out at sea, so the real street map there is open water: Place now says so and points to the drawn map. Dashi also sent no Referer to OpenStreetMap's tile servers, which ask for one; Place now sends the site's address. A refused tile gets its own note. Going live still needs Dashi's own tile host.

## 0.3.0-alpha (2026-11-22): UI tinkering and enhancements

Alpha 0.3 was a round of UI work in about 20 pull requests, merged into master together on 2026-11-22 with every test passing. Going live (the Actua and SJR checklist, Stripe billing) moves to 0.5; 0.4 is the learning release, built from this tag (`v0.3.0-alpha`) on a fresh `data-clients` seed. Newest first.

### Release clean-up

- Version 0.3.0-alpha in `package.json`, `src/version.js` and the README.
- Checked on a fresh client seed (`data-clients/` deleted, then `npm run clients`): the three client orgs seed without errors, and every plugin page opens for a Kestrel Bay admin without a script error. The one problem found, the public site's top nav running off the edge of the window, is fixed in alpha 0.4.
- TESTING.md says how to start again from a fresh seed.

### Plan designer touch-up (parallel branch)

- **A better tool panel.** Eight tools on the rail: Starts, Template, Cover, Content, Colour, Type, Page and Publish. Undo and redo sit in the panel's title bar (Ctrl+Z, Ctrl+Shift+Z), and only ever undo design, never a publish. P opens the preview.
- **Doc starters.** Set a whole document up in one click: Strategic plan, Plan on a page, Annual report, Funder brief, Community update or Board pack. Each sets the sections shown, the pages added, the template, the cover and its small heading. Words you typed and pages you added yourself are kept. Story pages start with your newest story cards.
- **Four more templates:** Magazine, Field guide, Minimal and Brief.
- **Five more covers:** Framed photo, Circle, Poster, Colour stripe and Photo mosaic. The Cover tool puts the Public Portal's nature photos one click away, and tones a photo: as it is, duotone in your colours, soft, or black and white.
- **The content-area editor.** The Content tool lists every part of the document in order. Drag or step to reorder, the eye shows or hides, and click to pick a page (on the canvas too). Add **Text** (page, two columns or a big quote), **Picture** (full page, with words, or two photos), **Data** (pick up to six measures, as big numbers or bars) and **Story** pages (one to three story cards, as cards or a feature). Copy or remove any page you added.
- **Story cards, a native Dashi type in the Asset manager.** A title, a subtitle, a short text, one or two pictures and tags, in four forms with a word guide: story chunk (~80 words), social post (~60), paragraph (~150) and blog post (~400). Write them in Assets (New → Story card) or straight from a story page. A card stays one copy: edit it in either place and it changes in both. Kestrel Bay has four to play with, and a draft Community update that uses them.
- **Preview.** The pages fill the window with the tools out of the way, a whole page or the full width at a time, stepped with the arrow keys. Download the PDF or publish from there.
- **Publish keeps the latest released version.** Publishing freezes the design and the plan together as a numbered version. The site page, the PDF download and every link show the latest one, so you can keep designing without visitors seeing half-done pages. The header says what's live and whether there are changes since; the Publish tool lists the versions. Plan docs published before this became version 1, unchanged. A site's plan link with `&print=1` opens the PDF download.
- Fixed: headings inside the document were picking up the app's small grey section headings in the designer.

### Plugin bar: a More menu when there are lots of plugins
- The plugin bar keeps to one row. Plugins that don't fit go into **More** at its end, a two-column menu with a count, and a link to Organisation → Plugins.
- The plugin you're in always stays on the bar. It is measured again whenever the window changes size, so it works at any width and with every plugin switched on.

### eLearning, stages 1 and 2: Teach and Learn (experimental, heading for alpha 0.4)

Two new plugins, switched off until an org turns them on (Kestrel Bay has them on). Plan: [Dashi eLearning: Teach, Learn and the cartridge](https://claude.ai/artifact/27jYLuSYagLRdMviVgo5Df).

- **The cartridge.** One unit of learning: a course, workshop, professional development block or open offering. Tracks of blocks on a timeline of course days, counted from day 0, so a run can move to new dates. Four phases: pre-start, in session, post-end and archive. Saved as Dashi's own JSON (`dashi.cartridge`), with import and export.
- **Teach, the editor.** A DAW turned towards a calendar:
  - track headers, a ruler of real dates with today marked, and the phases shaded;
  - blocks as coloured clips: drag to move (across tracks too), drag the right edge to stretch, arrow keys to nudge;
  - a floating block palette with 22 kinds of block (lessons, slideshow podcasts, live sessions, office hours, whiteboard sessions, quizzes, assignments, peer review, reflections, check-ins, feedback, comms);
  - a drawer for each block, a load meter of hours per week, a pace lane, and Fit, Term, Month, Week and Day zooms.
- **Checks built in.** Accessibility and Universal Design for Learning, live like a spell checker:
  - a missing transcript, captions or alt text stops publishing;
  - time limits without extensions, overloaded weeks and contrast are flagged;
  - ideas cover many ways in, teaching, social and reflective presence, feedback loops, kind dates (no deadlines in the first 48 hours or on Nova Scotia holidays) and reading level;
  - a UDL balance panel shows engagement, representation, action and expression.
- **Learn, the learner's space.**
  - My learning: up next, this week, your courses with a quiet progress line, and no leaderboards.
  - The player: the course week by week, blocks that open on their day or after others, slideshow podcasts playing inline with a transcript, self-check quizzes, reflections, check-ins and live session links that light up 10 minutes before.
  - Settings: text size, a more spacious font, no motion, captions.
  - My record: everything Learn keeps, in plain words, downloadable as xAPI statements (an account id, never an email).
- **Slideshow podcasts as blocks.** Blocks link to the Studio's shows by reference and never copy them. Learn uses the Studio's player (`src/podcasts/show/`) once it lands, and plays a sample deck until then.
- **Collab, mocked.** Whiteboard session blocks reserve a pretend board. `src/learning/collab.js` sets out the API the real whiteboard plugin must meet.
- **Kestrel's seed.**
  - Community Grantmaking 101: a 6-week cohort course, running now, with the first admin part-way through.
  - Welcome to the Board: a self-paced module.
  - Reading Vital Signs: a draft open course with things for the checks to find.
- **Help.** A new section, Teach and Learn, appears in Help and on both plugins' About tabs.

### Slideshow podcasts

- **A slideshow view in the studio.** Sessions with slides open in a small film editor: the slides as a filmstrip on the left, the slide as a big phone card in the middle, a design panel on the right, and snug audio tracks underneath with the slides as thumbnails. **Slideshow · Audio** in the header switches back to the full-size tracks. The panel under the tracks folds to its tabs to leave room.
- **Edit slides in place.** Click the words on the card to change the title, subtitle, text and lists. **B**, *I*, U, links and lists in the format bar. Add text, bullets, a picture or a data card (number, progress bar, quote, callout), up to about 300 words and two pictures a card.
- **Design.** Six layouts (title, point, story, data, quote, name). Card colours from the colour wheel or any colour; a picture from the photo library, designs made in the slide's colours, an upload or a web address, as a banner across the top or filling the card with a shade over it. Word and accent colours.
- **Transitions.** Each slide arrives with a cut, fade, slide, push, zoom or wipe, and a length; **Use on every slide** copies one to all. Press play and the stage becomes the screen. Reduced motion turns them into fades.
- **Checks as you go.** Contrast between words and card, pictures without a description, too many words, and slides with no notes (the notes are the transcript).
- **A Slideshow podcast template**, and *Send to the station* now takes the slides with the mix.
- **A player for episodes.** An episode with slides plays as a phone card in its tray, with a link back to the studio. The same player (`mountShow`) is ready for Learn and the station.
- **Ten trial shows for Kestrel Bay**, in a new series **Kestrel in a Minute**: nine of 30 to 45 seconds and a five-minute year in review, each with a voice (made with macOS `say`, espeak or flite when the computer has one) and a music bed made on the spot.
- The format is written up in `docs/SLIDESHOW.md`, with the plan for a clip manager, YouTube clips that pause the podcast, assets in slides, a downloadable supplement pack, and xAPI/cmi5 for Moodle.
- Tests: `test/slideshow.test.js`. Screenshots: `81-slideshow-studio.png`, `82-slideshow-story-slide.png`, `83-slideshow-episode-player.png`.

### Place, stage 1 (experimental): your work on a real map

A new plugin for **place-based development**. It ships switched off; Kestrel Bay has it on. Built on MapLibre GL JS (free and open source, BSD licence), kept in `vendor/maplibre` like the other libraries.

- **Places**: communities, neighbourhoods, sites, landmarks and regions, each with a point, an optional outline, and the place it sits inside.
- **Pins**: any actor, asset, story or document tied to a place, with an optional exact spot, a note, and the places it **serves**. Pins point at things by their Rhizome fact id, so Place never writes into another plugin's documents. Every copy of an actor (one per ecosystem map) moves together.
- **Layers** in the side nav: place outlines, links between actors (from the ecosystem maps, curved, dashed when speculative), who serves where, places, actors and assets.
- **Base maps**: OpenStreetMap's street map, the org's own **drawn map** (works offline), or none. The free OpenStreetMap tiles are fine for testing but not for real traffic, so go-live needs a tile host (see the plan).
- **Trays, not page jumps**: a place's tray shows what's here, who serves it from elsewhere and the places inside it; a pin's tray edits where it is and whom it serves. **Add place** and **Pin a thing here** work from the map.
- **Kestrel Bay, drawn**: a made-up bay out in the Atlantic (so it never sits on a real town), with a coast, two islands, a salt marsh, a river and four roads; 13 places and 67 pins for its actors, stories and documents.
- **Rhizome**: places become facts (a `place` type, "located at", "serves" and "part of"), only for people who can use Place. **Show on Place** from a Rhizome finding opens `place.html#show/<ids>` with those things ringed.
- **About tab and Help**: the quick reference, and three tutorials that are the same pages as Help → Place.
- The Content-Security-Policy now allows the street map's tile host for connections, and workers only from this address.
### PR 21: Rhizome, stage 3: the rack

- **Twin racks.** Build your own analyses by cabling modules together, like a modular synth. Rack A holds the controls and rack B the screens and engines, so you can turn a knob and watch the result side by side. Cables run across both.
- **A 1950s look.** Wood cheeks and brushed rails with screws. Ivory faceplates with bakelite knobs, nixie-tube counters and LEDs. Green or amber CRT screens with scanlines, a VU needle, toggle switches, and coloured patch cables that sag.
- **The modules:**
  - **Patchbay**: normalled jack pairs at the top.
  - **Facts** and **Measure**: the sources.
  - **Filter**: with a pass and a reject output, and percentile thresholds.
  - **Weigh**, and **Gate** (AND, OR, NOT).
  - **Say**: picks a tip, each or grouped.
  - **Scope** and **VU meter**: show what flows through.
  - **The engines**, in modern glass on purpose: the AI visualiser (stage 4), the Claude engine (stage 5) and an open slot.
- **Live.** Every screen, counter and meter shows what is flowing through it. A knob turned updates the whole rack.
- **Patches and rules are one thing.** **Open a rule…** puts any built-in rule in the rack as modules and cables, and gives the same findings. A straight chain becomes one of **your rules** with **Add to analyses**. It runs in Analyses beside the built-in ones, with **Open in the rack** to change it. Patches are public unless switched to private.
- The ribbon's three actions are now Analyses, Rack and About. There's a new Help page, **The rack**.
- **Output: your report pack.** A new Output tab lays out everything Rhizome found as one A4 document, ready to print or save as a PDF. It has:
  - a cover;
  - at a glance (counts, change since the baseline, findings by theme, three to start with);
  - findings and tips by theme, one block per rule, each with what it's about, why it was raised, the idea's source and links to read more;
  - the data behind it (central actors, calibration, ABCD balance, signals);
  - a reading list, and more tips on those themes;
  - how to read it, and an appendix of the rules that ran.

  Choose the title, where the findings come from, how many, and which sections. Only the paper prints, with page numbers. **Copy as text** gives a plain-text version for email.
- **Fix:** the rack's view file was renamed so it no longer clashes with `rack.js` on macOS, which saw them as one file and showed a blank Rhizome page. A test now catches file names that differ only by case.

### PR 20: Rhizome, the tip harvester, and getting ready for Place

- **A Tips tab.** It has four parts:
  - **Library**: the built-in tip pack, approved harvested tips and your own, by theme. The words filled in from what matched show shaded.
  - **Reading list**: sources on your themes, with links and each one's key idea.
  - **Your tips**: your organisation's own tips, each **public** by default or switched to private. A refresh never touches them.
  - **Review queue**: for the platform admin.
- **The tip harvester, a pipeline you can run again.** It works from a source registry: 22 trusted sources across 13 themes, each with its key ideas written in our own words. It runs discover, fetch, extract, score, dedupe and review. Nothing reaches the library until a reviewer approves it, and a rejected candidate never comes back.
  - `npm run tips:refresh` runs offline, distilling from the registry.
  - `-- --online` also fetches each page politely: it follows robots.txt, pauses five seconds between requests to one site, gives up after a timeout, caps the size, and caches 30 days. It names itself in its User-Agent.
  - `--page id=file` reads a page you saved yourself.
  - Online excerpts must be rewritten in your own words before they can be approved.
  - **Distil from the registry** runs an offline harvest from the browser.
  - The library lives on the server (`/api/tips`). Everyone sees approved public tips; only the platform admin sees the queue.
- **Read more** under each finding links to sources on its theme. The set-up's optional **context harvest** now runs: it keeps a reading list for your themes.
- **Ready for Place,** the geographic plugin being built alongside:
  - Things can carry a real-world location (`geo`), and a new **place** type joins the facts. People never get a location by default.
  - Other plugins plug their facts in through one adapter slot.
  - Findings know which of their things have a location, and show **Show on Place** for people who can open it.
  - A new theme, **Place-based development**, comes with a tip, a rule (things with no place yet) and a **Place-based view** analysis.
- **Fix:** Facts no longer shows a stray "null" under a short list.

### PR 19: Rhizome, stage 2 (experimental): rules engine, tip library, analyses, About and Help

- **A rules engine that works offline.** Each rule has four parts: **when** (conditions, which can compare against the org's own percentiles), **weigh** (a score from 0 to 1 for ranking; rules in the profile's themes count a little more, and links marked speculative count for what the profile says), **say** (a tip from the library, with names filled in) and **show** (on the map, or as a list). Rules are plain data, so the rack in stage 3 can draw and build them.
- **A tip library.** 22 short tips in our own words, filed under themes (network weaving, leverage points, the water of systems change, ABCD, SOAR, theory of change, collective impact, strategy hygiene, equity), each naming where its idea comes from.
- **Six canned analyses, 22 rules:** Network health, Power and leverage, Plan hygiene, Assets in use, From studio to plan, and Map meets plan.
- **Analyses tab.** Pick an analysis and its findings show at once, best first. Each finding has its tip, the things it's about (click through to Facts), **Why?** (the rule, each condition with the actual value, how the score was worked out, and the tip's source), **Show on map**, and **Dismiss** (it comes back only if what it rests on changes). Tick analyses into **My set** and **Run my set**. **Every rule** lists all of them, with **View as data**.
- **The set-up gains two steps:** pick tip packs and starter analyses (matched to the context profile), and a first run. Home opens with a **welcome report**: the best finding from each rule. The context harvest shows as optional, arriving with the tip harvester.
- **About tab.** A quick reference beside the work: what Rhizome does, the tabs, the words you'll see, the four parts of a rule, where the tips come from, and what happens to your data. Plus the tutorials.
- **Helper docs, one source.** Rhizome's five tutorials live in Help (help.html#rhizome) and show in the About tab too, from the same help library, so an admin's edits in Help reach both. The ribbon's three actions are Analyses, Facts and About.

### PR 18: Rhizome, stage 1 (experimental): the fact layer, measures and the switch-on set-up

Rhizome is a new, experimental plugin: a systems analysis toolbox that will grow, stage by stage, into a modular-synth-style rack of rules, tips and engines (see the Rhizome plan). Stage 1 is its foundation. It ships switched off; an org switches it on in Organisation → Plugins.

- **One instance per org, and a set-up run.** Switching Rhizome on starts a short set-up, shown as a checklist on its home page: switch on, a context profile (sector, focus, who you serve, your words, the themes that matter), read in your data (with a baseline to compare against later), and calibrate. Steps for stage 2 (tip packs, a context harvest, a first run) show as coming next. Any step can be run again, or the whole set-up from the top.
- **The fact layer.** Ecosystem maps (actors with their lens zone, links, groups), Assets (with ABCD types and tags), Strategy & Work (the plan tree, people on workplans, assets behind them), the Planning Studio (SOAR cards, context, results, the assembler's wires, the theory of change) and people, all as one set of entities and ties. Only plugins the person can use add facts. The Facts page lists every thing, with everything it's tied to, both ways.
- **Measures, calibrated to the org.** Links in and out, betweenness, single points of failure (actors whose loss splits their network), hubs, isolated actors, one-way flows (resources, information or power with nothing coming back), zone gaps, objectives with no work behind them, unstaffed and late work, assets nothing leans on, SOAR ideas never patched in, and untested theory of change links. Thresholds come from the org's own data (percentiles), so "few links" means few for that org.
- **Home shows the signals worth a look,** each with a count, why it matters and the first few things in it, plus change since the baseline (a snapshot a day).
- **Pilots.** Kestrel Bay is seeded with Rhizome switched on and set up, for design and building. Actua gets a ready-made profile (AI strategy, STEM and AI curriculum, speculative map links weighed at half) for when it's switched on.

### PR 17: roadmap Fit zoom, Ecosystem, a Podcasts home, and a slide track in the studio

- **Roadmap opens at "Fit".** A new zoom (the default) is worked out for the screen. With plans side by side, the road opens on all plans end to end and takes in the newest plan under way today, from a stretch before it began (the end of the plan before) to over a year past its end. For Kestrel Bay that runs from mid-2025 to mid-2032, with both finish lines in view. One plan picked: the whole plan, with a little either side. Year, Quarter and Month still work as before, and the ruler's labels thin out at wide zooms.
- **Ecosystem Mapper is now Ecosystem,** versioned as a plugin: 1.1.0, with a changelog in Platform admin. Stored copies with the old name take the new one, and a new Dashi release of a built-in plugin now brings its version and changelog with it.
- **Ecosystem: clicking a sticky opens the inspector.** If the side panel or its Inspector section is folded away, a click (not a drag) on a sticky opens them, with the sticky's details.
- **Plugin headers are just the title.** No sub-title line under any plugin's name; the icon and title are a little smaller and tighter.
- **Podcasts home.** Podcasts opens on a dashboard:
  - a hero for the latest episode, with Play;
  - the station's numbers;
  - every series as a card;
  - what's featured on the station;
  - what's just out, and what's coming up;
  - the studio's latest sessions.
  Panels are white with a soft grey outline and the plugin's colour as a bar on the left. Home is first in the side nav, and Episodes is still a click away.
- **The studio wears the plugin's colours.** Studio and Audio files use the plugin header, with its coloured icon. Session and template cards have soft grey outlines and a colour bar on the left. The editor has a colour rule along its top.
- **A slide track in the studio.** Along the audio tracks, a slide track runs a triggered slide show: each slide is a small card from its start to the next one's.
  - Click a slide to jump there and edit it. Drag one along to retime it.
  - Add a slide at the playhead with L, or Slide in the toolbar.
  - A small screen in the transport shows the slide that's showing now. The Slides tab has a bigger screen and the editor: title, words, kind (title, point, quote, name) and colour.
  - Long sessions open zoomed to fit.
- **Audio files open in the studio.** Every audio file has "Open in studio". The first time makes a session from it, with its slide show if it has one; after that it goes back to the same session. Files with a deck show a "45 slides" badge.
- **A sample slide show.** On `npm run clients`, podBeam gives the longest SJR mp3 in `media/podBeam/` a sample deck of lorem ipsum slides: 30 to 50 for a 45-minute show, about one a minute, the same every time. Open it from Audio files to see the slide track without making one first.
- The studio no longer shows a session's name twice in the breadcrumb.
- Tests: `test/pr17.test.js` covers the slides, a session from a file, the Podcasts home route, and the Ecosystem rename and version.
- Screenshots: `52-roadmap-fit-zoom.png`, `53-ecosystem-sticky-opens-inspector.png`, `54-podcasts-home.png`, `55-studio-slide-track.png`, `56-audio-files-open-in-studio.png`.

### PR 16: sunbursts that cope with hundreds of items, and a dial for picking

- **Big rings are gathered.** When one ring holds more than 24 items under one parent, they're sorted by name and gathered into groups of about a dozen ("A–B", "G–N", "T"…). Each group is a ring you can open. A thousand items are gathered twice. Kestrel Bay's 200 assets now open as seven types and readable A–Z groups, in place of 114 slivers. Groups take the colour of what's inside them, and their tooltip says how many items they hold.
- **The pick reads like a dial.** A picked item turns to three o'clock as before. Its full name now sits on a level tag there, wrapped onto up to three lines and reaching in over the inner ring if it needs room. A black pointer marks the spot, and small ▲ ▼ buttons (or the arrow keys) turn the dial to the item before or after it in the same ring. A short step turns quickly, and a long way round takes longer.
- **Fixed: picks landing on hidden items.** Rounding left items just outside the zoomed ring as hairline arcs that could still be hit, so a pick could turn to an item you couldn't see. Those arcs are now properly hidden. Zooming out to a ring that still holds the pick turns it back to three o'clock.
- Items that fill two rings (nothing inside them) use the room of both for their labels.
- **Breadcrumbs.** The chips in the sunburst trail and the Strategy details panel are tight rounded rectangles (3px corners). They're white with a soft grey outline and a bar of the ring's colour on the left, like the ribbon's active buttons. The current step gets a pale wash of its colour. The details panel is white with a soft grey outline and 4px corners.
- Tests: `test/pr16.test.js` covers grouping (small rings left alone, nothing lost, order kept, gathering twice) and the name wrapping.
- Screenshots: `49-assets-sunburst-grouped.png`, `50-assets-sunburst-dial.png`, `51-strategy-sunburst-dial.png`.

### PR 14: a cleaner Plan designer panel, and calmer active buttons

- The floating Design tools panel has a light title bar that matches the toolbars, in place of the dark one.
- The close (X) button is gone, so the panel can't be lost. The shutter button now works: it rolls the panel up to its title bar and back down again.
- The panel always shows when you open the Plan designer. A saved "hidden" state from the old X button is ignored, its position is kept inside the canvas, and it moves back into view when the window changes size.
- Corners are almost sharp (3–4px), outlines are a softer grey, and the shadows on the panel and the zoom box are much smaller.
- Active buttons in plugin ribbons, the panel's tool rail, and its picks (templates, covers, fonts, colours) show their colour as a bar on the left side with a soft grey outline, in place of an underline.
- Ribbon links to another page (like Plan designer) now light up when you're on that page.
- Screenshots: `47-plan-designer-panel-clean.png`, `48-plan-designer-panel-rolled-up.png`.

### PR 13: a full canvas for the Plan designer, and sunbursts that turn
- **Plan designer**: the pages fill the whole canvas, and the floating tool panel sits over them wherever you put it. A zoom control at the bottom left (−, %, +, Fit), or Ctrl/⌘ and the wheel, scales the pages while you scroll through them. The header hint is gone to give the canvas more room, and the canvas has the ecosystem board's dots behind the pages.
- **Sunbursts turn to the item you pick**: click an item in the outer ring and the chart turns, with easing, until it sits at three o'clock, its name level and centred in its ring. This works in Strategy & Work's whole-framework sunburst and in the Asset manager's.
- **The details panel follows clicks, not the pointer**: pointing at a ring shows its tooltip only; the panel changes when you click (the ring you zoom into, or the item you pick).

### PR 12: the Plan designer, laid out like the plugins
- **Side nav, ribbon and plugin header** like every other plugin, with Print or save as PDF in the header. The pages sit on a dotted canvas below.
- **A floating design panel over the canvas**, like a paint program's tool panel: drag it by its black title bar anywhere on the canvas, fold it down to its tool rail, or hide it (bring it back from the header). It remembers where you left it and which tool was open. The pages make room on whichever side the panel sits.
- **One tool at a time, on a rail**: Template, Cover, Colour, Type, Page and Share. The title bar says what's chosen now ("Cover · Split").
  - Cover: little drawings of each layout instead of word chips, plus the cover picture.
  - Colour: what's in use now at the top, then yours, then sets made for print, then the app themes (folded away), then your own colours.
  - Type: each typeface shown in itself, as a pick list, plus the size.
  - Page: background, sections as switches, and resetting the words.
  - Share: the web view, publishing and deleting.

### PR 11: ribbons that don't shift
- **Three ribbon actions per plugin, set at the plugin level**: the same three show on every page of a plugin, so the ribbon never changes width or order as you click around. The one for the page you're on is marked (tinted, with a line under it) instead of disappearing, which was what made the ribbon jump.
- Trimmed to three where there were four (Strategy & Work: Roadmap, Framework, Plan designer; Podcasts: New episode, Studio, Station; Public Portal: Pages, Look and feel, Social media) and filled up to three where there were two (Library adds Documents; Organisation adds Teams). Home has My work, People and Search.

### PR 10: sunbursts that keep their context
- **A coloured trail above every sunburst**: one chip per ring from the centre out to where you are, each in its ring's colour. Click a chip to go straight back to that level. The centre takes a pale wash of the ring you're inside and says what "back" goes to.
- **Leaves are picked in place**: clicking a task (or an asset) outlines it in black and shows it in the panel, and the rings around it stay in view, instead of the whole chart zooming into one item.
- **Depth you can see**: rings deeper in a tree keep a readable step lighter (objective, goal, workplan, task), because the wheel snapping now keeps the step it was given.
- **The Strategy & Work panel matches the chart**: its colour is the ring's own colour, it shows the level ("Level 3 · Goal inside …"), and its breadcrumb is the same coloured chips, each one clickable to go back up.
- Kestrel Bay: the five-year plan has its own objectives (no more names shared with the old plan), and its work is under way: some done, some in progress.

### PR 9: Home laid out like a plugin
- **A left side nav on Home**, folding by section like every plugin's: Home (overview, my work, people), Quick actions (map, task, upload, reading, episode), Your tasks, Recently changed, Plugins (six, then All plugins) and Tags. Each section stays short.
- **Home has the plugin header and the ribbon** (with My work, People and Search), at the same place and height as in every plugin. The quick-start buttons moved from the header into the side nav.

### PR 8: the systems-change palette, a blank theory of change, photos on Kestrel's assets
- **Systems-change palette** on the radial and water lenses (micro/meso/macro, spheres of systems change, water of systems change): green for macro / cultural, through yellow, to red for micro / internal, each with a solid and a lighter step (`SYSTEMS` in `src/ui/wheel.js`, `lens.palette` in the lens files). SOAR keeps its colours.
- **A blank theory of change again** in all three client orgs: on its next start, `npm run clients` empties the theory of change (saving a copy in backups) and keeps SOAR, Assemble and results. `CLIENT_RESET` can now empty collections inside a document (`clear`), not just reseed whole documents.
- **Photos on assets**: any asset can wear a library photo (`photoId`). Kestrel Bay's library items, actors and maps take one until 58% of its assets show a picture, counting the episodes' cover art.
- Fixed: downloading a file whose name has a non-ASCII character (like "2024–2027") failed with a server error. The header now carries an ASCII name plus the real one.

### PR 7: a third client org, Kestrel Bay, and the Social Media Integrator
- **Kestrel Bay Community Foundation** (`kestrel.<base>` on `npm run clients`): a made-up org built to test the edge of a client org's size. 36 people, three ecosystem maps, a custom plan with every plugin switched on, and a three-year plan finishing (2024–2027) that overlaps a new five-year plan (2026–2031). Library files are generated on first start.
- **A busy public portal**: a homepage that is a page (stats, a live dashboard, stories, the latest episode, the plan), 14 blog posts, Vital Signs as a second public site with two dashboards, government documents, and a members-only board site with 14 sets of minutes plus governance and finance papers. The podcast station (three series, 56 episodes, four featured) has its own page, not the homepage.
- **The Social Media Integrator** (experimental, under the Public Portal, `social.html`): make a post from an episode (with an audiogram), a blog post, a data card, a dashboard or just words; pick networks (Instagram, Facebook, TikTok, YouTube, LinkedIn, Bluesky, Mastodon); write a version per network; see each preview with length and media checks; schedule, push now, or copy. Queue, calendar, posted (with numbers), channels and insights views.
- **Pushing is mocked**: nothing leaves Dashi. A push writes a pretend `*.example` permalink and pretend numbers that grow over a week; scheduled posts go out when the page opens. Real connections (OAuth apps, review, rate limits) come later.
- The integrator only shows episodes to people who have the podcast plugin, so switching podcasts off for a role still hides them.

### PR 6: featured episodes, the colour wheel, matching thumbnails

- **Featured episodes**: Podcasts → Design has a managed list of up to seven episodes (three to seven read best), each with its own blurb, in the order you set. They lead the public station's home as "Featured episodes", above Featured shows. A Feature star on each published episode adds or removes it.
- **The colour wheel**: twelve vibrant hues (yellow round to mint) with white, bold colour and crisp black lines, in place of plain primaries. Ecosystem map zones pick their colours by a harmony rule (triadic for Micro/Meso/Macro and the spheres, analogous for the water of systems change, square for leverage points, the theory of system change and SOAR). Sunbursts land every colour on the wheel, with white gaps.
- **Map actors are white cards** with their category's colour across the top and a black edge; links are black. Map thumbnails follow.
- **Plugin colours, ABCD colours, objective colours and the stand-in thumbnails** all come from the wheel.
- **The Assets side panel shows the same picture as the tile you clicked**: a link's photo or drawn scene (with its web address on it), a note's page, a sticky. A picture that fails to load falls back to a drawn scene.

### PR 5: a photo library, and SJR's own audio files

- **A photo library**: 17 royalty-free photos from Unsplash (nature, community and abstract), resized for the web, with the photographer credited.
- **About half the Asset manager's stand-in thumbnails are photos now**, for variety; the rest keep the drawn scenes in their ABCD colour. The preview credits the photographer.
- **Pick a banner photo in every designer**: Public Portal → Look and feel and Podcasts → Station design have a photo row (All, Nature, Community, Abstract) under the drawn banners. The Plan designer's picture chooser has a Photo library tab.
- **podBeam, SJR's own audio files** (client test platform): put .mp3, .wav or .m4a files, or the zips the SJR site gives out, in `media/podBeam/` (git ignores it). `npm run clients` opens the zips, stores every audio file as an upload, lists it in Audio files (tagged #podBeam), and points the episode with the same original file name at it; the old link stays as `audio.linkedUrl`. Files already brought in are skipped, so running it again only picks up new ones.
- **Audio files shows which episode plays a file**, next to the sessions that use it.

### PR 4: audio files in the recording studio

- **Audio files** in Podcasts → Studio: every recording, import, jingle and music bed the station has, in one list to upload (several at once), play, rename, tag, search and delete, with where each came from and which sessions use it.
- **Every import and every take lands there by itself**, so a sound recorded for one session can be used in any other.
- **An Audio files tab in each session**: a lighter chooser to search, hear and add a file at the playhead, or upload more.
- **Studio audio in Assets**: the files show in the Asset manager as their own kind (tag them, file them in collections, find them in search), the same way episodes do.

### PR 3: toolbars that fit the page, a CMS in the Portal, your own homepage

- **The ribbon is a toolbar now.** "Works with" is gone from every plugin. Its right side has the actions people reach for most where they are: in Strategy & Work, Roadmap, Framework, Plan details and Plan designer; in Podcasts, New episode, Studio, Station and Design; in Assets, Asset map, Asset graph and Ecosystem map; and so on. The one for the page you're on drops out, and links to another plugin show only to people who can open it.
- **A CMS section in the Public Portal's side nav**: Pages, News articles, New page, New article and Sites. Pages, News and Sites each open a list (status, site, menu or date), with a New button. The "From other plugins" links are gone; the separate Sites, Pages and News sections are folded into the CMS.
- **Choose a site's homepage**: Dashi's home, the podcast station, or one of the site's pages (Public Portal → Sites → a site → Homepage). A station-only client like Social Justice Radio can open straight on its radio station; Home is then the station, and the menu has no second link to it.

### PR 2: one side nav everywhere

- **The Ecosystem Mapper uses the platform side nav**, like every other plugin: Tools, Layers, Inspector and Maps are its folding sections, and the tools are ordinary two-line rows with their shortcut keys. Its own tuck-away, resizing and left/right switch are gone; View ▾ has **Fold the side nav** (backslash key).
- **A folded side nav can always be opened again**: the open button is a clear button at the top, on desktop and on phones. Before, phones hid the button, so a nav folded elsewhere stayed folded.
- **Tooltips on the folded side nav**: point at an icon (or tab to it) and its name and second line show beside it, quickly. This covers the mapper too.
- **Phones**: the side nav sits above the page. Open, it's the full list; folded, one row of icons that scrolls sideways. The mapper does the same.
- **Mapper top bar**: the map type picker always shows its whole name (the title gives way first), and zoom always has its − and + buttons.
- **No more bar at the bottom of the board** when you click something: the inspector has it all, including Group and Delete for several things.
- **Double-click a sticky note to type on it**, like a whiteboard: the box covers the note (and grows when you're zoomed out), Enter keeps it, Shift+Enter is a new line, Escape puts it back. Double-click a link or group to name it in the inspector. The in-place editor also shows again for new notes (it was hidden behind the board).

### PR 1: the finish line, solid colour, one sunburst look

- **The roadmap's finish line is the tallest signpost**: a white board tipped with checkers, up at the Today label's level above the road, so it no longer lands on a traffic light. The road has a clear band across the top for the two of them; the finish pole stands behind the lights.
- **Solid colour again** on the ecosystem map's zones (micro, meso, macro and every other lens), the map thumbnails and the SOAR board, with white gaps between zones like the gaps between a sunburst's rings. Zone labels are white.
- **One sunburst look**, taken from the Assets sunburst: every sunburst brings its colours into the same mid-tone band (no neon, no near-black, no pale wash), and the mapper's rings follow it.

## 0.2.0-alpha (2026-11-21): plugins that own their data, screens and designer

From 0.2 on, each alpha point version (0.2, 0.3…) is one major platform feature, and its sub-versions (0.2.1, 0.2.2…) are bug hunts and polish from live testing. 0.2 landed over several pull requests, newest first below.

### Last touches before 0.2 is done

- **One left panel for Strategy & Work**, the same on Strategy & Work, the Planning Studio and the Plan designer, laid out like the mapper's tool panel: **Tools** (Overview, Framework, Strategic data, Workplan completion, Roadmap, Plan designer), then **Planning Studio** with a plan picker and that plan's tools (Plan home, SOAR board, Assemble, Theory of change, Results). The studio's tabs are gone, since the panel has them.
- **Every plugin's side nav folds by section**, like the mapper's, and remembers it. Rows are slimmer and all the same height, every item has a second line, icons take the plugin's colour, and the open item is the white card from the Public Portal.
- **The theory of change is a layer of the plan.** A new theory always makes goals and objectives: anything that doesn't lead into the plan yet goes under a holder objective for its layer (with a goal and workplan as needed), and sending again finds the same holders. Each draft knows its layer, and Strategy & Work's panel has **Layers** to show or hide each one in the outline and the framework sunburst.
- **Assemble, rethought after Max/MSP and Scratch**: colour-coded lanes (Ideas, Workplans, Goals, Objectives, Plan); white blocks with their colour as the border; click a block's top to light up everything that feeds it and everything it feeds, with the patch cords flowing and the path spelled out above the canvas; **loose ends** pulse and a button steps through them; **Tidy** lines each lane up to cross the fewest wires; **Notes** for comments on the canvas; drafts from the theory show striped; and **Layers** in the panel hide the ideas, the plan, each theory layer or the notes.
- **The SOAR board matches**: white cards with their quadrant's colour as the border, on white quadrants each edged with a thick stripe of its colour.
- **White with a bold stripe, across the UI**: the ecosystem map's micro, meso and macro zones (and every lens, and the map thumbnails) are near-white, each with a thick stripe of primary colour where the system changes. The sunbursts stay solid colour.
- **Strategy & Work opens on the road so far and work done**, with the whole-framework sunburst as the next row. The sunburst's details panel keeps one size and follows the item you point at calmly (no flicker between arcs), and the last ring always reaches the outer edge: clicking a task takes it into the whole ring. The mission and vision row is gone from the overview and from Framework and plans, which no longer says "Planning Studio" anywhere.
- **The mapper's toolbar** shows the map's name as a plain title (rename it in Share), and no longer has Works with. Its panel sections are plain titles too: no icons, no grips, no dragging.
- **Section titles fold** in every side nav: click the title, not just the chevron.
- **The asset map's Arrange view shows connections at the top level**: the assets each wedge leads with are chosen by their links, so lines run between wedges (solid for links made in Assets, dashed for relationships drawn on the ecosystem maps), over the wedges and behind the hub.
- **Plan home's Planning team** is one tidy row per person: avatar, name over title, role, remove.
- Actua's plan documents reset with its plan (mark `pr11`).

### The asset graph, experimental (PR 7)

- **Asset Graph**, a new sub-plugin of Assets (on by default, marked experimental): everything the org knows about its assets, people, map actors, tags, collections and strategy, as one web of linked facts (`src/platform/graph.js`). It uses the vocabularies the web already knows (schema.org, FOAF, SKOS, PROV, Dublin Core) plus ABCD's six types and Dashi's own terms for what they don't cover. Weak links (works here, on a map) are kept but don't count for paths and rankings.
- **Graph search**: type a name and its network unfolds from the middle, ring by ring, with the outer ring's names pointing outwards like spokes. Ask "CIFAR to Apple" for the shortest way between two things, with each link named. Chips for **Most connected** (PageRank), **Who bridges groups** (betweenness), **Clusters** (label propagation) and **On their own** (unlinked things and groups apart). Click any dot to unfold from it; drag, zoom and fit.
- **Insights**: the facts, things and clusters, the most connected, the bridges, each cluster, what's on its own, and the ABCD balance, each linking back to the graph (`src/platform/graphAlgo.js`).
- **Ontology manager**: switch vocabularies on or off (Dashi's words take over), pick the class each ABCD type becomes, choose what goes in (people, tags, collections, strategy), and see how one asset reads in Turtle as you change it. Saved in the `graph` document, which only this plugin owns.
- **Exports**: Turtle, JSON-LD and N-Triples, with Dashi's things named under the org's address. Restricted assets always stay out, and no one's email or phone ever goes in.
- **Read-only API keys** (admins): make a key in Export and API (shown once; only its hash is kept), and another tool reads `GET /api/graph/export?format=turtle|jsonld|ntriples` with `Authorization: Bearer dk_…`. Revoke a key at any time; each shows when it was last used. New `api_keys` table.

### Planning that starts from the plan, sunbursts and one layout for every plugin (PR 9 and 10)

**Strategic planning, Actua first**

- **Actua starts fresh on each new PR** while we test creating plans: its Strategy & Work and Planning Studio go back to the seeded versions once per release mark (`CLIENT_RESET`), with a backup of what was there first in the data folder’s `backups/`.
- **The Planning Studio is filled in from the plan**: Actua's SOAR board, Assemble canvas (the assembled plan, with SOAR cards wired into the goals and objectives they feed) and Results are seeded from its strategy. The theory of change starts blank, like an organisation that has a plan but no theory yet.
- **Theory layers.** The theory of change has a layers strip: **From the plan** (what the plan already says, brought in with one click), **New thinking**, and any layers you name. Show or hide each one, and pick where new boxes go. An empty theory now says when the plan is already in place and offers to bring it in.
- **Send to plan, as drafts.** A tray previews what the theory would make: lasting changes become objectives, early changes goals, what you do workplans, what it produces tasks (Planned), each under what it leads to; the change you seek fills an empty vision. Assumptions and signposts go in the notes. Sending again updates the same drafts.
- **Drafts in Strategy & Work**: marked in the outline, with **Accept**, **Discard** and **Accept all** above the item. Reports and the roadmap leave drafts out until they're accepted.
- **Results, reworked**: grouped by objective, with what each comes from (plan, objective, goal, workplan or a single task), baseline to target, how often and whether it uses live data. Edit one in a tray.

**The roadmap and two sunbursts**

- **The roadmap is shorter and duskier**, with less sky and grass. Strategic objectives get **green signposts** (O1, O2…, like freeway signs), goals keep their white signs, and workplans stay traffic lights.
- **The asset map opens as a zoomable sunburst** (all assets, then the ABCD types, then collections, then assets), sized by count or by links. Click to zoom, the centre to step out, an asset to open it. **Arrange** keeps the wedge map from PR 4.
- **The Strategy & Work overview has the whole framework as a sunburst**, from plans to tasks, coloured by objective, with each workplan's traffic light as its outline and drafts striped. Click a task to see it in a tray.
- **Sunburst touch-ups**: labels are cut to fit their ring, with a floating tooltip for the whole name; every ring is equally bold (no paler veil as you dig in, and labels switch to white on strong colours); opening an asset keeps the sunburst where it is, with an **Arrange … by hand** button when you're inside one type.
- **Arrange** uses the sunburst's bold colours, and opening a wedge bursts it outward before its assets pop in one after another (and the same back to all six).
- **The framework sunburst has a details panel** where the legend was: what's in the middle, or whatever you point at, with its task progress, traffic light and path; click a task to keep it there, and open it from the panel.
- D3 v7.9.0 is vendored in `vendor/d3/` and loads only when a sunburst is shown; `src/ui/Sunburst.js` is shared.

**One layout for every plugin**

- **The mapper's panel sits beside the board**, outside the canvas, where every other plugin has its sidebar, so switching plugins no longer shifts the screen.
- **The mapper's top bar is styled like the page ribbon**, with the same hover colours and a **Works with** section. **Share** replaces File, Connect and People.
- **The ribbon no longer has a help button** (help is the **?** in the top bar), and in pages whose column pads itself, like the Public Portal, it now runs edge to edge at the top, at the same height and place as everywhere else.
- Help: a new section, **New in 0.2: planning and maps**, with screenshots.

### A steadier screen (PR 8)

- **The sidebar doesn't move under you.** Every item is the same height, with or without a line of explanation; the label and that line each stay on one line (the full text shows on hover); the open item is no longer bolder, so words don't re-wrap when you click.
- **The sidebar keeps its place.** Clicking far down a long list (a tag in Assets, say) opens the next page with the sidebar where it was. Redraws used to lose the place too: the old code set the scroll before the new sidebar was on the page.
- **The plugin bar shows every plugin's full name**, and switching never changes the bar's size.
- **A ribbon at the top of every plugin page**, like the mapper's top bar: the trail on the left, and on the right the plugins this one works with (only those you can open) and its help. It's there on a plugin's home page too, so pages no longer jump up and down as you move between them. Pages can add their own tools to it (`setRibbon`).
- **The top bar is quieter**: search, help and your profile. Dark mode and its switch are paused (everything is light for now). The server-call light is a bare green or red light beside the logo, for the platform admin only; click it for the recent calls. The "confirm your email" ribbon is paused until Dashi goes live.
- **The mapper's panel**: tools are a list, the same kind of row as the layers below, with their shortcut key. Drag a section by its grip to reorder the panel, and drag the panel's edge to resize it. Both are remembered.
- **Fixed**: text marked to sit on its own line (a workplan's path in Workplan completion, and about 25 other places) was floating over the rows below, because the Planning Studio's canvas blocks shared its class name.

### Help tutorials and the 0.2.0-alpha release (PR 6)

- **New in alpha 0.2**, a new Help section at the top: step-by-step guides with screenshots for plugin access, your own colours, live edit, the Podcast Studio, the asset map and the form designer, plus where things moved. It reaches servers whose help was already edited, too.
- Help pages can show screenshots with `[[shot:<id>]]` (files in `media/help/`, captions in `HELP_SHOTS`), and the help editor has an **Insert a screenshot** menu.
- Known limits now mention the studio's WAV-only export.
- The version is now **0.2.0-alpha**. Fixes and polish from testing will be 0.2.1-alpha, 0.2.2-alpha and so on.

### Asset map and form designer (PR 4)

**The asset map, calmer and hands-on** (Assets → Map):

- **Click a wedge to drill in.** Each of the six ABCD types opens on its own, its assets laid out in tidy rows with their links drawn as soft curves. "All six" goes back.
- **Less crowded.** The overview shows each wedge's name, count and its three most-linked assets, then "+ N more". No more clusters of dots.
- **A clear way to add.** Every wedge has a + button, and the focused view has "Add …", for the name, what they bring and an optional link.
- **Grab and link, like a mini mapper.** Drag from an asset's ring to another asset to link them (drag again to unlink). Drag an asset onto another type's chip, or into another wedge, to re-sort it. Positions are remembered.

**Feedback forms, designed on the form itself** (Public Portal → Feedback forms → Design the form):

- **WYSIWYG**: the designer shows the form exactly as visitors see it, in the site's own colours. Click any words (title, intro, questions, hints, the button) to change them.
- **Add questions** from the palette: click to add after the selected one, or drag into place. Drag the grip to rearrange; duplicate or remove from each question's tools.
- **New kinds of answer**: 0 to 10 scale with words at each end, pick several, and headings between questions, alongside stars, yes or no, pick one, and short or long words.
- **Required questions** ("Needs an answer") and optional hints.
- **Three layouts**: a card, plain on the page, or one question at a time with a progress bar.
- **Try it** fills the form as a visitor would, without sending anything. The answers view adds bars for scales and "pick several".
- Built as a dedicated, bespoke engine (`src/site/feedbackForm.js`) rather than a third-party form service, so answers stay anonymous and in Dashi. The public site and the designer render the very same form.

### Podcast Studio (PR 5)

A multitrack editor inside Podcasts (Podcasts → Studio), for making an episode from start to finish in the browser.

- **Sessions from templates**: Interview, Solo show, Panel, Radio hour or Blank, each with voice, music and effects tracks. Sessions are kept in the podcasts document (`projects`), never public.
- **Record** on the selected track from the microphone, hearing the rest of the session as you go, with a live level meter. Takes are saved as WAV, like episode audio.
- **Import** .mp3 and .wav files (button, or drop them on a track). Bring in a station episode's audio for trailers and "previously on…" clips.
- **Arrange and edit**: drag clips between tracks with snapping, trim either edge, split at the playhead (S) or by double-clicking, duplicate, and delete. Drag fade handles or use Quick fades. Set clip volume in dB.
- **Take out a stretch of time** across every track and close the gap (drag across the ruler, then Delete). Insert silence at the playhead.
- **The toolbox**: Normalise, Tighten pauses (shortens every pause longer than half a second and keeps all tracks in step), and Trim the quiet ends.
- **Mixing**: mute, solo, volume and pan per track. Music tracks duck under voices automatically. A gentle limiter keeps the mix from clipping.
- **Chapters** from markers (M), named and moved in the Chapters tab.
- **Sound pads**: a sound board of jingles, stings and beds. Tap to play (keys 1 to 9), or insert at the playhead.
- **Undo and redo** for every edit, plus keyboard shortcuts for the rest (listed in the Shortcuts tab).
- **Out**: download the mix as WAV, or **send it to the station** as a draft episode with its chapters (or update the episode it became). WAV only for now; MP3 needs an encoder we haven't added yet.
- The server's permissions policy now lets Dashi's own pages use the microphone (`microphone=(self)`). Camera, location and payment stay off.

### Palette builder, the station's own colours, live edit (PR 3)

- **Palette builder** in Public Portal → Look and feel → Colours and shape. Start from any palette, then adjust any colour (main, second, accent, dark, page, text) with a colour picker, hex code, shade strip and hue, strength and lightness sliders. The preview follows while a slider moves. Each colour's text stays readable on its own, the builder shows the contrast ratio (AA/AAA), and "fix the text colours" repairs unreadable pairs. An adjusted palette remembers where it started ("Emerald, adjusted", with "Back to Emerald").
- **Brand palettes**: save an adjusted palette by name (`org.palettes`) and pick it again on any site or on the podcast station.
- **The podcast station's own colours**, in Podcasts → Public station: "Same as the site" or a palette of its own (`station.look.theme`), kept inside Podcasts. Station, series and episode pages wear it; the shape still follows the site.
- **Live edit on public pages**: signed-in staff who can write pages get an "Edit this page" switch in the site's staff bar. The title and each block (paragraph, heading, list, quote, embed) are edited where they stand; drag or use the arrows to move a block, + to add one, and the bin to remove it. Saves as you go. "Edit on the page" in the Portal page editor opens it straight away.
- The block editor (`src/designer/BlockEditor.js`) and palette builder (`src/ui/PaletteBuilder.js`) are shared engines; each plugin makes its own instance and saves to its own document.

### Plugin access, enforced everywhere (PR 1)

- **The server now enforces plugin access.** Every document belongs to a plugin (Podcasts owns `podcasts`, Strategy & Work owns `strategy` and `plandocs`, and so on). Someone who can't use a plugin gets only what a visitor to the public site would see of its documents, and can't save them. Before, this was only hidden in the menus.
- **One rule, in order:** the platform, the org's plan, the org's switch, the parent plugin, the person's role, then the person themselves. The same code runs on the server and in the browser (`src/platform/access.js`).
- **Switch a plugin off (or on) for one person**, whatever their role: Organisation → Plugins, open a plugin, "For one person".
- **Sub-plugins.** A plugin can live inside a parent and only works when the parent does. Planning Studio is now inside Strategy & Work; Organisation → Plugins shows the tree.
- **No more links into closed plugins.** Every link to another plugin goes through one check, and a menu item or link to a plugin you can't use is simply not drawn (in SJR, Public Portal no longer offers Dashboards, Feedback forms or the Plan designer when those plugins are off). A test fails the build if a page hard-codes another plugin's address. Opening a closed plugin directly says why, kindly: switched off for the organisation, for your role, or for you.

### One place for each major interaction (PR 2)

- **Planning Studio is inside Strategy & Work.** The Studio's pages carry the Strategy & Work header, colour and side list (Overview, Framework, Roadmap, Plan designer), and Strategy & Work lists every plan's Studio a click away. Nothing moved in your data.
- **The Data Workbench is inside the Public Portal.** The Portal's side list has every data tool (Dashboards, Program data, Data stories, Impact calculator, Data postcards, Feedback forms, Funder reports), and the Workbench's pages show the Portal's header and its Overview and Look and feel. The **Podcast publishing** and **Publishing** mini-tools are gone: Podcasts publishes episodes itself, and each site chooses what it shows in the Portal. The Workbench's link to the roadmap only shows for people who have Strategy & Work.
- **The Library is inside Assets** (the Asset manager is now just **Assets**). Assets lists the Library's documents, bibliographies and tags; the Library's pages show Assets' header and a way back to all assets and the asset map.
- Dashboard tiles carry their sub-plugins as chips, the header shows only top-level plugins, breadcrumbs start at the parent, and the platform admin's plugin manager says which plugin each lives inside and which documents it owns.

### Domain

- **Change your Dashi address** (Organisation → Domain, and Platform admin): the field checks as you type whether the address is free and well formed (one word, letters and numbers, a dash between words, not case sensitive, unique across every org). The old address sends people on to the new one for 30 days. Your Dashi address keeps working as a mirror of your own domain.
- Fixed: Domain showed "falsefalse" on plans without custom domains.

### Light and dark

- A light/dark switch in the header, remembered per person in each browser. Until you choose, Dashi follows your device. Public sites keep their own look.

## Unreleased (alpha.10 fixes, podcasts with the episode first, and the Planning Studio)

### Planning Studio: one plan level, an easier way in, and a theory of change

- **Plans no longer sit inside plans.** The framework is the root (one per organisation) and plans sit side by side under it, each holding objectives. In the example, the 2026–2030 framework holds a Year 1 plan (running now) and a Year 2 plan (up next) as siblings; plans can overlap, as an old plan winds down while a new one starts. Any older plan inside a plan folds the same way when it opens: its objectives move up, its milestones and notes join the plan around it, and the dashboards, plan documents and Studio work that pointed at it follow along.
- **The side list stays in the Studio.** Every plan is listed, and under the open plan sit its tools in the order a planning season runs: SOAR board, Assemble, Theory of change, Results. A plan opens where you last left it ("Pick up in Assemble"). Strategy & Work and the Plan designer sit apart at the bottom under "Elsewhere in Dashi", so it's clear they open another plugin.
- Plan cards and the side list say where each plan sits in time (Running now, Up next, Finished), and a card names any plan running alongside it. The roadmap and dashboard roads can show "All plans, end to end", and the example's board scorecard road spans the whole framework.
- On the front page each plan card has a row of its tools and a "Continue" button back to where you were. The SOAR board has Board, Strengths, Opportunities and Aspirations views in one switch.
- **Theory of change**, a new planning tool. The plan reads left to right in five columns: what we do, what it produces, early changes, lasting changes, and the change we seek. "Lay it out from the plan" puts the workplans, goals, objectives and the framework's vision in place, linked the way the plan nests them. Pick a box to say where it leads, and for each "so that":
  - the assumption behind it
  - how sure you are (untested, some evidence, tested)
  - the evidence, from anything the asset chooser finds
  - a signpost: the plan measure you'll watch, and what would make you change course

  A readiness strip counts how many links have each of these. "Read as pathways" writes one pathway per lasting change, ready to copy into a plan document, a proposal or a board pack.

### Podcasts: the episode first

- **Episodes are home.** Podcasts opens on every episode: what's coming up and drafts, then what's out, narrowed by series, state or a word. Your station sits alongside at the top, with ways to its details and its public page.
- **Add an episode from anywhere**: the button on every page, or drop an .mp3 or .wav on the "Add an episode" card. It opens a tray from the side in four steps: the audio; what it is (series, season, title, summary, art, tags); who is in it; and when it goes out (publish now, schedule, or save as a draft). Episode notes, chapters, the transcript, the type and links into Dashi wait under "More details". You can start a new series right from the form.
- **Choosing who is in an episode**: the people so far as chips, the series' hosts marked and ready to add with one click, and a box that finds anyone on staff as you type (arrow keys and Enter work). People heard most on the series come first. Type a name that isn't on staff to add them as a guest; guests are named on the episode's public page too.
- **No more jumps.** An episode, its edit form and a series' settings all open in trays over the page you're on, and closing one puts you back where you were. Links from search, the dashboard and the palette open the right tray.
- **Series, not shows.** A podcast's collections are called series, so "your show was great last night" never means two things. The sidebar has Episodes, Station and Public station, then your series. "Show notes" are now "Episode notes" in the studio.
- **Station** holds the station's name, art and line-up of series (star to feature, arrows to reorder), beside a glimpse of the public station.
- On a phone, Podcasts' side list sits above the page, and side trays across the app use the whole width.

### Fixes from alpha.10

- **Links on Look and feel no longer stall.** Each site preview on the page held its own live-update connection to the server open, and browsers allow only six at a time, so following a link had to wait for one to free up. Previews now get their updates from the page around them, and pages let go of their connection when you leave.
- **Breadcrumbs line up** with the page on Podcasts (show settings, Public station), Organisation and everywhere else, instead of sitting in the corner.
- **Seasons in show settings** are a shelf of cards: each season's number, name and blurb (typed in place), its episodes' art, how many are out and when it ran, and a link to its episodes. The newest is marked current, and a dashed card starts the next season.
- **Public station designer**: the player and cover art choices are little pictures of each style, and the preview shows the player, so a change is easy to see.

## 0.1.0-alpha.10 (plugins by role, a podcast station you can design, site templates with masthead banners, and a funder report designer)

### Plugins by role

- **Organisation → Plugins** is a grid: every plugin down the side, every role across the top. Untick a box and that role stops seeing that plugin in their bar, so leaders can have a different set of tools from staff, the board or guests. Core plugins stay on for everyone.
- Two quick presets: "Same tools for everyone" and "Reading tools for the board and guests".
- Someone who follows a link to a plugin their role doesn't have gets a friendly page saying so, with a way back. (What a person can change is still decided by their role on the server.)

### Podcasts

- **Public station** has its own page in the sidebar, with the station on the right as a laptop or a phone, following every change without reloading. Pick its site, its masthead banner (the site's own, one of eight, your own picture, or none) and height, the top of the page, how the archive is laid out, the player, the art, and which shows lead and in what order.
- The overview shows a small picture of the public station and a "Design the station" button, in place of the old look settings at the bottom of the page.
- A show's episodes: the current season is open and marked, and past seasons fold away under "Past seasons".
- On the public station: the name sits over a wide banner with the latest episode lifted over its edge, and the archive is a row of shows, then season tabs, then the episodes. It can also be by month or a cover grid, and the search looks across everything.

### Public sites

- **Five templates**: Harbour (a full-width banner), Commons (split), Journal (a centred nameplate), Field (a warm paper with a rounded banner card) and Signal (a deep colour band).
- **Masthead banners** across the top of every site, drawn in your colours (ripples, hills at dawn, canopy, river, contours, confluence, tide, prairie), or your own picture with a focus slider, in three heights. Inner pages wear a slim strip of it.
- New type choices (including a grotesk and a rounded face) and three headers: light, solid, or see-through over the banner.
- The top-left "Our sites" menu lists each site with what it shows, and marks the one you're on.

### Public Portal

- **Look and feel** is a designer: templates shown as real renders of your own site, the banner, type and header for each site, and the colours and shapes shared by all of them, with the live site on the right as a laptop or a phone.
- **Every preview has a Desktop / Phone switch**, remembered across the app. The phone frame is redrawn: the page is laid out at a real phone width, sits centred, and nothing pokes out past the frame's corners.

### Data Workbench

- **Funder reports** work like the plan designer: the report as the funder will get it (a cover page, then the report) fills the canvas, and the panel on the right has two tabs. **Write** edits it section by section: rename, move, hide (the words are kept) or delete a section, or edit it all as Markdown. **Design** picks a template (Modern, Bold or Editorial), colours, type and the cover page. Print and PDF use the designed pages.
- **Board dashboard** template, beside Strategy scorecard: a short welcome, the headline numbers, how they moved together, the goal lights, what's coming up, the road, and "What we ask of the board". It goes on the board portal when there is one.

### Everywhere

- A **breadcrumb trail** at the top of every plugin page (Podcasts / STEM Voices / Settings), hidden on a plugin's own home where the big header already says it.
- New Library icon (three books on a shelf, one in the plugin's colour) and a colour dot on the Public Portal icon.
- **One look for every app screen**, set down in `.interface-design/system.md` and `interface.css`: warm paper for the page, white sheets for the work, ink for text, and each plugin's colour used only where it means something. The plugin bar is quiet, sidebars sit on the page, and cards, tables, fields and buttons share one set of edges, corners and states.
- **Keyboard friendly**: a "Skip to content" link, and a clear ring around whatever has focus, everywhere.

## 0.1.0-alpha.9 (a rethought Organisation page, the look of your sites in the Public Portal, and two new roles)

### Organisation

- **People** is a directory: find someone by name, title or email, filter by role or team, and click a person to change their details, role and teams in a side drawer. Links to a person (from search, say) open their drawer.
- **Teams** has its own page: a card for each team with its people and leads, and a drawer to rename it, pick its colour, and add or take out people.
- **Plan** looks like the pricing page and the control centre: your plan up top, a tile for each thing you use (with how full it is), the plugins and features you have, and the other plans as cards, each with "Ask to move".
- Two new roles: **Board director** and **Guest** (for advisors, funders and partners). Both read everything and change nothing, like Viewer, and the server enforces it.
- The list of other organisations on the platform is gone from here: that is the platform admin's business. Public sites and their look moved to the Public Portal.

### Public Portal

- **Look and feel** (in the sidebar, under Overview): the colour palette and shapes every site and portal uses, with a sample, and each site's hero and type at a glance.
- **Add property** on the overview's web properties panel: pick a site, page, news article, dashboard, feedback form, data story, calculator, plan or the station, and which site it goes on.
- Remove a site from its own page.

### Elsewhere

- **Platform admin**: an organisation's own limits open in a side drawer, showing each of the plan's values beside it, instead of a long list unfolding inside the table. The left menu keeps its scroll position when you click a section, and the page stays put when you switch something on or off.
- **Mapper**: zoom out, zoom level (click for 100%) and zoom in on the toolbar, beside Fit, for anyone without pinch or a scroll wheel.
- **Library**: the left panel no longer has a doubled edge.

## 0.1.0-alpha.8 (the platform control centre: data, email, payments, security and legal in one place)

### Control centre (Platform admin)

- **Health**: version, uptime, memory, disk, database size, sign-ins, backups, off-site copies and the last day's errors, with the recent error list.
- **Data**: storage per organisation, a full export of any organisation, daily snapshots, and whether Litestream is copying the database off-site, with the restore steps.
- **Email**: whether mail can be sent, a test message, the sending domain's SPF (or Postmark's Return-Path), DKIM and DMARC read live from DNS with the exact record to add, and editable invitation, reset, verification and failed-payment emails.
- **Payments**: Stripe by its secret key in Fly secrets (never shown), prices that include HST, Stripe Tax or one fixed rate, the business number on receipts, a trial, creating the prices in Stripe, a setup check, and every organisation's billing with free accounts.
- **Security**: two-step sign-in, required for platform admins on a live server; every signed-in session, signing any out; resetting someone's two-step; the security audit.
- **Activity**: every change made in the platform admin, kept a year.
- **Legal**: terms, privacy policy, accessibility statement, data processing agreement and a new security page, written to Canadian practice (PIPEDA, CASL, AODA) for a lawyer to review; each change is a new version, and people are asked to accept new terms.
- **Maintenance banner** on every page, set from Health.

### For everyone

- Two-step sign-in with an authenticator app, from your own account.
- Email addresses are confirmed with a link; organisations' admins can pay by card, monthly or yearly, and manage the card and receipts in Stripe's billing portal.
- Signing up asks you to accept the terms and privacy policy; the public site has the legal pages in its footer, and prices say they include HST.

### Running it

- The Docker image includes Litestream, which copies the database off-site within a second when `BUCKET_NAME` is set, and restores it on a new volume.
- `/.well-known/security.txt` names the security contact and the disclosure policy, with an expiry a year ahead.
- Dependabot watches the Docker base image.
- DEPLOY.md links three step-by-step guides: deploying on Fly.io; data, email and payments; security and uptime.

## 0.1.0-alpha.7 (polish: Public Portal site pages, a rethought Workbench, even plugin headers)

### Public Portal

- **Every site has its own page** in the portal: the real front page in a live, scaled preview (desktop or phone), its settings (who can see it, address, a one-line description), everything on it grouped by kind with live or in-design chips, and buttons to add a page, article, dashboard, feedback form or story.
- The web properties map now opens a site's page in the portal, instead of sending unlisted sites to Organisation settings.
- **Your sites, as visitors see them** is now a grid of cards with a live preview of each front page, replacing the hand-drawn thumbnails that broke.
- The sidebar lists every site (and the members-only ones apart), with **New site**.
- Site look (hero and type) sits under the preview, so you see the change at once.

### Data Workbench

- **Dashboards** opens on three ways to start (from an objective or goal, a strategy scorecard, or blank), then groups dashboards by who they are for: on public sites, for the board and members, and staff only. Each card shows a small picture of its layout, and can be copied.
- **Strategy scorecard** template for any org: the road, up to four headline numbers, the goal lights of the plan running today, what is coming up and the tasks.
- **Publishing** lists everything that can go on a site (dashboards, data stories, impact calculators, feedback forms) with a site picker and a Showing switch, filters for showing and not showing, and a count per site that opens the site in the Public Portal.
- **Podcast publishing** has a drag-and-drop upload card, numbers at a glance, and episode lists with cover art and dates.

### Look and feel

- Every plugin header sits the same way; the Asset manager's icon no longer hangs over the panel edge, the Organisation header has room to breathe, and plugin tabs (Critical Media) are spaced.
- Public site footers use a deep tint of the org's colour instead of black.
- Headline numbers keep their unit on one line.

## 0.1.0-alpha.6 (Public Portal, a board portal, a slicker roadmap, feedback forms and funder reports)

### Public Portal (was Web views)

- **One entry point** for everything the org shows the world: sites, dashboards, the strategic plan, the podcast station, data stories, calculators, pages, news, feedback forms and Media smart. Members-only sites (the board portal) sit in their own section.
- **What's live, at a glance**: a clickable diagram of every site and what is on it. Solid green pills are live, dashed amber pills are in design, and each pill opens where that piece is made.
- **A look per site**: pick a hero (colour band, soft wash or plain) and type (sans or serif) for each site; the thumbnail shows it.
- Older copies that still call the plugin "Web views" or "Sites & Pages" pick up the new name; a name the org chose itself is kept.

### Warmer public sites

- A sticky, softly blurred header with pill navigation, a hero with the mission and clear buttons, a strip of headline numbers lifted over it, tinted full-width bands, and dashboards in cards. Serif headings are an option. The footer carries the org and its other sites.
- Markdown tables now render on pages and documents.
- The STEM example gains a draft **Youth voices** site (unlisted) with two draft pages.

### Board portal

- The STEM example's **Board portal** is a members-only site: staff and board members who sign in see it; anyone else gets a friendly sign-in panel and a link to the public site.
- **Home**: a welcome, quick links (latest minutes, latest finance summary, the handbook), the **Board scorecard** dashboard, and cards for governance, minutes and finance.
- **Governance guides, minutes archive and finance summaries** come from the Library: any document tagged `board` plus `governance`, `minutes` or `finance` shows up. Minutes are grouped by year and searchable; each document has newer and older links, Print or save as PDF, and Edit in the Library.
- The example library now holds by-laws, a board handbook, the conflict of interest policy, committee terms of reference, the reserves policy, two finance summaries and six sets of minutes. Older copies get them once.

### Roadmap

- **Slicker road**: a soft sky and ground, a date ruler along the top, a subtle road with the travelled stretch darker, glowing lights, milestone pennants below the road, white goal signs and a chequered finish line.
- **Today** is a pulsing beacon with a dashed line and a dated chip, in place of the car.
- **Scrolling is obvious**: fading edges with round arrow buttons, a minimap strip below the road with a draggable window, the mouse wheel and arrow, Page, Home and End keys all slide the road, and a hint line says so.

### Data Workbench

- **Strategy in dashboards**: four new widgets, *The road so far* (a compact roadmap), *Goal lights* (a light per workplan, goal by goal), *Next milestones* and *Work progress*, under "From your strategy" in the designer. Each has a table view.
- **Board scorecard**: a private example dashboard on the board portal built from them, plus four headline measures.
- **Feedback forms** (new): a few short questions (1 to 5 rating, yes or no, pick one, or in their words) under every dashboard on a site or at the bottom of its front page. Answers are anonymous and come back to the Workbench, summed up question by question. Visitors can answer but never read the answers. A members-only form can sit on the board portal.
- **Funder reports** (new): pick a funder, a period, the objectives and goals they fund, the measures and the data stories, and Dashi writes a first draft: in brief, a table of the numbers, the work and its milestones, stories, what is next, and thanks. Edit the Markdown beside a live preview, then print it as a PDF, save it to the Library, or mark it as sent.
- The Workbench overview counts feedback answers and reports, and shows your plan's road.

### Under the hood

- `POST /api/feedback` stores answers with a rate limit and a honeypot field; a form only takes answers if it is public on a public site, or the sender is a member.
- Visitors never receive the library, the feedback answers, funder reports or anything on a members-only site; a private site goes out only as its name and look.

## 0.1.0-alpha.5 (strategy and work, Planning Studio, plan designer, five plugins)

### Strategy & Work

- **Landing page**: calmer, with a road thumbnail of the current plan (traffic lights passed and ahead) in place of the dense nested boxes.
- **Narrower tree** on the left: titles wrap to two lines, the path to the selected item is bold, and the selected row has a bar instead of a filled box.
- **Roadmap as a sliding road**: lights you have passed sit on the left in green, amber or red; red lights for work still ahead run out to the right. Milestones are flags, goals are road signs with their dates, and labels no longer overlap. Pick the plan, zoom by year, quarter or month, and slide with the arrows or Today.
- **New views**: plans, objectives and goals open on **Lanes** (swimlanes from plan down to task, with a condensed Gantt that clicks through to the full Gantt). Workplans open on a **Board** of their tasks by status, topped by a strip showing progress against expected, what's due next and who is on it.
- **Big teams**: staff show as avatar stacks, and a people picker (search, team filters, "add the whole team") replaces long lists and dropdowns, here and on Studio planning teams.
- **Toolbox links fixed**: a PDF opens the document itself (uploaded files open in a new tab), a staff member opens their asset card, and an outside person opens the Asset manager searched for them, with "Give them a card here" if they have none yet.
- **Example data remade**: a five-year master plan with Year 1 and Year 2 plans, plan and goal milestones, and finished, behind and missed workplans so the road shows every colour. The Partner check-in guide is now a real PDF.

### Planning Studio

- Opens on **Framework and plans**: mission, vision and values to edit in place, then each plan as a card (nested under its parent) with progress, time, objectives in their colours, SOAR counts, the team and buttons for SOAR, Work and Design.
- Strategy and the Studio share one look for framework elements (level badges, progress rings, objective colours), and link to each other both ways ("Plan it with your team").
- The **plan designer** now lives in the Studio.

### Plan designer

- **Text toolbar**: select text in the plan to get bold, italic, underline, strike, colour and highlight, size, links, headings, lists, quotes, alignment and clear formatting. Formatting is kept and shows on published plans.
- **16 palettes** plus the org's own and DaisyUI's, as swatches, and custom main, second, third and paper colours.
- **Type**: eight heading and body fonts and three text sizes.
- **Backgrounds**: plain, tint, gradient, dots, grid, lines, corner, waves, or an image, with a strength slider.
- **Cover layouts**: template, full bleed, split, band and type only.

### Plugins

- First releases (1.0.0) of **Plain Words**, **AI Policy Studio**, **AI Use Register** and **Prompt Commons**, each with a working page of its own (records stay available as tables underneath).
- Only **Plain Words** is on by default. The others are off until an org switches them on; the platform admin sets this per plugin ("On unless the org switches it off").
- New **Critical Media** plugin: ten original lessons for adult and youth groups, built on the approach of NALA's *Facts Matter* resource and Be Media Smart (credited on every page), plus the Stop, Think, Check toolkit. When an org switches it on, its public sites get a **Media smart** page and, beside articles and dashboards, a short tip pointing to a matching lesson. It is on for the example STEM org.

## 0.1.0-alpha.4 (header and search, org home, asset thumbnails, Library front page, Podcasts studio)

### Header and search

- **Calmer header**: the Dashi logo comes first and stays put, then the organisation's name. Search, the saved light, help and your profile sit on the right. The organisation logo spot is gone.
- **Plugin bar** below: one icon per plugin with a tooltip. The plugin you're in shows its name.
- **Profile menu**: your details, profile, organisation settings and sign out. Superadmins switch organisations (or open Platform admin) from here.
- **Saved light**: the light sits on the right of a fixed-width button, so "Saving…" and "Saved" no longer make the header jump.
- **Search everything** (Ctrl/⌘ K): one box searches titles, raw text, tags, map actors and connectors, strategy, library items (abstracts, bodies and PDF notes), assets, people, podcast shows and episodes (notes, transcripts and chapters), and pages. Results drop down by place, and "See all results" opens a full results page with a filter for each place. Narrow a search with `tag:north`, `#north` or `in:maps`. Opening an actor result opens its map with the actor selected.

### Org home page

- A real front page: a greeting and the mission, quick actions in each plugin's colour (map the ecosystem, add a task, add a reading, upload assets, new episode), **What needs you** (your tasks, then the team's tasks due soon), **What's moving** (maps, readings, assets, episodes), strategy progress, a miniature of your latest map, the team, your reading tags and your sites. Your plugins follow, and each plugin tile lights up in its own colour on hover.

### Asset manager

- Uses the same folding sidebar as every other plugin.
- **Smaller tiles by default**, with small, medium and large sizes next to the view switcher.
- **Thumbnails everywhere**: miniature renders of ecosystem maps, the first page of PDFs, text snippets from Dashi docs, notes and readings, sticky notes for actors and agents, show art for episodes, and calm stand-in nature scenes (hills, mountains, water, forest, fields, stones, dunes, leaves, ripples) in the ABCD colour for everything else. Stand-ins are drawn by Dashi as SVG from each asset's key: no image library to fetch or license, and the same asset always gets the same picture.

### Library

- Opens on an **Add a reading** bar: folded by default, but first on the page and clearly marked.
- Tags moved into a narrow panel on the right, so the document list comes first.

### Podcasts, reimagined

- **Cover art everywhere**: every show and episode without art of its own gets generated art (a nature scene in the show's colour, with its title). Pick the colour, or upload your own art for a show or a single episode.
- **Station**: shows as cover cards (star to feature, arrows to order), what's coming up and recently published, the public page, and how it looks.
- **Shows**: a header with the cover, hosts and actions, then episodes by season with filters (season, published, scheduled, drafts) and search. Pick an episode and its details open on the right: play, status, people, chapters (click to play from there), tags, show notes, transcript, and **Related in Dashi** (maps and readings it talks about, never shown publicly). Publish now or move to drafts in one click.
- **Editing** in the same panel: drop in the audio, then title, summary, season and type, status and date, art, people, tags, chapters, notes, transcript and related items.
- **Settings** tab per show: art and colour, details, hosts, seasons, and where else to listen (Apple Podcasts, Spotify, YouTube, website).
- **All episodes**: every episode of every show in one list.
- **Public pages**: art on every episode, chapters, transcripts, tags, listen-on buttons and a share button.
- Episodes appear in org search and in the Asset manager with their art.

## 0.1.0-alpha.3 (mapper rework, Asset manager, literature Library, AI plugin drafts)

### Ecosystem Mapper

- **Sticky notes**: actors and agents are now notes with a name and a short description (the agent keeps its notched corner). Longer details live in the details panel. Text is larger, and when you zoom out far the notes show just a big name, so maps read on a 13" laptop.
- **Stronger zones**: the lens regions have deeper tints, darker outlines and labels. Clicking a layer pulses its objects for longer (about three seconds), and connectors and groups on the layer glow too.
- **Hover cards**: rest the pointer on an actor, agent, connector or group for a moment and a card shows its name, description, what it links to, its zone, layer and groups. Turn them off in View.
- **One panel** down the left with folding sections: Tools, Layers, Inspector (open by default, edit name, description and details in place) and Maps. Tuck it into a slim rail with `\`. The board has a light dotted grid.
- **Top toolbar** reorganised: name and map type, undo and redo, Fit and Tidy, then **View** (panel sections, side, fold, grid, hover cards, zoom), **File** (new, open, save a copy, export PNG, map details), **Connect** (use the map or an actor in Strategy workplans and tasks, file it in the Asset manager, copy it to the Library), **People** (who can see and edit the map) and Help.
- **Tidy keeps your layout**: tidying arranges the map for the current map type only, and remembers that arrangement per type. Your own placement is never overwritten, so switching map types keeps every detail; "Back to my layout" undoes a tidy. Linear and planar lenses no longer collapse onto one line.
- The board no longer flashes at a large size when the mapper opens.

### Asset manager (new, on every plan)

- One place for everything the organisation has to work with: uploaded files, links, notes, and (live, from the rest of Dashi) ecosystem maps, actors and agents, people, library items and podcast episodes.
- **ABCD lens** (asset-based community development): individuals, associations, institutions, physical, economic and cultural assets. Maps and people are sorted with a sensible first guess you can change.
- **Tiles, list and an asset map**: the map shows the six ABCD wedges around your organisation; drag an asset into a wedge to sort it, and lines show related assets and actors linked on their map.
- **Collections** (nested) and **tags**; drag cards onto a collection or an ABCD type in the sidebar, or choose several and tag or file them together. Search understands `tag:`, `type:` and `abcd:`.
- **Details**: preview (images, PDFs, audio, video), description, metadata (creator, date, source, licence, place, language, alt text), sensitivity (public, internal, restricted), related assets, comments and an activity feed.
- **Uploads** go up in resumable chunks, two at a time, with a progress tray; drop files anywhere on the page. The server checks each file's first bytes and refuses web pages, scripts and SVG.

### Library, now for literature

- **Citation styles**: APA 7, Chicago author-date (17th), MLA 9 and Harvard (Cite Them Right), for item references, in-text citations and bibliography reference lists (and their PDF, Word and other exports). The choice is remembered.
- **Zotero and reference managers**: import CSL JSON, BibTeX or RIS; export any folder, view or bibliography as CSL JSON, BibTeX or RIS.
- **PDF reader** (pdf.js, vendored in `vendor/pdfjs`): read a PDF in the library, select text to highlight it in four colours or note it, add notes to a page, jump between notes and pages, copy a quote with its citation, export notes as Markdown, or add them to the source's annotation in a bibliography.

### New plugins, drafted in the designer

Four plugins are roughed in as drafts (status "in development") in **Platform admin → Plugins**, with features and data models to shape over the next revisions:

- **AI Policy Studio**: frame the organisation's AI policy together (principles, which uses are fine, careful or off-limits, data that never goes in, review dates).
- **AI Use Register**: an honest record of the AI tools the team uses, what for, what goes in, the cost and the risk.
- **Prompt Commons**: shared recipes for free and accessible AI tools, with examples and the care each one needs.
- **Plain Words**: an accessibility kit for what you publish (reading level, plain-language rewrites, alt text, captions) with free, in-browser tools.

### Also

- The sales site's hero shows the ripple rings without the plugin icons.

## 0.1.0-alpha.2 (new look and plugin management)

### New look

- **Ripple**, Dashi's new mark: three rings that touch at one point, like a drop landing in broth (and the micro, meso and macro rings of the Mapper). It is in the header, the sign-in pages, the platform console, the sales site and the browser tab (`media/brand/`). The name is set lowercase, `dashi`.
- **Section icons** in Dashi's own "Grid" style: circles, squares and straight lines with one accent piece in each plugin's colour, for Home, Mapper, Strategy, Studio, Data, Podcasts, Library, Web views, Organisation, Help and Plugins (`src/ui/icons.js`).
- **Phosphor icons** (regular weight, MIT, vendored as path data in `src/ui/phosphor.js`) for everything else: buttons, menus, tools.
- **Sales site**: a new hero built from the ripple, with the plugins sitting on its rings; the feature cards no longer leave a ragged last row.

### Saving you can see

- A **save light** in every header: green when everything is on the server, amber while saving or loading (or when a change is about to be saved), red when a save failed or the server can't be reached, grey when the page keeps work in this browser. It counts every call to the server, wherever it is made. Click it for the last few calls, with timings. Leaving while a save is still on its way asks first.

### Dashi dialogs everywhere

- Every `alert()`, `confirm()` and `prompt()` (about 75 of them: New map, new docs, folders, shows, plans, deletes, password resets…) is now a themed Dashi dialog (`src/ui/dialog.js`): `uiAlert`, `uiConfirm`, `uiPrompt`, `uiForm` and `uiPanel`. Risky actions get a red button. Adding a web page or Google Doc to the Library, and renaming a bibliography, are now one form instead of two prompts.

### Plugins: a registry, a designer, packages

- **Platform admin → Plugins** lists every plugin with its version, status, features, data model and how many organisations use it.
- **The plugin designer** (`#plugins/<id>`): name and description, category and status (installed, switched off, in development); look and feel (tone, icon from Dashi's and Phosphor's sets, soft or solid tile) with a live preview of the header and dashboard card; features (switch on or off, and choose which plans get each one); the data model (documents, collections, fields and their types); versions (release a fix, feature or major version with notes; roll back to any of the last ten); and the package (export as JSON, update from a file, reset a built-in plugin, uninstall an added one).
- **New plugin** starts a draft with one list of records. Released, it shows in every organisation's header and dashboard, with a page generated from its data model where staff add and edit records (`plugin.html?id=<id>`), kept in the org's own documents.
- **Install or update** takes a package exported from any Dashi server. A package only ever carries a manifest (never code), is checked, and unknown fields are dropped. Updating needs a newer version; the old one is kept for rollback.
- Switching a plugin off, or leaving an added plugin out of a plan, pauses it for every organisation at once. Pages can ask `featureOn(plugin, feature, tier)`.

### Platform admin

- **Manage organisations**: the Plan menu no longer draws its arrow over the plan name. Each organisation's plugins are one row of icons in the registry's order (on, paused, switched off by the org, or not in its plan), with a count, a legend, and one click to switch.
- **Organisation → Plugins** shows each plugin's category, version and features, with a lock on features the org's plan leaves out.

### My profile and work

- Rebuilt: a header with your picture, greeting, title, pronouns, contact details and teams, and a row of numbers (open, overdue, due in two weeks, workplans, maps, dashboards).
- **Edit profile** opens one form: name, pronouns, title, email (locked if your admin manages it), phone, where you work, and a short bio.
- Tasks are grouped into Overdue, Next two weeks, Later and Done. Workplans show progress bars. The side column holds About me, the areas you follow (chosen in a dialog), your maps, dashboards and shows. The two columns no longer push each other down.

### Fixed

- A server test assumed scheduled podcast episodes are always in the future; it now checks against today's date.

## 0.1.0-alpha.1 (first tester release)

The first version meant for people other than its makers. It brings together everything built so far (pull requests #1 to #8) and the fixes and additions below (#9).

### What was already there (#1 to #8)

- **Ecosystem Mapper**: actors, agents, connectors and loops through five systems lenses; many maps per org; dockable tool panels.
- **Strategy & Work**: plans, objectives, goals, workplans and tasks, with Gantt charts, task timelines, measures and toolboxes of assets.
- **Workbench**: dashboard designer, program data, publishing to sites.
- **Podcasts**, **Sites & Pages** and public sites in each org's theme.
- **Library**: documents, folders, annotated bibliographies, lexicons and weekly reading logs.
- **Organisation**, **My profile** and **Help**.
- **Platform server**: many orgs on subdomains, sign-in (password, Google, Facebook, Microsoft), roles, hosted data with live updates, uploads, backups, a security audit, custom domains.

### Fixed

- Staff could not save their own profile (the server refused the whole org document). They can now change their own name, title, picture, interests, bio, pronouns and phone, and nothing else.
- **My profile** broke for someone signed in who isn't on an org's staff list, and could show the admin's profile instead. They now get a clear "you're not a member here" page.
- Two people saving the same document could silently overwrite each other's work. The server now refuses a save made from an out-of-date copy, and the page offers to reload.
- The test sign-in listed every person in one long list. It's now grouped by org and role, with a search box.
- The header added its listeners again on every redraw.
- Mapper: the **Panels** menu could open underneath the panels.

### Added

- **Feedback button** on every page: report a problem, ask a question or suggest an idea. It can include technical details (page, browser, recent errors), and shows exactly what is sent.
- **Support tickets**: **Help → Support** lists your tickets and their replies. **Platform admin → Support** is the queue for the platform admin, with status, priority, replies and internal notes. Email notices when mail is set up.
- **Testing Dashi (alpha)** section in Help: welcome, what to try, how to report, known limits, and what happens to your data.
- **Password reset** and **invitations** by email (Postmark or Resend). Organisation → People shows when each person last signed in, with an Invite or "Send sign-in link" button.
- **Staging mode** (`STAGING=true`): test sign-in and example orgs on a hosted server, a "test server" banner, and an optional access code for the whole site.
- **Version badge** and `/version`.
- Mapper **Panels** menu: dock each panel left or right or float it, reorder, gather, fold and unfold all, tidy, reset. Floating panels come to the front when used. Quick tooltips across the Mapper.
- Library **Add a reading**: upload a file, paste a link or pick a Dashi document, then annotate, tag and file it in a bibliography, all in one form on the library's home page.
- Library **tags**: a tag cloud, a page per tag, rename and merge tags everywhere, and tag suggestions from the bibliography's lexicon. A "What we're reading about" cloud on the dashboard.
- Weekly **briefs** laid out by STEEPLE, micro/meso/macro, the Water of Systems Change, themes or any lexicon facet, with gaps shown. Recommendations, resources and a 500-word state of play counter.
- **Ecosystem maps as assets**: pick a whole map as an asset, keep a map as a file in the library (**To library** in the Mapper), and open a library map file in the Mapper.

### Known limits

See **Help → Testing Dashi (alpha) → Known limits**. In short: no payments yet, no two-factor sign-in, two people editing the same document at once get a reload prompt rather than live co-editing, and one server holds everything.
