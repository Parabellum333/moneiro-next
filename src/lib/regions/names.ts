/**
 * Localized display names for region and currency codes, derived at runtime
 * from Intl.DisplayNames. This keeps country/currency names out of the
 * translation files and correct in every supported locale (and future ones).
 */
export function countryName(code: string, locale: string): string {
  try {
    return (
      new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code
    )
  } catch {
    return code
  }
}

export function currencyName(code: string, locale: string): string {
  try {
    return (
      new Intl.DisplayNames([locale], { type: 'currency' }).of(code) ?? code
    )
  } catch {
    return code
  }
}
