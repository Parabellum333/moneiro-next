import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Wallet,
  Landmark,
  CalendarClock,
  ReceiptText,
  Target,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'

const ONBOARDING_TOTAL = 3

/**
 * "Today" for a brand-new user: an honest onboarding. No balances, charts,
 * percentages or invented people — only the real next steps.
 */
export function TodayPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const profile = useProfile()
  const displayName = profile.data?.display_name?.trim()
  const greeting = displayName
    ? t('today.greetingNamed', { name: displayName })
    : t('today.greetingNeutral')

  const steps: { key: string; label: string }[] = [
    { key: 'account', label: t('today.stepAccount') },
    { key: 'transactions', label: t('today.stepTransactions') },
    { key: 'safe', label: t('today.stepSafeToSpend') },
  ]

  const benefits: { key: string; icon: LucideIcon; label: string }[] = [
    { key: 'balance', icon: Landmark, label: t('today.benefitBalance') },
    { key: 'available', icon: CalendarClock, label: t('today.benefitAvailable') },
    { key: 'bills', icon: ReceiptText, label: t('today.benefitBills') },
    { key: 'goals', icon: Target, label: t('today.benefitGoals') },
  ]

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <span className="text-sm font-medium text-ink-muted">{greeting}</span>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {t('today.onboardingTitle')}
        </h1>
        <p className="text-base text-ink-muted sm:text-lg">
          {t('today.onboardingSubtitle')}
        </p>
      </header>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Primary onboarding action */}
        <Card className="flex flex-col gap-5 p-6 sm:p-8">
          <span className="inline-flex w-fit items-center rounded-full bg-primary-soft px-3 py-1 text-sm font-medium text-primary">
            {t('today.stepIndicator', { current: 1, total: ONBOARDING_TOTAL })}
          </span>
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-ink">
              {t('today.accountStepTitle')}
            </h2>
            <p className="text-base text-ink-muted">{t('today.accountStepBody')}</p>
          </div>
          <div className="flex flex-col gap-3">
            <Button
              size="lg"
              fullWidth
              leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />}
              onClick={() => navigate('/app/money')}
            >
              {t('today.ctaAddAccount')}
            </Button>
          </div>
        </Card>

        {/* Informational steps */}
        <Card className="flex flex-col gap-5 p-6 sm:p-8">
          <h2 className="text-base font-semibold text-ink">
            {t('today.stepsTitle')}
          </h2>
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

      {/* What you get once data is added */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight text-ink">
          {t('today.benefitsTitle')}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {benefits.map(({ key, icon: Icon, label }) => (
            <Card
              key={key}
              className="flex items-center gap-4 p-4"
              elevation="plain"
            >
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
