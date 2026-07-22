import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const holder = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string } } | null,
  signOut: vi.fn().mockResolvedValue({ error: null }),
  unsubscribe: vi.fn(),
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: () => Promise.resolve({ data: { session: holder.session } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: holder.unsubscribe } },
      }),
      signOut: holder.signOut,
    },
  }),
  SupabaseConfigError: class extends Error {},
}))

import { AuthProvider, useAuth } from './AuthProvider'

function Probe() {
  const { status, user, signOut } = useAuth()
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="email">{user?.email ?? 'none'}</span>
      <button onClick={() => void signOut()}>signout</button>
    </div>
  )
}

beforeEach(() => {
  holder.session = null
  holder.signOut.mockClear()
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
})
