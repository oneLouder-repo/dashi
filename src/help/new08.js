/**
 * Help for alpha 0.8: learning that travels. Its own file so library.js stays
 * readable; the library puts it at the top (HELP_ADDED 'new-in-0-8').
 */
export const NEW_08_HELP = {
  id: 'new-in-0-8',
  title: 'New in alpha 0.8',
  icon: 'spark',
  blurb: 'What 0.8 brings: signed badges, learning records for your LRS, Common Cartridge, Dashi inside your LMS, and open courses with badges on the Lyceum.',
  pages: [
    {
      id: 'whats-new-0-8',
      title: 'What’s new, and where things are',
      body: `Alpha 0.8 makes Dashi's courses travel. Badges can be checked outside Dashi. Records go to the systems schools and funders already use. Courses move in and out in open formats.

# In Teach
- **The tool tray's "This course" tab** lists every block, week by week. Search them, tick several, and move them a week earlier or later, show them to teachers or learners, make them required or optional, or remove them, all without leaving the tray.
- **Records** (Organization plan and up) links your own Learning Record Store and registers your LMS for LTI.
- **Import** takes a Common Cartridge (.imscc) as well as a Dashi file. Each cartridge's **Settings** can export one.
- **A cmi5 activity** block opens a course package hosted somewhere else and ticks itself off when the package says the learner finished or passed.
- **Share in the Lyceum** has a new tick box: anyone signed in to Dashi can earn the course's badge from its courseware page.

# In Learn
**My badges** lists the signed badges you've earned. Each one has a public check page, and downloads for a badge wallet.

# On the Lyceum
Carts with a badge show a **Badge** chip. Their courseware page lets anyone signed in mark each part done and claim the badge. The four **AI literacy** courses are there as examples.`,
    },
    {
      id: 'badges-0-8',
      title: 'Signed badges',
      body: `Finish every required part of a course and claim its badge, in Learn under **My badges**, or on a Lyceum courseware page.

A badge is an **Open Badges 3.0** credential, signed by Dashi with one platform key. Anyone can check it on its public page, which says in plain words whether it's real, what it was for and who vouched for it. The person who earned it is named only by a scrambled (hashed) copy of their email, so the page never says who they are unless they share it.

**Downloads:** the signed badge (.jwt) for a wallet, and the credential as JSON.

**Taking one back:** the organisation's teachers can take a badge back with a reason. Its check page then says so.`,
    },
    {
      id: 'records-0-8',
      title: 'Learning records (xAPI) and cmi5',
      body: `# Your LRS
In **Teach → Records**, paste your Learning Record Store's address, key and secret. The secret is sealed on the server and only its last four characters show. Each time Learn saves, the new lines (joined, finished a block, answered a quiz) go to your LRS as xAPI statements within a minute. People are named by their staff number, never their name or email. **Test the link** checks it; the counts show what was sent, what's waiting and what Dashi gave up on.

# cmi5 packages
Add a **cmi5 activity** block and paste the package's address. Choose when it counts as done: when they finish it, pass it, both, either, or as soon as they open it. Learn opens the package in a new tab, and the block ticks itself off when the package reports back.`,
    },
    {
      id: 'interop-0-8',
      title: 'Common Cartridge and LTI 1.3',
      body: `# Common Cartridge
**Export** from a cartridge's Settings makes an IMS Common Cartridge 1.3 (.imscc) for Moodle, Canvas, Brightspace or Blackboard:
- each week becomes a module;
- lessons become pages, links become links, quizzes become QTI quizzes, and discussions become topics.

**Import** brings one in as a draft. Anything Dashi can't use yet is listed rather than dropped.

# Dashi inside your LMS (LTI 1.3)
On the Organization plan and up, **Teach → Records** shows the addresses to paste into your LMS when you add Dashi as an LTI 1.3 tool. Then register the LMS in the drawer with what it shows you: its platform id, client id, deployment id and three addresses. **Test** fetches its keys.

In the LMS, add an activity with Dashi and pick a published course. Learners open it inside the LMS with no Dashi account, mark each part done, and their score goes to the LMS's grade column. Dashi knows them only by the LMS's id for them: no names, no emails.

Both follow the open standards. They haven't been tried against a live Moodle yet: tell us how it goes.`,
    },
  ],
};
