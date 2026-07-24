import { describe, expect, it, vi } from 'vitest'
import { handleFxRates } from './edgeHandler'
import type { FxHandlerDeps, StoredRate } from './edgeHandler'

/**
 * The pure handler policy: cache-first (0 external calls), one call on a miss,
 * lossless save, cooldown, provider outage never overwrites a valid rate,
 * missing_rate without an invented fallback, and no PII in the outbound request.
 */

function makeDeps(over: Partial<FxHandlerDeps> = {}) {
  const rates = new Map<string, StoredRate>()
  const sync = new Map<string, { lastAttemptMs: number; lastStatus: 'ok' | 'missing' | 'error' }>()
  const key = (b: string, q: string, s: string, d: string) => `${b}:${q}:${s}:${d}`

  const fetchProvider = vi.fn(async (_url: string) => ({ ok: true, status: 200, text: '{"base":"EUR","date":"2026-07-24","rates":{"USD":1.1392}}' }))

  const deps: FxHandlerDeps = {
    today: () => '2026-07-24',
    nowMs: () => 1_000_000_000,
    getCachedRate: async (b, q, s, d) => rates.get(key(b, q, s, d)) ?? null,
    getBackfillRate: async (b, q, s, from, min) => {
      // most recent stored rate for the pair/source with effective date in [min, from]
      const found = [...rates.values()]
        .filter((r) => r.base === b && r.quote === q && r.source === s && r.rateDate <= from && r.rateDate >= min)
        .sort((a, z) => (a.rateDate < z.rateDate ? 1 : -1))
      return found[0] ?? null
    },
    saveRate: async (row) => {
      const k = key(row.base, row.quote, row.source, row.rateDate)
      const existing = rates.get(k)
      if (existing) return existing // idempotent: on conflict do nothing
      const saved: StoredRate = { id: `fx-${rates.size + 1}`, ...row }
      rates.set(k, saved)
      return saved
    },
    fetchProvider,
    getSyncState: async (b, q, s) => sync.get(`${b}:${q}:${s}`) ?? null,
    recordSync: async (b, q, s, status) => {
      sync.set(`${b}:${q}:${s}`, { lastAttemptMs: 1_000_000_000, lastStatus: status })
    },
    config: { baseUrl: 'https://api.frankfurter.dev/v1', cooldownSeconds: 3600 },
    ...over,
  }
  return { deps, rates, sync, fetchProvider }
}

describe('handleFxRates', () => {
  it('rejects invalid input, identity and future dates', async () => {
    const { deps } = makeDeps()
    expect((await handleFxRates({ base: 'US', quote: 'RON', date: '2026-07-24' }, deps)).status).toBe('invalid')
    expect((await handleFxRates({ base: 'USD', quote: 'USD', date: '2026-07-24' }, deps)).status).toBe('invalid')
    expect((await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-25' }, deps)).status).toBe('invalid') // future
  })

  it('fetches once on a miss, saves the exact rate, and returns a reference result', async () => {
    const { deps, fetchProvider } = makeDeps()
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
    expect(r.status).toBe('ok')
    if (r.status !== 'ok') return
    expect(r.externalCalls).toBe(1)
    expect(r.rate.rate).toBe('1.1392') // lossless
    expect(r.rate.source).toBe('ECB')
    expect(r.isReference).toBe(true)
    // The outbound URL never carries personal/financial data.
    const url = fetchProvider.mock.calls[0]![0]
    for (const f of ['user', 'household', 'amount', 'merchant', 'transaction', 'receipt']) expect(url.toLowerCase()).not.toContain(f)
  })

  it('serves a cache hit with zero external calls', async () => {
    const { deps, fetchProvider } = makeDeps()
    await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps) // populate
    fetchProvider.mockClear()
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') expect(r.externalCalls).toBe(0)
    expect(fetchProvider).not.toHaveBeenCalled()
  })

  it('is idempotent — the same pair/date/source never duplicates', async () => {
    const { deps, rates } = makeDeps()
    await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
    await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
    expect(rates.size).toBe(1)
  })

  it('reports the real effective date and stale days for a weekend backfill', async () => {
    const { deps } = makeDeps({
      fetchProvider: vi.fn(async () => ({ ok: true, status: 200, text: '{"date":"2026-07-24","rates":{"USD":1.14}}' })),
      today: () => '2026-07-27',
    })
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-27', source: 'ECB' }, deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') {
      expect(r.effectiveDate).toBe('2026-07-24')
      expect(r.staleDays).toBe(3)
    }
  })

  it('on provider outage falls back to a cached previous rate (not overwriting it)', async () => {
    const { deps, rates } = makeDeps()
    // Seed a prior-day rate.
    await deps.saveRate({ base: 'EUR', quote: 'USD', source: 'ECB', rateKind: 'official_reference', rate: '1.10', rateDate: '2026-07-22', effectiveDate: '2026-07-22', isStale: false, providerKey: 'frankfurter:ECB' })
    const outage = makeDeps({ fetchProvider: vi.fn(async () => ({ ok: false, status: 503, text: '' })) })
    // reuse the same store
    outage.deps.getCachedRate = deps.getCachedRate
    outage.deps.getBackfillRate = deps.getBackfillRate
    outage.deps.saveRate = deps.saveRate
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, outage.deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') {
      expect(r.rate.rate).toBe('1.10')
      expect(r.warnings).toContain('previous_rate_used')
    }
    expect(rates.size).toBe(1) // outage did not create a new/overwritten rate
  })

  it('returns missing_rate when the provider does not cover the pair and there is no cache', async () => {
    const { deps } = makeDeps({ fetchProvider: vi.fn(async () => ({ ok: true, status: 200, text: '{"date":"2026-07-24","rates":{}}' })) })
    const r = await handleFxRates({ base: 'EUR', quote: 'MDL', date: '2026-07-24', source: 'FRANKFURTER_BLEND' }, deps)
    expect(r.status).toBe('missing_rate')
  })

  it('respects a cooldown after a failed attempt (no repeated provider hit)', async () => {
    const { deps, fetchProvider, sync } = makeDeps()
    sync.set('EUR:MDL:FRANKFURTER_BLEND', { lastAttemptMs: 1_000_000_000 - 60_000, lastStatus: 'missing' }) // 60s ago, cooldown 3600s
    const r = await handleFxRates({ base: 'EUR', quote: 'MDL', date: '2026-07-24', source: 'FRANKFURTER_BLEND' }, deps)
    expect(fetchProvider).not.toHaveBeenCalled()
    expect(r.status).toBe('missing_rate')
    if (r.status === 'missing_rate') expect(r.externalCalls).toBe(0)
  })
})
