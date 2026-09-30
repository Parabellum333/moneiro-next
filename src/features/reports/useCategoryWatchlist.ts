import { useState } from 'react'
import { useHousehold } from '@/features/finance/useFinance'

const PREFIX = 'moneiro.category-watch.v1.'

export interface WatchStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function browserStorage(): WatchStorage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null)
  } catch {
    return null
  }
}

/**
 * Track C, CI-A5 — watched categories are a per-browser display preference
 * (which categories Today highlights), never financial state, so they live in
 * guarded local storage keyed by household.
 */
export function readWatchlist(
  householdId: string | null | undefined,
  storage: WatchStorage | null = browserStorage(),
): Set<string> {
  if (!householdId || !storage) return new Set()
  try {
    const raw = storage.getItem(`${PREFIX}${householdId}`)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [])
  } catch {
    return new Set()
  }
}

export function writeWatchlist(
  householdId: string,
  ids: Set<string>,
  storage: WatchStorage | null = browserStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(`${PREFIX}${householdId}`, JSON.stringify([...ids]))
  } catch {
    // Storage unavailable: the choice lasts for this session only.
  }
}

export function useCategoryWatchlist(): { watched: Set<string>; toggle: (categoryId: string) => void } {
  const household = useHousehold()
  const householdId = household.data
  const [state, setState] = useState<{ id: string | null | undefined; ids: Set<string> }>(() => ({
    id: householdId,
    ids: readWatchlist(householdId),
  }))
  const watched = state.id === householdId ? state.ids : readWatchlist(householdId)
  return {
    watched,
    toggle: (categoryId) => {
      if (!householdId) return
      const next = new Set(watched)
      if (next.has(categoryId)) next.delete(categoryId)
      else next.add(categoryId)
      writeWatchlist(householdId, next)
      setState({ id: householdId, ids: next })
    },
  }
}
