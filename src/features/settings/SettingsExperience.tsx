import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  CircleHelp,
  CreditCard,
  Languages,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Card, LinkButton, PageHeader } from '@/components/ui'
import { legalConfig } from '@/features/public/legalConfig'

export type SettingsGroupId =
  | 'profile'
  | 'region-language'
  | 'display-mode'
  | 'plan-billing'
  | 'privacy-security'
  | 'help-support'
  | 'legal-about'

export interface SettingsExperienceProps {
  profile: ReactNode
  regionLanguage: ReactNode
  displayMode: ReactNode
  planBilling: ReactNode
  privacySecurity: ReactNode
  legalAboutExtra?: ReactNode
}

interface SettingsGroupProps {
  id: SettingsGroupId
  icon: LucideIcon
  title: string
  description: string
  children: ReactNode
}

function SettingsGroup({
  id,
  icon: Icon,
  title,
  description,
  children,
}: SettingsGroupProps) {
  const headingId = `settings-group-${id}`
  return (
    <section
      className="space-y-4"
      aria-labelledby={headingId}
      data-settings-group={id}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id={headingId} className="text-lg font-semibold text-ink">
            {title}
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink-muted">{description}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

function HelpSupportCard() {
  const { t } = useTranslation('settings')
  const email = legalConfig.contactEmail
  return (
    <Card elevation="plain" className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-ink">
          {t('resources.helpTitle')}
        </h3>
        <p className="mt-1 text-sm text-ink-muted">
          {t('resources.helpDescription')}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <LinkButton to="/app/help" variant="secondary">
          {t('resources.openHelp')}
        </LinkButton>
        <a
          href={`mailto:${email}`}
          className="inline-flex min-h-touch items-center rounded-md px-3 py-2 text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {email}
        </a>
      </div>
    </Card>
  )
}

function LegalAboutCard() {
  const { t } = useTranslation('settings')
  return (
    <Card elevation="plain" className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-ink">
          {t('resources.legalTitle')}
        </h3>
        <p className="mt-1 text-sm text-ink-muted">
          {t('resources.legalDescription')}
        </p>
      </div>
      <nav
        aria-label={t('resources.legalNavLabel')}
        className="flex flex-wrap gap-3"
      >
        <LinkButton to="/terms" variant="secondary">
          {t('resources.terms')}
        </LinkButton>
        <LinkButton to="/privacy" variant="secondary">
          {t('resources.privacy')}
        </LinkButton>
        <LinkButton to="/refund" variant="secondary">
          {t('resources.refund')}
        </LinkButton>
      </nav>
    </Card>
  )
}

export function SettingsProfileError({
  retrying,
  onRetry,
}: {
  retrying: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation(['common', 'settings'])
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6 py-8">
      <PageHeader
        title={t('settings:title')}
        description={t('settings:description')}
      />
      <Alert tone="danger" title={t('common:profile.errorTitle')}>
        {t('common:profile.errorBody')}
      </Alert>
      <div>
        <Button onClick={onRetry} loading={retrying}>
          {t('common:profile.retry')}
        </Button>
      </div>
    </div>
  )
}

export function SettingsExperience({
  profile,
  regionLanguage,
  displayMode,
  planBilling,
  privacySecurity,
  legalAboutExtra,
}: SettingsExperienceProps) {
  const { t } = useTranslation('settings')
  return (
    <div className="flex w-full max-w-4xl flex-col gap-10" data-settings-experience>
      <PageHeader title={t('title')} description={t('description')} />

      <SettingsGroup
        id="profile"
        icon={UserRound}
        title={t('groups.profile.title')}
        description={t('groups.profile.description')}
      >
        {profile}
      </SettingsGroup>

      <SettingsGroup
        id="region-language"
        icon={Languages}
        title={t('groups.regionLanguage.title')}
        description={t('groups.regionLanguage.description')}
      >
        {regionLanguage}
      </SettingsGroup>

      <SettingsGroup
        id="display-mode"
        icon={SlidersHorizontal}
        title={t('groups.displayMode.title')}
        description={t('groups.displayMode.description')}
      >
        {displayMode}
      </SettingsGroup>

      <SettingsGroup
        id="plan-billing"
        icon={CreditCard}
        title={t('groups.planBilling.title')}
        description={t('groups.planBilling.description')}
      >
        {planBilling}
      </SettingsGroup>

      <SettingsGroup
        id="privacy-security"
        icon={ShieldCheck}
        title={t('groups.privacySecurity.title')}
        description={t('groups.privacySecurity.description')}
      >
        {privacySecurity}
      </SettingsGroup>

      <SettingsGroup
        id="help-support"
        icon={CircleHelp}
        title={t('groups.helpSupport.title')}
        description={t('groups.helpSupport.description')}
      >
        <HelpSupportCard />
      </SettingsGroup>

      <SettingsGroup
        id="legal-about"
        icon={Scale}
        title={t('groups.legalAbout.title')}
        description={t('groups.legalAbout.description')}
      >
        <LegalAboutCard />
        {legalAboutExtra}
      </SettingsGroup>
    </div>
  )
}
