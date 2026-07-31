import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Badge, Button, Card, CardHeader, useToast } from '@/components/ui'
import { useEntitlements } from '@/features/billing/useEntitlements'
import { useHousehold, useHouseholdRole } from '@/features/finance/useFinance'
import { createCheckout, getPortalLink } from '@/features/billing/checkoutService'
import type { BillingPeriod, CheckoutErrorReason, PortalErrorReason } from '@/features/billing/checkoutService'
import { formatCurrency, formatDate } from '@/i18n/format'
import { tk } from '@/i18n/tk'

/**
 * Lemon Squeezy Test Mode Pro variant prices (Etapa 6B.3a Phase 1, manually
 * verified against the dashboard: monthly variant 1928791 = $5.99/month,
 * annual variant 1928758 = $49.99/year). Displayed only as a courtesy label
 * on the button — the server resolves the real variant/price from
 * billingPeriod alone; nothing here is ever sent to checkout-create.
 */
const PRO_PRICE_USD: Record<BillingPeriod, number> = { monthly: 5.99, annual: 49.99 }

const CHECKOUT_ERROR_KEY: Record<CheckoutErrorReason, string> = {
  existing_subscription: 'settings:plan.checkoutErrorExistingSubscription',
  checkout_in_progress: 'settings:plan.checkoutErrorInProgress',
  period_conflict: 'settings:plan.checkoutErrorPeriodConflict',
  not_owner: 'settings:plan.ownerOnlyBilling',
  unauthorized: 'settings:plan.sessionExpired',
  generic: 'settings:plan.checkoutErrorGeneric',
}

const PORTAL_ERROR_KEY: Record<PortalErrorReason, string> = {
  no_subscription: 'settings:plan.portalErrorNoSubscription',
  not_owner: 'settings:plan.ownerOnlyBilling',
  unauthorized: 'settings:plan.sessionExpired',
  generic: 'settings:plan.portalErrorGeneric',
}

/**
 * Etapa 6A.3b — the Settings "Plan" section. Free/Pro status only, read from
 * the same get_household_entitlements() RPC every gate uses — never a
 * separately-computed plan. Etapa 6B.3a adds the owner-only Monthly/Annual
 * checkout and "Manage subscription" (portal) actions — both server-
 * generated only (checkout-create/portal-link), never a client-built url.
 * No Lemon Squeezy customer/subscription id or other internal provider
 * detail is ever rendered here.
 */
export function PlanSection() {
  const { t, i18n } = useTranslation(['common', 'settings'])
  const entitlements = useEntitlements()
  const role = useHouseholdRole()
  const household = useHousehold()
  const householdId = household.data
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [params, setParams] = useSearchParams()
  // Which action is currently in flight, if any — disables every other
  // billing button at once and prevents a double submission of the same one.
  const [pending, setPending] = useState<'monthly' | 'annual' | 'portal' | null>(null)

  // Returning from a completed Lemon Squeezy checkout (redirect_url =
  // .../settings?billing=success#plan, set server-side in checkoutHandler.ts
  // — never client-supplied). Pro is only ever actually granted by the
  // webhook, asynchronously — this just forces a fresh read of the
  // authoritative RPC state rather than waiting on staleTime/refetchOnFocus,
  // and strips the param so a later reload doesn't re-trigger it.
  useEffect(() => {
    if (params.get('billing') !== 'success') return
    if (householdId) void queryClient.invalidateQueries({ queryKey: ['entitlements', householdId] })
    const next = new URLSearchParams(params)
    next.delete('billing')
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per landing with billing=success, not on every householdId/query-client identity change
  }, [params])

  const startCheckout = async (billingPeriod: BillingPeriod) => {
    if (!householdId || pending) return
    setPending(billingPeriod)
    try {
      const outcome = await createCheckout(householdId, billingPeriod)
      if (outcome.status === 'ok') {
        // A real server-issued Lemon Squeezy checkout url — full-page
        // navigation (never a client-built url, never opened speculatively
        // before the server has actually validated everything).
        window.location.href = outcome.url
        return
      }
      toast({ message: tk(t, CHECKOUT_ERROR_KEY[outcome.reason]), tone: 'danger' })
    } catch {
      toast({ message: t('settings:plan.checkoutErrorGeneric'), tone: 'danger' })
    } finally {
      setPending(null)
    }
  }

  const openPortal = async () => {
    if (!householdId || pending) return
    setPending('portal')
    try {
      const outcome = await getPortalLink(householdId)
      if (outcome.status === 'ok') {
        // New tab — managing the subscription shouldn't lose the Settings
        // page; the portal url is used exactly once, here, never stored.
        window.open(outcome.url, '_blank', 'noopener,noreferrer')
      } else {
        toast({ message: tk(t, PORTAL_ERROR_KEY[outcome.reason]), tone: 'danger' })
      }
    } catch {
      toast({ message: t('settings:plan.portalErrorGeneric'), tone: 'danger' })
    } finally {
      setPending(null)
    }
  }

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
        <h3 className="text-sm font-semibold text-ink">
          {isPro ? t('settings:plan.proLimitsTitle') : t('settings:plan.limitsTitle')}
        </h3>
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

      {role.data === 'owner' && !isPro && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-sm font-semibold text-ink">{t('settings:plan.upgradeTitle')}</h3>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="primary"
              loading={pending === 'monthly'}
              disabled={pending !== null && pending !== 'monthly'}
              onClick={() => void startCheckout('monthly')}
            >
              {t('settings:plan.upgradeMonthly', { price: formatCurrency(PRO_PRICE_USD.monthly, i18n.language, 'USD') })}
            </Button>
            <Button
              variant="secondary"
              loading={pending === 'annual'}
              disabled={pending !== null && pending !== 'annual'}
              onClick={() => void startCheckout('annual')}
            >
              {t('settings:plan.upgradeAnnual', { price: formatCurrency(PRO_PRICE_USD.annual, i18n.language, 'USD') })}
            </Button>
          </div>
        </div>
      )}

      {role.data === 'owner' && isPro && (
        <div className="border-t border-border pt-4">
          <Button variant="secondary" loading={pending === 'portal'} onClick={() => void openPortal()}>
            {t('settings:plan.manageSubscription')}
          </Button>
        </div>
      )}
    </Card>
  )
}
