import i18next from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import appI18n from './index'

/**
 * Etapa 5A.1b core + 5A.1c financial — proves i18next pluralization works for the
 * languages Moneiro ships (EN one/other, RO one/few/other) at the required counts,
 * for a generic noun AND a financial-context noun (months, used in forecasts /
 * payoff / amortization). Uses a throwaway instance with test-only resources so no
 * new app translations are added — number-bearing financial texts adopt this exact
 * mechanism (never manual concatenation) as they gain plural forms.
 */
const inst = i18next.createInstance()

beforeAll(async () => {
  await inst.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: {
      en: {
        t: {
          items_one: '{{count}} item',
          items_other: '{{count}} items',
          months_one: '{{count}} month',
          months_other: '{{count}} months',
        },
      },
      ro: {
        t: {
          items_one: '{{count}} produs',
          items_few: '{{count}} produse',
          items_other: '{{count}} de produse',
          months_one: '{{count}} lună',
          months_few: '{{count}} luni',
          months_other: '{{count}} de luni',
        },
      },
    },
    interpolation: { escapeValue: false },
  })
})

// The global i18next type augmentation types every t()/getFixedT against the APP
// resources; this throwaway instance uses its own 't' namespace, so access it
// through a loose view.
type PluralT = (key: string, opts: { count: number }) => string
const loose = inst as unknown as { getFixedT: (lng: string, ns: string) => PluralT }
const COUNTS = [0, 1, 2, 20, 21, 101]

describe('pluralization', () => {
  it('English uses one/other', () => {
    const t = loose.getFixedT('en', 't')
    expect(t('items', { count: 1 })).toBe('1 item')
    for (const n of COUNTS.filter((n) => n !== 1)) expect(t('items', { count: n })).toBe(`${n} items`)
  })

  it('Romanian uses one/few/other per CLDR (0,1,2,20,21,101)', () => {
    const t = loose.getFixedT('ro', 't')
    expect(t('items', { count: 1 })).toBe('1 produs') // one
    expect(t('items', { count: 0 })).toBe('0 produse') // few
    expect(t('items', { count: 2 })).toBe('2 produse') // few
    expect(t('items', { count: 20 })).toBe('20 de produse') // other
    expect(t('items', { count: 21 })).toBe('21 de produse') // other
    expect(t('items', { count: 101 })).toBe('101 produse') // few (n%100=1 ∈ 1..19)
  })

  it('financial noun (months) pluralizes correctly EN + RO at 0,1,2,20,21,101', () => {
    const en = loose.getFixedT('en', 't')
    expect(en('months', { count: 1 })).toBe('1 month')
    for (const n of COUNTS.filter((n) => n !== 1)) expect(en('months', { count: n })).toBe(`${n} months`)

    const ro = loose.getFixedT('ro', 't')
    expect(ro('months', { count: 1 })).toBe('1 lună') // one
    expect(ro('months', { count: 0 })).toBe('0 luni') // few
    expect(ro('months', { count: 2 })).toBe('2 luni') // few
    expect(ro('months', { count: 20 })).toBe('20 de luni') // other
    expect(ro('months', { count: 21 })).toBe('21 de luni') // other
    expect(ro('months', { count: 101 })).toBe('101 luni') // few (n%100=1 ∈ 1..19)
  })
})

/**
 * The real count-bearing keys moved in 5A.1d (single-form `{{count}}` interpolation
 * — values unchanged by the migration). This proves each interpolates the count in
 * BOTH locales at every required count, with no raw `ns:key` leak. Their namespaces
 * are preloaded by the shared test setup.
 */
const COUNT_KEYS = [
  'reconciliation:preview.willImport',
  'reconciliation:preview.moreRows',
  'reconciliation:commit.imported',
  'reconciliation:reconcile.unresolvedCount',
  'reconciliation:sync.found',
  'receipts:review.possibleDuplicate',
] as const

describe('moved count-bearing keys interpolate in RO + EN', () => {
  for (const lng of ['en', 'ro'] as const) {
    it(`${lng.toUpperCase()}: every count key renders the count at 0,1,2,20,21,101`, async () => {
      const t = appI18n.getFixedT(lng, null) as unknown as (k: string, o?: { count: number }) => string
      for (const key of COUNT_KEYS) {
        for (const count of COUNTS) {
          const out = t(key, { count })
          expect(out).toContain(String(count))
          expect(out, `${key} @ ${count} (${lng})`).not.toMatch(/\b\w+:[a-zA-Z]/) // no raw ns:key
        }
      }
    })
  }
})
