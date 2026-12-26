import { useRoster } from '../context/RosterContext.jsx'
import { blockStatus, countedCoaches } from '../lib/roster.js'
import CoachChip, { useCoachDrop } from './CoachChip.jsx'
import { useConfirm } from './ConfirmProvider.jsx'
import { Count } from './Motion.jsx'

// Header colour per day column, like the spreadsheet.
export const DAY_TONE = {
  mon: 'bg-violet-100', tue: 'bg-green-100', wed: 'bg-pink-100', thu: 'bg-sky-100',
  fri: 'bg-orange-100', sat: 'bg-slate-200', sun: 'bg-slate-200',
}
const STATUS_TONE = {
  green: 'bg-emerald-100 text-emerald-800',
  yellow: 'bg-amber-100 text-amber-800',
  grey: 'bg-slate-100 text-slate-500',
}

export function StatusBadge({ status }) {
  if (!status) return null
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[status.tone]}`}>{status.label}</span>
}

// One horizontal band of the sheet: the n-th venue block of every day.
export default function VenueRow({ band }) {
  const { week } = useRoster()
  return (
    <>
      <div className="border-t border-slate-200 bg-slate-50" />
      {week.days.map((day) => {
        const block = day.blocks.filter((b) => b.kind !== 'other')[band]
        return block ? (
          <VenueCell key={day.key} day={day} block={block} />
        ) : (
          <div key={day.key} className="border-t border-l border-slate-200 bg-slate-100" />
        )
      })}
    </>
  )
}

// Switching a lesson off (or on), and taking a programme off the day. Both take the coaches off, so they ask first when
// there are any. They answer whether it was done.
export function useBlockActions(day, block) {
  const { coachById, removeBlock, setNoLesson } = useRoster()
  const confirm = useConfirm()
  const freeing = async (title, confirmLabel, action) => {
    const names = block.coaches.map((c) => coachById[c.id]?.name ?? 'Unknown coach').join(', ')
    if (names && !(await confirm({ title, body: `This takes off ${names}. Undo brings them back.`, confirmLabel }))) return false
    action()
    return true
  }
  return {
    toggleLesson: () => freeing(`No lesson at ${block.name} on ${day.label}?`, 'No lesson', () => setNoLesson(day.key, block.id, !block.noLesson)),
    remove: () => freeing(`Remove ${block.name} from ${day.label}?`, 'Remove', () => removeBlock(day.key, block.id)),
  }
}

function VenueCell({ day, block }) {
  const { coachById, openSwap } = useRoster()
  const status = blockStatus(block)
  const isLesson = block.kind === 'lesson'
  const drop = useCoachDrop(day.key, block.id)
  const { toggleLesson, remove } = useBlockActions(day, block)
  const target = !block.noLesson && drop.valid

  return (
    <div
      {...(target ? drop.props : {})}
      className={`flex flex-col border-t border-l border-slate-200 transition-colors ${target && drop.over ? 'bg-blue-50' : 'bg-white'} ${
        target ? 'outline-2 -outline-offset-2 outline-dashed outline-blue-300' : ''
      }`}
    >
      <div className={`group/head relative flex items-center gap-1 px-2 py-1 text-sm font-semibold text-slate-800 ${DAY_TONE[day.key]}`}>
        <span className="flex-1 text-center leading-tight" title={block.name}>{block.name}{block.inactive && ' (inactive)'}</span>
        {/* Shown on hover. While hidden they must not take taps: they lie over the end of the name. A finger can't hover, so
            touch screens always show them, beside the name. */}
        <span className="pointer-events-none absolute right-1 top-1 flex gap-0.5 opacity-0 group-hover/head:pointer-events-auto group-hover/head:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:static pointer-coarse:opacity-100 print:hidden">
          {isLesson && (
            <button
              type="button"
              onClick={toggleLesson}
              title={block.noLesson ? 'Lesson is back on' : 'Mark No Lesson (frees the coaches)'}
              className="rounded bg-white/70 px-1 text-[10px] font-semibold text-slate-600 hover:bg-white hover:text-red-600 pointer-coarse:px-2 pointer-coarse:py-2"
            >
              {block.noLesson ? 'Lesson on' : 'No lesson'}
            </button>
          )}
          {!isLesson && (
          <button
            type="button"
            onClick={remove}
            aria-label={`Remove ${block.name} from ${day.label}`}
            title="Remove from this day"
            className="rounded bg-white/70 px-1 text-xs text-slate-500 hover:bg-white hover:text-red-600 pointer-coarse:px-3 pointer-coarse:py-2"
          >
            ×
          </button>
          )}
        </span>
      </div>

      {isLesson && (
        <ul className="divide-y divide-slate-100 px-2 text-xs">
          {block.slots.map((slot, i) => {
            return (
              <li key={i} className="py-1">
                <div className={`flex justify-between gap-1 ${block.noLesson ? 'text-slate-400 line-through' : 'text-slate-700'}`}>
                  <span>{slot.time}</span>
                  <span>{slot.students}</span>
                </div>
                {slot.builds?.map((b) => (
                  <div key={b.build} className="text-[11px] text-slate-500">{b.build} ×{b.students}</div>
                ))}
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-1 flex-wrap content-start gap-1 px-2 py-1.5">
        {block.noLesson && <span className="text-xs font-semibold text-red-600">No Lesson</span>}
        {block.coaches.map((c, i) => (
          <CoachChip key={`${c.id}-${i}`} coach={coachById[c.id]} role={c.role} dayKey={day.key} blockId={block.id} onClick={() => openSwap(day.key, block.id, i)} />
        ))}
        {target && drop.ghost}
        {!block.noLesson && (
          <button
            type="button"
            onClick={() => openSwap(day.key, block.id)}
            title="Add coach"
            aria-label={`Add coach to ${block.name}`}
            className="rounded-full border border-dashed border-slate-400 px-2 text-xs print:hidden text-slate-500 hover:border-blue-500 hover:text-blue-600"
          >
            +
          </button>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-100 px-2 py-1 text-[11px] text-slate-500">
        <span>
          <Count value={countedCoaches(block)} /> coach{countedCoaches(block) === 1 ? '' : 'es'}
        </span>
        <StatusBadge status={status} />
      </div>
    </div>
  )
}
