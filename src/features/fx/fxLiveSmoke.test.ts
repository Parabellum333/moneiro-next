import { describe, expect, it } from 'vitest'
import { buildProviderUrl, parseFrankfurterRate } from './provider'
import type { FxProviderSource } from './types'

/**
 * LIVE upstream smoke test (hotfix 3C.6a). Hits the PUBLIC Frankfurter v2 API
 * directly — no JWT, no Edge Function, no Supabase — to prove the v2 endpoints
 * and the lossless parser work end-to-end against the real provider. Gated by
 * FX_LIVE_SMOKE so the normal offline suite never touches the network:
 *   FX_LIVE_SMOKE=1 npx vitest run src/features/fx/fxLiveSmoke.test.ts
 */

const RUN = !!process.env.FX_LIVE_SMOKE
const config = { baseUrl: 'https://api.frankfurter.dev/v2' }
const POS_DECIMAL = /^\d+(\.\d+)?$/
const today = () => new Date().toISOString().slice(0, 10)

async function liveRate(base: string, quote: string, source: FxProviderSource) {
  const url = buildProviderUrl(base, quote, today(), source, config)
  expect(url).toContain('/v2/rate/')
  expect(url).not.toContain('/v1')
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  expect(res.ok).toBe(true)
  return parseFrankfurterRate(await res.text(), quote)
}

describe.runIf(RUN)('fx upstream smoke — live Frankfurter v2 (no JWT)', () => {
  it('USD → MDL via NBM returns a positive lossless rate', async () => {
    const parsed = await liveRate('USD', 'MDL', 'NBM')
    expect(parsed).not.toBeNull()
    expect(parsed!.rate).toMatch(POS_DECIMAL)
    expect(parsed!.effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  }, 20000)

  it('EUR → USD via ECB returns a positive lossless rate', async () => {
    const parsed = await liveRate('EUR', 'USD', 'ECB')
    expect(parsed).not.toBeNull()
    expect(parsed!.rate).toMatch(POS_DECIMAL)
  }, 20000)

  it('USD → SAR via the blend (no providers filter) returns a positive lossless rate', async () => {
    const parsed = await liveRate('USD', 'SAR', 'FRANKFURTER_BLEND')
    expect(parsed).not.toBeNull()
    expect(parsed!.rate).toMatch(POS_DECIMAL)
  }, 20000)
})
