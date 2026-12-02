/**
 * Help for alpha 0.9 (2026-12-02): Dashi in Canadian French. Help itself stays English until the
 * help refresh; the library puts this section at the top (HELP_ADDED 'new-in-0-9').
 */
export const NEW_09_HELP = {
  id: 'new-in-0-9',
  title: 'New in alpha 0.9: Dashi in French',
  icon: 'globe',
  blurb: 'Dashi now speaks Canadian French: every plugin, the emails, public sites and Dashi’s own pages, with an EN | FR switch and a translator view to review the French.',
  pages: [
    {
      id: 'whats-new-0-9',
      title: 'What’s new in 0.9',
      body: `Dashi now works in **Canadian French** from end to end. The French is a careful first draft, marked as a draft until a person reviews it.

# Who sees French
A person's own pick comes first: **Me → Language**, or the **EN | FR** switch in the top bar. Next is the organisation's default under **Organisation → Settings → Languages**, then the platform's, then the browser's language.

A platform admin switches French on under **Platform admin → Server settings → Languages**. Until then, French stays hidden.

# What's in French
- **Every plugin**: the frame, menus, buttons, messages, dates, numbers and money (1 234,50 $).
- **The server's answers**: errors and sign-in pages are in the reader's language.
- **Emails**: each one goes out in the recipient's language, in the new Dashi letter design.
- **Public sites**: an organisation's site speaks its language around the pages it wrote, including share menus, forms, maps, toolboxes and the podcast station.
- **Dashi's own pages**: home, the AI page, pricing, about, contact and sign-up, each with an **EN | FR** switch.
- **New organisations**: an organisation that signs up in French starts in French. Its default language, its first plan and site names, the Blank AI profile and the plan document starters are all French.

# Account activation
Every account is now activated from its email before it can sign in with a password. Someone you add to your staff opens your sign-in page and picks **First time here? Set up your account**. They then get an **Activate my account** email.

# What stays English for now
- This help, until the help refresh.
- Platform admin.
- The sector AI profiles' own rules.
- The legal texts.
- Words an organisation wrote itself.`,
    },
    {
      id: 'translator-view',
      title: 'Reviewing the French',
      body: `**Platform admin → Translations** lists every interface string with its French, area by area, and how much of each area is translated.

- **Approve** a string that reads well. **Approve this page** approves every draft shown.
- Write a **note** on one that needs fixing, then **Download notes** as a CSV to fold back into \`src/i18n/fr\`.
- An approval keeps the exact French it approved. If that text changes later, the string goes back to the drafts.

Use **Show** to find strings not yet approved, those with a note, or those with no French yet, where English shows instead.`,
    },
  ],
};
