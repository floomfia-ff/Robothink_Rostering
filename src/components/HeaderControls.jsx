import { useEffect, useRef, useState } from 'react'
import { useRoster } from '../context/RosterContext.jsx'
import { downloadXlsx, saveFile, sheetCells, sheetFor } from '../lib/export.js'
import { sendRoster } from '../lib/api.js'
import SaveStatus from './SaveStatus.jsx'
import SentStatus, { nameList, sentWhen } from './SentStatus.jsx'
import { useConfirm } from './ConfirmProvider.jsx'
import { Count, Fold, Leaving } from './Motion.jsx'
import { changedSinceSent, coachDay, halfDayWarnings, HALVES, hasCoaches, isValidSlotTime, leadWarnings, leaveTag, mondayOf, quotaWarnings, ruleWarnings, staffWarnings, unreadWithCoaches } from '../lib/roster.js'
import { addDays, weekShell } from '../../supabase/functions/roster/logic.js'
import { Alert, Calendar, CalendarClock, CheckCircle, Close, ChevronDown, Download, Eraser, Plus, Search, Send, Sparkle, Tick, Trash, Undo } from './coachIcons.jsx'

// Shared look for the white buttons: the feedback site's raised keys.
export const KEY = 'rt-key inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-default disabled:opacity-40'

// A white button that is really a dropdown, with an icon on the left and a chevron on the right.
function KeySelect({ icon, className = '', ...props }) {
  return (
    <span className={`rt-key relative inline-flex rounded-lg ${className}`}>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-500">{icon}</span>
      <select {...props} className="h-[34px] cursor-pointer appearance-none rounded-lg pl-8.5 pr-8 text-xs font-semibold text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-default disabled:opacity-40" />
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
    </span>
  )
}

// The arrows either side of the week.
const STEP = 'grid h-full w-9 cursor-pointer place-items-center hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent'

// A button that opens a small panel below it; closes on a click outside or Escape.
// `children` may be a function that gets `close`, for panels that close themselves when done.
function PopMenu({ trigger, className, align = 'right-0', width = 'w-48', children }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const outside = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const escape = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div ref={ref} className="relative print:hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={className}>
        {trigger} <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <Leaving className={`rt-pop absolute ${align} z-20 mt-2 flex ${width} flex-col gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl`}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </Leaving>
      )}
    </div>
  )
}

// The week as a picture drawn from the same sheet as the Excel export, so the two always say the same. A phone fits the
// picture to its width, so the columns are only as wide as they need to be and rows with nothing in them shrink to one
// thin gap: that is what makes the text bigger.
const ONE_LINE = 5 // coach lists up to this long stay on one line; a whole team at WCP would make the picture far too wide
const isCoachList = (cell) => cell.bold && cell.span === 1 && String(cell.value).includes('/')
async function rosterPicture(week, coaches, everyone) {
  const ws = await sheetFor(week, coaches, everyone)
  const rows = sheetCells(ws)
  const widths = ws.columns.map((_, i) => (i === 0 ? 112 : i % 2 ? 116 : 32)) // label, then text + count for each day
  const pen = document.createElement('canvas').getContext('2d')
  pen.font = '700 14px Figtree,Calibri,Arial,sans-serif'
  for (const row of rows) row.forEach((cell, i) => {
    if ((isCoachList(cell) && cell.value.split('/').length <= ONE_LINE) || String(cell.value).includes('½')) widths[i] = Math.max(widths[i], Math.ceil(pen.measureText(cell.value).width) + 10)
  })
  const table = document.createElement('table')
  table.style.cssText = `width:${widths.reduce((a, b) => a + b)}px;border-collapse:collapse;table-layout:fixed;background:#fff;color:#000;font:14px Figtree,Calibri,Arial,sans-serif`
  table.innerHTML = `<colgroup>${widths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>`
  let gap = false
  for (const row of rows) {
    const empty = row.slice(1).every((c) => c.value === '')
    if (empty && gap) continue
    gap = empty
    const tr = table.insertRow()
    for (const cell of row) {
      const td = tr.insertCell()
      td.colSpan = cell.span
      const text = String(cell.value)
      // a list that does wrap breaks after a slash, never inside a name like Yong Hao
      td.textContent = empty ? '' : isCoachList(cell) ? text.replaceAll(' ', '\u00a0').replaceAll('/', '/\u200b') : text
      Object.assign(td.style, {
        height: empty ? '6px' : '20px', padding: empty ? '0' : '1px 4px', overflowWrap: 'anywhere',
        textAlign: cell.center ? 'center' : typeof cell.value === 'number' ? 'right' : 'left',
        background: cell.bg ?? '', fontWeight: cell.bold ? '700' : '400', color: cell.color ?? '',
        border: cell.border ? '1px solid #bfbfbf' : '',
      })
    }
  }
  const holder = document.createElement('div') // in the page but off-screen, so the browser lays it out
  holder.style.cssText = 'position:fixed;left:-99999px;top:0'
  holder.appendChild(table)
  document.body.appendChild(holder)
  try {
    // Loaded here, not at the top: almost nobody presses Copy Picture, and the
    // browser caches it after the first use. Measured at 12 kB (4.7 kB gzipped)
    // off the main bundle - the audit's "~40%" was wrong; exceljs is the big one
    // and it was already split.
    const { toBlob } = await import('html-to-image')
    const png = await toBlob(table, { pixelRatio: 2, backgroundColor: '#ffffff' })
    if (!png) throw new Error("The browser couldn't draw the roster.")
    return png
  } finally {
    holder.remove()
  }
}

// Coaches as name chips, interns then part-timers; the one being highlighted is amber.
function CoachPicker({ coaches, highlight, pick }) {
  const groups = [['Interns', 'intern'], ['Part-timers', 'part-timer']]
  return (
    <div className="max-h-96 space-y-3 overflow-y-auto p-2">
      {groups.map(([title, type]) => {
        const list = coaches.filter((c) => c.employment_type === type)
        return list.length ? (
          <div key={type}>
            <p className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">{title}</p>
            <div className="grid grid-cols-2 gap-1">
              {list.map((c) => {
                const on = String(c.id) === String(highlight)
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => pick(String(c.id))}
                    className={`flex items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${on ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-300' : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'}`}
                  >
                    <span aria-hidden="true" className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-bold ${on ? 'bg-amber-400 text-amber-950' : 'bg-blue-100 text-blue-700'}`}>
                      {(c.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
                    </span>
                    <span className="truncate">{c.name || 'Unnamed coach'}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null
      })}
    </div>
  )
}

// Pick any day; the week it falls in is added (or opened, if it's already there). Starts on the week after the last one.
export function NewWeekPanel({ weeks, createWeek, busy, close }) {
  const [day, setDay] = useState(() => addDays(weeks.at(-1).id, 7))
  const id = day ? mondayOf(day) : null
  const exists = weeks.some((w) => w.id === id)
  return (
    <div className="space-y-2 p-2">
      <label className="block text-xs font-semibold text-slate-600">
        Any day in the week
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-blue-600 focus:outline-none" />
      </label>
      <p className="text-xs text-slate-500">{id ? `Week of ${weekShell(id).label}${exists ? ' (already added)' : ''}` : 'Pick a date.'}</p>
      <ActionButton
        action={async () => (await createWeek(id)) && close()}
        label={exists ? 'Open week' : 'Add week'}
        working="Adding…"
        done="Added"
        failed="Couldn't add"
        disabled={!id || !!busy}
        size="w-full justify-center rounded-lg px-3 py-2 text-sm"
        className="rt-raised bg-blue-600 text-white hover:bg-blue-700"
      />
    </div>
  )
}

// A button that shows its own result: `working` while the action runs, then green "✓ done" or red "failed"
// for a moment. The action resolves false for a failure and null when the admin cancelled (no message).
const BTN = 'inline-flex cursor-pointer items-center font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-wait disabled:opacity-50'
// `ask`: an optional question answered before anything starts, so the button only says "Deleting…" once the answer
// is yes. False stops here; any other answer is passed on to `action`.
export function ActionButton({ action, ask, label, working, done, failed = 'Failed', className, disabled, size = 'rounded-lg px-3 py-1.5 text-sm' }) {
  const [state, setState] = useState('idle')
  const click = async () => {
    const answer = ask ? await ask() : undefined
    if (answer === false) return
    setState('working')
    let result
    try {
      result = await action(answer)
    } catch {
      result = false
    }
    if (result === null) return setState('idle')
    setState(result === false ? 'failed' : 'done')
    setTimeout(() => setState('idle'), 2500)
  }
  const tone = { done: 'bg-emerald-600 text-white ring-1 ring-emerald-600', failed: 'bg-red-600 text-white ring-1 ring-red-600' }[state]
  return (
    <button type="button" onClick={click} disabled={disabled || state === 'working'} aria-live="polite" className={`${BTN} ${size} ${tone ?? className}`}>
      {/* the label itself is never wrapped, so a button at rest looks as it always did */}
      {{ idle: label, working, done: <span className="rt-fade inline-flex items-center gap-1.5"><Tick /> {done}</span>, failed: <span className="rt-fade">{failed}</span> }[state]}
    </button>
  )
}

// What the week's buttons do and ask first. Shared by the header below and the phone view.
export function useWeekActions() {
  const { week, coaches, coachById, rules, planError, sent, markSent } = useRoster()
  const everyone = Object.values(coachById)
  // ClipboardItem takes the promise so the copy still counts as part of the click
  const copyPicture = () => navigator.clipboard.write([new ClipboardItem({ 'image/png': rosterPicture(week, coaches, everyone) })])
  const confirm = useConfirm()
  const [sendError, setSendError] = useState('')
  const staffing = staffWarnings(week, everyone, rules)
  const askSend = () => {
    setSendError('')
    const changed = sent ? changedSinceSent(week, sent, coaches) : []
    return confirm({
      title: `Send ${week.label} to the coaches?`,
      icon: <Send className="h-5 w-5" />,
      body: (
        <>
          <p>The roster goes to the Telegram group as a picture. {sent ? `This week was sent on ${sentWhen(sent.at)}.` : 'Pick update if you already sent this week, so coaches know to use the new one.'}</p>
          {sent && <p className="mt-2">{changed.length ? `It has changed since for ${nameList(changed)}. Send it as an update, so coaches know to use the new one.` : 'Nothing has changed for the coaches since.'}</p>}
          {planError && <p className="mt-2 font-semibold text-red-700">The lesson plan couldn&rsquo;t be read, so lesson times and student numbers will be missing.</p>}
          {staffing.length > 0 && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900">
              <p id="send-check" className="px-3 pt-2 font-semibold">Check before sending ({staffing.length})</p>
              <ul tabIndex={0} aria-labelledby="send-check" className="max-h-40 list-disc space-y-1 overflow-y-auto rounded-b-lg py-2 pr-3 pl-7 focus-visible:outline-2 focus-visible:outline-blue-600">{staffing.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          )}
        </>
      ),
      confirmLabel: 'Send roster',
      altLabel: 'Send as update',
    })
  }
  const send = async (answer) => {
    try {
      const noted = await sendRoster(await rosterPicture(week, coaches, everyone), week, answer === 'alt')
      if (noted) markSent(week.id, noted)
      else setSendError("The roster was sent, but the site couldn't note it, so this week won't show as sent.")
    } catch (e) {
      setSendError(e.message || "Couldn't send the roster.")
      return false
    }
  }
  const unread = unreadWithCoaches(week)
  const askGenerate = () =>
    !hasCoaches(week)
      ? 'alt'
      : confirm({
          title: 'This week already has coaches',
          body: (
            <>
              <p>Start fresh takes them off and fills the week again, including anyone you placed by hand. Days off, No Lesson, Shadows and OTHERS stay. Fill gaps only keeps everyone where they are. Undo puts the week back.</p>
              {unread.length > 0 && (
                <p className="mt-2 font-semibold text-red-700">
                  {unread.length > 3 ? `${unread.length} preschools` : unread.join(', ')} will keep {unread.length === 1 ? 'its' : 'their'} coaches, because the lesson plan doesn&rsquo;t say how many students they have.
                </p>
              )}
            </>
          ),
          confirmLabel: 'Start fresh',
          altLabel: 'Fill gaps only',
        })
  const askClear = () =>
    confirm({
      title: `Clear all coaches in ${week.label}?`,
      body: 'Every coach is taken off every school and programme this week. Days off and availability stay. Undo brings them back.',
      confirmLabel: 'Clear coaches',
    })
  const askCopy = (from) =>
    confirm({
      title: `Copy coaches from ${from.label}?`,
      body: `Every coach in ${week.label} is replaced by where they were in ${from.label}. Anyone OFF, on leave or X this week is left out, and so is anyone whose half day misses the lesson. Undo puts this week back.`,
      confirmLabel: 'Copy coaches',
    })
  const askDelete = () =>
    confirm({
      title: `Delete the week ${week.label}?`,
      body: 'The whole week and its coaches are removed. You can bring it back from "Restore a deleted week".',
      confirmLabel: 'Delete week',
    })

  const quota = [...quotaWarnings(week, coaches), ...leadWarnings(week, Object.values(coachById)), ...ruleWarnings(week, coaches, rules)]
  const badTimes = week.days.flatMap((d) =>
    d.blocks.filter((b) => b.kind === 'lesson' && b.slots.some((s) => !isValidSlotTime(s.time))).map((b) => `${d.label} ${d.date}: ${b.name} has a time in an unexpected format on the lesson plan sheet.`),
  )
  const alerts = [...staffing, ...halfDayWarnings(week, Object.values(coachById)), ...badTimes, ...quota]

  return {
    copyPicture, send, sendError, clearSendError: () => setSendError(''), askSend, askGenerate, askClear, askCopy, askDelete, alerts,
    savePicture: async () => saveFile(await rosterPicture(week, coaches, everyone), `roster-${week.id}.png`),
    exportExcel: () => downloadXlsx(week, coaches, everyone),
  }
}

// What the lesson plan sheet couldn't tell us.
export function PlanProblems() {
  const { planError, unmatchedSchools } = useRoster()
  return (
    <>
      {planError && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-800 print:hidden">Lesson plan unavailable: {planError}</p>
      )}
      {unmatchedSchools.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900 print:hidden">Not found on the lesson plan: {unmatchedSchools.join(', ')}</p>
      )}
    </>
  )
}

// After Auto-Generate: what it changed.
export function ChangesSummary() {
  const { changes, clearChanges, coachById } = useRoster()
  if (!changes) return null
  return (
    <div className="rt-pop flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-sm text-slate-700 print:hidden">
      <span className="h-3 w-3 rounded-full ring-2 ring-emerald-400 ring-offset-1" aria-hidden="true" />
      <span>
        {changes.added.length + changes.newLeads.length + changes.removed.length === 0 ? (
          'Auto-Generate found nothing to change.'
        ) : (
          <>
            Auto-Generate added <b>{changes.added.length}</b> coach{changes.added.length === 1 ? '' : 'es'}
            {changes.newLeads.length > 0 && (
              <>
                {' '}and set <b>{changes.newLeads.length}</b> Lead{changes.newLeads.length === 1 ? '' : 's'}
              </>
            )}
            {' '}(green ring)
            {changes.removed.length > 0 &&
              `. Took off ${changes.removed.length} who were unavailable or double-booked: ${[
                ...new Set(changes.removed.map((k) => coachById[k.split(':').at(-1)]?.name ?? '?')),
              ].join(', ')}`}
            .
          </>
        )}
      </span>
      <button type="button" onClick={clearChanges} className="ml-auto text-xs font-semibold text-slate-500 hover:text-slate-800">
        Clear highlights
      </button>
    </div>
  )
}

// Where a coach is on each day of the week, on one line.
export const coachWeek = (week, coach) =>
  week.days
    .map((d) => {
      const s = coachDay(week, d.key, coach)
      return `${d.label} ${s.where ?? { off: leaveTag(s), unavailable: 'X', free: 'not placed' }[s.status]}${s.half ? ` ${HALVES[s.half].label} (${leaveTag(s)})` : ''}`
    })
    .join(' \u00b7 ')

export default function HeaderControls() {
  const { week, weeks, weekId, setWeekId, coaches, coachById, busy, autoGenerate, copyWeek, clearCoaches, createWeek, deleteWeek, restoreWeek, deletedWeeks, saving, highlight, setHighlight, dirty, conflict, checking, canUndo, canRedo, undo, redo } =
    useRoster()

  // Ctrl+Z / Ctrl+Y (and Ctrl+Shift+Z); typing boxes keep their own undo.
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) undo()
      else if (k === 'y' || (k === 'z' && e.shiftKey)) redo()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const [showWarnings, setShowWarnings] = useState(false)
  const { copyPicture, exportExcel, send, sendError, clearSendError, askSend, askGenerate, askClear, askCopy, askDelete, alerts } = useWeekActions()
  const at = weeks.findIndex((w) => w.id === weekId)

  return (
    <header className="space-y-3">
      <PlanProblems />
      <div className="relative rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 print:border-0 print:p-0 print:shadow-none">
        <div className="relative flex flex-wrap items-center gap-2.5">
          <h1 className="mr-auto flex items-center gap-2.5 text-base font-bold tracking-tight text-slate-900">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600 print:hidden">
              <CalendarClock className="h-4.5 w-4.5" />
            </span>
            Weekly Roster
          </h1>
          <SaveStatus />
          <SentStatus />
          <div inert={!!checking} className="contents">
          <PopMenu trigger={<><Download /> Export</>} className={KEY}>
            <ActionButton action={copyPicture} label="Copy Picture" working="Copying…" done="Copied" failed="Couldn't copy" size="rounded-xl px-3 py-2 text-left text-sm" className="text-slate-700 hover:bg-blue-50 hover:text-blue-700" />
            <ActionButton action={exportExcel} label="Export to Excel" working="Exporting…" done="Exported" failed="Couldn't export" size="rounded-xl px-3 py-2 text-left text-sm" className="text-slate-700 hover:bg-blue-50 hover:text-blue-700" />
          </PopMenu>
          </div>
          <ActionButton action={send} ask={askSend} label={<span className="inline-flex items-center gap-2"><Send /> Send to coaches</span>} working="Sending…" done="Sent" failed="Not sent" disabled={dirty || !!busy || conflict || !!checking} size="h-9 rounded-lg px-3 text-xs print:hidden" className="rt-key text-slate-700" />
        </div>
        {sendError && (
          <p role="alert" className="mt-3 flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 print:hidden">
            <span className="min-w-0 break-words">Telegram: {sendError}</span>
            <button type="button" onClick={clearSendError} aria-label="Dismiss" className="shrink-0"><Close className="h-4 w-4" /></button>
          </p>
        )}

        <div className="relative mt-4 flex flex-wrap items-center gap-2">
          <div className="flex h-9 items-center divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm">
            <button type="button" onClick={() => setWeekId(weeks[at - 1].id)} disabled={at <= 0} aria-label="Previous week" className={`${STEP} rounded-l-lg print:hidden`}>
              <ChevronDown className="h-4 w-4 rotate-90" />
            </button>
            <span className="relative inline-flex h-full items-center">
              <select value={weekId} onChange={(e) => setWeekId(e.target.value)} aria-label="Week" className="h-full cursor-pointer appearance-none pl-4 pr-9 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600">
                {weeks.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-slate-400" />
            </span>
            <button type="button" onClick={() => setWeekId(weeks[at + 1].id)} disabled={at >= weeks.length - 1} aria-label="Next week" className={`${STEP} rounded-r-lg print:hidden`}>
              <ChevronDown className="h-4 w-4 -rotate-90" />
            </button>
          </div>

          <div inert={!!checking} className="contents print:hidden">
            <PopMenu
              trigger={<><Plus className="h-3.5 w-3.5" /> New Week</>}
              align="left-0"
              width="w-64"
              className="rt-raised inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              {(close) => <NewWeekPanel weeks={weeks} createWeek={createWeek} busy={busy} close={close} />}
            </PopMenu>
            {/* not while a save runs: that save could put the week straight back */}
            <span title={weeks.length === 1 ? "The only week can't be deleted." : 'Delete this week and its coaches.'}>
              <ActionButton action={deleteWeek} ask={askDelete} label={<span className="inline-flex items-center gap-1.5"><Trash /> Delete Week</span>} working="Deleting…" done="Deleted" failed="Couldn't delete" disabled={!!busy || weeks.length === 1 || saving === 'saving'} size="h-9 rounded-lg px-3 text-xs print:hidden" className="text-slate-500 hover:bg-red-50 hover:text-red-700" />
            </span>
          </div>

          {deletedWeeks.length > 0 && (
            <KeySelect icon={<Undo className="h-3.5 w-3.5" />} value="" onChange={(e) => e.target.value && restoreWeek(e.target.value)} disabled={!!busy || !!checking} aria-label="Restore a deleted week" className="print:hidden">
              <option value="">Restore a deleted week…</option>
              {deletedWeeks.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </KeySelect>
          )}

          <span className="ml-auto print:hidden">
            {alerts.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowWarnings((s) => !s)}
                aria-expanded={showWarnings}
                aria-controls="roster-warnings"
                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100"
              >
                <Alert className="h-4 w-4 text-amber-600" /> <span><Count value={alerts.length} /> warning{alerts.length === 1 ? '' : 's'}</span>
                <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${showWarnings ? 'rotate-180' : ''}`} />
              </button>
            ) : (
              <span className="inline-flex h-9 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700">
                <CheckCircle className="h-4 w-4 text-emerald-600" /> No warnings
              </span>
            )}
          </span>
        </div>

        <div inert={!!checking} className="relative mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 print:hidden">
          <ActionButton action={autoGenerate} ask={askGenerate} label={<span className="inline-flex items-center gap-1.5"><Sparkle /> Auto-Generate Draft</span>} working="Generating…" done="Generated" failed="Couldn't generate" disabled={!!busy} size="h-9 rounded-lg px-3 text-xs" className="rt-raised bg-blue-600 text-white hover:bg-blue-700" />
          <span className="inline-flex items-center gap-1">
            <PopMenu
              trigger={<><Search /> {coachById[highlight]?.name ?? 'Find coaches'}</>}
              align="left-0"
              width="w-80"
              className={`${KEY} ${highlight ? 'ring-2 ring-amber-300' : ''}`}
            >
              {(close) => <CoachPicker coaches={coaches} highlight={highlight} pick={(id) => { setHighlight(id); close() }} />}
            </PopMenu>
            {highlight && (
              <button type="button" onClick={() => setHighlight('')} aria-label="Show all coaches" title="Show all coaches" className={`${KEY} w-9 justify-center px-0`}>
                <Close className="h-4 w-4" />
              </button>
            )}
          </span>
          {/* only weeks already loaded: older ones are stubs until opened */}
          <KeySelect
            icon={<Calendar className="h-3.5 w-3.5" />}
            value=""
            onChange={async (e) => {
              const from = weeks.find((w) => w.id === e.target.value)
              if (from && (await askCopy(from))) copyWeek(from.id)
            }}
            disabled={!!busy}
            aria-label="Copy coaches from another week"
            title="Use another week's coaches as a preset for this one"
          >
            <option value="">Copy from a week…</option>
            {weeks.filter((w) => w.id !== weekId && w.days).toReversed().map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </KeySelect>
          <ActionButton action={clearCoaches} ask={askClear} label={<span className="inline-flex items-center gap-1.5"><Eraser /> Clear coaches</span>} working="Clearing…" done="Cleared" disabled={!!busy} size="h-9 rounded-lg px-3 text-xs" className="rt-key text-slate-700 hover:text-red-700" />
          <span className="inline-flex items-center gap-1">
            <button type="button" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" className={`${KEY} w-9 justify-center px-0`}>
              <Undo />
            </button>
            <button type="button" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Y)" className={`${KEY} w-9 justify-center px-0`}>
              <Undo className="h-4 w-4 -scale-x-100" />
            </button>
          </span>
        </div>

        {highlight && coachById[highlight] && (
          <p className="rt-fade relative mt-4 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden">
            <b>{coachById[highlight].name}:</b>{' '}
            {coachWeek(week, coachById[highlight])}
          </p>
        )}
      </div>

      <ChangesSummary />

      <Fold id="roster-warnings" open={showWarnings && alerts.length > 0} className="-mt-3">
        <ul className="mt-3 print:hidden list-disc space-y-0.5 rounded-xl border border-amber-200 bg-amber-50 py-2.5 pr-4 pl-9 text-sm text-amber-900">
          {alerts.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </Fold>
    </header>
  )
}
