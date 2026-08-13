import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

const mockUseProfile = vi.fn()
vi.mock('./useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const mockDetectTimeZone = vi.fn(() => 'UTC')
vi.mock('@/lib/regions/timezones', () => ({
  detectTimeZone: () => mockDetectTimeZone(),
  todayISO: (timeZone?: string, now: Date = new Date()) => {
    const format = (zone: string) => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(now)
      const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
      return `${get('year')}-${get('month')}-${get('day')}`
    }
    const zone = timeZone && timeZone.trim() ? timeZone : mockDetectTimeZone()
    try {
      return format(zone)
    } catch {
      return format(mockDetectTimeZone())
    }
  },
}))

const { useProfileToday, useProfileTodayField } = await import('./useProfileToday')

beforeEach(() => {
  mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
  mockDetectTimeZone.mockReset().mockReturnValue('UTC')
  vi.useFakeTimers()
  // 11:00 UTC on 2026-06-15 — still June 15 in UTC, already June 16 in
  // Pacific/Kiritimati (UTC+14), and June 14 with the UTC/America fallback.
  vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useProfileToday', () => {
  it('reads profiles.timezone when the profile has loaded with a real value', () => {
    const { result } = renderHook(() => useProfileToday())
    expect(result.current).toBe('2026-06-16')
  })

  it('falls back to the browser-detected zone while the profile is still loading', () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    mockDetectTimeZone.mockReturnValue('America/New_York')
    const { result } = renderHook(() => useProfileToday())
    // 11:00 UTC is 07:00 EDT — still June 15.
    expect(result.current).toBe('2026-06-15')
  })

  it('falls back to the browser-detected zone when the stored timezone is null/absent', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: null }, isLoading: false })
    mockDetectTimeZone.mockReturnValue('America/New_York')
    const { result } = renderHook(() => useProfileToday())
    expect(result.current).toBe('2026-06-15')
  })

  it('falls back to the browser-detected zone when the stored timezone is invalid', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Not/AZone' }, isLoading: false })
    mockDetectTimeZone.mockReturnValue('UTC')
    const { result } = renderHook(() => useProfileToday())
    expect(result.current).toBe('2026-06-15')
  })

  it('recalculates on every render (no useMemo freezing it) — a profile loading → loaded transition is picked up immediately', () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    mockDetectTimeZone.mockReturnValue('UTC')
    const { result, rerender } = renderHook(() => useProfileToday())
    expect(result.current).toBe('2026-06-15') // UTC fallback while loading

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender()
    expect(result.current).toBe('2026-06-16') // immediately reflects the loaded profile
  })
})

describe('useProfileTodayField', () => {
  it('defaults to useProfileToday() when no fixed value is given', () => {
    const { result } = renderHook(() => useProfileTodayField(undefined))
    expect(result.current[0]).toBe('2026-06-16')
  })

  it('never overrides a fixed value (an existing entity\'s own persisted date)', () => {
    const { result, rerender } = renderHook(() => useProfileTodayField('2020-01-01'))
    expect(result.current[0]).toBe('2020-01-01')

    // Even if the profile-derived "today" changes, the fixed value must stay.
    mockUseProfile.mockReturnValue({ data: { timezone: 'America/Los_Angeles' }, isLoading: false })
    rerender()
    expect(result.current[0]).toBe('2020-01-01')
  })

  it('self-corrects once while untouched, when the profile transitions from loading to a real timezone', () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    mockDetectTimeZone.mockReturnValue('UTC')
    const { result, rerender } = renderHook(() => useProfileTodayField(undefined))
    expect(result.current[0]).toBe('2026-06-15') // browser fallback while loading

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender()
    expect(result.current[0]).toBe('2026-06-16') // self-corrected to the real profile day
  })

  it('never overwrites the field once the user has touched it, even if the profile day later changes', () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    mockDetectTimeZone.mockReturnValue('UTC')
    const { result, rerender } = renderHook(() => useProfileTodayField(undefined))
    expect(result.current[0]).toBe('2026-06-15')

    act(() => {
      result.current[1]('2026-01-01') // the user picks their own date
    })
    expect(result.current[0]).toBe('2026-01-01')

    // Profile now resolves — must NOT clobber the user's own choice.
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender()
    expect(result.current[0]).toBe('2026-01-01')
  })

  it('causes no visible change when the profile is already cached on first render', () => {
    // Profile already loaded before the hook ever mounts (the common case).
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    const { result, rerender } = renderHook(() => useProfileTodayField(undefined))
    expect(result.current[0]).toBe('2026-06-16')
    rerender()
    expect(result.current[0]).toBe('2026-06-16')
  })
})
