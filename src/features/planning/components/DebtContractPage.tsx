import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toMinorUnits } from '@/features/finance/money'
import { useAccounts, useHouseholdRole } from '@/features/finance/useFinance'
import { useDebts } from '../usePlanning'
import { useDebtRatePeriodsPage } from '../usePlanningHistory'
import { useDebtPaymentTotals } from '../useDebtPayments'
import {
  contractualSchedule,
  currentSchedule,
  owedFromBalance,
} from '../domain/contractSchedule'
import { PrepaymentSimulator } from './PrepaymentSimulator'
import { CardSimulatorPanel } from './CardSimulatorPanel'
import { RateHistorySection } from './RateHistorySection'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import { AdvancedRecordNotice } from '@/features/displayMode/AdvancedRouteGuard'
import { DebtPaymentHistorySection } from './DebtPaymentHistorySection'
import { DebtPaymentModal } from './DebtPaymentModal'
import { ContractModal } from './ContractModal'
import { DebtContractView } from './DebtContractView'

/**
 * Premium 1.0 Gate 10-b — the debt contract page's CONTAINER.
 *
 * It owns the four queries, the router param, the schedule arithmetic and the
 * two modals. `DebtContractView` owns the pixels and holds none of them.
 *
 * The one piece of arithmetic that is NOT here is the "actually paid" total.
 * It used to be summed in this component from every payment the household had
 * ever made; it now comes from `summarize_debt_payments`, computed over the
 * whole history in the database, so pagination cannot make it wrong
 * (finding F-10-2).
 */
export function DebtContractPage() {
  const { accountId } = useParams()
  const { i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const accounts = useAccounts()
  const debts = useDebts()
  const paid = useDebtPaymentTotals(accountId)
  const role = useHouseholdRole()
  const [editOpen, setEditOpen] = useState(false)
  const [prefill, setPrefill] = useState<string | null>(null)

  const account = (accounts.data ?? []).find((a) => a.id === accountId) ?? null
  const debt = (debts.data ?? []).find((x) => x.account_id === accountId && !x.is_archived) ?? null
  const ratePeriods = useDebtRatePeriodsPage(debt?.id)
  const periods = ratePeriods.rows

  const totals = paid.data ?? null
  const owed = account ? owedFromBalance(account.balance) : '0.0000'

  // Real repayment progress from balances, never from estimates.
  const progressPct = (() => {
    if (!account || !debt?.initial_principal) return null
    const orig = toMinorUnits(debt.initial_principal)
    if (orig <= 0n) return null
    const paidPrincipal = orig - toMinorUnits(owed)
    return Number((paidPrincipal * 100n) / orig)
  })()

  // The contractual schedule marks instalments already paid, so it cannot be
  // built until the real count is known. Building it with a placeholder would
  // print a schedule that says the wrong instalments are settled.
  const contractual =
    debt && account && totals && ratePeriods.endReached
      ? contractualSchedule(debt, account, periods, totals.scheduledFulfilledCount)
      : null
  const current = debt && account && ratePeriods.endReached ? currentSchedule(debt, account, periods) : null

  // Gate write affordances in the UI; RLS remains the real authority. Hidden
  // until the role is known so viewers never see the action.
  const canWrite = role.data != null && role.data !== 'viewer'

  /**
   * Gate 12-b — § 7's own-record exception, in the one place it applies.
   *
   * This page is a detail view of the reader's OWN debt. In Simple it renders
   * READ-ONLY rather than redirecting: bouncing someone away from their own
   * contract reads as data loss even though nothing was deleted. All five
   * approved conditions hold — the balance, terms and history stay fully
   * visible; the Advanced actions are simply not rendered; the reason is
   * stated on screen with a one-tap switch; the back link is untouched; and
   * the behaviour is covered by tests.
   */
  const displayMode = useDisplayMode()
  const contractEditing = displayMode.isVisible('debt.contractEditing')
  const simulators = displayMode.isVisible('savings.simulator')
  const rateHistoryVisible = displayMode.isVisible('savings.rateHistory')

  return (
    <>
      <DebtContractView
        account={account}
        debt={debt}
        language={i18n.language}
        isLoading={accounts.isLoading || accounts.isPending}
        isError={accounts.isError || debts.isError}
        owed={owed}
        progressPct={progressPct}
        totals={totals}
        totalsLoading={paid.isLoading}
        contractual={contractual}
        current={current}
        ratesPending={Boolean(debt) && !ratePeriods.endReached && !ratePeriods.isError}
        ratesError={ratePeriods.isError}
        ratesNextError={ratePeriods.isNextPageError}
        ratesInitialLoading={ratePeriods.isLoading}
        ratesFetching={ratePeriods.isFetchingNextPage}
        onLoadRates={ratePeriods.fetchNextPage}
        onRetryRates={ratePeriods.retry}
        onEditContract={() => setEditOpen(true)}
        canWrite={canWrite && contractEditing}
        // Read-only BECAUSE of the mode, which is a different fact from
        // read-only because of the role — and needs a different explanation.
        modeNotice={displayMode.isSimple ? <AdvancedRecordNotice /> : null}
        history={
          account ? (
            <DebtPaymentHistorySection
              debtAccountId={account.id}
              currency={account.currency}
              canWrite={canWrite}
            />
          ) : null
        }
        cardSimulator={simulators && account ? <CardSimulatorPanel account={account} debt={debt} /> : null}
        prepaymentSimulator={
          // The simulator's "use this amount" opens the payment modal, so it is
          // a write affordance too.
          canWrite && simulators && debt && account ? (
            <PrepaymentSimulator
              account={account}
              debt={debt}
              ratePeriods={periods}
              onUseAmount={(extra) => setPrefill(extra)}
            />
          ) : null
        }
        rateHistory={
          debt && rateHistoryVisible ? (
            <RateHistorySection
              debt={debt}
              periods={periods}
              canWrite={canWrite}
              isLoading={ratePeriods.isLoading}
              isError={ratePeriods.isError}
              isNextPageError={ratePeriods.isNextPageError}
              hasNextPage={ratePeriods.hasNextPage}
              isFetchingNextPage={ratePeriods.isFetchingNextPage}
              onLoadMore={ratePeriods.fetchNextPage}
              onRetry={ratePeriods.retry}
            />
          ) : null
        }
      />

      {account && (
        <ContractModal open={editOpen} onClose={() => setEditOpen(false)} account={account} debt={debt} />
      )}
      {debt && account && (
        <DebtPaymentModal
          open={prefill !== null}
          onClose={() => setPrefill(null)}
          account={account}
          debt={debt}
          accounts={(accounts.data ?? []).filter((a) => !a.is_archived)}
          intent="extra"
          prefillTotal={prefill ?? undefined}
        />
      )}
    </>
  )
}
