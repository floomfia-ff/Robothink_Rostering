// Saving against a fake server that follows the function's rule: a week save must carry the stamp the database has.
import assert from 'node:assert/strict'
import { createServer } from 'vite'

process.env.VITE_ROSTER_API_URL = 'http://fake.test/functions/v1/roster'
// its own cache folder: sharing node_modules/.vite breaks a local site that is open while the tests run
const vite = await createServer({ cacheDir: 'node_modules/.vite-test', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' })
const api = await vite.ssrLoadModule('/src/lib/api.js')

// Postgres hands a time back as +00:00 without trailing zeros; the function's reply to a save ends in Z
const asDb = (iso) => iso.replace(/(\.\d*?)0*Z$/, '$1').replace(/\.$/, '') + '+00:00'
const times = ['2026-12-23T02:00:01.083Z', '2026-12-23T02:00:02.100Z', '2026-12-23T02:00:03.000Z', '2026-12-23T02:00:04.120Z', '2026-12-23T02:00:05.007Z']
let stamp = asDb('2026-12-23T01:00:00.500Z')
let stored = 1
globalThis.fetch = async (url, { method, body }) => {
  assert.ok(String(url).startsWith('http://fake.test/'), 'never the real server')
  if (method === 'GET' && url.endsWith('/weeks/old')) return Response.json({ id: 'old', days: [], updatedAt: null })
  if (method === 'GET') return Response.json({ coaches: [], schools: [], bases: [], weeks: [{ id: 'old', archived: true }, { id: 'w', v: stored, updatedAt: stamp }] })
  const week = JSON.parse(body)
  if (week.updatedAt !== stamp) return Response.json({ error: 'Someone else saved this week' }, { status: 409 })
  const updatedAt = times.shift()
  stamp = asDb(updatedAt)
  stored = week.v
  return Response.json({ updatedAt })
}

const roster = await api.loadRoster()
const edit = (weeks, v) => weeks.map((w) => (w.archived ? w : { ...structuredClone(w), v }))
const save = (weeks) => api.saveDraft({ ...roster, weeks })
const first = edit(roster.weeks, 2)
await save(first)
const second = edit(first, 3)
await save(second)
assert.equal(stored, 3, 'a second edit saves without a reload')
await save(first)
assert.equal(stored, 2, 'undo saves, though the undone week carries an older stamp')
await save(roster.weeks)
assert.equal(stored, 1, 'undo again')
await save(second)
assert.equal(stored, 3, 'redo')
await save(second)
assert.equal(times.length, 0, 'nothing changed, nothing sent')

stamp = asDb('2026-12-23T03:00:00.000Z') // another admin saved
await assert.rejects(save(edit(second, 9)), /Someone else/, "someone else's save is still never overwritten")
assert.equal(stored, 3)

// reading the roster again (live updates) leaves the save baseline alone until it is adopted
const fresh = await api.fetchRoster()
assert.equal(api.isNews(fresh), true, 'the other save is news')
await assert.rejects(save(edit(second, 9)), (e) => e.status === 409, 'only reading it changes nothing about saving')
api.adoptRoster(fresh)
assert.equal(api.isNews(await api.fetchRoster()), false)
times.push('2026-12-23T03:00:01.250Z')
await save(edit(fresh.weeks, 4))
assert.equal(stored, 4, 'an edit on top of the fresh roster saves')
assert.equal(api.isNews(await api.fetchRoster()), false, "this page's own save is not news")
const old = (r) => r.weeks.find((w) => w.id === 'old')
assert.equal(old(await api.fetchRoster()).archived, true)
assert.deepEqual(old(await api.fetchRoster('old')), { id: 'old', days: [], updatedAt: null }, 'an open older week comes in full')

// live messages
const { supabase } = await vite.ssrLoadModule('/src/lib/supabase.js')
const live = await vite.ssrLoadModule('/src/lib/live.js')
live.ping() // nobody listening yet: nothing happens
const channels = []
let reply = async () => 'ok'
supabase.channel = (name) => {
  const ch = { name, state: 'joining', sent: [] }
  ch.on = (_type, { event }, fn) => ((ch.event = event), (ch.hear = fn), ch)
  ch.subscribe = (fn) => ((ch.status = (s) => ((ch.state = s === 'SUBSCRIBED' ? 'joined' : 'errored'), fn(s))), ch)
  ch.send = (m) => (ch.sent.push(m), reply())
  channels.push(ch)
  return ch
}
let heard = 0
const stop = live.listen(() => heard++)
const [ch] = channels
live.ping()
assert.equal(ch.sent.length, 0, 'not connected yet: nothing sent')
ch.status('SUBSCRIBED')
assert.equal(heard, 0)
ch.hear({})
assert.equal(heard, 1)
ch.status('CHANNEL_ERROR')
ch.status('SUBSCRIBED')
assert.equal(heard, 2, 'back after a drop: something may have been missed')
stop()
ch.hear({})
assert.equal(heard, 2, 'stopped')
live.listen(() => heard++)
assert.equal(channels.length, 1, 'one connection, however often the page mounts')

times.push('2026-12-23T03:00:02.000Z', '2026-12-23T03:00:03.000Z')
await save(edit(fresh.weeks, 5))
assert.deepEqual(ch.sent, [{ type: 'broadcast', event: 'changed', payload: {} }], 'a save tells the others, and says nothing else')
await api.fetchRoster()
stamp = asDb('2026-12-23T04:00:00.000Z')
await assert.rejects(save(edit(fresh.weeks, 6)))
assert.equal(ch.sent.length, 1, 'reading and refused saves send nothing')
api.adoptRoster(await api.fetchRoster())
reply = () => Promise.reject(new Error('offline'))
await save(edit(fresh.weeks, 7))
assert.equal(stored, 7, 'a message that fails never fails the save')
await new Promise((r) => setTimeout(r, 20)) // an unhandled rejection would stop this script

// two weeks, a slower server, and saves that overlap
{
  let n = 0
  const now = () => `2026-12-23T05:00:00.${++n + 100}Z`
  const row = (id, v) => ({ id, v, updatedAt: asDb(now()) })
  let db, log
  const start = async () => {
    db = { old: { id: 'old', days: [], updatedAt: null }, a: row('a', 0), b: row('b', 0) }
    log = []
    return api.loadRoster()
  }
  reply = async () => 'ok'
  globalThis.fetch = async (url, { method, body }) => {
    const id = url.split('/').at(-1)
    await new Promise((r) => setTimeout(r, 15))
    if (method === 'PATCH') return log.push('coach'), Response.json({})
    if (method === 'GET') return Response.json(id ? db[id] : { coaches: [{ id: 1, active: true }], schools: [], bases: [], weeks: [{ id: 'old', archived: true }, db.a, db.b] })
    const week = JSON.parse(body)
    if (week.updatedAt !== db[id].updatedAt) return log.push(`${id} refused`), Response.json({ error: 'Someone else saved this week' }, { status: 409 })
    const updatedAt = now()
    db[id] = { ...week, updatedAt: asDb(updatedAt) }
    log.push(`${id}=${week.v}`)
    await new Promise((r) => setTimeout(r, 15))
    return Response.json({ updatedAt })
  }
  const set = (r, vs) => ({ ...r, weeks: r.weeks.map((w) => (w.id in vs ? { ...w, v: vs[w.id] } : w)) })

  let r = await start()
  await Promise.all([api.saveDraft(set(r, { a: 1 })), api.saveDraft(set(r, { a: 2 }))])
  assert.deepEqual(log, ['a=1', 'a=2'], 'a save waits for the one before it, so one admin never clashes with themselves')

  r = await start()
  db.b = row('b', 'theirs')
  const mine = set(r, { a: 1, b: 'mine' })
  let wanted = true
  const first = api.saveDraft(mine).catch((e) => e.status)
  const latest = api.alone(async () => {
    api.adoptRoster(await api.fetchRoster())
    wanted = false
  })
  const late = api.saveDraft(mine, () => wanted)
  assert.equal(await first, 409)
  await latest
  assert.equal(await late, false, 'a save still waiting when "Load latest" lands is dropped')
  assert.equal(db.b.v, 'theirs', "and can't overwrite the other admin")

  r = await start()
  db.a = row('a', 'theirs')
  const both = set(r, { a: 'mine', b: 'mine' })
  both.coaches = [{ id: 1, active: false }]
  await assert.rejects(api.saveDraft(both), (e) => e.status === 409)
  assert.deepEqual(log, ['a refused', 'b=mine', 'coach'], 'one refused week does not hold back the rest')

  await start()
  await api.openArchivedWeek('old')
  assert.equal(api.isNews(await api.fetchRoster('old')), false, 'opening an older week is not news')
}

// a part-timer's X or not follows from their placements, so the server's own answer to a booking is not news; the rest is
{
  const make = (part, intern = 'off') => ({ coaches: [{ id: 1, employment_type: 'intern' }, { id: 2, employment_type: 'part-timer' }], weeks: [{ id: 'old', archived: true }, { id: 'a', availability: { 1: [intern], 2: [part] } }], sent: {} })
  api.adoptRoster(make('unavailable'))
  assert.deepEqual([make('available'), make('unavailable'), make('off'), make('available', 'available')].map(api.isNews), [false, false, true, true])
}

// sending the roster to Telegram goes to its own function, next to the roster one
{
  let asked
  globalThis.fetch = async (url, { method, body }) => {
    asked = { url: String(url), method, body }
    return Response.json({ sent: true, sentAt: '2026-12-24T07:10:00.120Z' })
  }
  const week = { id: '2026-12-21', label: '21-Dec to 27-Dec', days: [], availability: { 1: ['off'] }, leave: { 1: { tue: 'al' } }, updatedAt: 'x' }
  const noted = await api.sendRoster(new Blob(['%PDF-']), week, true)
  assert.deepEqual(noted, { at: '2026-12-24T07:10:00.120Z', days: [], availability: week.availability, leave: week.leave })
  assert.deepEqual(JSON.parse(asked.body.get('week')), { id: week.id, days: [], availability: week.availability, leave: week.leave })
  // the database's own copy: another way to write the time, its fields in another order
  const theirs = (sent) => api.isNews({ coaches: [], weeks: [], sent })
  api.adoptRoster({ coaches: [], weeks: [], sent: {} })
  await api.sendRoster(new Blob(['%PDF-']), week, true)
  assert.equal(theirs({ '2026-12-21': { availability: {}, days: [], leave: {}, at: '2026-12-24T07:10:00.12+00:00' } }), false, 'your own send is not news')
  assert.equal(theirs({ '2026-12-21': { at: '2026-12-24T08:00:00+00:00' } }), true, "someone else's is")
  globalThis.fetch = async () => Response.json({ sent: true, sentAt: null })
  assert.equal(await api.sendRoster(new Blob([]), week, false), null, 'sent, but not noted')
  assert.equal(asked.url, 'http://fake.test/functions/v1/send-roster')
  assert.equal(asked.method, 'POST')
  assert.deepEqual([asked.body.get('label'), asked.body.get('update'), asked.body.get('file').size], ['21-Dec to 27-Dec', 'true', 5])
  globalThis.fetch = async () => Response.json({ error: 'One step left' }, { status: 503 })
  await assert.rejects(api.sendRoster(new Blob([]), {}, false), { message: 'One step left' })
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  await assert.rejects(api.sendRoster(new Blob([]), {}, false), /check the group/, 'it may have been sent before the line dropped')
}

// the copy kept in this browser, which opens the page before the server answers
{
  const box = {}
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = v }, removeItem: (k) => { delete box[k] } } })
  const { currentMonday } = await vite.ssrLoadModule('/supabase/functions/roster/logic.js')
  const id = currentMonday(new Date())
  assert.equal(api.keptRoster(), null, 'nothing kept yet')
  const at = '2026-12-26T02:00:01+00:00'
  const mine = { coaches: [], schools: [], bases: [], weeks: [{ id: 'old', archived: true }, { id, v: 1, updatedAt: at }] }
  api.adoptRoster(mine)
  const sent = []
  globalThis.fetch = async (url, { body }) => { sent.push(JSON.parse(body)); return Response.json({ updatedAt: '2026-12-26T03:00:00.120Z' }) }
  const edited = { ...mine, weeks: [mine.weeks[0], { id, v: 2, updatedAt: at }] }
  await api.saveDraft(edited)
  api.keepRoster(edited)
  const kept = api.keptRoster()
  assert.deepEqual(kept.weeks, [{ id: 'old', archived: true }, { id, v: 2, updatedAt: '2026-12-26T03:00:00.12+00:00' }], 'with the stamp of the save, not the one it was loaded with')
  assert.equal(api.isNews(kept), false, 'nothing to announce when the server still has the same')
  api.adoptRoster(kept)
  await api.saveDraft({ ...kept, weeks: [kept.weeks[0], { ...kept.weeks[1], v: 3 }] })
  assert.equal(sent[1].updatedAt, '2026-12-26T03:00:00.12+00:00', 'an edit on the kept copy carries that stamp')
  const good = box['roster-copy']
  box['roster-copy'] = JSON.stringify({ ...JSON.parse(good), build: 'another release' })
  assert.equal(api.keptRoster(), null, "another version's copy is ignored")
  for (const bad of ['{', 'null', '{}']) { box['roster-copy'] = bad; assert.equal(api.keptRoster(), null) }
  api.keepRoster({ ...edited, weeks: [mine.weeks[0]] })
  assert.equal(api.keptRoster(), null, 'last week only: the current one has to be loaded')
  box['roster-copy'] = good
  api.forgetRoster()
  assert.deepEqual(box, {})
  localStorage.setItem = () => { throw new Error('full') }
  box['roster-copy'] = good
  api.keepRoster(edited)
  assert.deepEqual(box, {}, 'storage full: no copy, rather than an old one')
}

await vite.close()
console.log('saving: all checks passed')
