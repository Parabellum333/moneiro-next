import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { SavingsGoalView } from '../model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const mockUseTransactions = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useCategories: () => ({ data: [category] }),
  useTransactions: () => mockUseTransactions(),
}))

vi.mock('../usePlanning', () => ({
  useSetCategoryEssential: () => ({ mutate: vi.fn(), isPending: false }),
}))

const mockUseProfileToday = vi.fn(() => '2026-07-10')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

import { EmergencyFundPanel } from './EmergencyFundPanel'

const category = { id: 'c1', kind: 'expense', is_essential: true, is_archived: false }

const goal = { id: 'g1', currency: 'RON', emergency_months: 6 } as SavingsGoalView

// Older than a ~90-day window anchored on 2026-07-10, but inside one anchored
// on 2026-01-15 — a essential-expense transaction with `occurred_at` exactly
// in that straddling range, so which "today" is used genuinely changes what
// gets averaged.
const straddlingTx = {
  type: 'expense', is_archived: false, occurred_at: '2025-12-01',
  category_id: 'c1', base_amount: '300', status: 'cleared',
}
// Always inside both windows (no upper bound on the filter — only >= since).
const recentTx = {
  type: 'expense', is_archived: false, occurred_at: '2026-06-15',
  category_id: 'c1', base_amount: '150', status: 'cleared',
}

describe('EmergencyFundPanel — Premium 1.0 Gate 1b (90-day window from useProfileToday())', () => {
  beforeEach(() => {
    mockUseTransactions.mockReset().mockReturnValue({ data: [straddlingTx, recentTx] })
    mockUseProfileToday.mockReset().mockReturnValue('2026-07-10')
  })

  it('excludes a transaction older than 90 days from useProfileToday() and includes one inside it', () => {
    mockUseProfileToday.mockReturnValue('2026-07-10')
    const { unmount } = render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
    const nearWindowValue = screen.getByText('savings:emergency.monthly').nextSibling?.textContent
    unmount()

    // A "today" 90+ days further back pulls the straddling transaction back
    // inside the window (the filter has no upper bound, only `>= since`).
    mockUseProfileToday.mockReturnValue('2026-01-15')
    render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
    const widerWindowValue = screen.getByText('savings:emergency.monthly').nextSibling?.textContent

    expect(nearWindowValue).toBeTruthy()
    expect(widerWindowValue).toBeTruthy()
    expect(nearWindowValue).not.toBe(widerWindowValue)
  })

  it('the existing filtering logic itself is unchanged — only essential, non-archived, expense transactions are considered', () => {
    const nonEssentialCategoryTx = {
      type: 'expense', is_archived: false, occurred_at: '2026-06-20',
      category_id: 'not-essential', base_amount: '999', status: 'cleared',
    }
    const archivedTx = {
      type: 'expense', is_archived: true, occurred_at: '2026-06-20',
      category_id: 'c1', base_amount: '999', status: 'cleared',
    }
    const incomeTx = {
      type: 'income', is_archived: false, occurred_at: '2026-06-20',
      category_id: 'c1', base_amount: '999', status: 'cleared',
    }
    mockUseTransactions.mockReturnValue({ data: [recentTx, nonEssentialCategoryTx, archivedTx, incomeTx] })

    render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
    // Only `recentTx` (150) should count — none of the three '999' fixtures
    // (wrong category, archived, or non-expense) should move the average.
    const value = screen.getByText('savings:emergency.monthly').nextSibling?.textContent
    expect(value).not.toMatch(/999/)
  })
})
