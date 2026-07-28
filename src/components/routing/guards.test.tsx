import { describe, expect, it, beforeEach, vi } from 'vitest'
import type { ReactElement } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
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

function renderAt(path: string, guard: ReactElement, guardPath: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={guard}>
          <Route path={guardPath} element={<div>PROTECTED</div>} />
        </Route>
        <Route path="/auth/sign-in" element={<div>SIGNIN</div>} />
        <Route path="/onboarding" element={<div>ONBOARDING</div>} />
        <Route path="/app/today" element={<div>TODAY</div>} />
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

  it('sends authenticated but not-onboarded users to onboarding', () => {
    state.auth = { status: 'authenticated' }
    state.profile = {
      ...state.profile,
      data: profile({ onboarding_completed: false }),
    }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.getByText('ONBOARDING')).toBeInTheDocument()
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
})
