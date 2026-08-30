import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ErrorState, ConfirmDialog, useToast } from '@/components/ui'
import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { useAccounts, useHouseholdRole } from '@/features/finance/useFinance'
import type { AccountView } from '@/features/finance/model'
import { useArchiveDebt, useDebts } from '../usePlanning'
import { estimatePayoff, orderDebts } from '../debtPayoff'
import { DebtFormModal } from './DebtFormModal'
import { DebtPaymentModal } from './DebtPaymentModal'
import type { PaymentIntent } from './DebtPaymentModal'
import { CardChargeModal } from './CardChargeModal'
import { DebtPaymentHistorySection } from './DebtPaymentHistorySection'
import { DebtsView } from './DebtsView'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import type { DebtCardModel } from './DebtsView'

/** Owed magnitude (positive) from a signed liability balance. */
function owedFromBalance(balance: string): string {
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : '0.0000'
}

/**
 * Premium 1.0 Gate 10-b — the Debts tab's CONTAINER.
 *
 * It owns the queries, the ordering, the payoff arithmetic, the modals and the
 * router; `DebtsView` owns the pixels and holds none of them. The split is what
 * makes every state of that surface reachable in a test and in the dev harness
 * without a database.
 *
 * The household-wide payment query that used to live here is gone (finding
 * F-10-1). It loaded every payment the household had ever made so each card
 * could slice its own out in the browser. Each card now mounts its own
 * `DebtPaymentHistorySection`, which is one bounded keyset query per debt.
 */
export function DebtsTab() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])
  const navigate = useNavigate()
  const accounts = useAccounts()
  const debts = useDebts()
  const role = useHouseholdRole()

  // Gate write affordances in the UI; RLS remains the real authority. Derived
  // ONCE here and threaded down, so no pure view has to ask. Hidden until the
  // role is known, so a viewer never sees the action even for a frame.
  const canWrite = role.data != null && role.data !== 'viewer'
  // Mode is read ONCE here and threaded down, exactly like `canWrite`. The
  // pure view stays pure, and the two axes compose rather than substitute:
  // a viewer sees neither control in either mode.
  const displayMode = useDisplayMode()

  const [configFor, setConfigFor] = useState<string | null>(null)
  const [payFor, setPayFor] = useState<{ account: AccountView; intent: PaymentIntent } | null>(null)
  const [chargeFor, setChargeFor] = useState<AccountView | null>(null)
  const [archiveDebt, setArchiveDebt] = useState<string | null>(null)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const archive = useArchiveDebt()
  const { toast } = useToast()

  const debtByAccount = useMemo(
    () => new Map((debts.data ?? []).filter((d) => !d.is_archived).map((d) => [d.account_id, d])),
    [debts.data],
  )

  /**
   * The cards, in payoff order, with each debt's own figures.
   *
   * `owed` comes from the ACCOUNT BALANCE and `payoff` from the balance, the
   * APR and the minimum payment — never from the payment history, which is
   * paginated and could only ever supply a partial sum.
   */
  const cards = useMemo<DebtCardModel[]>(() => {
    const liabilities = (accounts.data ?? []).filter((a) => a.is_liability && !a.is_archived)
    const strategy = (debts.data ?? []).find((d) => d.strategy)?.strategy ?? 'minimum'

    const ordered = orderDebts(
      liabilities
        .filter((a) => debtByAccount.has(a.id))
        .map((a) => ({ id: a.id, owed: owedFromBalance(a.balance), apr: debtByAccount.get(a.id)!.apr })),
      strategy,
    ).map((d) => d.id)

    return [...liabilities]
      .sort((a, b) => ordered.indexOf(a.id) - ordered.indexOf(b.id))
      .map((account) => {
        const debt = debtByAccount.get(account.id) ?? null
        const owed = owedFromBalance(account.balance)
        return {
          account,
          debt,
          owed,
          payoff:
            debt && debt.min_payment
              ? estimatePayoff({ owed, apr: debt.apr, monthlyPayment: debt.min_payment })
              : null,
        }
      })
  }, [accounts.data, debts.data, debtByAccount])

  return (
    <>
      {role.isError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={() => {
            void role.refetch()
          }}
          retryLabel={t('common:retry')}
          className="mb-4"
        >
          {t('common:loadError')}
        </ErrorState>
      )}
      <DebtsView
        debts={cards}
        canWrite={canWrite}
        showContractEditing={displayMode.isVisible('debt.contractEditing')}
        showCardCharge={displayMode.isVisible('debt.cardCharge')}
        isLoading={accounts.isLoading || debts.isLoading}
        // A failed query is not an empty household, and must never render as
        // one. Either query failing makes the list unknowable.
        isError={accounts.isError || debts.isError}
        language={i18n.language}
        onRetry={() => {
          void accounts.refetch()
          void debts.refetch()
        }}
        onDetails={(accountId) => navigate(`/app/plans/debt/${accountId}`)}
        onConfigure={setConfigFor}
        onArchive={setArchiveDebt}
        onPay={(account, intent) => setPayFor({ account, intent })}
        onCharge={setChargeFor}
        renderHistory={(account) => (
          <DebtPaymentHistorySection
            debtAccountId={account.id}
            currency={account.currency}
            canWrite={canWrite}
          />
        )}
      />

      {configFor && (
        <DebtFormModal open onClose={() => setConfigFor(null)} accountId={configFor} debt={debtByAccount.get(configFor) ?? null} />
      )}
      {payFor && (
        <DebtPaymentModal
          open
          onClose={() => setPayFor(null)}
          account={payFor.account}
          debt={debtByAccount.get(payFor.account.id) ?? null}
          accounts={(accounts.data ?? []).filter((a) => !a.is_archived)}
          intent={payFor.intent}
        />
      )}
      {chargeFor && (
        <CardChargeModal open onClose={() => setChargeFor(null)} account={chargeFor} />
      )}

      <ConfirmDialog
        open={archiveDebt !== null}
        onClose={() => {
          setArchiveDebt(null)
          setArchiveError(null)
        }}
        onConfirm={() => {
          if (!archiveDebt) return
          setArchiveError(null)
          archive.mutate(archiveDebt, {
            onSuccess: () => {
              toast({ message: t('debts:debt.archived'), tone: 'positive' })
              setArchiveDebt(null)
            },
            onError: () => setArchiveError(t('common:saveError')),
          })
        }}
        title={t('debts:debt.archiveTitle')}
        body={t('debts:debt.archiveConfirm')}
        confirmLabel={t('debts:debt.archive')}
        cancelLabel={t('common:cancel')}
        closeLabel={t('common:close')}
        pending={archive.isPending}
        error={archiveError}
      />
    </>
  )
}
