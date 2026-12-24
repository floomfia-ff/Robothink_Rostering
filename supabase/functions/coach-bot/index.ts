// Edge Function "coach-bot": answers coaches who message the Telegram bot privately. All of it is in bot.js.
import { handle } from './bot.js'

Deno.serve((req) => handle(req, { env: (key: string) => Deno.env.get(key), fetch, now: new Date() }))
