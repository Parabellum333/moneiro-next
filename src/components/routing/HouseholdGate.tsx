import { useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { useHousehold } from '@/features/finance/useFinance'

const DEPENDENT_KEYS = [
  'accounts',
  'categories',
  'transactions',
  'recurring-rules',
  'occurrences',
  'budget-periods',
  'budget-progress',
  'budget-reserves',
  'debts',
]

/**
 * Ensures the personal household is set up before rendering app content. On the
 * initial-setup RPC failing (e.g. a transient error) it shows a real, retryable
 * error instead of a permanent skeleton — and never a retry loop (the household
 * query does not auto-retry). No SQL details are shown to the user.
 */
export function HouseholdGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const household = useHousehold()
  const queryClient = useQueryClient()
  const [retrying, setRetrying] = useState(false)

  if (household.isError) {
    const onRetry = async () => {
      setRetrying(true)
      const res = await household.refetch()
      if (res.data) {
        await Promise.all(
          DEPENDENT_KEYS.map((key) =>
            queryClient.invalidateQueries({ queryKey: [key] }),
          ),
        )
      }
      setRetrying(false)
    }
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 py-8">
        <Alert tone="danger" title={t('common:household.errorTitle')}>
          {t('common:household.errorBody')}
        </Alert>
        <div>
          <Button onClick={() => void onRetry()} loading={retrying}>
            {t('common:household.retry')}
          </Button>
        </div>
      </div>
    )
  }

  if (household.isPending || household.isLoading) {
    return (
      <>
        {/* Gate 7a — real heading semantics, not a device-only workaround:
            while this gate is pending, <Outlet/> (and any page <h1> it
            would render) has not mounted yet, so the document has no level-1
            heading at all. This sr-only heading is mutually exclusive with
            every real page heading (this branch returns early, before
            children ever render), so there is never a collision. The exact
            destination page's title isn't available here (HouseholdGate
            wraps every /app/* route generically) and no document-title
            infrastructure exists yet to source one from — using the same
            existing `common:loading` copy already used for the visible
            label below keeps this real, not an invented string.

            Not migrated to the shared `LoadingState` primitive here: a real
            audit found its spinner is a fixed `text-ink-subtle`, while this
            gate's own spinner is `text-primary` — a genuine visual
            difference (RouteFallback.tsx's spinner already matches
            LoadingState's color exactly and has no such gap, but this file
            does), and Gate 7a's scope does not permit modifying
            LoadingState.tsx to add a color override just to make this one
            migration exact. Left as its own markup rather than accepting an
            unintended color change. */}
        <h1 className="sr-only">{t('common:loading')}</h1>
        <div className="flex items-center justify-center py-16" role="status" aria-live="polite">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="sr-only">{t('common:loading')}</span>
        </div>
      </>
    )
  }

  return children
}
