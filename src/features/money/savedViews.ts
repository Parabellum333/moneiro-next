import { EMPTY_FILTERS } from './transactionFilters'
import type { TransactionFilterState } from './transactionFilters'

/**
 * Track C, CI-C9 — saved views: named sets of Transactions filters ("Food
 * this month", "Card EUR"). A per-browser convenience in guarded local
 * storage; applying a view only sets the filters, the database still runs
 * the query.
 */

export interface SavedView {
  id: string
  name: string
  filters: TransactionFilterState
}

export const MAX_SAVED_VIEWS = 12
export const MAX_VIEW_NAME = 40
const KEY = 'moneiro.saved-views.v1'
const FIELDS = Object.keys(EMPTY_FILTERS) as (keyof TransactionFilterState)[]
const TYPES = new Set(['', 'expense', 'income', 'transfer', 'adjustment'])

export interface ViewStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function browserStorage(): ViewStorage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null)
  } catch {
    return null
  }
}

function parseFilters(value: unknown): TransactionFilterState | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const out = { ...EMPTY_FILTERS }
  for (const field of FIELDS) {
    const v = raw[field]
    if (typeof v !== 'string') return null
    ;(out as Record<string, string>)[field] = v
  }
  return TYPES.has(out.type) ? out : null
}

export function readViews(storage: ViewStorage | null = browserStorage()): SavedView[] {
  if (!storage) return []
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    const views: SavedView[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const { id, name, filters } = item as Record<string, unknown>
      const parsedFilters = parseFilters(filters)
      if (typeof id !== 'string' || typeof name !== 'string' || !parsedFilters) continue
      views.push({ id, name, filters: parsedFilters })
    }
    return views.slice(0, MAX_SAVED_VIEWS)
  } catch {
    return []
  }
}

export function writeViews(views: readonly SavedView[], storage: ViewStorage | null = browserStorage()): void {
  if (!storage) return
  try {
    storage.setItem(KEY, JSON.stringify(views.slice(0, MAX_SAVED_VIEWS)))
  } catch {
    // Storage unavailable: views last for this session only.
  }
}

export function sameFilters(a: TransactionFilterState, b: TransactionFilterState): boolean {
  return FIELDS.every((f) => a[f] === b[f])
}

/**
 * Adds a view, or returns null when the name is blank, the list is full, or
 * the name or the exact filters are already saved.
 */
export function addView(
  views: readonly SavedView[],
  name: string,
  filters: TransactionFilterState,
  id: string,
): SavedView[] | null {
  const trimmed = name.trim().slice(0, MAX_VIEW_NAME)
  if (trimmed === '' || views.length >= MAX_SAVED_VIEWS) return null
  const folded = trimmed.toLocaleLowerCase()
  if (views.some((v) => v.name.toLocaleLowerCase() === folded || sameFilters(v.filters, filters))) {
    return null
  }
  return [...views, { id, name: trimmed, filters: { ...filters } }]
}

export function removeView(views: readonly SavedView[], id: string): SavedView[] {
  return views.filter((v) => v.id !== id)
}
