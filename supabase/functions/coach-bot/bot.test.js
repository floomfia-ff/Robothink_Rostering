// The coach bot against a pretend Telegram and database: nothing real is contacted.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handle, secretFor, weekText } from './bot.js'
import * as R from '../../../src/lib/roster.js'

const TOKEN = '123:SECRET'
const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'service', TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-100555' }
const now = new Date('2026-12-24T02:00:00Z') // Thursday morning in Singapore
const secret = await secretFor(TOKEN)
assert.match(secret, /^[0-9a-f]{64}$/)

const lesson = (name, coaches, more = {}) => ({ kind: 'lesson', name, slots: [{ time: '15:30 - 16:30' }], coaches, ...more })
const days = (...blocks) => Array.from({ length: 7 }, (_, i) => ({ blocks: blocks.filter(([d]) => d === i).map(([, b]) => b) }))
const thisWeek = {
  sent_at: '2026-12-20T07:10:00+00:00',
  roster: {
    days: days(
      [0, lesson('MBR Dover', [{ id: 1, role: 'lead' }, { id: 2, role: 'coach' }, { id: 3, role: 'shadow' }])],
      [3, lesson('MBR <East> Coast', [{ id: 2, role: 'lead' }, { id: 1, role: 'coach' }], { slots: [{ time: '15:00 - 16:00' }, { time: '16:00 - 17:00' }] })],
      [4, lesson('SPL Woodlands', [{ id: 3, role: 'coach' }], { slots: [], unread: true })],
      [5, { kind: 'program', name: 'WCP Robotics (Regular)', slots: [{ time: '09:00 - 16:00' }], coaches: [{ id: 1, role: 'coach' }] }],
    ),
    availability: { 1: ['available', 'off', 'available', 'available', 'available', 'available', 'available'], 3: ['available', 'off', 'unavailable', 'unavailable', 'available', 'unavailable', 'unavailable'] },
  },
}
const coaches = [
  { id: 1, name: 'Zeline', active: true, employment_type: 'intern' }, { id: 2, name: 'Kathleen', active: true, employment_type: 'intern' },
  { id: 3, name: 'Hazel & Co', active: true, employment_type: 'part-timer' }, { id: 4, name: 'Gone', active: false, employment_type: 'intern' },
]
const world = (over = {}) => ({ links: { 50: 1 }, sends: { '2026-12-21': thisWeek }, member: { ok: true, result: { status: 'member' } }, refuseOnce: false, dead: false, ...over })
const run = async (w, update, { headers = { 'X-Telegram-Bot-Api-Secret-Token': secret }, path = '', settings = env, method = 'POST' } = {}) => {
  const calls = []
  const reads = []
  const logged = []
  const real = console.error
  console.error = (...a) => logged.push(a.join(' '))
  const res = await handle(new Request(`https://sb.test/functions/v1/coach-bot${path}`, { method, headers, body: method === 'POST' ? JSON.stringify(update) : undefined }), {
    env: (k) => settings[k], now,
    fetch: async (url, o = {}) => {
      if (url.startsWith('https://sb.test/rest/v1/')) {
        const q = url.slice(24)
        assert.equal(o.headers.Authorization, 'Bearer service')
        reads.push(q)
        if (w.dead) throw new Error('down')
        if (w.refuseOnce) { w.refuseOnce = false; return Response.json({ message: 'JWT issued at future' }, { status: 401 }) }
        if (o.method === 'POST') { const row = JSON.parse(o.body); w.links[row.telegram_id] = row.coach_id; return new Response(null, { status: 201 }) }
        if (q.startsWith('coaches?')) return Response.json(coaches)
        if (q.startsWith('coach_telegram?')) { const c = w.links[q.match(/eq\.(\d+)/)[1]]; return Response.json(c ? [{ coach_id: c }] : []) }
        const sent = w.sends[q.match(/eq\.([\d-]+)/)[1]]
        return Response.json(sent ? [sent] : [])
      }
      assert.ok(url.startsWith(`https://api.telegram.org/bot${TOKEN}/`))
      const call = { method: url.split('/').at(-1), ...JSON.parse(o.body) }
      calls.push(call)
      if (w.telegramDown) throw new Error(`error sending request for url (${url})`)
      return Response.json(call.method === 'getChatMember' ? (typeof w.member === 'function' ? w.member(call) : w.member) : { ok: true, result: true })
    },
  })
  console.error = real
  const text = await res.text()
  assert.ok(!`${text} ${logged.join(' ')} ${JSON.stringify(calls)}`.includes('SECRET'), 'the token never leaves the function')
  const said = calls.filter((c) => c.method === 'sendMessage')
  return { status: res.status, body: text && JSON.parse(text), calls, reads, said: said.map((c) => c.text), buttons: said.flatMap((c) => c.reply_markup?.inline_keyboard ?? []), to: said.map((c) => c.chat_id) }
}
const text = (t, id = 50, type = 'private') => ({ message: { text: t, chat: { id: type === 'private' ? id : -100555, type }, from: { id } } })
const tap = (data, id = 50) => ({ callback_query: { id: 'q', data, from: { id }, message: { message_id: 7, chat: { id, type: 'private' } } } })

// only Telegram gets in
for (const headers of [{}, { 'X-Telegram-Bot-Api-Secret-Token': 'x' }, { 'X-Telegram-Bot-Api-Secret-Token': TOKEN }]) {
  const r = await run(world(), text('/week'), { headers })
  assert.deepEqual([r.status, r.calls.length, r.reads.length], [401, 0, 0])
}
assert.equal((await run(world(), null, { method: 'GET' })).status, 405)
assert.equal((await run(world(), text('/week'), { settings: { ...env, TELEGRAM_CHAT_ID: undefined } })).status, 503)

// a coach's own week
const week = await run(world(), text('/week'))
assert.deepEqual([week.status, week.to], [200, [50]])
assert.equal(week.said[0], [
  '📅 <b>Zeline, 21 Dec to 27 Dec</b>',
  '<b>Mon 21 Dec</b>\n📍 MBR Dover (Lead)\n🕒 15:30 - 16:30\nWith Kathleen, Hazel &amp; Co (Shadow)',
  '<b>Tue 22 Dec</b>\nOff',
  '<b>Wed 23 Dec</b>\n📍 WCP, 10am',
  '<b>Thu 24 Dec</b> · today\n📍 MBR &lt;East&gt; Coast\n🕒 15:00 - 16:00, 16:00 - 17:00\nWith Kathleen (Lead)',
  '<b>Fri 25 Dec</b>\n📍 WCP, 10am',
  '<b>Sat 26 Dec</b>\n📍 WCP Robotics (Regular)\n🕒 09:00 - 16:00',
  '<b>Sun 27 Dec</b>\nNot rostered',
  'Interns report to WCP at 10am on weekdays.\n<i>As sent to the group on 20 Dec, 3:10 pm.</i>',
].join('\n\n'))
// leave and half days, by the same rules as the site
const onLeave = structuredClone(thisWeek)
onLeave.roster.leave = { 1: { mon: 'al-pm', wed: 'phil', thu: 'ph', fri: 'off-am', sun: 'al-am' } }
const away = (await run(world({ sends: { '2026-12-21': onLeave } }), text('/week'))).said[0]
for (const s of ['15:30 - 16:30\nHalf day: 2pm to 6pm (½ annual leave)\nWith', 'Tue 22 Dec</b>\nOff\n', 'Wed 23 Dec</b>\nPublic holiday in lieu\n', 'today\nPublic holiday\n', 'Fri 25 Dec</b>\n📍 WCP, 10am to 2pm\nHalf day: 10am to 2pm (½ off day)\n', 'Sun 27 Dec</b>\nNot rostered\n']) assert.ok(away.includes(s), s)
const part = await run(world({ links: { 50: 3 } }), text('/WEEK@RoboBot please'))
assert.match(part.said[0], /<b>Tue 22 Dec<\/b>\nOff/)
assert.match(part.said[0], /<b>Wed 23 Dec<\/b>\nNot rostered/)
assert.match(part.said[0], /SPL Woodlands\n🕒 Time not on the lesson plan yet/)
assert.match(part.said[0], /On weekdays, part-timers report 30 minutes/)
assert.match((await run(world(), text('/next'))).said[0], /28 Dec to 3 Jan<\/b>\n\nI don't have the roster/)

// the first time: pick a name, then it is remembered
const fresh = world({ links: {} })
const first = await run(fresh, text('/start'))
assert.match(first.said[0], /intern or a part-timer/)
assert.deepEqual(first.buttons, [[{ text: 'Intern', callback_data: 'list:intern' }, { text: 'Part-timer', callback_data: 'list:part-timer' }]])
const list = async (kind) => {
  const r = await run(fresh, tap(`list:${kind}`))
  const edit = r.calls.at(-1)
  assert.deepEqual([edit.method, edit.chat_id, edit.message_id, r.said.length, fresh.links[50]], ['editMessageText', 50, 7, 0, undefined], 'the same message changes, nobody is linked yet')
  return edit.reply_markup.inline_keyboard
}
const back = [{ text: '« Back', callback_data: 'list:' }]
assert.deepEqual(await list('intern'), [[{ text: 'Zeline', callback_data: 'me:1' }, { text: 'Kathleen', callback_data: 'me:2' }], back], 'only interns in use')
assert.deepEqual(await list('part-timer'), [[{ text: 'Hazel & Co', callback_data: 'me:3' }], back])
for (const kind of ['', 'x']) assert.deepEqual(await list(kind), first.buttons, 'back to the first question')
const picked = await run(fresh, tap('me:2'))
assert.equal(picked.calls[0].method, 'answerCallbackQuery')
assert.match(picked.said[0], /Hi Kathleen/)
assert.match(picked.said[1], /Kathleen, 21 Dec/)
assert.equal(fresh.links[50], 2)
assert.match((await run(fresh, text('/week'))).said[0], /Kathleen/)
assert.match((await run(fresh, text('/name'))).said[0], /intern or a part-timer/)
assert.match((await run(fresh, text('hello'))).said[0], /Hi Kathleen[^]*\/week/)
assert.match((await run(fresh, { message: { photo: [], chat: { id: 50, type: 'private' }, from: { id: 50 } } })).said[0], /\/week/, 'a picture is answered with help')
for (const bad of ['me:4', 'me:99', 'x', 'me:1 or 1=1']) {
  const r = await run(fresh, tap(bad))
  assert.match(r.said[0], /no longer on the roster/)
  assert.equal(fresh.links[50], 2, bad)
}
assert.match((await run(world({ links: { 50: 4 } }), text('/week'))).said[0], /intern or a part-timer/, 'someone removed from the roster')

// people outside the group get nothing, whichever way Telegram says so
for (const member of [{ ok: true, result: { status: 'left' } }, { ok: true, result: { status: 'kicked' } }, { ok: true, result: { status: 'restricted', is_member: false } }, { ok: false, description: 'Bad Request: user not found' }, { ok: false, description: 'Bad Request: PARTICIPANT_ID_INVALID' }]) {
  for (const update of [text('/week'), tap('me:1'), tap('list:intern')]) {
    const w = world({ member })
    const r = await run(w, update)
    assert.match(r.said[0], /for RoboThink coaches/)
    assert.deepEqual([r.said.length, r.reads.length, w.links[50]], [1, 0, 1], 'nothing is read or changed')
  }
}
for (const member of [{ ok: false, description: 'Bad Request: member list is inaccessible' }, { ok: false, description: 'Bad Request: chat not found' }, { ok: false, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -100999 } }]) {
  const r = await run(world({ member }), text('/week'))
  assert.match(r.said[0], /can't look up the coaches' group/)
  assert.equal(r.reads.length, 0)
}
assert.match((await run(world({ member: { ok: true, result: { status: 'restricted', is_member: true } } }), text('/week'))).said[0], /Zeline/)

// the group was upgraded, which gives it a new id: Telegram names it in the refusal, and the bot goes on with that one
const upgraded = (there) => (call) => call.chat_id === '-100555' ? { ok: false, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -100999 } } : (assert.equal(call.chat_id, -100999), there)
assert.match((await run(world({ member: upgraded({ ok: true, result: { status: 'member' } }) }), text('/week'))).said[0], /Zeline/)
assert.match((await run(world({ member: upgraded({ ok: true, result: { status: 'left' } }) }), text('/week'))).said[0], /for RoboThink coaches/, 'the new group is checked just the same')

// silent in the group, and for anything it doesn't know
for (const update of [text('/week', 50, 'supergroup'), null, {}, { my_chat_member: { chat: { type: 'private', id: 1 } } }]) {
  const r = await run(world(), update)
  assert.deepEqual([r.status, r.calls.length], [200, 0])
}

// trouble: always 200, or Telegram would repeat the message
assert.match((await run(world({ refuseOnce: true }), text('/week'))).said[0], /Zeline/, 'the database is asked twice')
const down = await run(world({ dead: true }), text('/week'))
assert.deepEqual([down.status, down.said.length], [200, 1])
assert.match(down.said[0], /try again in a minute/)
assert.equal((await run(world({ telegramDown: true }), text('/week'))).status, 200)

// connecting it to Telegram
const setup = await run(world({ member: { ok: true, result: { status: 'administrator' } } }), {}, { path: '/setup', headers: {} })
assert.deepEqual(setup.body, { connected: true, menu: true, groupAdmin: true })
assert.deepEqual((await run(world({ member: upgraded({ ok: true, result: { status: 'administrator' } }) }), {}, { path: '/setup' })).body, { connected: true, menu: true, groupAdmin: true })
assert.deepEqual((await run(world({ member: { ok: false, description: 'Forbidden: bot was kicked from the group chat' } }), {}, { path: '/setup' })).body, { connected: true, menu: true, groupAdmin: false, groupProblem: 'Forbidden: bot was kicked from the group chat' })
assert.deepEqual([setup.calls[0].method, setup.calls[0].url, setup.calls[0].secret_token], ['setWebhook', 'https://sb.test/functions/v1/coach-bot', secret])
assert.equal((await run(world(), {}, { path: '/setup' })).body.groupAdmin, false)
assert.equal((await run(world({ telegramDown: true }), {}, { path: '/setup' })).status, 502)

// an intern added after it was sent isn't told to stay home
assert.match(weekText('2026-12-21', thisWeek, { id: 9, name: 'New', employment_type: 'intern' }, coaches, ''), /not on the roster for these dates/)

// it tells every coach the same as the site, for every day of the sample weeks
const mock = JSON.parse(readFileSync(new URL('../../../src/data/mockRoster.json', import.meta.url)))
let compared = 0
for (const w of mock.weeks) for (const coach of mock.coaches) {
  const parts = weekText(w.id, { sent_at: now, roster: { days: w.days, availability: w.availability } }, coach, mock.coaches, '').split('\n\n')
  for (const [i, d] of w.days.entries()) {
    const s = R.coachDay(w, d.key, coach)
    if (parts.length === 2) { assert.ok(!s.where && s.status !== 'off'); continue }
    const place = parts[i + 1].split('\n')[1]
    if (s.where) assert.ok(place.startsWith(`📍 ${s.where.replace('&', '&amp;')}`), `${coach.name} ${w.id} ${d.key}: ${place}`)
    else assert.equal(place, s.status === 'off' ? 'Off' : 'Not rostered')
    compared++
  }
  assert.ok(parts.join('\n\n').length < 4096, "Telegram's limit for one message")
}
assert.ok(compared > 50)
console.log('coach bot: all checks passed')
