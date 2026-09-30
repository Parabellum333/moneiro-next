import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Plus, Wallet } from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LinkButton,
  Skeleton,
} from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import { AccountWizard } from '@/features/finance/components/AccountWizard'
import type { AccountView } from '@/features/finance/model'
import { cn } from '@/lib/cn'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { DESKTOP_ADD_BUTTON_CLASS, MONEY_MASTER_DETAIL_QUERY } from '../moneyContract'
import { displayBalanceFor, totalsByCurrency } from '../accountsModel'

/**
 * Premium 1.0 Gate 9a — Money's Accounts tab.
 *
 * From `xl` up this is a master-detail: the list on the left, a summary of the
 * selected account on the right, with a real link through to the unchanged
 * `/app/money/:accountId` page, which remains the canonical detail surface
 * (its route, its content and its own actions are untouched by this gate).
 * Selection lives in the URL (`?tab=accounts&account=<id>`), so a refresh or a
 * shared link restores exactly the same account.
 *
 * BELOW that width there is no panel, so there is no selection either — Gate
 * 9a.1, Finding A. In V1 a narrow viewport still let a row set `?account=`
 * and show a "Selected" badge while nothing appeared, and the user had to
 * discover a separate chevron to actually open the account. Now each row is a
 * single link straight to the detail page: one destination, one accessible
 * name, no nested interactive elements, and no state that leads nowhere.
 * That is the linear flow the shell contract asks for.
 */
export function AccountsTab({
  accounts,
  language,
  isLoading,
  isError,
  selectedId,
  onSelect,
  defaultCurrency,
  onRetry,
}: {
  accounts: AccountView[]
  language: string
  isLoading: boolean
  isError: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  defaultCurrency: string
  onRetry?: () => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const [wizardOpen, setWizardOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  // The single source for "is there a detail panel to select into?" — the same
  // constant the CSS grid below uses, so behaviour and layout cannot diverge.
  const isMasterDetail = useMediaQuery(MONEY_MASTER_DETAIL_QUERY)

  const active = useMemo(() => accounts.filter((a) => !a.is_archived), [accounts])
  const visible = showArchived ? accounts : active
  const hasArchived = accounts.some((a) => a.is_archived)
  const totals = useMemo(() => totalsByCurrency(accounts), [accounts])
  const selected = visible.find((a) => a.id === selectedId) ?? null

  const addButton = (
    <Button
      leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
      onClick={() => setWizardOpen(true)}
      data-testid="money-add-account"
    >
      {t('money:add.account')}
    </Button>
  )

  if (isError) {
    return (
      <div data-money-state="error" data-money-section="accounts">
        <ErrorState
          tone="warning"
          title={t('money:money.sectionErrorTitle')}
          onRetry={onRetry}
          retryLabel={t('common:retry')}
        >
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
        data-money-section="accounts"
      >
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight text-ink">
          {t('money:account.title')}
        </h2>
        {/* Gate 9a.1, Finding D — below `lg` the desktop FAB is absent and the
            bottom bar's centre button is THE Add action, so a page-level Add
            button here would be a second, competing mechanism for the same
            thing. */}
        {active.length > 0 && (
          <div className={DESKTOP_ADD_BUTTON_CLASS}>{addButton}</div>
        )}
      </div>

      {active.length === 0 && !showArchived ? (
        <div data-money-state="empty" data-money-section="accounts">
          <EmptyState
            icon={Wallet}
            title={t('money:account.emptyTitle')}
            description={t('money:account.emptyBody')}
            actions={
              <Button
                size="lg"
                leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
                onClick={() => setWizardOpen(true)}
              >
                {t('money:account.addFirst')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-3">
            <ul className="flex flex-col gap-3" aria-label={t('money:money.accountsListLabel')}>
              {visible.map((account) => (
                <li key={account.id}>
                  <AccountRow
                    account={account}
                    language={language}
                    isMasterDetail={isMasterDetail}
                    isSelected={isMasterDetail && account.id === selectedId}
                    onSelect={() => onSelect(account.id)}
                  />
                </li>
              ))}
            </ul>

            {hasArchived && (
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="min-h-touch self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                data-testid="money-toggle-archived"
              >
                {t('money:account.showArchived')}
              </button>
            )}

            {totals.length > 0 && (
              <Card elevation="plain" className="flex flex-col gap-2 p-4">
                <h3 className="text-sm font-semibold text-ink">
                  {t('money:money.accountsTotalsTitle')}
                </h3>
                {/* Strictly per currency — never a combined figure, because no
                    authorised FX conversion exists for balances. */}
                <ul className="flex flex-col gap-1">
                  {totals.map((row) => (
                    <li
                      key={row.currency}
                      className="flex items-baseline justify-between gap-4 text-sm"
                    >
                      <span className="text-ink-muted">{row.currency}</span>
                      <span className="font-semibold text-ink">
                        {formatMoney(row.netWorth, row.currency, language)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-ink-subtle">{t('money:today.balancesPerCurrencyNote')}</p>
              </Card>
            )}
          </div>

          {/* Desktop-only detail pane. Below `xl` it is not rendered AT ALL
              (not merely hidden by CSS), so narrower screens get the linear
              list → page flow with no leftover panel in the accessibility
              tree — the FAB gutter leaves ~632px of content at 1024, which is
              one readable column, not two. */}
          {isMasterDetail && (
            <div className="min-w-0">
              <AccountPreview account={selected} language={language} />
            </div>
          )}
        </div>
      )}

      <AccountWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        defaultCurrency={defaultCurrency}
      />
    </div>
  )
}

/**
 * One account row.
 *
 * Gate 9a.1, Finding A — the row has TWO shapes, chosen by the same
 * breakpoint the panel uses:
 *
 *  - **master-detail (`xl`+)**: a select button (fills the side panel) plus a
 *    separate link to the full page. Two controls, deliberately: selecting and
 *    navigating are different intents, and a link that also mutated selection
 *    would make "open in a new tab" behave differently from a click. The
 *    selected state is never colour-only — it carries `aria-current` and a
 *    visible "Selected" badge.
 *  - **linear (below `xl`)**: ONE link to `/app/money/:accountId`. No
 *    selection, no badge, no `aria-current`, no second control — because
 *    there is no panel for a selection to fill, and V1's version of this row
 *    set `?account=` with nothing visible happening.
 *
 * In both shapes the accessible name names the account and says what
 * activating it does, and no interactive element is nested inside another.
 */
function AccountRow({
  account,
  language,
  isMasterDetail,
  isSelected,
  onSelect,
}: {
  account: AccountView
  language: string
  isMasterDetail: boolean
  isSelected: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const balance = displayBalanceFor(account)

  const body = (
    <>
      <span className="flex min-w-0 flex-col">
        <span className="flex flex-wrap items-center gap-2">
          <span className="truncate text-base font-medium text-ink">{account.name}</span>
          {isSelected && <Badge tone="primary">{t('money:money.accountSelected')}</Badge>}
          {account.is_archived && <Badge tone="warning">{t('money:account.archived')}</Badge>}
        </span>
        <span className="truncate text-sm text-ink-muted">
          {t(`money:accountType.${account.type}`)}
          {account.institution ? ` · ${account.institution}` : ''}
        </span>
      </span>
      <span className="shrink-0 text-base font-semibold text-ink">
        {formatMoney(balance, account.currency, language)}
      </span>
    </>
  )

  const surface =
    'flex min-w-0 flex-1 items-center justify-between gap-4 rounded-xl border p-4 text-start ' +
    'transition-colors focus-visible:outline focus-visible:outline-2 ' +
    'focus-visible:outline-offset-2 focus-visible:outline-focus'

  if (!isMasterDetail) {
    return (
      <Link
        to={`/app/money/${account.id}`}
        aria-label={t('money:money.accountOpen', { name: account.name })}
        className={cn(surface, 'flex border-border bg-surface hover:bg-surface-muted')}
        data-testid={`account-row-${account.id}`}
      >
        {body}
        <ChevronRight className="h-5 w-5 shrink-0 text-ink-subtle rtl-flip" aria-hidden="true" />
      </Link>
    )
  }

  return (
    <div className="flex items-stretch gap-2">
      <button
        type="button"
        onClick={onSelect}
        aria-current={isSelected ? 'true' : undefined}
        aria-label={t('money:money.accountSelect', { name: account.name })}
        className={cn(
          surface,
          isSelected
            ? 'border-primary bg-primary-soft'
            : 'border-border bg-surface hover:bg-surface-muted',
        )}
        data-testid={`account-row-${account.id}`}
      >
        {body}
      </button>

      <Link
        to={`/app/money/${account.id}`}
        aria-label={t('money:money.accountOpen', { name: account.name })}
        className="flex min-h-touch min-w-touch items-center justify-center rounded-xl border border-border bg-surface px-2 text-ink-subtle transition-colors hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        data-testid={`account-open-${account.id}`}
      >
        <ChevronRight className="h-5 w-5 rtl-flip" aria-hidden="true" />
      </Link>
    </div>
  )
}

/**
 * The desktop side panel: a summary only. The canonical, complete account
 * surface stays `/app/money/:accountId` — this gate deliberately does not
 * duplicate its terms sections, statement actions or edit/archive controls.
 */
function AccountPreview({
  account,
  language,
}: {
  account: AccountView | null
  language: string
}) {
  // `debts` is needed for the liability wording, exactly as
  // AccountDetailPage already loads it.
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])

  if (!account) {
    return (
      <Card className="flex flex-col gap-2" data-testid="account-preview-empty">
        <h3 className="text-base font-semibold text-ink">
          {t('money:money.accountPreviewTitle')}
        </h3>
        <p className="text-sm text-ink-muted">{t('money:money.accountPreviewEmpty')}</p>
      </Card>
    )
  }

  return (
    <Card className="flex flex-col gap-4" data-testid="account-preview">
      <div className="flex flex-col gap-1">
        <h3 className="text-base font-semibold text-ink">{account.name}</h3>
        <span className="text-sm text-ink-muted">
          {t(`money:accountType.${account.type}`)}
          {account.institution ? ` · ${account.institution}` : ''}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-sm text-ink-muted">
          {account.is_liability ? t('debts:debt.owed') : t('money:detail.currentBalance')}
        </span>
        <span className="text-3xl font-semibold tracking-tight text-ink">
          {formatMoney(displayBalanceFor(account), account.currency, language)}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {account.include_in_net_worth && (
          <Badge tone="neutral">{t('money:account.includeInNetWorth')}</Badge>
        )}
        {account.available_for_spending && (
          <Badge tone="positive">{t('money:account.availableForSpending')}</Badge>
        )}
        {account.overdraft_limit && (
          <Badge tone="neutral">
            {t('money:detail.overdraft')}:{' '}
            {formatMoney(account.overdraft_limit, account.currency, language)}
          </Badge>
        )}
        {account.is_archived && <Badge tone="warning">{t('money:account.archived')}</Badge>}
      </div>

      <LinkButton to={`/app/money/${account.id}`} variant="secondary">
        {t('money:money.accountOpenFull')}
      </LinkButton>
    </Card>
  )
}
