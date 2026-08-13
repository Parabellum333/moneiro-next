import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'

const mockDetectTimeZone = vi.fn(() => 'UTC')
vi.mock('@/lib/regions/timezones', () => ({
  detectTimeZone: () => mockDetectTimeZone(),
}))

const mockUseProfile = vi.fn()
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

// Imported after the mocks above so `todayISO()`'s no-argument/invalid-zone
// fallback path resolves through `mockDetectTimeZone`, never the browser's
// real zone — the whole point is that these tests must not depend on
// whichever machine happens to run them.
const { todayISO, useProfileToday } = await import('./usePlanning')

function at(iso: string, run: () => void) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(iso))
  try {
    run()
  } finally {
    vi.useRealTimers()
  }
}

beforeEach(() => {
  mockDetectTimeZone.mockReset().mockReturnValue('UTC')
  mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('todayISO — timezone-aware calendar day', () => {
  it('agrees with the UTC day when the zone has no offset from UTC at that instant', () => {
    at('2026-06-15T12:00:00.000Z', () => {
      expect(todayISO('UTC')).toBe('2026-06-15')
    })
  })

  it('UTC has already rolled to the next day, but an America zone is still on the previous day', () => {
    // 02:00 UTC on 2026-06-15 — already June 15 in UTC.
    // America/New_York is UTC-4 in June (DST): local time is 2026-06-14T22:00.
    at('2026-06-15T02:00:00.000Z', () => {
      expect(todayISO('America/New_York')).toBe('2026-06-14')
    })
  })

  it('a positive-extreme zone (Pacific/Kiritimati, UTC+14) has already rolled to the next day while UTC has not', () => {
    // 11:00 UTC on 2026-06-15 — still June 15 in UTC.
    // Pacific/Kiritimati is UTC+14: local time is 2026-06-16T01:00.
    at('2026-06-15T11:00:00.000Z', () => {
      expect(todayISO('Pacific/Kiritimati')).toBe('2026-06-16')
    })
  })

  it('crosses a year boundary forward (Pacific/Kiritimati, UTC+14) while UTC is still in the old year', () => {
    // 23:30 UTC on 2026-12-31 — UTC still 2026.
    // Pacific/Kiritimati (+14): local time is 2027-01-01T13:30.
    at('2026-12-31T23:30:00.000Z', () => {
      expect(todayISO('Pacific/Kiritimati')).toBe('2027-01-01')
    })
  })

  it('crosses a year boundary backward (America/Los_Angeles, UTC-8) while UTC has already moved into the new year', () => {
    // 01:00 UTC on 2027-01-01 — UTC already 2027.
    // America/Los_Angeles is UTC-8 in January (standard time): local time is 2026-12-31T17:00.
    at('2027-01-01T01:00:00.000Z', () => {
      expect(todayISO('America/Los_Angeles')).toBe('2026-12-31')
    })
  })

  it('resolves the correct pre-transition offset for an instant just before a real DST spring-forward (America/New_York, 2026-03-08)', () => {
    // US DST 2026 starts 2026-03-08 at 02:00 EST (07:00 UTC), clocks jump to
    // 03:00 EDT. Just before that instant, EST (UTC-5) still applies.
    // 04:30 UTC on 2026-03-08 → 2026-03-07T23:30 EST — the previous day,
    // while UTC's own calendar day is already the 8th.
    at('2026-03-08T04:30:00.000Z', () => {
      expect(todayISO('America/New_York')).toBe('2026-03-07')
    })
  })

  it('always returns the exact YYYY-MM-DD shape, zero-padded, for single-digit month and day', () => {
    at('2026-01-05T10:00:00.000Z', () => {
      const result = todayISO('UTC')
      expect(result).toBe('2026-01-05')
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })
  })

  it('falls back to the browser-detected zone when no timezone is given', () => {
    mockDetectTimeZone.mockReturnValue('Pacific/Kiritimati')
    at('2026-06-15T11:00:00.000Z', () => {
      expect(todayISO()).toBe('2026-06-16')
      expect(mockDetectTimeZone).toHaveBeenCalled()
    })
  })

  it('falls back to the browser-detected zone for an empty or whitespace-only timezone string (absent-timezone case)', () => {
    mockDetectTimeZone.mockReturnValue('America/New_York')
    at('2026-06-15T02:00:00.000Z', () => {
      expect(todayISO('')).toBe('2026-06-14')
      expect(todayISO('   ')).toBe('2026-06-14')
    })
  })

  it('falls back to the browser-detected zone when the given timezone string is not a real IANA zone (invalid-timezone case)', () => {
    mockDetectTimeZone.mockReturnValue('UTC')
    at('2026-06-15T12:00:00.000Z', () => {
      expect(todayISO('Not/AZone')).toBe('2026-06-15')
      expect(mockDetectTimeZone).toHaveBeenCalled()
    })
  })

  it('falls back to raw UTC as the last technical resort when even the browser-detected zone is invalid', () => {
    mockDetectTimeZone.mockReturnValue('Also/NotAZone')
    at('2026-06-15T12:00:00.000Z', () => {
      expect(todayISO('Not/AZone')).toBe('2026-06-15')
    })
  })
})

describe('useProfileToday — the shared "today" every Planning/Today consumer reads', () => {
  it('reads profiles.timezone when the profile has loaded with a real value', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    at('2026-06-15T11:00:00.000Z', () => {
      const { result } = renderHook(() => useProfileToday())
      expect(result.current).toBe('2026-06-16')
      expect(result.current).toBe(todayISO('Pacific/Kiritimati'))
    })
  })

  it('falls back to the browser-detected zone while the profile is still loading', () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    mockDetectTimeZone.mockReturnValue('America/New_York')
    at('2026-06-15T02:00:00.000Z', () => {
      const { result } = renderHook(() => useProfileToday())
      expect(result.current).toBe('2026-06-14')
      expect(mockDetectTimeZone).toHaveBeenCalled()
    })
  })

  it('falls back to the browser-detected zone when the stored timezone is null/absent (legacy profile row)', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: null }, isLoading: false })
    mockDetectTimeZone.mockReturnValue('America/New_York')
    at('2026-06-15T02:00:00.000Z', () => {
      const { result } = renderHook(() => useProfileToday())
      expect(result.current).toBe('2026-06-14')
    })
  })

  it('falls back to the browser-detected zone when the stored timezone is not a real IANA zone', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Not/AZone' }, isLoading: false })
    mockDetectTimeZone.mockReturnValue('UTC')
    at('2026-06-15T12:00:00.000Z', () => {
      const { result } = renderHook(() => useProfileToday())
      expect(result.current).toBe('2026-06-15')
      expect(mockDetectTimeZone).toHaveBeenCalled()
    })
  })

  it('falls back to raw UTC as the last resort when both the profile and the browser zone are invalid', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Not/AZone' }, isLoading: false })
    mockDetectTimeZone.mockReturnValue('Also/NotAZone')
    at('2026-06-15T12:00:00.000Z', () => {
      const { result } = renderHook(() => useProfileToday())
      expect(result.current).toBe('2026-06-15')
    })
  })

  it('always returns the exact YYYY-MM-DD shape', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
    at('2026-01-05T10:00:00.000Z', () => {
      const { result } = renderHook(() => useProfileToday())
      expect(result.current).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })
  })
})
