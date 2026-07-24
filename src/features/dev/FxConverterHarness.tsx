import { FxConverter } from '@/features/fx/components/FxConverter'
import type { FxRateProvider } from '@/features/fx/fxService'

/**
 * DEV / e2e ONLY harness (never in production builds). It renders the real
 * FxConverter with a DETERMINISTIC provider so Playwright can exercise the UI
 * (result, rate/inverse, source, missing state, responsive) without a live edge
 * function or auth.
 */
const fakeProvider: FxRateProvider = {
  async lookup(input) {
    if (input.base === 'EUR' && input.quote === 'USD') {
      return {
        status: 'ok',
        rate: '1.1392',
        base: 'EUR',
        quote: 'USD',
        source: 'ECB',
        rateKind: 'official_reference',
        requestedDate: input.date,
        effectiveDate: input.date,
        staleDays: 0,
        isReference: true,
        fxRateId: 'fx-test',
        provider: 'frankfurter:ECB',
        warnings: [],
      }
    }
    return { status: 'missing_rate', base: input.base, quote: input.quote, source: 'FRANKFURTER_BLEND', requestedDate: input.date }
  },
}

export function FxConverterHarness() {
  return (
    <div style={{ padding: 16, fontFamily: 'system-ui', maxWidth: 720, overflowWrap: 'anywhere' }}>
      <h1>FX converter harness</h1>
      <FxConverter provider={fakeProvider} today="2026-07-24" />
    </div>
  )
}
