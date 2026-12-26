import { useEffect, useRef } from 'react'
import { Trash } from './coachIcons.jsx'
import { trapTab } from '../lib/focusTrap.js'
import { Leaving } from './Motion.jsx'

const BTN = 'rounded-lg px-4 py-2 text-sm max-md:min-h-12 max-md:text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600'

// "Are you sure?" in the site's own style, instead of the browser's grey pop-up. Escape, Cancel or the backdrop
// close it; focus starts on Cancel so Enter never removes anything by accident. `altLabel` adds a second, milder answer.
// With an `icon` it is blue instead of red: a question, not a warning.
export default function ConfirmDialog({ title, children, confirmLabel = 'Remove', onConfirm, altLabel, onAlt, onClose, icon }) {
  const cancel = useRef(null)
  const box = useRef(null)
  const opener = useRef(document.activeElement)
  useEffect(() => {
    cancel.current?.focus({ preventScroll: true }) // on a short screen, open at the title
    const back = opener.current
    return () => back?.focus?.()
  }, [])

  return (
    <Leaving className="rt-fade fixed inset-0 z-50 grid place-items-center bg-slate-900/60 backdrop-blur-[2px] p-4" onMouseDown={onClose}>
      <div
        ref={box}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return e.stopPropagation(), onClose()
          trapTab(e, box.current)
        }}
        className="rt-pop max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-xl bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${icon ? 'bg-blue-50 text-blue-600' : 'bg-red-50 text-red-600'}`}>
            {icon ?? <Trash className="h-5 w-5" />}
          </span>
          <div className="min-w-0">
            <h2 id="confirm-title" className="text-base font-bold text-slate-900">{title}</h2>
            <div id="confirm-body" className="mt-1 text-sm text-slate-600">{children}</div>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2 max-md:flex-col-reverse">
          <button ref={cancel} type="button" onClick={onClose} className={`${BTN} text-slate-600 hover:bg-slate-100`}>Cancel</button>
          {altLabel && (
            <button
              type="button"
              onClick={() => {
                onAlt()
                onClose()
              }}
              className={`${BTN} rt-key cursor-pointer text-slate-700`}
            >
              {altLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onConfirm()
              onClose()
            }}
            className={`${BTN} rt-raised cursor-pointer text-white ${icon ? 'bg-blue-600 hover:bg-blue-700' : 'bg-red-600 hover:bg-red-700'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Leaving>
  )
}
