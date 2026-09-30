/**
 * Gate 55 — explainable unusual-spend signals.
 *
 * Pure and deterministic: the caller supplies bounded rows (exact decimal
 * strings, ISO currencies, ISO dates); every signal carries its own plain
 * explanation with the numbers that triggered it. No scoring, no inference,
 * no network, no writes. Currencies never mix; short histories stay silent
 * instead of guessing. Dismissal is caller-owned (a local id set).
 */

export const UNUSUAL_SPEND_MAX_ROWS = 500
export const UNUSUAL_SPEND_MIN_HISTORY = 3
export const UNUSUAL_SPEND_OUTLIER_MULTIPLE = 3
export const UNUSUAL_SPEND_SPIKE_COUNT = 3
export const UNUSUAL_SPEND_SPIKE_DAYS = 7

export interface SpendRow {
  id: string
  merchant: string
  amount: string
  currency: string
  occurredOn: string
}

export type SpendSignalCode = 'amount_outlier' | 'new_merchant' | 'frequency_spike'

export interface SpendSignal {
  code: SpendSignalCode
  detail: string
}

export interface SpendFlag {
  transactionId: string
  signals: readonly SpendSignal[]
  dismissed: boolean
}

const EXACT_MONEY = /^-?\d+\.\d{4}$/
const ISO_CURRENCY = /^[A-Z]{3}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function isRow(row: SpendRow): boolean {
  return (
    EXACT_MONEY.test(row.amount) && ISO_CURRENCY.test(row.currency) && ISO_DATE.test(row.occurredOn)
  )
}

/** Exact minor units (4 decimals) via digit math — no floats, no parsing helpers. */
function minorUnits(amount: string): number {
  const negative = amount.startsWith('-')
  const digits = (negative ? amount.slice(1) : amount).split('.')
  const whole = digits[0] ?? '0'
  const frac = (digits[1] ?? '0000').padEnd(4, '0').slice(0, 4)
  let value = 0
  for (const ch of whole) value = value * 10 + (ch.charCodeAt(0) - 48)
  let fraction = 0
  for (const ch of frac) fraction = fraction * 10 + (ch.charCodeAt(0) - 48)
  const total = value * 10000 + fraction
  return negative ? -total : total
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : Math.floor(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2)
}

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

function normMerchant(merchant: string): string {
  return merchant.trim().toLowerCase()
}

/**
 * Flags the newest row against bounded history (everything after it).
 * History is capped at UNUSUAL_SPEND_MAX_ROWS; malformed rows are ignored.
 */
export function flagUnusualSpend(rows: readonly SpendRow[]): SpendFlag[] {
  const valid = rows.filter(isRow).slice(0, UNUSUAL_SPEND_MAX_ROWS + 1)
  if (valid.length === 0) return []
  const [current, ...history] = valid as [SpendRow, ...SpendRow[]]
  const signals: SpendSignal[] = []
  const merchant = normMerchant(current.merchant)
  const sameMerchant = history.filter((r) => normMerchant(r.merchant) === merchant)
  const sameCurrency = history.filter((r) => r.currency === current.currency)
  // Amounts only compare within one currency: 100 MDL is not 100 EUR.
  const sameMerchantCurrency = sameMerchant.filter((r) => r.currency === current.currency)

  if (sameMerchantCurrency.length >= UNUSUAL_SPEND_MIN_HISTORY) {
    const med = median(sameMerchantCurrency.map((r) => minorUnits(r.amount)))
    const now = minorUnits(current.amount)
    if (med > 0 && now >= med * UNUSUAL_SPEND_OUTLIER_MULTIPLE) {
      signals.push({
        code: 'amount_outlier',
        detail: `${current.amount} ${current.currency} is at least ${UNUSUAL_SPEND_OUTLIER_MULTIPLE}x the median of ${sameMerchantCurrency.length} prior ${merchant || 'unnamed'} rows`,
      })
    }
  }

  if (merchant !== '' && sameCurrency.length >= UNUSUAL_SPEND_MIN_HISTORY && sameMerchant.length === 0) {
    signals.push({
      code: 'new_merchant',
      detail: `first ${merchant} row in the last ${sameCurrency.length} ${current.currency} rows`,
    })
  }

  const recent = sameMerchant.filter((r) => daysBetween(r.occurredOn, current.occurredOn) <= UNUSUAL_SPEND_SPIKE_DAYS)
  if (recent.length >= UNUSUAL_SPEND_SPIKE_COUNT) {
    signals.push({
      code: 'frequency_spike',
      detail: `${recent.length + 1} ${merchant || 'unnamed'} rows within ${UNUSUAL_SPEND_SPIKE_DAYS} days`,
    })
  }

  return [{ transactionId: current.id, signals: Object.freeze(signals), dismissed: false }]
}

/** Marks flags dismissed by id. The id set itself lives with the caller. */
export function applyDismissed(flags: readonly SpendFlag[], dismissedIds: ReadonlySet<string>): SpendFlag[] {
  return flags.map((f) =>
    dismissedIds.has(f.transactionId) ? { ...f, dismissed: true } : f,
  )
}
