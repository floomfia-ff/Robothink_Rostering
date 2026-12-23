# Live Updates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When one admin saves a change, every other open tab shows it within a couple of seconds, without a reload and without losing anyone's unsaved work.

**Architecture:** After any accepted change the site sends an empty Supabase Broadcast message. A tab that hears one marks itself stale, waits until its admin is not in the middle of something, reads the whole roster again and swaps it in. The server's existing stamp check stays the only guard against overwriting.

**Tech Stack:** React 19, supabase-js 2 (already installed, Broadcast on a public channel), Vite, plain Node assert tests (`npm test`), oxlint.

**Spec:** `docs/superpowers/specs/2026-12-23-live-updates-design.md`

## Global Constraints

- No change under `supabase/` or `sql/`, no Supabase setting changed, no new dependency.
- The message payload is `{}`: no names, ids or week.
- At most one refresh every 5 seconds (2 in the first version; raised after review). A failed refresh is tried again after 10 seconds.
- A tab hidden for 60 seconds or more refreshes when it is shown again.
- Exact copy: note `Updated with the latest changes`; note `That week was deleted, so this is the current one`; conflict `Someone else changed this week at the same time, so your last change isn't saved.`; button `Load latest`.
- Unsaved work is only ever dropped by pressing `Load latest`.
- Nothing is saved to the live database while testing.
- Do not commit or push. The user decides when; work stays in the working tree on `main`.

## Review Focus

1. An edit made while a refresh is loading: the refresh is thrown away, the edit is saved, then the refresh runs again. (Task 3)
2. Switching week while a refresh is loading: the admin stays on the week they switched to. (Task 3)
3. An older week (a light stub in the first load) that is open during a refresh: it stays open and complete. (Task 1)
4. An Undo step from before a refresh never comes back and never saves an old copy of a week. (Task 3)
5. Live messages failing to connect: loading, editing and saving work exactly as before, with no error shown. (Task 2)

---

### Task 1: Read the roster again without disturbing saves

**Files:**
- Modify: `src/lib/api.js`
- Test: `src/lib/api.test.js`

**Interfaces:**
- Produces: `fetchRoster(openId?: string): Promise<Roster>` reads everything and leaves the save baseline alone; when `openId` is an archived stub in the reply, it is swapped for `loadWeek(openId)`.
- Produces: `adoptRoster(roster: Roster): void` makes a clone of it the save baseline.
- Produces: `isNews(roster: Roster): boolean`, true when it differs from the save baseline (compared as JSON).
- Produces: errors thrown by `request` carry `status` (the HTTP status).
- `loadRoster()` keeps its behaviour: fetch, then adopt.

- [ ] **Step 1: Write the failing tests** in `src/lib/api.test.js`. Extend the fake server so `GET /` can include `{ id: 'old', archived: true }` and `GET /weeks/old` returns `{ id: 'old', days: [], updatedAt: null }`.
  - right after a save, `isNews(await api.fetchRoster())` is `false`
  - another admin saves (stamp and `v` change): `isNews(fresh)` is `true`, and a save made before `adoptRoster(fresh)` still rejects with `status === 409`
  - after `adoptRoster(fresh)`, an edit of `fresh.weeks` saves
  - `fetchRoster('old')` returns that week with `days` and without `archived`; `fetchRoster()` leaves the stub
- [ ] **Step 2: Run** `node src/lib/api.test.js`. Expected: FAIL, `api.fetchRoster is not a function`.
- [ ] **Step 3: Implement** the three functions and `status` on the error.
- [ ] **Step 4: Run** `node src/lib/api.test.js`. Expected: `saving: all checks passed`.

### Task 2: Send and hear "something changed"

**Files:**
- Create: `src/lib/live.js`
- Modify: `src/lib/api.js` (`request`)
- Test: `src/lib/api.test.js`

**Interfaces:**
- Produces: `listen(onChange: () => void): () => void` joins channel `roster-changes` and returns a function that stops calling `onChange`. `onChange` runs for each `changed` broadcast, and when the connection comes back (every `SUBSCRIBED` after the first).
- Produces: `ping(): void` sends event `changed` with payload `{}`. Does nothing when the channel isn't joined, and never throws.
- `request` calls `ping()` after every accepted call that isn't a GET.

One module-level channel, created on the first `listen` and kept: React's StrictMode mounts twice, and a joined channel cannot take new handlers.

- [ ] **Step 1: Write the failing tests** in `src/lib/api.test.js`, replacing `supabase.channel` (from `vite.ssrLoadModule('/src/lib/supabase.js')`) with a fake that records `send` and exposes its handlers.
  - `ping()` before any `listen` does nothing
  - the first `SUBSCRIBED` calls `onChange` 0 times, a broadcast once, a second `SUBSCRIBED` once more
  - listening twice creates one channel; after stopping, `onChange` is not called
  - an accepted PUT sends `{ type: 'broadcast', event: 'changed', payload: {} }` once; a GET and a refused PUT send nothing
  - a `send` that rejects does not make the save fail
- [ ] **Step 2: Run** `node src/lib/api.test.js`. Expected: FAIL, `/src/lib/live.js` can't be loaded.
- [ ] **Step 3: Implement** `src/lib/live.js` and the call in `request`.
- [ ] **Step 4: Run** `node src/lib/api.test.js`. Expected: `saving: all checks passed`.

### Task 3: Refresh the screen at a calm moment

**Files:**
- Modify: `src/context/RosterContext.jsx`, `src/components/SaveStatus.jsx`
- Modify: `README.md` ("How it fits together": one line in the diagram, one table row for `src/lib/live.js`), `docs/API_CONTRACT.md` (the message, and what a 409 does on the page)

**Interfaces:**
- Consumes: `fetchRoster`, `adoptRoster`, `isNews`, `error.status`, `listen`.
- Produces on the context: `conflict: boolean`, `loadLatest(): Promise<boolean>`.

Behaviour the implementer cannot guess:

- **Calm** means: not `dirty`, not `busy`, not `dragging`, and no `[aria-modal="true"]` in the page (every pop-up here has it).
- While stale, check every 500 ms; refresh when calm and 5 seconds have passed since the last one. Clear the stale mark *before* fetching, so a message that arrives meanwhile counts.
- After fetching, throw the result away and mark stale again when the roster object, the open week or calm has changed since the fetch began.
- When it is news: `adoptRoster`, set the roster, clear undo and redo, clear the Auto-Generate highlights, clear `saving`, show the note. When it isn't: do nothing.
- The open week stays. If it is gone, use the same choice as the first load (the current Monday, else the last week) and show the deleted note.
- A save refused with status 409 sets `conflict` and does not start the 10-second retry. Any later save that works clears it.
- `loadLatest` goes through `run('Loading', …)`: fetch, adopt, set the roster, clear `dirty`, `conflict`, `saving`, undo and redo.
- `SaveStatus` shows the conflict text and the `Load latest` button in place of the red error.

- [ ] **Step 1: Implement** the context and `SaveStatus` changes.
- [ ] **Step 2: Run** `npm test`, `npm run lint` and `npm run build` at the same time. Expected: tests end with `saving: all checks passed` among them, lint shows no new warning in the changed files, the build succeeds.
- [ ] **Step 3: Browser check, two tabs, made-up data.** A throwaway page (deleted afterwards) fakes the roster server in `localStorage`, shared by both tabs, with the real stamp rule. Live messages are the real ones. Check, in order:
  - move a coach in tab A: tab B shows it, same week, with the note; time from edit to screen is noted
  - tab B holds back while a coach picker is open, and refreshes after it closes
  - Review Focus 1 and 2, with the fake server slowed to 1.5 seconds
  - both tabs edit one week at once: the slower shows the conflict text, keeps its screen, and `Load latest` shows the other's version; the next edit saves
  - delete the open week in tab A: tab B moves to the current week with its note
  - Undo is greyed out after an incoming change, and still works after one's own edits
  - live messages blocked: editing and saving still work
- [ ] **Step 4: Update** `README.md` and `docs/API_CONTRACT.md`.
- [ ] **Step 5: Show the user** the result and ask before committing.
