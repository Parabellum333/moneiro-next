import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { Alert, Badge, Button, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import type { DebtDetailView, DebtRatePeriodView } from '../model'
import { useAddRatePeriod } from '../usePlanning'
import { RateChangeModal } from './RateChangeModal'
import type { RateChangeSubmit } from './RateChangeModal'

interface Props {
  debt: DebtDetailView
  periods: DebtRatePeriodView[]
  /** False for viewers — hides the add affordance (RLS also blocks the write). */
  canWrite: boolean
  isLoading?: boolean
  isError?: boolean
  isNextPageError?: boolean
  hasNextPage?: boolean
  isFetchingNextPage?: boolean
  onLoadMore?: () => void
  onRetry?: () => void
}

/**
 * The rate-history section of the debt page. For a variable-rate contract a
 * writable member can record a rate change; the new period is applied only to
 * future estimates, never to recorded payments. History is shown oldest-first.
 * The household is resolved by the mutation hook, so it is not passed here.
 */
export function RateHistorySection({
  debt, periods, canWrite, isLoading = false, isError = false,
  isNextPageError = false, hasNextPage = false, isFetchingNextPage = false,
  onLoadMore = () => undefined, onRetry = () => undefined,
}: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])
  const [open, setOpen] = useState(false)
  const addRate = useAddRatePeriod()

  const isVariable = debt.interest_rate_type === 'variable'
  const showAdd = isVariable && canWrite

  const sorted = [...periods].sort((a, b) =>
    a.effective_from < b.effective_from ? -1 : a.effective_from > b.effective_from ? 1 : 0,
  )

  const handleSubmit = (input: RateChangeSubmit) =>
    addRate.mutateAsync({
      debtDetailId: debt.id,
      effectiveFrom: input.effectiveFrom,
      annualRate: input.annualRate,
      source: input.source,
      note: input.note,
    })

  // Nothing to show and nothing to add → render nothing.
  if (sorted.length === 0 && !showAdd && !isLoading && !isError) return null

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">{t('debts:contract.rateHistory')}</h2>
        {showAdd && (
          <Button
            variant="secondary"
            leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            onClick={() => setOpen(true)}
            disabled={isLoading || isError || hasNextPage || isNextPageError}
          >
            {t('debts:contract.addRateChange')}
          </Button>
        )}
      </div>

      {isError ? (
        <div className="flex flex-col gap-2">
          <Alert tone="danger">{t('common:loadError')}</Alert>
          <Button variant="secondary" onClick={onRetry}>{t('common:retry')}</Button>
        </div>
      ) : isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : sorted.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm">
          {sorted.map((p) => (
            <li
              key={p.id}
              className="flex items-baseline justify-between gap-4 rounded-lg border border-border p-2"
            >
              {/* `effective_from` is stored as `YYYY-MM-DD` — a machine value,
                  not something to show a person. Gate 10-b. */}
              <span className="text-ink">
                {formatIsoDate(p.effective_from, i18n.language)} · {p.annual_rate}%
              </span>
              <Badge tone="neutral">{tk(t, `debts:contract.source_${p.source}`)}</Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-subtle">{t('debts:contract.noRateHistory')}</p>
      )}

      {isNextPageError && <Alert tone="danger">{t('common:loadError')}</Alert>}
      {(hasNextPage || isNextPageError) && (
        <Button
          variant="secondary"
          loading={isFetchingNextPage}
          onClick={onLoadMore}
        >
          {isNextPageError ? t('common:retry') : t('debts:debtPay.loadMore')}
        </Button>
      )}

      {isVariable && sorted.length > 0 && (
        <p className="text-xs text-ink-subtle">{t('debts:contract.rateChange.lastRateAssumption')}</p>
      )}

      {showAdd && (
        <RateChangeModal
          open={open}
          onClose={() => setOpen(false)}
          contractStartDate={debt.start_date}
          existingEffectiveFroms={sorted.map((p) => p.effective_from)}
          onSubmit={handleSubmit}
        />
      )}
    </section>
  )
}
