/**
 * Help for the Ecosystem mapper refresh: loops, the new lenses, roles,
 * power and interest, then and now, what if, and facilitation. Its own file
 * so library.js stays readable; the library puts it at the top (HELP_ADDED
 * 'mapper-tools').
 */
export const MAPPER_TOOLS_HELP = {
  id: 'mapper-tools',
  title: 'Systems tools in the mapper',
  icon: 'mapper',
  blurb: 'Feedback loops, the Iceberg and Three Horizons, roles and power, then and now, what if someone left, and running a live session with a group.',
  pages: [
    {
      id: 'mapper-loops',
      title: 'Feedback loops',
      body: `Give a link a sign in the Inspector, under **Effect**:
- **+ Same**: more here means more there.
- **− Opposite**: more here means less there.

The **Loops** section in the side nav lists every way round the map that comes back to where it started. Count a loop's − links: an even number makes it **reinforcing (R)**, it grows or shrinks on itself; an odd number makes it **balancing (B)**, it pulls back towards a level.

Choose a loop to light it on the board, and give it a name and a note. Loops with links that have no sign yet are listed apart, so you can see what's still to decide.`,
    },
    {
      id: 'mapper-lenses-roles',
      title: 'Iceberg, Three Horizons and roles',
      body: `# Two more lenses
- **Iceberg**: events above the waterline, then patterns, structures and mental models below it.
- **Three Horizons**: today's system, the transition, and the future we want, with time running left to right.

Every lens shares one depth scale, so actors land at the matching level when you switch.

# Roles
In the Inspector, mark an actor as a **Convener**, **Funder**, **Connector** or **Gatekeeper**. Roles hang under the card as small chips.

# Power and interest
**Views → Power and interest** opens a grid in a tray. Drag names onto it, or press **Place from roles** for a first guess, then adjust. Arrow keys nudge a name. The map itself doesn't move.`,
    },
    {
      id: 'mapper-then-now',
      title: 'Then and now, and what if',
      body: `# Then and now
**Views → Then and now** saves a snapshot of the map when you choose to, for example "Before the summit". Compare any snapshot with the map now or with another snapshot: what's new, what changed and what's gone. **Show on the board** marks new items green and changed ones amber.

# What if they left?
Choose an actor and press **What if they left?** in the Inspector (or **What if this link broke?** for a link). Nothing is deleted. Dashi says who would be cut off, how much of the network goes through them, and who would carry more, and marks it on the board.`,
    },
    {
      id: 'mapper-facilitate',
      title: 'Running a live session',
      body: `Open the map, then **Facilitate → Start a live session**. Members of your organisation who open the map join straight away and see **Live** at the top of the board.

# While it runs
- Everyone's changes show for everyone within a moment. Others' moves glide into place; a note you're holding never moves under you.
- A dashed outline with a name shows what each person has chosen.
- If two people change the same thing, the last change wins. No one is asked to reload or choose a version.

# The facilitator's controls
- **Follow me**: everyone's view follows yours. Touching the board steps out.
- **Spotlight the selection**: the rest of the map steps back.
- **Pause changes**: the map holds still while you talk it through.
- **Timed round**: a few minutes on the clock. **Add only** lets people add notes and edit only their own. **Anonymous** hides who added what from everyone, you included.
- **End the session**: Dashi offers to save a then-and-now snapshot first.

Guests from outside your organisation can't join live sessions yet.`,
    },
  ],
};
