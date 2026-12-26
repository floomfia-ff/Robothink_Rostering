import { useEffect, useRef, useState } from 'react'
import { useRoster } from '../context/RosterContext.jsx'
import { baseCoaches, blockStatus, coachChoices, coachDay, dayText, dayTotals, HALVES, isWeekend, leaveOn, leaveTag, needsLead, placementOf, todayIndex } from '../lib/roster.js'
import { trapTab } from '../lib/focusTrap.js'
import { DayOffChoices } from './DayOff.jsx'
import { Count, Glide, Leaving, Thumb } from './Motion.jsx'
import { ActionButton, ChangesSummary, coachWeek, NewWeekPanel, PlanProblems, useWeekActions } from './HeaderControls.jsx'
import SaveStatus from './SaveStatus.jsx'
import SentStatus from './SentStatus.jsx'
import { SITES } from './TopNav.jsx'
import { DAY_TONE, useBlockActions } from './VenueRow.jsx'
import { AddVenue } from './WeeklyGrid.jsx'
import { Alert, CheckCircle, ChevronDown, Close, More, Send } from './coachIcons.jsx'

// The weekly roster on a phone: one day at a time, with a sheet that slides up for changes. It edits through the same
// actions as the week's grid, so both follow the same rules.
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-blue-600'
const STEP = `grid h-11 w-9 shrink-0 place-items-center rounded-lg text-slate-600 active:bg-slate-200 disabled:text-slate-300 ${FOCUS}`

// "21-Dec to 27-Dec" is too wide next to the buttons: "21 to 27 Dec", or "28 Dec to 3 Jan" across two months.
const shortWeek = (label) => label.replace(/^(\d+)-(\w+) to (\d+)-(\w+)$/, (_, a, m, b, n) => (m === n ? `${a} to ${b} ${n}` : `${a} ${m} to ${b} ${n}`))
const placeTone = (s) => ({ assigned: 'text-emerald-700', free: 'text-amber-700' })[s.status] ?? 'text-slate-500'

// What a school needs, on its card and as the dot on its day.
const problem = (block) => {
  const status = blockStatus(block)
  return status?.tone === 'yellow' ? status.label : ''
}

export default function PhoneRoster() {
  const { week, weekId, weeks, setWeekId, coaches, coachById, busy, dirty, conflict, checking, canUndo, undo } = useRoster()
  const { send, askSend, sendError, clearSendError, alerts, ...actions } = useWeekActions()
  const [picked, setPicked] = useState(null) // { weekId, day }: the day chosen in that week
  const [byCoach, setByCoach] = useState(false)
  const [sheet, setSheet] = useState(null) // { kind, weekId, … }
  const [toast, setToast] = useState(null) // { text }
  const touch = useRef(null)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(timer)
  }, [toast])

  const today = todayIndex(week)
  const at = picked?.weekId === weekId ? picked.day : Math.max(today, 0) // another week opens on today, or its Monday
  const day = week.days[at]
  const show = (i) => {
    if (!week.days[i]) return
    setPicked({ weekId, day: i })
    window.scrollTo(0, 0)
  }
  const open = (next) => {
    setToast(null)
    setSheet({ ...next, weekId })
  }
  const close = () => setSheet(null)
  // An older week can finish loading behind an open sheet, whose school and day belong to the week before it.
  if (sheet && sheet.weekId !== weekId) setSheet(null)
  // After a change: the sheet closes and a message offers to undo it.
  const done = (text) => {
    setSheet(null)
    setToast({ text })
  }

  const weekend = isWeekend(day.key)
  const blocks = day.blocks.filter((b) => b.kind !== 'other')
  const other = day.blocks.find((b) => b.kind === 'other')
  const wcp = weekend ? [] : baseCoaches(week, day.key, 'WCP', coaches)
  const states = coaches.map((coach) => ({ coach, state: coachDay(week, day.key, coach) }))
  const free = states.filter((x) => x.state.status === 'free').map((x) => ({ id: x.coach.id }))
  const off = states.filter((x) => x.state.status === 'off').map((x) => x.coach.name + (x.state.leave ? ` (${leaveTag(x.state)})` : ''))
  const working = dayTotals(week, day.key, coaches).assigned
  const chips = (block) => block.coaches.map((c, i) => <Chip key={`${c.id}-${i}`} placed={c} block={block} dayKey={day.key} onOpen={() => open({ kind: 'coach', id: c.id })} />)
  const position = weeks.findIndex((w) => w.id === weekId)

  // A sideways swipe changes the day. Not one from the screen's edge: that is the phone's own "back".
  const swipe = {
    onTouchStart: (e) => {
      const { clientX: x, clientY: y } = e.touches[0]
      touch.current = e.touches.length > 1 || x < 28 || x > window.innerWidth - 28 ? null : { x, y }
    },
    onTouchEnd: (e) => {
      const from = touch.current
      touch.current = null
      if (!from) return
      const dx = e.changedTouches[0].clientX - from.x
      const dy = e.changedTouches[0].clientY - from.y
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) show(at + (dx < 0 ? 1 : -1))
    },
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pb-2 backdrop-blur-sm">
        <div className="flex items-center gap-1 py-2 pl-3 pr-1.5">
          <img src="/robothink-logo.png" alt="RoboThink" className="mr-1 h-6.5 w-auto shrink-0 max-[389px]:hidden" />
          <div className="flex min-w-0 flex-1 items-center">
            <button type="button" onClick={() => setWeekId(weeks[position - 1].id)} disabled={position <= 0 || !!busy} aria-label="Previous week" className={STEP}>
              <ChevronDown className="h-5 w-5 rotate-90" />
            </button>
            {/* the phone's own list of weeks, laid over the label */}
            <span className="relative flex h-11 min-w-0 items-center rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-blue-600">
              <span aria-hidden="true" className="truncate text-[15px] font-bold text-slate-900">{shortWeek(week.label)}</span>
              <select value={weekId} onChange={(e) => setWeekId(e.target.value)} disabled={!!busy} aria-label="Week" className="absolute inset-0 w-full opacity-0">
                {weeks.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
              </select>
            </span>
            <button type="button" onClick={() => setWeekId(weeks[position + 1].id)} disabled={position >= weeks.length - 1 || !!busy} aria-label="Next week" className={STEP}>
              <ChevronDown className="h-5 w-5 -rotate-90" />
            </button>
          </div>
          <ActionButton action={send} ask={askSend} label={<span className="inline-flex items-center gap-1.5"><Send /> Send</span>} working="Sending…" done="Sent" failed="Not sent" disabled={dirty || !!busy || conflict || !!checking} size="h-11 shrink-0 rounded-lg px-3 text-[15px]" className="rt-raised bg-blue-600 text-white" />
          <button type="button" onClick={() => open({ kind: 'menu' })} disabled={!!checking} aria-label="Week actions" className={STEP}>
            <More />
          </button>
        </div>
        <div className="relative isolate mx-2.5 grid grid-cols-7 gap-1">
          <Thumb at={at} count={7} gap="0.25rem" inset="0px" className="rounded-xl bg-linear-to-b from-blue-500 to-blue-600 shadow-md shadow-blue-600/40" />
          {week.days.map((d, i) => {
            const on = i === at
            const needs = d.blocks.some(problem)
            return (
              <button
                key={d.key}
                type="button"
                aria-pressed={on}
                aria-label={`${DAYS[i]} ${d.date}${i === today ? ', today' : ''}${needs ? ', needs attention' : ''}`}
                onClick={() => show(i)}
                className={`relative flex h-13 flex-col items-center justify-center rounded-xl text-xs font-semibold transition-colors duration-200 ${FOCUS} ${on ? 'text-blue-100' : 'text-slate-500 active:bg-slate-100'}`}
              >
                {DAYS[i].slice(0, 3)}
                <b className={`text-lg leading-tight transition-colors duration-200 ${on ? 'text-white' : i === today ? 'text-blue-600' : 'text-slate-900'}`}>{parseInt(d.date, 10)}</b>
                {needs && <span aria-hidden="true" className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />}
              </button>
            )
          })}
        </div>
      </header>

      <div {...swipe} className="min-h-[70vh] space-y-3 overflow-x-clip px-3.5 py-4">
        <PlanProblems />
        {sendError && (
          <p role="alert" className="flex items-start justify-between gap-2 rounded-lg bg-red-50 py-1 pl-3 text-sm text-red-800">
            <span className="min-w-0 py-2 break-words">Telegram: {sendError}</span>
            <button type="button" onClick={clearSendError} aria-label="Dismiss" className="grid h-11 w-11 shrink-0 place-items-center"><Close className="h-4 w-4" /></button>
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{at === today ? 'Today' : DAYS[at]}</h1>
            <p className="text-sm text-slate-500"><Count value={working} /> coach{working === 1 ? '' : 'es'} working</p>
          </div>
          <Choice label="Show" value={byCoach} onChange={setByCoach} options={[[false, weekend ? 'Classes' : 'Schools'], [true, 'Coaches']]} />
        </div>
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {alerts.length > 0 ? (
            <button type="button" onClick={() => open({ kind: 'warnings' })} className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-sm font-semibold text-amber-900 ${FOCUS}`}>
              <Alert className="h-4 w-4 text-amber-600" /> {alerts.length} warning{alerts.length === 1 ? '' : 's'} this week
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700"><CheckCircle /> No warnings</span>
          )}
          <SaveStatus />
        </div>
        <SentStatus className="block" />
        <ChangesSummary />

        <div inert={!!checking}>
        <Glide watch={week} page={`${weekId}:${at}`} className="space-y-3">
        {byCoach ? (
          [['Interns', 'intern'], ['Part-timers', 'part-timer']].map(([title, type]) => (
            <section key={type}>
              <h2 className="pt-1 pb-2 text-[15px] font-bold text-slate-900">{title}</h2>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
                {states.filter((x) => x.coach.employment_type === type).map(({ coach, state }) => (
                  <button key={coach.id} type="button" onClick={() => open({ kind: 'coach', id: coach.id })} className={`flex min-h-13 w-full items-center justify-between gap-3 px-3.5 py-2 text-left active:bg-slate-50 ${FOCUS} focus-visible:-outline-offset-2`}>
                    <span className="font-semibold text-slate-900">{coach.name}</span>
                    <span className={`text-right text-[15px] font-semibold ${placeTone(state)}`}>{dayText(state)}</span>
                  </button>
                ))}
              </div>
            </section>
          ))
        ) : (
          <>
            {blocks.map((b) => (
              <SchoolCard key={b.id} day={day} block={b} onMore={() => open({ kind: 'block', blockId: b.id })} onAdd={() => open({ kind: 'add', blockId: b.id })}>
                {chips(b)}
              </SchoolCard>
            ))}
            {blocks.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 py-6 text-center text-[15px] text-slate-500">No {weekend ? 'classes' : 'lessons'} on {DAYS[at]}</p>}
            {weekend && <AddVenue key={day.key} day={day} onAdded={(name) => done(`${name} added`)} />}
            {!weekend && (
              <Group title="At WCP" count={wcp.length} empty="Everyone in is at a school">
                {wcp.map((c) => <Chip key={c.id} placed={c} dayKey={day.key} onOpen={() => open({ kind: 'coach', id: c.id })} />)}
              </Group>
            )}
            {free.length > 0 && (
              <Group title="Free, not placed" count={free.length}>
                {free.map((c) => <Chip key={c.id} placed={c} dayKey={day.key} onOpen={() => open({ kind: 'coach', id: c.id })} />)}
              </Group>
            )}
            {other && (
              <Group title="Others" count={other.coaches.length}>
                {chips(other)}
                <AddButton name="Others" onClick={() => open({ kind: 'add', blockId: other.id })} />
              </Group>
            )}
            {off.length > 0 && <p className="pt-1 text-[15px] text-slate-600"><b className="text-slate-900">Off</b> {off.join(', ')}</p>}
            <p className="pt-1 text-sm text-slate-500">
              {weekend ? 'Weekend hours are 9am to 4pm.' : 'Interns report to WCP at 10am. Part-timers report 30 minutes before the lesson.'}
            </p>
          </>
        )}
        </Glide>
        </div>
      </div>

      {sheet?.kind === 'coach' && <CoachSheet day={day} dayName={DAYS[at]} coach={coachById[sheet.id]} onClose={close} onDone={done} />}
      {sheet?.kind === 'add' && <AddSheet day={day} dayName={DAYS[at]} block={day.blocks.find((b) => b.id === sheet.blockId)} onClose={close} onDone={done} />}
      {sheet?.kind === 'block' && <BlockSheet day={day} dayName={DAYS[at]} block={day.blocks.find((b) => b.id === sheet.blockId)} onClose={close} onDone={done} />}
      {sheet?.kind === 'menu' && <MenuSheet actions={actions} onClose={close} onDone={done} />}
      {sheet?.kind === 'warnings' && (
        <Sheet title="Warnings" sub={shortWeek(week.label)} onClose={close}>
          <ul className="list-disc space-y-2 pt-1 pl-5 text-[15px] text-slate-700">{alerts.map((a) => <li key={a}>{a}</li>)}</ul>
        </Sheet>
      )}

      {toast && (
        <Leaving role="status" className="rt-pop fixed inset-x-3.5 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 flex min-h-13 items-center justify-between gap-2 rounded-xl bg-slate-900 py-1 pr-1.5 pl-4 text-[15px] text-white shadow-xl">
          <span className="py-2">{toast.text}</span>
          {canUndo && (
            <button type="button" onClick={() => { undo(); setToast(null) }} className={`h-11 shrink-0 rounded-lg px-3.5 font-bold text-blue-300 ${FOCUS}`}>Undo</button>
          )}
        </Leaving>
      )}
    </>
  )
}

function SchoolCard({ day, block, onMore, onAdd, children }) {
  const needs = problem(block)
  const status = blockStatus(block)
  return (
    <section aria-label={block.name} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className={`flex min-h-11 items-center gap-2 pl-3.5 ${DAY_TONE[day.key]}`}>
        <h2 className="min-w-0 flex-1 py-2 font-bold text-slate-900">{block.name}{block.inactive && ' (inactive)'}</h2>
        {needs
          ? <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[13px] font-bold text-amber-900 ring-1 ring-amber-300">{needs}</span>
          : status.tone === 'grey' && <span className="shrink-0 text-sm font-semibold text-slate-600">{status.label}</span>}
        <button type="button" onClick={onMore} aria-label={`More for ${block.name}`} className={`grid h-11 w-11 shrink-0 place-items-center text-slate-500 active:bg-black/5 ${FOCUS} focus-visible:-outline-offset-2`}><More /></button>
      </div>
      {!block.noLesson && (
        <>
          {block.slots.map((slot, i) => (
            <div key={i} className="px-3.5 pt-2 text-[15px]">
              <div className="flex justify-between gap-3 text-slate-900">
                <span>{slot.time}</span>
                <span className="text-slate-600">{block.kind === 'lesson' ? `${slot.students} student${Number(slot.students) === 1 ? '' : 's'}` : block.base}</span>
              </div>
              {slot.builds?.map((b) => <div key={b.build} className="text-sm text-slate-500">{b.build} ×{b.students}</div>)}
            </div>
          ))}
          <div className="flex flex-wrap gap-2 px-3.5 pt-2.5 pb-3.5">
            {children}
            <AddButton name={block.name} onClick={onAdd} />
          </div>
        </>
      )}
    </section>
  )
}

function Group({ title, count, empty, children }) {
  return (
    <section>
      <h2 className="pt-1 pb-2 text-[15px] font-bold text-slate-900">{title} <span className="font-medium text-slate-500">{count}</span></h2>
      <div className="flex flex-wrap gap-2">{count === 0 && empty ? <p className="text-[15px] text-slate-500">{empty}</p> : children}</div>
    </section>
  )
}

const AddButton = ({ name, onClick }) => (
  <button type="button" onClick={onClick} aria-label={`Add coach to ${name}`} className={`h-11 rounded-full border-2 border-dashed border-slate-300 px-4 text-[15px] font-semibold text-slate-600 active:bg-slate-100 ${FOCUS}`}>+ Add</button>
)

// Interns are filled, part-timers outlined, as on the grid. Green ring: Auto-Generate just put them there.
function Chip({ placed, block, dayKey, onOpen }) {
  const { week, coachById, changes } = useRoster()
  const coach = coachById[placed.id]
  if (!coach) return <span className="inline-flex h-11 items-center rounded-full border border-dashed border-slate-300 px-4 text-[15px] text-slate-500">Unknown coach</span>
  const half = HALVES[leaveOn(week, coach.id, dayKey).half]
  const changed = block && changes?.keys.has(`${block.id}:${coach.id}`)
  return (
    <button
      type="button"
      onClick={onOpen}
      data-glide={`${dayKey}:${coach.id}`}
      className={`inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-[15px] font-semibold transition-[scale] duration-150 active:scale-95 motion-reduce:transition-none ${FOCUS} ${coach.employment_type === 'intern' ? 'border-blue-200 bg-blue-100 text-blue-900' : 'border-slate-300 bg-white text-slate-700'} ${changed ? 'ring-2 ring-emerald-400 ring-offset-1' : ''}`}
    >
      {placed.role === 'lead' && <span className="rounded-md bg-amber-400 px-1.5 py-0.5 text-xs font-extrabold text-amber-950">Lead</span>}
      {placed.role === 'shadow' && <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-xs font-extrabold text-white">Shadow</span>}
      {coach.name}{!coach.active && ' (inactive)'}
      {half && <span className="text-xs font-extrabold opacity-70">{half.label}<span className="sr-only">, {half.hours}</span></span>}
    </button>
  )
}

// A few answers side by side, one of them on.
function Choice({ label, value, onChange, options, wide = false }) {
  return (
    <div role="radiogroup" aria-label={label} className={`relative isolate grid shrink-0 auto-cols-fr grid-flow-col rounded-xl bg-slate-200 p-1 ${wide ? 'w-full' : ''}`}>
      <Thumb at={options.findIndex(([v]) => v === value)} count={options.length} className="rounded-lg bg-white shadow-sm" />
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`h-10 rounded-lg px-2.5 text-sm font-semibold transition-colors ${FOCUS} ${value === v ? 'text-slate-900' : 'text-slate-600'}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

// Slides up from the bottom. Escape, the cross or a tap outside closes it; the page behind doesn't scroll.
function Sheet({ title, sub, onClose, children }) {
  const box = useRef(null)
  const opener = useRef(document.activeElement)
  useEffect(() => {
    const back = opener.current
    const page = document.documentElement
    // on the page, not the box: a tapped row can disappear and take the focus out of the sheet with it
    const onKey = (e) => (e.key === 'Escape' ? onClose() : trapTab(e, box.current))
    box.current.focus()
    page.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => {
      page.style.overflow = ''
      document.removeEventListener('keydown', onKey)
      back?.focus?.({ preventScroll: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <Leaving className="rt-fade fixed inset-0 z-50 flex items-end bg-slate-900/50" onClick={onClose}>
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        onClick={(e) => e.stopPropagation()}
        className="rt-sheet max-h-[86dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-white pb-[calc(1rem+env(safe-area-inset-bottom))] outline-none"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 bg-white pt-3 pr-1.5 pb-2 pl-4">
          <div className="min-w-0 pt-1">
            <h2 id="sheet-title" className="text-xl font-extrabold text-slate-900">{title}</h2>
            {sub && <p className="text-sm text-slate-500">{sub}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className={`${STEP} w-11`}><Close /></button>
        </div>
        <div className="px-4">{children}</div>
      </div>
    </Leaving>
  )
}

const SheetHeading = ({ children }) => <h3 className="pt-5 pb-1 text-[15px] font-bold text-slate-900">{children}</h3>

// One thing to tap in a sheet; `note` is the small text on the right, `under` the small text below.
function Row({ note, noteTone = 'text-slate-500', under, danger = false, children, ...button }) {
  return (
    <button type="button" {...button} className={`flex min-h-13 w-full items-center justify-between gap-3 border-t border-slate-100 py-2 text-left font-semibold active:bg-slate-50 disabled:opacity-40 ${FOCUS} focus-visible:-outline-offset-2 ${danger ? 'text-red-600' : 'text-slate-900'}`}>
      <span className="min-w-0">
        {children}
        {under && <span className="block text-sm font-normal text-slate-500">{under}</span>}
      </span>
      {note && <span className={`text-right text-sm font-medium ${noteTone}`}>{note}</span>}
    </button>
  )
}

// Another coach, with where they are that day.
const CoachRow = ({ choice, moves, onPick }) => {
  const { coach, day, minutes, blocked, comesIn, misses } = choice
  const ready = !misses && (day.status === 'free' || day.where === 'WCP')
  return (
    <Row disabled={blocked} onClick={onPick} under={minutes == null ? null : `${minutes} min away`} note={comesIn ? 'Will be made available' : ready || blocked ? dayText(day) : misses ? `${day.where && day.where !== 'WCP' ? `${moves} ${day.where}. ` : ''}Only works ${HALVES[day.half].hours}` : `${moves} ${day.where}`} noteTone={misses ? 'text-amber-700' : ready ? 'text-emerald-700' : 'text-slate-500'}>
      {coach.name}
    </Row>
  )
}

function CoachSheet({ day, dayName, coach, onClose, onDone }) {
  const { week, coaches, travelTimes, setRole, moveCoach, assignCoach, setAvailability } = useRoster()
  const state = coachDay(week, day.key, coach)
  const block = placementOf(day, coach.id)
  const index = block?.coaches.findIndex((c) => c.id === coach.id)
  const intern = coach.employment_type === 'intern'
  const base = intern && coach.active && !isWeekend(day.key) // off a school they are at WCP
  const away = state.status === 'off' || state.status === 'unavailable'
  const roles = [['lead', 'Lead'], ['coach', 'Coach'], ['shadow', 'Shadow']].filter(([r]) => r !== 'lead' || (block && needsLead(block)))

  return (
    <Sheet title={coach.name} sub={`${dayText(state)}, ${dayName}`} onClose={onClose}>
      {block && (
        <Choice
          wide
          label="Role"
          value={block.coaches[index].role}
          options={roles}
          onChange={(role) => {
            if (role === block.coaches[index].role) return
            setRole(day.key, block.id, index, role)
            onDone(`${coach.name} is now ${{ lead: 'the Lead', coach: 'a Coach', shadow: 'a Shadow' }[role]} at ${block.name}`)
          }}
        />
      )}
      {!away && (
        <>
          <SheetHeading>Move to</SheetHeading>
          {day.blocks.filter((b) => b !== block && !b.noLesson).map((b) => (
            <Row
              key={b.id}
              note={problem(b) || `${b.coaches.length} coach${b.coaches.length === 1 ? '' : 'es'}`}
              noteTone={problem(b) ? 'text-amber-700' : undefined}
              onClick={() => {
                moveCoach(day.key, coach.id, b.id)
                onDone(`${coach.name} moved to ${b.name}`)
              }}
            >
              {b.name}
            </Row>
          ))}
          {block && (
            <Row
              note={base ? 'Back to base' : intern && coach.active ? 'Stays free that day' : undefined}
              onClick={() => {
                moveCoach(day.key, coach.id, null)
                onDone(base ? `${coach.name} is back at WCP` : `${coach.name} taken off ${block.name}`)
              }}
            >
              {base ? 'WCP' : `Take off ${block.name}`}
            </Row>
          )}
          {block && (
            <>
              <SheetHeading>Swap with</SheetHeading>
              {coachChoices(week, day.key, block, coaches, travelTimes).filter((c) => !c.blocked).map((c) => (
                <CoachRow
                  key={c.coach.id}
                  choice={c}
                  moves="At"
                  onPick={() => {
                    assignCoach(day.key, block.id, index, c.coach.id)
                    onDone(`${coach.name} and ${c.coach.name} swapped`)
                  }}
                />
              ))}
            </>
          )}
        </>
      )}
      {(coach.active || !away) && (
        <>
          <SheetHeading>Day off or leave</SheetHeading>
          <DayOffChoices
            day={day}
            coach={coach}
            onPick={(status, text) => {
              setAvailability(day.key, coach.id, status)
              onDone(text)
            }}
          />
        </>
      )}
      <SheetHeading>This week</SheetHeading>
      <p className="text-sm leading-relaxed text-slate-600">{coachWeek(week, coach)}</p>
    </Sheet>
  )
}

function AddSheet({ day, dayName, block, onClose, onDone }) {
  const { week, coaches, travelTimes, addCoach } = useRoster()
  return (
    <Sheet title="Add a coach" sub={`${block.name}, ${dayName}`} onClose={onClose}>
      {coachChoices(week, day.key, block, coaches, travelTimes).map((c) => (
        <CoachRow
          key={c.coach.id}
          choice={c}
          moves="Moves from"
          onPick={() => {
            addCoach(day.key, block.id, c.coach.id)
            onDone(`${c.coach.name} added to ${block.name}`)
          }}
        />
      ))}
    </Sheet>
  )
}

function BlockSheet({ day, dayName, block, onClose, onDone }) {
  const { toggleLesson, remove } = useBlockActions(day, block)
  const lesson = block.kind === 'lesson'
  const act = async (action, text) => {
    onClose()
    if (await action()) onDone(text)
  }
  return (
    <Sheet title={block.name} sub={dayName} onClose={onClose}>
      {lesson ? (
        <Row danger={!block.noLesson} onClick={() => act(toggleLesson, `${block.name}: ${block.noLesson ? 'lesson is back on' : 'no lesson'}`)}>
          {block.noLesson ? 'Lesson is back on' : 'No lesson this day'}
        </Row>
      ) : (
        <Row danger onClick={() => act(remove, `${block.name} removed`)}>Remove from {dayName}</Row>
      )}
    </Sheet>
  )
}

// Everything about the whole week that the computer view has as buttons.
function MenuSheet({ actions, onClose, onDone }) {
  const { week, weeks, weekId, busy, saving, canUndo, canRedo, undo, redo, autoGenerate, copyWeek, clearCoaches, createWeek, deleteWeek, restoreWeek, deletedWeeks } = useRoster()
  const { copyPicture, savePicture, exportExcel, askGenerate, askCopy, askClear, askDelete } = actions
  const [page, setPage] = useState('') // '' | 'copy' | 'new' | 'restore'
  // Closes first, so a question or the result isn't behind the sheet.
  const act = async (ask, action, text) => {
    onClose()
    const answer = ask ? await ask() : undefined
    if (answer !== false && (await action(answer)) !== false) onDone(text)
  }
  const file = { size: 'min-h-13 w-full justify-between border-t border-slate-100 py-2 text-left text-base', className: 'text-slate-900 active:bg-slate-50' }
  const sources = weeks.filter((w) => w.id !== weekId && w.days).toReversed() // only weeks already loaded

  if (page === 'copy')
    return (
      <Sheet key={page} title="Copy from a week" sub={`Into ${shortWeek(week.label)}`} onClose={onClose}>
        {sources.map((w) => <Row key={w.id} onClick={() => act(() => askCopy(w), () => copyWeek(w.id), `Copied from ${shortWeek(w.label)}`)}>{shortWeek(w.label)}</Row>)}
      </Sheet>
    )
  if (page === 'new')
    return (
      <Sheet key={page} title="New week" onClose={onClose}>
        <NewWeekPanel weeks={weeks} createWeek={createWeek} busy={busy} close={onClose} />
      </Sheet>
    )
  if (page === 'restore')
    return (
      <Sheet key={page} title="Restore a deleted week" onClose={onClose}>
        {deletedWeeks.map((w) => <Row key={w.id} disabled={!!busy} onClick={() => act(null, () => restoreWeek(w.id), `Restored ${shortWeek(w.label)}`)}>{shortWeek(w.label)}</Row>)}
      </Sheet>
    )
  return (
    <Sheet key="menu" title="This week" sub={shortWeek(week.label)} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2 pb-3">
        {[['Undo', canUndo, undo], ['Redo', canRedo, redo]].map(([label, can, go]) => (
          <button key={label} type="button" disabled={!can} onClick={go} className={`rt-key h-11 rounded-lg text-[15px] font-semibold text-slate-700 disabled:opacity-40 ${FOCUS}`}>{label}</button>
        ))}
      </div>
      <Row disabled={!!busy} onClick={() => act(askGenerate, autoGenerate, 'Week filled in')}>Auto-Generate draft</Row>
      <Row disabled={!!busy || !sources.length} onClick={() => setPage('copy')}>Copy from a week…</Row>
      <Row disabled={!!busy} onClick={() => setPage('new')}>New week…</Row>
      {deletedWeeks.length > 0 && <Row disabled={!!busy} onClick={() => setPage('restore')}>Restore a deleted week…</Row>}
      <ActionButton {...file} action={savePicture} label="Save as picture" working="Saving…" done="Saved" failed="Couldn't save" />
      <ActionButton {...file} action={copyPicture} label="Copy picture" working="Copying…" done="Copied" failed="Couldn't copy" />
      <ActionButton {...file} action={exportExcel} label="Export to Excel" working="Exporting…" done="Exported" failed="Couldn't export" />
      <Row danger disabled={!!busy} onClick={() => act(askClear, clearCoaches, 'All coaches cleared')}>Clear all coaches</Row>
      {/* not while a save runs: that save could put the week straight back */}
      <Row danger disabled={!!busy || weeks.length === 1 || saving === 'saving'} onClick={() => act(askDelete, deleteWeek, 'Week deleted')}>Delete this week</Row>
      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
        {SITES.map(([label, url, Icon]) => (
          <a key={url} href={url} className={`rt-key flex h-11 items-center justify-center gap-2 rounded-lg text-[15px] font-semibold text-slate-700 ${FOCUS}`}><Icon /> {label}</a>
        ))}
      </div>
    </Sheet>
  )
}
