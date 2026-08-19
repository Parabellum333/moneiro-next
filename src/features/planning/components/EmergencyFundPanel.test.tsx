import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { SavingsGoalView } from '../model'
import type { EssentialSpendState } from '../useEssentialSpend'

/**
 * Gate 9b-e-d-b. The two behaviours under test are the two findings:
 *
 *   F-9b-e-1 — the panel must not read the capped transactions list at all.
 *              The first test proves the module is never even called; the
 *              arithmetic that replaced it is proved in real PostgreSQL by
 *              `supabase/tests/emergency_fund_essential_spend.test.sql`.
 *   F-9b-e-3 — money must be labelled with the currency the aggregate reports,
 *              and a goal denominated in anything else must not produce a
 *              cross-currency deficit, progress or months-of-cover figure.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const mockUseTransactions = vi.fn(() => ({ data: [] }))
vi.mock('@/features/finance/useFinance', () => ({
  useCategories: () => ({ data: [category] }),
  useTransactions: () => mockUseTransactions(),
}))

vi.mock('../usePlanning', () => ({
  useSetCategoryEssential: () => ({ mutate: vi.fn(), isPending: false }),
}))

const mockRefetch = vi.fn()
const mockUseEssentialSpend = vi.fn<() => EssentialSpendState>()
vi.mock('../useEssentialSpend', () => ({
  useEssentialSpend: () => mockUseEssentialSpend(),
}))

const mockFormatMoney = vi.fn((v: string, currency: string, _locale?: string) => `${v} ${currency}`)
vi.mock('@/features/finance/money', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/finance/money')>()
  return { ...actual, formatMoney: (v: string, c: string, l: string) => mockFormatMoney(v, c, l) }
})

import { EmergencyFundPanel } from './EmergencyFundPanel'

const category = { id: 'c1', kind: 'expense', is_essential: true, is_archived: false }
const goal = { id: 'g1', currency: 'RON', emergency_months: 6 } as SavingsGoalView

const WINDOW = { since: '2026-05-20', until: '2026-08-19', months: 3 }

function state(over: Partial<EssentialSpendState> = {}): EssentialSpendState {
  return {
    data: {
      baseCurrency: 'RON',
      clearedTotal: '3600.0000',
      pendingTotal: '0.0000',
      clearedCount: 42,
      pendingCount: 0,
      unconvertedCount: 0,
      since: WINDOW.since,
      until: WINDOW.until,
    },
    window: WINDOW,
    isLoading: false,
    isError: false,
    isStaleError: false,
    error: null,
    refetch: mockRefetch,
    ...over,
  }
}

/** The rendered value of a `<Row>` by its label key. */
function rowValue(labelKey: string): string | null | undefined {
  return screen.getByText(labelKey).nextSibling?.textContent
}

describe('EmergencyFundPanel', () => {
  beforeEach(() => {
    mockUseTransactions.mockClear()
    mockRefetch.mockClear()
    mockFormatMoney.mockClear()
    mockUseEssentialSpend.mockReset().mockReturnValue(state())
  })

  describe('F-9b-e-1 — the capped transactions list is gone', () => {
    it('never reads useTransactions()', () => {
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(mockUseTransactions).not.toHaveBeenCalled()
    })

    it('averages the aggregate total over the window months the hook reports', () => {
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      // 3600 / 3 months.
      expect(rowValue('savings:emergency.monthly')).toBe('1200.0000 RON')
      expect(rowValue('savings:emergency.target')).toBe('7200.0000 RON') // × 6
    })

    it('divides by the window it was given, not by a constant', () => {
      mockUseEssentialSpend.mockReturnValue(state({ window: { ...WINDOW, months: 6 } }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(rowValue('savings:emergency.monthly')).toBe('600.0000 RON')
    })

    it('discloses the exact window and how many cleared rows it covers', () => {
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(rowValue('savings:emergency.windowLabel')).toBe('savings:emergency.windowRange')
      expect(screen.getByText(/savings:emergency\.basedOn/)).toBeTruthy()
    })
  })

  describe('F-9b-e-3 — currency', () => {
    it('labels every figure with the currency the aggregate reports, not the goal currency', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, baseCurrency: 'RON' },
      }))
      render(<EmergencyFundPanel goal={{ ...goal, currency: 'RON' } as SavingsGoalView} current="0" canWrite={false} />)
      for (const call of mockFormatMoney.mock.calls) {
        expect(call[1]).toBe('RON')
      }
    })

    it('formats in the base currency even though the goal says otherwise', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, baseCurrency: 'RON' },
      }))
      render(<EmergencyFundPanel goal={{ ...goal, currency: 'EUR' } as SavingsGoalView} current="0" canWrite={false} />)
      // The old code passed goal.currency here and printed RON amounts as EUR.
      expect(mockFormatMoney.mock.calls.every((c) => c[1] === 'RON')).toBe(true)
    })

    it('states the incompatibility when the goal is in another currency', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, baseCurrency: 'RON' },
      }))
      render(<EmergencyFundPanel goal={{ ...goal, currency: 'EUR' } as SavingsGoalView} current="500" canWrite={false} />)
      expect(screen.getByText('savings:emergency.currencyMismatchTitle')).toBeTruthy()
    })

    it('computes no cross-currency deficit, progress or months of cover', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, baseCurrency: 'RON' },
      }))
      render(<EmergencyFundPanel goal={{ ...goal, currency: 'EUR' } as SavingsGoalView} current="500" canWrite={false} />)
      expect(screen.queryByText('savings:emergency.deficit')).toBeNull()
      expect(screen.queryByText('savings:emergency.current')).toBeNull()
      expect(screen.queryByText('savings:emergency.monthsCovered')).toBeNull()
    })

    it('never lets the mismatched current amount reach the formatter', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, baseCurrency: 'RON' },
      }))
      render(<EmergencyFundPanel goal={{ ...goal, currency: 'EUR' } as SavingsGoalView} current="500" canWrite={false} />)
      expect(mockFormatMoney.mock.calls.some((c) => c[0] === '500.0000')).toBe(false)
    })

    it('shows the full set of figures when the currencies do agree', () => {
      render(<EmergencyFundPanel goal={goal} current="2400" canWrite={false} />)
      expect(rowValue('savings:emergency.current')).toBe('2400.0000 RON')
      expect(rowValue('savings:emergency.deficit')).toBe('4800.0000 RON') // 7200 − 2400
      // Gate 9b-e-d-b.1 — presentation is at most two decimals with the
      // trailing zeros dropped; the scale-4 value stays exact internally.
      expect(rowValue('savings:emergency.monthsCovered')).toBe('2')
      expect(screen.queryByText('savings:emergency.currencyMismatchTitle')).toBeNull()
    })
  })

  describe('load states', () => {
    it('shows a loading line and no figures while the summary is in flight', () => {
      mockUseEssentialSpend.mockReturnValue(state({ data: null, isLoading: true }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.getByText('savings:emergency.loading')).toBeTruthy()
      expect(screen.queryByText('savings:emergency.monthly')).toBeNull()
    })

    it('never claims "insufficient history" while it is still loading', () => {
      mockUseEssentialSpend.mockReturnValue(state({ data: null, isLoading: true }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.queryByText('savings:emergency.insufficient')).toBeNull()
    })

    it('reports a first-load failure as a failure, with a retry', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: null, isLoading: false, isError: true, error: new Error('boom'),
      }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.getByText('savings:emergency.loadError')).toBeTruthy()
      expect(screen.queryByText('savings:emergency.monthly')).toBeNull()
      screen.getByText('common:retry').click()
      expect(mockRefetch).toHaveBeenCalledTimes(1)
    })

    it('never shows a fabricated zero when the load failed', () => {
      mockUseEssentialSpend.mockReturnValue(state({ data: null, isError: true }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.queryByText('savings:emergency.target')).toBeNull()
    })

    it('keeps the last valid figures on a REFETCH failure, flagged but not as an error', () => {
      mockUseEssentialSpend.mockReturnValue(state({ isStaleError: true, error: new Error('later') }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.getByText('savings:emergency.staleError')).toBeTruthy()
      expect(screen.queryByText('savings:emergency.loadError')).toBeNull()
      expect(rowValue('savings:emergency.monthly')).toBe('1200.0000 RON')
    })
  })

  describe('disclosure', () => {
    it('flags insufficient history when nothing cleared', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, clearedTotal: '0.0000', clearedCount: 0 },
      }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.getByText('savings:emergency.insufficient')).toBeTruthy()
    })

    it('reports unconverted rows without summing them', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, unconvertedCount: 4 },
      }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.getByText('savings:emergency.unconverted')).toBeTruthy()
      expect(rowValue('savings:emergency.monthly')).toBe('1200.0000 RON')
    })

    it('shows pending separately and keeps it out of the average', () => {
      mockUseEssentialSpend.mockReturnValue(state({
        data: { ...state().data!, pendingTotal: '900.0000', pendingCount: 3 },
      }))
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(rowValue('savings:emergency.pending')).toBe('900.0000 RON')
      expect(rowValue('savings:emergency.monthly')).toBe('1200.0000 RON')
    })

    it('hides the pending row when there is nothing pending', () => {
      render(<EmergencyFundPanel goal={goal} current="0" canWrite={false} />)
      expect(screen.queryByText('savings:emergency.pending')).toBeNull()
    })
  })
})
