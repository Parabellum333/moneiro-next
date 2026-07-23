import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CreditCard, Settings2, ArrowLeftRight } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney, fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { useAccounts } from '@/features/finance/useFinance'
import { TransferFormModal } from '@/features/finance/components/TransferFormModal'
import { useDebts } from '../usePlanning'
import { estimatePayoff, orderDebts } from '../debtPayoff'
import { DebtFormModal } from './DebtFormModal'

/** Owed magnitude (positive) from a signed liability balance. */
function owedFromBalance(balance: string): string {
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : '0.0000'
}

export function DebtsTab() {
  const { t, i18n } = useTranslation()
  const accounts = useAccounts()
  const debts = useDebts()

  const [configFor, setConfigFor] = useState<string | null>(null)
  const [payTo, setPayTo] = useState<string | null>(null)

  const liabilityAccounts = (accounts.data ?? []).filter((a) => a.is_liability && !a.is_archived)
  const debtByAccount = new Map((debts.data ?? []).filter((d) => !d.is_archived).map((d) => [d.account_id, d]))

  // Deterministic strategy order (uses the first debt's chosen strategy).
  const orderedIds = useMemo(() => {
    const withDebt = liabilityAccounts.filter((a) => debtByAccount.has(a.id))
    const strategy = (debts.data ?? []).find((d) => d.strategy)?.strategy ?? 'minimum'
    const ordered = orderDebts(
      withDebt.map((a) => ({ id: a.id, owed: owedFromBalance(a.balance), apr: debtByAccount.get(a.id)!.apr })),
      strategy,
    )
    return ordered.map((d) => d.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.data, debts.data])

  if (accounts.isLoading || debts.isLoading) {
    return <div className="flex flex-col gap-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></div>
  }

  const sorted = [...liabilityAccounts].sort(
    (a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id),
  )
  const money = (amt: string, cur: string) => formatMoney(amt, cur, i18n.language)

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-lg font-semibold text-ink">{t('planning.debt.title')}</h2>

      {liabilityAccounts.length === 0 ? (
        <EmptyState icon={CreditCard} title={t('planning.debt.empty')} description={t('planning.debt.emptyBody')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {sorted.map((account) => {
            const debt = debtByAccount.get(account.id) ?? null
            const owed = owedFromBalance(account.balance)
            const payoff = debt && debt.min_payment
              ? estimatePayoff({ owed, apr: debt.apr, monthlyPayment: debt.min_payment })
              : null
            // Etapa 3C.1 limit: a plain transfer wrongly reduces the whole
            // balance by the payment. It is only shown for cards and 0% loans;
            // splitting principal/interest/fee arrives in Etapa 3C.2.
            const interestBearingLoan =
              account.type !== 'card' && toMinorUnits(debt?.apr ?? '0') > 0n
            return (
              <li key={account.id}>
                <Card elevation="plain" className="flex flex-col gap-4 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-base font-medium text-ink">{account.name}</span>
                      <span className="text-sm text-ink-muted">
                        {t('planning.debt.owed')}: <span className="font-semibold text-ink">{money(owed, account.currency)}</span>
                        {debt ? ` · ${t('planning.debt.apr')} ${debt.apr}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" leadingIcon={<Settings2 className="h-5 w-5" aria-hidden="true" />} onClick={() => setConfigFor(account.id)}>
                        {debt ? t('planning.debt.edit') : t('planning.debt.configure')}
                      </Button>
                      {!interestBearingLoan && (
                        <Button leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => setPayTo(account.id)}>
                          {t('planning.debt.pay')}
                        </Button>
                      )}
                    </div>
                  </div>

                  {interestBearingLoan && (
                    <p className="text-sm text-ink-subtle">{t('planning.debt.payLater')}</p>
                  )}

                  {debt && debt.strategy && (
                    <Badge tone="neutral">{tk(t, `planning.debt.strategy${debt.strategy[0]!.toUpperCase()}${debt.strategy.slice(1)}`)}</Badge>
                  )}

                  {debt && !debt.min_payment && <p className="text-sm text-ink-subtle">{t('planning.debt.needMinPayment')}</p>}

                  {payoff && (
                    <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3">
                      <span className="text-sm font-semibold text-ink">{t('planning.debt.payoffTitle')}</span>
                      {payoff.reason === 'already_paid_off' && <p className="text-sm text-ink-muted">{t('planning.debt.alreadyPaid')}</p>}
                      {payoff.reason === 'invalid_payment' && <p className="text-sm text-ink-muted">{t('planning.debt.invalidPayment')}</p>}
                      {payoff.reason === 'payment_below_interest' && <Alert tone="warning">{t('planning.debt.neverPaysOff')}</Alert>}
                      {payoff.reason === 'ok' && (
                        <>
                          <p className="text-sm text-ink">{t('planning.debt.months')}: <span className="font-semibold">{payoff.months}</span></p>
                          <p className="text-sm text-ink">{t('planning.debt.totalInterest')}: <span className="font-semibold">{money(payoff.totalInterest, account.currency)}</span></p>
                        </>
                      )}
                      {payoff.assumptions.map((a) => (
                        <p key={a} className="text-xs text-ink-subtle">{tk(t, a)}</p>
                      ))}
                    </div>
                  )}
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      {configFor && (
        <DebtFormModal open onClose={() => setConfigFor(null)} accountId={configFor} debt={debtByAccount.get(configFor) ?? null} />
      )}
      <TransferFormModal
        open={payTo !== null}
        onClose={() => setPayTo(null)}
        accounts={(accounts.data ?? []).filter((a) => !a.is_archived)}
        defaultToAccountId={payTo ?? undefined}
      />
    </div>
  )
}
