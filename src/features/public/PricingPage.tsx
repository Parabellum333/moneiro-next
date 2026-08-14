import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { FREE_PLAN_LIMITS, PRO_PRICE_USD } from '@/features/billing/pricing'
import { formatCurrency } from '@/i18n/format'
import { LinkButton } from '@/components/ui'
import { PublicLayout } from './PublicLayout'
import { usePageMeta } from './usePageMeta'

/**
 * Etapa 8B — CTAs here are always `/auth/sign-up` or `/auth/sign-in`, NEVER
 * a direct `createCheckout()` call: this page has no household/session to
 * check out on. A visitor who wants Pro creates an account first, then
 * upgrades from the real, already-shipped `PlanSection.tsx` in Settings —
 * the only place `checkout-create` is ever actually called from.
 */
export function PricingPage() {
  const { t, i18n } = useTranslation('public')
  usePageMeta(t('pricing.meta.title'), t('pricing.meta.description'))

  const limitRows: { label: string; value: number; hint?: string }[] = [
    { label: t('pricing.limitsAccounts'), value: FREE_PLAN_LIMITS.accounts },
    { label: t('pricing.limitsBudgets'), value: FREE_PLAN_LIMITS.budgets },
    { label: t('pricing.limitsRecurringRules'), value: FREE_PLAN_LIMITS.recurringRules },
    { label: t('pricing.limitsGoals'), value: FREE_PLAN_LIMITS.goals },
    {
      label: t('pricing.limitsStatementImports'),
      value: FREE_PLAN_LIMITS.statementImportsPerMonth,
      hint: t('pricing.limitsStatementImportsHint'),
    },
    {
      label: t('pricing.limitsReceiptOcr'),
      value: FREE_PLAN_LIMITS.receiptOcrPerMonth,
      hint: t('pricing.limitsReceiptOcrHint'),
    },
  ]

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t('pricing.title')}</h1>
          <p className="mt-3 text-ink-muted">{t('pricing.subtitle')}</p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6">
            <div>
              <h2 className="text-lg font-semibold text-ink">{t('pricing.freeTitle')}</h2>
              <p className="mt-1 text-2xl font-semibold text-ink">
                {t('pricing.freePrice')}{' '}
                <span className="text-sm font-normal text-ink-subtle">{t('pricing.freePricePeriod')}</span>
              </p>
            </div>
            <p className="text-sm text-ink-subtle">{t('pricing.noTrial')}</p>
            <LinkButton to="/auth/sign-up" variant="secondary">
              {t('pricing.ctaFree')}
            </LinkButton>
          </div>

          <div className="flex flex-col gap-4 rounded-xl border-2 border-primary bg-surface p-6">
            <div>
              <h2 className="text-lg font-semibold text-ink">{t('pricing.proTitle')}</h2>
              <p className="mt-1 text-2xl font-semibold text-ink">
                {t('pricing.monthlyPrice', { price: formatCurrency(PRO_PRICE_USD.monthly, i18n.language, 'USD') })}
              </p>
              <p className="text-sm text-ink-subtle">
                {t('pricing.annualPrice', { price: formatCurrency(PRO_PRICE_USD.annual, i18n.language, 'USD') })}
              </p>
            </div>
            <p className="text-sm text-ink-subtle">{t('pricing.householdBenefit')}</p>
            <LinkButton to="/auth/sign-up" variant="primary">
              {t('pricing.ctaPro')}
            </LinkButton>
          </div>
        </div>

        <div className="mt-12">
          <h3 className="mb-3 text-base font-semibold text-ink">{t('pricing.freeTitle')}</h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {limitRows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-2 border-b border-border py-2 text-sm">
                <dt className="text-ink-muted">{row.label}</dt>
                <dd className="font-medium text-ink">
                  {row.value}
                  {row.hint ? ` ${row.hint}` : ''}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-ink-subtle">
            <span className="font-medium text-ink">{t('pricing.proTitle')}: </span>
            {t('pricing.unlimited')}
          </p>
        </div>

        <div className="mt-8 rounded-xl border border-border bg-surface p-6">
          <h3 className="text-base font-semibold text-ink">{t('pricing.everythingElseTitle')}</h3>
          <p className="mt-1 text-sm text-ink-muted">{t('pricing.everythingElseBody')}</p>
        </div>

        <div className="mt-16">
          <h2 className="mb-6 text-xl font-semibold text-ink">{t('pricing.faqTitle')}</h2>
          <div className="flex flex-col gap-6">
            <div>
              <h3 className="text-sm font-semibold text-ink">{t('pricing.faqCancelTitle')}</h3>
              <p className="mt-1 text-sm text-ink-muted">{t('pricing.faqCancelBody')}</p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-ink">{t('pricing.faqRefundTitle')}</h3>
              <p className="mt-1 text-sm text-ink-muted">
                {t('pricing.faqRefundBody')}{' '}
                <Link to="/refund" className="font-medium text-primary underline underline-offset-2">
                  {t('pricing.faqRefundLink')}
                </Link>
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-ink">{t('pricing.faqWhoTitle')}</h3>
              <p className="mt-1 text-sm text-ink-muted">{t('pricing.faqWhoBody')}</p>
            </div>
          </div>
        </div>
      </div>
    </PublicLayout>
  )
}
