// Every screen talks to the roster function only through these functions.
import { isValidAddress, withCoach } from './roster.js'
import { ping } from './live.js'
import { currentMonday } from '../../supabase/functions/roster/logic.js'
import { accessToken } from './supabase.js'

const URL = import.meta.env.VITE_ROSTER_API_URL

let baseline = null // what the server last had, so saveDraft only sends what changed

async function request(method, path, body, signal) {
  if (!URL) throw new Error('VITE_ROSTER_API_URL is not set — copy .env.example to .env.local.')
  // Who is asking. The function verifies this with Supabase and refuses anyone
  // who is not an admin. Sent on every call, including GETs - there is nothing
  // here an unauthenticated caller may read.
  const token = await accessToken()
  const res = await fetch(URL + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  }).catch((e) => {
    throw e.name === 'TimeoutError' ? new Error('The server took too long to answer. It may still be waking up — try again.') : e
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw Object.assign(new Error(err.error || `${res.status} ${res.statusText}`), { status: res.status })
  }
  if (method !== 'GET') ping() // accepted: tell the other open tabs
  return res.status === 204 ? null : res.json()
}

export async function loadRoster() {
  const roster = await fetchRoster()
  adoptRoster(roster)
  return roster
}

// Reads everything again without touching the save baseline, so the caller can still throw it away.
// `openId`: the week on screen. An older one comes as a stub, so it is loaded in full.
export async function fetchRoster(openId) {
  const roster = await request('GET', '/', undefined, AbortSignal.timeout(20000)) // never wait forever on "Loading roster…"
  const i = roster.weeks.findIndex((w) => w.id === openId && w.archived)
  if (i >= 0) roster.weeks[i] = await loadWeek(openId)
  return roster
}

// From here on saves are compared with this version.
export const adoptRoster = (roster) => {
  baseline = structuredClone(roster)
}

// The roster kept in this browser, so the page opens at once instead of waiting for the server to read the lesson plan.
// It is only to look at: the server is asked straight after, and nothing can be changed until it answers. A copy made by another version of the site is
// ignored (`build` is this file's address, which changes with every release).
const KEPT = 'roster-copy'
const build = import.meta.url

// Call it with nothing unsaved. The save stamps come from the baseline: a week on screen still carries the one it was
// loaded with, and an edit on top of that would be refused as someone else's.
export function keepRoster(roster) {
  const stamp = (w) => baseline.weeks.find((b) => b.id === w.id)?.updatedAt ?? w.updatedAt
  try {
    localStorage.setItem(KEPT, JSON.stringify({ build, roster: { ...roster, weeks: roster.weeks.map((w) => ({ ...w, updatedAt: stamp(w) })) } }))
  } catch {
    forgetRoster() // storage is full: better no copy than an old one
  }
}

// Null when there is none, or when it doesn't have the current week yet.
export function keptRoster() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT))
    return kept?.build === build && kept.roster.weeks.some((w) => w.id === currentMonday(new Date()) && !w.archived) ? kept.roster : null
  } catch {
    return null
  }
}

export function forgetRoster() {
  try {
    localStorage.removeItem(KEPT)
  } catch { /* nothing could be kept either */ }
}

// Is there anything in it the save baseline doesn't have yet?
// What was sent is compared by its time: the database hands the copy back with its fields in another order.
// Whether a part-timer is in follows from where they are placed, and the server works it out again on every load, so only
// their OFF counts.
const comparable = (roster) => JSON.stringify({ ...roster, weeks: roster.weeks?.map((w) => (w.availability ? { ...w, availability: Object.entries(w.availability).map(([id, days]) =>
  [id, roster.coaches?.find((c) => String(c.id) === id)?.employment_type === 'part-timer' ? days.map((s) => s === 'off') : days]) } : w)), sent: Object.entries(roster.sent ?? {}).map(([id, s]) => [id, Date.parse(s.at)]).toSorted() })
export const isNews = (roster) => comparable(roster) !== comparable(baseline)

export const loadWeek = (id) => request('GET', `/weeks/${id}`)

// An older week that came as a stub: loads it in full and swaps it into the save baseline, so it isn't re-saved unchanged.
export async function openArchivedWeek(id) {
  const week = await loadWeek(id)
  const i = baseline.weeks.findIndex((w) => w.id === id)
  if (i >= 0) baseline.weeks[i] = structuredClone(week)
  else baseline.weeks.push(structuredClone(week))
  return week
}

export async function deleteWeek(id) {
  await request('DELETE', `/weeks/${id}`)
  baseline.weeks = baseline.weeks.filter((w) => w.id !== id)
}

// Brings a deleted week back and returns it as saved.
export async function restoreWeek(id) {
  await request('POST', `/weeks/${id}/restore`)
  return openArchivedWeek(id)
}

// Posts the week's picture to the coaches' Telegram group. A function of its own, so the roster one never holds the bot token.
// Returns what the server noted as sent, or null when it was sent but the note couldn't be kept.
export async function sendRoster(picture, { id, label, days, availability, leave }, update) {
  const body = new FormData()
  body.append('file', picture, 'roster.png')
  body.append('label', label)
  body.append('update', String(update))
  body.append('week', JSON.stringify({ id, days, availability, leave }))
  const token = await accessToken()
  const res = await fetch(URL.replace(/roster\/?$/, 'send-roster'), {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
    signal: AbortSignal.timeout(60000),
  }).catch(() => {
    throw new Error('No answer from the sender. The roster may still have arrived, so check the group before sending again.')
  })
  const reply = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(reply.error || `${res.status} ${res.statusText}`)
  if (!reply.sentAt) return null
  const sent = { at: reply.sentAt, days, availability, leave }
  baseline.sent = { ...baseline.sent, [id]: sent }
  ping()
  return sent
}

// One batch of OneMap travel times: { done, remaining, total }.
export const refreshTravelTimes = (limit = 40) => request('POST', '/travel-times/refresh', { limit })

// Anything that reads or replaces the save baseline over several requests takes its turn here. Two overlapping saves
// would send the same stamp twice, and the second would be refused as someone else's edit.
let turn = Promise.resolve()
export const alone = (fn) => {
  const mine = turn.then(fn)
  turn = mine.catch(() => {})
  return mine
}

// Saves what changed, after any save still running. `wanted` is asked when its turn comes: false means the page has
// moved on (a newer edit, or someone else's version was loaded), so nothing is sent and the answer is false.
export const saveDraft = (roster, wanted = () => true) =>
  alone(async () => {
    if (!wanted()) return false
    await sendChanges(roster)
    return true
  })

// Stops at the first error; baseline moves forward per request so a retry resends only what failed.
// A week someone else saved first (409) doesn't stop the rest; it is reported at the end.
async function sendChanges(roster) {
  let refused = null
  const patience = () => AbortSignal.timeout(60000) // an answer that never comes must not hold up every later save
  const patches = (list, old, fields, path) =>
    list.flatMap((item) => {
      const was = old.find((o) => o.id === item.id)
      const patch = Object.fromEntries(fields.filter((f) => item[f] !== was?.[f]).map((f) => [f, item[f]]))
      return was && Object.keys(patch).length ? [{ path: `${path}/${item.id}`, patch, item, was }] : []
    })
  const sends = [
    ...patches(roster.coaches, baseline.coaches, ['mrt_station', 'employment_type', 'can_lead', 'coach_level', 'active'], '/coaches'),
    ...patches(roster.schools, baseline.schools, ['address', 'station', 'active'], '/schools'),
    ...patches(roster.bases, baseline.bases, ['address'], '/bases'),
  ].filter((s) => !s.patch.address?.trim() || isValidAddress(s.patch.address)) // half-typed addresses wait (the field shows red)
  // weeks first: they are the valuable data, so a bad venue edit can't block them
  for (const w of roster.weeks) {
    const i = baseline.weeks.findIndex((b) => b.id === w.id)
    // The save stamp comes from the baseline, not from `w`: an undone week still carries an older one, and the
    // server would refuse it as someone else's edit.
    const next = i >= 0 ? { ...w, updatedAt: baseline.weeks[i].updatedAt } : w
    if (i >= 0 && JSON.stringify(baseline.weeks[i]) === JSON.stringify(next)) continue
    const reply = await request('PUT', `/weeks/${w.id}`, next, patience()).catch((e) => {
      if (e.status !== 409) throw e
      refused = e
    })
    if (!reply) continue
    // The reply writes the time as "…083Z", the database as "…083+00:00" without trailing zeros, and the server
    // compares them as text. Keep the database's form, or this page's next save is refused.
    const saved = structuredClone({ ...next, updatedAt: reply.updatedAt.replace(/\.?0*Z$/, '+00:00') })
    if (i >= 0) baseline.weeks[i] = saved
    else baseline.weeks.push(saved)
  }
  for (const s of sends) {
    await request('PATCH', s.path, s.patch, patience())
    Object.assign(s.was, s.patch)
  }
  if (refused) throw refused
}

// Adding a coach or a preschool. Straight to the server, like the rules; the new row comes back and goes
// into the save baseline too, so the next saveDraft does not see it as an edit of something it never had.
const created = (list) => (row) => {
  baseline[list].push(structuredClone(row))
  return row
}
export const createCoach = (fields) =>
  request('POST', '/coaches', fields).then(created('coaches')).then((coach) => {
    baseline.weeks = withCoach(baseline.weeks, coach) // as on screen, so it isn't saved as an edit of every week
    return coach
  })
export const createSchool = (fields) => request('POST', '/schools', fields).then(created('schools'))

// Rules tab: each change goes straight to the server (not through saveDraft).
export const createRule = (rule) => request('POST', '/rules', rule)
export const updateRule = (id, patch) => request('PATCH', `/rules/${id}`, patch)
export const deleteRule = (id) => request('DELETE', `/rules/${id}`)
