import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/features/auth/AuthProvider'
import { FullScreenLoader } from './FullScreenLoader'
import { ProfileGate } from './ProfileGate'
import { appReturnToFromState, safeAppReturnTo } from './returnTo'

/**
 * `/app/*` — requires an authenticated user with completed onboarding.
 * The session is resolved before any redirect, so no wrong-page flash occurs.
 * Profile loading/error/retry is centralized in `ProfileGate` (5S.6a) — a
 * query failure shows a real, retryable error instead of a permanent
 * spinner, and is never confused with "not onboarded yet".
 */
export function ProtectedRoute() {
  const { status } = useAuth()
  const location = useLocation()
  const returnTo =
    safeAppReturnTo(`${location.pathname}${location.search}${location.hash}`) ??
    '/app/today'

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'unauthenticated') {
    return <Navigate to="/auth/sign-in" replace state={{ returnTo }} />
  }

  return (
    <ProfileGate>
      {(profile) =>
        profile.onboarding_completed ? (
          <Outlet />
        ) : (
          <Navigate to="/onboarding" replace state={{ returnTo }} />
        )
      }
    </ProfileGate>
  )
}

/** `/onboarding` — authenticated users who have not finished onboarding. */
export function OnboardingGuard() {
  const { status } = useAuth()
  const location = useLocation()
  const returnTo = appReturnToFromState(location.state)

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'unauthenticated') {
    return (
      <Navigate
        to="/auth/sign-in"
        replace
        state={returnTo ? { returnTo } : undefined}
      />
    )
  }

  return (
    <ProfileGate>
      {(profile) =>
        profile.onboarding_completed ? (
          <Navigate to={returnTo ?? '/app/today'} replace />
        ) : (
          <Outlet />
        )
      }
    </ProfileGate>
  )
}

/**
 * Auth entry pages (sign-in / sign-up / forgot-password). An already
 * authenticated visitor is sent into the app; ProtectedRoute then routes them
 * on to onboarding if it is still incomplete.
 */
export function PublicOnlyRoute() {
  const { status } = useAuth()
  const location = useLocation()
  const returnTo = appReturnToFromState(location.state)

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'authenticated') {
    return <Navigate to={returnTo ?? '/app/today'} replace />
  }

  return <Outlet />
}
