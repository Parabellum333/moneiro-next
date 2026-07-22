import { useTranslation } from 'react-i18next'
import { Card, CardHeader, Select } from '@/components/ui'
import { SUPPORTED_LANGUAGES } from '@/i18n/config'
import type { Language } from '@/i18n/config'

/** Settings. The language selector is genuinely wired to i18n. */
export function SettingsPage() {
  const { t, i18n } = useTranslation()

  const options = SUPPORTED_LANGUAGES.map((lng) => ({
    value: lng,
    label: t(`language.${lng}` as const),
  }))

  const current: Language = SUPPORTED_LANGUAGES.includes(
    i18n.language as Language,
  )
    ? (i18n.language as Language)
    : 'ro'

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-ink">{t('settings.title')}</h1>
      <Card>
        <CardHeader
          title={t('settings.language')}
          description={t('settings.languageHint')}
        />
        <div className="max-w-xs">
          <Select
            label={t('language.label')}
            value={current}
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
            options={options}
          />
        </div>
      </Card>
    </div>
  )
}
