import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Controllable household-query state shared with the mocked hook.
const state = vi.hoisted(() => ({
  household: {
    isError: false,
    isPending: false,
    isLoading: false,
    data: undefined as string | undefined,
    refetch: vi.fn(),
  },
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => state.household,
}))

// Decouple assertions from the active language: t returns its key.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

// Import after mocks are registered.
import { HouseholdGate } from './HouseholdGate'

function renderGate() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const invalidateSpy = vi.spyOn(client, 'invalidateQueries')
  render(
    <QueryClientProvider client={client}>
      <HouseholdGate>
        <div>APP CONTENT</div>
      </HouseholdGate>
    </QueryClientProvider>,
  )
  return { invalidateSpy }
}

beforeEach(() => {
  state.household = {
    isError: false,
    isPending: false,
    isLoading: false,
    data: undefined,
    refetch: vi.fn(),
  }
})

describe('HouseholdGate', () => {
  it('renders the app content once the household is ready', () => {
    state.household.data = 'household-1'
    renderGate()
    expect(screen.getByText('APP CONTENT')).toBeInTheDocument()
  })

  it('shows a spinner while the household is still loading', () => {
    state.household.isPending = true
    renderGate()
    expect(screen.queryByText('APP CONTENT')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toBeInTheDocument()
    // Gate 7a — a real sr-only <h1> is present during this pending state
    // (the page otherwise has no level-1 heading yet, since <Outlet/> has
    // not mounted): both it and the spinner's own sr-only label reuse the
    // same 'common:loading' copy, so two elements legitimately match here.
    expect(screen.getAllByText('common:loading')).toHaveLength(2)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('common:loading')
  })

  it('shows a real, retryable error (no permanent skeleton, no SQL details) on failure', () => {
    state.household.isError = true
    renderGate()
    expect(screen.queryByText('APP CONTENT')).not.toBeInTheDocument()
    expect(screen.getByText('common:household.errorTitle')).toBeInTheDocument()
    expect(screen.getByText('common:household.errorBody')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'common:household.retry' }),
    ).toBeInTheDocument()
  })

  it('retries once on click and refetches dependent data on success', async () => {
    state.household.isError = true
    state.household.refetch = vi.fn().mockResolvedValue({ data: 'household-1' })
    const { invalidateSpy } = renderGate()

    await userEvent.click(
      screen.getByRole('button', { name: 'common:household.retry' }),
    )

    // Exactly one retry per click — no retry loop.
    expect(state.household.refetch).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['accounts'] })
    })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['categories'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['transactions'] })
  })

  it('does not refetch dependent data when the retry itself fails', async () => {
    state.household.isError = true
    state.household.refetch = vi.fn().mockResolvedValue({ data: undefined })
    const { invalidateSpy } = renderGate()

    await userEvent.click(
      screen.getByRole('button', { name: 'common:household.retry' }),
    )

    expect(state.household.refetch).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(state.household.refetch).toHaveResolved())
    expect(invalidateSpy).not.toHaveBeenCalled()
  })
})
