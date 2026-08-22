import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CreditCard, Settings2, ArrowLeftRight, Plus, Receipt, FileText, Archive } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView } from '../model'
import type { PayoffResult } from '../debtPayoff'
import type { PaymentIntent } from './DebtPaymentModal'

/**
 * One debt card's data, already resolved by the container.
 *
 * `owed` and `payoff` are computed OUTSIDE this component on purpose. They come
 * from the account balance, the APR and the contract terms — never from the
 * payment history — and keeping the arithmetic in the container means this view
 * cannot quietly start deriving a financial figure of its own.
 */
export interface DebtCardModel {
  account: AccountView
  debt: DebtDetailView | null
  /** Positive magnitude owed, from the signed liability balance. */
  owed: string
  /** Null when there is no minimum payment to estimate from. */
  payoff: PayoffResult | null
}

export interface DebtsViewProps {
  debts: DebtCardModel[]
  /**
   * Gate 11-b (F-11-7) — write affordances are HIDDEN from a viewer.
   *
   * This tab used not to know about roles at all, so a viewer saw Pay, Charge,
   * Reverse and Archive and learned they could not use them only from a server
   * refusal. `DebtContractPage` and `SavingsTab` already derived this; the
   * Debts tab simply never did.
   */
  canWrite: boolean
  /**
   * Gate 12-b — § 6 "Debts … + APR/contract editing" and "+ card-charge
   * recording" are Advanced-only. The debt ACCOUNT, its balance, its APR, its
   * strategy badge and recording a payment are NOT — they stay in both modes,
   * because § 6 keeps "record payment" in Simple and § 2 forbids hiding data.
   */
  showContractEditing: boolean
  showCardCharge: boolean
  isLoading: boolean
  /** The accounts or debts query failed: this is NOT an empty household. */
  isError: boolean
  language: string
  onRetry: () => void
  onDetails: (accountId: string) => void
  onConfigure: (accountId: string) => void
  onArchive: (debtId: string) => void
  onPay: (account: AccountView, intent: PaymentIntent) => void
  onCharge: (account: AccountView) => void
  /**
   * The payment history for one debt.
   *
   * A render prop, not a component, because each debt's history is its own
   * bounded query and React hooks cannot be called in a loop. The container
   * supplies a `DebtPaymentHistorySection` per card; the dev harness supplies a
   * static `DebtPaymentHistory`. Neither can leak a query into this view.
   */
  renderHistory: (account: AccountView) => ReactNode
}

/**
 * Premium 1.0 Gate 10-b — the Debts tab, as a PURE view.
 *
 * It holds no query, no mutation and no router. Every state below is therefore
 * reachable from props alone: loading, a failed load, an empty household, a
 * configured debt, an unconfigured liability, a debt whose payment does not
 * cover its interest.
 *
 * The split matters most for the state that did not exist before: a FAILED
 * load. The previous version checked only `isLoading` and then read
 * `accounts.data ?? []`, so a failed request rendered the empty state — "No
 * liability accounts" — for a household that might have five. That is a claim
 * about the data, made from the absence of data.
 */
export function DebtsView({
  debts,
  canWrite,
  showContractEditing,
  showCardCharge,
  isLoading,
  isError,
  language,
  onRetry,
  onDetails,
  onConfigure,
  onArchive,
  onPay,
  onCharge,
  renderHistory,
}: DebtsViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])
  const money = (amt: string, cur: string) => formatMoney(amt, cur, language)

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3" data-debts-state="loading">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="flex flex-col gap-3" data-debts-state="error">
        <h2 className="text-lg font-semibold text-ink">{t('debts:debt.title')}</h2>
        <Alert tone="danger">{t('debts:debt.loadError')}</Alert>
        <Button variant="secondary" onClick={onRetry} className="min-h-11 self-start" data-debts-action="retry">
          {t('debts:debtPay.historyRetry')}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6" data-debts-state={debts.length === 0 ? 'empty' : 'ready'}>
      <h2 className="text-lg font-semibold text-ink">{t('debts:debt.title')}</h2>

      {debts.length === 0 ? (
        <EmptyState icon={CreditCard} title={t('debts:debt.empty')} description={t('debts:debt.emptyBody')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {debts.map(({ account, debt, owed, payoff }) => {
            const isCard = account.type === 'card'
            return (
              <li key={account.id}>
                <Card elevation="plain" className="flex flex-col gap-4 p-4" data-debt-card={account.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-base font-medium text-ink">{account.name}</span>
                      <span className="text-sm text-ink-muted">
                        {t('debts:debt.owed')}:{' '}
                        <span className="font-semibold text-ink" data-debt-owed={account.id}>
                          {money(owed, account.currency)}
                        </span>
                        {debt ? ` · ${t('debts:debt.apr')} ${debt.apr}` : ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2" data-debt-actions={canWrite ? 'write' : 'read-only'}>
                      {/* Details is a READ action and stays for everyone. */}
                      <Button variant="secondary" leadingIcon={<FileText className="h-5 w-5" aria-hidden="true" />} onClick={() => onDetails(account.id)}>
                        {t('debts:contract.detailsButton')}
                      </Button>
                      {canWrite && showContractEditing && (
                      <Button variant="secondary" leadingIcon={<Settings2 className="h-5 w-5" aria-hidden="true" />} onClick={() => onConfigure(account.id)} data-debt-action="configure">
                        {debt ? t('debts:debt.edit') : t('debts:debt.configure')}
                      </Button>
                      )}
                      {/* Micro-etapa 5B.1 (F-05) — soft-archive the debt setup.
                          The payment history, contract and schedule are kept. */}
                      {canWrite && debt && (
                        <Button
                          variant="ghost"
                          leadingIcon={<Archive className="h-5 w-5" aria-hidden="true" />}
                          onClick={() => onArchive(debt.id)}
                          data-testid={`debt-archive-${debt.id}`}
                        >
                          {t('debts:debt.archive')}
                        </Button>
                      )}
                      {!canWrite ? null : isCard ? (
                        <>
                          <Button leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => onPay(account, 'card')}>
                            {t('debts:debt.pay')}
                          </Button>
                          {showCardCharge && (
                          <Button variant="secondary" leadingIcon={<Receipt className="h-5 w-5" aria-hidden="true" />} onClick={() => onCharge(account)} data-debt-action="card-charge">
                            {t('debts:debtPay.recordChargeShort')}
                          </Button>
                          )}
                        </>
                      ) : (
                        <>
                          <Button leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => onPay(account, 'scheduled')}>
                            {t('debts:debtPay.payScheduled')}
                          </Button>
                          <Button variant="secondary" leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />} onClick={() => onPay(account, 'extra')}>
                            {t('debts:debtPay.payExtra')}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {debt && debt.strategy && (
                    <Badge tone="neutral">{tk(t, `debts:debt.strategy${debt.strategy[0]!.toUpperCase()}${debt.strategy.slice(1)}`)}</Badge>
                  )}

                  {debt && !debt.min_payment && <p className="text-sm text-ink-subtle">{t('debts:debt.needMinPayment')}</p>}

                  {payoff && (
                    <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3" data-debt-payoff={payoff.reason}>
                      <span className="text-sm font-semibold text-ink">{t('debts:debt.payoffTitle')}</span>
                      {payoff.reason === 'already_paid_off' && <p className="text-sm text-ink-muted">{t('debts:debt.alreadyPaid')}</p>}
                      {payoff.reason === 'invalid_payment' && <p className="text-sm text-ink-muted">{t('debts:debt.invalidPayment')}</p>}
                      {payoff.reason === 'payment_below_interest' && <Alert tone="warning">{t('debts:debt.neverPaysOff')}</Alert>}
                      {payoff.reason === 'ok' && (
                        <>
                          <p className="text-sm text-ink">{t('debts:debt.months')}: <span className="font-semibold">{payoff.months}</span></p>
                          <p className="text-sm text-ink">{t('debts:debt.totalInterest')}: <span className="font-semibold">{money(payoff.totalInterest, account.currency)}</span></p>
                        </>
                      )}
                      {payoff.assumptions.map((a) => (
                        <p key={a} className="text-xs text-ink-subtle">{tk(t, a)}</p>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <span className="text-sm font-semibold text-ink">{t('debts:debtPay.historyTitle')}</span>
                    {renderHistory(account)}
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
