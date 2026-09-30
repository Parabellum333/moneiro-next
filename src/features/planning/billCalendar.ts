import { sumAmounts } from '@/features/finance/money'
import { addDays } from './safeToSpend'
import type { RecurringKind } from './model'

/**
 * Track C, CI-A1 — the bill calendar.
 *
 * A pure merge of what the household already scheduled: open recurring
 * occurrences (expense, income, transfer) and each debt's next contractual
 * instalment. Nothing is predicted or estimated here; every item is a row the
 * user created. Amounts stay exact decimal strings in their own currency and
 * are only ever summed with items in the same currency.
 */

/** Days ahead in which an unpaid outflow counts as "due soon" (Today alert). */
export const BILL_ALERT_DAYS = 3

export type CalendarItemKind = RecurringKind | 'debt'

export interface CalendarItem {
  /** Stable key: the occurrence id, or `debt:<debt id>`. */
  id: string
  date: string // YYYY-MM-DD
  kind: CalendarItemKind
  amount: string
  currency: string
  /** Occurrence rule id or debt id, for linking back to the source screen. */
  sourceId: string
  merchant: string | null
  categoryId: string | null
  /** Debt account id (debts only), used for the label. */
  accountId: string | null
  /** Account the rule books on (income/expense/transfer source); null for debts. */
  fromAccountId: string | null
  /** Transfers only: destination account and the amount it receives. */
  toAccountId: string | null
  toAmount: string | null
  toCurrency: string | null
  isOverdue: boolean
}

export interface CalendarRule {
  id: string
  kind: RecurringKind
  amount: string
  currency: string
  merchant: string | null
  category_id: string | null
  account_id?: string | null
  to_account_id?: string | null
  to_amount?: string | null
  to_currency?: string | null
}

export interface CalendarOccurrence {
  id: string
  rule_id: string
  due_date: string
  status: 'planned' | 'paid' | 'skipped' | 'overdue'
  transaction_id: string | null
}

export interface CalendarDebt {
  id: string
  account_id: string
  next_payment_date: string | null
  scheduled_payment: string | null
  currency: string
  is_archived: boolean
}

export interface BillCalendarInput {
  today: string
  rules: readonly CalendarRule[]
  occurrences: readonly CalendarOccurrence[]
  debts: readonly CalendarDebt[]
}

const byDateThenKind = (a: CalendarItem, b: CalendarItem): number =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

/**
 * Every open scheduled item: unpaid, unskipped occurrences of known rules plus
 * each active debt's next instalment. Overdue means an open item dated before
 * `today`; it stays on the calendar until the user pays or skips it.
 */
export function buildCalendarItems(input: BillCalendarInput): CalendarItem[] {
  const ruleById = new Map(input.rules.map((r) => [r.id, r]))
  const items: CalendarItem[] = []

  for (const o of input.occurrences) {
    if (o.transaction_id != null) continue
    if (o.status !== 'planned' && o.status !== 'overdue') continue
    const rule = ruleById.get(o.rule_id)
    if (!rule) continue
    items.push({
      id: o.id,
      date: o.due_date,
      kind: rule.kind,
      amount: rule.amount,
      currency: rule.currency,
      sourceId: rule.id,
      merchant: rule.merchant,
      categoryId: rule.category_id,
      accountId: null,
      fromAccountId: rule.account_id ?? null,
      toAccountId: rule.to_account_id ?? null,
      toAmount: rule.to_amount ?? null,
      toCurrency: rule.to_currency ?? null,
      isOverdue: o.due_date < input.today,
    })
  }

  for (const d of input.debts) {
    if (d.is_archived || !d.next_payment_date || !d.scheduled_payment) continue
    items.push({
      id: `debt:${d.id}`,
      date: d.next_payment_date,
      kind: 'debt',
      amount: d.scheduled_payment,
      currency: d.currency,
      sourceId: d.id,
      merchant: null,
      categoryId: null,
      accountId: d.account_id,
      fromAccountId: null,
      toAccountId: null,
      toAmount: null,
      toCurrency: null,
      isOverdue: d.next_payment_date < input.today,
    })
  }

  return items.sort(byDateThenKind)
}

/** Items dated within [from, to], inclusive. */
export function itemsInRange(
  items: readonly CalendarItem[],
  from: string,
  to: string,
): CalendarItem[] {
  return items.filter((i) => i.date >= from && i.date <= to)
}

/** Groups items by their date, preserving order. */
export function groupByDay(items: readonly CalendarItem[]): Map<string, CalendarItem[]> {
  const days = new Map<string, CalendarItem[]>()
  for (const item of items) {
    const list = days.get(item.date)
    if (list) list.push(item)
    else days.set(item.date, [item])
  }
  return days
}

export const isOutflow = (kind: CalendarItemKind): boolean =>
  kind === 'expense' || kind === 'debt'

export interface CurrencyTotals {
  currency: string
  incoming: string
  outgoing: string
}

/**
 * Incoming (income) and outgoing (expenses + debt instalments) per currency.
 * Transfers move money between the household's own accounts, so they are
 * neither. Currencies are never mixed or converted.
 */
export function totalsByCurrency(items: readonly CalendarItem[]): CurrencyTotals[] {
  const buckets = new Map<string, { incoming: string[]; outgoing: string[] }>()
  for (const item of items) {
    if (item.kind === 'transfer') continue
    const bucket = buckets.get(item.currency) ?? { incoming: [], outgoing: [] }
    if (item.kind === 'income') bucket.incoming.push(item.amount)
    else bucket.outgoing.push(item.amount)
    buckets.set(item.currency, bucket)
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([currency, b]) => ({
      currency,
      incoming: sumAmounts(b.incoming),
      outgoing: sumAmounts(b.outgoing),
    }))
}

/**
 * Unpaid outflows due from today through `today + days` (inclusive). Overdue
 * items are excluded: Today already raises a dedicated overdue alert.
 */
export function dueSoon(
  items: readonly CalendarItem[],
  today: string,
  days: number = BILL_ALERT_DAYS,
): CalendarItem[] {
  const end = addDays(today, days)
  return items.filter((i) => isOutflow(i.kind) && !i.isOverdue && i.date >= today && i.date <= end)
}

export interface MonthCell {
  date: string // YYYY-MM-DD
  inMonth: boolean
}

/**
 * The weeks of a month grid, Monday first, padded with the neighbouring
 * months' days so every week has seven cells. `month` is `YYYY-MM`.
 */
export function monthGrid(month: string): MonthCell[][] {
  const first = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const firstDow = new Date(Date.UTC(y!, m! - 1, 1)).getUTCDay() // 0 = Sunday
  const lead = (firstDow + 6) % 7 // days before the first Monday-based column
  const daysInMonth = new Date(Date.UTC(y!, m!, 0)).getUTCDate()
  const cellCount = Math.ceil((lead + daysInMonth) / 7) * 7
  const start = addDays(first, -lead)
  const weeks: MonthCell[][] = []
  for (let i = 0; i < cellCount; i += 1) {
    const date = addDays(start, i)
    if (i % 7 === 0) weeks.push([])
    weeks[weeks.length - 1]!.push({ date, inMonth: date.slice(0, 7) === month })
  }
  return weeks
}

/** `YYYY-MM` shifted by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1))
  return d.toISOString().slice(0, 7)
}
