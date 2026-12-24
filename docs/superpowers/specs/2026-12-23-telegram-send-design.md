# Send the roster to coaches on Telegram

Status: approved 23 December 2026 ("Yes, PDF only"). Built in the same session.

Changed 24 December 2026: it is sent as a photo, not a PDF, so coaches see it in the chat without opening a file.
The PDF wrapper (`src/lib/pdf.js`) is gone. Everything else below still holds.

## Why

Coaches get the week's roster by hand today. One button should post it to their Telegram group, and post it again when
it changes.

## What it does

- **Send to coaches**, next to Export, sends the week on screen.
- A pop-up asks **Send roster**, **Send as update** or **Cancel**. The admin says which it is, so nothing has to be stored.
- The group gets one PDF, drawn from the same layout as the Excel export, with the week in the message.
- It can't be pressed while changes are unsaved, and the pop-up warns when the lesson plan couldn't be read.

## Approaches

1. **A small backend function of its own (picked).** It holds the bot token and passes the PDF on. The roster function
   is not touched or redeployed.
2. The token in the website: anyone could read it there and post as the bot.
3. Building the file on the backend: needed for sending by itself every week, but a much bigger job.

## How it works

- The browser draws the roster picture it already makes for Copy Picture and wraps it in a one-page PDF. No new
  dependency.
- `supabase/functions/send-roster` accepts a PDF of up to 10 MB from a signed-in admin. It writes the message and the
  file name itself, so the page can't make the bot say anything else.
- Secrets: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`. Without the second it answers with the ids of the groups the bot
  is in, so nobody has to open an address with the token in it.
- The token never appears in an answer or a log.

## Not included

- Sending by itself every week.
- A link to the roster: coaches would only see the admin sign-in. A view-only page would be its own job.
- Private messages to each coach.
- No database change.
