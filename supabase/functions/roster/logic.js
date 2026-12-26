// Pure helpers shared by the Edge Function, the tests and the browser: no Node or Deno imports.
import { normaliseTime } from './plan.js'

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY_MS = 86400000
// The supervisor's standard weekend, used when there is no earlier week to copy.
const WEEKEND_PROGRAMS = [['WCP Robotics (Regular)', 'WCP'], ['WCP Coding', 'WCP'], ['DV Robotics (Regular)', 'DV'],
  ['WCP Robotics (Dream)', 'WCP'], ['DV Robotics (Dream)', 'DV']]

export function isMonday(id) {
  const t = Date.parse(id)
  return /^\d{4}-\d\d-\d\d$/.test(id) && !isNaN(t) && new Date(t).toISOString().slice(0, 10) === id &&
    new Date(t).getUTCDay() === 1
}

export const addDays = (id, n) => new Date(Date.parse(id) + n * DAY_MS).toISOString().slice(0, 10)

// Singapore is UTC+8 with no daylight saving.
export function currentMonday(now) {
  const sg = new Date(now.getTime() + 8 * 3600000)
  return addDays(sg.toISOString().slice(0, 10), -((sg.getUTCDay() + 6) % 7))
}

const short = (iso) => `${+iso.slice(8)}-${MONTHS[+iso.slice(5, 7) - 1]}`

export const weekShell = (id) => ({
  id, label: `${short(id)} to ${short(addDays(id, 6))}`, status: 'draft', changedSincePublish: false, availability: {}, leave: {},
  days: DAY_KEYS.map((key, i) => ({ key, label: key.toUpperCase(), date: short(addDays(id, i)), blocks: [] })),
})

// ---- days off and leave ----

// `week.availability` is a coach's usual week, and an intern's carries into later weeks. `week.leave` lies on top of it
// for one date and never carries over: { "12": { wed: 'al' } }. Half a day is 'al-am' or 'al-pm', where am / pm is the
// half they WORK. A whole day OFF is part of the usual week, so only half of one is ever in here.
export const LEAVE = { off: ['OFF', 'Off day'], al: ['AL', 'Annual leave'], ph: ['PH', 'Public holiday'], oil: ['OIL', 'Off in lieu'], phil: ['PHIL', 'Public holiday in lieu'] }
export const HALVES = { am: { label: 'AM', from: '10:00', to: '14:00', hours: '10am to 2pm' }, pm: { label: 'PM', from: '14:00', to: '18:00', hours: '2pm to 6pm' } }
export const LEAVE_STATES = Object.keys(LEAVE).flatMap((t) => [...(t === 'off' ? [] : [t]), `${t}-am`, `${t}-pm`])

// { leave: 'al' }, with half: 'am' | 'pm' when they work half of it. {} on a usual day.
export const leaveOn = (week, coachId, dayKey) => {
  const [leave, half] = week.leave?.[coachId]?.[dayKey]?.split('-') ?? []
  return leave ? { leave, ...(half && { half }) } : {}
}
// A coach's leave with its days Monday first: the database keeps them in its own order, and the page compares weeks as text.
export const leaveInOrder = (days) => Object.fromEntries(DAY_KEYS.filter((d) => days[d]).map((d) => [d, days[d]]))
// 'available' | 'off' | 'unavailable' that day, leave counted in: a whole day of it is off, half a day is in.
export const availability = (week, coachId, dayKey) => {
  const { leave, half } = leaveOn(week, coachId, dayKey)
  return leave ? (half ? 'available' : 'off') : week.availability[coachId]?.[DAY_KEYS.indexOf(dayKey)] ?? 'unavailable'
}
// "AL", "½ AL"; a plain day off is "OFF".
export const leaveTag = ({ leave = 'off', half }) => `${half ? '½ ' : ''}${LEAVE[leave][0]}`

const norm = (s) => s.toLowerCase().replace(/\s+/g, '')

export function matchSchools(schools, plan) {
  const sheet = new Map(plan.map((p) => [norm(p.name), p]))
  const byId = new Map()
  const unmatched = []
  for (const s of schools) {
    const p = sheet.get(norm(s.name))
    if (p) byId.set(s.id, p)
    else if (s.active) unmatched.push(s.name)
  }
  return { byId, unmatched }
}

export function lessonSlots(planSchool, date) {
  const slots = new Map()
  for (const s of planSchool.students) {
    if (!s.start || s.start > date || (s.end && s.end < date)) continue
    const b = [...s.done, ...s.upcoming].find((x) => x.date === date)
    if (!b) continue
    const time = normaliseTime(s.time)
    const slot = slots.get(time) || { time, students: 0, builds: new Map() }
    slot.students++
    slot.builds.set(b.build, (slot.builds.get(b.build) || 0) + 1)
    slots.set(time, slot)
  }
  return [...slots.values()].sort((a, b) => a.time.localeCompare(b.time)).map((s) => ({
    ...s,
    builds: [...s.builds].map(([build, students]) => ({ build, students }))
      .sort((a, b) => b.students - a.students || a.build.localeCompare(b.build)),
  }))
}

export function buildWeek({ id, coaches, schools, plan, planError, saved, previous }) {
  const week = weekShell(id)
  // The save stamp the client sends back, so a PUT can tell whether someone
  // else saved this week in the meantime. null means "never saved".
  week.updatedAt = saved?.updated_at ?? null
  if (saved) {
    week.status = saved.status
    week.changedSincePublish = saved.changed_since_publish
  }
  const base = (saved || previous)?.data.availability || {}
  // coaches can be hard-deleted by the feedback app; drop their ids so the page and PUT keep working
  const known = new Set(coaches.map((c) => c.id))
  const keep = (list) => list.filter((c) => known.has(c.id))
  // Interns carry their days over; part-timers are worked out from their placements below.
  for (const c of coaches) {
    if (c.employment_type === 'intern') week.availability[String(c.id)] = base[String(c.id)] || Array(7).fill('available')
  }

  // leave belongs to its dates, so only this week's own is read, never the week before's
  week.leave = Object.fromEntries(Object.entries(saved?.data.leave ?? {}).filter(([cid]) => known.has(Number(cid))).map(([cid, days]) => [cid, leaveInOrder(days)]))

  week.days.forEach((day, i) => {
    const date = addDays(id, i)
    const savedDay = saved?.data.days.find((d) => d.key === day.key)
    if (i >= 5) {
      const prev = previous?.data.days.find((d) => d.key === day.key)
      // a preschool's extra class can fall on a weekend; like any lesson it is rebuilt below, not copied
      const programmes = (d) => d.blocks.filter((b) => b.kind !== 'lesson')
      day.blocks = savedDay ? programmes(savedDay).map((b) => ({ ...b, coaches: keep(b.coaches) }))
        : prev ? programmes(prev).map((b) => ({ ...b, id: b.id.replace(previous.id, id), coaches: [] }))
        : [...WEEKEND_PROGRAMS.map(([name, base]) => ({ id: `${id}-${day.key}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          kind: 'program', name, base, slots: [{ time: '09:00 - 16:00' }], coaches: [] })),
          { id: `${id}-${day.key}-others`, kind: 'other', name: 'OTHERS', slots: [], coaches: [] }]
    }
    const lessons = []
    for (const s of schools) {
      const old = savedDay?.blocks.find((b) => b.kind === 'lesson' && b.schoolId === s.id)
      // A removed school stays on the weeks that had it before the one it was removed in, and on a published one. Later
      // saved weeks may still hold it; going by the date means it doesn't return to them once they are past.
      if (!s.active && !(old && (id < currentMonday(s.removed_at ? new Date(s.removed_at) : new Date()) || saved.status === 'published'))) continue
      const p = plan?.byId.get(s.id)
      const slots = p ? lessonSlots(p, date) : []
      const kept = keep(old?.coaches || [])
      // Off its class day a school shows when the sheet has a class (extra or moved) that date. One with coaches
      // stays even if the sheet can't be read just now, or the next save would drop them.
      if (s.class_day?.toUpperCase() !== day.key.toUpperCase() && !slots.length && !kept.length && !(old?.noLesson && !p)) continue
      const block = { id: `${id}-${day.key}-school-${s.id}`, kind: 'lesson', schoolId: s.id, name: s.name, slots, coaches: kept }
      if (old?.noLesson) block.noLesson = true
      else if (p && !slots.length && !block.coaches.length) Object.assign(block, { noLesson: true, holiday: true }) // holiday: from the sheet, never stored; saved coaches mean the admin overrode it
      if (!s.active) block.inactive = true
      if (!p) block.unread = true // not on the lesson plan, or it couldn't be read: no slots doesn't mean no students. Never stored.
      lessons.push(block)
    }
    day.blocks = [...lessons.sort((a, b) => a.name.localeCompare(b.name)), ...day.blocks]
  })
  // Part-timers are X on every day they aren't placed: admins pick them in by hand, so nothing else carries over. A day
  // they asked off stays OFF, on that week only: an X can be booked in one tap, an OFF can't.
  for (const c of coaches) {
    if (c.employment_type === 'intern') continue
    const asked = saved?.data.availability?.[String(c.id)]
    week.availability[String(c.id)] = week.days.map((d, i) => (d.blocks.some((b) => b.coaches.some((x) => x.id === c.id)) ? 'available' : asked?.[i] === 'off' ? 'off' : 'unavailable'))
  }
  return week
}

// Lesson names, slots and counts are rebuilt on every load, so they are never stored.
export const toStored = (week) => ({
  availability: week.availability,
  leave: week.leave ?? {},
  days: week.days.map((d) => ({ key: d.key, blocks: d.blocks.map((b) => b.kind !== 'lesson' ? b
    : { kind: 'lesson', schoolId: b.schoolId, noLesson: !!b.noLesson && !b.holiday, coaches: b.coaches }) })),
})

const ROLES = ['lead', 'coach', 'shadow']
const STATES = ['available', 'off', 'unavailable']

export function validateWeek(week, coachIds) {
  if (!isMonday(week.id)) return 'Week id must be a Monday (YYYY-MM-DD).'
  if (week.days?.length !== 7 || week.days.some((d, i) => d?.key !== DAY_KEYS[i])) return 'A week needs 7 days, Monday first.'
  if (week.days.some((d) => !Array.isArray(d.blocks) || d.blocks.some((b) => !b || !Array.isArray(b.coaches) || b.coaches.some((c) => !c)))) return 'Every day needs blocks, and every block needs coaches.'
  for (const b of week.days.flatMap((d) => d.blocks)) {
    if (b.kind === 'lesson' && !Number.isInteger(b.schoolId)) return 'Every lesson block needs a whole-number schoolId.'
    for (const c of b.coaches) {
      if (!coachIds.has(c.id)) return `Unknown coach ${c.id}.`
      if (!ROLES.includes(c.role)) return `Bad role "${c.role}" for coach ${c.id}.`
    }
  }
  for (const [cid, days] of Object.entries(week.availability || {})) {
    if (!coachIds.has(Number(cid))) return `Unknown coach ${cid}.`
    if (!Array.isArray(days) || days.length !== 7 || days.some((v) => !STATES.includes(v))) return `Bad availability for coach ${cid}.`
  }
  for (const [cid, days] of Object.entries(week.leave ?? {})) {
    if (!coachIds.has(Number(cid))) return `Unknown coach ${cid}.`
    if (!days || Object.entries(days).some(([d, v]) => !DAY_KEYS.includes(d) || !LEAVE_STATES.includes(v))) return `Bad leave for coach ${cid}.`
  }
  return null
}

export const isValidAddress = (text) => typeof text === 'string' && /(^|\s)\d{6}$/.test(text.trim())

export const pickFields = (body, allowed) =>
  Object.fromEntries(allowed.filter((k) => k in body).map((k) => [k, body[k]]))

export function validateCoachFields(f) {
  if ('employment_type' in f && !['intern', 'part-timer'].includes(f.employment_type)) return 'Employment type must be intern or part-timer.'
  if ('mrt_station' in f && f.mrt_station !== null && typeof f.mrt_station !== 'string') return 'MRT station must be text.'
  if ('can_lead' in f && typeof f.can_lead !== 'boolean') return 'Can lead must be true or false.'
  if ('coach_level' in f && !['beginner', 'intermediate', 'advanced'].includes(f.coach_level)) return 'Coach level must be beginner, intermediate or advanced.'
  return null
}

// A preschool's brand, as the feedback site's Schools tab writes it.
export const BRANDS = ['MBR', 'ASH', 'SPL']

// Adding a coach or a preschool from the roster, which until now could only be done on the feedback site.
// Both tables are shared between the two sites, so what is written here has to be what that site would have
// written: for a preschool that means brand, class_day and form_code as well as the name, because its Google
// Form matching and lesson-plan lookup read all three. A row created without them looks complete on the
// roster and quietly does nothing over there.
// `taken` is the existing names, lowercased.
export function validateNewCoach(f, taken) {
  const name = typeof f.name === 'string' ? f.name.trim() : ''
  if (!name) return 'A coach needs a name.'
  if (taken.has(name.toLowerCase())) return `There is already a coach called ${name}.`
  return validateCoachFields(f)
}

export function validateNewSchool(f, taken) {
  const name = typeof f.name === 'string' ? f.name.trim() : ''
  if (!name) return 'A preschool needs a name.'
  if (taken.has(name.toLowerCase())) return `There is already a preschool called ${name}.`
  if (!BRANDS.includes(f.brand)) return `Brand must be one of: ${BRANDS.join(', ')}.`
  if (f.class_day != null && !DAY_KEYS.includes(f.class_day)) return 'Class day must be a day of the week.'
  for (const k of ['form_code', 'station']) {
    if (f[k] != null && typeof f[k] !== 'string') return `${k === 'form_code' ? 'Form code' : 'Station'} must be text.`
  }
  if (f.address != null && !isValidAddress(f.address)) return 'Address must end with a 6-digit postcode.'
  return null
}

// ---- roster rules ----

export const RULE_KINDS = ['fixed_coach', 'max_coaches', 'students_per_coach']
export const CENTRES = ['WCP', 'DV']

// `rules` are the stored rows; the row being edited (same id) is not a duplicate of itself.
export function validateRule(rule, { coachIds, schoolIds, rules }) {
  if (!RULE_KINDS.includes(rule.kind)) return 'Unknown rule kind.'
  if (rule.kind !== 'fixed_coach') {
    const v = rule.value
    const inRange = typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 20
    // Students per coach may be a half, so 3.5 students per coach is allowed; everything else stays whole.
    if (rule.kind === 'students_per_coach') return inRange && Number.isInteger(v * 2) ? null : 'Students per coach must be a number from 1 to 20, in steps of 0.5.'
    return inRange && Number.isInteger(v) ? null : 'Value must be a whole number from 1 to 20.'
  }
  if (!coachIds.has(rule.coach_id)) return 'Unknown coach.'
  // A centre rule (WCP / DV) applies on the days picked; a preschool rule on that school's one lesson day.
  if (rule.base != null) {
    if (!CENTRES.includes(rule.base)) return 'Centre must be WCP or DV.'
    if (rule.school_id != null) return 'Pick a preschool or a centre, not both.'
    const days = rule.days
    if (!Array.isArray(days) || !days.length || days.some((d) => !DAY_KEYS.includes(d)) || new Set(days).size !== days.length) return 'Pick at least one day for the centre.'
  } else if (!schoolIds.has(rule.school_id)) return 'Unknown school.'
  const same = (r) => (rule.base != null ? r.base === rule.base : r.school_id === rule.school_id)
  const twin = rules.some((r) => r.id !== rule.id && r.kind === 'fixed_coach' && r.coach_id === rule.coach_id && same(r))
  return twin ? `That coach is already fixed at that ${rule.base != null ? 'centre' : 'school'}.` : null
}

// ---- travel times (OneMap) ----

// The last standalone 6-digit group: a unit number after the postcode doesn't fool it.
export const postcodeOf = (address) => [...String(address ?? '').matchAll(/(?:^|\D)(\d{6})(?!\d)/g)].at(-1)?.[1] ?? null

// "Sengkang" and "Sengkang MRT" both search as "Sengkang MRT"; "Samudera LRT" stays as typed.
export const stationQuery = (mrt) => (/\b[ml]rt\b/i.test(mrt) ? mrt.trim() : `${mrt.trim()} MRT`)

// Where trips to a school end: its MRT/LRT station, or its postcode while no station is set.
// travel_times.to_postcode holds whichever was used, so changing either one marks the time as stale.
const destOf = (s) => (s.station?.trim() ? stationQuery(s.station) : postcodeOf(s.address))

const fromOf = (c) => c.active && c.mrt_station?.trim()
const currentRows = (rows, coaches, schools) => {
  const from = new Map(coaches.map((c) => [c.id, fromOf(c)]))
  const to = new Map(schools.filter((s) => s.active).map((s) => [s.id, destOf(s)]))
  return rows.filter((r) => from.get(r.coach_id) === r.from_station && to.get(r.school_id) === r.to_postcode)
}

// Coach x school pairs with no current stored time (coaches without an MRT and schools with neither station nor postcode are skipped).
export function pendingPairs(coaches, schools, rows) {
  const done = new Set(currentRows(rows, coaches, schools).map((r) => `${r.coach_id}:${r.school_id}`))
  return coaches.filter(fromOf).flatMap((c) =>
    schools
      .filter((s) => s.active && destOf(s) && !done.has(`${c.id}:${s.id}`))
      .map((s) => ({ coach_id: c.id, school_id: s.id, from_station: fromOf(c), to_postcode: destOf(s) })),
  )
}

// Fastest itinerary in whole minutes, or null when OneMap found none.
export function routeMinutes(reply) {
  const durations = (reply?.plan?.itineraries ?? []).map((i) => i.duration).filter(Number.isFinite)
  return durations.length ? Math.round(Math.min(...durations) / 60) : null
}

export function travelMap(rows, coaches, schools) {
  const travelTimes = {}
  const unrecognised = new Set()
  for (const r of currentRows(rows, coaches, schools)) {
    travelTimes[r.coach_id] = { ...travelTimes[r.coach_id], [r.school_id]: r.minutes }
    if (r.status === 'station-not-found') unrecognised.add(r.coach_id)
  }
  return { travelTimes, unrecognisedStations: [...unrecognised] }
}
