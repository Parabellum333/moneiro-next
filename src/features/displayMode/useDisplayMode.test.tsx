import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { ProfileRow, ProfileUpdate } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 12-b — the mode hook's contract.
 *
 * The two things this file exists to prove are the two the previous
 * implementation got wrong: the write carries EXACTLY `simple_mode` and
 * nothing else (finding F-12-1), and the control follows the stored value
 * rather than a copy taken once at mount.
 */

const mockUser = vi.hoisted(() => ({ current: { id: 'user-1' } as { id: string } | null }))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ user: mockUser.current }) }))

const mockEnsureProfile = vi.fn<(userId: string) => Promise<ProfileRow>>()
const mockUpdateProfile = vi.fn<(userId: string, patch: ProfileUpdate) => Promise<ProfileRow>>()
vi.mock('@/features/profile/profileService', () => ({
  ensureProfile: (userId: string) => mockEnsureProfile(userId),
  updateProfile: (userId: string, patch: ProfileUpdate) => mockUpdateProfile(userId, patch),
}))

const { useDisplayMode } = await import('./useDisplayMode')
const { profileQueryKey } = await import('@/features/profile/useProfile')

function row(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: 'user-1',
    display_name: 'Ana',
    country_code: 'RO',
    fiscal_residence_country_code: 'RO',
    locale: 'ro',
    base_currency: 'RON',
    timezone: 'Europe/Bucharest',
    simple_mode: false,
    onboarding_completed: true,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}
function wrapper(qc: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  }
}

async function mount(qc: QueryClient) {
  const view = renderHook(() => useDisplayMode(), { wrapper: wrapper(qc) })
  await waitFor(() => expect(mockEnsureProfile).toHaveBeenCalled())
  return view
}

beforeEach(() => {
  mockUser.current = { id: 'user-1' }
  mockEnsureProfile.mockReset()
  mockUpdateProfile.mockReset()
  mockEnsureProfile.mockResolvedValue(row())
  mockUpdateProfile.mockImplementation(async (_id, patch) => row(patch as Partial<ProfileRow>))
})

describe('the mode comes from profiles.simple_mode', () => {
  it('reads Advanced from simple_mode: false', async () => {
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))
    expect(result.current.isAdvanced).toBe(true)
  })

  it('reads Simple from simple_mode: true', async () => {
    mockEnsureProfile.mockResolvedValue(row({ simple_mode: true }))
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('simple'))
    expect(result.current.isSimple).toBe(true)
  })

  it('touches no browser storage — the profile is the only source', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))
    act(() => result.current.setMode('simple'))
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled())
    for (const call of [...setItem.mock.calls, ...getItem.mock.calls]) {
      expect(String(call[0])).not.toMatch(/mode|simple|advanced/i)
    }
    setItem.mockRestore()
    getItem.mockRestore()
  })
})

describe('switching writes exactly one field (F-12-1)', () => {
  it('sends only simple_mode', async () => {
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))

    act(() => result.current.setMode('simple'))
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledTimes(1))

    const patch = mockUpdateProfile.mock.calls[0]![1]
    expect(patch).toEqual({ simple_mode: true })
    // Named explicitly, because these are the five that used to ride along.
    for (const field of [
      'display_name',
      'country_code',
      'fiscal_residence_country_code',
      'base_currency',
      'timezone',
      'locale',
      'onboarding_completed',
    ]) {
      expect(patch).not.toHaveProperty(field)
    }
    expect(Object.keys(patch)).toHaveLength(1)
  })

  it('fires exactly one mutation per switch', async () => {
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))
    act(() => result.current.setMode('simple'))
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledTimes(1))
    expect(mockUpdateProfile).toHaveBeenCalledTimes(1)
  })

  it('choosing the mode you are already in writes nothing at all', async () => {
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))
    act(() => result.current.setMode('advanced'))
    expect(mockUpdateProfile).not.toHaveBeenCalled()
  })
})

describe('the control never shows a mode the account is not in', () => {
  it('applies immediately, before the server answers', async () => {
    let resolve!: (r: ProfileRow) => void
    mockUpdateProfile.mockImplementation(() => new Promise<ProfileRow>((r) => (resolve = r)))
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))

    act(() => result.current.setMode('simple'))
    expect(result.current.mode).toBe('simple') // no await — that is the point

    // The mutationFn runs in a microtask, so wait for it before resolving it.
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledTimes(1))
    expect(result.current.mode).toBe('simple') // still Simple while in flight
    await act(async () => {
      resolve(row({ simple_mode: true }))
    })
    await waitFor(() => expect(result.current.mode).toBe('simple'))
  })

  it('snaps back when the save fails, and reports it', async () => {
    mockUpdateProfile.mockRejectedValue(new Error('network'))
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))

    act(() => result.current.setMode('simple'))
    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.mode).toBe('advanced')
  })

  it('follows the stored value when it changes underneath — another device', async () => {
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.mode).toBe('advanced'))

    act(() => {
      qc.setQueryData(profileQueryKey('user-1'), row({ simple_mode: true }))
    })
    await waitFor(() => expect(result.current.mode).toBe('simple'))
  })
})

describe('capability visibility follows the mode', () => {
  it('hides an Advanced capability in Simple and shows it in Advanced', async () => {
    mockEnsureProfile.mockResolvedValue(row({ simple_mode: true }))
    const qc = makeClient()
    const { result } = await mount(qc)
    await waitFor(() => expect(result.current.isSimple).toBe(true))
    expect(result.current.isVisible('debt.payoffStrategy')).toBe(false)

    act(() => {
      qc.setQueryData(profileQueryKey('user-1'), row({ simple_mode: false }))
    })
    await waitFor(() => expect(result.current.isAdvanced).toBe(true))
    expect(result.current.isVisible('debt.payoffStrategy')).toBe(true)
  })
})
