// Edge Function "send-roster": posts the roster picture to the coaches' Telegram group. All of it is in send.js.
import { handle } from './send.js'

Deno.serve((req) => handle(req, { env: (key: string) => Deno.env.get(key), fetch }))
