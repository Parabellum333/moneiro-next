import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import { ensureProfile, updateProfile } from './profileService'
import type { ProfileRow, ProfileUpdate } from '@/lib/supabase/database.types'

export function profileQueryKey(userId: string | undefined) {
  return ['profile', userId] as const
}

/**
 * Loads (and idempotently creates) the current user's profile. Disabled until
 * a user id is available so it never runs for signed-out visitors.
 */
export function useProfile() {
  const { user } = useAuth()
  return useQuery<ProfileRow>({
    queryKey: profileQueryKey(user?.id),
    queryFn: () => ensureProfile(user!.id),
    enabled: Boolean(user?.id),
    staleTime: 60_000,
  })
}

export function useUpdateProfile() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: ProfileUpdate) => updateProfile(user!.id, patch),
    onSuccess: (row) => {
      queryClient.setQueryData(profileQueryKey(user?.id), row)
    },
  })
}
