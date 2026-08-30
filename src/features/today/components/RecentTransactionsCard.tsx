import { useTranslation } from 'react-i18next'
import { ReceiptText } from 'lucide-react'
import { EmptyState, ErrorState, LinkButton, Skeleton } from '@/components/ui'
import { TransactionList } from '@/features/finance/components/TransactionList'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { TodaySection } from './TodaySection'

/**
 * Premium 1.0 Gate 8a — the most recent transactions, unchanged in substance
 * from the pre-Gate-8a Today: the same `TransactionList` (with its real
 * inline edit/archive), the same per-transaction currency, no conversion and
 * no aggregate. Search and filtering are explicitly NOT here — they belong to
 * the Money surface (Gate 9).
 *
 * Gate 9b-e-f-b — two changes, both about honesty rather than looks:
 *
 *  1. `hasMore` replaces the old `totalAvailable` count. The note used to
 *     appear when the fetched array was longer than the display slice, i.e.
 *     when the household-wide 100-row cap happened to hold more than six rows;
 *     it now appears when the query's `limit + 1` sentinel PROVED older
 *     history exists. There is still no total, and there is deliberately no
 *     "load more" here — this is a fixed summary, not a second paginated list.
 *  2. the action points at `/app/money?tab=transactions` and says so. It used
 *     to read "View accounts" and land on the accounts tab, which was the only
 *     honest wording while Money's transactions view was a capped, unpaginated
 *     list; now that it is a real paginated, filterable history, sending a
 *     reader who wants MORE TRANSACTIONS to the accounts list is a dead end.
 */
export function RecentTransactionsCard({
  transactions,
  accounts,
  categories,
  language,
  isLoading,
  isError,
  hasMore,
  onRetry,
}: {
  /** Already sliced to the display limit by the caller. */
  transactions: TransactionView[]
  accounts: AccountView[]
  categories: CategoryView[]
  language: string
  isLoading: boolean
  isError: boolean
  /** Proven by the query's sentinel: older transactions exist beyond these. */
  hasMore: boolean
  onRetry?: () => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  return (
    <TodaySection
      id="today-recent"
      title={t('money:today.recentTitle')}
      action={
        <LinkButton to="/app/money?tab=transactions" variant="ghost">
          {t('money:today.viewAllTransactions')}
        </LinkButton>
      }
    >
      {isError ? (
        <div data-today-state="error" data-today-section="recent">
          <ErrorState
            tone="warning"
            title={t('money:today.sectionErrorTitle')}
            onRetry={onRetry}
            retryLabel={t('common:retry')}
          >
            {t('money:today.sectionErrorBody')}
          </ErrorState>
        </div>
      ) : isLoading ? (
        <div data-today-state="loading" data-today-section="recent">
          <Skeleton className="h-40 w-full" />
        </div>
      ) : transactions.length === 0 ? (
        <div data-today-state="empty" data-today-section="recent">
          <EmptyState
            icon={ReceiptText}
            title={t('money:today.recentEmptyTitle')}
            description={t('money:today.recentEmptyBody')}
          />
        </div>
      ) : (
        <>
          <TransactionList
            transactions={transactions}
            accounts={accounts}
            categories={categories}
            language={language}
          />
          {hasMore && (
            <p className="text-sm text-ink-subtle" data-testid="today-recent-truncated">
              {t('money:today.recentTruncated', { shown: transactions.length })}
            </p>
          )}
        </>
      )}
    </TodaySection>
  )
}
