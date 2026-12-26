import { useRoster } from '../context/RosterContext.jsx'
import { Tick } from './coachIcons.jsx'

// Save state next to each page title: changes save themselves, so this only reports how that went.
export default function SaveStatus() {
  const { busy, dirty, saving, notice, noticeError, conflict, checking, loadLatest } = useRoster()
  const failed = saving && !['saving', 'saved'].includes(saving)
  if (conflict && !busy)
    return (
      <span role="alert" className="inline-flex flex-wrap items-center gap-2 text-xs font-medium text-red-600">
        Someone else changed this week at the same time, so your last change isn&rsquo;t saved.
        <button type="button" onClick={loadLatest} className="rounded-lg border border-red-200 bg-white px-2 py-1 font-semibold text-red-700 hover:bg-red-50">
          Load latest
        </button>
      </span>
    )
  if (failed || noticeError) return <span role="alert" className="text-xs font-medium text-red-600">{failed ? saving : notice}</span>
  if (busy) return <span className="text-xs text-slate-500" aria-live="polite">{busy}…</span>
  if (saving === 'saving' || dirty) return <span className="text-xs text-slate-500" aria-live="polite">Saving…</span>
  if (checking === 'late') return <span role="status" className="text-xs font-medium text-amber-800">Couldn&rsquo;t check for changes, so this may be out of date and can&rsquo;t be edited yet. Trying again…</span>
  if (checking) return <span role="status" className="text-xs text-slate-500">Checking for changes…</span>
  if (saving === 'saved') return <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700" aria-live="polite"><Tick /> All changes saved</span>
  return notice ? <span className="text-xs text-slate-500">{notice}</span> : null
}
