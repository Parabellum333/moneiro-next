import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FileText } from 'lucide-react'
import { Alert, BackLink, Badge, Button, Card, PageHeader, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView } from '../model'
import type { DebtPaymentTotals } from '../debtPaymentsPageService'
import type { ContractSchedule } from '../domain/contractSchedule'
import { AmortizationSchedule } from './AmortizationSchedule'

export interface DebtContractViewProps {
  /** Null while loading, on failure, and when no such account exists. */
  account: AccountView | null
  debt: DebtDetailView | null
  language: string
  isLoading: boolean
  /** The accounts/debts query FAILED — distinct from "no such account". */
  isError: boolean
  /** Positive magnitude owed, from the account balance. */
  owed: string
  /** Repayment progress from real balances, or null when unknowable. */
  progressPct: number | null
  /** Whole-history totals from the database. Null while loading or on failure. */
  totals: DebtPaymentTotals | null
  totalsLoading: boolean
  /** Built by the container ONLY once `totals` is known. */
  contractual: ContractSchedule | null
  current: ContractSchedule | null
  /** Schedules wait for the complete paginated rate history. */
  ratesPending?: boolean
  ratesError?: boolean
  ratesNextError?: boolean
  ratesInitialLoading?: boolean
  ratesFetching?: boolean
  onLoadRates?: () => void
  onRetryRates?: () => void
  onEditContract: () => void
  /** Gate 11-b (F-11-7) — write affordances are hidden from a viewer. */
  canWrite: boolean
  /** Slots — each is its own container, so this view stays hook-free. */
  /**
   * Gate 12-b — § 7's own-record explanation, when the page is read-only
   * because of the display mode rather than because of the role. `null` in
   * Advanced, and `null` for a viewer (whose read-only state is about
   * permission, and is already communicated by the absent controls).
   */
  modeNotice?: ReactNode
  history: ReactNode
  cardSimulator: ReactNode
  prepaymentSimulator: ReactNode
  rateHistory: ReactNode
}

/**
 * Premium 1.0 Gate 10-b — the debt contract page, as a PURE view.
 *
 * No query, no mutation, no router. Everything it renders arrives as props, so
 * every state is reachable from the dev harness and from a test: loading, a
 * failed load, a missing account, a contract with no terms, a card, a loan, a
 * mixed-currency payment history, a failed totals request.
 *
 * Two states here did not exist before and are the reason for the split:
 *
 *  * a FAILED accounts query used to render "not found" — a claim that the
 *    account does not exist, made from the fact that a request failed;
 *  * a failed or pending TOTALS request used to be impossible, because the
 *    totals were summed in the browser from a household-wide read. Now that
 *    they come from the database over the whole history, they can be pending
 *    or fail — and neither may render as "0.00 paid".
 */
export function DebtContractView({
  account,
  debt,
  language,
  isLoading,
  isError,
  owed,
  progressPct,
  totals,
  totalsLoading,
  contractual,
  current,
  ratesPending = false,
  ratesError = false,
  ratesNextError = false,
  ratesInitialLoading = false,
  ratesFetching = false,
  onLoadRates = () => undefined,
  onRetryRates = () => undefined,
  onEditContract,
  canWrite,
  modeNotice = null,
  history,
  cardSimulator,
  prepaymentSimulator,
  rateHistory,
}: DebtContractViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const money = (v: string, cur = account?.currency ?? 'RON') => formatMoney(v, cur, language)

  // Gate 10-b — every branch below carries a real <h1>.
  //
  // The loading and not-found branches shipped without one: this page IS the
  // whole route body, so while it was loading, or when the account was gone,
  // the document had no level-1 heading at all. A screen-reader user landing
  // there had nothing naming the page. The account name is unknown in all
  // three states, so the heading names the PAGE, which is true regardless.
  if (isLoading) {
    return (
      <div className="flex flex-col gap-4" data-contract-state="loading">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('debts:contract.title')}
        </h1>
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  // A failed request and a deleted account are different facts. The old page
  // told the reader "not found" for both.
  if (isError) {
    return (
      <div className="flex flex-col gap-4" data-contract-state="error">
        <BackLink to="/app/plans?tab=debts">{t('debts:contract.backToDebts')}</BackLink>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('debts:contract.title')}
        </h1>
        <Alert tone="danger">{t('debts:contract.notFoundOrFailed')}</Alert>
      </div>
    )
  }

  if (!account) {
    return (
      <div className="flex flex-col gap-4" data-contract-state="not-found">
        <BackLink to="/app/plans?tab=debts">{t('debts:contract.backToDebts')}</BackLink>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('debts:contract.title')}
        </h1>
        <Alert tone="warning">{t('money:detail.notFound')}</Alert>
      </div>
    )
  }

  const isCard = account.type === 'card'
  const isVariable = debt?.interest_rate_type === 'variable'
  const clampedProgress = progressPct === null ? null : Math.max(0, Math.min(progressPct, 100))

  return (
    <div className="flex flex-col gap-6" data-contract-state="ready">
      <BackLink to="/app/plans?tab=debts">{t('debts:contract.backToDebts')}</BackLink>

      {/* Above the balance, not buried: the reader needs to know why the
          Advanced actions are missing BEFORE they go looking for them. */}
      {modeNotice}

      <PageHeader
        title={account.name}
        description={
          <>
            {t(`money:accountType.${account.type}`)}
            {account.institution ? ` · ${account.institution}` : ''}
          </>
        }
        actions={
          canWrite ? (
            <Button variant="secondary" leadingIcon={<FileText className="h-5 w-5" aria-hidden="true" />} onClick={onEditContract}>
              {debt?.contract_status === 'complete' ? t('debts:contract.editContract') : t('debts:contract.addContract')}
            </Button>
          ) : undefined
        }
      />

      {/* Balance + key terms (real data). */}
      <Card elevation="plain" className="flex flex-col gap-2 p-4">
        <span className="text-sm text-ink-muted">{t('debts:debt.owed')}</span>
        <span className="text-3xl font-semibold text-ink" data-contract-owed="">{money(owed)}</span>
        <div className="mt-1 flex flex-wrap gap-2">
          {debt && <Badge tone="neutral">{t('debts:debt.apr')} {debt.apr}</Badge>}
          {debt?.interest_rate_type && <Badge tone="neutral">{tk(t, `debts:contract.rate.${debt.interest_rate_type}`)}</Badge>}
          {/* Gate 10-b — the due date was rendered as its stored `YYYY-MM-DD`. */}
          {debt?.next_payment_date && (
            <Badge tone="warning">
              {t('debts:contract.nextDue')}: {formatIsoDate(debt.next_payment_date, language)}
            </Badge>
          )}
        </div>
        {clampedProgress !== null && (
          <div className="mt-2">
            <div className="mb-1 flex justify-between text-xs text-ink-muted">
              <span>{t('debts:contract.progress')}</span>
              <span>{clampedProgress}%</span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-border"
              role="progressbar"
              aria-valuenow={clampedProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t('debts:contract.progress')}
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${clampedProgress}%` }} />
            </div>
          </div>
        )}
        {isVariable && <Alert tone="info" className="mt-2">{t('debts:contract.variableWarning')}</Alert>}
      </Card>

      {/* Actually paid — computed by the database over the whole history. */}
      <Section title={t('debts:contract.actuallyPaid')} name="actually-paid">
        {totalsLoading ? (
          <div data-contract-totals="loading">
            <Skeleton className="h-28 w-full" />
          </div>
        ) : !totals ? (
          // Never zeros: "0 paid" and "we could not load what you paid" are
          // different statements, and only one of them is true here.
          <div data-contract-totals="error">
            <Alert tone="danger">{t('debts:contract.totalsError')}</Alert>
          </div>
        ) : totals.sourceCurrencyCount > 1 ? (
          // Lei and euros do not add up to a number, so no number is shown.
          // The debt-side principal IS unambiguous, so that is what is shown.
          <div className="flex flex-col gap-2" data-contract-totals="mixed-currency">
            <Alert tone="info">
              {t('debts:debtPay.mixedCurrencies', { count: totals.sourceCurrencyCount })}
            </Alert>
            <Card elevation="plain" className="flex flex-col gap-1 p-4 text-sm">
              <RowKV
                label={t('debts:debtPay.principalInDebtCurrency', {
                  currency: totals.debtCurrency ?? account.currency,
                })}
                value={money(totals.principalPaidDebt, totals.debtCurrency ?? account.currency)}
                strong
              />
            </Card>
          </div>
        ) : (
          <Card elevation="plain" className="flex flex-col gap-1 p-4 text-sm" data-contract-totals="ready" data-testid="contract-totals">
            <RowKV
              label={t('debts:debtPay.principal')}
              value={money(totals.principalPaid, totals.sourceCurrency ?? account.currency)}
            />
            <RowKV
              label={t('debts:debtPay.interest')}
              value={money(totals.interestPaid, totals.sourceCurrency ?? account.currency)}
            />
            <RowKV
              label={t('debts:debtPay.fee')}
              value={money(totals.feePaid, totals.sourceCurrency ?? account.currency)}
            />
            <RowKV
              label={t('debts:debtPay.total')}
              value={money(totals.totalPaid, totals.sourceCurrency ?? account.currency)}
              strong
            />
          </Card>
        )}
        {history}
      </Section>

      {isCard ? (
        <Section title={t('debts:contract.estimated')} name="card-estimate">{cardSimulator}</Section>
      ) : (
        <>
          {/* The CONTRACTUAL schedule marks instalments already paid, so it
              waits for the totals. The ESTIMATED one below runs forward from
              today's balance and does not, which is why it still renders while
              they are pending — a reader who cannot see what they have paid
              can still see what is coming. */}
          <Section title={t('debts:contract.planned')} name="planned">
            {ratesError ? (
              <div className="flex flex-col gap-2">
                <Alert tone="danger">{t('common:loadError')}</Alert>
                <Button variant="secondary" onClick={onRetryRates}>{t('common:retry')}</Button>
              </div>
            ) : ratesPending && ratesInitialLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : ratesPending ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-40 w-full" />
                <Button variant="secondary" loading={ratesFetching} onClick={onLoadRates}>
                  {ratesNextError ? t('common:retry') : t('debts:debtPay.loadMore')}
                </Button>
              </div>
            ) : totalsLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : !totals ? (
              // The schedule marks instalments already paid, and that count
              // comes from the totals. Without it a schedule would be a guess
              // dressed as a plan.
              <Alert tone="danger">{t('debts:contract.totalsError')}</Alert>
            ) : contractual?.ok ? (
              <AmortizationSchedule rows={contractual.result.rows} currency={account.currency} />
            ) : (
              <MissingData missing={contractual?.missing ?? ['contract']} />
            )}
          </Section>

          <Section title={t('debts:contract.estimated')} name="estimated">
            {ratesError ? (
              <Alert tone="danger">{t('common:loadError')}</Alert>
            ) : ratesPending ? (
              <Skeleton className="h-40 w-full" />
            ) : current?.ok && current.result.rows.length > 0 ? (
              <AmortizationSchedule rows={current.result.rows} currency={account.currency} />
            ) : current?.ok ? (
              <p className="text-sm text-ink-subtle">{t('debts:debt.alreadyPaid')}</p>
            ) : (
              <MissingData missing={current?.missing ?? ['contract']} />
            )}
            {prepaymentSimulator}
          </Section>
        </>
      )}

      {rateHistory}
    </div>
  )
}

function Section({
  title,
  name,
  children,
}: {
  title: string
  /** Stable hook for tests and captures — never rendered as copy. */
  name: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3" data-contract-section={name}>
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
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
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
