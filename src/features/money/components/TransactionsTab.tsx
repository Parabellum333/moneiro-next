import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, ReceiptText, SearchX } from 'lucide-react'
import { Button, EmptyState, ErrorState, Skeleton } from '@/components/ui'
import { TransactionList } from '@/features/finance/components/TransactionList'
import { TransactionFormModal } from '@/features/finance/components/TransactionFormModal'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { DESKTOP_ADD_BUTTON_CLASS, TRANSACTIONS_QUERY_LIMIT } from '../moneyContract'
import {
  currenciesIn,
  EMPTY_FILTERS,
  filterTransactions,
  hasActiveFilters,
  typesIn,
} from '../transactionFilters'
import type { TransactionFilterState } from '../transactionFilters'
import { TransactionFilterBar } from './TransactionFilterBar'

/**
 * Premium 1.0 Gate 9a — Money's real Transactions tab.
 *
 * Reuses the existing `TransactionList` (with its inline edit/archive and its
 * own confirmation) and the existing `TransactionFormModal` for create — there
 * is no second list, no second form, no second validation and no second
 * payload anywhere in this gate.
 *
 * Scope honesty: the underlying query is capped at 100 rows, so this tab never
 * claims to search "all transactions". It states, in words, exactly which set
 * was searched, and the result count always refers to that same set.
 */
export function TransactionsTab({
  transactions,
  accounts,
  categories,
  language,
  isLoading,
  isError,
  initialSearch = '',
}: {
  transactions: TransactionView[]
  accounts: AccountView[]
  categories: CategoryView[]
  language: string
  isLoading: boolean
  isError: boolean
  /** Dev-preview only: start with this search term already applied, so a
   *  capture can show a real filtered state without DOM manipulation. */
  initialSearch?: string
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const [filters, setFilters] = useState<TransactionFilterState>({
    ...EMPTY_FILTERS,
    text: initialSearch,
  })
  const [expanded, setExpanded] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.is_archived), [accounts])
  const visible = useMemo(() => filterTransactions(transactions, filters), [transactions, filters])
  const currencies = useMemo(() => currenciesIn(transactions), [transactions])
  const types = useMemo(() => typesIn(transactions), [transactions])

  if (isError) {
    return (
      <div data-money-state="error" data-money-section="transactions">
        <ErrorState tone="warning" title={t('money:money.sectionErrorTitle')}>
          {t('money:money.sectionErrorBody')}
        </ErrorState>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div
        className="flex flex-col gap-3"
        data-money-state="loading"
        data-money-section="transactions"
      >
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const filtered = hasActiveFilters(filters)
  const addButton = (
    <Button
      leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
      onClick={() => setCreateOpen(true)}
      disabled={activeAccounts.length === 0}
      data-testid="money-add-transaction"
    >
      {t('money:money.addTransaction')}
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight text-ink">
          {t('money:money.tabTransactions')}
        </h2>
        {/* Gate 9a.1, Finding D — below `lg` the desktop FAB is absent and the
            bottom bar's centre button is THE Add action, so a page-level Add
            button here would be a second, competing mechanism for the same
            thing. The empty state's own CTA below is contextual onboarding,
            not a duplicate Add control, and stays visible. */}
        {transactions.length > 0 && (
          <div className={DESKTOP_ADD_BUTTON_CLASS}>{addButton}</div>
        )}
      </div>

      {/* "You have no transactions" and "nothing matched your filters" are
          different facts and get different screens — never the same state. */}
      {transactions.length === 0 ? (
        <div data-money-state="empty" data-money-section="transactions">
          <EmptyState
            icon={ReceiptText}
            title={t('money:money.transactionsEmptyTitle')}
            description={t('money:money.transactionsEmptyBody')}
            actions={activeAccounts.length > 0 ? addButton : undefined}
          />
        </div>
      ) : (
        <>
          <TransactionFilterBar
            filters={filters}
            onChange={setFilters}
            onReset={() => setFilters(EMPTY_FILTERS)}
            accounts={activeAccounts}
            categories={categories}
            currencies={currencies}
            types={types}
            expanded={expanded}
            onToggleExpanded={() => setExpanded((v) => !v)}
          />

          {/* The count and the scope are announced together: a number without
              the set it was counted over would be misleading. */}
          <p
            className="text-sm text-ink-muted"
            role="status"
            aria-live="polite"
            data-testid="txn-results-summary"
          >
            {t('money:money.resultsCount', { count: visible.length })}
            {' · '}
            {transactions.length >= TRANSACTIONS_QUERY_LIMIT
              ? t('money:money.scopeNote', { count: transactions.length })
              : t('money:money.scopeNoteFull', { count: transactions.length })}
          </p>

          {visible.length === 0 ? (
            <div data-money-state="filtered-empty" data-money-section="transactions">
              <EmptyState
                icon={SearchX}
                title={t('money:money.filteredEmptyTitle')}
                description={t('money:money.filteredEmptyBody')}
                actions={
                  filtered ? (
                    <Button variant="secondary" onClick={() => setFilters(EMPTY_FILTERS)}>
                      {t('money:money.filtersReset')}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <TransactionList
              transactions={visible}
              accounts={accounts}
              categories={categories}
              language={language}
            />
          )}
        </>
      )}

      {/* The SAME modal the global Add flow opens — same schema, same payload,
          same household isolation, same cache invalidation. */}
      <TransactionFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        accounts={activeAccounts}
        categories={categories}
      />
    </div>
  )
}
