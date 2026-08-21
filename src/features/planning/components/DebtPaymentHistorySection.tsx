import { useDebtPaymentTotals, useDebtPaymentsPage } from '../useDebtPayments'
import { useArchiveDebtPayment } from '../usePlanning'
import { DebtPaymentHistory } from './DebtPaymentHistory'

interface Props {
  debtAccountId: string
  currency: string
}

/**
 * Premium 1.0 Gate 10-b — the container for one debt's payment history.
 *
 * It exists so the query can be PER DEBT. The Debts tab renders a card per
 * liability account and hooks cannot be called in a loop, so each card mounts
 * one of these and gets its own keyset query, its own cursor and its own
 * "Load more". The previous arrangement had a single household-wide query in
 * the tab and every card sliced its result in the browser — which is exactly
 * what made that query unbounded (finding F-10-1).
 *
 * The reversed count comes from the summary rather than from the loaded rows.
 * The rows cannot supply it: reversed payments are filtered out by the query.
 */
export function DebtPaymentHistorySection({ debtAccountId, currency }: Props) {
  const page = useDebtPaymentsPage(debtAccountId)
  const totals = useDebtPaymentTotals(debtAccountId)
  const archive = useArchiveDebtPayment()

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
      onReverse={(id) => archive.mutate(id)}
      reversingId={archive.isPending ? (archive.variables ?? null) : null}
      // Only a LOADED summary may state a number. While it is still in flight
      // or has failed, the count line simply says nothing rather than showing
      // a zero that means "we do not know".
      reversedCount={totals.data?.archivedCount ?? 0}
    />
  )
}
