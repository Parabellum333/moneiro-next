import { useTranslation } from 'react-i18next'
import { Undo2 } from 'lucide-react'
import { Alert, Badge, Button, IconButton, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import type { DebtPaymentView } from '../model'

export interface DebtPaymentHistoryProps {
  /** The loaded page(s), newest first. Never the whole history. */
  payments: DebtPaymentView[]
  currency: string
  isLoading: boolean
  /** A FIRST-page failure: there is nothing to show. */
  isError: boolean
  hasNextPage: boolean
  isFetchingNextPage: boolean
  /** A NEXT-page failure. What is already on screen stays and stays correct. */
  isNextPageError: boolean
  onLoadMore: () => void
  /** Retries the FIRST page. A next-page failure retries through `onLoadMore`. */
  onRetry: () => void
  onReverse: (paymentId: string) => void
  /** The payment currently being reversed, so only its button shows progress. */
  reversingId?: string | null
  /**
   * Reversed payments, from the database summary — never counted from the
   * loaded rows, which do not contain them.
   */
  reversedCount?: number
}

/**
 * Premium 1.0 Gate 10-b — one debt's payment history, as a PURE view.
 *
 * It holds no query and no mutation: the container owns both and passes the
 * loaded page down. That is what makes every state below reachable in a test
 * and in the dev harness without a database.
 *
 * It also never claims to show everything. The old version rendered whatever
 * array it was handed with no notion of a page at all, which was accurate only
 * because the container had loaded the household's ENTIRE payment history to
 * fill it (finding F-10-1). Now the count line says "the most recent N" while
 * more remain and "N payments" only once the end is really reached.
 */
export function DebtPaymentHistory({
  payments,
  currency,
  isLoading,
  isError,
  hasNextPage,
  isFetchingNextPage,
  isNextPageError,
  onLoadMore,
  onRetry,
  onReverse,
  reversingId = null,
  reversedCount = 0,
}: DebtPaymentHistoryProps) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])
  const money = (v: string, cur = currency) => formatMoney(v, cur, i18n.language)

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2" data-debt-history="loading">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  }

  // A failed first page is NOT an empty history. Saying "no payments recorded"
  // when the request failed would be a claim about the data we do not have.
  if (isError) {
    return (
      <div className="flex flex-col gap-2" data-debt-history="error">
        <Alert tone="danger">{t('debts:debtPay.historyError')}</Alert>
        <Button
          variant="secondary"
          onClick={onRetry}
          className="min-h-11 self-start"
          data-debt-history-action="retry"
        >
          {t('debts:debtPay.historyRetry')}
        </Button>
      </div>
    )
  }

  if (payments.length === 0) {
    return (
      <div className="flex flex-col gap-1" data-debt-history="empty">
        <p className="text-sm text-ink-subtle">{t('debts:debtPay.noHistory')}</p>
        {reversedCount > 0 && (
          <p className="text-xs text-ink-subtle">
            {t('debts:debtPay.reversedCount', { count: reversedCount })}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3" data-debt-history="list">
      <ul className="flex flex-col gap-2">
        {payments.map((p) => (
          <li
            key={p.id}
            // The row's identity, so a duplicate reaching the list is
            // detectable from the DOM rather than inferred from its text.
            data-debt-payment={p.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
          >
            <div className="flex min-w-0 flex-col">
              <span className="font-medium text-ink">
                {money(p.total_source_amount, p.source_currency)}
                <Badge tone="neutral" className="ms-2">
                  {tk(t, `debts:debtPay.kind_${p.payment_kind}`)}
                </Badge>
              </span>
              <span className="text-ink-muted">
                {t('debts:debtPay.principal')} {money(p.principal_source_amount, p.source_currency)}
                {' · '}
                {t('debts:debtPay.interest')} {money(p.interest_source_amount, p.source_currency)}
                {' · '}
                {t('debts:debtPay.fee')} {money(p.fee_source_amount, p.source_currency)}
              </span>
              {/* The stored value is `YYYY-MM-DD`. Rendering it raw showed a
                  machine date to a person; `formatIsoDate` pins the output to
                  the exact day stored, in the reader's own locale. */}
              <span className="text-xs text-ink-subtle">
                {formatIsoDate(p.payment_date, i18n.language)}
              </span>
            </div>
            <IconButton
              label={t('debts:debtPay.reverse')}
              icon={<Undo2 className="h-5 w-5" />}
              onClick={() => onReverse(p.id)}
              disabled={reversingId === p.id}
            />
          </li>
        ))}
      </ul>

      {/* An explicit control, never infinite scroll: a request must not fire
          because the reader happened to scroll, and a failure must be
          retryable exactly where it happened. */}
      {(hasNextPage || isNextPageError) && (
        <div className="flex flex-col gap-2" data-debt-history-more="">
          {isNextPageError && <Alert tone="danger">{t('debts:debtPay.loadMoreError')}</Alert>}
          <Button
            variant="secondary"
            onClick={onLoadMore}
            disabled={isFetchingNextPage}
            loading={isFetchingNextPage}
            className="min-h-11 self-start"
            data-debt-history-action={isNextPageError ? 'retry' : 'load-more'}
          >
            {isNextPageError
              ? t('debts:debtPay.historyRetry')
              : isFetchingNextPage
                ? t('debts:debtPay.loadingMore')
                : t('debts:debtPay.loadMore')}
          </Button>
        </div>
      )}

      <p className="text-xs text-ink-subtle" role="status" aria-live="polite">
        {hasNextPage
          ? t('debts:debtPay.loadedCountPartial', { count: payments.length })
          : t('debts:debtPay.loadedCount', { count: payments.length })}
        {reversedCount > 0 && ` ${t('debts:debtPay.reversedCount', { count: reversedCount })}`}
      </p>
    </div>
  )
}
