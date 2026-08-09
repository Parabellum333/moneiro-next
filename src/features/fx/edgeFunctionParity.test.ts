import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const CONFIG_TOML_PATH = resolve(process.cwd(), 'supabase/config.toml')
const configToml = readFileSync(CONFIG_TOML_PATH, 'utf8')
const MOCK_INDEX_PATH = resolve(process.cwd(), 'supabase/functions/fxmockprovider-localtest/index.ts')
const mockSource = readFileSync(MOCK_INDEX_PATH, 'utf8')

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

describe('fx-rates CORS never uses a wildcard origin (Etapa 11A, § 5 P1-7)', () => {
  // fx-rates is called directly from the browser (src/features/fx/fxService.ts
  // via supabase-js functions.invoke()), same as checkout-create/portal-link —
  // same allowlist convention, same structural guarantees (6B.2's own
  // checkoutEdgeFunctionParity.test.ts is the precedent for this describe).
  it("Access-Control-Allow-Origin is only ever the caller's own already-allowlisted origin, never '*'", () => {
    expect(source).not.toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/)
    expect(source).toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*originHeader/)
  })

  it('the allowlist is read from MONEIRO_ALLOWED_ORIGINS, never hardcoded or open', () => {
    expect(source).toMatch(/Deno\.env\.get\(['"]MONEIRO_ALLOWED_ORIGINS['"]\)/)
  })

  it('OPTIONS is handled explicitly (a real preflight response, not a fallthrough)', () => {
    expect(source).toMatch(/req\.method\s*===\s*['"]OPTIONS['"]/)
  })
})

describe('verify_jwt=false is scoped exclusively to known, justified server-to-server functions (5S.7c.1d / 6B.1)', () => {
  // fxmockprovider-localtest never carries a real client JWT (5S.7c.1d — a
  // local-test-only sibling function, called only by fx-rates itself).
  // lemon-squeezy-webhook never carries one either (6B.1 — Lemon Squeezy is
  // a server-to-server caller with no Supabase session; its own X-Signature
  // HMAC is the entire authentication boundary — see webhookHandler.ts).
  // Any OTHER [functions.*] section is unexpected and must fail this test.
  const KNOWN_VERIFY_JWT_FALSE_SECTIONS = ['fxmockprovider-localtest', 'lemon-squeezy-webhook']

  it('only the known, justified functions ever appear as a [functions.*] section in config.toml', () => {
    const sections = (configToml.match(/^\[functions\.([^\]]+)\]/gm) ?? []).map((s) => s.replace(/^\[functions\.|\]$/g, ''))
    expect(sections.sort()).toEqual([...KNOWN_VERIFY_JWT_FALSE_SECTIONS].sort())
  })

  it('config.toml never disables JWT verification for fx-rates', () => {
    expect(configToml).not.toMatch(/\[functions\.fx-rates\]/)
  })

  it('every verify_jwt=false in config.toml sits under a known, justified section — never a bare/global override', () => {
    const globalOverride = configToml.match(/^\s*verify_jwt\s*=\s*false\s*$/gm) ?? []
    // Exactly one occurrence per known section — never more, never a stray
    // one outside any [functions.*] block.
    expect(globalOverride.length).toBe(KNOWN_VERIFY_JWT_FALSE_SECTIONS.length)
  })
})

describe('fxmockprovider-localtest fails closed (5S.7c.1d)', () => {
  it('requires FX_LOCAL_TEST_MODE === "1" before anything else', () => {
    expect(mockSource).toMatch(/Deno\.env\.get\(['"]FX_LOCAL_TEST_MODE['"]\)\s*!==\s*['"]1['"]/)
  })

  it('requires a server-side FX_LOCAL_MOCK_TOKEN with no hardcoded fallback value', () => {
    // The read must be a bare env lookup — never `?? 'something'` or a
    // string-literal default standing in when the env var is unset.
    const read = mockSource.match(/const\s+serverToken\s*=\s*Deno\.env\.get\(['"]FX_LOCAL_MOCK_TOKEN['"]\)\s*(?:\r?\n|;)/)
    expect(read, 'FX_LOCAL_MOCK_TOKEN read not found, or has a fallback appended on the same statement').not.toBeNull()
  })

  it('enforces a real minimum length on the server-side token, not just truthiness', () => {
    expect(mockSource).toMatch(/serverToken\.length\s*<\s*MIN_TOKEN_LENGTH/)
    const minLen = mockSource.match(/MIN_TOKEN_LENGTH\s*=\s*(\d+)/)
    expect(minLen, 'MIN_TOKEN_LENGTH constant not found').not.toBeNull()
    expect(Number(minLen![1])).toBeGreaterThanOrEqual(16)
  })

  it('reads the request token only from the dedicated header — never a query string, URL segment, or body field', () => {
    expect(mockSource).toMatch(/req\.headers\.get\(TOKEN_HEADER\)/)
    expect(mockSource).not.toMatch(/searchParams\.get\(['"](token|key|auth)['"]\)/i)
    expect(mockSource).not.toMatch(/req\.json\(\)|req\.text\(\)/) // never reads a body at all
  })

  it('never logs anything (no console.* call anywhere in the file, so the token can never leak into a log)', () => {
    expect(mockSource).not.toMatch(/console\./)
  })

  it('the 404 response never reveals that this is a mock or an FX provider', () => {
    const notFoundFn = mockSource.match(/function notFound\(\)[\s\S]*?\n\}/)
    expect(notFoundFn, 'notFound() not found').not.toBeNull()
    expect(notFoundFn![0].toLowerCase()).not.toMatch(/mock|frankfurter|token|fx-rates/)
  })
})

describe('fx-rates only ever sends the mock token under the already-verified local-override condition (5S.7c.1d)', () => {
  it('the header assignment is gated on isLocalMockProvider AND a present token — never unconditional', () => {
    expect(source).toMatch(/if\s*\(\s*isLocalMockProvider\s*&&\s*localMockToken\s*\)\s*headers\[TOKEN_HEADER\]\s*=\s*localMockToken/)
  })

  it('isLocalMockProvider is derived from resolveProviderBaseUrl()’s own result — not a second FX_LOCAL_TEST_MODE/loopback check', () => {
    const decl = source.match(/const\s+isLocalMockProvider\s*=\s*[^\n]+/)
    expect(decl, 'isLocalMockProvider declaration not found').not.toBeNull()
    expect(decl![0]).toMatch(/providerBase\s*!==\s*OFFICIAL_PROVIDER_BASE_URL/)
    expect(decl![0]).not.toMatch(/FX_LOCAL_TEST_MODE|localhost|127\.0\.0\.1/)
  })

  it('never reads a client-supplied token, mock flag, or provider override from the request body', () => {
    expect(source).not.toMatch(/body\.(token|mockToken|localMockToken|fxLocalMockToken)\b/i)
  })

  it('FX_LOCAL_MOCK_TOKEN is read only from this function’s own environment', () => {
    expect(source).toMatch(/Deno\.env\.get\(['"]FX_LOCAL_MOCK_TOKEN['"]\)/)
  })
})
