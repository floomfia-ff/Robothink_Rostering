# Auto-Generate Fair Travel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auto-Generate shares long trips out fairly, can bring in a nearer intern from WCP, and asks "Start fresh" or "Fill gaps only" on a week that already has coaches.

**Architecture:** Only step 4 (trades) of `autoFill` in `src/lib/roster.js` changes; steps 0 to 3 stay. A new pure helper empties a week for a fresh run. The site's one confirm window gains an optional second answer, which the Auto-Generate button passes on.

**Tech Stack:** React 19, Tailwind 4, plain Node assert tests (`npm test`), oxlint, Vite.

**Spec:** `docs/superpowers/specs/2026-12-23-auto-generate-fair-travel-design.md`

## Global Constraints

- No change under `supabase/` or `sql/`, and nothing saved to the live database while testing.
- Who goes changes; how many coaches each school gets does not.
- Never traded: fixed coaches at their school, coaches kept at WCP by a rule, coaches placed by hand, an intern with a part-timer. No school loses its Advanced or Intermediate coach.
- No new dependency.
- Button names, exactly: `Cancel`, `Fill gaps only`, `Start fresh`.
- Do not commit or push. The user decides when; work stays in the working tree on `main`.

## Review Focus

1. A coach or school with no trip time: they are never part of a trade, and nothing becomes `NaN`. (Task 1)
2. An intern who is OFF, or kept at WCP by a centre rule, is never pulled out to a school. (Task 1)
3. Part-timers after Start fresh: they are filled again on the days they were picked for, not turned to X. (Task 2)
4. Shadows and OTHERS survive Start fresh, and a week holding only those is treated as empty (no pop-up). (Task 2)
5. Escape or a click outside the pop-up changes nothing. (Task 3)

---

### Task 1: Fairer trades

**Files:**
- Modify: `src/lib/roster.js` (`autoFill`, step 4 and its header comment)
- Modify: `README.md` (step 4 of "How Auto-Generate decides"), `docs/API_CONTRACT.md` ("Coach count" row)
- Test: `src/lib/roster.test.js`, after the "two coaches trade" test, using its `fresh()`, `kids(block, n)` and `freeMon(week)`

**Interfaces:**
- Produces: `autoFill(week, coaches, travel, rules)`, signature unchanged.

- [ ] **Step 1: Write the failing tests**

Shared set-up: one Monday school with 6 students (2 coaches), the other `noLesson`; interns A Advanced 10 min, I Intermediate 40 min, B Beginner 58 min. Today it picks A and B, because a second strong coach at a school is avoided.

```js
assert.deepEqual(ids(school), [A, I], 'the nearer intern at WCP replaces the farther one')
// same set-up, one change each; B stays:
assert.deepEqual(ids(school), [A, B], 'no trip time: no trade')            // I missing from travel
assert.deepEqual(ids(school), [A, B], 'kept at WCP by a rule: no trade')   // I fixed at WCP on mon
assert.deepEqual(ids(school), [A, B], 'OFF: no trade')                     // I off on mon
assert.deepEqual(ids(school), [A, B], 'placed by hand: no trade')          // B in the school beforehand
// two interns F and G, one school with 3 students on mon and on tue, both off on wed.
// mon: F 60, G 90. tue: F 50, G 55.
assert.deepEqual([ids(mon), ids(tue)], [[F], [G]], 'whoever travelled Monday is spared Tuesday')
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL on 'the nearer intern at WCP replaces the farther one'.

- [ ] **Step 3: Replace step 4 in `autoFill`**

Before the day loop, `spent` holds each coach's weekday minutes so far, starting at 0. On weekdays, the spots that may trade are this run's `placed` coaches plus everyone left in `free` (at WCP, a trip of 0). For two spots of the same employment type, x at `a` and y at `b`:

```js
const sq = (id, t) => (spent[id] + t) ** 2
// all four trip times known, and the week gets fairer
const fairer = sq(x, trip(x, b)) + sq(y, trip(y, a)) < sq(x, trip(x, a)) + sq(y, trip(y, b))
```

Keep the existing `cover` / `kept` check for real schools and undo the trade when it fails. Repeat until no trade is found; each one lowers the sum, so it ends. Then add every weekday school placement with a known time, hand-placed included, to `spent`. Remove `worth`.

- [ ] **Step 4: Run `npm test`.** Expected: every line ends in "passed" or "ok". Matin's Monday 16 Nov, Tuesday 17 Nov and "two coaches trade" tests must pass unedited; if one fails, stop and show the user.

- [ ] **Step 5: Update the README and API contract** to say that interns waiting at WCP can trade, and that a trade must lower the sum of squared weekly travel minutes.

---

### Task 2: Start fresh

**Files:**
- Modify: `src/lib/roster.js`, next to `clearCoaches`
- Test: `src/lib/roster.test.js`

**Interfaces:**
- Produces: `startFresh(week): void` (mutates a clone) and `hasCoaches(week): boolean`.

- [ ] **Step 1: Write the failing tests** on a copy of `weeks[0]` with one Shadow added to a Monday school

```js
assert.equal(R.hasCoaches(w), true)
R.startFresh(w)
assert.equal(R.hasCoaches(w), false, 'only Shadows and OTHERS left counts as empty')
assert.ok(shadowStillThere && othersUnchanged && availabilityUnchanged)
// a part-timer placed on a day is placed again that day
R.autoFill(w, coaches, {}, [])
assert.ok(R.placementOf(w.days[ptDay], ptId), 'part-timer filled again on their day')
// a rule added to a filled week
assert.deepEqual(R.ruleWarnings(filledThenFreshWithRule, coaches, [newRule]), [], 'Start fresh follows a new rule')
assert.deepEqual(placements(filledAgainWithoutFresh), placements(filled), 'Fill gaps moves nobody')
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, `R.hasCoaches is not a function`.

- [ ] **Step 3: Implement both.** `startFresh` removes every coach whose role isn't `shadow` from blocks whose kind isn't `other`, and touches nothing else. `hasCoaches` is true when such a coach exists.

- [ ] **Step 4: Run `npm test`.** Expected: all pass.

---

### Task 3: The pop-up

**Files:**
- Modify: `src/components/ConfirmDialog.jsx`, `src/components/ConfirmProvider.jsx`, `src/components/HeaderControls.jsx`, `src/context/RosterContext.jsx`

**Interfaces:**
- Consumes: `startFresh`, `hasCoaches`.
- Produces: `confirm({ …, altLabel })` resolves `true`, `'alt'` or `false`; without `altLabel` nothing changes for other callers. `ActionButton` calls `action(answer)` with what `ask` returned. `autoGenerate(answer)` starts fresh only when `answer === true`.

- [ ] **Step 1: Add the second answer.** `ConfirmDialog` takes `altLabel` and `onAlt` and draws a neutral bordered button between Cancel and the confirm button; the row may wrap. Focus still starts on Cancel.

- [ ] **Step 2: Add `askGenerate`** to the header. When `hasCoaches(week)` is false it returns `'alt'` with no window. Otherwise:
  - title: `This week already has coaches`
  - body: `Start fresh takes them off and fills the week again, including anyone you placed by hand. Days off, No Lesson, Shadows and OTHERS stay. Fill gaps only keeps everyone where they are. Undo puts the week back.`
  - confirmLabel `Start fresh`, altLabel `Fill gaps only`

- [ ] **Step 3: Run `npm test && npm run lint && npm run build`.** Expected: tests pass, no new lint warnings, build succeeds.

- [ ] **Step 4: Try it in the browser with every non-GET request blocked.** Check:
  - Cancel, Escape and a click outside change nothing.
  - Fill gaps only moves nobody on a full week.
  - Start fresh refills it, and one Undo restores the exact week.
  - Clear coaches, Delete Week and Copy from a week still show their own two-button window.
  - An empty week generates with no window, and the console has no errors.

- [ ] **Step 5: Show the user** the week before and after with total and highest travel minutes, now from the real OneMap times. Ask before committing.
