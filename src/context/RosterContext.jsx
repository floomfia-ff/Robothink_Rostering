import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import * as api from '../lib/api.js'
import { listen } from '../lib/live.js'
import * as R from '../lib/roster.js'
import { currentMonday } from '../../supabase/functions/roster/logic.js'

const RosterContext = createContext(null)
export const useRoster = () => useContext(RosterContext)

// The week to open when none is chosen: this week's, else the last one.
const startWeek = (weeks) => (weeks.find((w) => w.id === currentMonday(new Date())) ?? weeks.at(-1)).id

export function RosterProvider({ children }) {
  const [roster, setRoster] = useState(null) // { coaches, schools, bases, weeks, planError, unmatchedSchools }
  const [weekId, setWeekId] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const [busy, setBusy] = useState('') // 'Generating' | 'Creating' while a server call runs
  const [saving, setSaving] = useState('') // '' | 'saving' | 'saved' | an error message
  const [retry, setRetry] = useState(0)
  const [conflict, setConflict] = useState(false) // the server refused a save: someone else saved that week first
  const [reloading, setReloading] = useState(false) // "Load latest" is running
  const [stale, setStale] = useState(false) // someone else saved something; read the roster again at a calm moment
  const [checking, setChecking] = useState('') // on screen is the copy kept from last time, to look at only: 'checking' it with the server, 'late' = no answer yet
  const [loadError, setLoadError] = useState('')
  const [swapTarget, setSwapTarget] = useState(null) // { dayKey, blockId, index? } — no index = add mode
  const [highlight, setHighlight] = useState('') // coach id picked in "Find coach"
  const [dragging, setDragging] = useState(null) // { dayKey, coachId, swapWith? } while a chip is dragged; swapWith = coach under the cursor
  const [changes, setChanges] = useState(null) // last Auto-Generate: { weekId, added, removed, newLeads, keys }
  // Undo / redo: earlier and undone versions of `roster.weeks`. Edits copy the week, so old versions stay intact.
  const [history, setHistory] = useState({ past: [], future: [] })
  useEffect(() => setHistory({ past: [], future: [] }), [weekId]) // switching, creating or deleting a week starts fresh

  const load = () => {
    setLoadError('')
    const open = (r) => {
      setRoster(r)
      setWeekId(startWeek(r.weeks))
    }
    const kept = api.keptRoster()
    if (kept) {
      api.adoptRoster(kept)
      open(kept)
      setChecking('checking')
      return setStale(true) // the live updates below read the real one
    }
    api
      .loadRoster()
      .then(open)
      .catch((e) => setLoadError(e.message || 'Unknown error'))
  }
  useEffect(load, [])
  // Without the lesson plan it isn't worth keeping, and an older copy would open without what was saved since.
  useEffect(() => {
    if (!roster || dirty) return
    if (roster.planError) api.forgetRoster()
    else api.keepRoster(roster)
  }, [roster, dirty])

  // Browser asks "Leave site?" when closing or refreshing with unsaved changes.
  useEffect(() => {
    if (!dirty) return
    const warn = (e) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Changes save themselves a second after the last edit. Edits made while a save runs go out with the next
  // one (only what differs from the server is sent); a failed save keeps the changes and retries in 10 seconds.
  const latest = useRef(roster)
  latest.current = roster
  useEffect(() => {
    if (!dirty || !roster) return
    const timer = setTimeout(async () => {
      const snapshot = roster
      setSaving('saving')
      try {
        // dropped when the roster changed while it waited its turn: a newer edit has its own save
        if (!(await api.saveDraft(snapshot, () => latest.current === snapshot))) return
        if (latest.current === snapshot) setDirty(false)
        setSaving('saved')
        setConflict(false)
      } catch (e) {
        if (e.status === 409) {
          // Trying again can't help; "Load latest" is the way out. If the roster changed since, a newer save is on
          // its way and will get the same answer.
          if (latest.current === snapshot) setConflict(true)
          return
        }
        setSaving(`Couldn't save: ${e.message || 'unknown error'}. Your changes are kept and will be retried.`)
        setTimeout(() => setRetry((n) => n + 1), 10000)
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [roster, dirty, retry])

  // Live updates. A message, a connection that came back, or a tab shown again after a minute marks this page stale.
  useEffect(() => {
    let hiddenAt = 0
    const seen = () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt >= 60000) setStale(true)
    }
    document.addEventListener('visibilitychange', seen)
    const stop = listen(() => setStale(true))
    return () => {
      document.removeEventListener('visibilitychange', seen)
      stop()
    }
  }, [])

  // Puts a freshly read roster on screen. Undo steps hold whole weeks, so an old one could wipe out someone's work.
  const show = (fresh) => {
    api.adoptRoster(fresh)
    setRoster(fresh)
    setHistory({ past: [], future: [] })
    setChanges(null)
    setSaving('')
    setNoticeError(false)
    setChecking('')
    if (fresh.weeks.some((w) => w.id === now.current.weekId)) return setNotice(now.current.checking ? '' : 'Updated with the latest changes')
    setWeekId(startWeek(fresh.weeks))
    setNotice('That week was deleted, so this is the current one')
  }

  // While stale: refresh as soon as the admin is not in the middle of something. At most every 5 seconds, because
  // each one also reads the lesson plan sheet, which Google limits per minute.
  const lastRefresh = useRef(0)
  const now = useRef({})
  now.current = { roster, weekId, checking, calm: Boolean(roster) && !dirty && !busy && !dragging }
  useEffect(() => {
    if (!stale) return
    // not calm: a pop-up is open, or a field shows red (what's typed there isn't saved yet). Neither matters while
    // checking, when nothing can be changed.
    const calm = () => now.current.calm && (now.current.checking || !document.querySelector('[aria-modal="true"], [aria-invalid="true"]'))
    const refresh = async () => {
      if (!calm() || Date.now() - lastRefresh.current < 5000) return
      clearInterval(timer)
      lastRefresh.current = Date.now()
      setStale(false) // before reading: a message that arrives meanwhile counts again
      const before = now.current
      try {
        const fresh = await api.fetchRoster(before.weekId)
        // the lesson plan couldn't be read this time: keep the times and student counts on screen, try again later
        // (not when just opened: a kept copy would then never be checked)
        if (fresh.planError && !before.roster.planError && !now.current.checking) throw new Error(fresh.planError)
        // something was changed or opened meanwhile: this copy is too old to show, so read it again later
        const stub = fresh.weeks.find((w) => w.id === now.current.weekId)?.archived // an older week, opened meanwhile
        if (now.current.roster !== before.roster || stub || !calm()) setStale(true)
        else if (now.current.checking || api.isNews(fresh)) show(fresh)
      } catch (e) {
        if (now.current.checking && (e.status === 401 || e.status === 403)) {
          // no longer allowed to see it, so the kept copy goes as well
          api.forgetRoster()
          setRoster(null)
          setChecking('')
          return setLoadError(e.message)
        }
        setChecking((c) => c && 'late')
        setTimeout(() => setStale(true), 10000)
      }
    }
    const timer = setInterval(refresh, 500)
    if (checking) refresh() // just opened: don't wait for the first tick
    return () => clearInterval(timer)
  }, [stale]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError) {
    return (
      <div role="alert" className="m-8 max-w-md rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <p className="font-semibold">Couldn't load the roster.</p>
        <p className="mt-1">{loadError}</p>
        <button type="button" onClick={load} className="mt-3 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700">
          Try again
        </button>
      </div>
    )
  }
  if (!roster) return <LoadingScreen />

  const week = roster.weeks.find((w) => w.id === weekId)
  const coachById = Object.fromEntries(roster.coaches.map((c) => [c.id, c]))
  const coaches = roster.coaches.filter((c) => c.active)

  // Remembers the weeks as they are now, before an edit changes them. A new edit drops anything undone.
  // `latest`, not `roster`: an edit confirmed in a pop-up was started by an earlier render, whose weeks may be out of date.
  const remember = () => setHistory((h) => ({ past: [...h.past, latest.current.weeks].slice(-20), future: [] }))
  // Puts back a remembered version; it then saves like any other edit.
  const travel = (from, to) => {
    const h = history
    if (busy || !h[from].length) return
    setHistory({ [from]: h[from].slice(0, -1), [to]: [...h[to], roster.weeks] })
    setRoster((r) => ({ ...r, weeks: h[from].at(-1) }))
    setChanges(null) // the Auto-Generate highlights no longer match
    setDirty(true)
  }

  // Every week change goes through here: clone the week and mutate the clone.
  const edit = (fn) => {
    remember()
    setRoster((r) => ({
      ...r,
      weeks: r.weeks.map((w) => {
        if (w.id !== weekId) return w
        const copy = structuredClone(w)
        fn(copy)
        return copy
      }),
    }))
    setDirty(true)
  }

  // Changes that aren't tied to one week (coach profiles, venues).
  const editRoster = (fn) => {
    setRoster((r) => {
      const copy = structuredClone(r)
      fn(copy)
      return copy
    })
    setDirty(true)
  }

  const say = (text, error = false) => {
    setNotice(text)
    setNoticeError(error)
  }
  // One server call at a time. On failure nothing is marked saved, so the admin can just retry.
  // `undone`: the caller put the screen back, so the message says it wasn't saved.
  const run = async (doing, fn, undone = false) => {
    if (busy) return false
    setBusy(doing)
    try {
      await fn()
      return true
    } catch (e) {
      say(`${doing} failed: ${e.message || 'unknown error'}. ${undone ? "It wasn't saved." : 'Your changes are still here — try again.'}`, true)
      return false
    } finally {
      setBusy('')
    }
  }

  // An older week arrives as a stub ({ archived: true }); it is loaded in full before it is shown.
  const openWeek = (id) => {
    if (!roster.weeks.find((w) => w.id === id)?.archived) return setWeekId(id)
    return run('Loading', async () => {
      const full = await api.openArchivedWeek(id)
      setRoster((r) => ({ ...r, weeks: r.weeks.map((w) => (w.id === id ? full : w)) }))
      setWeekId(id)
    })
  }

  const value = {
    coaches, coachById, week, weekId, weeks: roster.weeks, deletedWeeks: roster.deletedWeeks ?? [], rules: roster.rules ?? [], sent: roster.sent?.[weekId], schools: roster.schools, venues: R.venueList(roster), planError: roster.planError ?? null, unmatchedSchools: roster.unmatchedSchools ?? [], travelTimes: roster.travelTimes ?? {}, unrecognisedStations: roster.unrecognisedStations ?? [], dirty, notice, noticeError, busy, saving, conflict, checking,
    // After a refused save: takes the other person's version and drops what couldn't be saved. The page takes no
    // input meanwhile, and no save runs until the new version is really on screen.
    loadLatest: async () => {
      setReloading(true)
      await run('Loading', () =>
        api.alone(async () => {
          const fresh = await api.fetchRoster(weekId)
          flushSync(() => {
            show(fresh)
            setDirty(false)
            setConflict(false)
          })
        }),
      )
      setReloading(false)
    },
    markSent: (id, sent) => setRoster((r) => ({ ...r, sent: { ...r.sent, [id]: sent } })),
    setWeekId: openWeek,
    swapTarget, setSwapTarget,
    openSwap: (dayKey, blockId, index) => setSwapTarget({ dayKey, blockId, index }),
    closeSwap: () => setSwapTarget(null),
    assignCoach: (d, b, i, id) => edit((w) => R.assignCoach(w, d, b, i, id)),
    addCoach: (d, b, id) => edit((w) => R.addCoach(w, d, b, id)),
    removeCoach: (d, b, i) => edit((w) => R.removeCoach(w, d, b, i)),
    setRole: (d, b, i, role) => edit((w) => R.setRole(w, d, b, i, role)),
    // An intern's day off (or back on) carries into every later week too, so it only needs setting once. Leave and half
    // days are for one date (see carriesOn).
    setAvailability: (d, id, s) => {
      const carries = R.carriesOn(week, d, coachById[id], s)
      remember()
      setRoster((r) => ({
        ...r,
        weeks: r.weeks.map((w) => {
          if (w.archived || (w.id !== weekId && !(carries && w.id > weekId))) return w
          const copy = structuredClone(w)
          if (w.id === weekId) R.setAvailability(copy, d, id, s)
          else R.setUsual(copy, d, id, s) // that week's own leave stays
          return copy
        }),
      }))
      setDirty(true)
    },
    clearCoaches: () => {
      edit((w) => R.clearCoaches(w))
      setChanges(null)
      say('All coaches cleared')
    },
    addBlock: (d, name, base) => edit((w) => R.addBlock(w, d, name, base)),
    removeBlock: (d, blockId) => edit((w) => R.removeBlock(w, d, blockId)),
    setNoLesson: (d, blockId, on) => edit((w) => R.setNoLesson(w, d, blockId, on)),
    dragging, setDragging,
    moveCoach: (d, coachId, toBlockId) => edit((w) => R.moveCoach(w, d, coachId, toBlockId)),
    swapCoaches: (d, draggedId, targetId) => edit((w) => R.swapCoaches(w, d, draggedId, targetId)),
    changes: changes?.weekId === weekId ? changes : null,
    clearChanges: () => setChanges(null),
    highlight, setHighlight,
    canUndo: !busy && history.past.length > 0,
    canRedo: !busy && history.future.length > 0,
    undo: () => travel('past', 'future'),
    redo: () => travel('future', 'past'),
    updateVenue: (kind, id, patch) => {
      editRoster((r) => Object.assign(r[kind === 'school' ? 'schools' : 'bases'].find((v) => v.id === id), patch))
      if (!('active' in patch)) return
      // Which weeks a preschool is on is worked out by the server, so read the roster again once this is saved. An
      // undo step from before would put its lessons back.
      setHistory({ past: [], future: [] })
      setStale(true)
    },
    updateCoach: (id, patch) => editRoster((r) => Object.assign(r.coaches.find((c) => c.id === id), patch)),
    // Adding, which used to mean going to the feedback site. Both tables are shared, so a coach or preschool
    // added here shows up there too. `addCoach` above is a different thing - that puts a coach on a venue.
    createCoach: (fields) =>
      run('Adding coach', async () => {
        const coach = await api.createCoach(fields)
        setRoster((r) => ({ ...r, coaches: [...r.coaches, coach], weeks: R.withCoach(r.weeks, coach) }))
        // the undo steps too, or going back to one would leave the coach without any days
        const known = (steps) => steps.map((weeks) => R.withCoach(weeks, coach))
        setHistory((h) => ({ past: known(h.past), future: known(h.future) }))
        say(`Added ${coach.name}`)
      }),
    createSchool: (fields) =>
      run('Adding preschool', async () => {
        const school = await api.createSchool(fields)
        setRoster((r) => ({ ...r, schools: [...r.schools, school] }))
        setStale(true) // the server puts it on the weeks
        say(`Added ${school.name}`)
      }),
    // Applies to the week that was open when clicked, even if the admin switches weeks meanwhile.
    // Copies another (loaded) week's placements into this one; undo puts this week back.
    copyWeek: (sourceId) => {
      const source = roster.weeks.find((w) => w.id === sourceId)
      if (busy || !source?.days) return
      const filled = structuredClone(week)
      const { skipped, misses, missing } = R.copyPlacements(filled, source, coaches)
      edit((w) => Object.assign(w, { days: filled.days, availability: filled.availability }))
      setChanges(null)
      const left = [...skipped.map((s) => `${s} is off`), ...misses, ...missing.map((s) => `${s} isn't on this week`)]
      say(`Copied coaches from ${source.label}${left.length ? `. Not copied: ${left.join('; ')}` : ''}`, left.length > 0)
    },
    // `answer` true = "Start fresh"; anything else keeps who is already placed and fills the gaps.
    autoGenerate: (answer) =>
      run('Generating', async () => {
        const filled = structuredClone(week) // filled in the browser; there is no server call
        if (answer === true) R.startFresh(filled)
        R.autoFill(filled, coaches, roster.travelTimes ?? {}, roster.rules ?? [], answer === true ? week : null)
        const diff = R.diffAssignments(week, filled)
        edit((w) => Object.assign(w, { days: filled.days, availability: filled.availability })) // days off it set, too
        setChanges({ weekId: week.id, ...diff, keys: new Set([...diff.added, ...diff.newLeads]) })
        say('Auto-generated — review it')
      }),
    // Asks the server for batches until nothing is left; each reply carries the fresh times. Only those two
    // fields change, so the save baseline and anything on screen are untouched.
    refreshTravelTimes: async (onProgress) => {
      try {
        for (;;) {
          const { done, remaining, total, travelTimes, unrecognisedStations } = await api.refreshTravelTimes()
          onProgress(total - remaining, total)
          setRoster((r) => ({ ...r, travelTimes, unrecognisedStations }))
          if (!remaining || !done) break
        }
        say('Travel times up to date')
        return true
      } catch (e) {
        say(`Travel times: ${e.message || 'unknown error'}`, true)
        return false
      }
    },
    // Rules tab. Each change shows at once; if the server refuses it, the old rules come back with the error.
    addRule: (rule) =>
      run('Saving rule', async () => {
        const { id } = await api.createRule(rule)
        setRoster((r) => ({ ...r, rules: [...(r.rules ?? []), { active: true, note: null, coach_id: null, school_id: null, value: null, ...rule, id }] }))
        say('Rule added')
      }),
    // Busy means another server call is running and this one would be dropped, so nothing changes on screen.
    updateRule: (id, patch) => {
      if (busy) return Promise.resolve(false)
      const before = roster.rules
      setRoster((r) => ({ ...r, rules: r.rules.map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
      return run('Saving rule', async () => {
        try {
          await api.updateRule(id, patch)
        } catch (e) {
          setRoster((r) => ({ ...r, rules: before }))
          throw e
        }
        say('Rule saved')
      }, true)
    },
    removeRule: (id) => value.removeRules([id]),
    // Several rules at once (a coach's whole card). One at a time, so a failure puts back only what wasn't removed.
    removeRules: (ids) => {
      if (busy || !ids.length) return Promise.resolve(false)
      const before = roster.rules
      setRoster((r) => ({ ...r, rules: r.rules.filter((x) => !ids.includes(x.id)) }))
      return run('Removing rules', async () => {
        const done = []
        try {
          for (const id of ids) {
            await api.deleteRule(id)
            done.push(id)
          }
        } catch (e) {
          setRoster((r) => ({ ...r, rules: before.filter((x) => !done.includes(x.id)) }))
          throw e
        }
        say(ids.length === 1 ? 'Rule removed' : `${ids.length} rules removed`)
      }, true)
    },
    // `id` is the week's Monday. A week that's already there is just opened.
    createWeek: (id) => {
      if (roster.weeks.some((w) => w.id === id)) {
        openWeek(id) // an archived stub is loaded first
        return Promise.resolve(true)
      }
      return run('Creating', async () => {
        const next = await api.loadWeek(id)
        // a new week on a deleted week's date replaces that deleted copy when it saves
        setRoster((r) => ({
          ...r,
          weeks: [...r.weeks, next].sort((a, b) => a.id.localeCompare(b.id)),
          deletedWeeks: (r.deletedWeeks ?? []).filter((w) => w.id !== next.id),
        }))
        setWeekId(next.id)
        setDirty(true)
        say(`Created ${next.label}`)
      })
    },
    // Leaves the neighbouring week open. Opening the site again re-creates the current week empty if it was deleted.
    deleteWeek: () =>
      run('Deleting', async () => {
        await api.deleteWeek(week.id)
        const i = roster.weeks.findIndex((w) => w.id === week.id)
        setRoster((r) => ({
          ...r,
          weeks: r.weeks.filter((w) => w.id !== week.id),
          deletedWeeks: [{ id: week.id, label: week.label }, ...(r.deletedWeeks ?? []).filter((w) => w.id !== week.id)],
        }))
        // Prefer a loaded neighbour; if only older stubs are left, load the nearest one in full first.
        const others = roster.weeks.filter((w) => w.id !== week.id)
        const loaded = roster.weeks.slice(i + 1).find((w) => !w.archived) ?? roster.weeks.slice(0, i).findLast((w) => !w.archived)
        const nearest = loaded ?? others.at(-1)
        if (nearest?.archived) {
          const full = await api.openArchivedWeek(nearest.id)
          setRoster((r) => ({ ...r, weeks: r.weeks.map((w) => (w.id === nearest.id ? full : w)) }))
        }
        if (nearest) setWeekId(nearest.id)
        say(`Deleted ${week.label}`)
      }),
    restoreWeek: (id) =>
      run('Restoring', async () => {
        const back = await api.restoreWeek(id)
        setRoster((r) => ({
          ...r,
          weeks: [...r.weeks.filter((w) => w.id !== id), back].sort((a, b) => a.id.localeCompare(b.id)),
          deletedWeeks: r.deletedWeeks.filter((w) => w.id !== id),
        }))
        setWeekId(id)
        say(`Restored ${back.label}`)
      }),
  }

  return (
    <RosterContext.Provider value={value}>
      <div inert={reloading}>{children}</div>
    </RosterContext.Provider>
  )
}

// Shown until the roster arrives; after 5 s it explains the wait (the server sleeps when nobody has used it for a while).
function LoadingScreen() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000)
    return () => clearTimeout(t)
  }, [])
  return (
    <div role="status" aria-live="polite" className="grid min-h-screen place-items-center bg-slate-100 p-8">
      <div className="flex flex-col items-center gap-4 text-center">
        <img src="/robothink-logo.png" alt="RoboThink" className="h-12 w-auto" />
        <span className="h-9 w-9 animate-spin rounded-full border-4 border-blue-200 border-t-blue-600 motion-reduce:animate-none" aria-hidden="true" />
        <p className="font-semibold text-slate-700">Loading roster…</p>
        {slow && <p className="max-w-xs text-sm text-slate-500">Waking the server up — this can take a few seconds after a quiet spell.</p>}
      </div>
    </div>
  )
}
