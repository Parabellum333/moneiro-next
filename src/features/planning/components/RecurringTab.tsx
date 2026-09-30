import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Plus, Pencil, Pause, Play, Archive, Check, SkipForward, RotateCcw } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Modal,
  Skeleton,
} from '@/components/ui'
import type { BadgeTone } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { CalendarClock } from 'lucide-react'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { categoryLabel } from '@/features/finance/model'
import type { CategoryView } from '@/features/finance/model'
import {
  useCategories,
  useAccounts,
  useHouseholdRole,
} from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import {
  useArchiveRule,
  useEnsureHorizon,
  useMarkOccurrencePaid,
  useMarkOccurrenceSkipped,
  useRecurringRules,
  useOccurrences,
  useRestoreOccurrence,
  useRestoreRule,
  useSetRuleStatus,
} from '../usePlanning'
import { effectiveOccurrenceStatus } from '../model'
import type { RecurringRuleView } from '../model'
import { RecurringRuleFormModal } from './RecurringRuleFormModal'
import type { RecurringRuleDraft } from './RecurringRuleFormModal'
import { SubscriptionSuggestions } from './SubscriptionSuggestions'
import { useRecurringDetection } from '../useRecurringDetection'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'

function ruleLabel(rule: RecurringRuleView, categories: CategoryView[], t: TFunction): string {
  if (rule.merchant) return rule.merchant
  const cat = categories.find((c) => c.id === rule.category_id)
  if (cat) return categoryLabel(cat, (k) => tk(t, k))
  return tk(t, `planning:recurring.kind${rule.kind[0]!.toUpperCase()}${rule.kind.slice(1)}`)
}

const STATUS_TONE: Record<string, BadgeTone> = {
  planned: 'primary',
  overdue: 'danger',
  paid: 'positive',
  skipped: 'neutral',
}

export function RecurringTab() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'planning'])
  const rules = useRecurringRules()
  const occurrences = useOccurrences()
  const accounts = useAccounts()
  const categories = useCategories()
  const role = useHouseholdRole()
  // The database remains authoritative. Hiding every write affordance until
  // the role is known prevents a viewer from seeing or triggering a mutation,
  // including the automatic occurrence-generation query below.
  const canWrite = role.data != null && role.data !== 'viewer'
  // Premium 1.0 Gate 1d — the same household day useSafeToSpend uses, so
  // occurrence classification (planned/overdue) is consistent across the app.
  const today = useProfileToday()
  const horizon = useEnsureHorizon(62, today, canWrite)
  const setStatus = useSetRuleStatus()
  const archiveRule = useArchiveRule()
  const restoreRule = useRestoreRule()
  const markPaid = useMarkOccurrencePaid()
  const markSkipped = useMarkOccurrenceSkipped()
  const restore = useRestoreOccurrence()
  const planLimitGate = usePlanLimitGate()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<RecurringRuleView | null>(null)
  const [draft, setDraft] = useState<RecurringRuleDraft | null>(null)
  const detection = useRecurringDetection()
  const [payOccurrence, setPayOccurrence] = useState<string | null>(null)
  const [payDate, setPayDate] = useState('')
  const [skipOccurrence, setSkipOccurrence] = useState<string | null>(null)

  const hasLoadError = rules.isError
    || occurrences.isError
    || categories.isError
    || role.isError
    || (canWrite && accounts.isError)
    || (canWrite && horizon.isError)
  const isLoading = rules.isLoading
    || rules.isPending
    || occurrences.isLoading
    || occurrences.isPending
    || categories.isLoading
    || categories.isPending
    || role.isLoading
    || role.isPending
    || (canWrite && (accounts.isLoading || accounts.isPending || horizon.isLoading))

  if (hasLoadError) {
    return (
      <ErrorState
        title={t('common:errorTitle')}
        onRetry={() => {
          void Promise.all([
            rules.refetch(),
            occurrences.refetch(),
            categories.refetch(),
            role.refetch(),
            accounts.refetch(),
            horizon.refetch(),
          ])
        }}
        retryLabel={t('common:retry')}
      >
        {t('common:loadError')}
      </ErrorState>
    )
  }
  if (isLoading) {
    return <div className="flex flex-col gap-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>
  }

  const allRules = rules.data ?? []
  const cats = categories.data ?? []
  const ruleById = new Map(allRules.map((r) => [r.id, r]))

  const openNew = () => { setEditing(null); setDraft(null); setFormOpen(true) }
  const openEdit = (r: RecurringRuleView) => { setEditing(r); setDraft(null); setFormOpen(true) }

  // Reactivation is gated exactly like creation (6A.3b) — the client
  // pre-check is a UX optimization only, the database trigger (6A.3a) stays
  // authoritative; see the mutate() onError below for the real rejection path.
  const reactivateRule = (r: RecurringRuleView) => {
    const activeCount = allRules.filter((x) => x.status === 'active').length
    if (!planLimitGate.checkActiveCount('recurring_rules', activeCount)) return
    setStatus.mutate({ id: r.id, status: 'active' }, { onError: (e) => planLimitGate.handleError(e) })
  }

  const occ = (occurrences.data ?? []).map((o) => ({ ...o, eff: effectiveOccurrenceStatus(o, today) }))
  const openOcc = occ.filter((o) => o.eff === 'planned' || o.eff === 'overdue')
    .sort((a, b) => (a.due_date < b.due_date ? -1 : 1))
  const skippedOcc = occ.filter((o) => o.eff === 'skipped')

  const money = (amt: string, cur: string) => formatMoney(amt, cur, i18n.language)
  const day = (v: string | null) => formatIsoDate(v, i18n.language)

  return (
    <div className="flex flex-col gap-6">
      {(archiveRule.isError || restoreRule.isError) && (
        <Alert tone="danger">{t('common:saveError')}</Alert>
      )}
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-ink">{t('planning:recurring.title')}</h2>
        {canWrite && (
          <Button leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />} onClick={openNew}>
            {t('planning:recurring.addRule')}
          </Button>
        )}
      </div>

      {canWrite && !detection.isError && (
        <SubscriptionSuggestions
          candidates={detection.candidates}
          totals={detection.totals}
          truncated={detection.truncated}
          language={i18n.language}
          onAccept={(c) => {
            setEditing(null)
            setDraft({
              amount: c.typicalAmount,
              accountId: c.accountId,
              categoryId: c.categoryId,
              merchant: c.label,
              frequency: c.frequency,
              startDate: c.nextExpected,
            })
            setFormOpen(true)
          }}
          onDismiss={(c) => detection.dismiss(c.key)}
        />
      )}

      {allRules.length === 0 ? (
        <EmptyState icon={CalendarClock} title={t('planning:recurring.empty')} description={t('planning:recurring.emptyBody')}
          actions={canWrite ? <Button onClick={openNew} leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}>{t('planning:recurring.addRule')}</Button> : undefined} />
      ) : (
        <>
          {/* Due items */}
          <section className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-ink">{t('planning:recurring.occurrencesTitle')}</h3>
            {openOcc.length === 0 && skippedOcc.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('planning:recurring.noOccurrences')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {[...openOcc, ...skippedOcc].map((o) => {
                  const r = ruleById.get(o.rule_id)
                  if (!r) return null
                  return (
                    <li key={o.id}>
                      <Card elevation="plain" className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-base font-medium text-ink">{ruleLabel(r, cats, t)}</span>
                          <span className="text-sm text-ink-muted">{day(o.due_date)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone={STATUS_TONE[o.eff]}>{tk(t, `planning:recurring.status${o.eff[0]!.toUpperCase()}${o.eff.slice(1)}`)}</Badge>
                          <span className="text-base font-semibold text-ink">{money(r.amount, r.currency)}</span>
                          {canWrite && (o.eff === 'skipped' ? (
                            <IconButton label={t('planning:recurring.restore')} icon={<RotateCcw className="h-5 w-5" />} onClick={() => restore.mutate(o.id)} />
                          ) : (
                            <>
                              <IconButton label={t('planning:recurring.markPaid')} variant="primary" icon={<Check className="h-5 w-5" />} onClick={() => { setPayOccurrence(o.id); setPayDate(o.due_date) }} />
                              <IconButton label={t('planning:recurring.skip')} icon={<SkipForward className="h-5 w-5" />} onClick={() => setSkipOccurrence(o.id)} />
                            </>
                          ))}
                        </div>
                      </Card>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          {/* Rules by status */}
          {(['active', 'suspended', 'archived'] as const).map((status) => {
            const group = allRules.filter((r) => r.status === status)
            if (group.length === 0) return null
            return (
              <section key={status} className="flex flex-col gap-3">
                <h3 className="text-base font-semibold text-ink">{t(`planning:recurring.${status}`)}</h3>
                <ul className="flex flex-col gap-2">
                  {group.map((r) => (
                    <li key={r.id}>
                      <Card elevation="plain" className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-base font-medium text-ink">{ruleLabel(r, cats, t)}</span>
                          <span className="text-sm text-ink-muted">
                            {t(`common:frequency.${r.frequency}`)}{r.next_due_date ? ` · ${day(r.next_due_date)}` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-semibold text-ink">{money(r.amount, r.currency)}</span>
                          {canWrite && (
                            <>
                              {r.status === 'archived' ? (
                                <IconButton label={t('planning:recurring.restore')} icon={<RotateCcw className="h-5 w-5" />} onClick={() => restoreRule.mutate(r.id, { onError: (e) => planLimitGate.handleError(e) })} />
                              ) : (
                                <>
                                  <IconButton label={t('common:edit')} icon={<Pencil className="h-5 w-5" />} onClick={() => openEdit(r)} />
                                  {r.status === 'active' && <IconButton label={t('planning:recurring.suspend')} icon={<Pause className="h-5 w-5" />} onClick={() => setStatus.mutate({ id: r.id, status: 'suspended' })} />}
                                  {r.status === 'suspended' && <IconButton label={t('planning:recurring.reactivate')} icon={<Play className="h-5 w-5" />} onClick={() => reactivateRule(r)} />}
                                  <IconButton label={t('money:account.archive')} icon={<Archive className="h-5 w-5" />} onClick={() => archiveRule.mutate(r.id)} />
                                </>
                              )}
                            </>
                          )}
                        </div>
                      </Card>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </>
      )}

      {canWrite && <RecurringRuleFormModal open={formOpen} onClose={() => setFormOpen(false)} accounts={(accounts.data ?? []).filter((a) => !a.is_archived)} categories={cats} rule={editing} draft={draft} />}

      {/* Mark paid with a real payment date */}
      {canWrite && <Modal open={payOccurrence !== null} onClose={() => setPayOccurrence(null)} title={t('planning:recurring.markPaid')} closeLabel={t('common:close')}
        footer={<><Button variant="secondary" onClick={() => setPayOccurrence(null)}>{t('common:cancel')}</Button>
          <Button loading={markPaid.isPending} onClick={() => { if (payOccurrence) markPaid.mutate({ occurrenceId: payOccurrence, paidDate: payDate || null }, { onSuccess: () => setPayOccurrence(null) }) }}>{t('planning:recurring.confirmPay')}</Button></>}>
        <Input label={t('planning:recurring.paidDate')} type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
      </Modal>}

      {/* Skip confirmation */}
      {canWrite && <Modal open={skipOccurrence !== null} onClose={() => setSkipOccurrence(null)} title={t('planning:recurring.skipConfirmTitle')} closeLabel={t('common:close')}
        footer={<><Button variant="secondary" onClick={() => setSkipOccurrence(null)}>{t('common:cancel')}</Button>
          <Button variant="danger" loading={markSkipped.isPending} onClick={() => { if (skipOccurrence) markSkipped.mutate(skipOccurrence, { onSuccess: () => setSkipOccurrence(null) }) }}>{t('planning:recurring.skip')}</Button></>}>
        <p className="text-base text-ink-muted">{t('planning:recurring.skipConfirmBody')}</p>
      </Modal>}

      {canWrite && planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </div>
  )
}
