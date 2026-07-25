import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Wallet,
  Landmark,
  CalendarClock,
  ReceiptText,
  Target,
  ArrowRight,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button, Card, Skeleton } from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts, useTransactions } from '@/features/finance/useFinance'
import { SafeToSpendCard } from '@/features/planning/components/SafeToSpendCard'
import { GoalsTodayCard } from '@/features/planning/components/GoalsTodayCard'
import { formatMoney, sumAmounts } from '@/features/finance/money'
import { TransactionList } from '@/features/finance/components/TransactionList'
import type { AccountView } from '@/features/finance/model'
import { useCategories } from '@/features/finance/useFinance'

const ONBOARDING_TOTAL = 3

export function TodayPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const navigate = useNavigate()
  const profile = useProfile()
  const accountsQuery = useAccounts()

  const displayName = profile.data?.display_name?.trim()
  const greeting = displayName
    ? t('money:today.greetingNamed', { name: displayName })
    : t('money:today.greetingNeutral')

  const activeAccounts = (accountsQuery.data ?? []).filter((a) => !a.is_archived)

  if (accountsQuery.isLoading || accountsQuery.isPending) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  if (activeAccounts.length === 0) {
    return <Onboarding greeting={greeting} />
  }

  return <Overview greeting={greeting} accounts={activeAccounts} onNavigate={navigate} />
}

/** Net-worth totals per currency (exact, from real balances). */
function Overview({
  greeting,
  accounts,
  onNavigate,
}: {
  greeting: string
  accounts: AccountView[]
  onNavigate: (path: string) => void
}) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const transactionsQuery = useTransactions()
  const categoriesQuery = useCategories()

  const included = accounts.filter((a) => a.include_in_net_worth)
  const currencies = Array.from(new Set(included.map((a) => a.currency)))
  const totals = currencies.map((currency) => ({
    currency,
    total: sumAmounts(
      included.filter((a) => a.currency === currency).map((a) => a.balance),
    ),
  }))

  const recent = (transactionsQuery.data ?? []).slice(0, 6)
  const categories = categoriesQuery.data ?? []

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink-muted">{greeting}</span>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('money:today.balancesTitle')}
        </h1>
      </header>

      <SafeToSpendCard />

      <GoalsTodayCard />

      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          {totals.map(({ currency, total }) => (
            <div key={currency} className="flex items-baseline justify-between gap-4">
              <span className="text-sm font-medium text-ink-muted">{currency}</span>
              <span className="text-2xl font-semibold tracking-tight text-ink">
                {formatMoney(total, currency, i18n.language)}
              </span>
            </div>
          ))}
        </div>
        <p className="text-sm text-ink-subtle">{t('money:today.balancesNote')}</p>
        <Button
          variant="secondary"
          trailingIcon={<ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />}
          onClick={() => onNavigate('/app/money')}
        >
          {t('money:today.viewAccounts')}
        </Button>
      </Card>

      {recent.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-ink">
            {t('money:today.recentTitle')}
          </h2>
          {/* Micro-etapa 5B.1 — each row can now be corrected or archived. */}
          <TransactionList
            transactions={recent}
            accounts={accounts}
            categories={categories}
            language={i18n.language}
          />
        </section>
      )}
    </div>
  )
}

/** Unchanged honest onboarding for a brand-new user (no data yet). */
function Onboarding({ greeting }: { greeting: string }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const navigate = useNavigate()

  const steps = [
    { key: 'account', label: t('money:today.stepAccount') },
    { key: 'transactions', label: t('money:today.stepTransactions') },
    { key: 'safe', label: t('money:today.stepSafeToSpend') },
  ]
  const benefits: { key: string; icon: LucideIcon; label: string }[] = [
    { key: 'balance', icon: Landmark, label: t('money:today.benefitBalance') },
    { key: 'available', icon: CalendarClock, label: t('money:today.benefitAvailable') },
    { key: 'bills', icon: ReceiptText, label: t('money:today.benefitBills') },
    { key: 'goals', icon: Target, label: t('money:today.benefitGoals') },
  ]

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <span className="text-sm font-medium text-ink-muted">{greeting}</span>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {t('money:today.onboardingTitle')}
        </h1>
        <p className="text-base text-ink-muted sm:text-lg">
          {t('money:today.onboardingSubtitle')}
        </p>
      </header>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <Card className="flex flex-col gap-5 p-6 sm:p-8">
          <span className="inline-flex w-fit items-center rounded-full bg-primary-soft px-3 py-1 text-sm font-medium text-primary">
            {t('money:today.stepIndicator', { current: 1, total: ONBOARDING_TOTAL })}
          </span>
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-ink">
              {t('money:today.accountStepTitle')}
            </h2>
            <p className="text-base text-ink-muted">{t('money:today.accountStepBody')}</p>
          </div>
          <div className="flex flex-col gap-3">
            <Button
              size="lg"
              fullWidth
              leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />}
              onClick={() => navigate('/app/money')}
            >
              {t('money:today.ctaAddAccount')}
            </Button>
          </div>
        </Card>

        <Card className="flex flex-col gap-5 p-6 sm:p-8">
          <h2 className="text-base font-semibold text-ink">{t('money:today.stepsTitle')}</h2>
          <ol className="flex flex-col gap-5">
            {steps.map((step, index) => (
              <li key={step.key} className="flex items-start gap-4">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                  {index + 1}
                </span>
                <span className="pt-1.5 text-base text-ink">{step.label}</span>
              </li>
            ))}
          </ol>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight text-ink">
          {t('money:today.benefitsTitle')}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {benefits.map(({ key, icon: Icon, label }) => (
            <Card key={key} className="flex items-center gap-4 p-4" elevation="plain">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-positive-soft text-positive">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-base font-medium text-ink">{label}</span>
            </Card>
          ))}
        </div>
      </section>
    </div>
  )
}
