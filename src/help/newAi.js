/**
 * Help for the final AI stage (stages 1-9, 2026-11-30): one AI plugin with two tools, temperAI
 * (the guard) and weaveAI (the workbench); Pipes v3; the Rule check, Graph slice and Agreement
 * blocks; Muse; weaves and where they travel; the AI warning triangle in Teach. Its own file so
 * library.js stays readable; the library puts it at the top (HELP_ADDED 'final-ai').
 */
export const FINAL_AI_HELP = {
  id: 'final-ai',
  title: 'The AI plugin: temperAI and weaveAI',
  icon: 'spark',
  blurb: 'One AI plugin, two tools: temperAI keeps AI use safe and visible, weaveAI is where you build with it. Pipes, Muse, weaves, and AI in Teach courses.',
  pages: [
    {
      id: 'ai-whats-new',
      title: 'What’s new, and where things are',
      body: `Every AI tool in Dashi now lives in one plugin, **AI**, with two tools inside it.

# temperAI: the guard
Your AI policy, rule cards, sector profiles, graph health, the Practice tab, the literacy path, near misses and the board briefing. These are the parts that decide what may go to Claude and keep a record of what did.

# weaveAI: the workbench
- **Pipes:** wire blocks into a flow you can see.
- **Muse:** the creative canvas.
- **Weaves:** the pipes you've saved and had signed off.
- **The ontology bench** and the NS tools that used to sit on Home.

[[shot:ai-home]]

# Elsewhere in Dashi
- **Teach** has a **Weave (Claude)** block. Any block, pack or course with AI in it carries a yellow **warning triangle**.
- **The command box** on Home opens a signed weave when you type its name and a colon.
- **Rhizome's rack** has a **Weave** module.
- **Critique** is the new name for the Critical Media plugin. It's the future home for critical reading and media skills, and for digital literacy tools for schools.`,
    },
    {
      id: 'ai-pipes',
      title: 'Pipes: building with blocks',
      body: `**AI › Pipes** is a canvas. You place blocks, join them with pipes, and press **Play**. Words flow from block to block, and only the **Claude** blocks (and **Agreement**) send anything to Claude. Everything else runs in Dashi, in code, the same way every time.

- **Zoom and move:** scroll or pinch to zoom, drag the background to pan, and press **Fit** to see it all.
- **Panels:** the **Blocks** panel lists what you can add. **Connection** shows what a pipe carries, and lets you put a block in the middle of one. **Overview** is a small map of the whole canvas.
- **Typed pipes:** each block says what it reads and what it sends on (words, an answer, flags). A pipe that can't carry what the next block needs says so before you play.
- **Undo and redo:** Ctrl+Z and Ctrl+Shift+Z, or the buttons in the bar.

[[shot:ai-pipes-v3]]

# Three new blocks
- **Rule check** runs your AI policy's rules on the words, as logic. It can stop the flow, mask words or add a flag. **Rule cards** also has a list of rules that work against each other, so you can fix a clash before it bites.
- **Graph slice** gives Claude the part of your own map that matters to the question. It starts from the names in the prompt and walks out from them. Knowledge someone holds back, and anything marked restricted, is taken out before the walk.
- **Agreement** asks Claude the same thing 2 to 5 times, and sends on the answer the asks agree on most. Lines only one answer says are flagged. It costs about that many times the allowance, and it shows this before it asks.

[[shot:ai-agreement]]`,
    },
    {
      id: 'ai-muse',
      title: 'Muse: creative pipes',
      body: `**AI › Muse** is a second Pipes canvas for creative work. It has its own scenarios, and it doesn't touch your Pipes canvas.

- **Constraint deck:** pick cards such as *plain words*, *under 20 words*, *a metaphor*, *no letter e* or *end on a question*. Claude is asked to keep them, and Dashi checks the answer card by card.
- **Possibility box:** list a few dimensions (who, where, tone…) and their options. Each Play tries one cell, and **Next** picks a part of the box you haven't tried yet.
- **Role card:** Claude takes on a role: Muse, Critic, Librarian, Scribe or Devil's advocate. A five-step ladder sets how much it may suggest. Even the top step only suggests: nothing acts on its own.

[[shot:ai-muse-deck]]

[[shot:ai-muse-box]]`,
    },
    {
      id: 'ai-weaves',
      title: 'Weaves: signed-off pipes that travel',
      body: `When a pipe works, choose **Save as a weave** in the Pipes side panel and give it a name and a purpose. Saving again with the same name makes a new version.

# Sign-off
In **AI › Weaves**, an AI lead or an org admin **signs off** a weave before anyone else can use it. A sign-off is for one version only. Change the pipe and the weave needs signing again.

[[shot:ai-weaves]]

# Where a signed weave can go
- **The command box:** tick *In the command box*. Then type its name, a colon and your words on Home. It opens on the Pipes canvas with your words in, and nothing is sent until you press Play.
- **Rhizome's rack:** tick *As a module in Rhizome's rack*. A **Weave** module runs it on the findings cabled into it, and keeps the answer as findings marked *made with AI*. It shows as out of date when its input changes.
- **Teach:** the **Weave (Claude)** block. See the next page.

Each place keeps a copy of the version that was signed, so a later edit never reaches people until someone picks the new version up.

[[shot:ai-command-weave]]`,
    },
    {
      id: 'ai-teach',
      title: 'AI in Teach courses, and the warning triangle',
      body: `The **Weave (Claude)** block lets learners send their own words through a signed weave to Claude. What they type leaves your course, so the block is careful.

It runs only when all of these are true:
- It uses a **signed-off** weave, and keeps a copy of that version.
- The author has ticked **I understand learners' text goes to Claude**.
- The course's **Claude switch** is on. It's one switch for the whole course, and it stops every Weave block at once.
- The course has **asks left** under its cap (200 by default). Dashi's server counts each ask, and they also count against your organisation's allowance.
- On an **open course**, or a cart copied from the Lyceum, an **AI lead has signed it off again** for open use.

Learners see a standard notice before they type, and can choose not to use it. Names, emails and phone numbers are always masked before anything is sent. The checks stop you publishing until the block is ready.

[[shot:ai-teach-weave]]

[[shot:ai-learn-weave]]

# The warning triangle
A yellow **warning triangle** marks anything in Teach that is AI, or has AI in it:
- the block on the timeline, in **This course** and in the Blocks tray;
- a pack, on the timeline, in the Packs tray and in its drawer;
- a course card, with a line saying how many blocks send learners' words to Claude;
- carts on the **Lyceum**, so anyone copying one knows before they do.

A block counts as AI if it's a Weave block, or if it links to something in the AI plugin.

[[shot:ai-triangle]]

# Sharing on the Lyceum
A shared cart takes its weave with it only if it was signed off for open use. The author's tick and the open-use sign-off never travel: a copy needs its own organisation's tick and its own AI lead's sign-off.`,
    },
    {
      id: 'ai-limits',
      title: 'What the AI tools don’t do',
      body: `We'd rather you knew the limits.

- **They don't make you compliant.** temperAI helps you write, apply and show your AI rules. Whether that meets a law or a standard is for you and your advisers to judge. Dashi isn't certified for any of them.
- **Claude can be wrong.** That's why answers are marked *made with AI*, flags and facts are listed, and a person signs weaves off.
- **Masked words still leave Canada.** Your Dashi data lives in Toronto. What goes to Claude goes, masked, to Anthropic's servers, which may be outside Canada.
- **Masking can miss things.** It catches names, emails, phone numbers and the like. It can miss a detail that identifies someone only in context.
- **A ready Weave block is a door.** Someone who calls Dashi's address directly can send their own words through a ready block. Those asks are still capped, masked, checked and recorded, but they aren't tied to the weave's own flow. The course switch closes the door at once.`,
    },
  ],
};
