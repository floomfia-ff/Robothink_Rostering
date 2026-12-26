// Pure roster rules. Everything here takes plain data, so the backend can mirror it.
// Mutating helpers (assign/add/remove/setRole/autoFill/setAvailability) expect a cloned week.

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri']
export const INTERN_QUOTA = { weekdays: 4, weekend: 1 }
export const INTERN_WEEKDAY_OFF = ['tue', 'wed']
const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' }

export const isWeekend = (dayKey) => !WEEKDAYS.includes(dayKey)
// Only weekday venue lessons have a Lead; weekend programmes and OTHERS don't.
export const needsLead = (block) => block.kind === 'lesson'
const dayIndex = (week, dayKey) => week.days.findIndex((d) => d.key === dayKey)
const getDay = (week, dayKey) => week.days.find((d) => d.key === dayKey)

// "15:30 - 16:30": 24-hour, start before end.
export function isValidSlotTime(time) {
  const m = /^([01]\d|2[0-3]):([0-5]\d) - ([01]\d|2[0-3]):([0-5]\d)$/.exec((time ?? '').trim())
  return !!m && m[1] + m[2] < m[3] + m[4]
}
export { isValidAddress } from '../../supabase/functions/roster/logic.js'
import { addDays, availability, HALVES, LEAVE, LEAVE_STATES, leaveInOrder, leaveOn, leaveTag } from '../../supabase/functions/roster/logic.js'
export { availability, HALVES, LEAVE, LEAVE_STATES, leaveOn, leaveTag } from '../../supabase/functions/roster/logic.js'

// Which day of this week is today in Singapore (0 = Monday); -1 when this isn't the current week.
export const singaporeToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
export const todayIndex = (week) => {
  const today = singaporeToday()
  return week.days.findIndex((_, i) => addDays(week.id, i) === today)
}

// The Monday of the week a "YYYY-MM-DD" date falls in (weeks are stored by their Monday).
export const mondayOf = (date) => addDays(date, -((new Date(Date.parse(date)).getUTCDay() + 6) % 7))

// Every place coaches report to: active schools, then the WCP / DV bases.
// days = the day labels where a lesson block uses that school / a programme uses that base.
export function venueList(roster) {
  const days = new Map()
  const note = (key, label) => days.set(key, new Set(days.get(key)).add(label))
  for (const w of roster.weeks) for (const d of w.days ?? []) for (const b of d.blocks) {
    if (b.kind === 'lesson' && b.schoolId != null) note('school:' + b.schoolId, d.label)
    else if (b.kind === 'program') note('base:' + b.base, d.label)
  }
  const list = (kind, items) => items.map((v) => ({ kind, id: v.id, name: kind === 'base' ? v.code : v.name, address: v.address ?? '', station: v.station ?? '', days: [...(days.get(kind + ':' + (kind === 'base' ? v.code : v.id)) ?? [])] }))
  return [...list('school', (roster.schools ?? []).filter((s) => s.active)), ...list('base', roster.bases ?? [])]
}

// Lesson times a coach on a half day isn't in for. A weekend programme or OTHERS runs all day, so half of it is fine.
const missedTimes = (week, dayKey, coachId, block) => {
  const { from, to } = HALVES[leaveOn(week, coachId, dayKey).half] ?? {}
  if (!from || block.kind !== 'lesson') return []
  return block.slots.map((s) => s.time).filter((t) => isValidSlotTime(t) && (t.trim().slice(0, 5) < from || t.trim().slice(-5) > to))
}
// Auto-Generate and copying a week only send them where they are in for every lesson, so not where a time is unknown.
const inHours = (week, dayKey, coachId, block) =>
  !leaveOn(week, coachId, dayKey).half || block.kind !== 'lesson' || (block.slots.length > 0 && block.slots.every((s) => isValidSlotTime(s.time)) && !missedTimes(week, dayKey, coachId, block).length)

// 1 when a weekday lesson has students today, else 0. How many coaches it gets comes from the Rules tab (see autoFill).
const mostStudents = (block) => Math.max(0, ...block.slots.map((s) => Number(s.students) || 0))
export function requiredCoaches(block) {
  if (block.kind !== 'lesson' || block.noLesson) return 0
  return mostStudents(block) > 0 ? 1 : 0
}

// Shadows don't count towards the ratio (matches the spreadsheet counts).
export const countedCoaches = (block) => block.coaches.filter((c) => c.role !== 'shadow').length

export function blockStatus(block) {
  if (block.kind === 'other') return null
  if (block.noLesson) return { tone: 'grey', label: 'No lesson' }
  if (block.kind === 'program' && block.coaches.length === 0) return { tone: 'grey', label: 'No class' }
  if (block.kind === 'lesson' && requiredCoaches(block) === 0 && block.coaches.length === 0) return { tone: 'grey', label: 'No students' }
  if (needsLead(block) && !block.coaches.some((c) => c.role === 'lead')) return { tone: 'yellow', label: block.coaches.length ? 'No lead' : 'No coaches' }
  return { tone: 'green', label: 'OK' }
}

export const placementOf = (day, coachId) => day.blocks.find((b) => b.coaches.some((c) => c.id === coachId))

// Weekdays: interns who are in but not at a venue report to WCP.
// Weekends: WCP / DV are the coaches across that base's programmes.
export function baseCoaches(week, dayKey, base, coaches) {
  const day = getDay(week, dayKey)
  if (base === 'WCP' && !isWeekend(dayKey)) {
    return coaches
      .filter((c) => c.employment_type === 'intern' && availability(week, c.id, dayKey) === 'available' && !placementOf(day, c.id))
      .map((c) => ({ id: c.id, role: 'coach' }))
  }
  return day.blocks.filter((b) => b.kind === 'program' && b.base === base).flatMap((b) => b.coaches)
}

export function isWorking(week, dayKey, coach) {
  if (availability(week, coach.id, dayKey) !== 'available') return false
  if (placementOf(getDay(week, dayKey), coach.id)) return true
  return coach.employment_type === 'intern' && !isWeekend(dayKey) // at WCP
}

export function dayTotals(week, dayKey, coaches) {
  const day = getDay(week, dayKey)
  const wcp = isWeekend(dayKey) ? 0 : baseCoaches(week, dayKey, 'WCP', coaches).length
  return {
    assigned: day.blocks.reduce((n, b) => n + countedCoaches(b), 0) + wcp,
    available: coaches.filter((c) => availability(week, c.id, dayKey) === 'available').length,
  }
}

// 'assigned' | 'free' | 'off' | 'unavailable', plus where they are and any leave (see leaveOn).
export function coachDay(week, dayKey, coach) {
  const status = availability(week, coach.id, dayKey)
  const leave = leaveOn(week, coach.id, dayKey)
  if (status !== 'available') return { status, ...leave }
  const block = placementOf(getDay(week, dayKey), coach.id)
  if (block) return { status: 'assigned', where: block.name, ...leave }
  if (isWorking(week, dayKey, coach)) return { status: 'assigned', where: 'WCP', ...leave }
  return { status: 'free', ...leave }
}

// That day in words: "MBR Dover", "Annual leave", "WCP, 10am to 2pm (½ AL)".
export const dayText = (s) =>
  s.status === 'off' ? LEAVE[s.leave ?? 'off'][1]
    : (s.where ?? { unavailable: 'Not available', free: 'Free' }[s.status]) + (s.half ? `, ${HALVES[s.half].hours} (${leaveTag(s)})` : '')

// Names of the coaches whose week is different from what they were sent: where they are, their role, the lesson times,
// or whether they work that day, and which half. Days already over don't count, nor do student numbers and builds, which move on the
// lesson plan all the time.
export function changedSinceSent(week, sent, coaches, today = singaporeToday()) {
  const told = (w, day, coach) => {
    const s = coachDay(w, day.key, coach)
    const block = s.status === 'assigned' ? placementOf(day, coach.id) : undefined
    return { place: JSON.stringify([s.where ?? '', (s.where && s.half) ?? '', block?.coaches.find((c) => c.id === coach.id).role, !!block?.noLesson]), times: block && !block.unread ? block.slots.map((x) => x.time).join() : null }
  }
  return coaches.filter((coach) => week.days.some((day, i) => {
    if (addDays(week.id, i) < today) return false
    const [now, then] = [told(week, day, coach), told(sent, sent.days[i], coach)]
    // times the lesson plan can't give now say nothing; times missing from what was sent are news once they are known
    return now.place !== then.place || (now.times !== null && now.times !== (then.times ?? ''))
  })).map((c) => c.name)
}

// Everyone who could join `block` that day: free or at WCP first, then coaches at other venues, then part-timers who are
// X, then those who can't come (`blocked`). A part-timer is X until someone books them, so picking one is what makes them
// available (`comesIn`); an intern's X carries into later weeks, so that is changed on its own. For a lesson, the nearest
// first within each; `minutes` is the travel time, missing when unknown. `misses`: on a half day, and not in for all of it.
export function coachChoices(week, dayKey, block, coaches, travelTimes = {}) {
  const order = (c) => (c.blocked ? 3 : c.comesIn || c.misses ? 2 : c.day.status === 'free' || c.day.where === 'WCP' ? 0 : 1)
  const far = (c) => c.minutes ?? Infinity
  return coaches
    .filter((c) => !block.coaches.some((x) => x.id === c.id))
    .map((coach) => {
      const day = coachDay(week, dayKey, coach)
      const comesIn = day.status === 'unavailable' && coach.employment_type !== 'intern'
      const misses = missedTimes(week, dayKey, coach.id, block).length > 0
      return { coach, day, comesIn, misses, blocked: day.status === 'off' || (day.status === 'unavailable' && !comesIn), minutes: block.kind === 'lesson' ? travelTimes[coach.id]?.[block.schoolId] : undefined }
    })
    .sort((a, b) => order(a) - order(b) || (far(a) === far(b) ? 0 : far(a) - far(b)))
}

// Coach Profiles level, weakest first. Coaches saved before levels existed fall back to the old Lead Coach toggle.
export const LEVELS = ['beginner', 'intermediate', 'advanced']
export const coachLevel = (c) => (LEVELS.includes(c?.coach_level) ? c.coach_level : c?.can_lead ? 'advanced' : 'beginner')
const rank = (c) => LEVELS.indexOf(coachLevel(c))

// Weekday Leads should be Intermediate or Advanced in Coach Profiles.
export function leadWarnings(week, coaches) {
  const byId = Object.fromEntries(coaches.map((c) => [c.id, c]))
  return week.days.flatMap((d) =>
    d.blocks.flatMap((b) => {
      const lead = needsLead(b) && b.coaches.find((c) => c.role === 'lead')
      const coach = lead && byId[lead.id]
      return coach && !rank(coach) ? [`${d.label} ${d.date}: ${b.name}'s Lead ${coach.name} is a Beginner.`] : []
    }),
  )
}

// The Rules tab's rows as Auto-Generate uses them; rules that are off are ignored.
export function ruleSettings(rules = []) {
  const on = rules.filter((r) => r.active !== false)
  // Postgres numeric can arrive as a string, so read it as a number; anything unusable falls back.
  const num = (kind, fallback) => {
    const v = Number(on.find((r) => r.kind === kind)?.value ?? fallback)
    return Number.isFinite(v) && v > 0 ? v : fallback
  }
  return {
    ratio: num('students_per_coach', 3),
    max: num('max_coaches', 4),
    fixed: on.filter((r) => r.kind === 'fixed_coach' && r.base == null).map(({ coach_id, school_id }) => ({ coach_id, school_id })),
    // fixed at a centre on picked days: weekdays they stay back at WCP, weekends they go to that centre's programme.
    // `note` may name one programme there ("WCP Coding"); without it any of the centre's programmes will do
    centre: on.filter((r) => r.kind === 'fixed_coach' && r.base != null).map(({ coach_id, base, days, note }) => ({ coach_id, base, days: days ?? [], programme: note || null })),
  }
}

// How many coaches a lesson should have: one for every `ratio` students in its biggest class, never past the max.
const coachTarget = (block, { ratio, max }) => Math.min(max, Math.ceil(mostStudents(block) / ratio))

// Mistakes a coach or a school would feel on the day, most urgent first: a class with nobody to teach it, coaches sent
// to a school with no class, then a class with fewer coaches than the Rules tab asks for. An `unread` lesson's students
// aren't known, so nothing is said about it. `everyone` includes coaches removed from the roster: saved weeks keep
// them, but from today on they won't turn up.
export function staffWarnings(week, everyone, rules = [], today = singaporeToday()) {
  const settings = ruleSettings(rules)
  const removed = new Map(everyone.filter((c) => c.active === false).map((c) => [c.id, c.name]))
  const people = (n) => `${n} coach${n === 1 ? '' : 'es'}`
  const [empty, noClass, short] = [[], [], []]
  for (const [i, d] of week.days.entries()) for (const b of d.blocks) {
    if (b.kind !== 'lesson' || b.noLesson || b.unread) continue
    const at = `${d.label} ${d.date}: ${b.name}`
    const students = b.slots.reduce((n, s) => n + (Number(s.students) || 0), 0)
    const coming = b.coaches.filter((c) => addDays(week.id, i) < today || !removed.has(c.id))
    const gone = b.coaches.filter((c) => !coming.includes(c)).map((c) => removed.get(c.id))
    const note = gone.length ? ` Removed from the roster: ${gone.join(', ')}.` : ''
    const have = countedCoaches({ coaches: coming })
    const want = coachTarget(b, settings)
    if (!students) {
      if (b.coaches.length) noClass.push(`${at} has ${people(b.coaches.length)}, but the lesson plan has no class there that day.`)
    } else if (!have) empty.push(`${at} has ${coming.length ? 'only a Shadow' : 'no coaches'} for ${students} student${students === 1 ? '' : 's'}.${note}`)
    else if (have < want) short.push(`${at} has ${people(have)} for a class of ${mostStudents(b)}; the Rules tab asks for ${want}.${note}`)
  }
  return [...empty, ...noClass, ...short]
}

// Coaches on a half day who were put at a lesson they aren't in for.
export function halfDayWarnings(week, coaches) {
  return week.days.flatMap((d) => d.blocks.flatMap((b) => (b.noLesson ? [] : b.coaches.flatMap(({ id }) => {
    const times = missedTimes(week, d.key, id, b)
    const coach = times.length && coaches.find((c) => c.id === id)
    return coach ? [`${d.label} ${d.date}: ${coach.name} only works ${HALVES[leaveOn(week, id, d.key).half].hours}, but ${b.name} is at ${times.join(', ')}.`] : []
  }))))
}

// The centre (WCP / DV) a coach is fixed at on this day, if any.
export const centreFor = (centre, coachId, dayKey) => centre.find((r) => r.coach_id === coachId && r.days.includes(dayKey))?.base

// The weekend programme a centre rule names, or undefined when it names none or that day doesn't have it.
const namedProgramme = (rule, day) => rule?.programme && day.blocks.find((b) => b.kind === 'program' && b.base === rule.base && b.name === rule.programme)

// Lessons that break a rule: a fixed coach not at their school, or more coaches than the max.
export function ruleWarnings(week, coaches, rules = []) {
  const { max, fixed } = ruleSettings(rules)
  const byId = Object.fromEntries(coaches.map((c) => [c.id, c]))
  return week.days.flatMap((d) => {
    const lessons = d.blocks.filter((b) => requiredCoaches(b) > 0)
    const over = lessons.filter((b) => countedCoaches(b) > max)
      .map((b) => `${d.label} ${d.date}: ${b.name} has ${countedCoaches(b)} coaches, more than the max of ${max}.`)
    const misplaced = fixed.flatMap(({ coach_id, school_id }) => {
      const coach = byId[coach_id]
      const b = lessons.find((x) => x.schoolId === school_id)
      if (!coach || !b || b.coaches.some((c) => c.id === coach_id)) return []
      const at = availability(week, coach_id, d.key) === 'available' ? `is ${placementOf(d, coach_id) || !isWeekend(d.key) ? `at ${placementOf(d, coach_id)?.name ?? 'WCP'}` : 'not placed'}` : 'is off'
      return [`${d.label} ${d.date}: ${coach.name} is fixed at ${b.name} but ${at}.`]
    })
    return [...misplaced, ...over]
  }).concat(centreWarnings(week, coaches, rules))
}

// A coach fixed at a centre who is working that day but sent to a preschool (weekday) or not in that centre's
// programme (weekend). One fixed at a named programme is also pointed out when off that day.
function centreWarnings(week, coaches, rules) {
  const { centre } = ruleSettings(rules)
  return week.days.flatMap((d) => centre.flatMap((rule) => {
    const { coach_id, base, days } = rule
    const coach = coaches.find((c) => c.id === coach_id)
    if (!coach || !days.includes(d.key)) return []
    const named = isWeekend(d.key) && namedProgramme(rule, d)
    const off = availability(week, coach_id, d.key) !== 'available'
    const at = placementOf(d, coach_id)
    if (named) return at === named ? [] : [`${d.label} ${d.date}: ${coach.name} is fixed at ${named.name} but is ${off ? 'off' : at ? `at ${at.name}` : 'not placed'}.`]
    if (off) return []
    if (isWeekend(d.key) ? at?.kind === 'program' && at.base === base : !at || at.kind !== 'lesson') return []
    return [`${d.label} ${d.date}: ${coach.name} is fixed at ${base} but is ${at ? `at ${at.name}` : 'not placed'}.`]
  }))
}

// How much of a day counts towards an intern's quota: half for half a day OFF. Other leave stands in for a day they
// would have worked, so it counts as worked, but not on their usual day off.
function dayWorked(week, dayKey, coach) {
  const { leave, half } = leaveOn(week, coach.id, dayKey)
  const part = half ? 0.5 : 1
  const paid = leave && leave !== 'off' && week.availability[coach.id]?.[dayIndex(week, dayKey)] === 'available'
  return (isWorking(week, dayKey, coach) ? part : 0) + (paid ? part : 0)
}

export function quotaWarnings(week, coaches) {
  return coaches
    .filter((c) => c.employment_type === 'intern')
    .map((c) => {
      const total = (days) => days.reduce((n, d) => n + dayWorked(week, d.key, c), 0)
      const weekdays = total(week.days.filter((d) => !isWeekend(d.key)))
      const weekend = total(week.days.filter((d) => isWeekend(d.key)))
      if (weekdays === INTERN_QUOTA.weekdays && weekend === INTERN_QUOTA.weekend) {
        const off = week.days.find((d) => !isWeekend(d.key) && !dayWorked(week, d.key, c))?.key // none when it was taken as two halves
        return !off || INTERN_WEEKDAY_OFF.includes(off) ? null : `Intern ${c.name}'s weekday off is ${DAY_NAMES[off]}; it must be Tuesday or Wednesday.`
      }
      return `Intern ${c.name} is assigned to ${weekdays} weekday${weekdays === 1 ? '' : 's'} + ${weekend} weekend day${weekend === 1 ? '' : 's'}; needs ${INTERN_QUOTA.weekdays} weekdays + ${INTERN_QUOTA.weekend} weekend.${week.leave?.[c.id] ? ' Leave counts as worked.' : ''}`
    })
    .filter(Boolean)
}

// ---- edits (on a cloned week) ----

export const blockNameTaken = (day, name) => day.blocks.some((b) => b.name.trim().toLowerCase() === name.trim().toLowerCase())

// Weekday: a venue lesson. Weekend: a programme at the WCP or DV base. OTHERS stays last.
export function addBlock(week, dayKey, name, base = 'WCP') {
  const day = getDay(week, dayKey)
  name = name.trim()
  if (!name || blockNameTaken(day, name)) return
  const block = isWeekend(dayKey)
    ? { name, kind: 'program', base, slots: [{ time: '09:00 - 16:00' }], coaches: [] }
    : { name, kind: 'lesson', slots: [{ time: '', students: 0 }], coaches: [] }
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  block.id = `${week.id}-${dayKey}-${slug}-${Math.random().toString(36).slice(2, 7)}`
  const others = day.blocks.findIndex((b) => b.kind === 'other')
  day.blocks.splice(others < 0 ? day.blocks.length : others, 0, block)
}

export function removeBlock(week, dayKey, blockId) {
  const day = getDay(week, dayKey)
  day.blocks = day.blocks.filter((b) => b.id !== blockId)
}

// Start the week's placements over; availability is kept.
export function clearCoaches(week) {
  for (const d of week.days) for (const b of d.blocks) b.coaches = []
}

// "Start fresh" before Auto-Generate: takes off everyone it can put back. Shadows and OTHERS are placed by hand only.
const refillable = (b, c) => b.kind !== 'other' && c.role !== 'shadow'
export const hasCoaches = (week) => week.days.some((d) => d.blocks.some((b) => b.coaches.some((c) => refillable(b, c))))
// A lesson marked `unread` keeps who it has: its students aren't known (the lesson plan couldn't be read, or the
// preschool isn't on it), so Auto-Generate couldn't fill it again.
export function startFresh(week) {
  for (const d of week.days) for (const b of d.blocks) if (!b.unread) b.coaches = b.coaches.filter((c) => !refillable(b, c))
}
export const unreadWithCoaches = (week) =>
  [...new Set(week.days.flatMap((d) => d.blocks.filter((b) => b.unread && b.coaches.length).map((b) => b.name)))]

// A coach just added gets the same days the server would give them, on every week that is loaded.
export const withCoach = (weeks, coach) => weeks.map((w) => (w.archived ? w
  : { ...w, availability: { ...w.availability, [coach.id]: Array(7).fill(coach.employment_type === 'intern' ? 'available' : 'unavailable') } }))

// "Copy from a week": `week` (a clone) gets `source`'s placements and roles instead of its own. Lessons match
// by preschool, weekend programmes and OTHERS by name. Interns who are OFF / X that day are left out, and so is anyone
// whose half day misses the lesson; part-timers are X on every day they aren't placed, so copying one in makes them available that day. Returns what was left
// out, as "Name (MON)" for coaches and "Venue (MON)" for a venue this week doesn't have or has No Lesson.
export function copyPlacements(week, source, coaches) {
  const byId = Object.fromEntries(coaches.map((c) => [c.id, c]))
  const skipped = []
  const misses = []
  const missing = []
  clearCoaches(week)
  for (const day of week.days) {
    const seen = new Set()
    for (const s of getDay(source, day.key)?.blocks ?? []) {
      if (!s.coaches.length) continue
      const b = day.blocks.find((x) => (s.kind === 'lesson' ? x.kind === 'lesson' && x.schoolId === s.schoolId : x.kind === s.kind && x.name === s.name))
      if (!b || b.noLesson) {
        missing.push(`${s.name} (${day.label})`)
        continue
      }
      for (const c of s.coaches) {
        const coach = byId[c.id]
        if (!coach || seen.has(c.id)) continue
        const state = availability(week, c.id, day.key)
        if (state === 'off' || (state !== 'available' && coach.employment_type === 'intern')) {
          skipped.push(`${coach.name} (${day.label})`)
          continue
        }
        if (!inHours(week, day.key, c.id, b)) {
          misses.push(`${coach.name} (${day.label}) only works ${HALVES[leaveOn(week, c.id, day.key).half].hours}`)
          continue
        }
        comeIn(week, day.key, c.id)
        seen.add(c.id)
        b.coaches.push({ id: c.id, role: c.role })
      }
    }
  }
  return { skipped, misses, missing }
}

// No Lesson frees the coaches (interns fall back to WCP).
export function setNoLesson(week, dayKey, blockId, on) {
  const block = getDay(week, dayKey).blocks.find((b) => b.id === blockId)
  if (on) {
    block.noLesson = true
    block.coaches = []
  } else delete block.noLesson
  delete block.holiday // an admin's explicit toggle is stored, not treated as sheet-derived
}

function findSlot(day, coachId) {
  for (const b of day.blocks) {
    const i = b.coaches.findIndex((c) => c.id === coachId)
    if (i >= 0) return { block: b, index: i }
  }
  return null
}

// Whoever is placed on a day is in that day: an X part-timer becomes available by being picked.
const comeIn = (week, dayKey, coachId) => {
  if (availability(week, coachId, dayKey) === 'available') return // in already, maybe for half a day
  week.availability[coachId] ??= Array(week.days.length).fill('unavailable')
  week.availability[coachId][dayIndex(week, dayKey)] = 'available'
}

// Put newId into this position. If newId is placed elsewhere that day, the two coaches trade places.
// Roles stay with the position, so a Lead slot stays a Lead slot.
export function assignCoach(week, dayKey, blockId, index, newId) {
  const day = getDay(week, dayKey)
  const block = day.blocks.find((b) => b.id === blockId)
  const oldId = block.coaches[index].id
  const other = findSlot(day, newId)
  if (other) other.block.coaches[other.index].id = oldId
  block.coaches[index].id = newId
  comeIn(week, dayKey, newId)
}

export function addCoach(week, dayKey, blockId, coachId) {
  const day = getDay(week, dayKey)
  const prev = findSlot(day, coachId)
  if (prev) prev.block.coaches.splice(prev.index, 1)
  const block = day.blocks.find((b) => b.id === blockId)
  const lead = needsLead(block) && !block.coaches.some((c) => c.role === 'lead')
  block.coaches.push({ id: coachId, role: lead ? 'lead' : 'coach' })
  comeIn(week, dayKey, coachId)
}

// Drag-and-drop: move a coach to another block on the same day (null = off the venue, back to base).
export function moveCoach(week, dayKey, coachId, toBlockId) {
  const day = getDay(week, dayKey)
  const from = findSlot(day, coachId)
  if (from?.block.id === toBlockId) return
  if (!toBlockId) return from && from.block.coaches.splice(from.index, 1)
  addCoach(week, dayKey, toBlockId, coachId)
}

// Drag-and-drop onto another coach: the two trade places (roles stay with the position, like assignCoach).
// A target at base (not placed) takes the dragged coach's spot, and the dragged coach goes back to base.
export function swapCoaches(week, dayKey, draggedId, targetId) {
  if (draggedId === targetId) return
  const day = getDay(week, dayKey)
  const target = findSlot(day, targetId)
  if (target) return assignCoach(week, dayKey, target.block.id, target.index, draggedId)
  const from = findSlot(day, draggedId)
  if (from) from.block.coaches[from.index].id = targetId
}

// What changed between two versions of a week: keys are `${blockId}:${coachId}`.
export function diffAssignments(before, after) {
  const placed = (w) => {
    const m = new Map()
    for (const d of w.days) for (const b of d.blocks) for (const c of b.coaches) m.set(`${b.id}:${c.id}`, c.role)
    return m
  }
  const a = placed(before)
  const b = placed(after)
  const added = [...b.keys()].filter((k) => !a.has(k))
  const removed = [...a.keys()].filter((k) => !b.has(k))
  const newLeads = [...b].filter(([k, role]) => role === 'lead' && a.has(k) && a.get(k) !== 'lead').map(([k]) => k)
  return { added, removed, newLeads }
}

export function removeCoach(week, dayKey, blockId, index) {
  getDay(week, dayKey).blocks.find((b) => b.id === blockId).coaches.splice(index, 1)
}

export function setRole(week, dayKey, blockId, index, role) {
  const block = getDay(week, dayKey).blocks.find((b) => b.id === blockId)
  if (role === 'lead') block.coaches.forEach((c) => c.role === 'lead' && (c.role = 'coach'))
  block.coaches[index].role = role
}

// The coach's usual week: 'available', 'off' or 'unavailable'. Leave that day stays on top of it.
export function setUsual(week, dayKey, coachId, status) {
  week.availability[coachId][dayIndex(week, dayKey)] = status
  takeOff(week, dayKey, coachId)
}

// An intern's usual day also changes in every later week. Picking the usual state again on a day of leave only ends that leave.
export const carriesOn = (week, dayKey, coach, status) =>
  coach?.employment_type === 'intern' && !LEAVE_STATES.includes(status) &&
  !(leaveOn(week, coach.id, dayKey).leave && week.availability[coach.id]?.[dayIndex(week, dayKey)] === status)

// Any of the above, which also ends leave that day, or one of LEAVE_STATES for this date only.
export function setAvailability(week, dayKey, coachId, status) {
  const { [dayKey]: _, ...mine } = week.leave?.[coachId] ?? {}
  if (LEAVE_STATES.includes(status)) mine[dayKey] = status
  const { [coachId]: __, ...others } = week.leave ?? {}
  week.leave = Object.keys(mine).length ? { ...others, [coachId]: leaveInOrder(mine) } : others
  if (LEAVE_STATES.includes(status)) takeOff(week, dayKey, coachId)
  else setUsual(week, dayKey, coachId, status)
}

// Someone who isn't in leaves that day's venues.
function takeOff(week, dayKey, coachId) {
  if (availability(week, coachId, dayKey) === 'available') return
  const slot = findSlot(getDay(week, dayKey), coachId)
  if (slot) slot.block.coaches.splice(slot.index, 1)
}

// Fewest Leads this week wins; ties are random.
export function pickLead(pool, leadCount) {
  const fewest = Math.min(...pool.map((c) => leadCount[c.id] ?? 0))
  const tied = pool.filter((c) => (leadCount[c.id] ?? 0) === fewest)
  return tied[Math.floor(Math.random() * tied.length)]
}

// Draft fill: keep valid assignments, drop unavailable/double-booked coaches. Weekdays follow the Rules tab:
// fixed coaches first, then each school's target (students / ratio, rounded up, never past the max) is filled,
// a Lead Coach first, by the school with the most students per coach taking its nearest free coach, then coaches
// trade places to share the travel out; anyone left stays at WCP. Weekends spread leftovers across running programmes and split coaches over Sat / Sun.
// Leads are shared out evenly. `travel` is { coachId: { schoolId: minutes } }, unknown times last.
// shortcut: greedy, one school at a time; a full matching over all schools could lower total travel a little more.
// `before`: the week as it was, when `week` was just emptied by startFresh. It says which weekend programmes had a
// class and who was in on both weekend days, which the emptied week can't.
export function autoFill(week, coaches, travel = {}, rules = [], before = null) {
  const settings = ruleSettings(rules)
  const { max, fixed, centre } = settings
  const byId = Object.fromEntries(coaches.map((c) => [c.id, c]))
  const leadCount = {}
  for (const d of week.days) for (const b of d.blocks) for (const c of b.coaches) {
    if (c.role === 'lead') leadCount[c.id] = (leadCount[c.id] ?? 0) + 1
  }

  // Interns without days off get them, so they work 4 weekdays + 1 weekend day: the weekday off is Tue or Wed
  // and each off goes to the day fewer interns already have off. A day they're already placed on is kept, and so is
  // leave: it uses up a day they would have worked. Someone with half days OFF has them arranged by hand.
  const interns = coaches.filter((c) => c.employment_type === 'intern')
  const offCount = (k) => interns.filter((c) => availability(week, c.id, k) === 'off').length
  for (const c of interns) {
    const free = (k) => week.availability[c.id]?.[dayIndex(week, k)] === 'available' && !(leaveOn(week, c.id, k).leave === 'off')
    const noLeave = (k) => !leaveOn(week, c.id, k).leave
    // a day at their fixed school counts as placed, so it never becomes their day off
    const fixedOn = (k) => fixed.some((r) => r.coach_id === c.id && getDay(week, k)?.blocks.some((b) => b.schoolId === r.school_id && requiredCoaches(b) > 0)) || !!centreFor(centre, c.id, k)
    const placed = (k) => {
      const at = placementOf(getDay(week, k), c.id)
      return at?.unread ? 2 : at || fixedOn(k) ? 1 : 0 // an unread lesson comes last: nobody could take their place there
    }
    const pickOff = (...days) => {
      const [best, other] = days.filter(noLeave).sort((x, y) => placed(x) - placed(y) || offCount(x) - offCount(y))
      return best && !other && placed(best) ? undefined : best // leave took the other day, so nobody is pulled off this one
    }
    const giveOff = (k) => !k || placementOf(getDay(week, k), c.id)?.unread || setAvailability(week, k, c.id, 'off')
    if (WEEKDAYS.every(free)) giveOff(pickOff(...INTERN_WEEKDAY_OFF))
    if (getDay(week, 'sat') && free('sat') && free('sun')) giveOff(pickOff('sat', 'sun'))
  }

  // Coaches free on both weekend days and not yet placed on either get one day each, filling the
  // quieter day first, so Saturday and Sunday split evenly.
  const weekendDay = {}
  const sat = getDay(week, 'sat')
  const sun = getDay(week, 'sun')
  if (sat && sun) {
    const placedOn = (day) => new Set(day.blocks.flatMap((b) => b.coaches.map((c) => c.id)))
    const count = { sat: placedOn(sat).size, sun: placedOn(sun).size }
    for (const c of coaches) {
      const both = ['sat', 'sun'].every((k) => availability(week, c.id, k) === 'available')
      if (!both || placementOf(sat, c.id) || placementOf(sun, c.id)) continue
      if (before && ['sat', 'sun'].every((k) => placementOf(getDay(before, k), c.id))) continue // was in on both: stays on both
      // fixed at a centre, or at a preschool with an extra class, on one of them: that one
      const fixedDay = ['sat', 'sun'].filter((k) => centreFor(centre, c.id, k)
        || fixed.some((r) => r.coach_id === c.id && getDay(week, k).blocks.some((b) => b.schoolId === r.school_id && requiredCoaches(b) > 0)))
      const day = fixedDay.length === 1 ? fixedDay[0] : count.sat <= count.sun ? 'sat' : 'sun'
      weekendDay[c.id] = day
      count[day]++
    }
  }

  const spent = {} // weekday travel minutes given out so far this week, for the trades in step 4
  for (const day of week.days) {
    const seen = new Set()
    for (const b of day.blocks) {
      b.coaches = b.coaches.filter((c) => {
        const atWcp = !isWeekend(day.key) && b.kind === 'lesson' && !b.unread && centreFor(centre, c.id, day.key) // fixed at a centre: off the preschool
        const ok = availability(week, c.id, day.key) === 'available' && !seen.has(c.id) && !atWcp
        seen.add(c.id)
        return ok
      })
    }
    // Part-timers only come in when free that day, so use them before pulling interns off WCP.
    let free = coaches
      .filter((c) => availability(week, c.id, day.key) === 'available' && !seen.has(c.id))
      .sort((a, b) => (a.employment_type === b.employment_type ? 0 : a.employment_type === 'part-timer' ? -1 : 1))
      .map((c) => c.id)
    // Interns already on the other weekend day are kept back: one weekend day each.
    const otherWeekendDay = day.key === 'sat' ? 'sun' : 'sat'
    const isDouble = (id) => isWeekend(day.key) && byId[id].employment_type === 'intern' && isWorking(week, otherWeekendDay, byId[id])
    free = free.filter((id) => !isDouble(id) && (!weekendDay[id] || weekendDay[id] === day.key))
    // Weekend programmes that take coaches: the ones already running, or all of them if none is.
    const had = before && getDay(before, day.key)?.blocks.filter(countedCoaches).map((b) => b.id)
    const open = (programs) => {
      const running = programs.filter((b) => countedCoaches(b) || had?.includes(b.id))
      return running.length ? running : programs
    }
    const emptiest = (list) => list.reduce((a, b) => (countedCoaches(b) < countedCoaches(a) ? b : a))
    // 0. fixed at a centre today: weekdays they stay at WCP (never sent out); weekends they join the programme
    // the rule names, or else that centre's emptiest running one (an empty one if none is running), when the centre has one that day
    for (const id of free.filter((x) => centreFor(centre, x, day.key))) {
      if (!isWeekend(day.key)) {
        free.splice(free.indexOf(id), 1)
        continue
      }
      const rule = centre.find((r) => r.coach_id === id && r.days.includes(day.key))
      const named = namedProgramme(rule, day)
      const targets = named ? [named] : open(day.blocks.filter((b) => b.kind === 'program' && b.base === rule.base))
      if (!targets.length) continue
      emptiest(targets).coaches.push({ id, role: 'coach' })
      free.splice(free.indexOf(id), 1)
    }

    const lessons = day.blocks.filter((x) => requiredCoaches(x) > 0)
    const fits = (id, b) => inHours(week, day.key, id, b)
    const level = (id) => rank(byId[id])
    const hasLevel = (b, lv) => b.coaches.some((c) => byId[c.id] && level(c.id) >= lv)
    const mins = (id, b) => travel[id]?.[b.schoolId] ?? Infinity
    const placed = new Set() // coaches this run put on a weekday school; only these and those left at WCP may trade below
    // The school with the most students per coach first on a tie; an empty school beats any staffed one.
    const load = (b) => mostStudents(b) / countedCoaches(b)
    // Moves one coach from `from` out of `free` into one of `blocks`: part-timers first, then anyone but a second
    // Lead Coach for the school, then the shortest trip over every school/coach pair, then the busier school.
    const placeNearest = (blocks, from = free) => {
      let best = null
      for (const b of blocks) for (const id of from) {
        if (!fits(id, b)) continue
        const cost = [byId[id].employment_type === 'part-timer' ? 0 : 1, level(id) && hasLevel(b, level(id)) ? 1 : 0, mins(id, b), -load(b), -mostStudents(b)]
        const i = best ? cost.findIndex((v, k) => v !== best.cost[k]) : 0
        if (!best || (i >= 0 && cost[i] < best.cost[i])) best = { b, id, cost }
      }
      free.splice(free.indexOf(best.id), 1)
      best.b.coaches.push({ id: best.id, role: 'coach' })
      if (!isWeekend(day.key)) placed.add(best.id)
      return best.b
    }
    const target = (b) => coachTarget(b, settings)
    // 1a. a coach fixed at a preschool that has No Lesson today stays at WCP rather than being sent to another
    // school, unless another of their fixed schools has a lesson today. To send them somewhere anyway, drag them
    // there by hand: placements made by hand are kept above.
    for (const id of [...free]) {
      const mine = fixed.filter((r) => r.coach_id === id)
      const today = mine.map((r) => day.blocks.find((b) => b.kind === 'lesson' && b.schoolId === r.school_id)).filter(Boolean)
      if (!isWeekend(day.key) && today.length && today.every((b) => requiredCoaches(b) === 0)) free.splice(free.indexOf(id), 1)
    }
    // 1. fixed coaches go to their school (first by school name wins), unless it is already full
    const named = (r) => lessons.find((b) => b.schoolId === r.school_id)?.name ?? ''
    for (const r of [...fixed].sort((x, y) => named(x).localeCompare(named(y)))) {
      const b = lessons.find((x) => x.schoolId === r.school_id)
      if (!b || !free.includes(r.coach_id) || countedCoaches(b) >= max || !fits(r.coach_id, b)) continue
      free.splice(free.indexOf(r.coach_id), 1)
      b.coaches.push({ id: r.coach_id, role: 'coach' })
    }
    // Shortest trips are handed out first, but the school with the most students per coach always goes next, so
    // when there aren't enough coaches to fill everyone the shortfall is shared out by class size instead of
    // leaving one school full and another on two. Travel time then picks between schools that are equally busy.
    const canGo = (blocks, from) => blocks.some((b) => from.some((id) => fits(id, b)))
    for (;;) {
      const under = lessons.filter((b) => countedCoaches(b) < target(b) && canGo([b], free))
      const needs = under.filter((b) => !hasLevel(b, 2))
      const advanced = free.filter((id) => level(id) === 2)
      const backup = under.filter((b) => !hasLevel(b, 1))
      const intermediate = free.filter((id) => level(id) === 1)
      // 2. an Advanced coach at every school that has none yet, shortest trip first
      if (canGo(needs, advanced)) placeNearest(needs, advanced)
      // 2b. out of Advanced coaches: an Intermediate at every school still without either
      else if (canGo(backup, intermediate)) placeNearest(backup, intermediate)
      // 3. up to each school's target, the school with the most students per coach first and the shortest trip
      // among those; anyone left stays at WCP
      else if (under.length) {
        const busiest = Math.max(...under.map(load))
        placeNearest(under.filter((b) => load(b) === busiest))
      } else break
    }
    // 4. weekdays: two coaches of the same type trade when it makes the week fairer, counting anyone left at WCP as a
    // trip of 0, so a nearer intern there can take a farther one's place. Fairer = a lower sum of squared weekly
    // minutes: every extra minute weighs more on whoever has travelled most. No trade when a trip time is unknown or
    // a school would lose its Advanced or Intermediate coach. Fixed and hand-placed coaches stay; Leads come after.
    if (!isWeekend(day.key)) {
      const spots = [
        ...lessons.flatMap((b) => b.coaches.filter((c) => placed.has(c.id)).map((c) => ({ c, b }))),
        ...free.map((id) => ({ c: { id }, b: null })),
      ]
      const trip = (id, b) => (b ? mins(id, b) : 0)
      const weekly = (id, b) => ((spent[id] ?? 0) + trip(id, b)) ** 2
      const cover = (b) => [b && hasLevel(b, 2), b && hasLevel(b, 1)]
      const kept = (before, after) => before.every((had, i) => !had || after[i])
      for (let swapped = true; swapped; ) {
        swapped = false
        for (const x of spots) for (const y of spots) {
          const [i, j] = [x.c.id, y.c.id]
          if (x.b === y.b || byId[i].employment_type !== byId[j].employment_type) continue
          if ((y.b && !fits(i, y.b)) || (x.b && !fits(j, x.b))) continue
          const now = weekly(i, x.b) + weekly(j, y.b)
          if (!Number.isFinite(now) || !(weekly(i, y.b) + weekly(j, x.b) < now)) continue
          const before = [cover(x.b), cover(y.b)]
          ;[x.c.id, y.c.id] = [j, i]
          if (kept(before[0], cover(x.b)) && kept(before[1], cover(y.b))) swapped = true
          else [x.c.id, y.c.id] = [i, j] // a school would lose its Advanced / Intermediate coach: undo
        }
      }
      for (const b of lessons) for (const c of b.coaches) if (Number.isFinite(mins(c.id, b))) spent[c.id] = (spent[c.id] ?? 0) + mins(c.id, b)
    }
    if (isWeekend(day.key)) {
      // Leftovers go to programmes that are running; only open an empty one if none are.
      const targets = open(day.blocks.filter((b) => b.kind === 'program'))
      while (free.length && targets.length) emptiest(targets).coaches.push({ id: free.shift(), role: 'coach' })
    }
    for (const b of day.blocks) {
      const pool = b.coaches.filter((c) => c.role !== 'shadow')
      if (needsLead(b) && pool.length && !b.coaches.some((c) => c.role === 'lead')) {
        const top = Math.max(...pool.map((c) => rank(byId[c.id]))) // the highest level there leads
        const lead = pickLead(pool.filter((c) => rank(byId[c.id]) === top), leadCount)
        lead.role = 'lead'
        leadCount[lead.id] = (leadCount[lead.id] ?? 0) + 1
      }
    }
  }
}
