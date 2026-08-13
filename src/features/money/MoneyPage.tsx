import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus, ChevronRight, Wallet, ArrowLeftRight, Tag } from 'lucide-react'
import { Button, Card, EmptyState, Skeleton } from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts } from '@/features/finance/useFinance'
import { AccountWizard } from '@/features/finance/components/AccountWizard'
import { formatMoney, fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/** Owed magnitude (positive) shown for a liability's signed balance. */
function displayBalance(balance: string, isLiability: boolean): string {
  if (!isLiability) return balance
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : balance
}

export function MoneyPage() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const profile = useProfile()
  const accountsQuery = useAccounts()
  const [wizardOpen, setWizardOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)

  const all = accountsQuery.data ?? []
  const accounts = showArchived ? all : all.filter((a) => !a.is_archived)
  const hasAny = all.some((a) => !a.is_archived)
  const defaultCurrency = profile.data?.base_currency ?? 'RON'

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('money:account.title')}
        </h1>
        {hasAny && (
          <Button
            leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
            onClick={() => setWizardOpen(true)}
          >
            {t('money:add.account')}
          </Button>
        )}
      </header>

      <Link
        to="/app/money/converter"
        className="inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
        {t('money:fx.open')}
      </Link>

      <Link
        to="/app/money/categories"
        className="inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Tag className="h-4 w-4" aria-hidden="true" />
        {t('money:categoryManager.open')}
      </Link>

      {accountsQuery.isLoading || accountsQuery.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : !hasAny ? (
        <EmptyState
          icon={Wallet}
          title={t('money:account.emptyTitle')}
          description={t('money:account.emptyBody')}
          // This EmptyState directly follows the page's own <h1> (no <h2>
          // in between) — headingLevel={2} eliminates the real
          // heading-order defect this exact placement caused (Gate 4b's
          // baselined `empty:Money`/`heading-order` finding). See
          // EmptyState's own headingLevel doc comment.
          headingLevel={2}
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
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {accounts.map((account) => (
              <li key={account.id}>
                <Link
                  to={`/app/money/${account.id}`}
                  className="block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <Card
                    className="flex items-center justify-between gap-4 p-4 transition-colors hover:bg-surface-muted"
                    elevation="plain"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-base font-medium text-ink">
                        {account.name}
                      </span>
                      <span className="truncate text-sm text-ink-muted">
                        {t(`money:accountType.${account.type}`)}
                        {account.institution ? ` · ${account.institution}` : ''}
                        {account.is_archived ? ` · ${t('money:account.archived')}` : ''}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-base font-semibold text-ink">
                        {formatMoney(
                          displayBalance(account.balance, account.is_liability),
                          account.currency,
                          i18n.language,
                        )}
                      </span>
                      <ChevronRight
                        className="h-5 w-5 text-ink-subtle rtl-flip"
                        aria-hidden="true"
                      />
                    </div>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>

          {all.some((a) => a.is_archived) && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="min-h-touch self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t('money:account.showArchived')}
            </button>
          )}
        </>
      )}

      <AccountWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        defaultCurrency={defaultCurrency}
      />
    </div>
  )
}
