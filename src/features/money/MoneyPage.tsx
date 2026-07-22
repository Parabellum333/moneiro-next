import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Pencil, Archive, Wallet } from 'lucide-react'
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Skeleton,
} from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts, useArchiveAccount } from '@/features/finance/useFinance'
import { AccountFormModal } from '@/features/finance/components/AccountFormModal'
import { formatMoney } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'

export function MoneyPage() {
  const { t, i18n } = useTranslation()
  const profile = useProfile()
  const accountsQuery = useAccounts()
  const archiveAccount = useArchiveAccount()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AccountView | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const all = accountsQuery.data ?? []
  const accounts = showArchived ? all : all.filter((a) => !a.is_archived)
  const hasAny = all.some((a) => !a.is_archived)
  const defaultCurrency = profile.data?.base_currency ?? 'RON'

  const openNew = () => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = (account: AccountView) => {
    setEditing(account)
    setFormOpen(true)
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('finance.account.title')}
        </h1>
        {hasAny && (
          <Button
            leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
            onClick={openNew}
          >
            {t('finance.add.account')}
          </Button>
        )}
      </header>

      {accountsQuery.isLoading || accountsQuery.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : !hasAny ? (
        <EmptyState
          icon={Wallet}
          title={t('finance.account.emptyTitle')}
          description={t('finance.account.emptyBody')}
          actions={
            <Button
              size="lg"
              leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
              onClick={openNew}
            >
              {t('finance.account.addFirst')}
            </Button>
          }
        />
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {accounts.map((account) => (
              <li key={account.id}>
                <Card
                  className="flex items-center justify-between gap-4 p-4"
                  elevation="plain"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-base font-medium text-ink">
                      {account.name}
                    </span>
                    <span className="truncate text-sm text-ink-muted">
                      {t(`finance.accountType.${account.type}`)}
                      {account.institution ? ` · ${account.institution}` : ''}
                      {account.is_archived ? ` · ${t('finance.account.archived')}` : ''}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-base font-semibold text-ink">
                      {formatMoney(account.balance, account.currency, i18n.language)}
                    </span>
                    <IconButton
                      label={t('common.edit')}
                      icon={<Pencil className="h-5 w-5" />}
                      onClick={() => openEdit(account)}
                    />
                    {!account.is_archived && (
                      <IconButton
                        label={t('finance.account.archive')}
                        icon={<Archive className="h-5 w-5" />}
                        onClick={() => archiveAccount.mutate(account.id)}
                      />
                    )}
                  </div>
                </Card>
              </li>
            ))}
          </ul>

          {all.some((a) => a.is_archived) && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="min-h-touch self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t('finance.account.showArchived')}
            </button>
          )}
        </>
      )}

      <AccountFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        account={editing}
        defaultCurrency={defaultCurrency}
      />
    </div>
  )
}
