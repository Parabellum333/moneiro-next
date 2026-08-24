import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Input,
  SegmentedControl,
  Select,
} from '@/components/ui'
import {
  SettingsExperience,
  SettingsProfileError,
} from '@/features/settings/SettingsExperience'

function FixtureCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card elevation="plain" className="space-y-4">
      <CardHeader title={title} />
      {children}
    </Card>
  )
}

/** Deterministic Gate 31 preview; it never loads Auth, Supabase or billing. */
export function SettingsPageHarness() {
  const { t, i18n } = useTranslation([
    'common',
    'settings',
    'onboarding',
    'navigation',
  ])
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const [profileAvailable, setProfileAvailable] = useState(
    params.get('scenario') !== 'profile-error',
  )
  const [mode, setMode] = useState('advanced')

  useEffect(() => {
    const language = params.get('lang')
    if (
      language === 'ro' ||
      language === 'en' ||
      language === 'qps' ||
      language === 'qpr'
    ) {
      void i18n.changeLanguage(language)
    }
  }, [i18n, params])

  if (!profileAvailable) {
    return (
      <SettingsProfileError
        retrying={false}
        onRetry={() => setProfileAvailable(true)}
      />
    )
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <SettingsExperience
        profile={
          <FixtureCard title={t('settings:profileDetails')}>
            <p className="break-all text-sm font-medium text-ink">
              ana@example.test
            </p>
            <Input
              label={t('onboarding:profile.displayName')}
              value="Ana M."
              readOnly
            />
          </FixtureCard>
        }
        regionLanguage={
          <FixtureCard title={t('settings:regionDetails')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label={t('onboarding:region.country')}
                value="RO"
                options={[{ value: 'RO', label: 'România' }]}
                onChange={() => {}}
              />
              <Select
                label={t('onboarding:region.timezone')}
                value="Europe/Bucharest"
                options={[{ value: 'Europe/Bucharest', label: 'Europe/Bucharest' }]}
                onChange={() => {}}
              />
            </div>
            <Button>{t('settings:saveProfileRegion')}</Button>
          </FixtureCard>
        }
        displayMode={
          <Card elevation="plain">
            <SegmentedControl
              label={t('settings:displayMode.title')}
              description={t('settings:displayMode.reassurance')}
              value={mode}
              onChange={setMode}
              options={[
                {
                  value: 'simple',
                  label: t('settings:displayMode.simple'),
                  description: t('settings:displayMode.simpleDescription'),
                },
                {
                  value: 'advanced',
                  label: t('settings:displayMode.advanced'),
                  description: t('settings:displayMode.advancedDescription'),
                },
              ]}
            />
          </Card>
        }
        planBilling={
          <FixtureCard title={t('settings:plan.title')}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-ink-muted">
                {t('settings:plan.currentPlan')}
              </span>
              <Badge tone="neutral">{t('settings:plan.free')}</Badge>
            </div>
            <p className="text-sm text-ink-muted">
              {t('settings:plan.ownerOnlyBilling')}
            </p>
          </FixtureCard>
        }
        privacySecurity={
          <>
            <FixtureCard title={t('settings:session.title')}>
              <p className="text-sm text-ink-muted">
                {t('settings:session.description')}
              </p>
              <Button variant="secondary">{t('navigation:signOut')}</Button>
            </FixtureCard>
            <FixtureCard title={t('settings:export.title')}>
              <p className="text-sm text-ink-muted">
                {t('settings:export.description')}
              </p>
              <Button variant="secondary">{t('settings:export.action')}</Button>
            </FixtureCard>
            <FixtureCard title={t('settings:deleteAccount.title')}>
              <p className="text-sm text-ink-muted">
                {t('settings:deleteAccount.description')}
              </p>
            </FixtureCard>
          </>
        }
      />
    </main>
  )
}
