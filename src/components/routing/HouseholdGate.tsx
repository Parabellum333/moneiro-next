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
      <div className="flex items-center justify-center py-16" role="status" aria-live="polite">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
        <span className="sr-only">{t('common:loading')}</span>
      </div>
    )
  }

  return children
}
