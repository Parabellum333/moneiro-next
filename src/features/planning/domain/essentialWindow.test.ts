import { describe, expect, it } from 'vitest'
import { ESSENTIAL_WINDOW_MONTHS, essentialSpendWindow } from './essentialWindow'
import { addMonthsISO } from '@/features/finance/loanCalculations'

describe('essentialSpendWindow', () => {
  it('defaults to three months', () => {
    expect(ESSENTIAL_WINDOW_MONTHS).toBe(3)
    expect(essentialSpendWindow('2026-08-19').months).toBe(3)
  })

  it('ends on the day it was given, inclusive', () => {
    expect(essentialSpendWindow('2026-08-19').until).toBe('2026-08-19')
  })

  it('starts the day after three months back, so the span is exactly three months', () => {
    // 2026-08-19 minus 3 months is 2026-05-19; that day belongs to the
    // PREVIOUS window, so this one opens on the 20th.
    expect(essentialSpendWindow('2026-08-19').since).toBe('2026-05-20')
  })

  it('lands on whole calendar months when the day is a month end', () => {
    // 2026-05-31 minus 3 months clamps to 2026-02-28, so the window opens on
    // 2026-03-01: March, April and May, three whole months.
    expect(essentialSpendWindow('2026-05-31')).toEqual({
      since: '2026-03-01', until: '2026-05-31', months: 3,
    })
  })

  it('clamps through a leap February the same way', () => {
    // 2024-02-29 exists, so the clamp lands there and the window still opens
    // on 2024-03-01.
    expect(essentialSpendWindow('2024-05-31').since).toBe('2024-03-01')
  })

  it('handles 29 February itself', () => {
    // 2024-02-29 minus 3 months is 2023-11-29 -> window opens 2023-11-30.
    expect(essentialSpendWindow('2024-02-29')).toEqual({
      since: '2023-11-30', until: '2024-02-29', months: 3,
    })
  })

  it('crosses a year boundary', () => {
    expect(essentialSpendWindow('2026-02-15').since).toBe('2025-11-16')
  })

  it('rolls the day over a month end and a year end', () => {
    // 2026-03-31 - 3m = 2025-12-31 -> +1 day crosses into the next year.
    expect(essentialSpendWindow('2026-03-31').since).toBe('2026-01-01')
    // 2026-01-31 - 3m = 2025-10-31 -> +1 day is a new month.
    expect(essentialSpendWindow('2026-01-31').since).toBe('2025-11-01')
  })

  it('never produces a window that is 90 days wide by accident', () => {
    // The bug this replaced used `today - 3 * 30 days`. Across a 92-day
    // quarter that window is two days short of three months, and the divisor
    // was 3 regardless.
    const w = essentialSpendWindow('2026-05-31')
    const days = (Date.UTC(2026, 4, 31) - Date.UTC(2026, 2, 1)) / 86_400_000 + 1
    expect(days).toBe(92)
    expect(w.since).toBe('2026-03-01')
  })

  it('accepts a different month count', () => {
    expect(essentialSpendWindow('2026-08-19', 6)).toEqual({
      since: '2026-02-20', until: '2026-08-19', months: 6,
    })
    expect(essentialSpendWindow('2026-08-19', 1).since).toBe('2026-07-20')
  })

  it('refuses to collapse to a zero or negative span', () => {
    expect(essentialSpendWindow('2026-08-19', 0).months).toBe(1)
    expect(essentialSpendWindow('2026-08-19', -4).months).toBe(1)
    expect(essentialSpendWindow('2026-08-19', 0).since).toBe('2026-07-20')
  })

  it('truncates a fractional month count rather than producing a fractional window', () => {
    expect(essentialSpendWindow('2026-08-19', 3.9).months).toBe(3)
  })

  it('is pure — the same day always gives the same window', () => {
    expect(essentialSpendWindow('2026-08-19')).toEqual(essentialSpendWindow('2026-08-19'))
  })

  it('produces since <= until for every day of a leap year', () => {
    // A cheap sweep: no clamping path may ever invert the window.
    for (let m = 1; m <= 12; m += 1) {
      for (let d = 1; d <= 31; d += 1) {
        const iso = `2024-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        const w = essentialSpendWindow(iso)
        expect(w.since <= w.until).toBe(true)
      }
    }
  })
})

describe('essentialSpendWindow — the OWNER APPROVED window contract', () => {
  /**
   * Gate 9b-e-d-b.1, verbatim:
   *
   *   For an exact three-calendar-month window ending 2026-08-19 inclusive,
   *   the first day included is 2026-05-20.
   *   Equivalently: (today minus 3 calendar months, today].
   *
   * The earlier 2026-05-19-inclusive reading would have counted one extra
   * civil day while still dividing by 3. Each boundary day is pinned on its
   * own below; the same four days are pinned against real rows in real
   * PostgreSQL by `supabase/tests/emergency_fund_essential_spend.test.sql`.
   */
  const w = essentialSpendWindow('2026-08-19')

  /** Would a transaction on `day` be inside the window? */
  const includes = (day: string) => day >= w.since && day <= w.until

  it('produces the half-open-then-closed range (today minus 3 months, today]', () => {
    expect(w).toEqual({ since: '2026-05-20', until: '2026-08-19', months: 3 })
  })

  it('EXCLUDES 2026-05-19 — the day the old example wrongly counted', () => {
    expect(includes('2026-05-19')).toBe(false)
  })

  it('INCLUDES 2026-05-20 — the first day of the window', () => {
    expect(includes('2026-05-20')).toBe(true)
  })

  it('INCLUDES 2026-08-19 — the profile day itself', () => {
    expect(includes('2026-08-19')).toBe(true)
  })

  it('EXCLUDES 2026-08-20 — the future is never averaged in', () => {
    expect(includes('2026-08-20')).toBe(false)
  })

  it('is exactly three months wide, not three months and a day', () => {
    // The exclusive lower bound is `today - 3 months`; the window opens the
    // day after it. That is what makes the divisor of 3 honest.
    expect(addMonthsISO(w.until, -3)).toBe('2026-05-19')
    expect(w.since > addMonthsISO(w.until, -3)).toBe(true)
  })

  it('keeps the same contract when the clamp moves the lower bound', () => {
    // 2026-05-31 - 3 months clamps to 2026-02-28, so the first included day
    // is 2026-03-01: March, April and May, three whole calendar months.
    const may = essentialSpendWindow('2026-05-31')
    expect(addMonthsISO(may.until, -3)).toBe('2026-02-28')
    expect(may.since).toBe('2026-03-01')
    expect(may.since <= '2026-03-01' && '2026-02-28' < may.since).toBe(true)
  })

  it('keeps the same contract across a leap February', () => {
    const may = essentialSpendWindow('2024-05-31')
    expect(addMonthsISO(may.until, -3)).toBe('2024-02-29')
    expect(may.since).toBe('2024-03-01')
  })
})
