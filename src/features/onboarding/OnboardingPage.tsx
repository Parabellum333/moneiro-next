import { useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react'
import {
  Alert,
  Button,
  Card,
  Input,
  Logo,
  SegmentedControl,
  Select,
} from '@/components/ui'
import { useUpdateProfile } from '@/features/profile/useProfile'
import { simpleModeFrom } from '@/features/displayMode/displayMode'
import type { DisplayMode } from '@/features/displayMode/displayMode'
import { getCountry } from '@/lib/regions/countries'
import { detectTimeZone } from '@/lib/regions/timezones'
import { countryName, currencyName } from '@/lib/regions/names'
import { cn } from '@/lib/cn'
import { tk } from '@/i18n/tk'
import { appReturnToFromState } from '@/components/routing/returnTo'
import {
  profileStepSchema,
  regionStepSchema,
} from './validation'
import {
  countryOptions,
  currencyOptions,
  localeOptions,
  timeZoneOptions,
} from './options'

const TOTAL_STEPS = 3

export function OnboardingPage() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth', 'onboarding', 'settings'])
  const navigate = useNavigate()
  const location = useLocation()
  const returnTo = appReturnToFromState(location.state)
  const updateProfile = useUpdateProfile()
  const uiLocale = i18n.language

  const [step, setStep] = useState(1)
  const [displayName, setDisplayName] = useState('')
  const [countryCode, setCountryCode] = useState('')
  const [fiscal, setFiscal] = useState('')
  const [locale, setLocale] = useState('')
  const [currency, setCurrency] = useState('')
  const [timezone, setTimezone] = useState(detectTimeZone())
  // Gate 12-b, owner decision 1 — Simple is the default for a NEW user. This
  // seeds a first-time profile only; nobody who already has a saved
  // `simple_mode` passes through here, so no existing user is migrated.
  const [mode, setMode] = useState<DisplayMode>('simple')

  // Manual edits must survive a later country change.
  const touched = useRef({ fiscal: false, locale: false, currency: false })
  const [displayNameError, setDisplayNameError] = useState<string | null>(null)
  const [regionErrors, setRegionErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)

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

  const goProfileNext = () => {
    const result = profileStepSchema.safeParse({ displayName })
    if (!result.success) {
      setDisplayNameError(result.error.issues[0]?.message ?? 'auth:errors.generic')
      return
    }
    setDisplayNameError(null)
    setStep(2)
  }

  const goRegionNext = () => {
    const result = regionStepSchema.safeParse({
      countryCode,
      fiscalResidenceCountryCode: fiscal,
      locale,
      baseCurrency: currency,
      timezone,
    })
    if (!result.success) {
      const next: Record<string, string> = {}
      for (const issue of result.error.issues) {
        const key = String(issue.path[0])
        if (!next[key]) next[key] = issue.message
      }
      setRegionErrors(next)
      return
    }
    setRegionErrors({})
    setStep(3)
  }

  const finish = () => {
    setSubmitError(null)
    updateProfile.mutate(
      {
        display_name: displayName.trim() ? displayName.trim() : null,
        country_code: countryCode,
        fiscal_residence_country_code: fiscal,
        locale,
        base_currency: currency,
        timezone,
        simple_mode: simpleModeFrom(mode),
        onboarding_completed: true,
      },
      {
        onSuccess: () => navigate(returnTo ?? '/app/today', { replace: true }),
        onError: () => setSubmitError('onboarding:saveError'),
      },
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {/* Gate 37 — the logo bar is the page banner landmark; a bare div here
          left it outside every landmark and tripped axe `region` on all
          three steps. No visual change. */}
      <header className="flex items-center px-4 py-4 sm:px-6">
        <Logo variant="full" className="h-7" />
      </header>

      <div className="flex flex-1 items-start justify-center px-4 py-6 sm:items-center">
        <main className="w-full max-w-xl">
          <div className="mb-4 flex flex-col gap-2">
            <span className="text-sm font-medium text-primary">
              {t('onboarding:stepIndicator', { current: step, total: TOTAL_STEPS })}
            </span>
            <div className="flex gap-1.5" aria-hidden="true">
              {Array.from({ length: TOTAL_STEPS }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    'h-1.5 flex-1 rounded-full transition-colors duration-200',
                    i < step ? 'bg-primary' : 'bg-border',
                  )}
                />
              ))}
            </div>
          </div>

          <Card className="flex flex-col gap-6 p-6 sm:p-8">
            {step === 1 && (
              <StepProfile
                displayName={displayName}
                onChange={setDisplayName}
                error={displayNameError ? tk(t, displayNameError) : undefined}
              />
            )}

            {step === 2 && (
              <StepRegion
                countries={countries}
                currencies={currencies}
                locales={locales}
                zones={zones}
                values={{ countryCode, fiscal, locale, currency, timezone }}
                errors={regionErrors}
                onCountry={onCountryChange}
                onFiscal={(v) => {
                  touched.current.fiscal = true
                  setFiscal(v)
                }}
                onLocale={(v) => {
                  touched.current.locale = true
                  setLocale(v)
                }}
                onCurrency={(v) => {
                  touched.current.currency = true
                  setCurrency(v)
                }}
                onTimezone={setTimezone}
              />
            )}

            {step === 3 && (
              <StepPreferences
                mode={mode}
                onMode={setMode}
                summary={{
                  displayName: displayName.trim(),
                  country: countryCode ? countryName(countryCode, uiLocale) : '—',
                  fiscal: fiscal ? countryName(fiscal, uiLocale) : '—',
                  locale,
                  currency: currency
                    ? `${currency} — ${currencyName(currency, uiLocale)}`
                    : '—',
                  timezone,
                }}
                submitError={submitError ? tk(t, submitError) : undefined}
              />
            )}

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              {step > 1 ? (
                <Button
                  variant="secondary"
                  onClick={() => setStep((s) => s - 1)}
                  disabled={updateProfile.isPending}
                >
                  {t('common:back')}
                </Button>
              ) : (
                <span className="hidden sm:block" />
              )}

              {step === 1 && (
                <Button onClick={goProfileNext}>{t('common:next')}</Button>
              )}
              {step === 2 && (
                <Button onClick={goRegionNext}>{t('common:next')}</Button>
              )}
              {step === 3 && (
                <Button onClick={finish} loading={updateProfile.isPending}>
                  {t('onboarding:finish')}
                </Button>
              )}
            </div>
          </Card>
        </main>
      </div>
    </div>
  )
}

function StepProfile({
  displayName,
  onChange,
  error,
}: {
  displayName: string
  onChange: (v: string) => void
  error?: string
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth', 'onboarding', 'settings'])
  return (
    <div className="flex flex-col gap-4">
      <StepHeader
        title={t('onboarding:profile.title')}
        subtitle={t('onboarding:profile.subtitle')}
      />
      <Input
        label={t('onboarding:profile.displayName')}
        hint={t('onboarding:profile.displayNameHint')}
        value={displayName}
        maxLength={80}
        autoFocus
        onChange={(e) => onChange(e.target.value)}
        error={error}
      />
    </div>
  )
}

interface RegionValues {
  countryCode: string
  fiscal: string
  locale: string
  currency: string
  timezone: string
}

function StepRegion(props: {
  countries: { value: string; label: string }[]
  currencies: { value: string; label: string }[]
  locales: { value: string; label: string }[]
  zones: { value: string; label: string }[]
  values: RegionValues
  errors: Record<string, string>
  onCountry: (v: string) => void
  onFiscal: (v: string) => void
  onLocale: (v: string) => void
  onCurrency: (v: string) => void
  onTimezone: (v: string) => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth', 'onboarding', 'settings'])
  const err = (key: string) =>
    props.errors[key] ? tk(t, props.errors[key]!) : undefined

  return (
    <div className="flex flex-col gap-4">
      <StepHeader
        title={t('onboarding:region.title')}
        subtitle={t('onboarding:region.subtitle')}
      />
      <Select
        label={t('onboarding:region.country')}
        placeholder={t('common:selectPlaceholder')}
        options={props.countries}
        value={props.values.countryCode}
        onChange={(e) => props.onCountry(e.target.value)}
        error={err('countryCode')}
      />
      <Select
        label={t('onboarding:region.fiscalResidence')}
        placeholder={t('common:selectPlaceholder')}
        options={props.countries}
        value={props.values.fiscal}
        onChange={(e) => props.onFiscal(e.target.value)}
        error={err('fiscalResidenceCountryCode')}
      />
      <Select
        label={t('onboarding:region.language')}
        placeholder={t('common:selectPlaceholder')}
        options={props.locales}
        value={props.values.locale}
        onChange={(e) => props.onLocale(e.target.value)}
        error={err('locale')}
      />
      <Select
        label={t('onboarding:region.currency')}
        placeholder={t('common:selectPlaceholder')}
        options={props.currencies}
        value={props.values.currency}
        onChange={(e) => props.onCurrency(e.target.value)}
        error={err('baseCurrency')}
      />
      <Select
        label={t('onboarding:region.timezone')}
        options={props.zones}
        value={props.values.timezone}
        onChange={(e) => props.onTimezone(e.target.value)}
        error={err('timezone')}
      />
    </div>
  )
}

/**
 * Exported (Gate 12-b) so the dev-only mode preview renders THIS component
 * rather than a lookalike copy — the same reason `TodayFirstRun` is exported.
 * It lives in a module the router already imports statically, so exporting it
 * adds nothing to any production chunk.
 */
export function StepPreferences({
  mode,
  onMode,
  summary,
  submitError,
}: {
  mode: DisplayMode
  onMode: (v: DisplayMode) => void
  summary: {
    displayName: string
    country: string
    fiscal: string
    locale: string
    currency: string
    timezone: string
  }
  submitError?: string
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth', 'onboarding', 'settings'])
  const rows: { label: string; value: string }[] = [
    { label: t('onboarding:profile.displayName'), value: summary.displayName || '—' },
    { label: t('onboarding:region.country'), value: summary.country },
    { label: t('onboarding:region.fiscalResidence'), value: summary.fiscal },
    { label: t('onboarding:region.language'), value: summary.locale || '—' },
    { label: t('onboarding:region.currency'), value: summary.currency },
    { label: t('onboarding:region.timezone'), value: summary.timezone || '—' },
  ]

  return (
    <div className="flex flex-col gap-4">
      <StepHeader
        title={t('onboarding:preferences.title')}
        subtitle={t('onboarding:preferences.subtitle')}
      />

      {/* Gate 12-b — a named choice between two peers, with a CONCRETE preview
          of what each one means. Someone signing up has no basis to answer
          "simple or advanced?" in the abstract; they can answer "do I want
          bank-statement reconciliation?". */}
      <div className="flex flex-col gap-3" data-onboarding-mode="">
        <h2 className="text-base font-medium text-ink">
          {t('onboarding:preferences.modeTitle')}
        </h2>
        <SegmentedControl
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
          value={mode}
          onChange={onMode}
          label={t('settings:displayMode.title')}
          description={t('onboarding:preferences.modeHint')}
          data-segmented="onboarding-mode"
        />

        <div className="rounded-lg border border-border p-4" data-onboarding-mode-preview={mode}>
          <h3 className="text-sm font-semibold text-ink">
            {t('onboarding:preferences.previewTitle')}
          </h3>
          <ul className="mt-2 flex flex-col gap-1.5">
            {(mode === 'simple'
              ? ['previewSimple1', 'previewSimple2', 'previewSimple3']
              : ['previewAdvanced1', 'previewAdvanced2', 'previewAdvanced3']
            ).map((key) => (
              <li key={key} className="flex items-start gap-2 text-sm text-ink-muted">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{tk(t, `onboarding:preferences.${key}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="rounded-lg border border-border">
        <h3 className="border-b border-border px-4 py-3 text-sm font-semibold text-ink">
          {t('onboarding:preferences.summaryTitle')}
        </h3>
        <dl className="divide-y divide-border">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-4 px-4 py-2.5"
            >
              <dt className="text-sm text-ink-muted">{row.label}</dt>
              <dd className="truncate text-sm font-medium text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {submitError && <Alert tone="danger">{submitError}</Alert>}
    </div>
  )
}

function StepHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
      <p className="text-sm text-ink-muted">{subtitle}</p>
    </div>
  )
}
