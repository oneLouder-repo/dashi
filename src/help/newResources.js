/**
 * Help for Web Resources (stages 1-4, 2026-11-30): themed toolboxes of cards, their parts and looks,
 * sharing (share bar, link previews, embeds, social packs) and the Dashi Commons. Its own file so
 * library.js stays readable; the library puts it at the top (HELP_ADDED 'web-resources').
 */
export const RESOURCES_HELP = {
  id: 'web-resources',
  title: 'Resources: toolboxes, sharing and the Commons',
  icon: 'package',
  blurb: 'Give away what you make: courses, articles, tools, episodes, maps and ready-made posts, as cards in themed toolboxes people can search, share and embed, and in the Dashi Commons.',
  pages: [
    {
      id: 'res-start',
      title: 'Start a toolbox',
      body: `**Web → Resources** is where your organisation gathers the things it gives away. Each one is a **card** that points to the real thing in its own plugin: an article, a public dashboard, an episode, an open course on the Lyceum, a map, your plan, or a link. It's never a copy, so it stays up to date.

Cards live in **toolboxes**. Most organisations need one, and then the public **Resources** page is that toolbox. Larger ones have a few, each on its own theme.

[[shot:res-admin]]

# Add cards
**Add resources** lists everything you can reach, grouped by plugin. Something that isn't public yet says what it needs first, like "Still a draft in Web". Open a card to set its title, summary, type, level, licence, topics and who it's for.

# Public or board only
A public toolbox shows on a public site, and only the cards whose source is already public there. A **board only** toolbox shows on a members portal, behind sign-in, and can hold library papers too.`,
    },
    {
      id: 'res-parts',
      title: 'Sections, the one-pager and the look',
      body: `Under **Arrange**, a toolbox's cards can sit **all together**, **in sections**, or **as a thread**. A thread is one numbered path that visitors tick off as they go.

The **One-pager** says who the toolbox is for, what it helps with, how to use it and who made it. The same words make a sheet to print or save as PDF, with a QR code back to the toolbox.

**Look and feel** has a live preview, for desktop and phone. You can choose the template, an accent, the type, the masthead and the cards. **Culture and place** adds words of welcome, a land or territory acknowledgement, languages, and your own artwork with its credit.

[[shot:res-designer]]

**New version** adds a line to the toolbox's history. Visitors can download "What's inside" as JSON for another organisation or an LMS.`,
    },
    {
      id: 'res-share',
      title: 'Sharing, previews and embeds',
      body: `Every toolbox and card has a **share bar**: Copy link, Bluesky, Mastodon, LinkedIn, Facebook, Email, a **QR code** and **Embed**.

Nothing is posted from Dashi. Each button opens that network's own page with the words and the link filled in, and the visitor posts from their own account. Mastodon asks for the visitor's server once and remembers it on their device.

[[shot:res-public]]

# Link previews
Paste a card's address anywhere and it shows its title, summary and cover. These come from what the public can already see. A members portal shows only its name.

# Embeds
**Embed** gives a short snippet another site can paste. It shows the card, or the toolbox's first three cards, and opens the full page here when someone clicks. Board toolboxes never embed.`,
    },
    {
      id: 'res-packs',
      title: 'Social packs',
      body: `A **social pack** is a card of ready-made posts, so the people who care about your work can pass it on in one click.

Make one under **Add resources → A social pack**. Start it blank, or from a post in **Social** if you use it. Write the words once for each network: Bluesky, Mastodon, LinkedIn, Facebook and Instagram. Each box counts as you type, with the hashtags and the link included. A picture to post with needs words for people who can't see it.

[[shot:res-share]]

On the site, the pack's page shows the picture, then one card per network. Each card has **Copy** and **Post on …**. Instagram has no such page, so it's copy and paste.

[[shot:res-pack]]`,
    },
    {
      id: 'res-commons',
      title: 'The Dashi Commons',
      body: `The **Commons** is one shelf, on Dashi's own site, of the toolboxes organisations share with everyone. It uses the same cards, search and filters as your Resources page. Every card credits you and opens on your site.

[[shot:res-commons]]

# Share yours
Open the toolbox's **Settings** and tick **Share in the Dashi Commons**. It's off until you do. Only public toolboxes can be shared, and only what's already public on your site goes.

# The Lyceum stays the home for courses
An open course in a shared toolbox opens on the **Lyceum**, its one home. The course's Lyceum page lists the Commons toolboxes it's in.

# If the Dashi team hides one
A toolbox shows in the Commons as soon as it's shared. The Dashi team can hide one, for example if a link goes somewhere it shouldn't, and you'll see why in its Settings. It still shows on your own site, and nobody else can edit it.

[[shot:res-hidden]]`,
    },
    {
      id: 'res-add',
      title: 'Add to a toolbox, from other plugins',
      body: `You don't have to go to Web to add a card. **Add to a toolbox** sits on:

- an episode in **Listen** (in its drawer),
- a dashboard in the **Workbench** (in the bar along the top),
- a cart on the **Lyceum**.

Pick the toolbox, and the card goes in, pointing back to the thing itself. Something that isn't public yet goes in as a draft card, to publish in Web once it is. The button only shows for people who can change Resources, and once your organisation has a toolbox.`,
    },
  ],
};
