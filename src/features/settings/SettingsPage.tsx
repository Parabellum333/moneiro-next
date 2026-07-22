import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import {
  Button,
  Card,
  CardHeader,
  Input,
  Select,
  Switch,
  useToast,
} from '@/components/ui'
import { FullScreenLoader } from '@/components/routing/FullScreenLoader'
import { useAuth } from '@/features/auth/AuthProvider'
import { useProfile, useUpdateProfile } from '@/features/profile/useProfile'
import type { ProfileRow } from '@/lib/supabase/database.types'
import { getCountry } from '@/lib/regions/countries'
import {
  countryOptions,
  currencyOptions,
  localeOptions,
  timeZoneOptions,
} from '@/features/onboarding/options'
import { SUPPORTED_LANGUAGES } from '@/i18n/config'
import { displayNameSchema } from '@/features/onboarding/validation'
import { tk } from '@/i18n/tk'

export function SettingsPage() {
  const profile = useProfile()
  if (profile.isLoading || profile.isPending || profile.isError) {
    return <FullScreenLoader />
  }
  return <SettingsForm profile={profile.data} />
}

function SettingsForm({ profile }: { profile: ProfileRow }) {
  const { t, i18n } = useTranslation()
  const { user, signOut } = useAuth()
  const updateProfile = useUpdateProfile()
  const { toast } = useToast()
  const uiLocale = i18n.language

  const [displayName, setDisplayName] = useState(profile.display_name ?? '')
  const [countryCode, setCountryCode] = useState(profile.country_code ?? '')
  const [fiscal, setFiscal] = useState(profile.fiscal_residence_country_code ?? '')
  const [locale, setLocale] = useState(profile.locale ?? '')
  const [currency, setCurrency] = useState(profile.base_currency ?? '')
  const [timezone, setTimezone] = useState(profile.timezone ?? '')
  const [simpleMode, setSimpleMode] = useState(profile.simple_mode)
  const [nameError, setNameError] = useState<string | null>(null)

  const touched = useRef({ fiscal: false, locale: false, currency: false })

  const countries = useMemo(() => countryOptions(uiLocale), [uiLocale])
  const currencies = useMemo(() => currencyOptions(uiLocale), [uiLocale])
  const locales = useMemo(() => localeOptions(), [])
  const zones = useMemo(() => timeZoneOptions(), [])

  const onCountryChange = (code: string) => {
    setCountryCode(code)
    const c = getCountry(code)
    if (!c) return
    if (!touched.current.currency) setCurrency(c.currency)
    if (!touched.current.locale) setLocale(c.locale)
    if (!touched.current.fiscal) setFiscal(code)
  }

  const save = () => {
    const parsed = displayNameSchema.safeParse(displayName)
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]?.message ?? 'auth.errors.generic')
      return
    }
    setNameError(null)
    updateProfile.mutate(
      {
        display_name: displayName.trim() ? displayName.trim() : null,
        country_code: countryCode || null,
        fiscal_residence_country_code: fiscal || null,
        locale: locale || null,
        base_currency: currency || null,
        timezone: timezone || null,
        simple_mode: simpleMode,
      },
      {
        onSuccess: () => toast({ message: t('settings.saved'), tone: 'positive' }),
        onError: () => toast({ message: t('settings.saveError'), tone: 'danger' }),
      },
    )
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">
        {t('settings.title')}
      </h1>

      {/* Account — email is shown as account info, never as a display name. */}
      <Card className="flex flex-col gap-4">
        <CardHeader title={t('settings.account')} />
        <div className="flex flex-col gap-1">
          <span className="text-sm text-ink-muted">{t('settings.email')}</span>
          <span className="text-base font-medium text-ink">{user?.email}</span>
        </div>
        <div>
          <Button
            variant="secondary"
            leadingIcon={<LogOut className="h-5 w-5" aria-hidden="true" />}
            onClick={() => void signOut()}
          >
            {t('settings.signOut')}
          </Button>
        </div>
      </Card>

      {/* Profile */}
      <Card className="flex flex-col gap-4">
        <CardHeader title={t('settings.profile')} />
        <Input
          label={t('onboarding.profile.displayName')}
          hint={t('onboarding.profile.displayNameHint')}
          value={displayName}
          maxLength={80}
          onChange={(e) => setDisplayName(e.target.value)}
          error={nameError ? tk(t, nameError) : undefined}
        />
      </Card>

      {/* Region */}
      <Card className="flex flex-col gap-4">
        <CardHeader title={t('settings.region')} />
        <Select
          label={t('onboarding.region.country')}
          placeholder={t('onboarding.region.selectPlaceholder')}
          options={countries}
          value={countryCode}
          onChange={(e) => onCountryChange(e.target.value)}
        />
        <Select
          label={t('onboarding.region.fiscalResidence')}
          placeholder={t('onboarding.region.selectPlaceholder')}
          options={countries}
          value={fiscal}
          onChange={(e) => {
            touched.current.fiscal = true
            setFiscal(e.target.value)
          }}
        />
        <Select
          label={t('onboarding.region.language')}
          placeholder={t('onboarding.region.selectPlaceholder')}
          options={locales}
          value={locale}
          onChange={(e) => {
            touched.current.locale = true
            setLocale(e.target.value)
          }}
        />
        <Select
          label={t('onboarding.region.currency')}
          placeholder={t('onboarding.region.selectPlaceholder')}
          options={currencies}
          value={currency}
          onChange={(e) => {
            touched.current.currency = true
            setCurrency(e.target.value)
          }}
        />
        <Select
          label={t('onboarding.region.timezone')}
          options={zones}
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
        />
      </Card>

      {/* Preferences */}
      <Card className="flex flex-col gap-4">
        <CardHeader title={t('onboarding.preferences.title')} />
        <Switch
          label={t('onboarding.preferences.simpleMode')}
          checked={simpleMode}
          onChange={(e) => setSimpleMode(e.target.checked)}
        />
        <p className="text-sm text-ink-subtle">
          {t('onboarding.preferences.simpleModeHint')}
        </p>
      </Card>

      {/* App language (UI) — separate from the data locale above. */}
      <Card className="flex flex-col gap-4">
        <CardHeader
          title={t('settings.language')}
          description={t('settings.languageHint')}
        />
        <div className="max-w-xs">
          <Select
            label={t('language.label')}
            value={
              SUPPORTED_LANGUAGES.find((l) => i18n.language.startsWith(l)) ?? 'ro'
            }
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
            options={SUPPORTED_LANGUAGES.map((l) => ({
              value: l,
              label: t(`language.${l}`),
            }))}
          />
        </div>
      </Card>

      <div className="flex justify-end">
        <Button size="lg" onClick={save} loading={updateProfile.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </div>
  )
}
