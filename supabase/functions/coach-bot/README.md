# coach-bot Edge Function

A coach messages the bot privately: `/week` and `/next` show their own days, `/name` changes who they are. It uses the
same bot, token and group as [send-roster](../send-roster/README.md) and shows the roster **last sent** to the group.

## Set it up (once)

1. Run `sql/13_roster_sends.sql` and `sql/14_coach_telegram.sql`.
2. In the Telegram group, make the bot an **admin** and leave the rights as Telegram suggests them. Without it, Telegram may
   not tell the bot who is in the group. In a small, older group, changing single rights can give the group a new id.
3. Deploy, from this repo's folder:

   ```bash
   npx supabase functions deploy coach-bot send-roster
   ```

4. Connect it to Telegram. Repeat this whenever the bot's token changes:

   ```bash
   curl.exe -X POST https://kfqaaehcjqzfqxhmtskg.supabase.co/functions/v1/coach-bot/setup
   ```

   The answer should be `{"connected":true,"menu":true,"groupAdmin":true}`.
5. Press **Send to coaches** once for the current week, so the bot has something to show.

## Good to know

- Only people in the coaches' group get answers, checked on every message. In the group itself the bot stays silent.
- Coaches come from Coach Profiles; someone removed there has to be brought back before the bot answers them.
- "I can't look up the coaches' group", or `groupAdmin` stays `false`: the bot isn't an admin of the group, or the group has a
  new id. In that case **Send to coaches** shows the new id; put it in the secret `TELEGRAM_CHAT_ID`.
- Verify JWT is off (see `supabase/config.toml`): Telegram can't sign in, so `bot.js` checks a code worked out from the
  bot token instead.
- While connected, Telegram no longer answers `getUpdates`. Moving to another group disconnects it first, so do step 4
  again afterwards.
