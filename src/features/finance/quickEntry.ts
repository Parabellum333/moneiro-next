/**
 * Track C, CI-C3 — one-tap entry helpers.
 *
 * `pressKey` drives the on-screen amount keypad: digits, one decimal
 * separator and backspace, producing a canonical decimal string ("12.5",
 * never "012,50"). The recent-choice helpers remember the last account and
 * the most recently used categories as a per-browser convenience in guarded
 * local storage; they never affect financial data.
 */

export type PadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back'

export const MAX_INTEGER_DIGITS = 12

export function pressKey(value: string, key: PadKey, maxDecimals = 2): string {
  if (key === 'back') return value.slice(0, -1)
  if (key === '.') {
    if (maxDecimals === 0 || value.includes('.')) return value
    return value === '' ? '0.' : `${value}.`
  }
  const [whole = '', fraction] = value.split('.')
  if (fraction !== undefined) {
    return fraction.length >= maxDecimals ? value : `${value}${key}`
  }
  if (whole === '0') return key // no leading zeros
  if (whole.length >= MAX_INTEGER_DIGITS) return value
  return `${value}${key}`
}

/** True when the keypad value is a positive amount ready to save. */
export function isReadyAmount(value: string): boolean {
  return /^\d+(\.\d+)?$/.test(value) && /[1-9]/.test(value)
}

export const RECENT_CATEGORY_LIMIT = 6
const PREFIX = 'moneiro.quick-entry.v1.'

export interface QuickStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function browserStorage(): QuickStorage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null)
  } catch {
    return null
  }
}

export interface RecentChoices {
  accountId: string | null
  categoryIds: string[]
}

export function readRecent(
  householdId: string | null | undefined,
  storage: QuickStorage | null = browserStorage(),
): RecentChoices {
  const empty = { accountId: null, categoryIds: [] }
  if (!householdId || !storage) return empty
  try {
    const parsed: unknown = JSON.parse(storage.getItem(`${PREFIX}${householdId}`) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return empty
    const { accountId, categoryIds } = parsed as Record<string, unknown>
    return {
      accountId: typeof accountId === 'string' ? accountId : null,
      categoryIds: Array.isArray(categoryIds)
        ? categoryIds.filter((v): v is string => typeof v === 'string').slice(0, RECENT_CATEGORY_LIMIT)
        : [],
    }
  } catch {
    return empty
  }
}

/** Records a saved entry: the account becomes the default, the category moves to the front. */
export function recordRecent(
  householdId: string,
  choice: { accountId: string; categoryId: string | null },
  storage: QuickStorage | null = browserStorage(),
): RecentChoices {
  const previous = readRecent(householdId, storage)
  const categoryIds = choice.categoryId
    ? [choice.categoryId, ...previous.categoryIds.filter((id) => id !== choice.categoryId)].slice(
        0,
        RECENT_CATEGORY_LIMIT,
      )
    : previous.categoryIds
  const next = { accountId: choice.accountId, categoryIds }
  if (storage) {
    try {
      storage.setItem(`${PREFIX}${householdId}`, JSON.stringify(next))
    } catch {
      // Storage unavailable: defaults simply stay as they were.
    }
  }
  return next
}

/** Recent categories first (still eligible), then the rest in their given order. */
export function orderCategories<T extends { id: string }>(categories: readonly T[], recentIds: readonly string[]): T[] {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const recent = recentIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
  const recentSet = new Set(recent.map((c) => c.id))
  return [...recent, ...categories.filter((c) => !recentSet.has(c.id))]
}

/**
 * Track C, CI-C6 — a stored exact amount ("45.5000") as keypad input
 * ("45.5"): trailing fractional zeros dropped, never more decimals than the
 * currency allows.
 */
export function amountToKeypad(amount: string, maxDecimals = 2): string {
  const [whole = '0', fraction = ''] = amount.replace(/^-/, '').split('.')
  const trimmed = fraction.slice(0, maxDecimals).replace(/0+$/, '')
  const cleanWhole = whole.replace(/^0+(?=\d)/, '')
  return trimmed === '' ? cleanWhole : `${cleanWhole}.${trimmed}`
}
