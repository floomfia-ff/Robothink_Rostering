<div align="center">

<img src="public/robothink-logo.png" alt="RoboThink" height="80" />

# RoboThink Roster Admin

**Plan each week's coaches for every RoboThink preschool and weekend programme, in one place.**

React 19 · Vite · Tailwind 4 · Supabase · OneMap

</div>

---

## What it is

RoboThink sends coaches (interns and part-timers) to preschools on weekdays and to its WCP and DV centres at
weekends. This site is where the admin builds that weekly roster:

- **Class sizes come in automatically** from the lesson plan Google Sheet, so each school shows its time slots,
  number of kids and the build they are on that week.
- **Coaches come from the shared Supabase database** (the same one the RoboThink feedback site uses), with their
  nearest MRT, intern or part-timer, and whether they can lead.
- **Auto-Generate drafts the week** using real public-transport travel times (OneMap) and the rules you set.
- **You adjust by hand**, then share it as a picture or an Excel file. Every change saves itself.

## The four sections

| Tab | What you do there |
|---|---|
| 📅 **Weekly Roster** | Pick a week, Auto-Generate a draft, drag coaches between schools (or onto another coach to swap), undo / redo, set days off, check warnings, export. |
| 👥 **Coach Profiles** | Each coach's nearest MRT, Intern / Part-timer, and level (**Beginner / Intermediate / Advanced**). *Work out travel times* fetches trip times from OneMap. |
| 📍 **Venues** | Address of each preschool and the WCP / DV bases, plus each preschool's **nearest MRT / LRT station**. Travel times run from the coach's station to the school's station (the postcode is used only when no station is set). |
| 🎚️ **Rules** | What Auto-Generate always follows: students per coach, max coaches per school, and **fixed coaches**: one card per coach listing every preschool, or centre (WCP / DV) on chosen days, they always go to. |

**Admin** links to the RoboThink feedback site, where coaches and schools are added or renamed.

## How to use it each week

1. **Open the week.** Use the ← → arrows or the week picker. **New Week** lets you pick any date and adds that
   week (Monday to Sunday). Weeks older than 8 weeks load when you open them, so the site stays fast as weeks
   pile up.
2. **Check days off and leave.** In the **Coach availability** table under the roster, click a coach's day and pick:
   working, **OFF**, **AL** annual leave, **PH** public holiday, **OIL** off in lieu, **PHIL** public holiday in lieu, or
   **X** unavailable. For half a day, first pick the half they work: AM (10am to 2pm) or PM (2pm to 6pm). Working, OFF
   and X carry into every later week for an intern; leave and half days are for that date only. Leave counts as a day
   worked in the warnings. A venue name means placed there (hover for the full name), **–** available but not placed. Part-timers who are X all week are folded away; **Show all part-timers** opens them.
3. **Click ✨ Auto-Generate Draft.** It fills the weekday schools and weekend programmes. New placements get a
   green ring so you can see what changed.
4. **Fix anything by hand.** Drag a coach chip to another school, drop it on another coach to swap the two, click a
   chip to swap, or use **+** to add someone (the list is sorted by travel time). **Find coaches** highlights one
   coach's whole week. **Undo / Redo** (or Ctrl+Z / Ctrl+Y) steps back through your edits to the open week.
5. **Check the warnings pill.** It lists things like an intern without the right days off, a Lead who isn't a
   Lead Coach, a fixed coach who couldn't be placed, or a school over the max. Warnings never block you.
6. **Share it.** **Export → Copy Picture** puts an image on the clipboard (paste it straight into WhatsApp);
   **Export → Export to Excel** downloads the sheet. **Send to coaches** posts it as a picture to the Telegram group
   (set up once, see [send-roster](supabase/functions/send-roster/README.md)).

Made a mistake? **Clear coaches** empties the week (days off stay; **Undo** brings the coaches back). **Delete Week**
hides a week and **Restore a deleted week…** brings it back. Both ask first, in the site's own confirm window.

## How Auto-Generate decides

On each weekday it fills every preschool in this order:

1. **Fixed coaches** go to their school (e.g. Kathleen → MBR East Coast). If their school has **No Lesson** that day
   (marked by hand, or a holiday on the lesson plan) they **stay at WCP** instead of being sent somewhere else; drag
   them by hand if you want them elsewhere. A coach fixed to a **centre** stays at WCP on their weekdays (never sent
   to a preschool) and joins that centre's programme at weekends, on the days you picked. For weekend days you can also pick
   the exact programme (say **WCP Coding**), so the same people get the same spot every week.
2. Each school gets a **target**: kids ÷ *students per coach* (3), rounded up, never more than the **max** (4).
   8 kids → 3 coaches, 15 kids → 4.
3. Every school gets an **Advanced** coach first (an **Intermediate** if the Advanced run out), then schools fill up
   to their target. The school with the most kids per coach always picks next and takes its **nearest free coach**,
   avoiding a second Advanced coach where one is already placed so they spread across schools.
4. **Swaps for short trips, shared fairly.** Two coaches of the same type (intern with intern, part-timer with
   part-timer) trade places when it makes the week fairer: an extra minute counts for more on whoever has travelled
   most since Monday. An intern waiting at WCP can take a farther one's place. No school loses its Advanced or
   Intermediate coach, and fixed coaches never trade. Coaches without travel times aren't traded.
5. The highest-level coach at each school becomes its **Lead** (\*). **Anyone not needed stays at WCP.** Coaches you
   placed by hand are never moved, unless you choose **Start fresh**.

On a week that already has coaches it asks first. **Fill gaps only** keeps everyone where they are. **Start fresh**
takes them off and fills the week again; days off, No Lesson, Shadows and OTHERS stay.

Interns get one weekday off (Tuesday or Wednesday) and one weekend day off; weekend coaches are split evenly between
Saturday and Sunday. All the numbers are set on the **Rules** tab.

## Run it locally

```bash
npm install
cp .env.example .env.local   # then ask Matin for the roster code and put it in VITE_ROSTER_CODE
npm run dev                  # opens on http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Start the site locally |
| `npm test` | Run the roster, lesson plan, recent-weeks and backend checks |
| `npm run build` | Build the site for deploying |

> **Heads up:** your local site talks to the **live** database, so anything you change (rules, weeks, coach
> details) is real. Try Auto-Generate on a throwaway future week and delete it afterwards.

## How it fits together

```
Browser (this site)  ──▶  Supabase Edge Function "roster"  ──▶  Supabase Postgres   (coaches, schools, weeks, rules, travel times)
                                       │
                                       ├──▶  Google Sheets   (lesson plan: kids and builds per slot)
                                       └──▶  OneMap          (public-transport travel times)

Browser  ◀──  "something changed" (Supabase Realtime, no data in it)  ──▶  every other open tab, which reads the roster again
```

| Folder | What's in it |
|---|---|
| `src/components/` | The screens: roster grid, availability table, header, coach profiles, venues, rules, top bar |
| `src/components/ConfirmProvider.jsx` | The site's one "Are you sure?" window. Call `useConfirm()` instead of `window.confirm` |
| `src/components/SearchPick.jsx` | The type-to-search picker used on the Rules tab |
| `src/lib/roster.js` | The roster rules and Auto-Generate (plain functions, tested with `npm test`) |
| `src/lib/api.js` | Every call the page makes to the backend. Also keeps the last roster in this browser, so the page opens at once and then checks with the server; it is dropped on sign-out |
| `src/lib/live.js` | Live updates: tells other open tabs that something was saved, and hears when they save |
| `supabase/functions/roster/` | The Edge Function. Deploy steps and secrets are in its [README](supabase/functions/roster/README.md). Deploy **all** its files (`index.ts`, `logic.js`, `plan.js`, `recent.js`) together |
| `supabase/functions/coach-bot/` | The bot's private replies: a coach sends `/week` or `/next` and gets their own days. Setup is in its [README](supabase/functions/coach-bot/README.md) |
| `supabase/functions/roster/plan.js` | Reads the lesson plan sheet. Kept identical to the feedback site's `supabase/functions/_shared/lessonPlan.js`: copy a parser fix to both |
| `supabase/functions/roster/recent.js` | Which weeks the first load builds in full (the last 8 and all future weeks) |
| `.github/workflows/keep-awake.yml` | Pings the roster function every 5 minutes so the first load isn't slowed by a cold start |
| `sql/` | Database changes, numbered in order. Already applied to the shared Supabase project |
| `docs/API_CONTRACT.md` | Data shapes, rules and endpoints the page expects ([open](docs/API_CONTRACT.md)) |
| `docs/superpowers/` | Design specs and implementation plans for each feature |

## Sharing the database with the feedback site

The roster and the [RoboThink feedback site](https://github.com/Shyiroh/RoboThink-Feedback) use the same Supabase
project. The roster function reads with its own service key, so the feedback site's sign-in and admin rules don't
affect it. Coaches and schools are still added or renamed on the feedback site.

## Branches

- `main`: stable code, what the live site runs.
- `backend`: backend and feature work; fast-forwarded into `main` when ready.
- `front-end-ui`: the original admin dashboard and roster UI.
