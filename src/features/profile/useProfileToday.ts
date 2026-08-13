import { useEffect, useRef, useState } from 'react'
import { todayISO } from '@/lib/regions/timezones'
import { useProfile } from './useProfile'

/**
 * The single household "today" (`YYYY-MM-DD`) every calendar-date consumer
 * in the app should read — Premium 1.0 Gate 1/1b/1d.
 *
 * Lives here, not in a feature module, deliberately: `planning`, `finance`,
 * `reconciliation`, `fx` and `receipts` all need it, and `profile` is a
 * foundational feature none of those ever need to avoid depending on (unlike
 * `planning`, which itself already depends on `finance`, so a Finance
 * component importing a Planning hook would invert that layering).
 *
 * Composes `useProfile()` with the pure `todayISO()` helper — profile
 * timezone first, browser zone while the profile is loading/absent/invalid,
 * UTC only as the last technical resort (see `todayISO()`'s own doc comment
 * for the full fallback chain). Recomputed on every render, never memoized
 * across renders, so a component that stays mounted across a real
 * calendar-day rollover still picks up the new day the next time anything
 * causes it to re-render — the one documented limitation is that nothing
 * *forces* that re-render purely because midnight passed (see
 * `docs/date-time-contract.md`).
 */
export function useProfileToday(): string {
  const profile = useProfile()
  return todayISO(profile.data?.timezone ?? undefined)
}

/**
 * A `useState`-like pair for a plain (non-react-hook-form) date field that
 * should default to `useProfileToday()`, self-correcting itself once if the
 * profile was still loading (or on a fallback zone) when the field first
 * mounted — but only while the user hasn't touched the field yet, and never
 * at all when `fixedValue` (an existing entity's own already-persisted
 * date) is given.
 *
 * If the profile is already cached when this mounts (the common case — many
 * other components already fetch it first), `today` is already correct on
 * the very first render, so the effect below is a same-value no-op and
 * nothing visibly changes.
 */
export function useProfileTodayField(
  fixedValue?: string | null,
): [string, (value: string) => void] {
  const today = useProfileToday()
  const [value, setValueState] = useState(fixedValue ?? today)
  const touched = useRef(false)

  useEffect(() => {
    if (fixedValue != null) return
    if (touched.current) return
    setValueState(today)
  }, [today, fixedValue])

  const setValue = (next: string): void => {
    touched.current = true
    setValueState(next)
  }

  return [value, setValue]
}
