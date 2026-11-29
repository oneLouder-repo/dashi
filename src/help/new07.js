/**
 * Help for alpha 0.7: AI through Dashi, up to the Claude key. Its own file so
 * library.js stays readable; the library puts it at the top (HELP_ADDED
 * 'new-in-0-7').
 */
export const NEW_07_HELP = {
  id: 'new-in-0-7',
  title: 'New in alpha 0.7',
  icon: 'spark',
  blurb: 'What 0.7 brings: AI through Dashi’s own proxy, with checks, review, keys, allowances and your AI policy, and Ask Claude in the plugins.',
  pages: [
    {
      id: 'whats-new-0-7',
      title: 'What’s new, and where things are',
      body: `Alpha 0.7 builds everything AI needs in Dashi, up to the point where a real Claude key is switched on. Until then a **labelled mock** answers every prompt, so you can try it all without anything leaving Dashi.

# The Claude proxy
Every prompt from Dashi goes through one place on Dashi's server, the **proxy**. Before anything is sent, it:
- takes out email addresses, phone numbers, ID numbers, postal codes and the names of people at your organisation;
- stops knowledge your community holds on its own terms (OCAP®) from going anywhere;
- holds prompts about health, client records or money for a person to review;
- follows **your AI policy** (see below);
- checks your plan's AI allowance.

Each prompt is recorded as the checked copy, kept 90 days by default. The person who wrote it and the people who look after AI at your organisation can read it. Dashi's platform admin can't. You can delete your own prompts.

# Where to find it
- **AI → Check a prompt**: check a prompt, then send it through the proxy and read the answer.
- **AI → Review**: prompts the checks held. A reviewer sends or declines each one.
- **AI → Prompt log**: what went through the proxy.
- **AI → Keys**: whose Claude key your organisation uses, and this month's use against your allowance.
- **Ask Claude in the plugins**: Plain Words offers a plainer version, each Prompt Commons recipe can be tried, and Rhizome's Claude engine asks about your findings.

# Your AI policy, enforced
In **AI Policy Studio**, give an amber or red use some **words that flag it in a prompt**. Prompts with those words wait for review (amber) or aren't sent (red), and the reason shown is your policy's own words. To change what's allowed, change the policy.

# Every answer is a draft
Answers are marked **Made with AI** (or **Mocked** for now). Nothing happens with an answer until a person presses something. Read it, check every name and figure, and decide what to keep.`,
    },
    {
      id: 'ai-keys-0-7',
      title: 'Keys, allowances and cost',
      body: `# Whose key
Most organisations use **Dashi's platform key**: nothing to set up, and use counts against your plan's AI allowance. On Network and Custom plans, the platform admin can instead give you a **turnkey** key (a Claude workspace Dashi runs for you, with its own spend limit) or let you add **your own** key from the Anthropic Console. Keys are sealed on the server: only their last four characters ever show.

# The allowance
On the platform key, Dashi counts the tokens your answered prompts use each month. Your admin sees a warning at 80%, and asking stops at 100% until the month turns over. A plan with no AI allowance can't use the platform key. Turnkey and own keys rely on their Anthropic spend limits instead.

# Cost
The Keys page and Rhizome show an estimated cost at Claude's list prices (Claude Opus 5.5: US$4 for a million tokens in, US$20 for a million out). A short prompt and answer cost a fraction of a cent.`,
    },
    {
      id: 'rhizome-claude-0-7',
      title: 'Rhizome’s Claude engine',
      body: `The **Claude engine** sits in the rack's Engines row.
1. Patch findings into it, from a **Say** module for example.
2. Write your question on its face.
3. Press **ASK**. The rack writes the prompt from what came in, and you send it through the proxy.
4. Press **Use this**. Each line of the answer comes out of the engine as a finding, marked as made with AI.

If the findings coming in or the question change, the engine says its answer is out of date: ask again. Patch a **Verifier** after it to check the answer's names and ties against your facts. **CLEAR** takes the answer out of the rack.`,
    },
  ],
};
