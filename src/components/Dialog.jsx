import { useEffect, useRef } from 'react'
import { Close, Pencil } from './coachIcons.jsx'
import { trapTab } from '../lib/focusTrap.js'
import { Leaving } from './Motion.jsx'
export const FIELD = 'w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-200'
const BTN = 'rounded-lg px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600'

// Opens at the top of the screen, not the middle: these are reached from a card that may be far down the
// page, and centring put the fields lower still. The backdrop scrolls, so a window taller than the screen is
// still reachable.
// The edit window both profile pages use: Escape or the backdrop closes it, Tab stays inside, focus returns to
// whatever opened it. `onSave` runs on Save (or Enter); the page saves to the database by itself.
export default function Dialog({ title, onSave, onClose, children }) {
  const dialogRef = useRef(null)
  const opener = useRef(document.activeElement)

  useEffect(() => {
    dialogRef.current.querySelector('input, select')?.focus()
    const back = opener.current
    return () => back?.focus?.()
  }, [])

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
    trapTab(e, dialogRef.current)
  }

  return (
    <Leaving className="rt-fade fixed inset-0 z-50 grid items-start justify-items-center overflow-y-auto bg-slate-900/60 backdrop-blur-[2px] p-4" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        className="rt-pop flex max-h-[90vh] w-full max-w-md flex-col overflow-y-auto rounded-xl bg-white shadow-2xl"
      >
        <header className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-blue-600">
            <Pencil className="h-4 w-4" />
          </span>
          <h2 id="dialog-title" className="flex-1 text-sm font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600">
            <Close className="h-5 w-5" />
          </button>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onSave()
          }}
        >
          <div className="space-y-4 px-5 py-5">{children}</div>
          <footer className="flex items-center justify-between border-t border-slate-200 px-5 py-4">
            <button type="submit" className={`${BTN} rt-raised cursor-pointer bg-blue-600 text-white hover:bg-blue-700`}>Save</button>
            <button type="button" onClick={onClose} className={`${BTN} text-slate-600 hover:bg-slate-100`}>Cancel</button>
          </footer>
        </form>
      </div>
    </Leaving>
  )
}
