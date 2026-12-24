import { useLayoutEffect, useRef, useState } from 'react'
import { Calendar, ClipboardCheck, MapPin, Message, Rules, Users } from './coachIcons.jsx'

// The site's top bar, in the style of the feedback site's admin dashboard: the logo and name, centred, with the
// links to the other two sites in a sticky frosted header, then the section tabs with a blue pill that slides to the current one.
const TABS = [
  ['roster', 'Weekly Roster', Calendar],
  ['profiles', 'Coach Profiles', Users],
  ['venues', 'Venues', MapPin],
  ['rules', 'Rules', Rules],
]
// Feedback lands on the coach form, which is the thing you go there to fill in. That page's own header has an
// Admin link if the dashboard is what you wanted.
const SITES = [
  ['Attendance', 'https://robothink-attendance.vercel.app/admin', ClipboardCheck],
  ['Feedback', 'https://robothink-student-feedback.vercel.app', Message],
]
const WIDTH = 'mx-auto max-w-[1700px] px-4'

export default function TopNav({ tab, setTab }) {
  const nav = useRef(null)
  const [pill, setPill] = useState(null)

  // Measured from offsetLeft rather than getBoundingClientRect, which would include the tab's hover transform.
  // Re-measured whenever the row changes size; it slides only when the tab changes.
  useLayoutEffect(() => {
    const row = nav.current
    const measure = (slide) => {
      const on = row.querySelector('[aria-current="page"]')
      const left = on.offsetLeft, width = on.offsetWidth
      setPill((p) => (p && p.left === left && p.width === width ? p : { left, width, slide }))
    }
    measure(true)
    const ro = new ResizeObserver(() => measure(false))
    ro.observe(row)
    // the tabs change width by themselves when the font arrives
    for (const t of row.querySelectorAll('button')) ro.observe(t)
    return () => ro.disconnect()
  }, [tab])

  return (
    <>
      <header className="rt-header print:hidden">
        <div className={`${WIDTH} grid grid-cols-[1fr_auto_1fr] items-center gap-2.5 py-2`}>
          {/* the middle of three columns, so it stays centred whatever the links on the right take up */}
          <div className="col-start-2 flex cursor-default items-center gap-2.5 select-none">
            <img src="/robothink-logo.png" alt="RoboThink" className="h-8 w-auto shrink-0 sm:h-9" />
            <span className="whitespace-nowrap text-sm font-extrabold tracking-tight text-black sm:text-base">Roster Admin</span>
          </div>
          <div className="flex items-center gap-2 justify-self-end sm:gap-2.5">
            {SITES.map(([label, url, Icon]) => (
              <a key={url} href={url} aria-label={label} title={label} className="rt-key flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600">
                <Icon className="h-3.5 w-3.5" />
                {/* icon only on a phone, where the words would push the name off centre */}
                <span className="hidden sm:inline">{label}</span>
              </a>
            ))}
          </div>
        </div>
      </header>

      <div className="border-b border-slate-200 bg-white print:hidden">
        <div className={WIDTH}>
          <nav ref={nav} aria-label="Sections" className="relative flex justify-center gap-1 py-1.5">
            {pill && <span aria-hidden="true" className="rt-tab-pill" style={{ left: pill.left, width: pill.width, transition: pill.slide ? undefined : 'none' }} />}
            {TABS.map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                aria-current={tab === key ? 'page' : undefined}
                onClick={() => setTab(key)}
                className={`rt-tab flex flex-1 cursor-pointer flex-col items-center gap-1 whitespace-nowrap px-1 py-2 text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-blue-600 sm:min-w-28 sm:flex-none sm:text-xs ${tab === key ? 'text-white' : 'text-slate-500 hover:text-slate-900'}`}
              >
                <Icon key={tab === key ? 'on' : 'off'} className={`h-4.5 w-4.5 shrink-0 ${tab === key ? 'rt-flip' : ''}`} />
                {label}
              </button>
            ))}
          </nav>
        </div>
      </div>
    </>
  )
}
