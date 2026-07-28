import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ProfileRow } from '@/lib/supabase/database.types'

// Controllable profile-query state shared with the mocked hook.
const state = vi.hoisted(() => ({
  profile: {
    isLoading: false,
    isPending: false,
    isError: false,
    data: undefined as ProfileRow | undefined,
    refetch: vi.fn(),
  },
}))

vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => state.profile,
}))

// Decouple assertions from the active language: t returns its key (same
// convention as HouseholdGate.test.tsx, the sibling gate this mirrors).
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

// Import after mocks are registered.
import { ProfileGate } from './ProfileGate'

const profileRow = (over: Partial<ProfileRow> = {}): ProfileRow => ({
  id: 'u1',
  display_name: null,
  country_code: null,
  fiscal_residence_country_code: null,
  locale: null,
  base_currency: null,
  timezone: null,
  simple_mode: false,
  onboarding_completed: true,
  created_at: '',
  updated_at: '',
  ...over,
})

function renderGate() {
  return render(
    <ProfileGate>{(profile) => <div>PROFILE:{profile.id}</div>}</ProfileGate>,
  )
}

beforeEach(() => {
  state.profile = {
    isLoading: false,
    isPending: false,
    isError: false,
    data: undefined,
    refetch: vi.fn(),
  }
})

describe('ProfileGate (5S.6a)', () => {
  it('required test 5: renders children with the resolved profile once loaded', () => {
    state.profile.data = profileRow()
    renderGate()
    expect(screen.getByText('PROFILE:u1')).toBeInTheDocument()
  })

  it('required test 5: shows a spinner while the profile is still loading', () => {
    state.profile.isPending = true
    renderGate()
    expect(screen.queryByText(/^PROFILE:/)).not.toBeInTheDocument()
    expect(screen.getByText('common:loading')).toBeInTheDocument()
  })

  it('required test 6: shows a localized error message and a retry button on a query error — not a permanent spinner', () => {
    state.profile.isError = true
    renderGate()
    expect(screen.queryByText(/^PROFILE:/)).not.toBeInTheDocument()
    expect(screen.getByText('common:profile.errorTitle')).toBeInTheDocument()
    expect(screen.getByText('common:profile.errorBody')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'common:profile.retry' }),
    ).toBeInTheDocument()
  })

  it('required test 7: the raw Supabase error is never rendered', () => {
    state.profile.isError = true
    // A real PostgREST error, stringified — ProfileGate must never read or
    // display `error` at all.
    ;(state.profile as { error?: unknown }).error = new Error(
      'new row violates row-level security policy for table "profiles" (42501)',
    )
    renderGate()
    expect(document.body.textContent).not.toContain('row-level security')
    expect(document.body.textContent).not.toContain('42501')
  })

  it('required test 8: the retry button is disabled while retry() is in flight', async () => {
    state.profile.isError = true
    let resolveRefetch: (() => void) | undefined
    state.profile.refetch = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveRefetch = () => resolve({ data: profileRow() })
        }),
    ) as typeof state.profile.refetch
    renderGate()

    const retryButton = screen.getByRole('button', { name: 'common:profile.retry' })
    await userEvent.click(retryButton)
    expect(retryButton).toBeDisabled()

    resolveRefetch?.()
    await waitFor(() => expect(retryButton).not.toBeDisabled())
  })

  it('required test 9: a successful retry renders the children', async () => {
    state.profile.isError = true
    state.profile.refetch = vi.fn().mockImplementation(async () => {
      state.profile.isError = false
      state.profile.data = profileRow({ id: 'u2' })
      return { data: state.profile.data }
    }) as typeof state.profile.refetch
    const { rerender } = renderGate()

    await userEvent.click(
      screen.getByRole('button', { name: 'common:profile.retry' }),
    )
    expect(state.profile.refetch).toHaveBeenCalledTimes(1)

    // Simulates the real hook re-rendering this component with fresh state
    // once the underlying query resolves (exactly like a real useQuery would).
    rerender(
      <ProfileGate>{(profile) => <div>PROFILE:{profile.id}</div>}</ProfileGate>,
    )
    expect(screen.getByText('PROFILE:u2')).toBeInTheDocument()
    expect(screen.queryByText('common:profile.errorTitle')).not.toBeInTheDocument()
  })

  it('required test 10: a failed retry keeps the safe error state (no crash, no silent children render)', async () => {
    state.profile.isError = true
    state.profile.refetch = vi
      .fn()
      .mockResolvedValue({ data: undefined }) as typeof state.profile.refetch
    renderGate()

    await userEvent.click(
      screen.getByRole('button', { name: 'common:profile.retry' }),
    )

    expect(state.profile.refetch).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(state.profile.refetch).toHaveResolved())
    expect(screen.getByText('common:profile.errorTitle')).toBeInTheDocument()
    expect(screen.queryByText(/^PROFILE:/)).not.toBeInTheDocument()
  })

  it('required test 11: a legitimately-not-yet-created profile (isPending, no error) is never confused with an error', () => {
    state.profile.isPending = true
    state.profile.isError = false
    renderGate()
    expect(screen.queryByText('common:profile.errorTitle')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'common:profile.retry' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('common:loading')).toBeInTheDocument()
  })
})
