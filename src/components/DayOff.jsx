import { useLayoutEffect, useRef, useState } from 'react'
import { useRoster } from '../context/RosterContext.jsx'
import { copyLeaving, Thumb } from './Motion.jsx'
import { carriesOn, coachDay, HALVES, LEAVE, leaveTag } from '../lib/roster.js'

export const LEAVE_TONE = {
  off: 'bg-slate-100 text-slate-500',
  al: 'bg-blue-100 text-blue-800',
  ph: 'bg-rose-100 text-rose-800',
  oil: 'bg-violet-100 text-violet-800',
  phil: 'bg-fuchsia-100 text-fuchsia-800',
}
const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }
const HOURS = { am: '10am–2pm', pm: '2pm–6pm' }

const Option = ({ on, className = '', ...button }) => (
  <button
    type="button"
    aria-pressed={on}
    {...button}
    className={`flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-left whitespace-nowrap text-[13px] font-semibold text-slate-800 transition-[scale,background-color] duration-100 active:scale-[.98] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-blue-600 max-md:h-12 max-md:text-sm ${on ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100'} ${className}`}
  />
)

// Working, not available, or off for the whole day or half of it. `onPick` gets the new state and how to say it.
// The half comes first, then the kind of leave, so one tap on the kind is the whole change.
export function DayOffChoices({ day, coach, onPick }) {
  const { week } = useRoster()
  const state = coachDay(week, day.key, coach)
  const type = state.leave ?? (state.status === 'off' ? 'off' : null)
  const [half, setHalf] = useState(state.half ?? '')
  const intern = coach.employment_type === 'intern'
  const dayName = DAY_NAMES[day.key]

  const pick = (kind, part = '') => {
    const what = part ? `works ${HALVES[part].hours} (${leaveTag({ leave: kind, half: part })})` : LEAVE[kind]?.[1].toLowerCase() ?? { available: 'working', unavailable: 'not available' }[kind]
    const status = part ? `${kind}-${part}` : kind
    onPick(status, `${coach.name}: ${what}${carriesOn(week, day.key, coach, status) ? `, ${dayName}s from this week on` : ` on ${dayName}`}`)
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        <Option on={!type && state.status !== 'unavailable'} onClick={() => pick('available')}>Working</Option>
        <Option on={state.status === 'unavailable'} onClick={() => pick('unavailable')}><Tag tone="bg-slate-200 text-slate-500">X</Tag>Not available</Option>
      </div>
      <p className="pt-1 text-xs font-bold text-slate-500 max-md:text-sm">Off or on leave</p>
      <div role="radiogroup" aria-label="How much of the day" className="relative isolate grid grid-cols-3 rounded-lg bg-slate-100 p-1">
        <Thumb at={['', 'am', 'pm'].indexOf(half)} count={3} className="rounded-md bg-white shadow-sm" />
        {['', 'am', 'pm'].map((h) => (
          <button
            key={h}
            type="button"
            role="radio"
            aria-checked={half === h}
            onClick={() => {
              setHalf(h)
              if (type && h !== (state.half ?? '')) pick(type, h) // already off: this only changes how much of the day
            }}
            className={`cursor-pointer rounded-md py-1 text-center transition-colors text-xs leading-tight font-semibold focus-visible:outline-2 focus-visible:outline-blue-600 max-md:py-1.5 max-md:text-sm ${half === h ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
          >
            {h ? `Works ${HALVES[h].label}` : 'Whole day'}
            <span className="block text-[11px] font-medium max-md:text-xs">{h ? HOURS[h] : 'not in'}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5 max-[359px]:grid-cols-1">
        {Object.entries(LEAVE).map(([k, [, label]]) => (
          <Option key={k} on={type === k && half === (state.half ?? '')} onClick={() => pick(k, half)} className={k === 'phil' ? 'col-span-full' : ''}>
            <Tag tone={LEAVE_TONE[k]}>{leaveTag({ leave: k, half })}</Tag>{label}
          </Option>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-slate-500 max-md:text-sm">
        {intern ? `Working, X and a whole day OFF repeat every ${dayName} from this week on. Leave and half days are for this date only.` : 'For this date only.'}
      </p>
    </div>
  )
}

const Tag = ({ tone, children }) => <span className={`shrink-0 rounded px-1.5 py-px text-[11px] font-bold ${tone}`}>{children}</span>

// The choices beside a cell of the availability table. The browser closes it on Escape or a click elsewhere, and gives the
// focus back to the cell.
export function DayOffMenu({ coach, day, cell, onClose }) {
  const { setAvailability } = useRoster()
  const box = useRef(null)
  useLayoutEffect(() => {
    const el = box.current
    const at = cell.getBoundingClientRect()
    if (!el.matches(':popover-open')) el.showPopover()
    const below = at.bottom + 4
    el.style.left = `${Math.max(8, Math.min(at.left, document.documentElement.clientWidth - el.offsetWidth - 8))}px`
    el.style.top = `${below + el.offsetHeight <= window.innerHeight - 8 ? below : Math.max(8, at.top - 4 - el.offsetHeight)}px`
    el.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
    const away = () => el.hidePopover()
    window.addEventListener('scroll', away, { capture: true, passive: true })
    window.addEventListener('resize', away)
    return () => {
      window.removeEventListener('scroll', away, { capture: true })
      window.removeEventListener('resize', away)
    }
  }, [cell])
  return (
    <div
      ref={box}
      popover="auto"
      role="dialog"
      aria-label={`${coach.name}, ${day.label} ${day.date}`}
      // before the browser hides it, so there is still something to copy; shown on the next frame, once it has
      onBeforeToggle={(e) => e.newState === 'closed' && requestAnimationFrame(copyLeaving(box.current))}
      onToggle={(e) => e.newState === 'closed' && onClose()}
      className="rt-pop fixed inset-auto m-0 w-82 rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xl print:hidden"
    >
      <h3 className="mb-2 text-sm font-bold">{coach.name}, {day.label} {day.date}</h3>
      <DayOffChoices
        day={day}
        coach={coach}
        onPick={(status) => {
          setAvailability(day.key, coach.id, status)
          box.current.hidePopover()
        }}
      />
    </div>
  )
}
