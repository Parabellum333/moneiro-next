import { useSyncExternalStore } from 'react'
import { readViews, writeViews } from './savedViews'
import type { SavedView } from './savedViews'

const EVENT = 'moneiro:saved-views'

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

let cachedRaw = ''
let cachedValue: SavedView[] = []

/** Stable snapshot: the same array until the stored value changes. */
function snapshot(): SavedView[] {
  const value = readViews()
  const raw = JSON.stringify(value)
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedValue = value
  }
  return cachedValue
}

const EMPTY: SavedView[] = []

/** Track C, CI-C9 — the saved Transactions views of this browser. */
export function useSavedViews(): { views: SavedView[]; save: (views: SavedView[]) => void } {
  const views = useSyncExternalStore(subscribe, snapshot, () => EMPTY)
  return {
    views,
    save: (next) => {
      writeViews(next)
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT))
    },
  }
}
