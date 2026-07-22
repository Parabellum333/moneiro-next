import { defaultCurrencyFor, isSupportedLanguage, localeFor } from './config'
import type { Language } from './config'

function resolveLanguage(language: string): Language {
  return isSupportedLanguage(language) ? language : 'ro'
}

/**
 * Locale-aware formatting helpers built on Intl. Kept pure and locale-explicit
 * so number, date and currency output never diverge across the app. Never
 * build translated sentences by concatenation — format values, then pass them
 * into a full translation string via interpolation.
 */
export function formatNumber(
  value: number,
  language: string,
  options?: Intl.NumberFormatOptions,
): string {
  const locale = localeFor(resolveLanguage(language))
  return new Intl.NumberFormat(locale, options).format(value)
}

export function formatCurrency(
  value: number,
  language: string,
  currency?: string,
): string {
  const lang = resolveLanguage(language)
  const locale = localeFor(lang)
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: currency ?? defaultCurrencyFor(lang),
  }).format(value)
}

export function formatPercent(
  value: number,
  language: string,
  fractionDigits = 0,
): string {
  const locale = localeFor(resolveLanguage(language))
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value)
}

export function formatDate(
  value: Date | number,
  language: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  const locale = localeFor(resolveLanguage(language))
  return new Intl.DateTimeFormat(locale, options).format(value)
}
