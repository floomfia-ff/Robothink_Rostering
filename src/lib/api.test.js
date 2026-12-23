// Saving against a fake server that follows the function's rule: a week save must carry the stamp the database has.
import assert from 'node:assert/strict'
import { createServer } from 'vite'

process.env.VITE_ROSTER_API_URL = 'http://fake.test'
const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' })
const api = await vite.ssrLoadModule('/src/lib/api.js')

// Postgres hands a time back as +00:00 without trailing zeros; the function's reply to a save ends in Z
const asDb = (iso) => iso.replace(/(\.\d*?)0*Z$/, '$1').replace(/\.$/, '') + '+00:00'
const times = ['2026-12-23T02:00:01.083Z', '2026-12-23T02:00:02.100Z', '2026-12-23T02:00:03.000Z', '2026-12-23T02:00:04.120Z', '2026-12-23T02:00:05.007Z']
let stamp = asDb('2026-12-23T01:00:00.500Z')
let stored = 1
globalThis.fetch = async (url, { method, body }) => {
  assert.ok(String(url).startsWith('http://fake.test/'), 'never the real server')
  if (method === 'GET') return Response.json({ coaches: [], schools: [], bases: [], weeks: [{ id: 'w', v: stored, updatedAt: stamp }] })
  const week = JSON.parse(body)
  if (week.updatedAt !== stamp) return Response.json({ error: 'Someone else saved this week' }, { status: 409 })
  const updatedAt = times.shift()
  stamp = asDb(updatedAt)
  stored = week.v
  return Response.json({ updatedAt })
}

const roster = await api.loadRoster()
const edit = (weeks, v) => weeks.map((w) => ({ ...structuredClone(w), v }))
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

await vite.close()
console.log('saving: all checks passed')
