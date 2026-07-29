import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Security Gate 5S.7c.1b — structural guard against the fx-rates Edge
 * Function silently re-diverging from the shared, unit-tested handler. A
 * prior audit (5S.7c.1a) found `supabase/functions/fx-rates/index.ts` and
 * `src/features/fx/edgeHandler.ts` as two hand-kept-in-sync copies of the
 * same policy, with nothing to catch a future edit to one and not the other.
 * This test reads the real Deno entrypoint's source text (it is excluded
 * from tsc/eslint — see eslint.config.js — so this is the only automated
 * check that ever looks at it) and proves it imports and calls the shared
 * handler, and never re-implements the provider loop or the quota decision
 * locally.
 */

const INDEX_PATH = resolve(process.cwd(), 'supabase/functions/fx-rates/index.ts')
const source = readFileSync(INDEX_PATH, 'utf8')

describe('fx-rates Edge Function imports and calls the shared handler (5S.7c.1b)', () => {
  it('imports handleFxRates from the shared, unit-tested module', () => {
    expect(source).toMatch(/import\s*\{[^}]*\bhandleFxRates\b[^}]*\}\s*from\s*['"][^'"]*\/features\/fx\/edgeHandler\.ts['"]/)
  })

  it('actually calls handleFxRates(...) — not just importing it unused', () => {
    expect(source).toMatch(/\bhandleFxRates\(/)
  })

  it('does not re-implement source selection, date math or the Frankfurter URL/parser locally', () => {
    // These names only exist in src/features/fx/{sources,dates,provider}.ts —
    // their presence here would mean a second, divergeable copy exists again.
    for (const name of ['chooseSource', 'ecbCovers', 'nbmCovers', 'buildProviderUrl', 'parseFrankfurterRate', 'isValidIsoDate', 'isFutureDate', 'dayNumber']) {
      expect(source, `found local re-implementation of "${name}"`).not.toMatch(new RegExp(`\\bfunction\\s+${name}\\b|\\bconst\\s+${name}\\s*=`))
    }
  })

  it('does not contain a second provider-attempts loop', () => {
    expect(source, 'found a local `for (const src of` provider loop — this belongs only in handleFxRates').not.toMatch(/for\s*\(\s*const\s+src\s+of/)
  })

  it('does not make the quota allow/deny decision locally — only handleFxRates may branch on `.allowed`', () => {
    // The deps wiring maps { allowed, remaining, retryAfterSeconds } out of the
    // RPC row (a plain object literal) but must never itself branch on it.
    expect(source, 'found `.allowed` used in a local if-condition — that decision must live only in handleFxRates').not.toMatch(/if\s*\([^)]*\.allowed\b/)
  })

  it('never reads a client-supplied user id, quota limit or window duration', () => {
    expect(source).not.toMatch(/body\.(user_?id|p_limit|p_window_seconds|limit|window)\b/i)
  })

  it('the quota RPC is always called with only p_user_id — never a client-controlled limit or window', () => {
    const call = source.match(/admin\.rpc\(\s*['"]consume_fx_provider_quota['"]\s*,\s*\{([^}]*)\}/)
    expect(call, 'consume_fx_provider_quota RPC call not found').not.toBeNull()
    expect(call![1]).toMatch(/p_user_id\s*:\s*user\.id/)
    expect(call![1]).not.toMatch(/p_limit|p_window_seconds/)
  })
})

describe('fx-rates provider URL override guard (5S.7c.1b)', () => {
  it('defaults to the official Frankfurter URL', () => {
    expect(source).toMatch(/OFFICIAL_PROVIDER_BASE_URL\s*=\s*['"]https:\/\/api\.frankfurter\.dev\/v2['"]/)
  })

  it('only honors FX_PROVIDER_BASE_URL when FX_LOCAL_TEST_MODE=1 is also explicitly set', () => {
    expect(source).toMatch(/FX_LOCAL_TEST_MODE['"]\)\s*!==\s*['"]1['"]/)
  })

  it('only accepts a loopback hostname for the override — never a remote URL', () => {
    expect(source).toMatch(/host\s*===\s*['"]localhost['"]\s*\|\|\s*host\s*===\s*['"]127\.0\.0\.1['"]\s*\|\|\s*host\s*===\s*['"]::1['"]/)
  })

  it('falls back to the official URL for a malformed or rejected override', () => {
    // Every branch of resolveProviderBaseUrl() that doesn't return `override`
    // must return OFFICIAL_PROVIDER_BASE_URL — never fall through silently.
    const fn = source.match(/function resolveProviderBaseUrl\(\)[\s\S]*?\n\}/)
    expect(fn, 'resolveProviderBaseUrl() not found').not.toBeNull()
    const returns = fn![0].match(/return\s+\w+/g) ?? []
    expect(returns.filter((r) => r === 'return OFFICIAL_PROVIDER_BASE_URL').length).toBeGreaterThanOrEqual(2)
  })
})

describe('fx-rates has no debug/test-only HTTP surface (5S.7c.1b)', () => {
  it('never branches on an X-Debug-* header — the local test suite warms up via a real request instead', () => {
    expect(source).not.toMatch(/X-Debug-/)
  })
})
