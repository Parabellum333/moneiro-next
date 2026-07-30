import { useTranslation } from 'react-i18next'
import { Badge, Card, CardHeader } from '@/components/ui'
import { useEntitlements } from '@/features/billing/useEntitlements'
import { useHouseholdRole } from '@/features/finance/useFinance'
import { formatDate } from '@/i18n/format'

/**
 * Etapa 6A.3b — the Settings "Plan" section. Free/Pro status only, read from
 * the same get_household_entitlements() RPC every gate uses — never a
 * separately-computed plan. No prices, no checkout, no Lemon Squeezy link
 * (6B.2's scope); no Lemon Squeezy customer/subscription id or other
 * internal provider detail is ever rendered here.
 */
export function PlanSection() {
  const { t, i18n } = useTranslation(['common', 'settings'])
  const entitlements = useEntitlements()
  const role = useHouseholdRole()

  if (entitlements.isLoading || entitlements.isPending) {
    return (
      <Card id="plan" className="flex flex-col gap-4">
        <CardHeader title={t('settings:plan.title')} />
        <p className="text-sm text-ink-muted">{t('common:loading')}</p>
      </Card>
    )
  }

  if (entitlements.isError || !entitlements.data) {
    return (
      <Card id="plan" className="flex flex-col gap-4">
        <CardHeader title={t('settings:plan.title')} />
        <p className="text-sm text-ink-muted">{t('common:loadError')}</p>
      </Card>
    )
  }

  const e = entitlements.data
  const isPro = e.plan === 'pro'
  const limits: { label: string; value: number | null; hint?: string }[] = [
    { label: t('settings:plan.accounts'), value: e.accountsLimit },
    { label: t('settings:plan.budgets'), value: e.budgetsLimit },
    { label: t('settings:plan.recurringRules'), value: e.recurringRulesLimit },
    { label: t('settings:plan.goals'), value: e.goalsLimit },
    { label: t('settings:plan.statementImports'), value: e.statementImportsLimit, hint: t('settings:plan.statementImportsHint') },
    { label: t('settings:plan.receiptOcr'), value: e.receiptOcrLimit, hint: t('settings:plan.receiptOcrHint') },
  ]

  return (
    <Card id="plan" className="flex flex-col gap-4">
      <CardHeader title={t('settings:plan.title')} />

      <div className="flex items-center gap-3">
        <span className="text-sm text-ink-muted">{t('settings:plan.currentPlan')}</span>
        <Badge tone={isPro ? 'primary' : 'neutral'}>
          {isPro ? t('settings:plan.pro') : t('settings:plan.free')}
        </Badge>
      </div>

      {/* Status messaging — only when it actually helps the user, never a
          raw provider status string. */}
      {e.status === 'cancelled' && e.effectiveUntil && (
        <p className="text-sm text-ink-muted">
          {t('settings:plan.cancelledUntil', {
            date: formatDate(new Date(e.effectiveUntil), i18n.language),
          })}
        </p>
      )}
      {e.status === 'past_due' && (
        <p className="text-sm text-ink-muted">{t('settings:plan.pastDue')}</p>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-ink">{t('settings:plan.limitsTitle')}</h3>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {limits.map((l) => (
            <div key={l.label} className="flex items-baseline justify-between gap-2 border-b border-border py-1 text-sm">
              <dt className="text-ink-muted">{l.label}</dt>
              <dd className="font-medium text-ink">
                {l.value == null ? t('settings:plan.unlimited') : l.value}
                {l.value != null && l.hint ? ` ${l.hint}` : ''}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <p className="text-sm text-ink-subtle">{t('settings:plan.householdBenefit')}</p>
      {role.data && role.data !== 'owner' && (
        <p className="text-sm text-ink-subtle">{t('settings:plan.ownerOnlyBilling')}</p>
      )}
    </Card>
  )
}
