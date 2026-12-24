# send-roster Edge Function

Posts the week's roster as a picture to the coaches' Telegram group when an admin presses **Send to coaches**. After
Telegram accepts it, it notes what was sent in `roster_sends` (`sql/13_roster_sends.sql`), so the site can show whether
a week was sent and whether it changed since.

## Set it up (once)

1. In Telegram, send `/revoke` to @BotFather and pick the bot. It answers with a new token; the old one stops working.
2. In Supabase, open **Edge Functions -> Secrets** and add `TELEGRAM_BOT_TOKEN` with the new token.
   Never put it in this repo, in a `VITE_` variable or in a chat.
3. Deploy, from this repo's folder. Only this function changes, the roster one is left alone:

   ```bash
   npx supabase login
   npx supabase functions deploy send-roster
   ```

4. In the Telegram group, send `/start`.
5. On the roster, press **Send to coaches**. Nothing is sent yet: the page shows the group's id, a number like `-1001234567890`.
6. Add that number as the secret `TELEGRAM_CHAT_ID`, minus sign included.
7. Press **Send to coaches** again. The picture arrives in the group.

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

## Good to know

- Only signed-in admins can send; `send.js` checks that itself, so Verify JWT stays off (see `supabase/config.toml`).
- To move to another group: delete `TELEGRAM_CHAT_ID`, add the bot to the new group and repeat steps 4 to 7. Then connect
  [coach-bot](../coach-bot/README.md) again (its step 4).
- Any change to `send.js`, the message wording included, needs a redeploy (step 3). Pushing only updates the site.
- "No answer from the sender" on the first try usually means the function isn't deployed yet.
