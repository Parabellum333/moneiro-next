import { useCallback, useEffect, useState } from 'react'
import { useProfile, useUpdateProfile } from '@/features/profile/useProfile'
import { displayModeFrom, isCapabilityVisible, simpleModeFrom } from './displayMode'
import type { AdvancedCapability, DisplayMode } from './displayMode'

/**
 * Premium 1.0 Gate 12-b — the display mode, read from the one canonical source.
 *
 * `profiles.simple_mode` is it (owner decision 3): no localStorage, no
 * household preference, no device state, no query parameter, no parallel
 * fallback. None of those are needed, because `ProtectedRoute` already wraps
 * every `/app/*` route in `ProfileGate`, which blocks rendering until the
 * profile row exists — so by the time any in-app surface mounts, the mode is
 * loaded and non-null. There is no "mode unknown" state and no
 * flash-of-wrong-mode to guard against.
 *
 * `optimistic` is what the UI renders: the switch has to feel instantaneous,
 * but the profile is still the truth. It follows the server value whenever
 * that changes (another device, a refetch), and snaps back to it if the write
 * fails — so a failed save can never leave the control showing a mode the
 * account is not actually in.
 */
export function useDisplayMode() {
  const profile = useProfile()
  const updateProfile = useUpdateProfile()

  const serverMode: DisplayMode = displayModeFrom(profile.data?.simple_mode ?? false)
  const [optimistic, setOptimistic] = useState<DisplayMode | null>(null)
  const [error, setError] = useState<unknown>(null)

  // Resync when the stored value changes underneath us — a second device, or
  // any refetch. Without this the control would keep showing a stale choice.
  useEffect(() => {
    setOptimistic(null)
  }, [serverMode])

  const mode = optimistic ?? serverMode

  const setMode = useCallback(
    (next: DisplayMode) => {
      if (next === mode) return
      setError(null)
      setOptimistic(next)
      updateProfile.mutate(
        // EXACTLY one field. Gate 12 finding F-12-1: Settings used to send
        // simple_mode bundled with display_name, country, tax residence, base
        // currency and timezone, so toggling the mode rewrote five unrelated
        // regional fields as a side effect.
        { simple_mode: simpleModeFrom(next) },
        {
          onError: (err) => {
            setOptimistic(null) // back to what the account really says
            setError(err)
          },
        },
      )
    },
    [mode, updateProfile],
  )

  const isVisible = useCallback(
    (capability: AdvancedCapability) => isCapabilityVisible(capability, mode),
    [mode],
  )

  return {
    mode,
    isSimple: mode === 'simple',
    isAdvanced: mode === 'advanced',
    setMode,
    isVisible,
    isPending: updateProfile.isPending,
    error,
  }
}
