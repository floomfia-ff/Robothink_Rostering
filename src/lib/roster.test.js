// Run: npm test. Checks the rules against the real spreadsheets.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as R from './roster.js'

const { coaches, schools, bases, weeks } = JSON.parse(readFileSync(new URL('../data/mockRoster.json', import.meta.url)))
const id = (name) => coaches.find((c) => c.name === name).id
const totals = (w) => w.days.map((d) => R.dayTotals(w, d.key, coaches).assigned)

// No shadows in the mock, so every working coach counts (= the sheet's "Coaches Available" row).
assert.deepEqual(totals(weeks[0]), [10, 5, 5, 10, 11, 7, 7], 'week 1 totals')
assert.deepEqual(totals(weeks[1]), [10, 5, 5, 10, 11, 7, 6], 'week 2 totals')
for (const w of weeks) for (const d of w.days) for (const b of d.blocks) {
  assert.ok(b.coaches.every((c) => c.role !== 'shadow'), 'no shadows')
  const leads = b.coaches.filter((c) => c.role === 'lead').length
  assert.equal(leads, R.needsLead(b) && b.coaches.length ? 1 : 0, `${b.id} lead count`)
}
assert.deepEqual(R.baseCoaches(weeks[0], 'mon', 'WCP', coaches).map((c) => c.id), [id('Reyes'), id('Linette')])
assert.deepEqual(R.quotaWarnings(weeks[0], coaches), [], 'week 1 meets intern quota')
assert.deepEqual(R.quotaWarnings(weeks[1], coaches), [], 'week 2 meets intern quota')
// an intern's weekday off must be Tuesday or Wednesday
let q = structuredClone(weeks[0])
const qa = id('Ameer')
const offDay = q.days.findIndex((d) => !R.isWeekend(d.key) && R.availability(q, qa, d.key) !== 'available')
R.setAvailability(q, q.days[offDay].key, qa, 'available')
R.setAvailability(q, 'thu', qa, 'off')
assert.match(R.quotaWarnings(q, coaches).join(' '), /Ameer's weekday off is Thursday; it must be Tuesday or Wednesday/)
for (const w of weeks) for (const d of w.days) for (const b of d.blocks) {
  assert.notEqual(R.blockStatus(b)?.tone, 'red', `${w.id} ${d.key} ${b.name} staffed`)
}

// swap: Reyes (WCP on Mon) replaces Ameer at Tanjong Pagar -> Ameer goes to WCP
let w = structuredClone(weeks[0])
const tp = w.days[0].blocks[0]
R.assignCoach(w, 'mon', tp.id, 0, id('Reyes'))
assert.equal(tp.coaches[0].id, id('Reyes'))
assert.equal(tp.coaches[0].role, 'lead')
assert.ok(R.baseCoaches(w, 'mon', 'WCP', coaches).some((c) => c.id === id('Ameer')))

// swap between two venues trades places
R.assignCoach(w, 'mon', tp.id, 1, id('Kathleen'))
assert.equal(w.days[0].blocks[1].coaches[0].id, id('Matin'))

// removing two of Dover's 3 coaches makes it short (9 students needs 2); auto-fill tops up from WCP
w = structuredClone(weeks[0])
const dover = w.days[0].blocks[1]
R.removeCoach(w, 'mon', dover.id, 0)
R.removeCoach(w, 'mon', dover.id, 0)
assert.equal(R.countedCoaches(dover), 1)
assert.notEqual(R.blockStatus(dover).tone, 'red', 'no coach cap: a school with few coaches is never red')
assert.equal('required' in R.dayTotals(w, 'mon', coaches), false, 'no required count is shown')
R.autoFill(w, coaches)
assert.ok(R.countedCoaches(dover) >= R.requiredCoaches(dover), 'a school with students gets at least one coach')
assert.ok(w.days.filter((d) => R.isWeekend(d.key)).every((d) => d.blocks.every((b) => b.coaches.every((c) => c.role !== 'lead'))), 'auto-fill adds no weekend leads')

// OFF removes the coach from the venue and triggers a quota warning
w = structuredClone(weeks[0])
R.setAvailability(w, 'tue', id('Kathleen'), 'off')
assert.ok(!w.days[1].blocks[0].coaches.some((c) => c.id === id('Kathleen')))
assert.match(R.quotaWarnings(w, coaches)[0], /Kathleen is assigned to 3 weekdays/)

console.log('roster rules: all checks passed')

// slot time + address validation
assert.ok(R.isValidSlotTime('15:30 - 16:30'))
assert.ok(!R.isValidSlotTime('16:30 - 15:30'), 'end before start')
assert.ok(!R.isValidSlotTime('3:30 - 4:30'), 'needs HH:MM')
assert.ok(!R.isValidSlotTime(''))
assert.equal(R.mondayOf('2026-11-25'), '2026-11-23') // Wednesday
assert.equal(R.mondayOf('2026-11-23'), '2026-11-23') // Monday stays
assert.equal(R.mondayOf('2026-11-29'), '2026-11-23') // Sunday belongs to the week before
assert.ok(R.isValidAddress('1 Fusionopolis Way 138632'))
assert.ok(!R.isValidAddress('1 Fusionopolis Way'))
console.log('validation: all checks passed')

// venue list: every active school once (Toa Payoh is Thu + Fri) plus the WCP / DV bases; an address on the school row shows through
const vl = R.venueList({ schools, bases, weeks })
assert.equal(vl.length, 14)
assert.deepEqual(vl.find((v) => v.name === 'MBR Toa Payoh').days, ['THU', 'FRI'])
assert.deepEqual(vl.find((v) => v.name === 'DV').days, ['SAT', 'SUN'])
assert.deepEqual(vl.filter((v) => v.kind === 'base').map((v) => v.name), ['WCP', 'DV'])
assert.ok(vl.find((v) => v.name === 'MBR Tanjong Pagar').days.includes('MON'))
const saved = structuredClone(schools)
saved[0].address = '1 Raffles Quay 048583'
assert.equal(R.venueList({ schools: saved, bases, weeks })[0].address, '1 Raffles Quay 048583')
assert.equal(R.venueList({ schools: saved.map((s) => ({ ...s, active: false })), bases, weeks }).length, 2, 'inactive schools are hidden')
console.log('venues: all checks passed')

// venues per day: add, duplicate guard, No Lesson, remove
w = structuredClone(weeks[0])
R.addBlock(w, 'tue', 'MBR Bishan')
R.addBlock(w, 'tue', ' mbr bishan ')
const tue = w.days[1].blocks
assert.equal(tue.filter((b) => b.name === 'MBR Bishan').length, 1, 'no duplicate venue on a day')
assert.equal(tue.at(-1).kind, 'lesson')
assert.equal(R.blockStatus(tue.at(-1)).label, 'No students', 'new empty venue is grey, not No lead')
R.addBlock(w, 'sat', 'DV Coding', 'DV')
assert.equal(w.days[5].blocks.at(-1).kind, 'other', 'OTHERS stays last')
assert.equal(w.days[5].blocks.at(-2).base, 'DV')
const creative = w.days[3].blocks[1]
R.setNoLesson(w, 'thu', creative.id, true)
assert.equal(creative.coaches.length, 0)
assert.equal(R.blockStatus(creative).label, 'No lesson')
assert.ok(R.baseCoaches(w, 'thu', 'WCP', coaches).length === 3, 'Creative coaches go to WCP')
R.setNoLesson(w, 'thu', creative.id, false)
assert.ok(!('noLesson' in creative))
creative.holiday = true
R.setNoLesson(w, 'thu', creative.id, true)
assert.ok(!('holiday' in creative), 'admin toggle replaces a sheet-derived holiday')
R.setNoLesson(w, 'thu', creative.id, false)
R.removeBlock(w, 'tue', tue.at(-1).id)
assert.ok(!w.days[1].blocks.some((b) => b.name === 'MBR Bishan'))
const withSaved = { schools: [...schools, { id: 99, name: 'MBR Bishan', brand: 'MBR', class_day: 'TUE', active: true, address: '' }], bases, weeks }
assert.deepEqual(R.venueList(withSaved).find((v) => v.name === 'MBR Bishan').days, [], 'school with no lessons listed')
console.log('venues per day: all checks passed')

// Excel export mirrors the supervisor's sheet
const { default: ExcelJS } = await import('exceljs')
const { buildRosterSheet, sheetCells } = await import('./export.js')
const wb = new ExcelJS.Workbook()
buildRosterSheet(wb, weeks[0], coaches)
const back = new ExcelJS.Workbook()
await back.xlsx.load(await wb.xlsx.writeBuffer()) // must survive a save / reopen
const ws = back.worksheets[0]
const v = (r, c) => ws.getCell(r, c).value
assert.deepEqual([v(1, 1), v(1, 2), v(2, 2), v(1, 14)], ['* Lead Coach', 'MON', '19-Oct', 'SUN'])
assert.ok(ws.getCell(1, 3).isMerged, 'day header spans text + count columns')
assert.equal(v(4, 2), 'MBR Tanjong Pagar')
assert.equal(ws.getCell(4, 2).fill.fgColor.argb, 'FFCCCCFF', 'Monday venue is lavender')
assert.match(v(5, 2), /^\d{4} - \d{4}$/, 'times written like 1530 - 1630')
assert.equal(typeof v(5, 3), 'number')
const rowOf = (label) => ws.getColumn(1).values.indexOf(label)
assert.deepEqual([3, 5, 7, 9, 11, 13, 15].map((c) => v(rowOf('Total Coaches'), c)), [10, 5, 5, 10, 11, 7, 7])
const ameer = rowOf('Ameer')
assert.deepEqual([v(ameer, 2), v(ameer, 3), v(ameer, 4), v(ameer, 14)], ['Ameer', 1, 'OFF', 'OFF'])
assert.ok(ws.getColumn(2).values.some((x) => /^\*\w/.test(x ?? '')), 'leads marked with *')
assert.ok(['WCP', 'DV', 'OTHERS'].every((b) => ws.getColumn(2).values.includes(b)))
// builds go under the time rows, with their student counts
const withBuilds = structuredClone(weeks[0])
const tpb = withBuilds.days[0].blocks.find((b) => b.name === 'MBR Tanjong Pagar')
tpb.slots[0].builds = [{ build: 'L2-9 New Gear Ratio', students: 3 }]
const bs = buildRosterSheet(new ExcelJS.Workbook(), withBuilds, coaches)
const buildRow = bs.getColumn(2).values.indexOf('L2-9 New Gear Ratio')
assert.ok(buildRow > 4 + tpb.slots.length, 'build listed below the times')
assert.equal(bs.getCell(buildRow, 3).value, 3)
// only interns are listed under Coaches Available, but a part-timer still shows at the school they teach
const abc = [['Ann', 'part-timer'], ['Ben', 'intern'], ['Cat', 'part-timer'], ['Dan', 'intern']].map(([name, employment_type], i) => ({ id: 900 + i, name, employment_type, active: true }))
const order = buildRosterSheet(new ExcelJS.Workbook(), weeks[0], abc, [...coaches, ...abc]).getColumn(1).values
assert.deepEqual(order.slice(order.indexOf('Coaches Available') + 1), ['Ben', 'Dan'])
const taught = structuredClone(weeks[0])
taught.days[0].blocks[0].coaches = [{ id: 900, role: 'coach' }]
assert.ok(buildRosterSheet(new ExcelJS.Workbook(), taught, abc, [...coaches, ...abc]).getColumn(2).values.includes('Ann'), 'a working part-timer is named at their school')
console.log('export: all checks passed')

// the picture is drawn from the same sheet: merged headers span, fills and bold carry over
const cells = sheetCells(ws)
assert.equal(cells[0][0].value, '* Lead Coach')
assert.deepEqual([cells[0][1].value, cells[0][1].span], ['MON', 2], 'day header spans text + count')
const tpCell = cells[3].find((c) => c.value === 'MBR Tanjong Pagar')
assert.deepEqual([tpCell.bg, tpCell.bold], ['#CCCCFF', true])
assert.equal(cells[0].reduce((n, c) => n + c.span, 0), 15, 'every row covers all 15 columns')
console.log('picture cells: all checks passed')

// weekend programmes take only coach names: students never ask auto-fill for coaches
w = structuredClone(weeks[0])
const coding = w.days[5].blocks[1] // WCP Coding, nobody on Sat 24-Oct
assert.equal(R.blockStatus(coding).label, 'No class')
coding.slots[0].students = 8
assert.equal(R.requiredCoaches(coding), 0, 'weekend student numbers are ignored')
w.availability[id('Suzanne')][5] = 'available'
R.autoFill(w, coaches)
assert.ok(w.days[5].blocks.some((b) => b.kind === 'program' && b.coaches.some((c) => c.id === id('Suzanne'))), 'a free coach is still spread onto a running programme')

// auto-fill splits coaches free on both weekend days evenly between Saturday and Sunday
w = structuredClone(weeks[0])
for (const d of w.days.slice(5)) for (const b of d.blocks) b.coaches = []
for (const c of coaches) w.availability[c.id].splice(5, 2, 'available', 'available')
R.autoFill(w, coaches)
const onDay = (k) => new Set(w.days.find((d) => d.key === k).blocks.flatMap((b) => b.coaches.map((c) => c.id)))
const [satIds, sunIds] = [onDay('sat'), onDay('sun')]
assert.ok(Math.abs(satIds.size - sunIds.size) <= 1, `weekend split ${satIds.size} / ${sunIds.size}`)
assert.ok(satIds.size > 0 && [...satIds].every((id) => !sunIds.has(id)), 'each coach works one weekend day')

// auto-fill gives every intern without days off one Tue/Wed off and one weekend day off (4 + 1), split evenly
w = structuredClone(weeks[0])
const interns = coaches.filter((c) => c.employment_type === 'intern')
for (const c of interns) w.availability[c.id] = Array(7).fill('available')
for (const d of w.days.slice(5)) for (const b of d.blocks) b.coaches = [] // weekend placements already made are kept, so start clean
R.autoFill(w, coaches)
assert.deepEqual(R.quotaWarnings(w, coaches), [], 'every intern ends up on 4 weekdays + 1 weekend day')
const offOn = (k) => interns.filter((c) => R.availability(w, c.id, k) === 'off').length
assert.equal(offOn('tue') + offOn('wed'), interns.length, 'weekday off is always Tue or Wed')
assert.ok(Math.abs(offOn('tue') - offOn('wed')) <= 1, `Tue/Wed split ${offOn('tue')} / ${offOn('wed')}`)
assert.ok(Math.abs(offOn('sat') - offOn('sun')) <= 1, `Sat/Sun split ${offOn('sat')} / ${offOn('sun')}`)

// auto-fill takes the nearest free coach for a weekday school; unknown times go last
w = structuredClone(weeks[0])
const dover2 = w.days[0].blocks[1]
dover2.coaches = []
const [farId, nearId] = R.baseCoaches(w, 'mon', 'WCP', coaches).map((c) => c.id) // two interns free on Monday
R.autoFill(w, coaches, { [nearId]: { [dover2.schoolId]: 10 }, [farId]: { [dover2.schoolId]: 50 } })
assert.equal(dover2.coaches[0].id, nearId, 'nearest coach placed first')
// ...but a free part-timer still goes before interns, even when an intern is nearer
w = structuredClone(weeks[0])
const dover3 = w.days[0].blocks[1]
dover3.coaches = []
const suzanne = id('Suzanne')
w.availability[suzanne][0] = 'available'
R.autoFill(w, coaches, { [nearId]: { [dover3.schoolId]: 10 }, [suzanne]: { [dover3.schoolId]: 60 } })
assert.equal(dover3.coaches[0].id, suzanne, 'part-timer first, nearest within the group')
// rules: students on a Monday school are set by hand so targets are known
const kids = (b, n) => Object.assign(b, { noLesson: false, holiday: false, slots: [{ time: '15:00 - 16:00', students: n, builds: [] }] })
const freeMon = (wk) => R.baseCoaches(wk, 'mon', 'WCP', coaches).map((c) => c.id) // interns at WCP on Monday
const fresh = () => {
  const wk = structuredClone(weeks[0])
  for (const b of wk.days[0].blocks) b.coaches = []
  for (const b of wk.days[0].blocks.slice(2)) b.noLesson = true // tests use the first two Monday schools only
  return wk
}
assert.deepEqual(R.ruleSettings([]), { ratio: 3, max: 4, fixed: [], centre: [] })
assert.deepEqual(R.ruleSettings([{ kind: 'max_coaches', value: 2, active: false }, { kind: 'students_per_coach', value: 5, active: true }]), { ratio: 5, max: 4, fixed: [], centre: [] })

// the busier school takes the nearer coach
w = fresh()
let [first, second] = w.days[0].blocks
kids(first, 3)
kids(second, 12)
R.autoFill(w, coaches.filter((c) => c.id === nearId || c.id === farId), { [nearId]: { [first.schoolId]: 10, [second.schoolId]: 10 }, [farId]: { [first.schoolId]: 50, [second.schoolId]: 50 } })
assert.ok(second.coaches.some((c) => c.id === nearId), 'busier school picked first')
// short on coaches: every school gets one before the busiest gets a second
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 3)
kids(second, 12)
const three = freeMon(w).slice(0, 3)
R.autoFill(w, coaches.filter((c) => three.includes(c.id)))
assert.deepEqual([R.countedCoaches(first), R.countedCoaches(second)], [1, 2], 'kids per coach decides who picks next')
// a head start from fixed coaches does not keep: two schools the same size, one starting with two fixed
// coaches and two free coaches to share, end up 2 and 2 rather than 3 and 1
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 12)
kids(second, 12)
const [f1, f2, g1, g2] = freeMon(w).slice(0, 4)
R.autoFill(w, coaches.filter((c) => [f1, f2, g1, g2].includes(c.id)), {}, [
  { kind: 'fixed_coach', coach_id: f1, school_id: first.schoolId, active: true },
  { kind: 'fixed_coach', coach_id: f2, school_id: first.schoolId, active: true },
])
assert.deepEqual([R.countedCoaches(first), R.countedCoaches(second)], [2, 2], 'the shortfall is shared, not stacked')
// 8 students -> 3 coaches; never more than the max; the rest stay at WCP
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 8)
kids(second, 30)
R.autoFill(w, coaches)
assert.equal(R.countedCoaches(first), 3, '8 kids -> 3 coaches')
assert.equal(R.countedCoaches(second), 4, '30 kids -> capped at 4')
assert.ok(freeMon(w).length > 0, 'leftovers stay at WCP')
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 8)
kids(second, 30)
R.autoFill(w, coaches, {}, [{ kind: 'max_coaches', value: 2, active: true }])
assert.equal(R.countedCoaches(second), 2, 'max from the rules')
// a fixed coach goes to their school first, even when nearer to another
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 6)
kids(second, 6)
const fixedId = freeMon(w)[0]
const fixedRule = { kind: 'fixed_coach', coach_id: fixedId, school_id: second.schoolId, active: true }
R.autoFill(w, coaches, { [fixedId]: { [first.schoolId]: 5, [second.schoolId]: 90 } }, [fixedRule])
assert.ok(second.coaches.some((c) => c.id === fixedId), 'fixed coach at their school')
assert.deepEqual(R.ruleWarnings(w, coaches, [fixedRule]), [], 'no warnings when the rules are met')
// a fixed coach is never swapped away
const other = second.coaches.find((c) => c.id !== fixedId)
if (other) {
  const t = { [fixedId]: { [first.schoolId]: 1, [second.schoolId]: 99 }, [other.id]: { [first.schoolId]: 99, [second.schoolId]: 1 } }
  w = fresh()
  ;[first, second] = w.days[0].blocks
  kids(first, 6)
  kids(second, 6)
  R.autoFill(w, coaches, t, [fixedRule])
  assert.ok(second.coaches.some((c) => c.id === fixedId), 'fixed coach not swapped')
}
// the real Monday from 16 Nov: an Advanced coach and a Beginner placed at each other's nearer school trade places
// when both schools keep an Advanced coach (Dover keeps Kathleen, Tanjong Pagar keeps Matin).
{
  const wk = fresh()
  const [dover, tp] = wk.days[0].blocks
  kids(dover, 9)
  kids(tp, 8)
  const [K, M, A, Z, P, L] = freeMon(wk)
  const level = { [K]: 'advanced', [M]: 'advanced', [A]: 'advanced', [Z]: 'beginner', [P]: 'beginner', [L]: 'beginner' }
  const team = coaches.filter((c) => level[c.id]).map((c) => ({ ...c, employment_type: 'intern', coach_level: level[c.id], can_lead: level[c.id] === 'advanced' }))
  const t = (d, p) => ({ [dover.schoolId]: d, [tp.schoolId]: p })
  const travel = { [K]: t(14, 25), [M]: t(64, 44), [A]: t(27, 53), [Z]: t(42, 37), [P]: t(61, 42), [L]: t(51, 29) }
  R.autoFill(wk, team, travel, [{ kind: 'fixed_coach', coach_id: M, school_id: tp.schoolId, active: true }])
  const at = (b) => b.coaches.map((c) => c.id)
  assert.ok(at(dover).includes(A), 'Advanced coach nearer Dover goes to Dover')
  assert.ok(at(tp).includes(P), 'Beginner nearer Tanjong Pagar goes to Tanjong Pagar')
  assert.ok(at(tp).includes(M), 'fixed coach stays put')
  for (const b of [dover, tp]) assert.ok(b.coaches.some((c) => level[c.id] === 'advanced'), `${b.name} still has an Advanced coach`)
}
// the real Tuesday from 17 Nov. Fusionopolis (11 kids) is busier per coach than OUE Shenton (6), so it picks
// before OUE on every round and takes Pei Qi at 52; OUE keeps Matin (38) and takes Yong Hao (46). That is 217
// minutes in all against the 223 of giving OUE both its nearest, and Matin is still not moved to Fusionopolis
// just to save Yong Hao more time than it costs Matin.
{
  const wk = fresh()
  const [fus, oue] = wk.days[0].blocks
  kids(fus, 11)
  kids(oue, 6)
  const [K, M, YH, N, P] = freeMon(wk)
  const level = { [K]: 'advanced', [M]: 'advanced', [YH]: 'advanced', [N]: 'beginner', [P]: 'beginner' }
  const team = coaches.filter((c) => level[c.id]).map((c) => ({ ...c, employment_type: 'intern', coach_level: level[c.id], can_lead: level[c.id] === 'advanced' }))
  const t = (f, o) => ({ [fus.schoolId]: f, [oue.schoolId]: o })
  R.autoFill(wk, team, { [K]: t(19, 23), [M]: t(54, 38), [YH]: t(68, 46), [N]: t(62, 52), [P]: t(52, 36) })
  assert.deepEqual(oue.coaches.map((c) => c.id).sort(), [M, YH].sort(), 'OUE Shenton: Matin and Yong Hao')
  assert.deepEqual(fus.coaches.map((c) => c.id).sort(), [K, N, P].sort(), 'Fusionopolis: Kathleen, Nicole, Pei Qi')
}
// a fixed coach whose school has no lesson that day stays at WCP (not sent to another school), with no warning
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 6)
second.noLesson = true
R.autoFill(w, coaches, {}, [fixedRule])
assert.equal(R.ruleWarnings(w, coaches, [fixedRule]).length, 0, 'no lesson: nothing to warn about')
assert.ok(!first.coaches.some((c) => c.id === fixedId), 'no lesson at their school: not sent to another school')
assert.ok(freeMon(w).includes(fixedId), 'no lesson at their school: stays at WCP')
// ...unless they were placed there by hand, which Auto-Generate keeps
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 6)
second.noLesson = true
R.addCoach(w, 'mon', first.id, fixedId)
R.autoFill(w, coaches, {}, [fixedRule])
assert.ok(first.coaches.some((c) => c.id === fixedId), 'a hand placement on a no-lesson day is kept')
// warnings: fixed coach off / elsewhere, too many coaches
w = fresh()
;[first, second] = w.days[0].blocks
kids(second, 6)
R.setAvailability(w, 'mon', fixedId, 'off')
assert.match(R.ruleWarnings(w, coaches, [fixedRule]).join(' '), new RegExp(`is fixed at ${second.name} but is off\\.`))
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 6)
kids(second, 6)
R.addCoach(w, 'mon', first.id, fixedId)
assert.match(R.ruleWarnings(w, coaches, [fixedRule]).join(' '), new RegExp(`is fixed at ${second.name} but is at ${first.name}\\.`))
for (const cid of freeMon(w).slice(0, 5)) R.addCoach(w, 'mon', second.id, cid)
R.autoFill(w, coaches, {}, [])
assert.ok(R.countedCoaches(second) >= 5, 'hand placements over the max are kept')
assert.match(R.ruleWarnings(w, coaches, []).join(' '), new RegExp(`${second.name} has \\d+ coaches, more than the max of 4\\.`))
// a preschool's extra class on a Saturday follows the same rules, except that nobody waits at WCP
w = fresh()
const extraSat = { ...structuredClone(w.days[0].blocks[1]), id: 'extra-sat', coaches: [] }
w.days[5].blocks.unshift(extraSat)
kids(extraSat, 6)
R.setAvailability(w, 'sat', fixedId, 'available')
assert.match(R.ruleWarnings(w, coaches, [fixedRule]).join(' '), new RegExp(`SAT .*is fixed at ${extraSat.name} but is at ${R.placementOf(w.days[5], fixedId).name.replace(/[()]/g, '.')}\\.`))
for (const b of w.days[5].blocks) b.coaches = b.coaches.filter((c) => c.id !== fixedId)
assert.match(R.ruleWarnings(w, coaches, [fixedRule]).join(' '), new RegExp(`SAT .*is fixed at ${extraSat.name} but is not placed\\.`))
extraSat.noLesson = true
R.autoFill(w, coaches, {}, [fixedRule])
assert.ok(R.placementOf(w.days[5], fixedId), 'with No Lesson on, the fixed coach still gets a weekend programme')
// a part-timer free on both days goes to the one with their preschool's extra class
for (const k of ['sat', 'sun']) {
  w = fresh()
  const block = { ...structuredClone(w.days[0].blocks[1]), id: `extra-${k}`, coaches: [] }
  R.clearCoaches(w)
  for (const c of coaches) for (const d of ['sat', 'sun']) R.setAvailability(w, d, c.id, 'available')
  w.days[k === 'sat' ? 5 : 6].blocks.unshift(block)
  kids(block, 6)
  for (const c of coaches.filter((x) => x.employment_type === 'part-timer').slice(0, 2)) {
    const run = structuredClone(w)
    const rule = { ...fixedRule, coach_id: c.id }
    R.autoFill(run, coaches, {}, [rule])
    assert.ok(R.placementOf(run.days[k === 'sat' ? 5 : 6], c.id)?.id === block.id, `${c.name} is at the ${k} class`)
  }
}
// one coach fixed at two schools on one day: first school by name wins, the other warns
w = fresh()
;[first, second] = w.days[0].blocks
kids(first, 6)
kids(second, 6)
const both = [{ ...fixedRule, school_id: first.schoolId }, fixedRule]
R.autoFill(w, coaches, {}, both)
const [byName] = [first, second].sort((a, b) => a.name.localeCompare(b.name))
assert.ok(byName.coaches.some((c) => c.id === fixedId), 'first school by name wins')
assert.equal(R.ruleWarnings(w, coaches, both).filter((m) => m.includes('is fixed at')).length, 1)
// an intern fixed at a Tuesday school never gets Tuesday as their weekday off
w = structuredClone(weeks[0])
R.clearCoaches(w) // only the rule decides, not earlier hand placements
const tueSchool = kids(w.days[1].blocks[0], 6)
const fixedIntern = coaches.find((c) => c.employment_type === 'intern')
for (const c of coaches.filter((x) => x.employment_type === 'intern')) w.availability[c.id] = Array(7).fill('available')
for (const c of coaches.filter((x) => x.employment_type === 'intern' && x.id !== fixedIntern.id)) w.availability[c.id][2] = 'off' // Wed already busier, so Tue would be picked
R.autoFill(w, coaches, {}, [{ kind: 'fixed_coach', coach_id: fixedIntern.id, school_id: tueSchool.schoolId, active: true }])
assert.equal(R.availability(w, fixedIntern.id, 'tue'), 'available', 'fixed day is not their day off')
assert.equal(R.availability(w, fixedIntern.id, 'wed'), 'off')
// rules for a coach who isn't in the list (inactive) are ignored, with no warning
w = fresh()
kids(w.days[0].blocks[0], 6)
const ghost = [{ kind: 'fixed_coach', coach_id: 99999, school_id: w.days[0].blocks[0].schoolId, active: true }]
R.autoFill(w, coaches, {}, ghost)
assert.deepEqual(R.ruleWarnings(w, coaches, ghost), [])
// two coaches trade when one saves far more than the other loses (nearest-first alone would send one 100 min to save 1)
w = structuredClone(weeks[0])
for (const b of w.days[0].blocks) b.coaches = []
const [a1, a2] = w.days[0].blocks
for (const b of [a1, a2]) b.slots = b.slots.map((s) => ({ ...s, students: 3 })) // one coach each
for (const b of w.days[0].blocks.slice(2)) b.noLesson = true // just the two schools
const pair = coaches.filter((c) => c.id === nearId || c.id === farId)
R.autoFill(w, pair, { [nearId]: { [a1.schoolId]: 10, [a2.schoolId]: 11 }, [farId]: { [a1.schoolId]: 12, [a2.schoolId]: 100 } })
assert.deepEqual([a1.coaches.map((c) => c.id), a2.coaches.map((c) => c.id)], [[farId], [nearId]], 'swapped to the shorter total')
// fairer trades: an intern waiting at WCP can take a farther one's place, and long trips are shared over the week
{
  const team = ['advanced', 'intermediate', 'beginner'].map((coach_level, i) => ({ id: 901 + i, name: 'T' + i, active: true, employment_type: 'intern', coach_level }))
  const [A, I, B] = team.map((c) => c.id)
  const ids = (b) => b.coaches.map((c) => c.id).sort()
  // only `days` have a lesson: one school each, with `students` children
  const quiet = (people, days, students) => {
    const wk = structuredClone(weeks[0])
    wk.availability = Object.fromEntries(people.map((c) => [c.id, ['available', 'available', 'off', 'available', 'available', 'off', 'off']]))
    for (const d of wk.days) for (const b of d.blocks) Object.assign(b, { coaches: [] }, b.kind === 'lesson' && { noLesson: true })
    return [wk, ...days.map((k) => {
      const b = wk.days.find((d) => d.key === k).blocks.find((x) => x.kind === 'lesson')
      delete b.noLesson
      b.slots = [{ time: '15:00 - 16:00', students }]
      return b
    })]
  }
  const run = (change = () => {}, rules = []) => {
    const [wk, school] = quiet(team, ['mon'], 6)
    const travel = { [A]: { [school.schoolId]: 10 }, [I]: { [school.schoolId]: 40 }, [B]: { [school.schoolId]: 58 } }
    change(wk, school, travel)
    R.autoFill(wk, team, travel, rules)
    return ids(school)
  }
  assert.deepEqual(run(), [A, I], 'the nearer intern at WCP replaces the farther one')
  assert.deepEqual(run((_, s, travel) => delete travel[I]), [A, B], 'no trip time: no trade')
  assert.deepEqual(run(() => {}, [{ kind: 'fixed_coach', coach_id: I, base: 'WCP', days: ['mon'], active: true }]), [A, B], 'kept at WCP by a rule: no trade')
  assert.deepEqual(run((wk) => (wk.availability[I][0] = 'off')), [A, B], 'OFF: no trade')
  assert.deepEqual(run((_, s) => s.coaches.push({ id: B, role: 'coach' })), [A, B], 'placed by hand: no trade')

  const two = team.slice(0, 2).map((c) => ({ ...c, coach_level: 'beginner' }))
  const [F, G] = two.map((c) => c.id)
  const [wk, mon, tue] = quiet(two, ['mon', 'tue'], 3)
  R.autoFill(wk, two, { [F]: { [mon.schoolId]: 60, [tue.schoolId]: 50 }, [G]: { [mon.schoolId]: 90, [tue.schoolId]: 55 } })
  assert.deepEqual([ids(mon), ids(tue)], [[F], [G]], 'whoever travelled Monday is spared Tuesday')
}
// Start fresh empties the week but keeps what Auto-Generate can't put back; Fill gaps (autoFill alone) moves nobody
{
  const placed = (x) => x.days.map((d) => d.blocks.map((b) => b.coaches.map((c) => c.id + c.role).sort().join(',')))
  const wk = structuredClone(weeks[0])
  const mon = wk.days[0].blocks[0]
  const shadow = R.baseCoaches(wk, 'mon', 'WCP', coaches)[0].id
  mon.coaches.push({ id: shadow, role: 'shadow' })
  const others = (x) => x.days.flatMap((d) => d.blocks.filter((b) => b.kind === 'other').map((b) => b.coaches))
  const [othersBefore, daysOff] = structuredClone([others(wk), wk.availability])
  assert.ok(othersBefore.flat().length, 'the mock week has someone in OTHERS')
  assert.equal(R.hasCoaches(wk), true)
  R.startFresh(wk)
  assert.equal(R.hasCoaches(wk), false, 'only Shadows and OTHERS left counts as empty')
  // lessons whose students aren't known keep their coaches, because nothing could put them back
  const lessons = (x) => x.days.flatMap((d) => d.blocks.filter((b) => b.kind === 'lesson').map((b) => [b.name, b.coaches.length]))
  const blind = structuredClone(weeks[0])
  blind.days.forEach((d) => d.blocks.forEach((b) => b.kind === 'lesson' && Object.assign(b, { unread: true, slots: [] })))
  R.startFresh(blind)
  assert.deepEqual(lessons(blind), lessons(weeks[0]), 'no lesson plan: every preschool keeps its coaches')
  assert.ok(blind.days.slice(5).every((d) => d.blocks.every((b) => b.kind === 'other' || !b.coaches.some((c) => c.role !== 'shadow'))), 'weekend programmes are still cleared')
  const one = structuredClone(weeks[0])
  one.days[0].blocks.find((b) => b.name === 'MBR Dover').unread = true
  R.startFresh(one)
  assert.deepEqual(lessons(one).filter(([, n]) => n).map(([name]) => name), ['MBR Dover'], 'only the one not on the plan')
  assert.deepEqual(R.unreadWithCoaches(one), ['MBR Dover'])
  // ...and Auto-Generate leaves them alone after that, even for a day off it hands out or a centre rule
  for (const c of coaches) if (c.employment_type === 'intern') blind.availability[c.id] = Array(7).fill('available')
  const twice = blind.days[1].blocks.find((b) => b.kind === 'lesson').coaches.find((c) => coaches.find((x) => x.id === c.id).employment_type === 'intern')
  blind.days[2].blocks.find((b) => b.kind === 'lesson').coaches.push({ ...twice, role: 'coach' }) // on both days a weekday off can fall on
  const kept = lessons(blind)
  R.autoFill(blind, coaches, {}, [{ kind: 'fixed_coach', coach_id: blind.days[0].blocks[0].coaches[0].id, base: 'WCP', days: ['mon'], active: true }])
  assert.deepEqual(lessons(blind), kept, 'nobody taken off a lesson that could not be refilled')
  // on an unread lesson on one of the two days only: the day off goes to the other
  const half = structuredClone(weeks[0])
  const [tue, wed] = [half.days[1], half.days[2]].map((d) => d.blocks.find((b) => b.kind === 'lesson'))
  const intern = coaches.find((c) => c.active && c.employment_type === 'intern').id
  for (const d of half.days) for (const b of d.blocks) b.coaches = b.coaches.filter((c) => c.id !== intern)
  for (const b of [tue, wed]) b.coaches.push({ id: intern, role: 'coach' })
  Object.assign(tue, { unread: true, slots: [] })
  half.availability[intern] = Array(7).fill('available')
  R.autoFill(half, coaches)
  assert.deepEqual([half.availability[intern][1], half.availability[intern][2]], ['available', 'off'])
  assert.deepEqual(mon.coaches, [{ id: shadow, role: 'shadow' }], 'Shadow kept')
  assert.deepEqual(others(wk), othersBefore, 'OTHERS kept')
  assert.deepEqual(wk.availability, daysOff, 'days off kept')

  // a part-timer picked in for a day is filled again that day
  const filled = structuredClone(weeks[0])
  const pt = coaches.find((c) => c.employment_type === 'part-timer' && filled.days.slice(0, 5).some((d) => R.placementOf(d, c.id)))
  const day = filled.days.findIndex((d) => R.placementOf(d, pt.id))
  R.autoFill(filled, coaches)
  const again = structuredClone(filled)
  R.autoFill(again, coaches)
  assert.deepEqual(placed(again), placed(filled), 'Fill gaps moves nobody')
  const redo = structuredClone(filled)
  R.startFresh(redo)
  // a new rule on a filled week: someone at one Friday school is now fixed at another
  const [from, to] = filled.days[4].blocks.filter((b) => b.kind === 'lesson' && !b.noLesson)
  const rule = { kind: 'fixed_coach', coach_id: from.coaches[0].id, school_id: to.schoolId, active: true }
  R.autoFill(again, coaches, {}, [rule])
  assert.equal(R.ruleWarnings(again, coaches, [rule]).length, 1, 'Fill gaps keeps them, with a warning')
  R.autoFill(redo, coaches, {}, [rule])
  assert.deepEqual(R.ruleWarnings(redo, coaches, [rule]), [], 'Start fresh follows a new rule')
  assert.ok(R.placementOf(redo.days[day], pt.id), 'part-timer filled again on their day')
}
// Start fresh at weekends: only programmes that had a class are filled, and a part-timer on both days keeps both
{
  const programs = (x) => x.days.slice(5).flatMap((d) => d.blocks.filter((b) => b.kind === 'program'))
  const freshRun = (before) => {
    const wk = structuredClone(before)
    R.startFresh(wk)
    R.autoFill(wk, coaches, {}, [], before)
    return wk
  }
  const noClass = programs(weeks[0]).filter((b) => !b.coaches.length).map((b) => b.id)
  assert.equal(noClass.length, 2, 'the mock week has two programmes without a class')
  assert.deepEqual(programs(freshRun(weeks[0])).filter((b) => !b.coaches.length).map((b) => b.id), noClass, 'No class stays No class')

  // a week with only a Shadow in one programme: that programme isn't "running", so coaches still spread out
  const shadowed = structuredClone(weeks[0])
  const sat = shadowed.days[5]
  sat.blocks.find((b) => b.kind === 'program' && b.coaches.length).coaches[0].role = 'shadow'
  R.startFresh(shadowed)
  R.autoFill(shadowed, coaches)
  assert.ok(sat.blocks.filter((b) => b.kind === 'program' && R.countedCoaches(b)).length > 1, 'one Shadow does not pull everyone into its programme')

  const twice = structuredClone(weeks[0])
  const pt = coaches.find((x) => x.employment_type === 'part-timer' && !twice.days.slice(5).some((d) => R.placementOf(d, x.id))).id
  for (const d of twice.days.slice(5)) {
    d.blocks.find((b) => b.kind === 'program' && b.coaches.length).coaches.push({ id: pt, role: 'coach' })
    twice.availability[pt][twice.days.indexOf(d)] = 'available'
  }
  const after = freshRun(twice)
  assert.ok(after.days.slice(5).every((d) => R.placementOf(d, pt)), 'part-timer keeps both weekend days')
}
// no travel map keeps the old order
const ta = structuredClone(weeks[0])
const tb = structuredClone(weeks[0])
R.autoFill(ta, coaches)
R.autoFill(tb, coaches, {})
const placements = (x) => x.days.flatMap((d) => d.blocks.map((b) => b.coaches.map((c) => c.id).sort().join(',')))
assert.deepEqual(placements(ta), placements(tb), 'no travel times: same placements as before')

// experienced coaches: every weekday school gets one first and they lead
w = structuredClone(weeks[0])
for (const d of w.days.slice(0, 5)) for (const b of d.blocks) b.coaches = []
const seasoned = new Set([id('Ameer'), id('Kathleen')])
const ranked = coaches.map((c) => ({ ...c, can_lead: seasoned.has(c.id) }))
R.autoFill(w, ranked)
for (const d of w.days.slice(0, 5)) {
  const lessons = d.blocks.filter((b) => b.kind === 'lesson' && R.requiredCoaches(b) > 0)
  const seasonedFree = [...seasoned].filter((cid) => R.availability(w, cid, d.key) === 'available').length
  const covered = lessons.filter((b) => b.coaches.some((c) => seasoned.has(c.id)))
  assert.equal(covered.length, Math.min(lessons.length, seasonedFree), `${d.key}: an experienced coach at as many schools as possible`)
  for (const b of covered) assert.ok(seasoned.has(b.coaches.find((c) => c.role === 'lead').id), `${d.key} ${b.name}: Lead is experienced`)
  if (seasonedFree <= lessons.length) assert.ok(covered.every((b) => b.coaches.filter((c) => seasoned.has(c.id)).length === 1), `${d.key}: one Lead Coach per school`)
  for (const b of lessons) assert.ok(R.countedCoaches(b) <= 4, `${d.key} ${b.name}: never more than 4`)
}
// a Lead who isn't a Lead Coach is a warning
const tp2 = w.days[0].blocks.find((b) => b.coaches.some((c) => c.role === 'lead'))
const leadId = tp2.coaches.find((c) => c.role === 'lead').id
const unmarked = ranked.map((c) => (c.id === leadId ? { ...c, can_lead: false } : c))
assert.match(R.leadWarnings(w, unmarked).join(' '), /is a Beginner/)
assert.deepEqual(R.leadWarnings(w, ranked).filter((m) => m.includes(tp2.name)), [])

// levels: Advanced gives exactly the old Lead Coach roster
const blank = structuredClone(weeks[0])
for (const d of blank.days.slice(0, 5)) for (const b of d.blocks) b.coaches = []
const leveled = coaches.map((c) => ({ ...c, coach_level: seasoned.has(c.id) ? 'advanced' : 'beginner' }))
const viaLevel = structuredClone(blank)
R.autoFill(viaLevel, leveled)
// Leads among equals are picked at random, so compare who goes where.
assert.deepEqual(placements(viaLevel), placements(w), 'Advanced = old Lead Coach, same placements')
assert.equal(R.coachLevel({ can_lead: true }), 'advanced', 'no level saved yet: old toggle decides')
assert.equal(R.coachLevel({ can_lead: true, coach_level: 'beginner' }), 'beginner', 'saved level wins')

// no Advanced at all: Intermediates spread one per school and lead; Beginners never lead over them
const mids = new Set([id('Ameer'), id('Kathleen')])
const midLevels = coaches.map((c) => ({ ...c, coach_level: mids.has(c.id) ? 'intermediate' : 'beginner' }))
const wm = structuredClone(blank)
R.autoFill(wm, midLevels)
for (const d of wm.days.slice(0, 5)) {
  const lessons = d.blocks.filter((b) => b.kind === 'lesson' && R.requiredCoaches(b) > 0)
  const midFree = [...mids].filter((cid) => R.availability(wm, cid, d.key) === 'available').length
  const covered = lessons.filter((b) => b.coaches.some((c) => mids.has(c.id)))
  assert.equal(covered.length, Math.min(lessons.length, midFree), `${d.key}: an Intermediate at as many schools as possible`)
  for (const b of covered) assert.ok(mids.has(b.coaches.find((c) => c.role === 'lead').id), `${d.key} ${b.name}: Intermediate leads`)
}
assert.ok(R.leadWarnings(wm, midLevels).every((m) => !mids.has(coaches.find((c) => m.includes(`Lead ${c.name} `))?.id)), 'Intermediate Lead is no warning')

// Advanced first, Intermediate only where no Advanced is left
const mixed = coaches.map((c) => ({ ...c, coach_level: c.id === id('Ameer') ? 'advanced' : c.id === id('Kathleen') ? 'intermediate' : 'beginner' }))
const wx = structuredClone(blank)
R.autoFill(wx, mixed)
for (const d of wx.days.slice(0, 5)) for (const b of d.blocks) {
  const ids = b.coaches.map((c) => c.id)
  if (ids.includes(id('Ameer')) && ids.includes(id('Kathleen')) && d.blocks.filter((x) => x.kind === 'lesson' && R.requiredCoaches(x) > 0).length > 1)
    assert.fail(`${d.key} ${b.name}: Advanced and Intermediate stacked while another school had neither`)
  if (ids.includes(id('Ameer'))) assert.equal(b.coaches.find((c) => c.role === 'lead')?.id, id('Ameer'), `${d.key} ${b.name}: Advanced leads`)
}

// clear coaches empties every block of the week but keeps availability
w = structuredClone(weeks[0])
const before = structuredClone(w.availability)
R.clearCoaches(w)
assert.ok(w.days.every((d) => d.blocks.every((b) => b.coaches.length === 0)))
assert.deepEqual(w.availability, before)

// fair leads: fewest Leads this week wins
const pool = [{ id: 1 }, { id: 2 }, { id: 3 }]
assert.equal(R.pickLead(pool, { 1: 2, 2: 0, 3: 1 }).id, 2)
assert.ok([2, 3].includes(R.pickLead(pool, { 1: 1 }).id))

// one weekend day per intern: Ameer works Sat; making him free on Sun doesn't put him on Sun too
w = structuredClone(weeks[0])
w.availability[id('Ameer')][6] = 'available'
R.autoFill(w, coaches)
assert.ok(!R.placementOf(w.days[6], id('Ameer')), 'Ameer kept off Sunday')
assert.deepEqual(R.quotaWarnings(w, coaches), [])
console.log('weekend + auto-fill: all checks passed')

// drag-and-drop move + auto-generate diff
{
  const w = structuredClone(weeks[0])
  const tp = w.days[0].blocks[0] // MBR Tanjong Pagar: Ameer (lead), Matin, Pei Qi
  const dover = w.days[0].blocks.find((b) => b.name === 'MBR Dover')
  R.moveCoach(w, 'mon', id('Matin'), dover.id)
  assert.ok(dover.coaches.some((c) => c.id === id('Matin')) && !tp.coaches.some((c) => c.id === id('Matin')), 'moved to Dover')
  R.moveCoach(w, 'mon', id('Matin'), dover.id) // same block: no-op
  assert.equal(dover.coaches.filter((c) => c.id === id('Matin')).length, 1)
  R.moveCoach(w, 'mon', id('Matin'), null)
  assert.ok(!R.placementOf(w.days[0], id('Matin')), 'back to WCP')
  assert.ok(R.baseCoaches(w, 'mon', 'WCP', coaches).some((c) => c.id === id('Matin')))

  // drop on a coach: swap places, Lead stays with the school
  const s = structuredClone(weeks[0])
  const [stp, sdover] = [s.days[0].blocks[0], s.days[0].blocks.find((b) => b.name === 'MBR Dover')]
  const dLead = sdover.coaches.find((c) => c.role === 'lead').id
  R.swapCoaches(s, 'mon', id('Matin'), dLead)
  assert.equal(sdover.coaches.find((c) => c.role === 'lead').id, id('Matin'), 'Matin leads Dover')
  assert.ok(stp.coaches.some((c) => c.id === dLead && c.role === 'coach'), 'Dover lead now a coach at Tanjong Pagar')
  R.swapCoaches(s, 'mon', id('Reyes'), id('Matin')) // Reyes is at WCP: takes Matin's spot, Matin goes to WCP
  assert.equal(sdover.coaches.find((c) => c.role === 'lead').id, id('Reyes'))
  assert.ok(!R.placementOf(s.days[0], id('Matin')), 'Matin back at WCP')
  R.swapCoaches(s, 'mon', id('Matin'), id('Linette')) // both at base: nothing to swap
  assert.ok(!R.placementOf(s.days[0], id('Matin')) && !R.placementOf(s.days[0], id('Linette')))

  const before = structuredClone(weeks[0])
  const after = structuredClone(before)
  after.days[0].blocks[0].coaches = after.days[0].blocks[0].coaches.filter((c) => c.role !== 'lead') // Ameer removed
  after.days[0].blocks[0].coaches[0].role = 'lead' // Matin promoted
  after.days[0].blocks[0].coaches.push({ id: id('Reyes'), role: 'coach' })
  const d = R.diffAssignments(before, after)
  assert.deepEqual(d.added, [`${tp.id}:${id('Reyes')}`])
  assert.deepEqual(d.removed, [`${tp.id}:${id('Ameer')}`])
  assert.deepEqual(d.newLeads, [`${tp.id}:${id('Matin')}`])
}
console.log('move + diff: all checks passed')

// fixed at a centre (WCP / DV) on picked days
{
  const rule = (name, base, days) => ({ kind: 'fixed_coach', coach_id: id(name), base, days, active: true })
  // weekday: Ameer stays at WCP on Monday, even though he was at Tanjong Pagar; the school still gets a Lead
  let w = structuredClone(weeks[0])
  const rules = [rule('Ameer', 'WCP', ['mon'])]
  assert.ok(R.ruleWarnings(w, coaches, rules).some((m) => /Ameer is fixed at WCP but is at MBR Tanjong Pagar/.test(m)))
  R.autoFill(w, coaches, {}, rules)
  assert.ok(!R.placementOf(w.days[0], id('Ameer')), 'Ameer kept at WCP on Monday')
  assert.ok(w.days[0].blocks[0].coaches.some((c) => c.role === 'lead'), 'Tanjong Pagar still has a Lead')
  assert.ok(!R.ruleWarnings(w, coaches, rules).some((m) => /Ameer is fixed/.test(m)))

  // weekend: Kaezel goes to a DV programme on Saturday
  w = structuredClone(weeks[0])
  for (const k of ['sat', 'sun']) for (const b of w.days.find((d) => d.key === k).blocks) b.coaches = []
  R.autoFill(w, coaches, {}, [rule('Kaezel', 'DV', ['sat'])])
  const at = R.placementOf(w.days[5], id('Kaezel'))
  assert.ok(at?.kind === 'program' && at.base === 'DV', `Kaezel in a DV programme on Saturday, got ${at?.name}`)

  // with a programme named: the same weekend every week, whoever else is around
  const spots = { sat: { 'WCP Robotics (Regular)': ['Kaezel', 'Nicole'], 'WCP Coding': ['Linette'], 'DV Robotics (Regular)': ['Ameer', 'Kathleen'] },
    sun: { 'WCP Robotics (Regular)': ['Matin', 'Pei Qi'], 'WCP Coding': ['Reyes'], 'DV Robotics (Regular)': ['Yong Hao', 'Zeline'] } }
  const named = Object.entries(spots).flatMap(([day, list]) => Object.entries(list).flatMap(([note, names]) => names.map((n) => ({ ...rule(n, note.split(' ')[0], [day]), note }))))
  const team = ['Ameer', 'Kaezel', 'Kathleen', 'Linette', 'Matin', 'Nicole', 'Pei Qi', 'Reyes', 'Yong Hao', 'Zeline'].map((name, i) => ({ id: 700 + i, name, employment_type: 'intern', active: true, coach_level: 'beginner' }))
  const teamId = (n) => team.find((c) => c.name === n).id
  for (const r of named) r.coach_id = teamId(Object.values(spots[r.days[0]]).flat().find((n) => id(n) === r.coach_id))
  const fresh = () => {
    const wk = structuredClone(weeks[0])
    const programmes = [...Object.keys(spots.sat), 'WCP Robotics (Dream)', 'DV Robotics (Dream)']
    for (const d of wk.days) d.blocks = R.isWeekend(d.key) ? programmes.map((name) => ({ id: `${d.key}-${name}`, kind: 'program', name, base: name.split(' ')[0], slots: [{ time: '09:00 - 16:00' }], coaches: [] })) : []
    wk.availability = Object.fromEntries(team.map((c) => [c.id, Array(7).fill('available')]))
    return wk
  }
  w = fresh()
  R.autoFill(w, team, {}, named)
  for (const day of ['sat', 'sun']) for (const b of w.days.find((d) => d.key === day).blocks) {
    assert.deepEqual(b.coaches.map((c) => team.find((t) => t.id === c.id).name).sort(), spots[day][b.name] ?? [], `${day} ${b.name}`)
  }
  assert.deepEqual(R.ruleWarnings(w, team, named), [])
  // in the right centre but the wrong programme, or off that day: both are pointed out
  R.moveCoach(w, 'sat', teamId('Linette'), 'sat-WCP Robotics (Regular)')
  R.setAvailability(w, 'sun', teamId('Yong Hao'), 'off')
  const said = R.ruleWarnings(w, team, named)
  assert.equal(said.length, 2)
  assert.match(said[0], /Linette is fixed at WCP Coding but is at WCP Robotics \(Regular\)/)
  assert.match(said[1], /Yong Hao is fixed at DV Robotics \(Regular\) but is off/)
  // a programme that isn't on that weekend: any programme at that centre, as without a name
  w = fresh()
  w.days[5].blocks = w.days[5].blocks.filter((b) => b.name !== 'WCP Coding')
  R.autoFill(w, team, {}, named)
  assert.equal(R.placementOf(w.days[5], teamId('Linette')).base, 'WCP')
  assert.deepEqual(R.ruleWarnings(w, team, named), [])

  // a centre day is never picked as the intern's day off: Reyes fixed at WCP on Tuesday gets Wednesday off
  w = structuredClone(weeks[0])
  w.availability[id('Reyes')] = Array(7).fill('available')
  for (const d of w.days) for (const b of d.blocks) b.coaches = b.coaches.filter((c) => c.id !== id('Reyes'))
  R.autoFill(w, coaches, {}, [rule('Reyes', 'WCP', ['tue'])])
  assert.equal(R.availability(w, id('Reyes'), 'tue'), 'available')
  assert.equal(R.availability(w, id('Reyes'), 'wed'), 'off')

  // preschool rules still read the same, and an Off centre rule does nothing
  assert.deepEqual(R.ruleSettings([rule('Ameer', 'WCP', ['mon']), { kind: 'fixed_coach', coach_id: 1, school_id: 2 }]).fixed, [{ coach_id: 1, school_id: 2 }])
  w = structuredClone(weeks[0])
  R.autoFill(w, coaches, {}, [{ ...rule('Ameer', 'WCP', ['mon']), active: false }])
  assert.ok(R.placementOf(w.days[0], id('Ameer')), 'Off rule ignored')
}
console.log('centre rules: all checks passed')

// Copy from a week: placements follow the preschool (block ids differ per week); OFF interns are left out,
// part-timers are made available, and a venue the target day doesn't have is reported.
{
  const target = structuredClone(weeks[1])
  const mon = weeks[0].days[0]
  const intern = mon.blocks.flatMap((b) => b.coaches).map((c) => coaches.find((x) => x.id === c.id)).find((c) => c.employment_type === 'intern')
  target.availability[intern.id][0] = 'off'
  const pt = coaches.find((c) => c.employment_type === 'part-timer' && weeks[0].days.some((d) => R.placementOf(d, c.id)))
  const ptDay = weeks[0].days.findIndex((d) => R.placementOf(d, pt.id))
  target.availability[pt.id] = Array(7).fill('unavailable')
  const shut = target.days[3].blocks.find((b) => b.kind === 'lesson')
  shut.noLesson = true
  const { skipped, missing } = R.copyPlacements(target, weeks[0], coaches)
  assert.ok(skipped.includes(`${intern.name} (${mon.label})`), 'OFF intern left out')
  for (const s of skipped) {
    const [, name, label] = /^(.+) \((\w+)\)$/.exec(s)
    const c = coaches.find((x) => x.name === name)
    const d = target.days.find((x) => x.label === label)
    assert.ok(c.employment_type === 'intern' && R.availability(target, c.id, d.key) !== 'available', `${s} really is off`)
  }
  assert.ok(missing.includes(`${shut.name} (${target.days[3].label})`), 'No Lesson venue reported')
  assert.equal(R.availability(target, pt.id, target.days[ptDay].key), 'available', 'part-timer made available')
  for (const b of target.days[0].blocks.filter((x) => x.kind === 'lesson')) {
    const from = mon.blocks.find((x) => x.schoolId === b.schoolId)
    assert.deepEqual(b.coaches, from.coaches.filter((c) => c.id !== intern.id), `${b.name} copied with roles`)
  }
  assert.ok(target.days.every((d) => new Set(d.blocks.flatMap((b) => b.coaches.map((c) => c.id))).size === d.blocks.flatMap((b) => b.coaches).length), 'nobody twice a day')
}
console.log('copy from a week: all checks passed')


// a coach added after the week was loaded has no days in it yet: changing one must not fail
{
  const wk = structuredClone(weeks[0])
  const added = R.withCoach([{ archived: true, id: 'old' }, wk], { id: 77, employment_type: 'intern' })
  assert.deepEqual(added[0], { archived: true, id: 'old' }, 'a week that is not loaded is left alone')
  assert.ok(added[1].availability[77].every((x) => x === 'available') && !wk.availability[77], 'a new intern is in every day; the original is not touched')
  assert.ok(R.withCoach([wk], { id: 78, employment_type: 'part-timer' })[0].availability[78].every((x) => x === 'unavailable'))
  console.log('new coach: all checks passed')
}

// who could join a school: ready first (nearest first, unknown distance last), then those elsewhere, then OFF / X
{
  const wk = structuredClone(weeks[0])
  const block = wk.days[0].blocks[0]
  const all = R.coachChoices(wk, 'mon', block, coaches)
  assert.ok(all.every((c) => !block.coaches.some((x) => x.id === c.coach.id)), 'nobody who is already there')
  const group = (c) => (c.blocked ? 3 : c.comesIn ? 2 : c.day.status === 'free' || c.day.where === 'WCP' ? 0 : 1)
  assert.deepEqual(all.map(group), all.map(group).toSorted(), 'ready, then elsewhere, then X part-timers, then away')
  const ready = all.filter((c) => !group(c)).map((c) => c.coach.id)
  assert.ok(ready.length > 1)
  const travel = { [ready.at(-1)]: { [block.schoolId]: 5 } }
  const near = R.coachChoices(wk, 'mon', block, coaches, travel)[0]
  assert.deepEqual([near.coach.id, near.minutes], [ready.at(-1), 5], 'the nearest ready coach comes first')
  console.log('coach choices: all checks passed')
}

// staffing: a class with no coaches, coaches where there is no class, then too few coaches, in that order
{
  const wk = structuredClone(weeks[0])
  assert.deepEqual(R.staffWarnings(wk, coaches), ['MON 19-Oct: SPL Woodlands has 2 coaches for a class of 8; the Rules tab asks for 3.', 'TUE 20-Oct: MBR Fusionopolis has 3 coaches for a class of 11; the Rules tab asks for 4.',
    'THU 22-Oct: MBR Creative has 3 coaches for a class of 11; the Rules tab asks for 4.', 'THU 22-Oct: MBR East Coast has 3 coaches for a class of 10; the Rules tab asks for 4.',
    'FRI 23-Oct: MBR Toa Payoh has 3 coaches for a class of 11; the Rules tab asks for 4.', 'FRI 23-Oct: MBR Cairnhill has 2 coaches for a class of 7; the Rules tab asks for 3.',
    'FRI 23-Oct: MBR Punggol has 3 coaches for a class of 12; the Rules tab asks for 4.', 'FRI 23-Oct: SPL Bukit Timah has 3 coaches for a class of 12; the Rules tab asks for 4.'])
  const easy = [{ kind: 'students_per_coach', value: '6' }]
  assert.deepEqual(R.staffWarnings(wk, coaches, easy), [], 'follows the Rules tab')
  const [tanjong, dover, woodlands] = wk.days[0].blocks
  tanjong.slots = []
  dover.coaches = []
  woodlands.coaches = [{ ...woodlands.coaches[0], role: 'shadow' }]
  assert.deepEqual(R.staffWarnings(wk, coaches, easy), ['MON 19-Oct: MBR Dover has no coaches for 9 students.', 'MON 19-Oct: SPL Woodlands has only a Shadow for 15 students.',
    'MON 19-Oct: MBR Tanjong Pagar has 3 coaches, but the lesson plan has no class there that day.'])
  assert.equal(R.blockStatus(dover).label, 'No coaches')
  tanjong.unread = true // students unknown
  dover.noLesson = true
  woodlands.slots = []
  woodlands.coaches = []
  assert.deepEqual(R.staffWarnings(wk, coaches, easy), [], 'nothing to say: unread, no lesson, no class and nobody there')
  // a coach removed from the roster doesn't cover a class from today on, but still did on days gone by
  const left = structuredClone(weeks[0])
  const only = left.days[0].blocks.find((x) => x.name === 'MBR Dover')
  only.coaches = [only.coaches[0]]
  const staff = coaches.map((c) => (c.id === only.coaches[0].id ? { ...c, active: false } : c))
  const about = (today) => R.staffWarnings(left, staff, easy, today).filter((x) => x.includes('Dover'))
  assert.deepEqual(about('2026-10-19'), [`MON 19-Oct: MBR Dover has no coaches for 9 students. Removed from the roster: ${staff.find((c) => c.active === false).name}.`])
  assert.deepEqual(about('2026-10-20'), ['MON 19-Oct: MBR Dover has 1 coach for a class of 9; the Rules tab asks for 2.'])
  // what Auto-Generate leaves when it has plenty of coaches never asks for more
  const full = structuredClone(weeks[0])
  for (const c of coaches) full.availability[c.id] = full.days.map(() => 'available')
  for (const d of full.days) for (const b of d.blocks) if (b.kind === 'lesson') b.slots = [{ time: '15:00 - 16:00', students: 4 }]
  R.startFresh(full)
  R.autoFill(full, coaches)
  assert.deepEqual(R.staffWarnings(full, coaches), [])
  console.log('staffing warnings: all checks passed')
}

// an X part-timer can be picked in one go; anyone OFF, or an intern who is X, can't
{
  const wk = structuredClone(weeks[0])
  const block = wk.days[0].blocks[0]
  const part = coaches.find((c) => c.employment_type !== 'intern' && R.availability(wk, c.id, 'mon') === 'unavailable')
  const intern = coaches.find((c) => c.employment_type === 'intern' && !block.coaches.some((x) => x.id === c.id))
  const choice = (id) => R.coachChoices(wk, 'mon', block, coaches).find((c) => c.coach.id === id)
  assert.deepEqual([choice(part.id).comesIn, choice(part.id).blocked], [true, false])
  R.setAvailability(wk, 'mon', intern.id, 'unavailable')
  assert.deepEqual([choice(intern.id).comesIn, choice(intern.id).blocked], [false, true])
  const tue = R.availability(wk, part.id, 'tue')
  R.addCoach(wk, 'mon', block.id, part.id)
  assert.deepEqual(R.coachDay(wk, 'mon', part), { status: 'assigned', where: block.name })
  assert.equal(R.availability(wk, part.id, 'tue'), tue, 'only that day')
  // swapped in for someone instead
  R.setAvailability(wk, 'mon', part.id, 'unavailable')
  const out = block.coaches[0].id
  R.assignCoach(wk, 'mon', block.id, 0, part.id)
  assert.deepEqual([R.coachDay(wk, 'mon', part).where, R.placementOf(wk.days[0], out)], [block.name, undefined])
  R.setAvailability(wk, 'mon', part.id, 'off')
  assert.equal(choice(part.id).blocked, true, 'OFF stays blocked')
  const source = structuredClone(weeks[0])
  R.addCoach(source, 'mon', source.days[0].blocks[0].id, part.id)
  assert.ok(R.copyPlacements(structuredClone(wk), source, coaches).skipped.includes(`${part.name} (MON)`), 'and is left out of a copied week')
  delete wk.availability[part.id] // never seen in this week
  assert.equal(choice(part.id).comesIn, true)
  R.addCoach(wk, 'mon', wk.days[0].blocks[1].id, part.id)
  assert.deepEqual(wk.availability[part.id], ['available', ...Array(6).fill('unavailable')])
  console.log('part-timers in one go: all checks passed')
}

// leave and half days: they lie on top of the usual week for one date
{
  const wk = structuredClone(weeks[0])
  const intern = coaches.find((c) => c.employment_type === 'intern' && wk.availability[c.id].filter((x) => x === 'available').length === 5)
  const usual = structuredClone(wk.availability[intern.id])
  const [offDay, workDay] = [R.WEEKDAYS[usual.indexOf('off')], R.WEEKDAYS.find((_, i) => usual[i] === 'available')]
  const set = (d, s) => R.setAvailability(wk, d, intern.id, s)
  const day = (d) => R.coachDay(wk, d, intern)
  const quota = () => R.quotaWarnings(wk, [intern])
  assert.deepEqual(quota(), [])

  set(workDay, 'al')
  assert.deepEqual([day(workDay), R.dayText(day(workDay))], [{ status: 'off', leave: 'al' }, 'Annual leave'])
  assert.equal(R.placementOf(wk.days.find((d) => d.key === workDay), intern.id), undefined, 'off every venue')
  assert.deepEqual(wk.availability[intern.id], usual, 'the usual week is untouched')
  assert.deepEqual(quota(), [], 'leave counts as a day worked')
  set(offDay, 'ph')
  assert.deepEqual(quota(), [], 'but not on their usual day off')
  set(offDay, 'off')
  set(workDay, 'available')
  assert.deepEqual([wk.leave, wk.availability[intern.id]], [{}, usual], 'ended: as it was')

  set(workDay, 'al-am')
  assert.deepEqual(day(workDay), { status: 'assigned', where: 'WCP', leave: 'al', half: 'am' })
  assert.equal(R.dayText(day(workDay)), 'WCP, 10am to 2pm (½ AL)')
  assert.deepEqual(quota(), [], 'half worked, half leave')
  set(workDay, 'off-am')
  assert.match(quota()[0], /3.5 weekdays \+ 1 weekend day; .* Leave counts as worked\./)
  set('tue', 'off-am')
  set('wed', 'off-pm')
  set(workDay, 'available')
  assert.deepEqual(quota(), [], 'the day off taken as two halves')

  // an intern still without days off gets them around leave, and leave never becomes the usual day off
  for (const [leave, want] of [[{ tue: 'al' }, [2, 5]], [{ wed: 'ph', sat: 'oil' }, [1, 6]], [{ tue: 'al', wed: 'al' }, [5]], [{ mon: 'off-am' }, [5]]]) {
    const free = structuredClone(weeks[0])
    R.clearCoaches(free)
    free.availability[intern.id] = Array(7).fill('available')
    for (const c of coaches) if (c.id !== intern.id && c.employment_type === 'intern') free.availability[c.id][6] = 'off'
    free.leave = { [intern.id]: leave }
    R.autoFill(free, coaches)
    const got = free.availability[intern.id].flatMap((s, i) => (s === 'off' ? [i] : []))
    assert.equal(got.length, want.length, JSON.stringify(leave))
    if (leave.tue !== 'al' || !leave.wed) assert.ok(got[0] === want[0] || leave.mon, JSON.stringify([leave, got]))
    if (leave.sat) assert.equal(got.at(-1), 6)
    assert.deepEqual(free.leave[intern.id], leave)
    assert.ok(!free.days.some((d) => leave[d.key] && !leave[d.key].includes('-') && R.placementOf(d, intern.id)), 'nobody on leave is placed')
  }
  // leave on one of the two days a day off can fall on: nobody is pulled off the other to make up for it
  {
    const gaps = structuredClone(weeks[0])
    gaps.availability[intern.id] = Array(7).fill('available')
    gaps.leave = { [intern.id]: { tue: 'al', sat: 'al' } }
    const [wed, sun] = [gaps.days[2].blocks.find((b) => b.kind === 'lesson' && b.slots.length), gaps.days[6].blocks.find((b) => b.kind === 'program')]
    for (const [k, b] of [['tue', null], ['sat', null], ['wed', wed.id], ['sun', sun.id]]) R.moveCoach(gaps, k, intern.id, b)
    R.autoFill(gaps, coaches)
    assert.deepEqual([R.placementOf(gaps.days[2], intern.id)?.id, R.placementOf(gaps.days[6], intern.id)?.id], [wed.id, sun.id])
    assert.ok(gaps.availability[intern.id].every((s) => s === 'available'))
  }
  // days in week order however they were clicked, so a saved week reads back the same
  const clicks = structuredClone(weeks[0])
  for (const d of ['thu', 'tue', 'mon']) R.setAvailability(clicks, d, intern.id, 'al')
  assert.equal(JSON.stringify(clicks.leave[intern.id]), '{"mon":"al","tue":"al","thu":"al"}')
  // what repeats in later weeks
  const carries = (d, s, c = intern) => R.carriesOn(clicks, d, c, s)
  assert.deepEqual([carries('fri', 'off'), carries('fri', 'available'), carries('fri', 'al'), carries('fri', 'off-am')], [true, true, false, false])
  assert.deepEqual([carries('mon', 'available'), carries('mon', 'off')], [false, true], 'ending leave is for that date only')
  assert.equal(carries('fri', 'off', coaches.find((c) => c.employment_type !== 'intern')), false)
  console.log('leave: all checks passed')
}
{
  // two schools, a morning and an afternoon lesson, and as many coaches on each half day
  const lesson = (n, time, students = 6) => ({ id: `b${n}`, kind: 'lesson', schoolId: n, name: `School ${n}`, slots: [{ time, students }], coaches: [] })
  const team = [1, 2, 3, 4].map((n) => ({ id: n, name: `C${n}`, active: true, employment_type: 'intern', coach_level: ['advanced', 'intermediate', 'beginner', 'beginner'][n - 1] }))
  const make = () => ({
    id: '2026-12-21', label: '21-Dec to 27-Dec', leave: { 1: { mon: 'al-am' }, 2: { mon: 'al-am' }, 3: { mon: 'off-pm' }, 4: { mon: 'oil-pm' } },
    availability: Object.fromEntries(team.map((c) => [c.id, ['available', 'off', 'available', 'available', 'available', 'available', 'off']])),
    days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((key) => ({ key, label: key.toUpperCase(), date: '21-Dec', blocks: key === 'mon' ? [lesson(1, '10:30 - 11:30'), lesson(2, '15:30 - 16:30'), lesson(3, '13:30 - 14:30'), { ...lesson(4, ''), slots: [{ time: '', students: 3 }] }] : [] })),
  })
  const travel = Object.fromEntries(team.map((c) => [c.id, { 1: c.id < 3 ? 50 : 5, 2: c.id < 3 ? 5 : 50, 3: 1, 4: 1 }])) // the wrong half is always nearer
  const at = (wk) => wk.days[0].blocks.map((b) => b.coaches.map((c) => c.id).toSorted())
  const wk = make()
  R.autoFill(wk, team, travel)
  assert.deepEqual(at(wk), [[1, 2], [3, 4], [], []], 'only lessons wholly inside their hours, known times only')
  assert.deepEqual(R.halfDayWarnings(wk, team), [])
  const fixed = make()
  R.autoFill(fixed, team, travel, [{ kind: 'fixed_coach', coach_id: 1, school_id: 2, base: null }])
  assert.deepEqual(at(fixed), [[1, 2], [3, 4], [], []], 'a fixed coach too')

  // by hand anything goes, with a warning
  R.addCoach(wk, 'mon', 'b2', 1)
  assert.deepEqual([wk.leave[1], wk.availability[1][0]], [{ mon: 'al-am' }, 'available'], 'still on their half day')
  assert.deepEqual(R.halfDayWarnings(wk, team), ['MON 21-Dec: C1 only works 10am to 2pm, but School 2 is at 15:30 - 16:30.'])
  const choices = R.coachChoices(wk, 'mon', wk.days[0].blocks[0], team)
  assert.deepEqual(choices.map((c) => [c.coach.id, c.misses, c.blocked]), [[1, false, false], [3, true, false], [4, true, false]])
  // copying a week leaves out whoever isn't in for the lesson
  const copy = make()
  assert.deepEqual([R.copyPlacements(copy, wk, team), at(copy)], [{ skipped: [], misses: ['C1 (MON) only works 10am to 2pm'], missing: [] }, [[2], [3, 4], [], []]])
  // coaches are told about a new half day, not which kind of leave a day off is
  const sent = structuredClone(wk)
  wk.leave[2] = { mon: 'al-pm', tue: 'ph' }
  assert.deepEqual(R.changedSinceSent(wk, sent, team, wk.id), ['C2'])
  wk.leave[2] = { mon: 'oil-am', tue: 'ph' }
  assert.deepEqual(R.changedSinceSent(wk, sent, team, wk.id), [])
  R.setAvailability(wk, 'sat', 1, 'al-am')
  assert.deepEqual(R.changedSinceSent(wk, sent, team, wk.id), [], 'half a day nobody is placed on is no news')
  // the sheet: its own colour and name, half a day as 0.5
  wk.leave[2].thu = 'al'
  const sheet = sheetCells(buildRosterSheet(new ExcelJS.Workbook(), wk, team))
  const row = sheet.findLast((r) => r[0].value === 'C2')
  assert.deepEqual(row.slice(1, 5).map((c) => c.value), ['C2 AM, ½ OIL', 0.5, 'PH', ''])
  assert.deepEqual([row[7].value, row[7].bg], ['AL', '#BDD7EE'])
  assert.ok(sheet.some((r) => r.some((c) => String(c.value).includes('C2 AM'))), 'marked at their school')
  console.log('half days: all checks passed')
}

// changed since it was sent: only what a coach would do differently, and undoing it counts as unchanged
{
  const wk = structuredClone(weeks[0])
  const sent = JSON.parse(JSON.stringify({ days: wk.days, availability: wk.availability }))
  const diff = (edit, was = sent, today = wk.id) => {
    const copy = structuredClone(wk)
    edit(copy)
    return R.changedSinceSent(copy, was, coaches, today)
  }
  const [day, block] = wk.days.flatMap((d) => d.blocks.map((b) => [d, b])).find(([, b]) => b.kind === 'lesson' && b.coaches.length > 1 && b.slots.length)
  const at = (w) => w.days.find((d) => d.key === day.key).blocks.find((b) => b.id === block.id)
  const who = (b) => b.coaches.map((c) => coaches.find((x) => x.id === c.id).name).toSorted()
  assert.deepEqual(diff(() => {}), [])
  assert.deepEqual(diff((w) => at(w).slots.forEach((s) => { s.students = 99; s.builds = [] })), [], 'student numbers move all the time')
  assert.deepEqual(diff((w) => { at(w).slots[0].time = '08:00 - 09:00' }).toSorted(), who(block), 'a new time is news to everyone there')
  assert.deepEqual(diff((w) => { at(w).slots = []; at(w).unread = true }), [], 'a time that could not be read is not')
  const timeless = structuredClone(sent)
  Object.assign(at(timeless), { slots: [], unread: true })
  assert.deepEqual(diff(() => {}, timeless).toSorted(), who(block), 'sent without times: they are news once known')
  const out = block.coaches.at(-1).id
  assert.deepEqual(diff((w) => R.removeCoach(w, day.key, block.id, block.coaches.length - 1)), [coaches.find((c) => c.id === out).name])
  assert.equal(diff((w) => R.setRole(w, day.key, block.id, block.coaches.length - 1, 'shadow')).length, 1, 'a role too')
  const idle = coaches.find((c) => c.employment_type !== 'intern' && R.availability(wk, c.id, day.key) === 'unavailable')
  assert.deepEqual(diff((w) => R.setAvailability(w, day.key, idle.id, 'off')), [], 'X or OFF: not working either way')
  assert.deepEqual(diff((w) => R.addCoach(w, day.key, block.id, idle.id)), [idle.name])
  const move = (w) => R.removeCoach(w, day.key, block.id, 0)
  const dayAt = (n) => new Date(Date.parse(wk.id) + (wk.days.indexOf(day) + n) * 86400000).toISOString().slice(0, 10)
  assert.equal(diff(move, sent, dayAt(0)).length, 1, 'today still counts')
  assert.deepEqual(diff(move, sent, dayAt(1)), [], 'a day already over does not')
  console.log('changed since sent: all checks passed')
}
