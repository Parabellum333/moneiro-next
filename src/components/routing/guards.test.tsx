import { describe, expect, it, beforeEach, vi } from 'vitest'
import type { ReactElement } from 'react'
import { render, screen } from '@testing-library/react'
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
  state.profile = { isLoading: false, isPending: false, isError: false, data: undefined }
})

describe('ProtectedRoute', () => {
  it('redirects unauthenticated users to sign-in', () => {
    state.auth = { status: 'unauthenticated' }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.getByText('SIGNIN')).toBeInTheDocument()
  })

  it('sends authenticated but not-onboarded users to onboarding', () => {
    state.auth = { status: 'authenticated' }
    state.profile = { ...state.profile, data: profile({ onboarding_completed: false }) }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.getByText('ONBOARDING')).toBeInTheDocument()
  })

  it('renders the app for authenticated, onboarded users', () => {
    state.auth = { status: 'authenticated' }
    state.profile = { ...state.profile, data: profile({ onboarding_completed: true }) }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.getByText('PROTECTED')).toBeInTheDocument()
  })

  it('shows no wrong page while the session is still loading', () => {
    state.auth = { status: 'loading' }
    renderAt('/app', <ProtectedRoute />, '/app')
    expect(screen.queryByText('SIGNIN')).not.toBeInTheDocument()
    expect(screen.queryByText('PROTECTED')).not.toBeInTheDocument()
  })
})

describe('OnboardingGuard', () => {
  it('redirects already-onboarded users to the app', () => {
    state.auth = { status: 'authenticated' }
    state.profile = { ...state.profile, data: profile({ onboarding_completed: true }) }
    renderAt('/onboarding', <OnboardingGuard />, '/onboarding')
    expect(screen.getByText('TODAY')).toBeInTheDocument()
  })

  it('renders onboarding for not-onboarded users', () => {
    state.auth = { status: 'authenticated' }
    state.profile = { ...state.profile, data: profile({ onboarding_completed: false }) }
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
