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
 */
export function RecentTransactionsCard({
  transactions,
  accounts,
  categories,
  language,
  isLoading,
  isError,
  totalAvailable,
}: {
  /** Already sliced to the display limit by the caller. */
  transactions: TransactionView[]
  accounts: AccountView[]
  categories: CategoryView[]
  language: string
  isLoading: boolean
  isError: boolean
  /** How many rows the (already capped) query returned, before the display slice. */
  totalAvailable: number
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  return (
    <TodaySection
      id="today-recent"
      title={t('money:today.recentTitle')}
      action={
        <LinkButton to="/app/money" variant="ghost">
          {t('money:today.viewAccounts')}
        </LinkButton>
      }
    >
      {isError ? (
        <div data-today-state="error" data-today-section="recent">
          <ErrorState tone="warning" title={t('money:today.sectionErrorTitle')}>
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
          {totalAvailable > transactions.length && (
            <p className="text-sm text-ink-subtle">
              {t('money:today.recentTruncated', { shown: transactions.length })}
            </p>
          )}
        </>
      )}
    </TodaySection>
  )
}
