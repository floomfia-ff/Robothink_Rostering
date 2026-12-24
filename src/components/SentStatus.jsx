import { useRoster } from '../context/RosterContext.jsx'
import { changedSinceSent, singaporeToday } from '../lib/roster.js'

// "Thu 24 Dec, 3:10 pm", in Singapore time wherever the admin is.
export const sentWhen = (at) => {
  const part = (o) => new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Singapore', ...o })
  return `${part({ weekday: 'short' })} ${part({ day: 'numeric', month: 'short' })}, ${part({ hour: 'numeric', minute: '2-digit', hour12: true })}`
}

export const nameList = (names) => (names.length > 5 ? `${names.length} coaches` : names.join(', '))

// Whether the coaches have this week, and whether it is still what they were sent.
export default function SentStatus({ className = '' }) {
  const { week, sent, coaches } = useRoster()
  // Weeks sent before this was kept have no note, so only a week still to come can be called unsent.
  if (!sent) return week.id > singaporeToday() ? <span className={`text-xs font-medium text-slate-500 print:hidden ${className}`}>Not sent yet</span> : null
  const changed = changedSinceSent(week, sent, coaches)
  return changed.length ? (
    <span title={`Changed for ${changed.join(', ')}`} className={`text-xs font-semibold text-amber-800 print:hidden ${className}`}>Changed since sent {sentWhen(sent.at)}</span>
  ) : (
    <span className={`text-xs font-medium text-emerald-700 print:hidden ${className}`}>Sent {sentWhen(sent.at)}</span>
  )
}
