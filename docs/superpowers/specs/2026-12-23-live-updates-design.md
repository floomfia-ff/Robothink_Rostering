# Live updates: everyone sees changes without reloading

Status: approved 23 December 2026. Second of three jobs: Auto-Generate (done), live updates, then the UI.

## Why

Changes save themselves, but other admins only see them after a reload. Two people working on the same week find out
through a refused save ("Someone else saved this week… Reload the page"). The aim: when one admin changes something,
everyone else with the site open sees it within a couple of seconds.

## Approaches

1. **Instant ping, then fetch again (picked).** Small, website only. Two people editing the same week in the same
   second or two: the slower one has to redo that change.
2. Ping plus merging edits to different schools. Nobody redoes anything, but it is a lot more code in the saving
   part, the riskiest place for bugs. Can be added later.
3. Asking the server every 30 seconds. Simplest, but not live, and it calls the server all day.

Listening to the database directly was ruled out: it needs database changes.

## How it works

**Sending.** After the server accepts any change (a week, coach, venue, rule, travel times, a delete or a restore),
the site sends an empty "something changed" message through Supabase to the other open tabs.

**Receiving.** Another tab reads the whole roster again and swaps it in. On the real roster this takes about 0.65
seconds, no slower than reading one week, so there is one way to refresh and not one per kind of change. Several
messages close together cause one refresh.

- You stay on the same tab and the same week, including an older week you opened. If someone deleted that week, you
  move to the current one and a note says so.
- The save status says `Updated with the latest changes`. Nothing happens at all when the roster is unchanged.
- It waits while you are in the middle of something: unsaved changes, dragging a coach, an open coach picker or
  pop-up, or a server call still running. It refreshes as soon as you finish.
- If you change something while the refresh is loading, the refresh is thrown away and done again after your save.

**Missed messages.** A tab also refreshes when its connection comes back, and when you return to it after it was
hidden for a minute or more. That also picks up changes made on the feedback site and in the lesson plan sheet,
which send no message.

**Both changed the same week.** The server already refuses the second save, and that stays. The message becomes
`Someone else changed this week at the same time, so your last change isn't saved.` with a `Load latest` button. Your
screen stays as it is until you press it, so unsaved work never disappears on its own. After pressing it, you make
your change again.

**Undo.** Undo and redo steps are cleared when someone else's changes come in. They hold whole weeks, so an old step
could wipe out the other person's work.

**If live messages stop working,** the site behaves as it does today: saving and loading don't depend on them.

## Safety

- No change to the database, the backend function or Supabase settings.
- The message is empty. Anyone holding the site's public key could listen or send one, but would learn only that
  something changed, and could only make tabs refresh. Refreshes are limited to one every 5 seconds per tab (each one also reads the lesson plan sheet, which Google limits per minute). Reading the
  roster still needs an admin sign-in.
- The free plan allows 2 million messages a month; a handful of admins will use a tiny part of that.

## Not included

- Who made the change, or who else is online. That needs private messages, which need a database change.
- Merging two people's edits to the same week.
- Seeing someone's change before it is saved.

## Limits

- A tab opened before this goes live has to be refreshed once to join in.

## Checks

- Tests for when a refresh may happen, what it keeps on screen, and a refresh that arrives during an edit.
- Two tabs side by side on a made-up roster: a change in one shows in the other; a drag, an open picker and unsaved
  changes hold it back; both editing one week shows `Load latest` and loses nothing until it is pressed.
- One check against the real site's messaging with saving blocked.
