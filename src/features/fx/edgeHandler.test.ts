import { describe, expect, it, vi } from 'vitest'
import { handleFxRates } from './edgeHandler'
import type { FxHandlerDeps, StoredRate } from './edgeHandler'

/**
 * The pure handler policy against Frankfurter v2: cache-first (0 external calls),
 * one call on a miss, a blend coverage fallback, lossless save, cooldown, a
 * provider outage never overwriting a valid rate, missing_rate without an
 * invented fallback, and no PII in the outbound request.
 */

const v2 = (quote: string, rate: string, date = '2026-07-24') =>
  `{"date":"${date}","base":"EUR","quote":"${quote}","rate":${rate}}`

function makeDeps(over: Partial<FxHandlerDeps> = {}) {
  const rates = new Map<string, StoredRate>()
  const sync = new Map<string, { lastAttemptMs: number; lastStatus: 'ok' | 'missing' | 'error' }>()
  const key = (b: string, q: string, s: string, d: string) => `${b}:${q}:${s}:${d}`

  const fetchProvider = vi.fn(async (_url: string) => ({ ok: true, status: 200, text: v2('USD', '1.1392') }))

  const deps: FxHandlerDeps = {
    today: () => '2026-07-24',
    nowMs: () => 1_000_000_000,
    getCachedRate: async (b, q, s, d) => rates.get(key(b, q, s, d)) ?? null,
    getBackfillRate: async (b, q, s, from, min) => {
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
    consumeProviderQuota: vi.fn(async () => ({ allowed: true, remaining: 59, retryAfterSeconds: 0 })),
    config: { baseUrl: 'https://api.frankfurter.dev/v2', cooldownSeconds: 3600 },
    ...over,
  }
  // Return the spy actually on `deps` (an override wins over the default), so
  // call-count assertions inspect the function the handler really invokes.
  return { deps, rates, sync, fetchProvider: deps.fetchProvider as typeof fetchProvider }
}

describe('handleFxRates (Frankfurter v2)', () => {
  it('rejects invalid input, identity and future dates', async () => {
    const { deps } = makeDeps()
    expect((await handleFxRates({ base: 'US', quote: 'RON', date: '2026-07-24' }, deps)).status).toBe('invalid')
    expect((await handleFxRates({ base: 'USD', quote: 'USD', date: '2026-07-24' }, deps)).status).toBe('invalid')
    expect((await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-25' }, deps)).status).toBe('invalid') // future
  })

  it('fetches once on a miss, saves the exact rate, and hits the v2 /rate path with no PII', async () => {
    const { deps, fetchProvider } = makeDeps()
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
    expect(r.status).toBe('ok')
    if (r.status !== 'ok') return
    expect(r.externalCalls).toBe(1)
    expect(r.rate.rate).toBe('1.1392') // lossless
    expect(r.rate.source).toBe('ECB')
    expect(r.isReference).toBe(true)
    const url = fetchProvider.mock.calls[0]![0]
    expect(url).toContain('/v2/rate/EUR/USD')
    expect(url).not.toContain('/v1')
    for (const f of ['user', 'household', 'amount', 'merchant', 'transaction', 'receipt']) expect(url.toLowerCase()).not.toContain(f)
  })

  it('resolves USD → MDL and MDL → EUR through NBM (lossless)', async () => {
    const { deps, fetchProvider } = makeDeps({
      fetchProvider: vi.fn(async (url: string) => {
        expect(url).toContain('providers=NBM')
        return url.includes('/rate/USD/MDL')
          ? { ok: true, status: 200, text: '{"date":"2026-07-24","base":"USD","quote":"MDL","rate":17.5824}' }
          : { ok: true, status: 200, text: '{"date":"2026-07-24","base":"MDL","quote":"EUR","rate":0.04986}' }
      }),
    })
    const fwd = await handleFxRates({ base: 'USD', quote: 'MDL', date: '2026-07-24', source: 'NBM' }, deps)
    expect(fwd.status).toBe('ok')
    if (fwd.status === 'ok') {
      expect(fwd.rate.rate).toBe('17.5824')
      expect(fwd.rate.source).toBe('NBM')
      expect(fwd.rate.rateKind).toBe('official_reference')
    }
    const inv = await handleFxRates({ base: 'MDL', quote: 'EUR', date: '2026-07-24', source: 'NBM' }, deps)
    expect(inv.status).toBe('ok')
    if (inv.status === 'ok') expect(inv.rate.rate).toBe('0.04986')
    expect(fetchProvider).toHaveBeenCalledTimes(2)
  })

  it('auto-selects NBM for an MD resident on an MDL pair', async () => {
    const { deps, fetchProvider } = makeDeps({
      fetchProvider: vi.fn(async () => ({ ok: true, status: 200, text: '{"date":"2026-07-24","base":"USD","quote":"MDL","rate":17.5824}' })),
    })
    const r = await handleFxRates({ base: 'USD', quote: 'MDL', date: '2026-07-24', residency: 'MD' }, deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') expect(r.rate.source).toBe('NBM')
    expect(fetchProvider.mock.calls[0]![0]).toContain('providers=NBM')
  })

  it('falls back to the blend when the preferred provider does not cover the pair, reporting the real source', async () => {
    const { deps, fetchProvider, rates } = makeDeps({
      fetchProvider: vi.fn(async (url: string) =>
        url.includes('providers=ECB')
          ? { ok: false, status: 404, text: '{"status":404,"message":"not found"}' }
          : { ok: true, status: 200, text: '{"date":"2026-07-24","base":"USD","quote":"SAR","rate":3.75}' },
      ),
    })
    const r = await handleFxRates({ base: 'USD', quote: 'SAR', date: '2026-07-24', source: 'ECB' }, deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') {
      expect(r.rate.source).toBe('FRANKFURTER_BLEND') // the real source, not ECB
      expect(r.rate.rate).toBe('3.75')
      expect(r.externalCalls).toBe(2) // preferred + blend fallback
    }
    expect(fetchProvider).toHaveBeenCalledTimes(2)
    // The blend rate is cached under FRANKFURTER_BLEND for reuse.
    expect([...rates.values()].some((x) => x.source === 'FRANKFURTER_BLEND')).toBe(true)
  })

  it('reuses a cached blend rate for an ECB-gap pair without any external call', async () => {
    const { deps, fetchProvider } = makeDeps()
    await deps.saveRate({ base: 'USD', quote: 'SAR', source: 'FRANKFURTER_BLEND', rateKind: 'blended_reference', rate: '3.75', rateDate: '2026-07-24', effectiveDate: '2026-07-24', isStale: false, providerKey: 'frankfurter:FRANKFURTER_BLEND' })
    const r = await handleFxRates({ base: 'USD', quote: 'SAR', date: '2026-07-24', source: 'ECB' }, deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') {
      expect(r.rate.source).toBe('FRANKFURTER_BLEND')
      expect(r.externalCalls).toBe(0)
    }
    expect(fetchProvider).not.toHaveBeenCalled()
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
      fetchProvider: vi.fn(async () => ({ ok: true, status: 200, text: '{"date":"2026-07-24","base":"EUR","quote":"USD","rate":1.14}' })),
      today: () => '2026-07-27',
    })
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-27', source: 'ECB' }, deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') {
      expect(r.effectiveDate).toBe('2026-07-24')
      expect(r.staleDays).toBe(3)
    }
  })

  it('never returns a future effective rate', async () => {
    const { deps } = makeDeps({
      fetchProvider: vi.fn(async () => ({ ok: true, status: 200, text: '{"date":"2027-01-01","base":"EUR","quote":"USD","rate":1.2}' })),
    })
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
    expect(r.status).toBe('missing_rate')
  })

  it('on provider outage falls back to a cached previous rate (not overwriting it)', async () => {
    const { deps, rates } = makeDeps()
    await deps.saveRate({ base: 'EUR', quote: 'USD', source: 'ECB', rateKind: 'official_reference', rate: '1.10', rateDate: '2026-07-22', effectiveDate: '2026-07-22', isStale: false, providerKey: 'frankfurter:ECB' })
    const outage = makeDeps({ fetchProvider: vi.fn(async () => ({ ok: false, status: 503, text: '' })) })
    outage.deps.getCachedRate = deps.getCachedRate
    outage.deps.getBackfillRate = deps.getBackfillRate
    outage.deps.saveRate = deps.saveRate
    const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, outage.deps)
    expect(r.status).toBe('ok')
    if (r.status === 'ok') {
      expect(r.rate.rate).toBe('1.10')
      expect(r.warnings).toContain('previous_rate_used')
    }
    expect(rates.size).toBe(1) // outage did not create/overwrite a rate
    expect(outage.fetchProvider).toHaveBeenCalledTimes(1) // outage stops the loop (no blend call)
  })

  it('returns missing_rate when neither provider covers the pair and there is no cache', async () => {
    const { deps } = makeDeps({ fetchProvider: vi.fn(async () => ({ ok: false, status: 404, text: '{"status":404,"message":"not found"}' })) })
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

  // Security Gate 5S.7c.1 — per-user provider-call quota (real Postgres atomicity
  // is covered by pgTAP; these tests only prove the pure handler's call ordering
  // and its response to each quota outcome).
  describe('provider-call quota (5S.7c.1)', () => {
    it('a cache hit consumes zero quota', async () => {
      const { deps } = makeDeps()
      await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps) // populate
      const consumeProviderQuota = vi.fn(async () => ({ allowed: true, remaining: 59, retryAfterSeconds: 0 }))
      const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, { ...deps, consumeProviderQuota })
      expect(r.status).toBe('ok')
      expect(consumeProviderQuota).not.toHaveBeenCalled()
    })

    it('a real provider fetch consumes exactly one quota unit', async () => {
      const consumeProviderQuota = vi.fn(async () => ({ allowed: true, remaining: 59, retryAfterSeconds: 0 }))
      const { deps, fetchProvider } = makeDeps({ consumeProviderQuota })
      const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
      expect(r.status).toBe('ok')
      expect(fetchProvider).toHaveBeenCalledTimes(1)
      expect(consumeProviderQuota).toHaveBeenCalledTimes(1)
    })

    it('a failed provider call still consumes its quota unit (never refunded)', async () => {
      const consumeProviderQuota = vi.fn(async () => ({ allowed: true, remaining: 59, retryAfterSeconds: 0 }))
      const { deps } = makeDeps({
        consumeProviderQuota,
        fetchProvider: vi.fn(async () => ({ ok: false, status: 503, text: '' })),
      })
      const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
      expect(r.status).toBe('missing_rate')
      expect(consumeProviderQuota).toHaveBeenCalledTimes(1) // consumed despite the outage
    })

    it('an exhausted quota rejects with rate_limited and never calls the provider', async () => {
      const consumeProviderQuota = vi.fn(async () => ({ allowed: false, remaining: 0, retryAfterSeconds: 1234 }))
      const { deps, fetchProvider } = makeDeps({ consumeProviderQuota })
      const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
      expect(r.status).toBe('rate_limited')
      if (r.status === 'rate_limited') expect(r.retryAfterSeconds).toBe(1234) // surfaced for the caller's Retry-After header
      expect(fetchProvider).not.toHaveBeenCalled()
      expect(consumeProviderQuota).toHaveBeenCalledTimes(1) // stops at the first attempt, never tries the blend fallback
    })

    it('a failed quota check fails closed (quota_unavailable) and never calls the provider', async () => {
      const consumeProviderQuota = vi.fn(async () => null)
      const { deps, fetchProvider } = makeDeps({ consumeProviderQuota })
      const r = await handleFxRates({ base: 'EUR', quote: 'USD', date: '2026-07-24', source: 'ECB' }, deps)
      expect(r.status).toBe('quota_unavailable')
      expect(fetchProvider).not.toHaveBeenCalled()
    })

    it('a cooldown-skipped attempt also consumes zero quota', async () => {
      const consumeProviderQuota = vi.fn(async () => ({ allowed: true, remaining: 59, retryAfterSeconds: 0 }))
      const { deps, fetchProvider, sync } = makeDeps({ consumeProviderQuota })
      sync.set('EUR:MDL:FRANKFURTER_BLEND', { lastAttemptMs: 1_000_000_000 - 60_000, lastStatus: 'missing' })
      const r = await handleFxRates({ base: 'EUR', quote: 'MDL', date: '2026-07-24', source: 'FRANKFURTER_BLEND' }, deps)
      expect(r.status).toBe('missing_rate')
      expect(fetchProvider).not.toHaveBeenCalled()
      expect(consumeProviderQuota).not.toHaveBeenCalled()
    })
  })
})
