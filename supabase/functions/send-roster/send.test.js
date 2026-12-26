// The sending function against a pretend Supabase and a pretend Telegram: nothing real is contacted.
import assert from 'node:assert/strict'
import { handle } from './send.js'

const TOKEN = '123:SECRET'
const settings = { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'service', TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-100555' }
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const png = (size = 50) => new Blob([PNG, 'x'.repeat(size)], { type: 'image/png' })
const form = (fields = {}) => {
  const f = new FormData()
  for (const [k, v] of Object.entries({ file: png(), label: '21-Dec to 27-Dec', update: 'false', ...fields })) if (v !== null) f.append(k, v)
  return f
}
const seen = []
let noted = []
const call = async ({ keep = () => new Response(null, { status: 201 }), method = 'POST', token = 'admin', body = form(), env = {}, telegram = () => ({ ok: true, result: {} }), headers = {} } = {}) => {
  seen.length = noted.length = 0
  const secrets = { ...settings, ...env }
  const logged = []
  const realError = console.error
  console.error = (...a) => logged.push(a.join(' '))
  const req = new Request('https://sb.test/functions/v1/send-roster', { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: method === 'POST' ? body : undefined })
  const res = await handle(req, {
    env: (k) => secrets[k],
    fetch: async (url, o = {}) => {
      if (String(url) === 'https://sb.test/auth/v1/user') {
        const who = o.headers.Authorization.replace('Bearer ', '')
        return who === 'stranger' ? Response.json({}, { status: 401 }) : Response.json({ app_metadata: { role: who } })
      }
      if (String(url).startsWith('https://sb.test/rest/v1/')) {
        assert.ok(seen.length, 'noted only once Telegram has it')
        noted.push({ url: String(url), ...o, body: JSON.parse(o.body) })
        return keep()
      }
      assert.ok(String(url).startsWith(`https://api.telegram.org/bot${TOKEN}/`))
      seen.push({ method: String(url).split('/').at(-1).split('?')[0], body: o.body })
      return Response.json(telegram(seen.at(-1)))
    },
  })
  console.error = realError
  const text = await res.text()
  assert.ok(!`${text} ${logged.join(' ')}`.includes('SECRET'), 'the token never leaves the function')
  return { status: res.status, headers: res.headers, error: text ? JSON.parse(text).error : undefined, sentAt: text ? JSON.parse(text).sentAt : undefined }
}

// who may send
assert.equal((await call({ token: null })).status, 401)
assert.equal((await call({ token: 'stranger' })).status, 401)
assert.equal((await call({ token: 'coach' })).status, 403)
assert.equal((await call({ method: 'GET' })).status, 405)
assert.equal(seen.length, 0, 'nothing sent for any of them')
const preflight = await call({ method: 'OPTIONS', token: null, headers: { origin: 'https://robothink-rostering.vercel.app' } })
assert.equal(preflight.status, 200)
assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://robothink-rostering.vercel.app')
assert.equal((await call({ headers: { origin: 'https://evil.test' } })).headers.get('Access-Control-Allow-Origin'), null)

// a normal send
assert.equal((await call()).status, 200)
assert.equal(seen.length, 1)
assert.equal(seen[0].method, 'sendPhoto', 'a photo shows in the chat; a document has to be opened')
assert.equal(seen[0].body.get('chat_id'), '-100555')
assert.equal(seen[0].body.get('caption'), '📅 <b>Roster for 21-Dec to 27-Dec</b>\n* Lead Coach, # Shadow')
assert.equal(seen[0].body.get('photo').name, 'Roster 21-Dec to 27-Dec.png')
await call({ body: form({ update: 'true' }) })
assert.equal(seen[0].body.get('caption'), '🔄 <b>Updated roster for 21-Dec to 27-Dec</b>\nPlease use this one instead of the last.\n* Lead Coach, # Shadow')

assert.equal(noted.length, 0, 'an older page sends no week, so nothing is noted')

// what was sent is noted, so the site can show it
const week = { id: '2026-12-21', days: Array.from({ length: 7 }, () => ({ blocks: [] })), availability: { 1: ['off'] }, leave: { 1: { tue: 'al-am' } } }
const sent = await call({ body: form({ week: JSON.stringify({ ...week, extra: 'x' }) }) })
assert.equal(sent.status, 200)
assert.equal(noted[0].url, 'https://sb.test/rest/v1/roster_sends?on_conflict=week_id')
assert.match(noted[0].headers.Prefer, /merge-duplicates/, 'sending again replaces the note')
assert.deepEqual(noted[0].body, { week_id: '2026-12-21', sent_at: sent.sentAt, roster: { days: week.days, availability: week.availability, leave: week.leave } })
for (const keep of [() => new Response('no', { status: 500 }), () => { throw new Error('down') }]) {
  const unnoted = await call({ body: form({ week: JSON.stringify(week) }), keep })
  assert.deepEqual([unnoted.status, unnoted.sentAt], [200, null], 'it is in the group, so never reported as not sent')
  assert.deepEqual([noted.length, seen.length], [2, 1], 'the note is tried again, the picture never')
}
let tries = 0
const second = await call({ body: form({ week: JSON.stringify(week) }), keep: () => new Response('', { status: tries++ ? 201 : 401 }) })
assert.ok(second.sentAt, 'refused just after waking, kept on the second try')
await call({ body: form({ week: JSON.stringify(week) }), telegram: () => ({ ok: false, error_code: 403, description: 'kicked' }) })
assert.equal(noted.length, 0, 'not sent, not noted')
for (const bad of ['', '{', 'null', JSON.stringify({ ...week, id: 'x' }), JSON.stringify({ ...week, days: [] }), JSON.stringify({ ...week, availability: null }), JSON.stringify({ ...week, leave: 'x' }), JSON.stringify({ ...week, pad: 'x'.repeat(500000) })]) {
  assert.equal((await call({ body: form({ week: bad }) })).status, 400, bad.slice(0, 40))
  assert.equal(seen.length, 0)
}

// the page can't make the bot say or send anything else
for (const bad of [{ label: 'Free crypto <a href="x">' }, { label: null }, { file: null }, { file: 'text' }, { file: new Blob(['hello'], { type: 'image/png' }) }, { file: new Blob(['%PDF-1.4']) }, { file: png(10 * 1024 * 1024) }]) {
  assert.equal((await call({ body: form(bad) })).status, 400, JSON.stringify(Object.keys(bad)))
  assert.equal(seen.length, 0)
}
assert.equal((await call({ body: 'not a form' })).status, 400)

// setting it up
assert.match((await call({ env: { TELEGRAM_BOT_TOKEN: undefined } })).error, /TELEGRAM_BOT_TOKEN/)
const groups = () => ({ ok: true, result: [
  { my_chat_member: { chat: { id: -100777, type: 'supergroup', title: 'RoboThink Roster' } } },
  { message: { chat: { id: -100777, type: 'supergroup', title: 'RoboThink Roster' } } },
  { message: { chat: { id: 42, type: 'private', first_name: 'Someone' } } },
] })
const setup = await call({ env: { TELEGRAM_CHAT_ID: undefined }, telegram: groups })
assert.equal(setup.status, 503)
assert.match(setup.error, /TELEGRAM_CHAT_ID.*-100777 \(RoboThink Roster\)/)
assert.ok(!setup.error.includes('42'), 'private chats are not offered')
assert.deepEqual(seen.map((s) => s.method), ['deleteWebhook', 'getUpdates'], 'nothing is sent while setting up')
assert.match((await call({ env: { TELEGRAM_CHAT_ID: undefined }, telegram: () => ({ ok: true, result: [] }) })).error, /\/start/)

// Telegram says no, or can't be reached
assert.match((await call({ telegram: () => ({ ok: false, error_code: 401, description: 'Unauthorized' }) })).error, /TELEGRAM_BOT_TOKEN/)
assert.match((await call({ telegram: () => ({ ok: false, error_code: 400, description: 'group chat was upgraded', parameters: { migrate_to_chat_id: -100999 } }) })).error, /TELEGRAM_CHAT_ID to -100999/)
const followed = await call({ body: form({ week: JSON.stringify(week) }), telegram: (s) => s.body.get('chat_id') === '-100555' ? { ok: false, error_code: 400, description: 'group chat was upgraded', parameters: { migrate_to_chat_id: -100999 } } : { ok: true, result: {} } })
assert.deepEqual([followed.status, !!followed.sentAt, seen.length, seen[1].body.get('chat_id'), seen[1].body.get('photo').size], [200, true, 2, '-100999', png().size], 'the group has a new id: sent there instead')
const refused = await call({ telegram: () => ({ ok: false, error_code: 403, description: 'Forbidden: bot was kicked from the group chat' }) })
assert.equal(refused.status, 502)
assert.match(refused.error, /bot was kicked/)
const down = await call({ telegram: () => { throw new Error(`error sending request for url (https://api.telegram.org/bot${TOKEN}/sendDocument)`) } })
assert.equal(down.status, 502)
assert.match(down.error, /check the group/, 'it may have arrived, so the admin looks before sending again')
console.log('send roster: all checks passed')
