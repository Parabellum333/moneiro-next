import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { getSupabaseClient } from '@/lib/supabase/client'
import { authService } from './authService'
import {
  clearRecoverySession,
  hasValidRecoverySession,
  markRecoverySession,
} from './recoverySession'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'

interface AuthContextValue {
  status: AuthStatus
  session: Session | null
  user: User | null
  /** True after a password-recovery link established a recovery session. */
  isRecovery: boolean
  /**
   * Ends the recovery grant (Security Gate 5S.4c.2a). Call this once the
   * password has actually been changed, so `/auth/reset-password` cannot be
   * revisited afterward to reuse the same recovery session.
   */
  completeRecovery: () => void
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/**
 * Resolves `isRecovery` for a session: true only when a tab-scoped recovery
 * marker (see recoverySession.ts) exists, has not expired, and belongs to
 * this exact session's user. Any other case — no session, no marker, an
 * expired marker, or a marker for a different user — clears the marker so
 * nothing stale lingers to be reused, and resolves to false.
 */
function resolveRecovery(session: Session | null): boolean {
  const userId = session?.user.id ?? null
  if (hasValidRecoverySession(userId)) return true
  clearRecoverySession()
  return false
}

/**
 * Owns the auth session. The session is restored (getSession) before `status`
 * leaves `loading`, so route guards never flash the wrong page. Session storage
 * and refresh are handled entirely by the Supabase client.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [session, setSession] = useState<Session | null>(null)
  const [isRecovery, setIsRecovery] = useState(false)
  // Tracks the user id this tab last knew about, purely to decide whether an
  // incoming session belongs to a genuinely different user (5S.5a, below).
  const previousUserIdRef = useRef<string | null>(null)

  useEffect(() => {
    const supabase = getSupabaseClient()
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      previousUserIdRef.current = data.session?.user.id ?? null
      setSession(data.session)
      setStatus(data.session ? 'authenticated' : 'unauthenticated')
      // A refresh (cold mount) never re-fires PASSWORD_RECOVERY — the URL's
      // recovery params are already consumed. This is what lets a genuine
      // recovery session survive a reload in the same tab.
      setIsRecovery(resolveRecovery(data.session))
    })

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return
      const nextUserId = next?.user.id ?? null
      const previousUserId = previousUserIdRef.current

      // Security Gate 5S.5a — a signed-out (or switched) user's React Query
      // cache must never remain readable by whoever uses this tab next.
      // `queryClient.clear()` empties both the query cache and the mutation
      // cache (the installed @tanstack/query-core's own implementation), is
      // synchronous and idempotent, and runs here — before `setSession`
      // below — so no component can render with a stale value for whichever
      // user this event is about to hand the tab to.
      //   - SIGNED_OUT always clears.
      //   - TOKEN_REFRESHED never clears — same user, same data, just a new
      //     token.
      //   - Any other event (typically SIGNED_IN) that carries a DIFFERENT
      //     real user than the one this tab previously knew about — e.g. a
      //     direct A→B sign-in with no intervening SIGNED_OUT — clears too,
      //     so B's first render can never show A's cached data.
      //   - A repeated SIGNED_IN for the SAME user (e.g. a token refresh
      //     surfaced as SIGNED_IN, or another tab/device) does not clear.
      const isDifferentUser =
        previousUserId !== null &&
        nextUserId !== null &&
        nextUserId !== previousUserId
      if (event === 'SIGNED_OUT') {
        queryClient.clear()
      } else if (event !== 'TOKEN_REFRESHED' && isDifferentUser) {
        queryClient.clear()
      }
      previousUserIdRef.current = nextUserId

      if (event === 'PASSWORD_RECOVERY' && next?.user) {
        markRecoverySession(next.user.id)
        setIsRecovery(true)
      } else if (event === 'SIGNED_OUT') {
        clearRecoverySession()
        setIsRecovery(false)
      } else {
        setIsRecovery(resolveRecovery(next))
      }
      setSession(next)
      setStatus(next ? 'authenticated' : 'unauthenticated')
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [queryClient])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      isRecovery,
      completeRecovery: () => {
        clearRecoverySession()
        setIsRecovery(false)
      },
      signOut: async () => {
        await authService.signOut()
      },
    }),
    [status, session, isRecovery],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
