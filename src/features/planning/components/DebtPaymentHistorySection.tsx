import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDebtPaymentTotals, useDebtPaymentsPage } from '../useDebtPayments'
import { useArchiveDebtPayment, useRestoreDebtPayment } from '../usePlanning'
import { debtPaymentErrorKey } from '../debtPaymentErrors'
import { DEBT_PAYMENTS_PAGE_LIMIT } from '../debtPagination'
import { DebtPaymentHistory } from './DebtPaymentHistory'

interface Props {
  debtAccountId: string
  currency: string
  /** Derived once by the page's container and threaded down. */
  canWrite: boolean
}

/**
 * Premium 1.0 Gate 10-b / 11-b — the container for one debt's payment history.
 *
 * It exists so the query can be PER DEBT. The Debts tab renders a card per
 * liability account and hooks cannot be called in a loop, so each card mounts
 * one of these and gets its own keyset query, its own cursor and its own
 * "Load more". The previous arrangement had a single household-wide query in
 * the tab and every card sliced its result in the browser — which is exactly
 * what made that query unbounded (finding F-10-1).
 *
 * Gate 11-b adds the restore half and, with it, the feedback that reversal
 * never had: a refusal from the database is translated and shown, and a
 * success says what happened. `archive.mutate(id)` with no `onError` was
 * finding F-11-2.
 */
export function DebtPaymentHistorySection({ debtAccountId, currency, canWrite }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])

  /**
   * Whether reversed payments are loaded. Local to the section, and part of the
   * query key — two different questions are two different cached answers.
   */
  const [includeArchived, setIncludeArchived] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const page = useDebtPaymentsPage(debtAccountId, includeArchived)
  const totals = useDebtPaymentTotals(debtAccountId)
  const archive = useArchiveDebtPayment()
  const restore = useRestoreDebtPayment()

  const clear = () => {
    setError(null)
    setNotice(null)
  }

  const reverse = (paymentId: string) => {
    clear()
    archive.mutate(paymentId, {
      onSuccess: () => setNotice(t('debts:debtPay.reverseSuccess')),
      onError: (err) => setError(t(debtPaymentErrorKey(err))),
    })
  }

  const restorePayment = (paymentId: string) => {
    clear()
    restore.mutate(paymentId, {
      onSuccess: () => {
        // A restored payment reappears at its own CHRONOLOGICAL position, not
        // at the top, and the list resets to page 1 — so on a long history it
        // can land on a page nobody is looking at. Saying so is the difference
        // between "it worked" and "nothing happened".
        const mayBeOffPage = page.hasNextPage || page.rows.length >= DEBT_PAYMENTS_PAGE_LIMIT
        setNotice(
          mayBeOffPage
            ? t('debts:debtPay.restoreSuccessOffPage')
            : t('debts:debtPay.restoreSuccess'),
        )
      },
      onError: (err) => setError(t(debtPaymentErrorKey(err))),
    })
  }

  return (
    <DebtPaymentHistory
      payments={page.rows}
      currency={currency}
      isLoading={page.isLoading}
      isError={page.isError}
      hasNextPage={page.hasNextPage}
      isFetchingNextPage={page.isFetchingNextPage}
      isNextPageError={page.isNextPageError}
      onLoadMore={page.fetchNextPage}
      onRetry={page.retry}
      onReverse={reverse}
      onRestore={restorePayment}
      canWrite={canWrite}
      includeArchived={includeArchived}
      onIncludeArchivedChange={(next) => {
        clear()
        setIncludeArchived(next)
      }}
      reversingId={archive.isPending ? (archive.variables ?? null) : null}
      restoringId={restore.isPending ? (restore.variables ?? null) : null}
      mutationError={error}
      mutationNotice={notice}
      // Only a LOADED summary may state a number. While it is still in flight
      // or has failed, the count line simply says nothing rather than showing
      // a zero that means "we do not know".
      reversedCount={totals.data?.archivedCount ?? 0}
    />
  )
}
