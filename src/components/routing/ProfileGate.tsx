import { useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button } from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'
import type { ProfileRow } from '@/lib/supabase/database.types'
import { FullScreenLoader } from './FullScreenLoader'

interface ProfileGateProps {
  /** Rendered once the profile has genuinely loaded, with the resolved row. */
  children: (profile: ProfileRow) => ReactNode
}

/**
 * Security Gate 5S.6a — ensures the current user's profile has loaded before
 * rendering `children`. Mirrors HouseholdGate's existing pattern: a genuine
 * query failure (network/server error) shows a real, retryable error instead
 * of a permanent spinner, and never a silent redirect. No Supabase error
 * detail is shown — only a generic, localized message.
 *
 * A legitimately absent profile is not an error at all: `useProfile`'s
 * `queryFn` (`ensureProfile`) idempotently creates one, so by the time this
 * gate can render `children`, `profile.data` always exists — there is no
 * "missing profile" state distinct from "still loading" to handle here.
 */
export function ProfileGate({ children }: ProfileGateProps) {
  const { t } = useTranslation()
  const profile = useProfile()
  const [retrying, setRetrying] = useState(false)

  if (profile.isError) {
    const onRetry = async () => {
      setRetrying(true)
      await profile.refetch()
      setRetrying(false)
    }
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 py-8">
        <Alert tone="danger" title={t('common:profile.errorTitle')}>
          {t('common:profile.errorBody')}
        </Alert>
        <div>
          <Button onClick={() => void onRetry()} loading={retrying}>
            {t('common:profile.retry')}
          </Button>
        </div>
      </div>
    )
  }

  if (profile.isPending || profile.isLoading || !profile.data) {
    return <FullScreenLoader />
  }

  return <>{children(profile.data)}</>
}
