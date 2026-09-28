import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PiggyBank, Plus, Calculator, ArrowLeftRight, Settings2, TrendingUp, Archive } from 'lucide-react'
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Modal, Skeleton, useToast } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { useAccounts, useArchiveSavings, useHouseholdRole, useSavings } from '@/features/finance/useFinance'
import type { AccountView, SavingsDetailView } from '@/features/finance/model'
import {
  useArchiveSavingsInterest,
  useRestoreSavingsInterest,
} from '../usePlanning'
import {
  useSavingsInterestEventsPage,
  useSavingsInterestTotals,
  useSavingsRatePeriodsPage,
} from '../usePlanningHistory'
import { depositMaturity } from '../domain/savingsProjectionEngine'
import type { Compounding } from '../domain/savingsProjectionEngine'
import { TransferFormModal } from '@/features/finance/components/TransferFormModal'
import type { TransferInitialValues } from '@/features/finance/components/TransferFormModal'
import { RecordInterestModal } from './RecordInterestModal'
import { SavingsRateChangeModal } from './SavingsRateChangeModal'
import { SavingsSimulatorModal } from './SavingsSimulatorModal'

export function SavingsTab() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts', 'savings'])
  const navigate = useNavigate()
  const accounts = useAccounts()
  const savings = useSavings()
  const interestTotals = useSavingsInterestTotals()
  const role = useHouseholdRole()
  const archive = useArchiveSavingsInterest()
  const restoreInterest = useRestoreSavingsInterest()

  const [interestFor, setInterestFor] = useState<AccountView | null>(null)
  const [toolsFor, setToolsFor] = useState<{ account: AccountView; detail: SavingsDetailView | null } | null>(null)
  const [rateFor, setRateFor] = useState<{ account: AccountView; detail: SavingsDetailView } | null>(null)
  const [historyFor, setHistoryFor] = useState<AccountView | null>(null)
  const [archiveId, setArchiveId] = useState<string | null>(null)
  // Micro-etapa 5B.1 (F-05) — archiving the savings PRODUCT (savings_details),
  // distinct from archiving a single recorded interest event above.
  const [archiveProduct, setArchiveProduct] = useState<string | null>(null)
  const [productError, setProductError] = useState<string | null>(null)
  const archiveSavings = useArchiveSavings()
  const { toast } = useToast()
  const [transferFor, setTransferFor] = useState<TransferInitialValues | null>(null)
  const interestHistory = useSavingsInterestEventsPage(historyFor?.id)
  const ratePeriods = useSavingsRatePeriodsPage(rateFor?.detail.id)

  const canWrite = role.data != null && role.data !== 'viewer'
  const money = (v: string, cur: string) => formatMoney(v, cur, i18n.language)
  const day = (v: string | null) => formatIsoDate(v, i18n.language)

  const savingsAccounts = (accounts.data ?? []).filter((a) => a.type === 'savings' && !a.is_archived)
  const detailByAccount = useMemo(
    () => new Map((savings.data ?? []).filter((s) => !s.is_archived).map((s) => [s.account_id, s])),
    [savings.data],
  )
  const interestByAccount = useMemo(
    () => new Map((interestTotals.data ?? []).map((total) => [total.savings_account_id, total])),
    [interestTotals.data],
  )

  if (accounts.isLoading || savings.isLoading || interestTotals.isLoading || role.isLoading) {
    return <div className="flex flex-col gap-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></div>
  }
  if (accounts.isError || savings.isError || interestTotals.isError || role.isError) {
    return (
      <ErrorState
        title={t('common:errorTitle')}
        onRetry={() => {
          void Promise.all([
            accounts.refetch(),
            savings.refetch(),
            interestTotals.refetch(),
            role.refetch(),
          ])
        }}
        retryLabel={t('common:retry')}
      >
        {t('common:loadError')}
      </ErrorState>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {(archive.isError || restoreInterest.isError) && (
        <Alert tone="danger">{t('common:saveError')}</Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">{t('savings:savings.title')}</h2>
        {canWrite && (
          <Button variant="secondary" leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />} onClick={() => navigate('/app/money')}>
            {t('savings:savings.addAccount')}
          </Button>
        )}
      </div>

      {savingsAccounts.length === 0 ? (
        <EmptyState icon={PiggyBank} title={t('savings:savings.empty')} description={t('savings:savings.emptyBody')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {savingsAccounts.map((account) => {
            const detail = detailByAccount.get(account.id) ?? null
            const interestTotal = interestByAccount.get(account.id)
            const realInterest = interestTotal?.net_amount ?? '0'
            const isVariable = detail?.rate_type === 'variable'
            const maturity =
              detail && detail.term_months && detail.rate_type !== 'zero_interest'
                ? depositMaturity({
                    principal: account.balance,
                    annualRate: detail.apy,
                    rateKind: detail.rate_kind,
                    method: detail.interest_method,
                    compounding: detail.compounding as Compounding,
                    termMonths: detail.term_months,
                    withholdingTaxRate: detail.withholding_tax_rate,
                    currencyDecimals: 2,
                  })
                : null
            return (
              <li key={account.id}>
                <Card elevation="plain" className="flex flex-col gap-4 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="truncate text-base font-medium text-ink">{account.name}</span>
                      <span className="text-sm text-ink-muted">{money(account.balance, account.currency)}</span>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {detail && <Badge tone="neutral">{detail.apy}% {detail.rate_kind}</Badge>}
                        {detail && <Badge tone="neutral">{tk(t, `debts:contract.rate.${detail.rate_type}`)}</Badge>}
                        {detail && <Badge tone="neutral">{t(`savings:savings.${detail.interest_method}`)}</Badge>}
                        {detail?.maturity_date && <Badge tone="warning">{t('savings:savings.maturity')}: {day(detail.maturity_date)}</Badge>}
                        {detail?.auto_renewal && <Badge tone="neutral">{t('savings:savings.autoRenew')}</Badge>}
                        {detail?.contract_status === 'incomplete' && <Badge tone="warning">{t('savings:savings.incomplete')}</Badge>}
                      </div>
                    </div>
                  </div>

                  <dl className="flex flex-col gap-1 text-sm">
                    {maturity && (
                      <>
                        <div className="flex justify-between"><dt className="text-ink-muted">{t('savings:savings.maturityValue')}</dt><dd className="font-medium text-ink">{money(maturity.maturityValueNet, account.currency)}</dd></div>
                        <div className="flex justify-between"><dt className="text-ink-muted">{t('savings:savings.estimatedInterest')}</dt><dd className="font-medium text-ink">{money(maturity.netInterest, account.currency)}</dd></div>
                      </>
                    )}
                    <div className="flex justify-between"><dt className="text-ink-muted">{t('savings:savings.realInterest')}</dt><dd className="font-semibold text-positive">{money(realInterest, account.currency)}</dd></div>
                  </dl>

                  <div className="flex flex-wrap items-center gap-2">
                    {canWrite && (
                      <Button leadingIcon={<TrendingUp className="h-5 w-5" aria-hidden="true" />} onClick={() => setInterestFor(account)}>
                        {t('savings:savings.recordInterest')}
                      </Button>
                    )}
                    {(interestTotal?.event_count ?? 0) > 0 && (
                      <Button variant="secondary" onClick={() => setHistoryFor(account)}>{t('savings:savings.interestHistory')}</Button>
                    )}
                    <Button variant="secondary" leadingIcon={<Calculator className="h-5 w-5" aria-hidden="true" />} onClick={() => setToolsFor({ account, detail })}>
                      {t('savings:savings.tools')}
                    </Button>
                    {canWrite && isVariable && detail && (
                      <Button variant="secondary" onClick={() => setRateFor({ account, detail })}>{t('debts:contract.addRateChange')}</Button>
                    )}
                    {canWrite && (
                      <Button variant="secondary" leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => setTransferFor({ toAccountId: account.id })}>
                        {t('savings:savings.transfer')}
                      </Button>
                    )}
                    {canWrite && (
                      <Button variant="ghost" leadingIcon={<Settings2 className="h-5 w-5" aria-hidden="true" />} onClick={() => navigate(`/app/money/${account.id}`)}>
                        {t('savings:savings.configure')}
                      </Button>
                    )}
                    {/* Soft-archives the savings setup; the recorded interest,
                        rate history and contributions all stay. */}
                    {canWrite && detail && (
                      <Button
                        variant="ghost"
                        leadingIcon={<Archive className="h-5 w-5" aria-hidden="true" />}
                        onClick={() => setArchiveProduct(detail.id)}
                        data-testid={`savings-archive-${detail.id}`}
                      >
                        {t('savings:savings.archiveProduct')}
                      </Button>
                    )}
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      {interestFor && <RecordInterestModal open onClose={() => setInterestFor(null)} account={interestFor} />}
      {toolsFor && (
        <SavingsSimulatorModal
          open
          onClose={() => setToolsFor(null)}
          account={toolsFor.account}
          detail={toolsFor.detail}
          onUseContribution={(amount) => {
            setTransferFor({ toAccountId: toolsFor.account.id, fromAmount: amount })
            setToolsFor(null)
          }}
        />
      )}
      {transferFor && (
        <TransferFormModal
          open
          onClose={() => setTransferFor(null)}
          accounts={(accounts.data ?? []).filter((a) => !a.is_archived)}
          initialValues={transferFor}
        />
      )}
      {rateFor && (
        <SavingsRateChangeModal
          open
          onClose={() => setRateFor(null)}
          householdId={rateFor.detail.household_id}
          savingsDetailId={rateFor.detail.id}
          startDate={rateFor.detail.start_date}
          existingEffectiveFroms={ratePeriods.rows.map((p) => p.effective_from)}
          historyLoading={ratePeriods.isLoading || ratePeriods.isFetchingNextPage}
          historyComplete={ratePeriods.endReached}
          historyError={ratePeriods.isError}
          historyNextError={ratePeriods.isNextPageError}
          onLoadMoreHistory={ratePeriods.fetchNextPage}
          onRetryHistory={ratePeriods.retry}
        />
      )}

      {historyFor && (
        <Modal open onClose={() => setHistoryFor(null)} title={t('savings:savings.interestHistory')} closeLabel={t('common:close')}>
          {interestHistory.isError ? (
            <div className="flex flex-col gap-2">
              <Alert tone="danger">{t('common:loadError')}</Alert>
              <Button variant="secondary" onClick={interestHistory.retry}>{t('common:retry')}</Button>
            </div>
          ) : interestHistory.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <div className="flex flex-col gap-3">
              <ul className="flex flex-col gap-2">
                {interestHistory.rows.map((e) => (
                  <li key={e.id} className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-ink">{e.event_date}</span>
                      <span className="font-semibold text-positive">{money(e.net_amount, e.currency)}</span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-ink-muted">
                      <span>{t('savings:interest.gross')}: {money(e.gross_amount, e.currency)}</span>
                      <span>{t('savings:interest.withholding')}: {money(e.withholding_amount, e.currency)}</span>
                      <span>{t('savings:interest.fee')}: {money(e.fee_amount, e.currency)}</span>
                    </div>
                    {canWrite && (e.is_archived ? (
                      <button type="button" onClick={() => restoreInterest.mutate(e.id)} className="min-h-touch self-start text-xs font-medium text-primary hover:underline">
                        {t('savings:goal.restore')}
                      </button>
                    ) : (
                      <button type="button" onClick={() => setArchiveId(e.id)} className="min-h-touch self-start text-xs font-medium text-danger hover:underline">
                        {t('savings:savings.archiveInterest')}
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
              {interestHistory.isNextPageError && <Alert tone="danger">{t('common:loadError')}</Alert>}
              {(interestHistory.hasNextPage || interestHistory.isNextPageError) && (
                <Button
                  variant="secondary"
                  loading={interestHistory.isFetchingNextPage}
                  onClick={interestHistory.fetchNextPage}
                >
                  {interestHistory.isNextPageError ? t('common:retry') : t('debts:debtPay.loadMore')}
                </Button>
              )}
            </div>
          )}
        </Modal>
      )}

      {archiveId && (
        <Modal
          open
          onClose={() => setArchiveId(null)}
          title={t('savings:savings.archiveInterest')}
          closeLabel={t('common:close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setArchiveId(null)}>{t('common:cancel')}</Button>
              <Button variant="danger" loading={archive.isPending} onClick={() => archive.mutate(archiveId, { onSuccess: () => setArchiveId(null) })}>{t('savings:savings.archiveInterest')}</Button>
            </>
          }
        >
          <Alert tone="warning">{t('savings:savings.archiveInterestConfirm')}</Alert>
        </Modal>
      )}

      <ConfirmDialog
        open={archiveProduct !== null}
        onClose={() => {
          setArchiveProduct(null)
          setProductError(null)
        }}
        onConfirm={() => {
          if (!archiveProduct) return
          setProductError(null)
          archiveSavings.mutate(archiveProduct, {
            onSuccess: () => {
              toast({ message: t('savings:savings.archivedProduct'), tone: 'positive' })
              setArchiveProduct(null)
            },
            onError: () => setProductError(t('common:saveError')),
          })
        }}
        title={t('savings:savings.archiveProductTitle')}
        body={t('savings:savings.archiveProductConfirm')}
        confirmLabel={t('savings:savings.archiveProduct')}
        cancelLabel={t('common:cancel')}
        closeLabel={t('common:close')}
        pending={archiveSavings.isPending}
        error={productError}
      />
    </div>
  )
}
