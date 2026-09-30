import { useAccounts } from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useDebts, useOccurrences, useRecurringRules } from './usePlanning'
import { buildCalendarItems, dueSoon } from './billCalendar'
import type { CalendarItem } from './billCalendar'

export interface BillCalendar {
  isLoading: boolean
  isError: boolean
  today: string
  items: CalendarItem[]
  /** Unpaid outflows due from today through `BILL_ALERT_DAYS` ahead. */
  dueSoon: CalendarItem[]
  retry: () => void
}

/**
 * Track C, CI-A1 — composes the bill calendar from the queries Plans and
 * Today already cache (rules, occurrences, debts, accounts). Read-only: it
 * never materializes occurrences; the authoritative screens keep doing that.
 */
export function useBillCalendar(): BillCalendar {
  const today = useProfileToday()
  const rules = useRecurringRules()
  const occurrences = useOccurrences()
  const debts = useDebts()
  const accounts = useAccounts()

  const accountById = new Map((accounts.data ?? []).map((a) => [a.id, a]))
  const items = buildCalendarItems({
    today,
    rules: rules.data ?? [],
    occurrences: occurrences.data ?? [],
    debts: (debts.data ?? []).flatMap((d) => {
      const account = accountById.get(d.account_id)
      if (!account || account.is_archived) return []
      return [
        {
          id: d.id,
          account_id: d.account_id,
          next_payment_date: d.next_payment_date,
          scheduled_payment: d.scheduled_payment,
          currency: account.currency,
          is_archived: d.is_archived,
        },
      ]
    }),
  })

  return {
    isLoading: rules.isLoading || occurrences.isLoading || debts.isLoading || accounts.isLoading,
    isError: rules.isError || occurrences.isError || debts.isError || accounts.isError,
    today,
    items,
    dueSoon: dueSoon(items, today),
    retry: () => {
      void rules.refetch()
      void occurrences.refetch()
      void debts.refetch()
      void accounts.refetch()
    },
  }
}
