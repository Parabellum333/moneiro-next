import { describe, expect, it, vi } from 'vitest'
import { convertWithProvider } from './fxService'
import type { FxEdgeResponse, FxRateProvider } from './fxService'

function provider(res: FxEdgeResponse | (() => never)): FxRateProvider {
  return {
    lookup: vi.fn(async () => {
      if (typeof res === 'function') return res()
      return res
    }),
  }
}

const okRes: FxEdgeResponse = {
  status: 'ok',
  rate: '1.1392',
  base: 'EUR',
  quote: 'USD',
  source: 'ECB',
  rateKind: 'official_reference',
  requestedDate: '2026-07-24',
  effectiveDate: '2026-07-24',
  staleDays: 0,
  isReference: true,
  fxRateId: 'fx-1',
  provider: 'frankfurter:ECB',
  warnings: [],
}

describe('convertWithProvider', () => {
  it('short-circuits identity without calling the provider', async () => {
    const p = provider(okRes)
    const out = await convertWithProvider(p, { amount: '50', base: 'USD', quote: 'USD', date: '2026-07-24' })
    expect(out.status).toBe('ok')
    if (out.status === 'ok') {
      expect(out.conversion.origin).toBe('IDENTITY')
      expect(out.conversion.rate).toBe('1')
    }
    expect(p.lookup).not.toHaveBeenCalled()
  })

  it('builds a provenanced conversion from a provider rate', async () => {
    const out = await convertWithProvider(provider(okRes), { amount: '100', base: 'EUR', quote: 'USD', date: '2026-07-24' })
    expect(out.status).toBe('ok')
    if (out.status === 'ok') {
      expect(out.conversion.converted).toBe('113.92')
      expect(out.conversion.inverseRate).toBe('0.8778089888')
      expect(out.conversion.origin).toBe('ECB')
      expect(out.conversion.isReference).toBe(true)
      expect(out.conversion.provenance.fxRateId).toBe('fx-1')
    }
  })

  it('reports missing, offline and invalid explicitly (never an invented rate)', async () => {
    const missing = await convertWithProvider(provider({ status: 'missing_rate', base: 'EUR', quote: 'MDL', source: 'FRANKFURTER_BLEND', requestedDate: '2026-07-24' }), { amount: '10', base: 'EUR', quote: 'MDL', date: '2026-07-24' })
    expect(missing.status).toBe('missing')

    const offline = await convertWithProvider(provider(() => { throw new Error('network') }), { amount: '10', base: 'EUR', quote: 'USD', date: '2026-07-24' })
    expect(offline.status).toBe('offline')

    const invalid = await convertWithProvider(provider({ status: 'invalid', code: 'future_date' }), { amount: '10', base: 'EUR', quote: 'USD', date: '2026-07-24' })
    expect(invalid.status).toBe('invalid')
  })
})
