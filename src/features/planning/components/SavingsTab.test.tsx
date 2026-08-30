import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

const state = vi.hoisted(() => ({
  loading: false,
  error: false,
  refetch: vi.fn(),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [], isLoading: state.loading, isError: state.error, refetch: state.refetch }),
  useSavings: () => ({ data: [], isLoading: state.loading, isError: state.error, refetch: state.refetch }),
  useHouseholdRole: () => ({ data: 'owner', isLoading: state.loading, isError: state.error, refetch: state.refetch }),
  useArchiveSavings: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../usePlanning', () => ({
  useArchiveSavingsInterest: () => ({ mutate: vi.fn(), isError: false, isPending: false }),
  useRestoreSavingsInterest: () => ({ mutate: vi.fn(), isError: false, isPending: false }),
}))

vi.mock('../usePlanningHistory', () => ({
  useSavingsInterestTotals: () => ({ data: [], isLoading: state.loading, isError: state.error, refetch: state.refetch }),
  useSavingsInterestEventsPage: () => ({
    rows: [], isLoading: false, isError: false, isNextPageError: false,
    hasNextPage: false, isFetchingNextPage: false, endReached: true,
    fetchNextPage: vi.fn(), retry: vi.fn(),
  }),
  useSavingsRatePeriodsPage: () => ({
    rows: [], isLoading: false, isError: false, isNextPageError: false,
    isFetchingNextPage: false, endReached: true, fetchNextPage: vi.fn(), retry: vi.fn(),
  }),
}))

import { SavingsTab } from './SavingsTab'

const renderTab = () => renderWithProviders(<SavingsTab />)

beforeEach(() => {
  state.loading = false
  state.error = false
  state.refetch.mockReset()
})

describe('SavingsTab — Gate 32 truthful states', () => {
  it('does not present an empty savings list while required reads are loading', () => {
    state.loading = true
    renderTab()
    expect(screen.queryByText('savings:savings.empty')).not.toBeInTheDocument()
  })

  it('does not present a failed read as empty and retries every dependency', async () => {
    state.error = true
    renderTab()
    expect(screen.queryByText('savings:savings.empty')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(state.refetch).toHaveBeenCalledTimes(4)
  })
})
