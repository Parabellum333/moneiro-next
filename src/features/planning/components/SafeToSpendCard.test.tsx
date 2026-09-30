import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { computeSafeToSpend } from '../safeToSpend'
import type { SafeToSpend } from '../useSafeToSpend'
import { SafeToSpendView } from './SafeToSpendCard'

/** Track C, CI-A4 — the daily allowance line under the Safe-to-Spend figure. */

const TODAY = '2026-10-10'

function data(balance: string): SafeToSpend {
  const result = computeSafeToSpend({
    baseCurrency: 'MDL',
    today: TODAY,
    accounts: [
      {
        id: 'acc',
        currency: 'MDL',
        balance,
        is_liability: false,
        is_archived: false,
        available_for_spending: true,
      },
    ],
    nextIncomeDueDate: '2026-10-25',
    budgetReserves: [],
    recurringBills: [],
    scheduledDebtPayments: [],
  })
  return {
    isLoading: false,
    isError: false,
    base: 'MDL',
    today: TODAY,
    horizonEnd: result.horizonEnd,
    nextIncomeDueDate: '2026-10-25',
    hasAccounts: true,
    result,
    upcomingBills: [],
    overdueCount: 0,
    hasVariableRateDue: false,
  }
}

describe('SafeToSpendView — daily allowance', () => {
  it('spreads the result over the days until the next income', async () => {
    await i18n.changeLanguage('en')
    renderWithProviders(<SafeToSpendView data={data('3000.0000')} categories={[]} variant="compact" />)
    expect(screen.getByTestId('safe-to-spend-per-day')).toHaveTextContent(/About MDL\s?200\.00 per day, for 15 days/)
  })

  it('uses Romanian plural forms', async () => {
    await i18n.changeLanguage('ro')
    renderWithProviders(<SafeToSpendView data={data('3000.0000')} categories={[]} variant="compact" />)
    expect(screen.getByTestId('safe-to-spend-per-day')).toHaveTextContent(/pe zi, pentru 15 zile/)
  })

  it('is hidden when there is nothing to spend', async () => {
    await i18n.changeLanguage('en')
    renderWithProviders(<SafeToSpendView data={data('0.0000')} categories={[]} variant="compact" />)
    expect(screen.queryByTestId('safe-to-spend-per-day')).toBeNull()
  })
})
