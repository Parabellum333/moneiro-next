import { COUNTRIES } from '@/lib/regions/countries'
import { listCurrencies } from '@/lib/regions/currencies'
import { listTimeZones } from '@/lib/regions/timezones'
import { countryName, currencyName } from '@/lib/regions/names'
import type { SelectOption } from '@/components/ui'

function sortByLabel(options: SelectOption[]): SelectOption[] {
  return [...options].sort((a, b) => a.label.localeCompare(b.label))
}

export function countryOptions(uiLocale: string): SelectOption[] {
  return sortByLabel(
    COUNTRIES.map((c) => ({
      value: c.code,
      label: countryName(c.code, uiLocale),
    })),
  )
}

export function currencyOptions(uiLocale: string): SelectOption[] {
  return sortByLabel(
    listCurrencies().map((code) => ({
      value: code,
      label: `${code} — ${currencyName(code, uiLocale)}`,
    })),
  )
}

/** BCP 47 locales suggested by the country table, labelled in their own tongue. */
export function localeOptions(): SelectOption[] {
  const locales = Array.from(new Set(COUNTRIES.map((c) => c.locale)))
  return sortByLabel(
    locales.map((locale) => {
      let label = locale
      try {
        const langName = new Intl.DisplayNames([locale], {
          type: 'language',
        }).of(locale)
        if (langName) label = `${langName} (${locale})`
      } catch {
        /* keep the raw locale */
      }
      return { value: locale, label }
    }),
  )
}

export function timeZoneOptions(): SelectOption[] {
  return listTimeZones().map((tz) => ({ value: tz, label: tz }))
}
