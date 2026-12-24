import { useSyncExternalStore } from 'react'

// Narrower than this (Tailwind's `md`, in its unit, so both change together) gets the phone view: one day at a time instead of the week's grid. `screen` keeps it out of
// printing, where a small paper size would otherwise count as a phone.
const narrow = window.matchMedia('screen and (width < 48rem)')
const watch = (changed) => {
  narrow.addEventListener('change', changed)
  return () => narrow.removeEventListener('change', changed)
}
export const usePhone = () => useSyncExternalStore(watch, () => narrow.matches)
