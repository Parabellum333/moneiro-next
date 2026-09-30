import { describe, expect, it, beforeEach, vi } from 'vitest'
import type { ReactElement } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { ProfileRow } from '@/lib/supabase/database.types'

// Controllable auth/profile state shared with the mocked hooks.
const state = vi.hoisted(() => ({
  auth: { status: 'loading' as 'loading' | 'authenticated' | 'unauthenticated' },
  profile: {
    isLoading: false,
    isPending: false,
    isError: false,
    data: undefined as ProfileRow | undefined,
    refetch: vi.fn(),
  },
}))

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => state.auth,
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => state.profile,
}))

// Import after mocks are registered.
import { OnboardingGuard, ProtectedRoute, PublicOnlyRoute } from './guards'

const profile = (over: Partial<ProfileRow>): ProfileRow => ({
  id: 'u1',
  display_name: null,
  country_code: null,
  fiscal_residence_country_code: null,
  locale: null,
  base_currency: null,
  timezone: null,
  simple_mode: false,
  onboarding_completed: false,
  created_at: '',
  updated_at: '',
  ...over,
})

function RouteProbe({ label }: { label: string }) {
  const location = useLocation()
  return (
    <>
      <div>{label}</div>
      <output data-testid="location-probe">
        {`${location.pathname}${location.search}${location.hash}|${JSON.stringify(location.state)}`}
      </output>
    </>
  )
}

function renderAt(
  path: string,
  guard: ReactElement,
  guardPath: string,
  initialState?: unknown,
) {
  return render(
    <MemoryRouter
      initialEntries={
        initialState === undefined ? [path] : [{ pathname: path, state: initialState }]
      }
    >
      <Routes>
        <Route element={guard}>
          <Route path={guardPath} element={<div>PROTECTED</div>} />
        </Route>
        <Route path="/auth/sign-in" element={<RouteProbe label="SIGNIN" />} />
        <Route path="/onboarding" element={<RouteProbe label="ONBOARDING" />} />
        <Route path="/app/today" element={<RouteProbe label="TODAY" />} />
        <Route path="/app/money/:accountId" element={<RouteProbe label="DETAIL" />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  state.auth = { status: 'loading' }
  state.profile = {
    isLoading: false,
    isPending: false,
    isError: false,
    data: undefined,
    refetch: vi.fn(),
  }
})

describe('ProtectedRoute', () => {
  it('redirects unauthenticated users to sign-in', () => {
    state.auth = { status: 'unauthenticated' }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.getByText('SIGNIN')).toBeInTheDocument()
  })

  it('carries the complete protected deep link through sign-in', () => {
    state.auth = { status: 'unauthenticated' }
    renderAt(
      '/app/money/account-1?tab=activity#transaction-2',
      <ProtectedRoute />,
      '/app/money/:accountId',
    )

    expect(screen.getByText('SIGNIN')).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '"returnTo":"/app/money/account-1?tab=activity#transaction-2"',
    )
  })

  it('sends authenticated but not-onboarded users to onboarding', () => {
    state.auth = { status: 'authenticated' }
    state.profile = {
      ...state.profile,
      data: profile({ onboarding_completed: false }),
    }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.getByText('ONBOARDING')).toBeInTheDocument()
  })

  it('carries the protected deep link through incomplete onboarding', () => {
    state.auth = { status: 'authenticated' }
    state.profile = {
      ...state.profile,
      data: profile({ onboarding_completed: false }),
    }
    renderAt(
      '/app/money/account-1?tab=activity#transaction-2',
      <ProtectedRoute />,
      '/app/money/:accountId',
    )

    expect(screen.getByText('ONBOARDING')).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '"returnTo":"/app/money/account-1?tab=activity#transaction-2"',
    )
  })

  it('renders the app for authenticated, onboarded users', () => {
    state.auth = { status: 'authenticated' }
    state.profile = {
      ...state.profile,
      data: profile({ onboarding_completed: true }),
    }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.getByText('PROTECTED')).toBeInTheDocument()
  })

  it('shows no wrong page while the session is still loading', () => {
    state.auth = { status: 'loading' }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.queryByText('SIGNIN')).not.toBeInTheDocument()
    expect(screen.queryByText('PROTECTED')).not.toBeInTheDocument()
  })

  // Security Gate 5S.6a — a profile query error must never leave the user
  // stuck in a permanent spinner, and must never be confused with "not
  // onboarded yet" (which would wrongly redirect to /onboarding).
  describe('profile query error & retry (5S.6a)', () => {
    it('shows a retryable error, not a permanent spinner or a redirect, on a profile query error', () => {
      state.auth = { status: 'authenticated' }
      state.profile = { ...state.profile, isError: true }
      renderAt('/app', <ProtectedRoute />, '/app')

      expect(screen.queryByText('PROTECTED')).not.toBeInTheDocument()
      expect(screen.queryByText('ONBOARDING')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    it('never shows a raw Supabase error message', () => {
      state.auth = { status: 'authenticated' }
      state.profile = {
        ...state.profile,
        isError: true,
        // Simulates what a real PostgREST/Supabase error looks like when
        // stringified — this must never reach the DOM.
        error: new Error(
          'permission denied for table profiles (PGRST301)',
        ) as unknown,
      } as typeof state.profile
      renderAt('/app', <ProtectedRoute />, '/app')

      expect(document.body.textContent).not.toContain('permission denied')
      expect(document.body.textContent).not.toContain('PGRST301')
    })

    it('disables the retry button while a retry is in flight, and re-enables it after', async () => {
      state.auth = { status: 'authenticated' }
      let resolveRefetch: (() => void) | undefined
      state.profile = {
        ...state.profile,
        isError: true,
        refetch: vi.fn(
          () =>
            new Promise((resolve) => {
              resolveRefetch = () =>
                resolve({ data: profile({ onboarding_completed: true }) })
            }),
        ),
      }
      renderAt('/app', <ProtectedRoute />, '/app')

      const retryButton = screen.getByRole('button', { name: 'Try again' })
      await userEvent.click(retryButton)
      expect(retryButton).toBeDisabled()

      resolveRefetch?.()
      await waitFor(() => expect(retryButton).not.toBeDisabled())
    })

    it('a legitimately-not-yet-created profile (no error, just not loaded yet) shows loading, not the error state', () => {
      state.auth = { status: 'authenticated' }
      state.profile = {
        ...state.profile,
        isError: false,
        isPending: true,
        data: undefined,
      }
      renderAt('/app', <ProtectedRoute />, '/app')

      expect(
        screen.queryByRole('button', { name: 'Try again' }),
      ).not.toBeInTheDocument()
      expect(screen.queryByText('PROTECTED')).not.toBeInTheDocument()
    })
  })
})

describe('OnboardingGuard', () => {
  it('redirects already-onboarded users to the app', () => {
    state.auth = { status: 'authenticated' }
    state.profile = {
      ...state.profile,
      data: profile({ onboarding_completed: true }),
    }
    renderAt('/onboarding', <OnboardingGuard />, '/onboarding')
    expect(screen.getByText('TODAY')).toBeInTheDocument()
  })

  it('renders onboarding for not-onboarded users', () => {
    state.auth = { status: 'authenticated' }
    state.profile = {
      ...state.profile,
      data: profile({ onboarding_completed: false }),
    }
    renderAt('/onboarding', <OnboardingGuard />, '/onboarding')
    expect(screen.getByText('PROTECTED')).toBeInTheDocument()
  })

  it('returns an already-onboarded user to the preserved deep link', () => {
    state.auth = { status: 'authenticated' }
    state.profile = {
      ...state.profile,
      data: profile({ onboarding_completed: true }),
    }
    renderAt(
      '/onboarding',
      <OnboardingGuard />,
      '/onboarding',
      { returnTo: '/app/money/account-1?tab=activity#transaction-2' },
    )

    expect(screen.getByText('DETAIL')).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '/app/money/account-1?tab=activity#transaction-2',
    )
  })
})

describe('PublicOnlyRoute', () => {
  it('keeps signed-out users on the auth page', () => {
    state.auth = { status: 'unauthenticated' }
    renderAt('/auth/sign-in', <PublicOnlyRoute />, '/auth/sign-in')
    expect(screen.getByText('PROTECTED')).toBeInTheDocument()
  })

  it('redirects authenticated users away from auth pages', () => {
    state.auth = { status: 'authenticated' }
    renderAt('/auth/sign-in', <PublicOnlyRoute />, '/auth/sign-in')
    expect(screen.getByText('TODAY')).toBeInTheDocument()
  })

  it('returns authenticated users to a preserved application deep link', () => {
    state.auth = { status: 'authenticated' }
    renderAt(
      '/auth/sign-in',
      <PublicOnlyRoute />,
      '/auth/sign-in',
      { returnTo: '/app/money/account-1?tab=activity#transaction-2' },
    )

    expect(screen.getByText('DETAIL')).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '/app/money/account-1?tab=activity#transaction-2',
    )
  })

  it('rejects an external return destination instead of opening a redirect', () => {
    state.auth = { status: 'authenticated' }
    renderAt(
      '/auth/sign-in',
      <PublicOnlyRoute />,
      '/auth/sign-in',
      { returnTo: 'https://example.com/collect' },
    )

    expect(screen.getByText('TODAY')).toBeInTheDocument()
  })
})
