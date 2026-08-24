import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Archive, FileUp, Pencil, Scale, Undo2 } from 'lucide-react'
import {
  Alert,
  BackLink,
  Badge,
  Button,
  Card,
  PageHeader,
  Skeleton,
} from '@/components/ui'
import {
  useAccounts,
  useArchiveAccount,
  useCategories,
  useRestoreAccount,
  useSavings,
} from '@/features/finance/useFinance'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'
import { useDebts } from '@/features/planning/usePlanning'
import { formatMoney, fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { draftFromAccount } from '@/features/finance/components/accountDraft'
import type { AccountDraft } from '@/features/finance/components/accountDraft'
import {
  CardCalcPreview,
  LoanCalcPreview,
  SavingsCalcPreview,
} from '@/features/finance/components/productForms'
import { AccountEditModal } from '@/features/finance/components/AccountEditModal'
import { tk } from '@/i18n/tk'
import { errorKeyFor } from '@/features/finance/writeErrors'
import { categoryLabel as resolveCategoryLabel } from '@/features/finance/model'
import type { AccountView, SavingsDetailView } from '@/features/finance/model'
import { AccountLedgerSection } from './components/AccountLedgerSection'
import { buildLedgerView } from './ledgerModel'
import type { LedgerView } from './ledgerModel'
import { LEDGER_QUERY_LIMIT } from './ledgerContract'
import { useAccountLedger } from './useLedger'
import type { DebtDetailView } from '@/features/planning/model'

/** Owed magnitude (positive) from a signed liability balance. */
function owedMagnitude(balance: string): string {
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : balance
}

/**
 * Gate 9a.1, Finding B — the CONTAINER: routing, hooks, mutations. It owns
 * every side effect and hands an already-resolved account to the pure view
 * below, which is the exact markup this route renders. Nothing is duplicated
 * anywhere: the dev preview mounts `AccountDetailView` itself, so a capture
 * of "the account detail page" really is this page.
 */
export function AccountDetailPage() {
  const { accountId } = useParams()
  const { i18n } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'money',
    'debts',
    'reconciliation',
  ])
  const navigate = useNavigate()
  const accounts = useAccounts()
  const debts = useDebts()
  const savingsQuery = useSavings()
  const categories = useCategories()
  const archive = useArchiveAccount()
  const restore = useRestoreAccount()
  const planLimitGate = usePlanLimitGate()
  const ledgerQuery = useAccountLedger(accountId)
  const [editOpen, setEditOpen] = useState(false)
  const [lifecycleError, setLifecycleError] = useState<string | null>(null)

  const account = (accounts.data ?? []).find((a) => a.id === accountId) ?? null
  const debt =
    (debts.data ?? []).find((d) => d.account_id === accountId && !d.is_archived) ??
    null
  const savings =
    (savingsQuery.data ?? []).find(
      (s) => s.account_id === accountId && !s.is_archived,
    ) ?? null

  const draft = useMemo(
    () => (account ? draftFromAccount(account, debt, savings) : null),
    [account, debt, savings],
  )

  // The ledger's ONLY anchor is the account's own opening balance; the view
  // gets a finished model and never touches a transaction row itself.
  //
  // Gate 9b-e-b — the model's contract is unchanged: `isTruncated` still means
  // "this is not the whole history, so no running balance". Only its SOURCE
  // moved, from one page's sentinel to "more pages exist". Once the last page
  // is loaded the history is complete and the balances appear.
  const ledger = useMemo<LedgerView | null>(
    () =>
      account && !ledgerQuery.isLoading && !ledgerQuery.isError
        ? buildLedgerView({
            list: {
              rows: ledgerQuery.rows,
              limit: LEDGER_QUERY_LIMIT,
              loadedCount: ledgerQuery.loadedCount,
              isTruncated: ledgerQuery.hasNextPage,
            },
            accountId: account.id,
            initialBalance: account.initial_balance,
          })
        : null,
    [
      account,
      ledgerQuery.rows,
      ledgerQuery.loadedCount,
      ledgerQuery.hasNextPage,
      ledgerQuery.isLoading,
      ledgerQuery.isError,
    ],
  )

  const accountsById = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.id, a.name])),
    [accounts.data],
  )
  const categoriesById = useMemo(
    () => new Map((categories.data ?? []).map((c) => [c.id, c])),
    [categories.data],
  )

  const restoreAccount = () => {
    if (!account) return
    const activeCount = (accounts.data ?? []).filter(
      (candidate) => !candidate.is_archived,
    ).length
    if (!planLimitGate.checkActiveCount('accounts', activeCount)) return
    setLifecycleError(null)
    restore.mutate(account.id, {
      onError: (error) => {
        if (!planLimitGate.handleError(error)) setLifecycleError(errorKeyFor(error))
      },
    })
  }

  return (
    <>
      <AccountDetailView
        account={account}
        debt={debt}
        savings={savings}
        draft={draft}
        language={i18n.language}
        isLoading={accounts.isLoading || accounts.isPending}
        isError={accounts.isError}
        editOpen={editOpen}
        onEdit={() => setEditOpen(true)}
        onCloseEdit={() => setEditOpen(false)}
        onArchive={() => {
          if (!account) return
          setLifecycleError(null)
          archive.mutate(account.id, {
            onSuccess: () => navigate('/app/money?tab=accounts'),
            onError: (error) => setLifecycleError(errorKeyFor(error)),
          })
        }}
        onRestore={restoreAccount}
        lifecyclePending={archive.isPending || restore.isPending}
        lifecycleError={lifecycleError}
        onNavigate={navigate}
        ledger={ledger}
        ledgerLoading={ledgerQuery.isLoading}
        ledgerError={ledgerQuery.isError}
        hasNextPage={ledgerQuery.hasNextPage}
        isFetchingNextPage={ledgerQuery.isFetchingNextPage}
        isNextPageError={ledgerQuery.isNextPageError}
        pageCount={ledgerQuery.pageCount}
        onLoadMore={ledgerQuery.fetchNextPage}
        accountName={(id) => accountsById.get(id) ?? null}
        categoryLabel={(id) => {
          const category = categoriesById.get(id)
          return category
            ? resolveCategoryLabel(category, (key) => tk(i18n.t, key))
            : null
        }}
      />
      {planLimitGate.dialogProps && (
        <PlanLimitDialog {...planLimitGate.dialogProps} />
      )}
    </>
  )
}

export interface AccountDetailViewProps {
  account: AccountView | null
  debt: DebtDetailView | null
  savings: SavingsDetailView | null
  draft: AccountDraft | null
  language: string
  isLoading: boolean
  isError?: boolean
  editOpen: boolean
  onEdit: () => void
  onCloseEdit: () => void
  onArchive: () => void
  onRestore?: () => void
  lifecyclePending?: boolean
  lifecycleError?: string | null
  onNavigate: (path: string) => void
  /** Gate 9b-d-a — the per-account ledger, already modelled. */
  ledger?: LedgerView | null
  ledgerLoading?: boolean
  ledgerError?: boolean
  accountName?: (accountId: string) => string | null
  categoryLabel?: (categoryId: string) => string | null
  /** Gate 9b-e-b — keyset pagination, passed straight through to the section. */
  hasNextPage?: boolean
  isFetchingNextPage?: boolean
  isNextPageError?: boolean
  pageCount?: number
  onLoadMore?: () => void
}

/**
 * Gate 9a.1 — the pure view for `/app/money/:accountId`. Extracted, not
 * copied: `AccountDetailPage` renders exactly this, so the dev preview and
 * production cannot drift. No hooks that fetch, no routing, no mutation —
 * every action arrives as a callback.
 *
 * Nothing about this page's behaviour changed in Gate 9a.1: the same header,
 * the same balance and badges, the same statement/reconcile actions, the same
 * adaptive card/loan/savings terms, archive still separate from edit, and
 * archived accounts are read-only except for the checked restore lifecycle.
 */
export function AccountDetailView({
  account,
  debt,
  savings,
  draft,
  language,
  isLoading,
  isError = false,
  editOpen,
  onEdit,
  onCloseEdit,
  onArchive,
  onRestore = () => undefined,
  lifecyclePending = false,
  lifecycleError = null,
  onNavigate,
  ledger = null,
  ledgerLoading = false,
  ledgerError = false,
  accountName = () => null,
  categoryLabel = () => null,
  hasNextPage = false,
  isFetchingNextPage = false,
  isNextPageError = false,
  pageCount = 0,
  onLoadMore,
}: AccountDetailViewProps) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'money',
    'debts',
    'reconciliation',
  ])

  if (isLoading) {
    return (
      <div
        className="flex flex-col gap-4"
        data-money-state="loading"
        data-money-section="account-detail"
      >
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-28 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      <div
        className="flex flex-col gap-4"
        data-money-state="error"
        data-money-section="account-detail"
      >
        <BackLink to="/app/money?tab=accounts">{t('money:detail.back')}</BackLink>
        <Alert tone="danger">{t('common:loadError')}</Alert>
      </div>
    )
  }

  if (!account) {
    return (
      <div
        className="flex flex-col gap-4"
        data-money-state="not-found"
        data-money-section="account-detail"
      >
        <BackLink to="/app/money?tab=accounts">{t('money:detail.back')}</BackLink>
        <Alert tone="warning">{t('money:detail.notFound')}</Alert>
      </div>
    )
  }

  const money = (v: string, cur = account.currency) => formatMoney(v, cur, language)
  const isLiability = account.is_liability
  const displayBalance = isLiability
    ? owedMagnitude(account.balance)
    : account.balance

  return (
    <div className="flex flex-col gap-6">
      <BackLink to="/app/money?tab=accounts">{t('money:detail.back')}</BackLink>

      <PageHeader
        title={account.name}
        description={
          <>
            {t(`money:accountType.${account.type}`)}
            {account.institution ? ` · ${account.institution}` : ''}
          </>
        }
        actions={
          <>
            {account.is_archived ? (
              <Button
                variant="secondary"
                leadingIcon={<Undo2 className="h-5 w-5" aria-hidden="true" />}
                onClick={onRestore}
                loading={lifecyclePending}
              >
                {t('money:account.restore')}
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  leadingIcon={<Pencil className="h-5 w-5" aria-hidden="true" />}
                  onClick={onEdit}
                >
                  {t('common:edit')}
                </Button>
                <Button
                  variant="secondary"
                  leadingIcon={<Archive className="h-5 w-5" aria-hidden="true" />}
                  onClick={onArchive}
                  loading={lifecyclePending}
                >
                  {t('money:account.archive')}
                </Button>
              </>
            )}
          </>
        }
      />

      {lifecycleError && <Alert tone="danger">{tk(t, lifecycleError)}</Alert>}

      <Card elevation="plain" className="flex flex-col gap-1 p-4">
        <span className="text-sm text-ink-muted">
          {isLiability ? t('debts:debt.owed') : t('money:detail.currentBalance')}
        </span>
        <span className="text-3xl font-semibold text-ink">
          {money(displayBalance)}
        </span>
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
          {account.is_archived && (
            <Badge tone="warning">{t('money:account.archived')}</Badge>
          )}
        </div>
      </Card>

      {!account.is_archived && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            leadingIcon={<FileUp className="h-5 w-5" aria-hidden="true" />}
            onClick={() =>
              onNavigate(`/app/money/statements/import?account=${account.id}`)
            }
          >
            {t('reconciliation:actions.import')}
          </Button>
          <Button
            variant="secondary"
            leadingIcon={<Scale className="h-5 w-5" aria-hidden="true" />}
            onClick={() => onNavigate(`/app/money/${account.id}/reconcile`)}
          >
            {t('reconciliation:actions.reconcile')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => onNavigate('/app/money/statements')}
          >
            {t('reconciliation:actions.viewStatements')}
          </Button>
        </div>
      )}

      {/* Adaptive terms + estimates */}
      {draft && account.type === 'card' && (
        <TermsSection title={t('money:detail.cardTerms')}>
          <CardCalcPreview
            draft={draft}
            currency={account.currency}
            language={language}
          />
        </TermsSection>
      )}
      {draft &&
        (account.type === 'loan' || (account.type === 'other' && isLiability)) && (
          <TermsSection title={t('money:detail.loanTerms')}>
            <LoanCalcPreview
              draft={draft}
              currency={account.currency}
              language={language}
            />
          </TermsSection>
        )}
      {draft && account.type === 'savings' && (
        <TermsSection title={t('money:detail.savingsTerms')}>
          <SavingsCalcPreview
            draft={draft}
            currency={account.currency}
            language={language}
          />
        </TermsSection>
      )}
      {account.type === 'investment' && (
        <Alert tone="info">{t('money:wizard.investmentNote')}</Alert>
      )}

      <AccountLedgerSection
        accountId={account.id}
        accountCurrency={account.currency}
        canonicalBalance={account.balance}
        ledger={ledger}
        isLoading={ledgerLoading}
        isError={ledgerError}
        language={language}
        accountName={accountName}
        categoryLabel={categoryLabel}
        hasNextPage={hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
        isNextPageError={isNextPageError}
        pageCount={pageCount}
        onLoadMore={onLoadMore}
      />

      <AccountEditModal
        open={editOpen}
        onClose={onCloseEdit}
        account={account as AccountView}
        debt={debt}
        savings={savings}
      />
    </div>
  )
}

function TermsSection({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}
