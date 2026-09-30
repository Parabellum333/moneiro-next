import { useTranslation } from 'react-i18next'
import { Accessibility, Mail } from 'lucide-react'
import { Card } from '@/components/ui'
import { legalConfig } from '@/features/public/legalConfig'

/** Help — genuine getting-started guidance. No fake data, no placeholders. */
export function HelpPage() {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'help',
  ])

  const steps = [t('help:step1'), t('help:step2'), t('help:step3')]

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {t('help:title')}
        </h1>
        <p className="text-base text-ink-muted sm:text-lg">{t('help:intro')}</p>
      </header>

      <Card className="flex flex-col gap-5 p-6 sm:p-8">
        <h2 className="text-base font-semibold text-ink">
          {t('help:gettingStartedTitle')}
        </h2>
        <ol className="flex flex-col gap-5">
          {steps.map((step, index) => (
            <li key={step} className="flex items-start gap-4">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                {index + 1}
              </span>
              <span className="pt-1.5 text-base text-ink">{step}</span>
            </li>
          ))}
        </ol>
      </Card>

      <Card className="flex flex-col gap-2 p-6 sm:p-8" elevation="plain">
        <h2 className="text-base font-semibold text-ink">
          {t('help:languageTitle')}
        </h2>
        <p className="text-base text-ink-muted">{t('help:languageBody')}</p>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="flex flex-col gap-3 p-6" elevation="plain">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Mail className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="text-base font-semibold text-ink">
            {t('help:supportTitle')}
          </h2>
          <p className="text-sm leading-6 text-ink-muted">
            {t('help:supportBody')}
          </p>
          <a
            href={`mailto:${legalConfig.contactEmail}`}
            className="inline-flex min-h-touch items-center self-start rounded-md py-2 text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {legalConfig.contactEmail}
          </a>
        </Card>

        <Card className="flex flex-col gap-3 p-6" elevation="plain">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Accessibility className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="text-base font-semibold text-ink">
            {t('help:accessibilityTitle')}
          </h2>
          <p className="text-sm leading-6 text-ink-muted">
            {t('help:accessibilityBody')}
          </p>
        </Card>
      </div>
    </div>
  )
}
