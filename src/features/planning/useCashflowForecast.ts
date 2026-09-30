import { useAccounts } from '@/features/finance/useFinance'
import { useBillCalendar } from './useBillCalendar'
import { earliestShortfall, forecastCashflow } from './cashflowForecast'
import type { CurrencyForecast } from './cashflowForecast'

export interface CashflowForecastState {
  isLoading: boolean
  isError: boolean
  today: string
  forecasts: CurrencyForecast[]
  shortfall: { currency: string; date: string; balance: string } | null
  retry: () => void
}

/**
 * Track C, CI-A3 — spendable balances projected over the bill calendar.
 * Reuses the queries the calendar and Safe-to-Spend already cache.
 */
export function useCashflowForecast(): CashflowForecastState {
  const calendar = useBillCalendar()
  const accounts = useAccounts()
  const forecasts =
    calendar.isLoading || accounts.isLoading
      ? []
      : forecastCashflow({ today: calendar.today, accounts: accounts.data ?? [], items: calendar.items })
  return {
    isLoading: calendar.isLoading || accounts.isLoading,
    isError: calendar.isError || accounts.isError,
    today: calendar.today,
    forecasts,
    shortfall: earliestShortfall(forecasts),
    retry: () => {
      calendar.retry()
      void accounts.refetch()
    },
  }
}
