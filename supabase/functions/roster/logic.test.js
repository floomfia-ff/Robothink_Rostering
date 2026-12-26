// Run: npm test. Checks week building, storing and validation.
import assert from 'node:assert/strict'
import * as L from './logic.js'

const child = (name, time, build, extra = {}) => ({ name, level: 'K1', time, type: 'R', start: '2026-01-01', end: '',
  trial: false, done: [], next: null, upcoming: [{ week: 1, date: '2026-11-05', build, count: 1 }], total: 1, ...extra })
const plan = [{ name: 'MBR TOA PAYOH (THU)', day: 'THU', classStart: '2026-01-01', students: [
  child('Secret Child A', '1600 - 1700', 'L1-2A'),
  child('Secret Child B', '16:00-17:00', 'L1-3B'),
  child('Secret Child C', '', 'L1-2A'),
  child('Left Child', '1600 - 1700', 'L1-2A', { end: '2026-10-01' }),
  child('Future Child', '1600 - 1700', 'L1-2A', { start: '2026-12-01' }),
] }]

const coaches = [{ id: 1, name: 'Coach One', active: true, employment_type: 'intern', mrt_station: 'Bukit Batok MRT' },
                 { id: 2, name: 'Coach Two', active: true, employment_type: 'part-timer', mrt_station: null }]

// matches schools ignoring case and spaces
const dbSchools = [{ id: 5, name: 'MBR Toa Payoh (Thu)', class_day: 'THU', active: true, address: '' },
                   { id: 6, name: 'MBR Nowhere', class_day: 'THU', active: true, address: '' }]
const m = L.matchSchools(dbSchools, plan)
assert.equal(m.byId.get(5).name, 'MBR TOA PAYOH (THU)')
assert.deepEqual(m.unmatched, ['MBR Nowhere'])

// blank class time is its own slot; left / not-started children excluded
const slots = L.lessonSlots(m.byId.get(5), '2026-11-05')
assert.deepEqual(slots.map((s) => [s.time, s.students]), [['', 1], ['16:00 - 17:00', 2]])
assert.deepEqual(slots[1].builds, [{ build: 'L1-2A', students: 1 }, { build: 'L1-3B', students: 1 }])

// no children that date is a holiday
const wk = L.buildWeek({ id: '2026-11-02', coaches, schools: dbSchools, plan: m, planError: null, saved: null, previous: null })
const thu = wk.days.find((d) => d.key === 'thu')
assert.equal(thu.blocks.find((b) => b.schoolId === 5).noLesson, undefined)
const wk2 = L.buildWeek({ id: '2026-11-09', coaches, schools: dbSchools, plan: m, planError: null, saved: null, previous: null })
assert.equal(wk2.days[3].blocks.find((b) => b.schoolId === 5).noLesson, true)

// a sheet holiday is not stored, so it clears once the sheet gets a lesson that day
const holidaySaved = { id: '2026-11-09', status: 'draft', changed_since_publish: false, data: L.toStored(wk2) }
const lessonLater = [{ ...plan[0], students: [child('Secret Child A', '1600 - 1700', 'L1-2A', { upcoming: [{ week: 2, date: '2026-11-12', build: 'L1-2A', count: 1 }] })] }]
const reopened = L.buildWeek({ id: '2026-11-09', coaches, schools: dbSchools, plan: L.matchSchools(dbSchools, lessonLater), planError: null, saved: holidaySaved, previous: null })
assert.equal(reopened.days[3].blocks.find((b) => b.schoolId === 5).noLesson, undefined)

// weekend with no earlier week = the standard programmes + OTHERS; availability defaults to available
for (const day of wk.days.slice(5)) {
  assert.deepEqual(day.blocks.map((b) => b.name), ['WCP Robotics (Regular)', 'WCP Coding', 'DV Robotics (Regular)', 'WCP Robotics (Dream)', 'DV Robotics (Dream)', 'OTHERS'])
  assert.ok(day.blocks.every((b) => b.coaches.length === 0))
  assert.deepEqual(day.blocks.slice(0, 5).map((b) => b.base), ['WCP', 'WCP', 'DV', 'WCP', 'DV'])
}
assert.deepEqual(wk.availability[String(coaches[0].id)], Array(7).fill('available'))

// part-timers start every new week unavailable (admins pick them in by hand); interns carry over
assert.deepEqual(wk.availability['2'], Array(7).fill('unavailable'), 'part-timer starts as X')
const lastWeek = { id: '2026-10-26', status: 'draft', changed_since_publish: false,
  data: { availability: { 1: ['available', 'off', ...Array(4).fill('available'), 'off'], 2: Array(7).fill('available') }, days: [] } }
const nextWk = L.buildWeek({ id: '2026-11-02', coaches, schools: dbSchools, plan: null, planError: 'x', saved: null, previous: lastWeek })
assert.deepEqual(nextWk.availability['1'], lastWeek.data.availability[1], "intern's days off carry over")
assert.deepEqual(nextWk.availability['2'], Array(7).fill('unavailable'), 'part-timer back to X in a new week')
// ...and on any week, saved or not, a part-timer is X on every day they are not actually placed
const placedMon = { ...lastWeek, data: { ...lastWeek.data, days: [{ key: 'thu', blocks: [{ kind: 'lesson', schoolId: 5, noLesson: false, coaches: [{ id: 2, role: 'coach' }] }] }] } }
const savedWk = L.buildWeek({ id: '2026-10-26', coaches, schools: dbSchools, plan: null, planError: 'x', saved: placedMon, previous: null })
assert.deepEqual(savedWk.availability['2'], ['unavailable', 'unavailable', 'unavailable', 'available', 'unavailable', 'unavailable', 'unavailable'], 'only the day they work stays available')
assert.deepEqual(savedWk.availability['1'], lastWeek.data.availability[1], 'interns are left as saved')

// leave belongs to its dates: kept on its own week, never carried into the next, and the usual days off still are
{
  const leave = { 1: { mon: 'al', tue: 'ph', wed: 'off-pm' }, 2: { thu: 'oil-am' } }
  const mine = { ...lastWeek, data: { ...lastWeek.data, leave: { ...leave, 99: { mon: 'al' } } } }
  const args = { coaches, schools: dbSchools, plan: null, planError: 'x' }
  const same = L.buildWeek({ ...args, id: '2026-10-26', saved: mine, previous: null })
  assert.deepEqual(same.leave, leave, 'a deleted coach is dropped')
  assert.deepEqual(L.toStored(same).leave, leave)
  const next = L.buildWeek({ ...args, id: '2026-11-02', saved: null, previous: mine })
  assert.deepEqual([next.leave, next.availability['1']], [{}, lastWeek.data.availability[1]])
  assert.deepEqual(L.buildWeek({ ...args, id: '2026-10-26', saved: lastWeek, previous: null }).leave, {}, 'saved before there was leave')
  const jumbled = { ...mine, data: { ...mine.data, leave: { 1: { wed: 'off-pm', tue: 'ph', mon: 'al' }, 2: leave[2] } } }
  assert.equal(JSON.stringify(L.buildWeek({ ...args, id: '2026-10-26', saved: jumbled, previous: null }).leave), JSON.stringify(leave), 'days in week order')
  const on = (c, d) => [L.availability(same, c, d), L.leaveOn(same, c, d)]
  assert.deepEqual(on(1, 'mon'), ['off', { leave: 'al' }])
  assert.deepEqual(on(1, 'wed'), ['available', { leave: 'off', half: 'pm' }])
  assert.deepEqual(on(2, 'thu'), ['available', { leave: 'oil', half: 'am' }], 'half a day in, though a part-timer is X')
  assert.deepEqual(on(1, 'thu'), ['available', {}])
  assert.deepEqual([L.leaveTag({}), L.leaveTag({ leave: 'phil' }), L.leaveTag({ leave: 'al', half: 'am' })], ['OFF', 'PHIL', '½ AL'])
  const check = (l) => L.validateWeek({ ...same, leave: l }, new Set([1, 2]))
  for (const fine of [undefined, {}, leave, ...L.LEAVE_STATES.map((s) => ({ 1: { sun: s } }))]) assert.equal(check(fine), null)
  for (const bad of [{ 9: { mon: 'al' } }, { 1: null }, { 1: { xyz: 'al' } }, { 1: { mon: 'off' } }, { 1: { mon: 'al-xx' } }, { 1: { mon: 'available' } }, { 1: { mon: null } }, { 1: ['al'] }]) assert.equal(typeof check(bad), 'string', JSON.stringify(bad))
}

// saved decisions keep coaches, fresh counts replace stale ones
const saved = { id: '2026-11-02', status: 'published', changed_since_publish: false,
  data: L.toStored({ ...wk, days: wk.days.map((d) => d.key !== 'thu' ? d :
    { ...d, blocks: d.blocks.map((b) => b.schoolId === 5 ? { ...b, coaches: [{ id: 1, role: 'lead' }], slots: [{ time: 'x', students: 99 }] } : b) }) }) }
const merged = L.buildWeek({ id: '2026-11-02', coaches, schools: dbSchools, plan: m, planError: null, saved, previous: null })
const tp = merged.days[3].blocks.find((b) => b.schoolId === 5)
assert.deepEqual(tp.coaches, [{ id: 1, role: 'lead' }])
assert.equal(tp.slots.reduce((n, s) => n + s.students, 0), 3)
assert.equal(merged.status, 'published')
assert.ok(!JSON.stringify(saved.data.days.flatMap((d) => d.blocks).filter((b) => b.kind === 'lesson')).includes('students'), 'lesson counts are never stored')

// an extra or moved class: the school also shows on that date, whatever its class day
const off = (date) => L.matchSchools(dbSchools, [{ ...plan[0], students: [child('Secret Child A', '1600 - 1700', 'L1-2A', {
  upcoming: [{ week: 1, date: '2026-11-05', build: 'L1-2A', count: 1 }, { week: 2, date, build: 'L1-2B', count: 1 }] })] }])
const at = (week, key, id = 5) => week.days.find((d) => d.key === key).blocks.filter((b) => b.kind === 'lesson' && b.schoolId === id)
const week1 = { id: '2026-11-02', coaches, schools: dbSchools, planError: null, saved: null, previous: null }
const extra = L.buildWeek({ ...week1, plan: off('2026-11-03') })
assert.deepEqual(at(extra, 'tue')[0].slots, [{ time: '16:00 - 17:00', students: 1, builds: [{ build: 'L1-2B', students: 1 }] }])
assert.equal(at(extra, 'thu').length, 1, 'the usual class is still there')
assert.deepEqual(['mon', 'wed', 'fri', 'sat', 'sun'].flatMap((k) => at(extra, k)), [], 'and nowhere else')
assert.equal(L.validateWeek(extra, new Set([1, 2])), null)
// a preschool added from the roster has its day in small letters
assert.equal(at(L.buildWeek({ ...week1, plan: null, schools: dbSchools.map((s) => ({ ...s, class_day: s.class_day?.toLowerCase() })) }), 'thu').length, 1)
// its coaches are kept while the sheet can't be read, and after the class is taken off it
at(extra, 'tue')[0].coaches = [{ id: 1, role: 'lead' }]
const extraSaved = { id: '2026-11-02', status: 'draft', changed_since_publish: false, data: L.toStored(extra) }
for (const p of [null, m]) assert.deepEqual(at(L.buildWeek({ ...week1, plan: p, saved: extraSaved }), 'tue')[0].coaches, [{ id: 1, role: 'lead' }])
extraSaved.data.days[1].blocks[0].coaches = []
assert.deepEqual(at(L.buildWeek({ ...week1, plan: m, saved: extraSaved }), 'tue'), [], 'no class and no coaches: gone')
extraSaved.data.days[1].blocks[0].coaches = [{ id: 99, role: 'lead' }]
assert.deepEqual(at(L.buildWeek({ ...week1, plan: m, saved: extraSaved }), 'tue'), [], 'its only coach was deleted: gone')
// on a weekend it sits above the programmes, survives a save, and isn't copied into the next week
const sat = L.buildWeek({ ...week1, plan: off('2026-11-07') })
assert.deepEqual(sat.days[5].blocks.map((b) => b.name), ['MBR Toa Payoh (Thu)', ...wk.days[5].blocks.map((b) => b.name)])
at(sat, 'sat')[0].coaches = [{ id: 2, role: 'lead' }]
const satSaved = { id: '2026-11-02', status: 'draft', changed_since_publish: false, data: L.toStored(sat) }
const satAgain = L.buildWeek({ ...week1, plan: off('2026-11-07'), saved: satSaved })
assert.deepEqual(satAgain.days, sat.days)
assert.equal(satAgain.availability['2'][5], 'available')
assert.deepEqual(L.buildWeek({ ...week1, id: '2026-11-09', plan: m, previous: satSaved }).days[5].blocks.map((b) => b.name), wk.days[5].blocks.map((b) => b.name))

// sheet failure: slots empty, not a holiday
const failed = L.buildWeek({ id: '2026-11-02', coaches, schools: dbSchools, plan: null, planError: 'boom', saved: null, previous: null })
assert.deepEqual(failed.days[3].blocks.find((b) => b.schoolId === 5).slots, [])
assert.equal(failed.days[3].blocks.find((b) => b.schoolId === 5).noLesson, undefined)
assert.equal(at(failed, 'thu')[0].unread, true, 'students not known')
assert.ok(!('unread' in at(merged, 'thu')[0]) && !JSON.stringify(L.toStored(failed)).includes('unread'), 'only then, and never stored')

// removed school: gone from the week it was removed in on, kept (marked) on earlier and published weeks that had it
const removed = (at) => dbSchools.map((s) => s.id === 5 ? { ...s, active: false, removed_at: at } : s)
const closed = removed('2026-11-04T04:00:00+00:00')
assert.ok(!L.buildWeek({ id: '2026-11-02', coaches, schools: closed, plan: m, planError: null, saved: null, previous: null })
  .days[3].blocks.some((b) => b.schoolId === 5))
assert.equal(L.buildWeek({ id: '2026-11-02', coaches, schools: closed, plan: m, planError: null, saved, previous: null })
  .days[3].blocks.find((b) => b.schoolId === 5).inactive, true)
const draft = { ...saved, status: 'draft' }
const seen = (when, extra = {}) => at(L.buildWeek({ ...week1, schools: removed(when), plan: m, saved: draft, ...extra }), 'thu')
const past = L.buildWeek({ ...week1, schools: removed('2026-11-11T04:00:00+00:00'), plan: m, saved: draft })
assert.deepEqual(at(past, 'thu')[0].coaches, [{ id: 1, role: 'lead' }], 'a past week keeps the school and who was there')
assert.equal(at(past, 'thu')[0].inactive, true)
assert.deepEqual(at(L.buildWeek({ ...week1, schools: dbSchools, plan: m, saved: { ...draft, data: L.toStored(past) } }), 'thu')[0].coaches, [{ id: 1, role: 'lead' }], 'saving that week and bringing the school back loses nobody')
assert.deepEqual(seen('2026-11-04T04:00:00+00:00'), [], 'the week it was removed in: gone, however long ago that is')
assert.deepEqual(seen('2026-10-28T04:00:00+00:00'), [], 'a later week: gone')
assert.equal(seen('2026-11-08T15:59:00+00:00').length, 0, 'Sunday night in Singapore is still that week')
assert.equal(seen('2026-11-08T16:01:00+00:00').length, 1, 'Monday in Singapore is the next one')
assert.deepEqual(seen('2026-11-11T04:00:00+00:00', { saved: null }), [], 'a past week that never had it does not gain it')

// privacy: no child's name anywhere in a built week
for (const name of ['Secret Child A', 'Secret Child B', 'Secret Child C']) {
  assert.ok(!JSON.stringify(merged).includes(name), `${name} leaked`)
}

// a coach deleted from the database (id 99) is dropped from saved lesson and weekend blocks
const ghost = structuredClone(saved)
ghost.data.days[3].blocks.find((b) => b.schoolId === 5).coaches.push({ id: 99, role: 'coach' })
ghost.data.days[5].blocks[0].coaches = [{ id: 99, role: 'lead' }, { id: 2, role: 'coach' }]
const deGhosted = L.buildWeek({ id: '2026-11-02', coaches, schools: dbSchools, plan: m, planError: null, saved: ghost, previous: null })
assert.ok(!JSON.stringify(deGhosted.days.flatMap((d) => d.blocks)).includes('"id":99'), 'deleted coach dropped')
assert.deepEqual(deGhosted.days[5].blocks[0].coaches, [{ id: 2, role: 'coach' }])
assert.equal(L.validateWeek(deGhosted, new Set(coaches.map((c) => c.id))), null)

// a sheet holiday the admin overrode (coaches assigned, No lesson off) stays a lesson on reload
const overrode = structuredClone(holidaySaved)
overrode.data.days[3].blocks.find((b) => b.schoolId === 5).coaches = [{ id: 1, role: 'lead' }]
assert.equal(L.buildWeek({ id: '2026-11-09', coaches, schools: dbSchools, plan: m, planError: null, saved: overrode, previous: null })
  .days[3].blocks.find((b) => b.schoolId === 5).noLesson, undefined)

// validation
assert.equal(typeof L.validateWeek({ ...merged, days: merged.days.map((d) => ({ key: d.key })) }, new Set([1, 2])), 'string')
assert.equal(L.isMonday('2026-11-02'), true)
assert.equal(L.isMonday('2026-11-03'), false)
assert.equal(typeof L.validateWeek({ ...merged, days: merged.days.map((d) => ({ ...d, blocks: [null] })) }, new Set([1, 2])), 'string')
assert.equal(typeof L.validateWeek({ ...merged, days: merged.days.map((d) => ({ ...d, blocks: [{ coaches: [null] }] })) }, new Set([1, 2])), 'string')
assert.equal(L.validateWeek(merged, new Set(coaches.map((c) => c.id))), null)
assert.match(L.validateWeek(merged, new Set([2])), /coach 1/i)
assert.match(L.validateWeek({ ...merged, id: '2026-11-03' }, new Set([1])), /Monday/)
const badSchool = structuredClone(merged)
badSchool.days[3].blocks.find((b) => b.schoolId === 5).schoolId = '5'
assert.match(L.validateWeek(badSchool, new Set([1, 2])), /schoolId/)

// address check
assert.equal(L.isValidAddress('90 Jurong East Street 13, Singapore 609648 '), true)
assert.equal(L.isValidAddress('12 Hoy Fatt Road, #02-01'), false)
assert.equal(L.isValidAddress(''), false)
assert.equal(L.validateCoachFields({ employment_type: 'manager' }) !== null, true)
assert.match(L.validateCoachFields({ can_lead: 'yes' }), /Can lead/)
assert.equal(L.validateCoachFields({ can_lead: true }), null)
assert.match(L.validateCoachFields({ coach_level: 'expert' }), /Coach level/)
assert.equal(L.validateCoachFields({ coach_level: 'intermediate' }), null)
assert.deepEqual(L.pickFields({ name: 'x', mrt_station: 'Yishun MRT' }, ['mrt_station', 'employment_type']), { mrt_station: 'Yishun MRT' })

// weekShell labels
assert.equal(L.weekShell('2026-11-02').label, '2-Nov to 8-Nov')
// active school with no sheet block: no slots, not a holiday
const nowhere = L.buildWeek({ id: '2026-11-02', coaches, schools: dbSchools, plan: m, planError: null, saved: null, previous: null })
  .days[3].blocks.find((b) => b.schoolId === 6)
assert.deepEqual(nowhere.slots, [])
assert.equal(nowhere.noLesson, undefined)

assert.equal(L.currentMonday(new Date('2026-11-08T17:00:00Z')), '2026-11-09') // already Monday in Singapore

// travel times: postcode, station text, which pairs to ask OneMap about, reading its reply
assert.equal(L.postcodeOf('90 Jurong East Street 13, Singapore 609648'), '609648')
assert.equal(L.postcodeOf('12 Hoy Fatt Road, Singapore 159506 #02-01 '), '159506')
assert.equal(L.postcodeOf(''), null)
assert.equal(L.stationQuery(' Sengkang '), 'Sengkang MRT')
assert.equal(L.stationQuery('Bukit Batok MRT'), 'Bukit Batok MRT')
assert.equal(L.stationQuery('Samudera LRT'), 'Samudera LRT')
assert.equal(L.stationQuery('Dover'), 'Dover MRT')
const tc = [{ id: 1, active: true, mrt_station: 'Sengkang MRT' }, { id: 2, active: true, mrt_station: null }, { id: 3, active: false, mrt_station: 'Yishun MRT' }]
const ts = [{ id: 10, active: true, address: '5 Tanjong Pagar Plaza, Singapore 081005' }, { id: 11, active: true, address: null }]
// a school's station wins over its postcode, and changing it makes the stored time stale
const st = [{ id: 10, active: true, address: '5 Tanjong Pagar Plaza, Singapore 081005', station: 'Tanjong Pagar' }]
assert.deepEqual(L.pendingPairs(tc.slice(0, 1), st, []), [{ coach_id: 1, school_id: 10, from_station: 'Sengkang MRT', to_postcode: 'Tanjong Pagar MRT' }])
assert.deepEqual(L.travelMap([{ coach_id: 1, school_id: 10, from_station: 'Sengkang MRT', to_postcode: '081005', minutes: 38 }], tc, st).travelTimes, {})
assert.deepEqual(L.pendingPairs(tc, ts, []), [{ coach_id: 1, school_id: 10, from_station: 'Sengkang MRT', to_postcode: '081005' }])
const trow = { coach_id: 1, school_id: 10, from_station: 'Sengkang MRT', to_postcode: '081005', minutes: 38, status: 'ok' }
assert.deepEqual(L.pendingPairs(tc, ts, [trow]), [])
// stale rows are pending, not current
const moved = [{ ...tc[0], mrt_station: 'Punggol MRT' }]
assert.equal(L.pendingPairs(moved, ts, [trow]).length, 1)
assert.deepEqual(L.travelMap([trow], moved, ts).travelTimes, {})
assert.deepEqual(L.travelMap([trow], tc, ts), { travelTimes: { 1: { 10: 38 } }, unrecognisedStations: [] })
assert.deepEqual(L.travelMap([{ ...trow, minutes: null, status: 'station-not-found' }], tc, ts).unrecognisedStations, [1])
assert.equal(L.routeMinutes({ plan: { itineraries: [{ duration: 2400 }, { duration: 2280 }] } }), 38)
assert.equal(L.routeMinutes({ plan: { itineraries: [] } }), null)
assert.equal(L.routeMinutes({}), null)

// adding a coach / a preschool
{
  const taken = new Set(['ameer', 'mbr dover'])
  assert.equal(L.validateNewCoach({ name: 'Nadia' }, taken), null)
  assert.match(L.validateNewCoach({ name: '  ' }, taken), /needs a name/)
  assert.match(L.validateNewCoach({ name: 'ameer' }, taken), /already a coach/)
  assert.match(L.validateNewCoach({ name: 'Nadia', employment_type: 'boss' }, taken), /intern or part-timer/)

  const school = { name: 'MBR Yishun', brand: 'MBR', class_day: 'tue', form_code: 'RT-YIS', address: 'Blk 1 Yishun Ave, Singapore 760123' }
  assert.equal(L.validateNewSchool(school, taken), null)
  assert.equal(L.validateNewSchool({ name: 'MBR Yishun', brand: 'SPL' }, taken), null) // the optional ones may be absent
  assert.match(L.validateNewSchool({ ...school, name: 'MBR Dover' }, taken), /already a preschool/)
  assert.match(L.validateNewSchool({ ...school, brand: 'XYZ' }, taken), /MBR, ASH, SPL/)
  assert.match(L.validateNewSchool({ ...school, class_day: 'someday' }, taken), /day of the week/)
  assert.match(L.validateNewSchool({ ...school, address: 'no postcode' }, taken), /postcode/)
}

// roster rules
const ids = { coachIds: new Set([11]), schoolIds: new Set([5]), rules: [{ id: 1, kind: 'fixed_coach', coach_id: 11, school_id: 5 }] }
assert.equal(L.validateRule({ kind: 'students_per_coach', value: 3 }, ids), null)
assert.equal(L.validateRule({ kind: 'max_coaches', value: 4 }, ids), null)
assert.match(L.validateRule({ kind: 'nope' }, ids), /kind/i)
assert.match(L.validateRule({ kind: 'max_coaches', value: 0 }, ids), /1.*20/)
assert.match(L.validateRule({ kind: 'max_coaches', value: '3' }, ids), /1.*20/)
assert.match(L.validateRule({ kind: 'max_coaches', value: 2.5 }, ids), /1.*20/)
// students per coach may be a half, but not a quarter
assert.equal(L.validateRule({ kind: 'students_per_coach', value: 3.5 }, ids), null)
assert.match(L.validateRule({ kind: 'students_per_coach', value: 3.25 }, ids), /0\.5/)
assert.match(L.validateRule({ kind: 'students_per_coach', value: 0.5 }, ids), /0\.5/)
assert.match(L.validateRule({ kind: 'students_per_coach', value: '3.5' }, ids), /0\.5/)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 99, school_id: 5 }, ids), /coach/i)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, school_id: 99 }, ids), /school/i)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, school_id: 5 }, ids), /already/i)
assert.equal(L.validateRule({ id: 1, kind: 'fixed_coach', coach_id: 11, school_id: 5 }, ids), null) // editing itself
// centre rules: WCP / DV on picked days
assert.equal(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'WCP', days: ['mon', 'sat'] }, ids), null)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'XYZ', days: ['mon'] }, ids), /WCP or DV/)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'DV', days: [] }, ids), /day/)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'DV', days: ['funday'] }, ids), /day/)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'DV', days: ['mon', 'mon'] }, ids), /day/)
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'DV', days: ['mon'], school_id: 5 }, ids), /not both/)
const withCentre = { ...ids, rules: [...ids.rules, { id: 7, kind: 'fixed_coach', coach_id: 11, school_id: null, base: 'WCP', days: ['mon'] }] }
assert.match(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'WCP', days: ['tue'] }, withCentre), /already.*centre/)
assert.equal(L.validateRule({ kind: 'fixed_coach', coach_id: 11, base: 'DV', days: ['tue'] }, withCentre), null)
assert.equal(L.validateRule({ id: 7, kind: 'fixed_coach', coach_id: 11, school_id: null, base: 'WCP', days: ['mon', 'fri'] }, withCentre), null) // changing its days
// The save stamp the PUT compares against: null for a week never saved, the row's value otherwise.
assert.equal(wk.updatedAt, null)
assert.equal(L.buildWeek({ id: '2026-11-02', coaches, schools: dbSchools, plan: m, planError: null,
  saved: { ...saved, updated_at: '2026-11-18T09:00:00Z' }, previous: null }).updatedAt, '2026-11-18T09:00:00Z')

console.log('logic ok')

// a part-timer's day off survives saving and loading, on that week only; being placed that day wins
{
  const base = { coaches: [{ id: 2, name: 'Pat', active: true, employment_type: 'part-timer' }], schools: [], plan: null, planError: null, previous: null }
  const wk = L.buildWeek({ ...base, id: '2026-11-23', saved: null })
  wk.availability['2'] = ['off', 'available', 'unavailable', 'off', 'off', 'off', 'off']
  wk.days[5].blocks[0].coaches = [{ id: 2, role: 'coach' }]
  const saved = { id: wk.id, status: 'draft', changed_since_publish: false, updated_at: null, data: structuredClone(L.toStored(wk)) }
  assert.deepEqual(L.buildWeek({ ...base, id: wk.id, saved }).availability['2'], ['off', 'unavailable', 'unavailable', 'off', 'off', 'available', 'off'])
  assert.deepEqual(L.buildWeek({ ...base, id: '2026-11-30', saved: null, previous: saved }).availability['2'], Array(7).fill('unavailable'), 'not carried into the next week')
  console.log("part-timer's day off: all checks passed")
}
