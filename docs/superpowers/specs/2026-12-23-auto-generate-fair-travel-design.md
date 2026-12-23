# Auto-Generate: short trips, shared fairly

Status: waiting for approval. First of three jobs: Auto-Generate, then live updates, then the UI.

## Why

Auto-Generate should be pressed once and barely fixed by hand afterwards. Today it falls short:

- Pressing it again changes nothing, so new rules and stations are ignored until the coaches are cleared.
- A nearer coach can sit at WCP while someone else travels far, because only placed coaches may trade.
- The same people get the long trips: in a rebuilt November week, one coach travelled 231 minutes and another 58.

The aim, as decided: **short but shared**. Keep trips short, but take turns on the far schools.

## What changes

**1. Fairer trades (weekdays).** The current steps stay: rules first, then Advanced / Intermediate cover, then
filling by class size. Only the trading step at the end of each day changes:

- Interns waiting at WCP can trade too. Waiting at WCP counts as no trip.
- A trade happens when it makes the week fairer: it lowers the sum of each coach's weekly travel minutes squared,
  so 30 more minutes counts for more on someone who has already travelled a lot. Days are done Monday to Friday,
  each one knowing the minutes already travelled that week.
- Still never traded: fixed coaches, coaches kept at WCP by a rule, coaches placed by hand, an intern with a
  part-timer. No school loses its Advanced or Intermediate coach.
- No trade when a trip time is unknown.

**2. Pressing it on a week that already has coaches asks first.**

- **Start fresh:** takes coaches off and fills the week again. Keeps days off, No Lesson, Shadows and OTHERS,
  because Auto-Generate can't recreate those.
- **Fill gaps only:** keeps everyone where they are, as today.
- **Cancel.** An empty week skips the question. Undo puts the week back either way.

## Must not happen

- Any change to the database, the backend or saved weeks.
- Different numbers of coaches per school: this changes who goes, not how many.
- A rule on the Rules page being ignored.

## Not included

- WCP or DV by distance on weekends: there are no travel times to them, and adding them changes the database.
- Travel carried over from earlier weeks: each week starts from zero.
- Part-timers without a station: someone needs to fill those in on Coach Profiles.

## Approaches

- **Improve what's there (picked).** Average most-travelled coach over 150 made-up teams: 200 down to 175 minutes.
  Small change, keeps the existing rules.
- **Replace the picker** with one that checks every combination per day. Best total on the rebuilt week (1,355
  against 1,384 minutes) but no fairer over the made-up teams (176), and it rewrites logic still being tuned.

Trip times in these figures were estimated from station distances, not taken from OneMap.

## Checks

- A nearer intern at WCP replaces a farther one at a school.
- The coach with the most minutes so far doesn't get the next long trip when a fair trade exists.
- Fixed, hand-placed and centre-rule coaches don't move; level cover and coaches per school stay the same.
- Start fresh applies a new rule and keeps Shadows, OTHERS and days off; Fill gaps moves nobody.
- Existing tests for the old trading rule are updated only where this design changes the answer.
- Tried in the browser with saving blocked before anything is pushed.

## Left to the builder

Wording of the pop-up beyond the button names, and how it fits the site's existing confirm window.
