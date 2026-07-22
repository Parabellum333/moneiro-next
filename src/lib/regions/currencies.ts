import { COUNTRIES } from './countries'

/** Access Intl.supportedValuesOf without depending on the TS lib typing. */
function supportedValues(key: 'currency' | 'timeZone'): string[] | null {
  const fn = (Intl as { supportedValuesOf?: (k: string) => string[] })
    .supportedValuesOf
  if (typeof fn !== 'function') return null
  try {
    const values = fn(key)
    return values.length ? values : null
  } catch {
    return null
  }
}

/** Fallback ISO 4217 set derived from the country table (unique, sorted). */
const FALLBACK_CURRENCIES = Array.from(
  new Set(COUNTRIES.map((c) => c.currency)),
).sort()

/**
 * The active ISO 4217 currency list. Uses the engine's full list when
 * available (all modern browsers and Node), falling back to the country-derived
 * set. Centralized here so no component hardcodes a currency list.
 */
export function listCurrencies(): string[] {
  return supportedValues('currency') ?? FALLBACK_CURRENCIES
}

export { supportedValues }
