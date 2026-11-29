/**
 * Help for alpha 0.5: what's new and where it is, and a short guide to the
 * Lyceum. Its own file so library.js stays readable; the library puts it at
 * the top (HELP_ADDED 'new-in-0-5').
 */
export const NEW_05_HELP = {
  id: 'new-in-0-5',
  title: 'New in alpha 0.5',
  icon: 'spark',
  blurb: 'What 0.5 brings: Mobilize, the Lyceum, the Home command box, linked organisations, the EoViz ocean studio, new site looks, and where to find them.',
  pages: [
    {
      id: 'whats-new-0-5',
      title: 'What’s new, and where things are',
      body: `Alpha 0.5 is about knowledge that travels: what your organisation learns, the courses it can give away, and the organisations it works with.

# New plugins (experimental)
- **Mobilize** moves what your organisation learns to the people who can use it, and keeps track of what they do with it: knowledge objects, a two-year pathway, deliverables, uptake, stories, an academic stream and a quarterly funder pack. Organization plan and up. See the **Mobilize** help section.
- **Lyceum** is an open shelf of learning carts shared from Teach, with a learning graph and open courseware anyone can read. On every plan. See [Sharing and copying carts in the Lyceum](#new-in-0-5/lyceum).

# Elsewhere
- **The Home command box.** Ask Home in plain words ("what needs me", "who funds us", "how is A connected to B"), or start with \`>\` to run a Rhizome Lab command.
- **Linked organisations** (Network plan). A hub org and its members share only what each admin switches on, in **Organisation → Network**.
- **EoViz ocean studio.** Cruises, floats and moorings shown in small linked windows, and a 3D studio.
- **Rhizome Lab** takes the Rack's place on Rhizome's tabs, with a console, communities, brokers and a sound experiment.
- **Six Nordic looks** for Web sites and the Listen station: Fjord, Atelier, Linen, Birch, Stream and Echo, in **Web → Look and feel**.
- **The version number** now shows beside the **alpha** badge at the top, so you can tell which build you're testing.

# Experimental plugins
Mobilize, Lyceum, Hub and Convene are new and **experimental**. They work, but they may change more than the rest. Hub and Convene are paused for now.`,
    },
    {
      id: 'lyceum',
      title: 'Sharing and copying carts in the Lyceum',
      body: `The **Lyceum** is a shelf of courses, workshops and kits that organisations across Dashi have shared under open licences. Anyone can browse it. Copying a cart into your own Teach, or sharing one of yours, needs **Teach** switched on and permission to change it.

# Browse
- **Shelf**: search by title, organisation or competency, and filter by level or subject.
- **A cart's page**: what's in it, week by week, its licence and credit, and where it sits in the learning graph: what it was adapted from, what follows on from it, and who adapted it.
- **Learning graph**: every cart on the shelf and how they connect. Solid arrows are adaptations, dashed arrows are "follows on to", and thin lines are carts that teach the same competencies.

# Read it as open courseware
**Open courseware** on a cart's page opens a public page that anyone can read without signing in. **Copy public link** puts its address on your clipboard to send to anyone. Quizzes show their answers so readers can check themselves, and nothing is recorded about who reads it.

# Copy a cart into Teach
**Copy into Teach** makes a new draft in your Teach that is yours to change. It keeps the cart's licence and a credit line to where it came from. Anything that linked to the other organisation's own Dashi, like an episode or a library document, stays with them; the copy says where to link your own.

# Share one of yours
1. In **Teach**, open the cartridge, then **Settings**.
2. Under **Share in the Lyceum**, pick a licence, a level, up to four subjects, and what it follows on to.
3. The checklist says what's missing: a real title, a summary of a sentence or two, and at least two blocks learners see.
4. **Share in the Lyceum**. Change the cartridge later and **Share the new version**; **Take down** takes it off the shelf.

Only what can travel is shared. Blocks for teachers only, links and private pictures stay home. If you adapted a share-alike cart, yours keeps its licence.

# Care with knowledge
Share only what your organisation has the right to give away. Community and Indigenous knowledge belongs to its holders and is shared only on their terms.`,
    },
  ],
};
