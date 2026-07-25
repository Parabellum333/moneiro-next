import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CreditCard, Settings2, ArrowLeftRight, Plus, Receipt, FileText, Archive } from 'lucide-react'
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Skeleton, useToast } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney, fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { useAccounts } from '@/features/finance/useFinance'
import type { AccountView } from '@/features/finance/model'
import type { DebtPaymentView } from '../model'
import { useArchiveDebt, useDebtPayments, useDebts } from '../usePlanning'
import { estimatePayoff, orderDebts } from '../debtPayoff'
import { DebtFormModal } from './DebtFormModal'
import { DebtPaymentModal } from './DebtPaymentModal'
import type { PaymentIntent } from './DebtPaymentModal'
import { CardChargeModal } from './CardChargeModal'
import { DebtPaymentHistory } from './DebtPaymentHistory'

/** Owed magnitude (positive) from a signed liability balance. */
function owedFromBalance(balance: string): string {
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : '0.0000'
}

export function DebtsTab() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])
  const navigate = useNavigate()
  const accounts = useAccounts()
  const debts = useDebts()
  const payments = useDebtPayments()

  const [configFor, setConfigFor] = useState<string | null>(null)
  const [payFor, setPayFor] = useState<{ account: AccountView; intent: PaymentIntent } | null>(null)
  const [chargeFor, setChargeFor] = useState<AccountView | null>(null)
  const [archiveDebt, setArchiveDebt] = useState<string | null>(null)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const archive = useArchiveDebt()
  const { toast } = useToast()

  const liabilityAccounts = (accounts.data ?? []).filter((a) => a.is_liability && !a.is_archived)
  const debtByAccount = new Map(
    (debts.data ?? []).filter((d) => !d.is_archived).map((d) => [d.account_id, d]),
  )
  const paymentsByAccount = useMemo(() => {
    const map = new Map<string, DebtPaymentView[]>()
    for (const p of payments.data ?? []) {
      const list = map.get(p.debt_account_id) ?? []
      list.push(p)
      map.set(p.debt_account_id, list)
    }
    return map
  }, [payments.data])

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
      <h2 className="text-lg font-semibold text-ink">{t('debts:debt.title')}</h2>

      {liabilityAccounts.length === 0 ? (
        <EmptyState icon={CreditCard} title={t('debts:debt.empty')} description={t('debts:debt.emptyBody')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {sorted.map((account) => {
            const debt = debtByAccount.get(account.id) ?? null
            const owed = owedFromBalance(account.balance)
            const payoff = debt && debt.min_payment
              ? estimatePayoff({ owed, apr: debt.apr, monthlyPayment: debt.min_payment })
              : null
            const isCard = account.type === 'card'
            return (
              <li key={account.id}>
                <Card elevation="plain" className="flex flex-col gap-4 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-base font-medium text-ink">{account.name}</span>
                      <span className="text-sm text-ink-muted">
                        {t('debts:debt.owed')}: <span className="font-semibold text-ink">{money(owed, account.currency)}</span>
                        {debt ? ` · ${t('debts:debt.apr')} ${debt.apr}` : ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="secondary" leadingIcon={<FileText className="h-5 w-5" aria-hidden="true" />} onClick={() => navigate(`/app/plans/debt/${account.id}`)}>
                        {t('debts:contract.detailsButton')}
                      </Button>
                      <Button variant="secondary" leadingIcon={<Settings2 className="h-5 w-5" aria-hidden="true" />} onClick={() => setConfigFor(account.id)}>
                        {debt ? t('debts:debt.edit') : t('debts:debt.configure')}
                      </Button>
                      {/* Micro-etapa 5B.1 (F-05) — soft-archive the debt setup.
                          The payment history, contract and schedule are kept. */}
                      {debt && (
                        <Button
                          variant="ghost"
                          leadingIcon={<Archive className="h-5 w-5" aria-hidden="true" />}
                          onClick={() => setArchiveDebt(debt.id)}
                          data-testid={`debt-archive-${debt.id}`}
                        >
                          {t('debts:debt.archive')}
                        </Button>
                      )}
                      {isCard ? (
                        <>
                          <Button leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => setPayFor({ account, intent: 'card' })}>
                            {t('debts:debt.pay')}
                          </Button>
                          <Button variant="secondary" leadingIcon={<Receipt className="h-5 w-5" aria-hidden="true" />} onClick={() => setChargeFor(account)}>
                            {t('debts:debtPay.recordChargeShort')}
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => setPayFor({ account, intent: 'scheduled' })}>
                            {t('debts:debtPay.payScheduled')}
                          </Button>
                          <Button variant="secondary" leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />} onClick={() => setPayFor({ account, intent: 'extra' })}>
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
                    <div className="flex flex-col gap-1 rounded-lg bg-surface-muted p-3">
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
                    <DebtPaymentHistory
                      payments={paymentsByAccount.get(account.id) ?? []}
                      currency={account.currency}
                    />
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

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
    </div>
  )
}
