import { useLayoutEffect, useRef, useState } from 'react'
import { Calendar, ClipboardCheck, MapPin, Message, Rules, Users } from './coachIcons.jsx'

// The site's top bar, in the style of the feedback site's admin dashboard. One sticky frosted row: the logo and
// name on the left, the section tabs in the middle with a blue pill that slides to the current one, and the
// links to the other two sites on the right. A phone gets PhoneNav instead.
const TABS = [
  ['roster', 'Weekly Roster', Calendar],
  ['profiles', 'Coach Profiles', Users],
  ['venues', 'Venues', MapPin],
  ['rules', 'Rules', Rules],
]
// Feedback lands on the coach form, which is the thing you go there to fill in. That page's own header has an
// Admin link if the dashboard is what you wanted.
export const SITES = [
  ['Attendance', 'https://robothink-attendance.vercel.app/admin', ClipboardCheck],
  ['Feedback', 'https://robothink-student-feedback.vercel.app', Message],
]

// On a phone: the sections along the bottom, where a thumb reaches. The roster brings its own top bar (week, days, Send),
// so the logo row is for the other pages.
const SHORT = { roster: 'Roster', profiles: 'Coaches', venues: 'Venues', rules: 'Rules' }
export function PhoneNav({ tab, setTab }) {
  const go = (key) => {
    setTab(key)
    window.scrollTo(0, 0)
  }
  return (
    <>
      {tab !== 'roster' && (
        <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-2">
          <div className="flex items-center gap-2.5">
            <img src="/robothink-logo.png" alt="RoboThink" className="h-6.5 w-auto shrink-0" />
            <span className="text-base font-extrabold tracking-tight whitespace-nowrap text-black">Roster Admin</span>
          </div>
          <div className="flex gap-2">
            {SITES.map(([label, url, Icon]) => (
              <a key={url} href={url} aria-label={label} title={label} className="rt-key grid h-11 w-11 place-items-center rounded-lg text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600"><Icon className="h-4.5 w-4.5" /></a>
            ))}
          </div>
        </header>
      )}
      <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-1.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] print:hidden">
        <div className="relative grid grid-cols-4">
          {/* the computer tabs' pill; four equal places, so it needs no measuring */}
          <span aria-hidden="true" className="rt-tab-pill" style={{ top: 0, bottom: 0, width: '25%', translate: `${TABS.findIndex(([key]) => key === tab) * 100}%` }} />
          {TABS.map(([key, , Icon]) => (
            <button key={key} type="button" aria-current={tab === key ? 'page' : undefined} onClick={() => go(key)} className={`relative flex h-13 flex-col items-center justify-center gap-1 rounded-[10px] text-xs font-semibold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 motion-reduce:transition-none ${tab === key ? 'text-white' : 'text-slate-500'}`}>
              <Icon key={tab === key ? 'on' : 'off'} className={`h-5.5 w-5.5 ${tab === key ? 'rt-flip' : ''}`} />
              {SHORT[key]}
            </button>
          ))}
        </div>
      </nav>
    </>
  )
}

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
    <header className="rt-header border-b border-slate-200 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 px-4 md:grid md:grid-cols-[1fr_auto_1fr]">
        <div className="flex w-max cursor-default items-center gap-2.5 select-none">
          <img src="/robothink-logo.png" alt="RoboThink" className="h-8 w-auto shrink-0 sm:h-9" />
          <span className="whitespace-nowrap text-sm font-extrabold tracking-tight text-black sm:text-base">Roster Admin</span>
        </div>

        <nav ref={nav} aria-label="Sections" className="relative flex justify-center gap-1 py-1.5">
          {pill && <span aria-hidden="true" className="rt-tab-pill" style={{ translate: `${pill.left}px`, width: pill.width, transition: pill.slide ? undefined : 'none' }} />}
          {TABS.map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => setTab(key)}
              className={`rt-tab flex flex-1 cursor-pointer flex-col items-center gap-1 whitespace-nowrap px-1 py-2 text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-blue-600 sm:min-w-24 sm:flex-none sm:text-xs lg:min-w-28 ${tab === key ? 'text-white' : 'text-slate-500 hover:text-slate-900'}`}
            >
              <Icon key={tab === key ? 'on' : 'off'} className={`h-4.5 w-4.5 shrink-0 ${tab === key ? 'rt-flip' : ''}`} />
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 justify-self-end sm:gap-2.5">
          {SITES.map(([label, url, Icon]) => (
            <a key={url} href={url} aria-label={label} title={label} className="rt-key flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600">
              <Icon className="h-3.5 w-3.5" />
              {/* icon only where the words would not fit: a phone, and a narrow window with everything in one row */}
              <span className="hidden sm:inline md:hidden lg:inline">{label}</span>
            </a>
          ))}
        </div>
      </div>
    </header>
  )
}
