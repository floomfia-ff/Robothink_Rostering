import { useLayoutEffect, useRef, useState } from 'react'
import { useRoster } from '../context/RosterContext.jsx'
import { coachDay, dayText, dayTotals, HALVES, LEAVE, leaveTag, todayIndex } from '../lib/roster.js'
import { GRID_COLS } from './WeeklyGrid.jsx'
import { Count } from './Motion.jsx'
import { DayOffMenu, LEAVE_TONE } from './DayOff.jsx'
import { ChevronDown } from './coachIcons.jsx'

// Working days stand out; empty days are pale so they fade back.
const CELL = {
  assigned: { text: '', cls: 'bg-emerald-50 text-emerald-800' },
  free: { text: '–', cls: 'bg-amber-50 text-amber-700' },
  unavailable: { text: 'X', cls: 'bg-slate-200/70 text-slate-400' },
}
const LEGEND = [
  ['Toa Payoh', 'placed (venue shown)', CELL.assigned.cls],
  ['–', 'available, not placed', CELL.free.cls],
  ...Object.entries(LEAVE).map(([k, [short, label]]) => [short, label.toLowerCase(), LEAVE_TONE[k]]),
  ['½', 'half day', LEAVE_TONE.off],
  ['X', 'unavailable', CELL.unavailable.cls],
]

// "MBR Toa Payoh (Thu)" → "Toa Payoh": the brand is the same for most schools and the day is the column.
export const shortVenue = (name) =>
  String(name ?? '')
    .replace(/^(MBR|SPL|ASH)\s+/i, '')
    .replace(/\s*\((Mon|Tue|Wed|Thu|Fri|Sat|Sun)\)\s*$/i, '')

const STICKY_NAME = 'sticky left-0 z-20' // coach names stay in view when the table scrolls sideways

export default function AvailabilityPanel() {
  const { week, coaches } = useRoster()
  const totals = week.days.map((d) => dayTotals(week, d.key, coaches))
  const today = todayIndex(week)
  const partTimers = coaches.filter((c) => c.employment_type !== 'intern')

  // Today's outline runs from the day headers to the last coach row on screen, so it doesn't spill over the
  // part-timer button when that list is folded. Re-measured whenever the table changes size.
  const panel = useRef(null)
  const [outline, setOutline] = useState(null)
  useLayoutEffect(() => {
    const el = panel.current
    if (!el || today < 0) return setOutline(null)
    const measure = () => {
      const box = el.getBoundingClientRect()
      const head = el.querySelector('[data-day-head]')
      const rows = el.querySelectorAll('[data-coach-row]')
      const last = rows[rows.length - 1] ?? head
      if (!head) return
      setOutline({ top: head.getBoundingClientRect().top - box.top, height: last.getBoundingClientRect().bottom - head.getBoundingClientRect().top })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [today, week])

  return (
    <section ref={panel} aria-label="Coach availability" className="relative mt-4 grid min-w-[1380px] border-r border-b border-slate-200 text-xs" style={GRID_COLS}>
      {/* Same outline as the roster above. */}
      {today >= 0 && outline && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 rounded-sm border-2 border-blue-500 print:hidden"
          style={{ top: outline.top, height: outline.height, left: `calc(120px + (100% - 120px) * ${today} / 7)`, width: 'calc((100% - 120px) / 7)' }}
        />
      )}

      {/* Title and legend first, so OFF / AL / X / – are clear before reading the table. */}
      <div className="col-span-8 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 bg-white px-2 py-1.5">
        <h2 className={`${STICKY_NAME} bg-white pr-2 text-sm font-bold text-slate-900`}>Coach availability</h2>
        {LEGEND.map(([sample, label, tone]) => (
          <span key={sample} className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <span className={`rounded px-1.5 py-px text-[10px] font-semibold ${tone}`}>{sample}</span>
            {label}
          </span>
        ))}
        <span className="text-[11px] text-slate-400">· Click a cell to change it.</span>
      </div>

      {/* Day headers stay in view while scrolling down the table. Kept under today's outline (z-10), or they hide its top edge. */}
      <div data-day-head className={`${STICKY_NAME} top-0 z-30 border-t border-slate-200 bg-slate-50 px-2 py-1 font-bold text-slate-900`}>Coach</div>
      {week.days.map((d, i) => (
        <div key={d.key} className={`sticky top-0 z-1 border-t border-l border-slate-200 px-2 py-1 text-center font-bold ${i === today ? 'bg-blue-50 text-blue-700' : 'bg-slate-50 text-slate-900'}`}>
          {d.label} <span className="font-normal text-slate-500">{d.date}</span>
          {i === today && <span className="ml-1 rounded-full bg-blue-600 px-1.5 py-px text-[9px] font-semibold text-white">Today</span>}
        </div>
      ))}

      <div className={`${STICKY_NAME} border-t border-slate-200 bg-slate-50 px-2 py-1 font-bold text-slate-700`}>Total Coaches</div>
      {totals.map((t, i) => (
        <div key={i} className="border-t border-l border-slate-200 bg-blue-50 px-2 py-0.5 text-right text-base font-bold text-blue-900"><Count value={t.assigned} /></div>
      ))}

      <div className={`${STICKY_NAME} border-t border-slate-200 bg-slate-50 px-2 py-1 font-bold text-slate-700`}>Coaches Available</div>
      {totals.map((t, i) => (
        <div key={i} className="border-t border-l border-slate-200 bg-white px-2 py-1 text-right text-sm font-bold text-slate-800"><Count value={t.available} /></div>
      ))}

      <Group title="Interns" list={coaches.filter((c) => c.employment_type === 'intern')} />
      <Group title="Part-Timers" list={partTimers} foldIdle />
    </section>
  )
}

// foldIdle: coaches who are X all seven days are tucked into one line, shown on request.
function Group({ title, list, foldIdle = false }) {
  const { week } = useRoster()
  const [menu, setMenu] = useState(null) // { coach, day, cell }: the cell whose choices are open
  const [showIdle, setShowIdle] = useState(false)
  const idle = foldIdle ? list.filter((c) => week.days.every((d) => coachDay(week, d.key, c).status === 'unavailable')) : []
  const shown = showIdle ? list : list.filter((c) => !idle.includes(c))

  return (
    <>
      <div className="col-span-8 border-t border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">
        <span className={`${STICKY_NAME} bg-slate-100`}>{title}</span>
      </div>
      {shown.map((coach) => (
        <div key={coach.id} className={idle.includes(coach) ? 'rt-rows contents' : 'contents'}>
          <div data-coach-row className={`${STICKY_NAME} truncate border-t border-slate-200 bg-slate-50 px-2 py-0.5 text-[13px] leading-5 text-slate-800`}>{coach.name}</div>
          {week.days.map((d) => {
            const s = coachDay(week, d.key, coach)
            const off = s.status === 'off'
            const half = HALVES[s.half]?.label
            return (
              <button
                key={d.key}
                type="button"
                aria-haspopup="dialog"
                onClick={(e) => setMenu({ coach, day: d, cell: e.currentTarget })}
                title={`${coach.name}: ${dayText(s)}`}
                aria-label={`${coach.name} ${d.label}: ${dayText(s)}. Click to change.`}
                className={`flex items-center justify-between gap-1 border-t border-l border-slate-200 px-2 py-0.5 leading-5 transition-colors duration-200 motion-reduce:transition-none hover:brightness-95 ${menu?.coach.id === coach.id && menu.day.key === d.key ? 'outline-2 -outline-offset-2 outline-blue-600' : ''} ${off ? LEAVE_TONE[s.leave ?? 'off'] : CELL[s.status].cls}`}
              >
                <span className="flex min-w-0 flex-1 gap-1 font-medium"><span className="truncate">{s.where && shortVenue(s.where)}</span>{half}</span>
                {s.half
                  ? <span className={`shrink-0 rounded px-1 text-[10px] leading-4 font-bold ${LEAVE_TONE[s.leave]}`}>{leaveTag(s)}</span>
                  : <span className="shrink-0 font-semibold">{off ? leaveTag(s) : CELL[s.status].text}</span>}
              </button>
            )
          })}
        </div>
      ))}
      {menu && <DayOffMenu key={`${menu.coach.id}-${menu.day.key}`} {...menu} onClose={() => setMenu(null)} />}
      {idle.length > 0 && (
        <div className="col-span-8 border-t border-slate-200 bg-slate-50 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setShowIdle((v) => !v)}
            aria-expanded={showIdle}
            title={`${idle.length} part-timer${idle.length === 1 ? "" : "s"} not available this week`}
            className={`${STICKY_NAME} inline-flex items-center gap-2 cursor-pointer rounded-lg border border-slate-200 bg-white py-1 pl-1.5 pr-3 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50`}
          >
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-blue-600 px-1.5 text-[11px] font-bold text-white">{idle.length}</span>
            {showIdle ? 'Hide unavailable part-timers' : 'Show all part-timers'}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showIdle ? 'rotate-180' : ''}`} />
          </button>
        </div>
      )}
    </>
  )
}
