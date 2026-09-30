import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import {
  archiveProfile,
  createProfile,
  listProfiles,
  restoreProfile,
  updateProfile,
} from './profilesService'
import type { SaveProfileInput, UpdateProfileInput } from './profilesService'

function useProfilesInvalidate() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: ['import-profiles'] })
}

export function useImportProfiles(archived = false) {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['import-profiles', id, archived ? 'archived' : 'active'],
    queryFn: () => listProfiles(id!, archived),
    enabled: Boolean(id),
  })
}

export function useCreateProfile() {
  const invalidate = useProfilesInvalidate()
  return useMutation({ mutationFn: (input: SaveProfileInput) => createProfile(input), onSuccess: invalidate })
}

export function useUpdateProfile() {
  const invalidate = useProfilesInvalidate()
  return useMutation({ mutationFn: (input: UpdateProfileInput) => updateProfile(input), onSuccess: invalidate })
}

export function useArchiveProfile() {
  const invalidate = useProfilesInvalidate()
  return useMutation({ mutationFn: (id: string) => archiveProfile(id), onSuccess: invalidate })
}

export function useRestoreProfile() {
  const invalidate = useProfilesInvalidate()
  return useMutation({ mutationFn: restoreProfile, onSuccess: invalidate })
}
