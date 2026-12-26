import { useState } from 'react'
import { useRoster } from '../context/RosterContext.jsx'
import { baseCoaches, blockNameTaken, isWeekend, todayIndex } from '../lib/roster.js'
import CoachChip, { useCoachDrop, useDragAutoScroll } from './CoachChip.jsx'
import { Count } from './Motion.jsx'
import VenueRow from './VenueRow.jsx'

export const GRID_COLS = { gridTemplateColumns: '120px repeat(7, minmax(180px, 1fr))' }

export default function WeeklyGrid() {
  const { week, dragging } = useRoster()
  useDragAutoScroll(!!dragging)
  const bands = Math.max(...week.days.map((d) => d.blocks.filter((b) => b.kind !== 'other').length))
  const today = todayIndex(week)

  return (
    <section aria-label="Weekly roster" className="relative grid min-w-[1380px] border-r border-b border-slate-200" style={GRID_COLS}>
      {/* Screen only: Excel and Copy Picture are drawn from the data, not from this grid. */}
      {today >= 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 z-10 rounded-sm border-2 border-blue-500 print:hidden"
          style={{ left: `calc(120px + (100% - 120px) * ${today} / 7)`, width: 'calc((100% - 120px) / 7)' }}
        />
      )}
      <div className="bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500">
        <div><b className="text-amber-600">*</b> Lead Coach</div>
        <div><b className="text-sky-600">#</b> Shadow</div>
      </div>
      {week.days.map((d) => (
        <div key={d.key} className={`border-l border-slate-200 py-2 text-center ${week.days[today] === d ? 'bg-blue-50 text-blue-700' : 'bg-slate-50 text-slate-900'}`}>
          <div className="text-sm font-bold">{d.label}{week.days[today] === d && <span className="ml-1.5 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white">Today</span>}</div>
          <div className="text-xs text-slate-500">{d.date}</div>
        </div>
      ))}

      <div className="border-t border-slate-200 bg-slate-50" />
      <div className="col-span-5 border-t border-l border-slate-200 bg-white py-1 text-center text-xs font-medium text-slate-500">
        Interns report to WCP at 10am / Part Timers report 30 mins before lesson starts
      </div>
      {['sat', 'sun'].map((k) => (
        <div key={k} className="border-t border-l border-slate-200 bg-white py-1 text-center text-xs font-medium text-slate-500">9am to 4pm</div>
      ))}

      {Array.from({ length: bands }, (_, i) => <VenueRow key={i} band={i} />)}

      <div className="border-t border-slate-200 bg-slate-50 print:hidden" />
      {week.days.map((d) => (
        isWeekend(d.key) ? <AddVenue key={d.key} day={d} /> : <div key={d.key} className="border-t border-l border-slate-200 bg-slate-50 print:hidden" />
      ))}

      <BaseRow title="WCP" base="WCP" />
      <BaseRow title="DV" base="DV" />
      <BaseRow title="OTHERS" />
    </section>
  )
}

// Add a programme to a weekend day. Suggests programme names already used on the roster.
export function AddVenue({ day, onAdded }) {
  const { weeks, addBlock } = useRoster()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [base, setBase] = useState('WCP')

  // Picking a suggested programme also picks its base.
  const programBase = new Map(weeks.flatMap((w) => (w.days ?? []).flatMap((d) => d.blocks.filter((b) => b.kind === 'program').map((b) => [b.name, b.base]))))
  const suggestions = [...programBase.keys()]
  const taken = !!name.trim() && blockNameTaken(day, name)
  const listId = `venue-suggest-${day.key}`

  const close = () => {
    setOpen(false)
    setName('')
  }
  const submit = (e) => {
    e.preventDefault()
    if (!name.trim() || taken) return
    addBlock(day.key, name, base)
    onAdded?.(name.trim())
    close()
  }

  if (!open) {
    return (
      <div className="border-t border-l border-slate-200 bg-slate-50 px-2 py-1 max-md:border-0 max-md:bg-transparent max-md:p-0 print:hidden">
        <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-slate-400 hover:text-blue-600 max-md:h-12 max-md:w-full max-md:rounded-xl max-md:border-2 max-md:border-dashed max-md:border-slate-300 max-md:text-[15px] max-md:font-semibold max-md:text-slate-600">
          + Add programme
        </button>
      </div>
    )
  }
  return (
    <form onSubmit={submit} className="space-y-1 border-t border-l border-slate-200 bg-blue-50 p-2 max-md:space-y-2 max-md:rounded-xl max-md:border max-md:p-3 print:hidden">
      <input
        autoFocus
        list={listId}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          if (programBase.has(e.target.value)) setBase(programBase.get(e.target.value))
        }}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        placeholder="Programme name"
        aria-label={`New programme on ${day.label}`}
        aria-invalid={taken}
        className={`w-full rounded-md border px-2 py-1 text-xs focus:outline-none max-md:h-11 max-md:px-3 ${taken ? 'border-red-400 bg-red-50' : 'border-slate-200 focus:border-blue-600'}`}
      />
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {taken && <p className="text-[11px] text-red-600">Already on {day.label}</p>}
      <select value={base} onChange={(e) => setBase(e.target.value)} aria-label="Base" className="w-full rounded-md border border-slate-200 bg-white px-1 py-1 text-xs max-md:h-11 max-md:px-2">
        <option value="WCP">WCP base</option>
        <option value="DV">DV base</option>
      </select>
      <div className="flex gap-1">
        <button type="submit" disabled={!name.trim() || taken} className="rt-raised cursor-pointer rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40 max-md:h-11 max-md:px-5 max-md:text-[15px]">
          Add
        </button>
        <button type="button" onClick={close} className="cursor-pointer rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-white max-md:h-11 max-md:px-4 max-md:text-[15px]">
          Cancel
        </button>
      </div>
    </form>
  )
}

// WCP / DV are derived (weekday WCP = interns not at a venue; weekends = that base's programmes).
// OTHERS is an editable block of its own.
function BaseRow({ title, base }) {
  const { week } = useRoster()
  return (
    <>
      <div className="col-span-8 border-t border-slate-200 bg-slate-100 py-1 text-center text-xs font-bold uppercase tracking-wider text-slate-600">{title}</div>
      <div className="border-t border-slate-200 bg-slate-50 px-2 py-2 text-xs font-semibold text-slate-700">Coaches</div>
      {week.days.map((day) => (
        <BaseCell key={day.key} day={day} base={base} />
      ))}
    </>
  )
}

// Drop targets: weekday WCP (sends the coach back to base) and OTHERS. Weekend WCP / DV come from the programmes.
function BaseCell({ day, base }) {
  const { week, coaches, coachById, openSwap } = useRoster()
  const other = !base && day.blocks.find((b) => b.kind === 'other')
  const list = base ? baseCoaches(week, day.key, base, coaches) : other ? other.coaches : []
  const weekdayWcp = base === 'WCP' && !isWeekend(day.key)
  const drop = useCoachDrop(day.key, other ? other.id : null)
  const target = drop.valid && (weekdayWcp || other)
  const hint = weekdayWcp ? 'Interns not at a venue — drop a coach here to send them back to WCP' : base ? 'From programmes above' : ''
  return (
    <div
      {...(target ? drop.props : {})}
      title={hint}
      className={`flex items-start justify-between gap-1 border-t border-l border-slate-200 px-2 py-1.5 transition-colors ${target && drop.over ? 'bg-blue-50' : 'bg-white'} ${
        target ? 'outline-2 -outline-offset-2 outline-dashed outline-blue-300' : ''
      }`}
    >
      <div className="flex flex-wrap gap-1">
        {list.map((c, i) => (
          <CoachChip
            key={`${c.id}-${i}`}
            coach={coachById[c.id]}
            role={c.role}
            dayKey={day.key}
            blockId={other ? other.id : undefined}
            onClick={other ? () => openSwap(day.key, other.id, i) : undefined}
          />
        ))}
        {target && drop.ghost}
        {other && (
          <button
            type="button"
            onClick={() => openSwap(day.key, other.id)}
            aria-label={`Add coach to Others on ${day.label}`}
            className="rounded-full border border-dashed border-slate-400 px-2 text-xs print:hidden text-slate-500 hover:border-blue-500 hover:text-blue-600"
          >
            +
          </button>
        )}
      </div>
      <span className="text-sm font-bold text-slate-700"><Count value={list.filter((c) => c.role !== 'shadow').length} /></span>
    </div>
  )
}
