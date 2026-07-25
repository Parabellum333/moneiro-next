import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, FileText } from 'lucide-react'
import { Alert, Badge, Button, Card, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney, sumAmounts, toMinorUnits } from '@/features/finance/money'
import { useAccounts, useHouseholdRole } from '@/features/finance/useFinance'
import { useDebtPayments, useDebts, useRatePeriods } from '../usePlanning'
import {
  contractualSchedule,
  currentSchedule,
  owedFromBalance,
} from '../domain/contractSchedule'
import { AmortizationSchedule } from './AmortizationSchedule'
import { PrepaymentSimulator } from './PrepaymentSimulator'
import { CardSimulatorPanel } from './CardSimulatorPanel'
import { RateHistorySection } from './RateHistorySection'
import { DebtPaymentHistory } from './DebtPaymentHistory'
import { DebtPaymentModal } from './DebtPaymentModal'
import { ContractModal } from './ContractModal'

export function DebtContractPage() {
  const { accountId } = useParams()
  const { t, i18n } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const accounts = useAccounts()
  const debts = useDebts()
  const ratePeriods = useRatePeriods()
  const payments = useDebtPayments()
  const role = useHouseholdRole()
  const [editOpen, setEditOpen] = useState(false)
  const [prefill, setPrefill] = useState<string | null>(null)

  const account = (accounts.data ?? []).find((a) => a.id === accountId) ?? null
  const debt = (debts.data ?? []).find((x) => x.account_id === accountId && !x.is_archived) ?? null
  const periods = (ratePeriods.data ?? []).filter((p) => debt && p.debt_detail_id === debt.id)
  const accountPayments = (payments.data ?? []).filter((p) => p.debt_account_id === accountId)

  const money = (v: string, cur = account?.currency ?? 'RON') => formatMoney(v, cur, i18n.language)

  const paid = useMemo(() => {
    const live = accountPayments.filter((p) => !p.is_archived)
    return {
      principal: sumAmounts(live.map((p) => p.principal_source_amount)),
      interest: sumAmounts(live.map((p) => p.interest_source_amount)),
      fee: sumAmounts(live.map((p) => p.fee_source_amount)),
      total: sumAmounts(live.map((p) => p.total_source_amount)),
      count: live.filter((p) => p.fulfills_scheduled_payment).length,
    }
  }, [accountPayments])

  if (accounts.isLoading || accounts.isPending) {
    return <div className="flex flex-col gap-4"><Skeleton className="h-8 w-40" /><Skeleton className="h-40 w-full" /></div>
  }
  if (!account) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <Alert tone="warning">{t('money:detail.notFound')}</Alert>
      </div>
    )
  }

  const owed = owedFromBalance(account.balance)
  const isCard = account.type === 'card'
  const isVariable = debt?.interest_rate_type === 'variable'
  // Gate write affordances in the UI; RLS remains the real authority. Hidden
  // until the role is known so viewers never see the action.
  const canWrite = role.data != null && role.data !== 'viewer'

  // Real repayment progress from balances (not estimates).
  const progressPct = (() => {
    if (!debt?.initial_principal) return null
    const orig = toMinorUnits(debt.initial_principal)
    if (orig <= 0n) return null
    const paidPrincipal = orig - toMinorUnits(owed)
    return Number((paidPrincipal * 100n) / orig)
  })()

  const contractual = debt ? contractualSchedule(debt, account, periods, paid.count) : null
  const current = debt ? currentSchedule(debt, account, periods) : null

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
        <Button variant="secondary" leadingIcon={<FileText className="h-5 w-5" aria-hidden="true" />} onClick={() => setEditOpen(true)}>
          {debt?.contract_status === 'complete' ? t('debts:contract.editContract') : t('debts:contract.addContract')}
        </Button>
      </header>

      {/* Balance + key terms (real data). */}
      <Card elevation="plain" className="flex flex-col gap-2 p-4">
        <span className="text-sm text-ink-muted">{t('debts:debt.owed')}</span>
        <span className="text-3xl font-semibold text-ink">{money(owed)}</span>
        <div className="mt-1 flex flex-wrap gap-2">
          {debt && <Badge tone="neutral">{t('debts:debt.apr')} {debt.apr}</Badge>}
          {debt?.interest_rate_type && <Badge tone="neutral">{tk(t, `debts:contract.rate.${debt.interest_rate_type}`)}</Badge>}
          {debt?.next_payment_date && <Badge tone="warning">{t('debts:contract.nextDue')}: {debt.next_payment_date}</Badge>}
        </div>
        {progressPct !== null && (
          <div className="mt-2">
            <div className="mb-1 flex justify-between text-xs text-ink-muted">
              <span>{t('debts:contract.progress')}</span>
              <span>{Math.max(0, Math.min(progressPct, 100))}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-border">
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(progressPct, 100))}%` }} />
            </div>
          </div>
        )}
        {isVariable && <Alert tone="info" className="mt-2">{t('debts:contract.variableWarning')}</Alert>}
      </Card>

      {/* Actually paid — only from debt_payments. */}
      <Section title={t('debts:contract.actuallyPaid')}>
        <Card elevation="plain" className="flex flex-col gap-1 p-4 text-sm">
          <RowKV label={t('debts:debtPay.principal')} value={money(paid.principal)} />
          <RowKV label={t('debts:debtPay.interest')} value={money(paid.interest)} />
          <RowKV label={t('debts:debtPay.fee')} value={money(paid.fee)} />
          <RowKV label={t('debts:debtPay.total')} value={money(paid.total)} strong />
        </Card>
        <DebtPaymentHistory payments={accountPayments} currency={account.currency} />
      </Section>

      {isCard ? (
        <Section title={t('debts:contract.estimated')}>
          <CardSimulatorPanel account={account} debt={debt} />
        </Section>
      ) : (
        <>
          <Section title={t('debts:contract.planned')}>
            {contractual?.ok ? (
              <AmortizationSchedule rows={contractual.result.rows} currency={account.currency} />
            ) : (
              <MissingData missing={contractual?.missing ?? ['contract']} />
            )}
          </Section>

          <Section title={t('debts:contract.estimated')}>
            {current?.ok && current.result.rows.length > 0 ? (
              <AmortizationSchedule rows={current.result.rows} currency={account.currency} />
            ) : current?.ok ? (
              <p className="text-sm text-ink-subtle">{t('debts:debt.alreadyPaid')}</p>
            ) : (
              <MissingData missing={current?.missing ?? ['contract']} />
            )}
            {debt && (
              <PrepaymentSimulator
                account={account}
                debt={debt}
                ratePeriods={periods}
                onUseAmount={(extra) => setPrefill(extra)}
              />
            )}
          </Section>
        </>
      )}

      {debt && <RateHistorySection debt={debt} periods={periods} canWrite={canWrite} />}

      <ContractModal open={editOpen} onClose={() => setEditOpen(false)} account={account} debt={debt} />
      {debt && (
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
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}
function RowKV({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-muted">{label}</span>
      <span className={strong ? 'font-semibold text-ink' : 'font-medium text-ink'}>{value}</span>
    </div>
  )
}
function MissingData({ missing }: { missing: string[] }) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return (
    <Alert tone="info" title={t('debts:contract.missingTitle')}>
      <ul className="list-disc ps-4">
        {missing.map((m) => (
          <li key={m}>{tk(t, `debts:contract.field_${m}`)}</li>
        ))}
      </ul>
    </Alert>
  )
}
function BackLink() {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  return (
    <Link to="/app/plans?tab=debts" className="inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t('debts:contract.backToDebts')}
    </Link>
  )
}
