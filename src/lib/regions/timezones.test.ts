import { describe, expect, it } from 'vitest'
import { detectTimeZone, todayISO } from './timezones'

describe('todayISO — timezone-aware calendar day (Premium 1.0 Gate 1/1d)', () => {
  it('agrees with the UTC day when the zone has no offset from UTC at that instant', () => {
    expect(todayISO('UTC', new Date('2026-06-15T12:00:00.000Z'))).toBe('2026-06-15')
  })

  it('UTC has already rolled to the next day, but an America zone is still on the previous day', () => {
    // 02:00 UTC on 2026-06-15 — already June 15 in UTC.
    // America/New_York is UTC-4 in June (DST): local time is 2026-06-14T22:00.
    expect(todayISO('America/New_York', new Date('2026-06-15T02:00:00.000Z'))).toBe('2026-06-14')
  })

  it('a positive-extreme zone (Pacific/Kiritimati, UTC+14) has already rolled to the next day while UTC has not', () => {
    // 11:00 UTC on 2026-06-15 — still June 15 in UTC.
    // Pacific/Kiritimati is UTC+14: local time is 2026-06-16T01:00.
    expect(todayISO('Pacific/Kiritimati', new Date('2026-06-15T11:00:00.000Z'))).toBe('2026-06-16')
  })

  it('crosses a year boundary forward (Pacific/Kiritimati, UTC+14) while UTC is still in the old year', () => {
    expect(todayISO('Pacific/Kiritimati', new Date('2026-12-31T23:30:00.000Z'))).toBe('2027-01-01')
  })

  it('crosses a year boundary backward (America/Los_Angeles, UTC-8) while UTC has already moved into the new year', () => {
    expect(todayISO('America/Los_Angeles', new Date('2027-01-01T01:00:00.000Z'))).toBe('2026-12-31')
  })

  it('resolves the correct pre-transition offset for an instant just before a real DST spring-forward (America/New_York, 2026-03-08)', () => {
    // US DST 2026 starts 2026-03-08 at 02:00 EST (07:00 UTC). Just before
    // that instant, EST (UTC-5) still applies: 04:30 UTC → 2026-03-07T23:30 EST.
    expect(todayISO('America/New_York', new Date('2026-03-08T04:30:00.000Z'))).toBe('2026-03-07')
  })

  it('always returns the exact YYYY-MM-DD shape, zero-padded, for single-digit month and day', () => {
    const result = todayISO('UTC', new Date('2026-01-05T10:00:00.000Z'))
    expect(result).toBe('2026-01-05')
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  // `detectTimeZone()` is defined in this same module — Vitest cannot mock a
  // same-module internal call, and its own real value is genuinely whatever
  // machine runs the test. These three assertions stay deterministic across
  // any machine by comparing against a second, independent `todayISO()` call
  // using that exact same real detected zone, rather than hardcoding one.
  it('falls back to the browser-detected zone when no timezone is given', () => {
    const now = new Date('2026-06-15T11:00:00.000Z')
    expect(todayISO(undefined, now)).toBe(todayISO(detectTimeZone(), now))
  })

  it('falls back to the browser-detected zone for an empty or whitespace-only timezone string', () => {
    const now = new Date('2026-06-15T02:00:00.000Z')
    const expected = todayISO(detectTimeZone(), now)
    expect(todayISO('', now)).toBe(expected)
    expect(todayISO('   ', now)).toBe(expected)
  })

  it('falls back to the browser-detected zone when the given timezone string is not a real IANA zone', () => {
    const now = new Date('2026-06-15T12:00:00.000Z')
    expect(todayISO('Not/AZone', now)).toBe(todayISO(detectTimeZone(), now))
  })

  it('never throws for an invalid zone — the last-resort UTC path exists precisely so this always returns a well-shaped string', () => {
    const now = new Date('2026-06-15T12:00:00.000Z')
    expect(() => todayISO('Not/AZone', now)).not.toThrow()
    expect(todayISO('Not/AZone', now)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('defaults `now` to the real current instant when omitted', () => {
    expect(todayISO('UTC')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})
