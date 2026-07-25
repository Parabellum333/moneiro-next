import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import i18n from './index'
import { LocaleProvider } from './LocaleProvider'
import { PSEUDO_LTR, PSEUDO_RTL } from './pseudo'
import { isolateValue, stripIsolates } from './bidi'
import { formatCurrency, formatDate, formatNumber, formatPercent } from './format'
import { formatMoney } from '@/features/finance/money'

/**
 * Etapa 5A.2 — direction is owned in one place (LocaleProvider → <html lang/dir>)
 * and financial values stay readable left-to-right inside an RTL page.
 */
async function withLanguage(tag: string) {
  await i18n.changeLanguage(tag)
  render(
    <LocaleProvider>
      <span>x</span>
    </LocaleProvider>,
  )
}

describe('document language and direction', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('sets lang + ltr for the real languages', async () => {
    await withLanguage('ro')
    expect(document.documentElement.lang).toBe('ro')
    expect(document.documentElement.dir).toBe('ltr')

    await withLanguage('en')
    expect(document.documentElement.lang).toBe('en')
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('switches to rtl for pseudo-RTL and back to ltr afterwards', async () => {
    await withLanguage(PSEUDO_RTL)
    expect(document.documentElement.lang).toBe(PSEUDO_RTL)
    expect(document.documentElement.dir).toBe('rtl')

    // Returning to a real language must restore left-to-right.
    await withLanguage('ro')
    expect(document.documentElement.lang).toBe('ro')
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('keeps pseudo-LTR left-to-right (expansion only, no direction change)', async () => {
    await withLanguage(PSEUDO_LTR)
    expect(document.documentElement.lang).toBe(PSEUDO_LTR)
    expect(document.documentElement.dir).toBe('ltr')
  })
})

describe('financial values inside an RTL page', () => {
  it('leaves LTR output byte-for-byte unchanged', () => {
    for (const lng of ['ro', 'en', PSEUDO_LTR]) {
      expect(isolateValue('-1.234,56 RON', lng)).toBe('-1.234,56 RON')
    }
    expect(formatMoney('1234.5', 'RON', 'ro')).toBe(
      new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'RON' }).format(1234.5),
    )
  })

  it('isolates amounts, rates, percentages and dates in an RTL language', () => {
    const money = formatMoney('-1234.5', 'USD', PSEUDO_RTL)
    expect(money.startsWith('⁨')).toBe(true)
    expect(money.endsWith('⁩')).toBe(true)
    // The value itself is untouched — only the isolate marks are added.
    expect(stripIsolates(money)).toBe(formatMoney('-1234.5', 'USD', 'en'))

    for (const out of [
      formatNumber(1234.5, PSEUDO_RTL),
      formatCurrency(1234.5, PSEUDO_RTL, 'EUR'),
      formatPercent(0.25, PSEUDO_RTL),
      formatDate(new Date('2026-07-25T00:00:00Z'), PSEUDO_RTL),
    ]) {
      expect(out.startsWith('⁨') && out.endsWith('⁩'), out).toBe(true)
    }
  })

  it('keeps the minus sign, separators and currency code intact', () => {
    const raw = stripIsolates(formatMoney('-1234.56', 'USD', PSEUDO_RTL))
    expect(raw).toContain('-')
    expect(raw).toContain('1,234.56')
    expect(raw).toContain('$')
    // Pseudo-locales format through en-US, so amounts stay deterministic.
    expect(raw).toBe(formatMoney('-1234.56', 'USD', 'en'))
  })
})
