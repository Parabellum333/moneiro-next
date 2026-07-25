import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Archive, FileUp, Pencil, Scale } from 'lucide-react'
import { Alert, Badge, Button, Card, Skeleton } from '@/components/ui'
import { useAccounts, useArchiveAccount, useSavings } from '@/features/finance/useFinance'
import { useDebts } from '@/features/planning/usePlanning'
import { formatMoney, fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { draftFromAccount } from '@/features/finance/components/accountDraft'
import {
  CardCalcPreview,
  LoanCalcPreview,
  SavingsCalcPreview,
} from '@/features/finance/components/productForms'
import { AccountEditModal } from '@/features/finance/components/AccountEditModal'
import type { AccountView } from '@/features/finance/model'

/** Owed magnitude (positive) from a signed liability balance. */
function owedMagnitude(balance: string): string {
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : balance
}

export function AccountDetailPage() {
  const { accountId } = useParams()
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts', 'reconciliation'])
  const navigate = useNavigate()
  const accounts = useAccounts()
  const debts = useDebts()
  const savingsQuery = useSavings()
  const archive = useArchiveAccount()
  const [editOpen, setEditOpen] = useState(false)

  const account = (accounts.data ?? []).find((a) => a.id === accountId) ?? null
  const debt =
    (debts.data ?? []).find((d) => d.account_id === accountId && !d.is_archived) ?? null
  const savings =
    (savingsQuery.data ?? []).find((s) => s.account_id === accountId && !s.is_archived) ?? null

  const draft = useMemo(
    () => (account ? draftFromAccount(account, debt, savings) : null),
    [account, debt, savings],
  )

  if (accounts.isLoading || accounts.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-28 w-full" />
      </div>
    )
  }

  if (!account) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <Alert tone="warning">{t('money:detail.notFound')}</Alert>
      </div>
    )
  }

  const money = (v: string, cur = account.currency) => formatMoney(v, cur, i18n.language)
  const isLiability = account.is_liability
  const displayBalance = isLiability ? owedMagnitude(account.balance) : account.balance

  return (
    <div className="flex flex-col gap-6">
      <BackLink />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{account.name}</h1>
          <p className="text-sm text-ink-muted">
            {t(`money:accountType.${account.type}`)}
            {account.institution ? ` · ${account.institution}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="secondary"
            leadingIcon={<Pencil className="h-5 w-5" aria-hidden="true" />}
            onClick={() => setEditOpen(true)}
          >
            {t('common:edit')}
          </Button>
          {!account.is_archived && (
            <Button
              variant="secondary"
              leadingIcon={<Archive className="h-5 w-5" aria-hidden="true" />}
              onClick={() =>
                archive.mutate(account.id, { onSuccess: () => navigate('/app/money') })
              }
            >
              {t('money:account.archive')}
            </Button>
          )}
        </div>
      </header>

      <Card elevation="plain" className="flex flex-col gap-1 p-4">
        <span className="text-sm text-ink-muted">
          {isLiability ? t('debts:debt.owed') : t('money:detail.currentBalance')}
        </span>
        <span className="text-3xl font-semibold text-ink">{money(displayBalance)}</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {account.include_in_net_worth && (
            <Badge tone="neutral">{t('money:account.includeInNetWorth')}</Badge>
          )}
          {account.available_for_spending && (
            <Badge tone="positive">{t('money:account.availableForSpending')}</Badge>
          )}
          {account.overdraft_limit && (
            <Badge tone="neutral">
              {t('money:detail.overdraft')}: {money(account.overdraft_limit)}
            </Badge>
          )}
          {account.is_archived && <Badge tone="warning">{t('money:account.archived')}</Badge>}
        </div>
      </Card>

      {!account.is_archived && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            leadingIcon={<FileUp className="h-5 w-5" aria-hidden="true" />}
            onClick={() => navigate(`/app/money/statements/import?account=${account.id}`)}
          >
            {t('reconciliation:actions.import')}
          </Button>
          <Button
            variant="secondary"
            leadingIcon={<Scale className="h-5 w-5" aria-hidden="true" />}
            onClick={() => navigate(`/app/money/${account.id}/reconcile`)}
          >
            {t('reconciliation:actions.reconcile')}
          </Button>
          <Button variant="ghost" onClick={() => navigate('/app/money/statements')}>
            {t('reconciliation:actions.viewStatements')}
          </Button>
        </div>
      )}

      {/* Adaptive terms + estimates */}
      {draft && (account.type === 'card') && (
        <TermsSection title={t('money:detail.cardTerms')}>
          <CardCalcPreview draft={draft} currency={account.currency} language={i18n.language} />
        </TermsSection>
      )}
      {draft && (account.type === 'loan' || (account.type === 'other' && isLiability)) && (
        <TermsSection title={t('money:detail.loanTerms')}>
          <LoanCalcPreview draft={draft} currency={account.currency} language={i18n.language} />
        </TermsSection>
      )}
      {draft && account.type === 'savings' && (
        <TermsSection title={t('money:detail.savingsTerms')}>
          <SavingsCalcPreview draft={draft} currency={account.currency} language={i18n.language} />
        </TermsSection>
      )}
      {account.type === 'investment' && (
        <Alert tone="info">{t('money:wizard.investmentNote')}</Alert>
      )}

      <AccountEditModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        account={account as AccountView}
        debt={debt}
        savings={savings}
      />
    </div>
  )
}

function TermsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}

function BackLink() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts', 'reconciliation'])
  return (
    <Link
      to="/app/money"
      className="inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <ArrowLeft className="h-4 w-4 rtl-flip" aria-hidden="true" />
      {t('money:detail.back')}
    </Link>
  )
}
