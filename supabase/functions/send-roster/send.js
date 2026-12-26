// Posts the roster picture to the coaches' Telegram group. Plain web APIs only, so `npm test` can run it with a pretend
// Telegram; index.ts plugs in the real one.
//
// The bot token is part of every Telegram address. Never log or return an address, or an error that may quote one.

const ALLOWED_ORIGINS = ['https://robothink-rostering.vercel.app', 'http://localhost:5173']
const MAX_BYTES = 10 * 1024 * 1024 // Telegram's own limit for a photo
const isPng = async (file) => (await file.slice(0, 8).text()).endsWith('PNG\r\n\x1a\n')
const WEEK = /^\d{4}-\d\d-\d\d$/
const MAX_WEEK = 500_000 // characters; a real week is about 10,000
const LABEL = /^\d{1,2}-[A-Z][a-z]{2} to \d{1,2}-[A-Z][a-z]{2}$/ // "21-Dec to 27-Dec", as the site writes a week

// The week in the picture, kept so the site can show what was sent and whether it changed since.
const readWeek = (text) => {
  if (typeof text !== 'string' || text.length > MAX_WEEK) return null
  try {
    const { id, days, availability, leave = {} } = JSON.parse(text)
    return WEEK.test(id) && Array.isArray(days) && days.length === 7 && availability && typeof availability === 'object' && leave && typeof leave === 'object' ? { id, days, availability, leave } : null
  } catch {
    return null
  }
}

const message = (label, update) =>
  update
    ? `🔄 <b>Updated roster for ${label}</b>\nPlease use this one instead of the last.\n* Lead Coach, # Shadow`
    : `📅 <b>Roster for ${label}</b>\n* Lead Coach, # Shadow`

export async function handle(req, { env, fetch }) {
  const origin = req.headers.get('origin')
  const headers = {
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
    ...(ALLOWED_ORIGINS.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
  }
  const reply = (body, status = 200) => Response.json(body, { status, headers })
  const fail = (error, status) => reply({ error }, status)
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers })
  if (req.method !== 'POST') return fail('Only POST is supported.', 405)

  // Same gate as the roster function: the auth server checks the token, and only admins get through.
  const token = req.headers.get('Authorization')?.replace('Bearer ', '')
  if (!token) return fail('Sign in to send the roster.', 401)
  let user
  try {
    const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env('SUPABASE_SERVICE_ROLE_KEY') },
    })
    user = res.ok ? await res.json() : null
  } catch {
    return fail("Couldn't check your sign-in. Nothing was sent; try again.", 502)
  }
  if (!user) return fail('Sign in to send the roster.', 401)
  if (user.app_metadata?.role !== 'admin') return fail('Admins only.', 403)

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  const label = form?.get('label')
  if (typeof label !== 'string' || !LABEL.test(label)) return fail('The week is missing or in an unexpected format.', 400)
  if (!(file instanceof Blob) || file.size > MAX_BYTES || !(await isPng(file))) {
    return fail('The roster must be a PNG picture of up to 10 MB.', 400)
  }
  // A page loaded before this shipped sends no week: its roster still goes out, just without a note of it.
  const week = form.has('week') ? readWeek(form.get('week')) : undefined
  if (week === null) return fail('The week is missing or in an unexpected format.', 400)

  const bot = env('TELEGRAM_BOT_TOKEN')
  if (!bot) return fail("The bot isn't connected yet: add TELEGRAM_BOT_TOKEN to the function's secrets in Supabase.", 503)
  const telegram = async (method, body) => (await fetch(`https://api.telegram.org/bot${bot}/${method}`, { method: 'POST', body })).json()
  const refused = (answer) => {
    if (answer.error_code === 401 || answer.error_code === 404) return fail("Telegram didn't accept the bot's token: check TELEGRAM_BOT_TOKEN in Supabase.", 502)
    const moved = answer.parameters?.migrate_to_chat_id // Telegram gives a group a new id when it is upgraded
    if (moved) return fail(`The group has a new id: set TELEGRAM_CHAT_ID to ${moved} in Supabase.`, 502)
    return fail(`Telegram said no: ${answer.description ?? 'unknown reason'}`, 502)
  }

  const chat = env('TELEGRAM_CHAT_ID')
  if (!chat) {
    try {
      await telegram('deleteWebhook') // while coach-bot is connected, getUpdates is refused; its README says to connect again
      const answer = await telegram('getUpdates')
      if (!answer.ok) return refused(answer)
      const groups = new Map()
      for (const update of answer.result) {
        const from = (update.message ?? update.my_chat_member)?.chat
        if (from?.type === 'group' || from?.type === 'supergroup') groups.set(from.id, from.title)
      }
      if (!groups.size) return fail('No group found yet: send /start in the Telegram group, then try again. Nothing was sent.', 503)
      const list = [...groups].map(([id, title]) => `${id} (${title})`).join(', ')
      return fail(`One step left: set TELEGRAM_CHAT_ID in Supabase to the group's id: ${list}. Nothing was sent.`, 503)
    } catch {
      return fail("Telegram couldn't be reached. Nothing was sent; try again.", 502)
    }
  }

  const body = new FormData()
  body.append('chat_id', chat)
  body.append('caption', message(label, form.get('update') === 'true'))
  body.append('parse_mode', 'HTML')
  body.append('photo', file, `Roster ${label}.png`) // a photo shows in the chat; a document has to be opened
  try {
    let answer = await telegram('sendPhoto', body)
    const moved = answer.parameters?.migrate_to_chat_id // refused because the group has a new id: nothing was sent yet
    if (moved) {
      body.set('chat_id', moved)
      answer = await telegram('sendPhoto', body)
    }
    if (!answer.ok) return refused(answer)
  } catch {
    return fail("Telegram didn't answer. It may still have arrived, so check the group before sending again.", 502)
  }

  // It is in the group now, so a failure from here on must never read as "not sent".
  const sentAt = new Date().toISOString()
  const note = () => fetch(`${env('SUPABASE_URL')}/rest/v1/roster_sends?on_conflict=week_id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`, apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
      'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({ week_id: week.id, sent_at: sentAt, roster: { days: week.days, availability: week.availability, leave: week.leave } }),
    signal: AbortSignal.timeout(8000), // the page waits 60 seconds in all
  }).then((res) => res.ok, () => false)
  // Just after waking, the database can refuse its key for about a second (see the roster function), so it is tried twice.
  const noted = week && ((await note()) || (await new Promise((r) => setTimeout(r, 1000)), await note()))
  return reply({ sent: true, sentAt: noted ? sentAt : null })
}
