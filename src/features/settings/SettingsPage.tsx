import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import { Button, Card, CardHeader, Input, Select, useToast } from '@/components/ui'
import { FullScreenLoader } from '@/components/routing/FullScreenLoader'
import { useAuth } from '@/features/auth/AuthProvider'
import { useProfile, useUpdateProfile } from '@/features/profile/useProfile'
import { ModeSection } from './ModeSection'
import { PlanSection } from './PlanSection'
import { ExportSection } from './ExportSection'
import { DiagnosticsSection } from '@/features/diagnostics/DiagnosticsSection'
import { DeleteAccountSection } from './DeleteAccountSection'
import { InstallAppSection } from '@/features/pwa/InstallAppSection'
import type { ProfileRow } from '@/lib/supabase/database.types'
import { getCountry } from '@/lib/regions/countries'
import {
  countryOptions,
  currencyOptions,
  timeZoneOptions,
} from '@/features/onboarding/options'
import { useUiLanguage } from '@/i18n/useUiLanguage'
import { displayNameSchema } from '@/features/onboarding/validation'
import { tk } from '@/i18n/tk'
import { SettingsExperience, SettingsProfileError } from './SettingsExperience'

export function SettingsPage() {
  const profile = useProfile()
  const [retrying, setRetrying] = useState(false)

  if (profile.isError) {
    const retry = async () => {
      setRetrying(true)
      await profile.refetch()
      setRetrying(false)
    }
    return <SettingsProfileError retrying={retrying} onRetry={() => void retry()} />
  }
  if (profile.isLoading || profile.isPending || !profile.data) {
    return <FullScreenLoader />
  }
  return <SettingsForm profile={profile.data} />
}

function SettingsForm({ profile }: { profile: ProfileRow }) {
  const { t, i18n } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'auth',
    'onboarding',
    'settings',
  ])
  const { user, signOut } = useAuth()
  const updateProfile = useUpdateProfile()
  const { toast } = useToast()
  const uiLocale = i18n.language
  // The UI LANGUAGE is a single, immediately-persisted choice (Etapa 5A.1) —
  // separate from country / fiscal residence / base currency / timezone below.
  const uiLanguage = useUiLanguage()

  const [displayName, setDisplayName] = useState(profile.display_name ?? '')
  const [countryCode, setCountryCode] = useState(profile.country_code ?? '')
  const [fiscal, setFiscal] = useState(profile.fiscal_residence_country_code ?? '')
  const [currency, setCurrency] = useState(profile.base_currency ?? '')
  const [timezone, setTimezone] = useState(profile.timezone ?? '')
  const [nameError, setNameError] = useState<string | null>(null)

  const touched = useRef({ fiscal: false, currency: false })

  const countries = useMemo(() => countryOptions(uiLocale), [uiLocale])
  const currencies = useMemo(() => currencyOptions(uiLocale), [uiLocale])
  const zones = useMemo(() => timeZoneOptions(), [])

  const onLanguageChange = (tag: string) => {
    uiLanguage.setLanguage(tag)
    toast({ message: t('settings:saved'), tone: 'positive' })
  }

  // The country may SUGGEST currency/fiscal residence (never the language, which
  // is chosen independently above and is not derived from the country).
  const onCountryChange = (code: string) => {
    setCountryCode(code)
    const c = getCountry(code)
    if (!c) return
    if (!touched.current.currency) setCurrency(c.currency)
    if (!touched.current.fiscal) setFiscal(code)
  }

  const save = () => {
    const parsed = displayNameSchema.safeParse(displayName)
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]?.message ?? 'auth:errors.generic')
      return
    }
    setNameError(null)
    updateProfile.mutate(
      {
        display_name: displayName.trim() ? displayName.trim() : null,
        country_code: countryCode || null,
        fiscal_residence_country_code: fiscal || null,
        base_currency: currency || null,
        timezone: timezone || null,
      },
      {
        onSuccess: () => toast({ message: t('settings:saved'), tone: 'positive' }),
        onError: () => toast({ message: t('common:saveError'), tone: 'danger' }),
      },
    )
  }

  return (
    <SettingsExperience
      profile={
        <Card className="flex flex-col gap-4" elevation="plain">
          <CardHeader title={t('settings:profileDetails')} />
          <div className="flex flex-col gap-1">
            <span className="text-sm text-ink-muted">{t('settings:email')}</span>
            <span className="break-all text-base font-medium text-ink">
              {user?.email}
            </span>
          </div>
          <Input
            label={t('onboarding:profile.displayName')}
            hint={t('onboarding:profile.displayNameHint')}
            value={displayName}
            maxLength={80}
            onChange={(event) => setDisplayName(event.target.value)}
            error={nameError ? tk(t, nameError) : undefined}
          />
        </Card>
      }
      regionLanguage={
        <Card className="flex flex-col gap-4" elevation="plain">
          <CardHeader title={t('settings:regionDetails')} />
          <Select
            label={t('onboarding:region.country')}
            placeholder={t('common:selectPlaceholder')}
            options={countries}
            value={countryCode}
            onChange={(event) => onCountryChange(event.target.value)}
          />
          <Select
            label={t('onboarding:region.fiscalResidence')}
            placeholder={t('common:selectPlaceholder')}
            options={countries}
            value={fiscal}
            onChange={(event) => {
              touched.current.fiscal = true
              setFiscal(event.target.value)
            }}
          />
          <Select
            label={t('onboarding:region.language')}
            options={uiLanguage.options}
            value={uiLanguage.current}
            onChange={(event) => onLanguageChange(event.target.value)}
            data-testid="settings-language"
          />
          <Select
            label={t('onboarding:region.currency')}
            placeholder={t('common:selectPlaceholder')}
            options={currencies}
            value={currency}
            onChange={(event) => {
              touched.current.currency = true
              setCurrency(event.target.value)
            }}
          />
          <Select
            label={t('onboarding:region.timezone')}
            options={zones}
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
          />
          <div className="flex justify-end">
            <Button size="lg" onClick={save} loading={updateProfile.isPending}>
              {t('settings:saveProfileRegion')}
            </Button>
          </div>
        </Card>
      }
      displayMode={<ModeSection nested />}
      planBilling={<PlanSection />}
      privacySecurity={
        <>
          <Card className="flex flex-col gap-4" elevation="plain">
            <CardHeader title={t('settings:session.title')} />
            <p className="text-sm text-ink-muted">
              {t('settings:session.description')}
            </p>
            <div>
              <Button
                variant="secondary"
                leadingIcon={<LogOut className="h-5 w-5" aria-hidden="true" />}
                onClick={() => void signOut()}
              >
                {t('navigation:signOut')}
              </Button>
            </div>
          </Card>
          <ExportSection />
          <DiagnosticsSection />
          <DeleteAccountSection />
        </>
      }
      legalAboutExtra={<InstallAppSection />}
    />
  )
}
