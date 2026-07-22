import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '@/features/auth/AuthProvider'
import { useProfile } from '@/features/profile/useProfile'
import { FullScreenLoader } from './FullScreenLoader'

/**
 * `/app/*` — requires an authenticated user with completed onboarding.
 * The session is resolved before any redirect, so no wrong-page flash occurs.
 */
export function ProtectedRoute() {
  const { status } = useAuth()
  const profile = useProfile()

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'unauthenticated')
    return <Navigate to="/auth/sign-in" replace />

  if (profile.isLoading || profile.isPending) return <FullScreenLoader />
  if (profile.isError) return <FullScreenLoader />
  if (!profile.data.onboarding_completed)
    return <Navigate to="/onboarding" replace />

  return <Outlet />
}

/** `/onboarding` — authenticated users who have not finished onboarding. */
export function OnboardingGuard() {
  const { status } = useAuth()
  const profile = useProfile()

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'unauthenticated')
    return <Navigate to="/auth/sign-in" replace />

  if (profile.isLoading || profile.isPending) return <FullScreenLoader />
  if (profile.isError) return <FullScreenLoader />
  if (profile.data.onboarding_completed)
    return <Navigate to="/app/today" replace />

  return <Outlet />
}

/**
 * Auth entry pages (sign-in / sign-up / forgot-password). An already
 * authenticated visitor is sent into the app; ProtectedRoute then routes them
 * on to onboarding if it is still incomplete.
 */
export function PublicOnlyRoute() {
  const { status } = useAuth()

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'authenticated')
    return <Navigate to="/app/today" replace />

  return <Outlet />
}
