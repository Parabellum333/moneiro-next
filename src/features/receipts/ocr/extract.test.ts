import { describe, expect, it } from 'vitest'
import { extractReceipt, linesFromText } from './extract'
import type { ExtractContext } from './extract'

const ctxRo: ExtractContext = {
  selectedLanguage: 'ro',
  effectiveLanguages: ['ron', 'eng'],
  direction: 'ltr',
  decimalHint: ',',
  profileCurrency: 'RON',
}
const ctxEn: ExtractContext = {
  selectedLanguage: 'en',
  effectiveLanguages: ['eng'],
  direction: 'ltr',
  decimalHint: '.',
}

function run(text: string, ctx: ExtractContext) {
  return extractReceipt(text, linesFromText(text, 0.9), ctx)
}

describe('extractReceipt — totals, subtotal, VAT', () => {
  const RECEIPT = [
    'KAUFLAND',
    'Data 24/07/2026 12:30',
    'Paine        3,50',
    'Lapte        5,00',
    'Subtotal     8,50',
    'TVA 19%      1,62',
    'TOTAL       10,12 RON',
    'Card',
  ].join('\n')

  it('picks the labelled total, subtotal and tax (not the largest number)', () => {
    const r = run(RECEIPT, ctxRo)
    expect(r.total?.value.amount).toBe('10.12')
    expect(r.total?.source).toBe('printed')
    expect(r.subtotal?.value.amount).toBe('8.50')
    expect(r.taxes[0]?.value.amount).toBe('1.62')
  })

  it('extracts merchant, date, currency and payment method', () => {
    const r = run(RECEIPT, ctxRo)
    expect(r.merchant?.value).toBe('KAUFLAND')
    expect(r.date?.value.iso).toBe('2026-07-24')
    expect(r.date?.value.time).toBe('12:30')
    expect(r.currency?.value).toBe('RON')
    expect(r.paymentMethod?.value).toBe('CARD')
  })

  it('extracts item lines with descriptions and totals', () => {
    const r = run(RECEIPT, ctxRo)
    const descs = r.items.map((i) => i.description.value)
    expect(descs).toContain('Paine')
    expect(descs).toContain('Lapte')
    expect(r.items.find((i) => i.description.value === 'Paine')?.total?.amount).toBe('3.50')
    // Concept lines (subtotal/tva/total) are NOT items.
    expect(descs).not.toContain('Subtotal')
    expect(descs.some((d) => d.toUpperCase().includes('TOTAL'))).toBe(false)
  })
})

describe('extractReceipt — ambiguity warnings', () => {
  it('flags an ambiguous date and an ambiguous currency symbol', () => {
    const r = run(['SHOP', '03/04/2026', 'TOTAL $12.50'].join('\n'), ctxEn)
    expect(r.date?.value.ambiguous).toBe(true)
    expect(r.warnings.some((w) => w.code === 'ambiguous_date')).toBe(true)
    expect(r.currency?.warning).toBe('ambiguous_currency')
    expect(r.currency?.alternatives?.length).toBeGreaterThan(0)
    expect(r.total?.value.amount).toBe('12.50')
  })

  it('offers the base currency only as a profile suggestion when none is printed', () => {
    const r = run(['SHOP', 'TOTAL 12,00'].join('\n'), ctxRo)
    expect(r.currency?.source).toBe('profile_suggestion')
    expect(r.currency?.value).toBe('RON')
  })
})

describe('extractReceipt — exclusions', () => {
  it('never reads phone, card or fiscal numbers as amounts', () => {
    const r = run(
      ['STORE SRL', 'Tel: 0721 234 567', 'CUI RO12345678', 'Card **** 1234', 'TOTAL 9.99'].join('\n'),
      ctxEn,
    )
    expect(r.total?.value.amount).toBe('9.99')
    const allAmounts = r.items.map((i) => i.total?.amount)
    expect(allAmounts).not.toContain('1234')
    expect(allAmounts).not.toContain('12345678')
    expect(allAmounts).not.toContain('234')
  })
})

describe('extractReceipt — items present vs absent', () => {
  it('handles a receipt with no item lines', () => {
    const r = run(['CAFE', 'TOTAL 5.00'].join('\n'), ctxEn)
    expect(r.items).toHaveLength(0)
    expect(r.total?.value.amount).toBe('5.00')
  })

  it('parses a quantity prefix on an item', () => {
    const r = run(['SHOP', '2 x Espresso 7.00', 'TOTAL 7.00'].join('\n'), ctxEn)
    const item = r.items.find((i) => i.description.value.includes('Espresso'))
    expect(item?.quantity?.value).toBe('2')
    expect(item?.total?.amount).toBe('7.00')
  })
})

describe('extractReceipt — CJK and RTL', () => {
  it('extracts a CJK total and ambiguous ¥ currency', () => {
    const r = run(['ローソン', '合計 ¥1200'].join('\n'), {
      ...ctxEn,
      selectedLanguage: 'ja',
      effectiveLanguages: ['jpn'],
    })
    expect(r.total?.value.amount).toBe('1200')
    expect(r.currency?.warning).toBe('ambiguous_currency')
    expect(r.currency?.alternatives).toContain('CNY')
  })

  it('carries the RTL direction and extracts an Arabic total', () => {
    const r = run(['سوبر ماركت', 'المجموع ٤٥,٠٠'].join('\n'), {
      selectedLanguage: 'ar',
      effectiveLanguages: ['ara'],
      direction: 'rtl',
      decimalHint: ',',
    })
    expect(r.direction).toBe('rtl')
    expect(r.total?.value.amount).toBe('45.00')
  })
})
