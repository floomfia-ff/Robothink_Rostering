# A coach asks the bot for their own week

Status: approved 24 December 2026 ("Yes, build it").

## Why

The group gets the whole roster as a picture. A coach wants just their own days: which school, when, with whom, and
where to be on days without a preschool.

## What it does

- In a private chat with the bot, `/week` and `/next` answer with the coach's own seven days.
- The first time, the coach taps Intern or Part-timer, then their name; the bot remembers it. `/name` changes it.
- It answers only people who are in the coaches' group, checked on every message.
- It shows the roster last sent to the group, never unfinished changes. A week not sent yet says so.
- In the group itself it stays silent.

## Approaches

1. **Coaches tap their own name, group members only (picked).** No work for the admin. Someone could tap another
   name, but would only see what the group's picture already shows.
2. A personal link per coach: exact, but the admin has to hand out about twenty links.
3. Matching Telegram names or numbers to coaches: names differ, and numbers would have to be collected.

## How it works

- A function of its own, `coach-bot`, that Telegram calls for each message. Telegram proves itself with a code worked
  out from the bot token, so there is no extra secret to set.
- Reads `roster_sends` (what was sent) and `coaches`. Keeps Telegram account -> coach in `coach_telegram` (`sql/14`).
- The bot must be an admin of the group: Telegram only then guarantees it can look up members.

## Not included

- Reminders or messages the bot starts by itself.
- Addresses, student numbers and builds.
- Changing anything on the roster from Telegram.
