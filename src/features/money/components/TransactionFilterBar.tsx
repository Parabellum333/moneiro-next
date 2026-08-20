import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Filter, X } from 'lucide-react'
import { Button, Card, Input, Select } from '@/components/ui'
import type { SelectOption } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { categoryLabel } from '@/features/finance/model'
import type { AccountView, CategoryView, TransactionType } from '@/features/finance/model'
import {
  activeFilterCount,
  hasActiveFilters,
  UNCATEGORIZED,
} from '../transactionFilters'
import type { TransactionFilterState } from '../transactionFilters'

/**
 * Premium 1.0 Gate 9a — search + filters for Money → Transactions.
 *
 * Every control is a real, labelled form control (never a styled div), so the
 * whole bar is keyboard-operable and announced correctly. The panel is a
 * disclosure rather than a permanently expanded block: on a 390px phone six
 * always-open selects would push the list itself off-screen.
 *
 * Gate 9b-e-g — every control here now parameterises a real query, search
 * included. The search box is still an uncontrolled-feeling, immediately
 * responsive input: it renders from filter state on every keystroke, and the
 * DEBOUNCE that keeps this from becoming one request per character lives in
 * `MoneyPage`, next to the query it protects, rather than in this view.
 */
export function TransactionFilterBar({
  filters,
  onChange,
  onReset,
  accounts,
  categories,
  currencies,
  types,
  expanded,
  onToggleExpanded,
}: {
  filters: TransactionFilterState
  onChange: (next: TransactionFilterState) => void
  onReset: () => void
  accounts: AccountView[]
  categories: CategoryView[]
  currencies: string[]
  /** Gate 9b-e-e-b — the static domain list, never derived from loaded rows. */
  types: readonly TransactionType[]
  expanded: boolean
  onToggleExpanded: () => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const panelId = useId()
  const set = <K extends keyof TransactionFilterState>(
    key: K,
    value: TransactionFilterState[K],
  ) => onChange({ ...filters, [key]: value })

  const all = { value: '', label: t('money:money.filterAll') }
  const accountOptions: SelectOption[] = [
    all,
    ...accounts.map((a) => ({ value: a.id, label: a.name })),
  ]
  const categoryOptions: SelectOption[] = [
    all,
    { value: UNCATEGORIZED, label: t('money:money.filterUncategorized') },
    ...categories.map((c) => ({
      value: c.id,
      label: categoryLabel(c, (k) => tk(t, k)),
    })),
  ]
  const typeLabel = (type: TransactionType): string => {
    if (type === 'income') return t('money:txn.income')
    if (type === 'expense') return t('money:txn.expense')
    if (type === 'transfer') return t('money:money.typeTransfer')
    return t('money:money.typeAdjustment')
  }
  const typeOptions: SelectOption[] = [all, ...types.map((v) => ({ value: v, label: typeLabel(v) }))]
  const currencyOptions: SelectOption[] = [all, ...currencies.map((c) => ({ value: c, label: c }))]

  const activeCount = activeFilterCount(filters)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {/* `Input` forwards className to the <input> itself, so the growth
            has to live on a wrapper. */}
        <div className="sm:flex-1">
          <Input
            label={t('money:money.transactionsSearchLabel')}
            placeholder={t('money:money.transactionsSearchPlaceholder')}
            type="search"
            value={filters.text}
            onChange={(e) => set('text', e.target.value)}
            data-testid="txn-search"
          />
        </div>
        {/* Gate 9b-e-e-b — `flex-wrap`, and no `shrink-0`. With a filter
            active both buttons render, and at 320px their combined
            `whitespace-nowrap` width exceeded the content box: the reset
            button ran 39px past the viewport. Wrapping is the fix; shrinking
            would clip the labels instead. */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            leadingIcon={<Filter className="h-5 w-5" aria-hidden="true" />}
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            aria-controls={panelId}
            data-testid="txn-filters-toggle"
          >
            {expanded ? t('money:money.filtersHide') : t('money:money.filtersShow')}
            {activeCount > 0 && ` · ${t('money:money.filtersActive', { count: activeCount })}`}
          </Button>
          {hasActiveFilters(filters) && (
            <Button
              variant="ghost"
              leadingIcon={<X className="h-5 w-5" aria-hidden="true" />}
              onClick={onReset}
              data-testid="txn-filters-reset"
            >
              {t('money:money.filtersReset')}
            </Button>
          )}
        </div>
      </div>

      {expanded && (
        <Card id={panelId} elevation="plain" className="p-4">
          <fieldset className="flex flex-col gap-4">
            <legend className="sr-only">{t('money:money.filtersTitle')}</legend>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Select
                label={t('money:money.filterAccount')}
                options={accountOptions}
                value={filters.accountId}
                onChange={(e) => set('accountId', e.target.value)}
                data-testid="txn-filter-account"
              />
              <Select
                label={t('money:money.filterCategory')}
                options={categoryOptions}
                value={filters.categoryId}
                onChange={(e) => set('categoryId', e.target.value)}
                data-testid="txn-filter-category"
              />
              <Select
                label={t('money:money.filterType')}
                options={typeOptions}
                value={filters.type}
                onChange={(e) => set('type', e.target.value as TransactionFilterState['type'])}
                data-testid="txn-filter-type"
              />
              <Select
                label={t('money:money.filterCurrency')}
                options={currencyOptions}
                value={filters.currency}
                onChange={(e) => set('currency', e.target.value)}
                data-testid="txn-filter-currency"
              />
              <Input
                label={t('money:money.filterFrom')}
                type="date"
                value={filters.from}
                onChange={(e) => set('from', e.target.value)}
                data-testid="txn-filter-from"
              />
              <Input
                label={t('money:money.filterTo')}
                type="date"
                value={filters.to}
                onChange={(e) => set('to', e.target.value)}
                data-testid="txn-filter-to"
              />
            </div>
          </fieldset>
        </Card>
      )}
    </div>
  )
}
