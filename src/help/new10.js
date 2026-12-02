/**
 * Help for alpha 0.10 (2026-12-02): Claude, Gemini or ChatGPT; the Usage tab; the daily rates
 * check; Compare (and its Pipes blocks); asking Dashi for your own keys. Help stays English until the help refresh; the library puts this section at
 * the top (HELP_ADDED 'new-in-0-10').
 */
export const NEW_10_HELP = {
  id: 'new-in-0-10',
  title: 'New in alpha 0.10: choose your AI engine',
  icon: 'sparkle',
  blurb: 'Claude stays the default, and organisations can switch to Gemini or ChatGPT on their own key. Plus a Usage tab, a daily rates check and Compare, which asks every engine at once.',
  pages: [
    {
      id: 'whats-new-0-10',
      title: 'What’s new in 0.10',
      body: `Alpha 0.10 is the last alpha. It lets an organisation choose which AI answers, see what that costs, and compare engines.

# Claude, Gemini or ChatGPT
**Claude** answers by default, on Dashi's key and inside your plan's AI allowance. On **Organization plans and up**, an organisation can switch to **Gemini** (Google) or **ChatGPT** (OpenAI) with its own key. That provider bills the organisation directly, and Dashi carries none of the cost.

Every prompt still goes through Dashi's checks first: the literacy check, your AI policy's flag words, held knowledge and the review queue. Only the safer copy reaches any provider. If the chosen engine can't answer, Dashi says so. It never quietly sends the prompt to another AI.

# Switching engine
**AI → Keys and engine** (an organisation admin):

1. Pick the engine and its model.
2. Paste that provider's key and press **Save the key**. Keys are sealed on Dashi's server. Only their last four characters ever show.
3. For Gemini or ChatGPT, tick that your organisation accepts that provider's terms, then press **Switch to …**.

Removing the key of the engine in use puts Claude back, on Dashi's key. Turnkey keys stay Claude only, on Network and Custom plans.

# The first time: ask Dashi
Own keys are turned on for each organisation once. Until then, **AI → Keys and engine** shows **Ask Dashi to turn on your own keys**: pick the engine you want, say what it's for, and send. It arrives as a support ticket of its own kind. The platform admin turns it on from the ticket with one press, and the reply comes back in **Help → Support**, where you can follow it, or ask anything else, at any time.

# Your own spend cap
On your own key you can set a **monthly spend cap** in US dollars. Dashi warns at 80% and stops prompts at 100%, on top of any limit you set at the provider. Spend is worked out from list prices, so it is close to your bill, not exact.`,
    },
    {
      id: 'ai-usage',
      title: 'The Usage tab',
      body: `**AI → Usage** shows your organisation's AI spend this month. It is open to organisation admins and the people who look after AI. It shows counts and money, never what anyone wrote.

- **Spent this month**, where the month lands at this pace, and a meter against your cap or plan allowance.
- **A strip of days**: one bar per day for its spend, with today underlined.
- **The ledger**: tokens in and out, prompts answered, held or stopped, and those that couldn't be answered.
- **Where it goes**: spend by plugin and task.
- **The same month on another engine**: this month's tokens priced on each engine's comparable model. It's an estimate, because engines count tokens a little differently.
- **By person** (admins only): prompt counts and spend.
- **Today's rate** for your model, where it came from, and any recent price changes.
- **Download this month (CSV)** for your own books.`,
    },
    {
      id: 'ai-rates',
      title: 'How Dashi knows today’s prices',
      body: `None of the providers publishes its prices in a form a program can read. So once a day, Dashi reads the **LiteLLM open price list**, a community-kept file that is updated often. It keeps a dated price for every model organisations can pick.

- Each answer's cost uses the rate of its day, so a later price change never rewrites your history.
- A price that moves more than 5x in a day, or disappears from the list, is held back. The platform admin sees it under **Platform admin → AI → AI rates**.
- The platform admin can **set any rate by hand**, with the link where the provider publishes it. A hand-set rate wins until it is cleared.
- When it can, the check also reads the Bank of Canada's daily US dollar rate, so Usage can show an estimate in Canadian dollars.`,
    },
    {
      id: 'ai-compare',
      title: 'Compare answers',
      body: `**AI → Compare** sends one prompt to every engine your organisation has a key for, and shows the answers side by side.

- Dashi checks the prompt **once**. If the checks hold or stop it, it goes to no engine. Once someone reviews and sends it, your own engine answers.
- **Claude** uses your own Claude key, or Dashi's key. On Dashi's key, Compare runs count against your plan's allowance, and there is a monthly number of runs. **Gemini** and **ChatGPT** only ever use your own keys.
- Each engine gets the model of the same tier: top, middle or small.
- Every answer shows its tokens and cost. The **agreement** score says how far the answers agree. Under each answer, **Only … said** lists lines no other engine backs up: check those first.
- Each answer is recorded as its own prompt, so Usage and your caps count it.

# Compare in Pipes
Pipes has **ChatGPT** and **Gemini** blocks beside **Claude**, each in its maker's colours, and a **Compare answers** block. Build it as one prompt (with any filters and frames, the same for every engine), piped out to an engine block for each AI, then back into one Compare block, and on to an Answer block. The Answer block shows the whole set side by side, with the agreement score and the lines only one engine said; the steadiest answer goes on to any answer checks.

A ChatGPT or Gemini block only answers when your organisation has that engine's key, and needs its terms box ticked. Without a key it says so on the block. Try the **Compare engines** scenario.`,
    },
  ],
};
