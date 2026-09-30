import { normalizeTag } from './tags'

/**
 * Track C, CI-C7 — travel mode.
 *
 * While active (today on or before `until`), new transactions are prefilled
 * with the trip tag and the chosen travel account. Nothing is converted: an
 * entry in a foreign currency still goes through the normal exchange-rate
 * choice of the transaction form. It is a per-browser convenience in guarded
 * local storage and ends by itself after the return date.
 */

export interface TravelMode {
  tag: string
  currency: string
  accountId: string | null
  /** Last day of the trip, YYYY-MM-DD (inclusive). */
  until: string
}

const KEY = 'moneiro.travel-mode.v1'
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export interface TravelStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function browserStorage(): TravelStorage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null)
  } catch {
    return null
  }
}

export function validateTravel(input: TravelMode, today: string): TravelMode | null {
  const tag = normalizeTag(input.tag)
  if (tag === '' || !/^[A-Z]{3}$/.test(input.currency) || !ISO_DAY.test(input.until) || input.until < today) {
    return null
  }
  return { tag, currency: input.currency, accountId: input.accountId, until: input.until }
}

export function readTravel(storage: TravelStorage | null = browserStorage()): TravelMode | null {
  if (!storage) return null
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return null
    const { tag, currency, accountId, until } = parsed as Record<string, unknown>
    if (typeof tag !== 'string' || typeof currency !== 'string' || typeof until !== 'string') return null
    return { tag, currency, until, accountId: typeof accountId === 'string' ? accountId : null }
  } catch {
    return null
  }
}

export function writeTravel(mode: TravelMode | null, storage: TravelStorage | null = browserStorage()): void {
  if (!storage) return
  try {
    if (mode) storage.setItem(KEY, JSON.stringify(mode))
    else storage.removeItem(KEY)
  } catch {
    // Storage unavailable: travel mode lasts for this session only.
  }
}

/** The mode if it still applies today, else null. */
export function activeTravel(mode: TravelMode | null, today: string): TravelMode | null {
  return mode && today <= mode.until ? mode : null
}
