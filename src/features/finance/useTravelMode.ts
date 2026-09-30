import { useSyncExternalStore } from 'react'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { activeTravel, readTravel, writeTravel } from './travelMode'
import type { TravelMode } from './travelMode'

const EVENT = 'moneiro:travel-mode'

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

let cachedRaw: string | null = null
let cachedValue: TravelMode | null = null

/** Stable snapshot: the same object until the stored value changes. */
function snapshot(): TravelMode | null {
  const value = readTravel()
  const raw = value ? JSON.stringify(value) : null
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedValue = value
  }
  return cachedValue
}

export interface TravelModeState {
  /** The trip if it applies today, else null. */
  travel: TravelMode | null
  start: (mode: TravelMode) => void
  stop: () => void
}

/**
 * Track C, CI-C7 — shared travel-mode state: every screen (Today banner, Add
 * sheet, forms) sees the same trip and updates together.
 */
export function useTravelMode(): TravelModeState {
  const today = useProfileToday()
  const stored = useSyncExternalStore(subscribe, snapshot, () => null)
  const notify = () => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT))
  }
  return {
    travel: activeTravel(stored, today),
    start: (mode) => {
      writeTravel(mode)
      notify()
    },
    stop: () => {
      writeTravel(null)
      notify()
    },
  }
}
