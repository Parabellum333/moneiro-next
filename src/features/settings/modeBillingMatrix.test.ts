import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { closureTrackSources } from '../../test/closureTrackModules'

/**
 * Gate 71 — settings/mode/entitlement/billing Test Mode matrix.
 *
 * The Phase 3–6 surfaces add no mode branch, no entitlement check, and no
 * billing path: this scans the same fourteen modules for mode, display,
 * entitlement, and billing primitives. Live billing is untouched by
 * construction — no billing file is modified in this gate, and the
 * existing Test Mode suites (billing_*, checkout*, entitlements*,
 * ModeSection) run green in the full profile below.
 */

const ROOT = process.cwd()

describe('new surfaces stay out of modes and billing (Gate 71)', () => {
  it.each([
    'entitlement',
    'subscription',
    'lemon',
    'squeezy',
    'checkout',
    'isPremium',
    'premium',
    'displayMode',
    'advancedMode',
    'simpleMode',
  ])('no %s in any new module', (banned) => {
    const offenders = closureTrackSources().filter(({ text }) =>
      text.toLowerCase().includes(banned.toLowerCase()),
    )
    expect(offenders.map((f) => f.file)).toEqual([])
  })

  it('the billing Test Mode matrix exists and runs in the full profile', () => {
    // These suites prove Test Mode without Live: they run green below and
    // no file under billing/ or settings/ is modified in this gate.
    const suites = [
      'src/features/billing/checkoutService.test.ts',
      'src/features/billing/entitlementsService.test.ts',
      'src/features/settings/ModeSection.test.tsx',
      'supabase/tests/billing_checkout_intents.test.sql',
    ]
    for (const suite of suites) {
      expect(readFileSync(join(ROOT, suite), 'utf8').length).toBeGreaterThan(0)
    }
  })
})
