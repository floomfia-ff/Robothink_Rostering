// Live updates: after a change is saved, an empty "something changed" message goes to the other open tabs, which then
// read the roster again. The channel is public (anyone with the site's key can listen), so it never carries any data.
import { supabase } from './supabase.js'

const listeners = new Set()
let channel = null // one for the page's lifetime: React mounts twice in development, and a joined channel takes no new handlers

/** Calls `onChange` when another tab saved something, or when the connection is back and a message may have been missed. */
export function listen(onChange) {
  listeners.add(onChange)
  if (!channel) {
    const tell = () => listeners.forEach((fn) => fn())
    let joined = false
    channel = supabase.channel('roster-changes')
    channel.on('broadcast', { event: 'changed' }, tell).subscribe((status) => {
      if (status !== 'SUBSCRIBED') return
      if (joined) tell()
      joined = true
    })
  }
  return () => listeners.delete(onChange)
}

/** Tells the other tabs. Never fails a save: without a connection it does nothing. */
export function ping() {
  if (channel?.state !== 'joined') return
  channel.send({ type: 'broadcast', event: 'changed', payload: {} }).catch(() => {})
}
