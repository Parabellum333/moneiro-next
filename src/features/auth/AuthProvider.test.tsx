import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AuthChangeEvent } from '@supabase/supabase-js'

type MockSession = { user: { id: string; email: string } } | null

const holder = vi.hoisted(() => ({
  session: null as MockSession,
  signOut: vi.fn().mockResolvedValue({ error: null }),
  unsubscribe: vi.fn(),
  authCallback: null as
    ((event: AuthChangeEvent, session: MockSession) => void) | null,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: () => Promise.resolve({ data: { session: holder.session } }),
      onAuthStateChange: (
        cb: (event: AuthChangeEvent, session: MockSession) => void,
      ) => {
        holder.authCallback = cb
        return { data: { subscription: { unsubscribe: holder.unsubscribe } } }
      },
      signOut: holder.signOut,
    },
  }),
  SupabaseConfigError: class extends Error {},
}))

import { AuthProvider, useAuth } from './AuthProvider'

const RECOVERY_STORAGE_KEY = 'moneiro.auth.recovery'

function Probe() {
  const { status, user, isRecovery, completeRecovery, signOut } = useAuth()
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="email">{user?.email ?? 'none'}</span>
      <span data-testid="recovery">{String(isRecovery)}</span>
      <button onClick={() => void signOut()}>signout</button>
      <button onClick={completeRecovery}>complete-recovery</button>
    </div>
  )
}

/** Fires a real onAuthStateChange event the way the Supabase client would. */
function fireAuthEvent(event: AuthChangeEvent, session: MockSession) {
  act(() => {
    holder.authCallback?.(event, session)
  })
}

function userSession(id: string, email: string): MockSession {
  return { user: { id, email } }
}

beforeEach(() => {
  holder.session = null
  holder.signOut.mockClear()
  holder.authCallback = null
  window.sessionStorage.clear()
})

afterEach(() => {
  window.sessionStorage.clear()
})

describe('AuthProvider', () => {
  it('restores an absent session as unauthenticated', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
    )
    expect(screen.getByTestId('email')).toHaveTextContent('none')
  })

  it('restores an existing session as authenticated', async () => {
    holder.session = { user: { id: 'u1', email: 'user@example.test' } }
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('authenticated'),
    )
    expect(screen.getByTestId('email')).toHaveTextContent('user@example.test')
  })

  it('signs out through the Supabase client', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
    )
    await userEvent.click(screen.getByRole('button', { name: 'signout' }))
    expect(holder.signOut).toHaveBeenCalledOnce()
  })

  // Security Gate 5S.4c.2a — a genuine PASSWORD_RECOVERY event must mark
  // isRecovery true AND persist a tab-scoped marker, so the grant can survive
  // a later refresh (proven in the next test).
  describe('recovery session lifecycle (5S.4c.2a)', () => {
    it('a normal authenticated session (no PASSWORD_RECOVERY, no fake URL params) never grants recovery — required test 8', async () => {
      holder.session = { user: { id: 'u1', email: 'user@example.test' } }
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('authenticated'),
      )
      expect(screen.getByTestId('recovery')).toHaveTextContent('false')
      expect(window.sessionStorage.getItem(RECOVERY_STORAGE_KEY)).toBeNull()
    })

    it('a real PASSWORD_RECOVERY event grants isRecovery and writes a tab-scoped marker — required test 1', async () => {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
      )

      fireAuthEvent('PASSWORD_RECOVERY', userSession('u1', 'user@example.test'))

      await waitFor(() =>
        expect(screen.getByTestId('recovery')).toHaveTextContent('true'),
      )
      const raw = window.sessionStorage.getItem(RECOVERY_STORAGE_KEY)
      expect(raw).toBeTruthy()
      expect(JSON.parse(raw ?? '{}').userId).toBe('u1')
    })

    it('a fresh mount (simulated refresh) recognizes a still-valid same-user marker without a new PASSWORD_RECOVERY event — required test 2', async () => {
      // First mount: real recovery event, as above.
      const first = render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
      )
      fireAuthEvent('PASSWORD_RECOVERY', userSession('u1', 'user@example.test'))
      await waitFor(() =>
        expect(screen.getByTestId('recovery')).toHaveTextContent('true'),
      )
      first.unmount()

      // Second mount: simulates a page refresh in the same tab — Supabase
      // restores the session via getSession() (its own persisted storage),
      // but auth-js does NOT re-fire PASSWORD_RECOVERY on a cold reload. Only
      // the sessionStorage marker (still present, same tab) can recognize it.
      holder.session = { user: { id: 'u1', email: 'user@example.test' } }
      holder.authCallback = null
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('authenticated'),
      )
      expect(screen.getByTestId('recovery')).toHaveTextContent('true')
    })

    it('completeRecovery ends the grant so the route cannot be reused after success — required test 3', async () => {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
      )
      fireAuthEvent('PASSWORD_RECOVERY', userSession('u1', 'user@example.test'))
      await waitFor(() =>
        expect(screen.getByTestId('recovery')).toHaveTextContent('true'),
      )

      await userEvent.click(
        screen.getByRole('button', { name: 'complete-recovery' }),
      )

      expect(screen.getByTestId('recovery')).toHaveTextContent('false')
      expect(window.sessionStorage.getItem(RECOVERY_STORAGE_KEY)).toBeNull()
    })

    it('SIGNED_OUT ends the grant — required test 4', async () => {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
      )
      fireAuthEvent('PASSWORD_RECOVERY', userSession('u1', 'user@example.test'))
      await waitFor(() =>
        expect(screen.getByTestId('recovery')).toHaveTextContent('true'),
      )

      fireAuthEvent('SIGNED_OUT', null)

      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
      )
      expect(screen.getByTestId('recovery')).toHaveTextContent('false')
      expect(window.sessionStorage.getItem(RECOVERY_STORAGE_KEY)).toBeNull()
    })

    it('a marker left by one user never grants recovery to a different user signing in in the same tab — required test 5', async () => {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
      )
      fireAuthEvent('PASSWORD_RECOVERY', userSession('u1', 'user-one@example.test'))
      await waitFor(() =>
        expect(screen.getByTestId('recovery')).toHaveTextContent('true'),
      )

      // A different real user signs in, in the same browser tab.
      fireAuthEvent('SIGNED_IN', userSession('u2', 'user-two@example.test'))

      await waitFor(() =>
        expect(screen.getByTestId('email')).toHaveTextContent(
          'user-two@example.test',
        ),
      )
      expect(screen.getByTestId('recovery')).toHaveTextContent('false')
      // The stale marker (still bound to u1) is cleaned up, not left dangling.
      expect(window.sessionStorage.getItem(RECOVERY_STORAGE_KEY)).toBeNull()
    })

    it('a bogus/expired marker present at mount never grants recovery — required test 7 (fake state)', async () => {
      window.sessionStorage.setItem(
        RECOVERY_STORAGE_KEY,
        JSON.stringify({ userId: 'u1', expiresAt: Date.now() - 1000 }),
      )
      holder.session = { user: { id: 'u1', email: 'user@example.test' } }
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('authenticated'),
      )
      expect(screen.getByTestId('recovery')).toHaveTextContent('false')
      expect(window.sessionStorage.getItem(RECOVERY_STORAGE_KEY)).toBeNull()
    })

    it('never writes to localStorage across a full recovery → refresh → complete lifecycle — required test 10', async () => {
      // window.localStorage is unavailable in this project's Vitest/jsdom
      // environment (Node's experimental global storage without
      // --localstorage-file — confirmed project-wide), so any accidental
      // localStorage access in this code path would throw here rather than
      // silently succeed. The absence of any thrown error across this full
      // lifecycle is itself proof no such access happens; recoverySession.ts
      // additionally has a dedicated static source-scan test for this.
      const first = render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'),
      )
      fireAuthEvent('PASSWORD_RECOVERY', userSession('u1', 'user@example.test'))
      await waitFor(() =>
        expect(screen.getByTestId('recovery')).toHaveTextContent('true'),
      )
      first.unmount()

      holder.session = { user: { id: 'u1', email: 'user@example.test' } }
      holder.authCallback = null
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      )
      await waitFor(() =>
        expect(screen.getByTestId('recovery')).toHaveTextContent('true'),
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'complete-recovery' }),
      )
      expect(screen.getByTestId('recovery')).toHaveTextContent('false')
    })
  })
})
