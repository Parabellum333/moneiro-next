import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 6B.2 — structural guard against checkout-create/index.ts and
 * portal-link/index.ts silently re-diverging from their own shared,
 * unit-tested handlers (same rationale as 5S.7c.1b's edgeFunctionParity.test.
 * ts for fx-rates). These Deno entrypoints are excluded from tsc/eslint (see
 * eslint.config.js) so this is the only automated check that ever reads
 * their raw source text.
 */

const CHECKOUT_INDEX_PATH = resolve(process.cwd(), 'supabase/functions/checkout-create/index.ts')
const checkoutSource = readFileSync(CHECKOUT_INDEX_PATH, 'utf8')
const PORTAL_INDEX_PATH = resolve(process.cwd(), 'supabase/functions/portal-link/index.ts')
const portalSource = readFileSync(PORTAL_INDEX_PATH, 'utf8')
const CONFIG_TOML_PATH = resolve(process.cwd(), 'supabase/config.toml')
const configToml = readFileSync(CONFIG_TOML_PATH, 'utf8')

describe('checkout-create imports and calls the shared handler (6B.2)', () => {
  it('imports handleCheckoutCreate from the shared, unit-tested module', () => {
    expect(checkoutSource).toMatch(/import\s*\{[^}]*\bhandleCheckoutCreate\b[^}]*\}\s*from\s*['"][^'"]*\/features\/billing\/checkoutHandler\.ts['"]/)
  })

  it('actually calls handleCheckoutCreate(...)', () => {
    expect(checkoutSource).toMatch(/\bhandleCheckoutCreate\(/)
  })

  it('never reads a client-supplied variant, store, price, redirect url, or plan', () => {
    expect(checkoutSource).not.toMatch(/body\.(variant|store|price|redirect|plan)/i)
  })
})

describe('checkout-create API base is hardcoded with zero override (6B.2)', () => {
  it('defines the official Lemon Squeezy API base as a literal constant', () => {
    expect(checkoutSource).toMatch(/OFFICIAL_API_BASE\s*=\s*['"]https:\/\/api\.lemonsqueezy\.com\/v1['"]/)
  })

  it('never reads an env var to override the API base (no LEMON_SQUEEZY_API_BASE_URL anywhere)', () => {
    expect(checkoutSource).not.toMatch(/LEMON_SQUEEZY_API_BASE_URL/)
    expect(checkoutSource).not.toMatch(/Deno\.env\.get\(['"]LEMON_SQUEEZY_API_BASE/)
  })

  it('apiBase is always OFFICIAL_API_BASE, not read from any env var', () => {
    expect(checkoutSource).toMatch(/apiBase:\s*OFFICIAL_API_BASE/)
  })
})

describe('portal-link imports and calls the shared handler (6B.2)', () => {
  it('imports handlePortalLink from the shared, unit-tested module', () => {
    expect(portalSource).toMatch(/import\s*\{[^}]*\bhandlePortalLink\b[^}]*\}\s*from\s*['"][^'"]*\/features\/billing\/portalHandler\.ts['"]/)
  })

  it('actually calls handlePortalLink(...)', () => {
    expect(portalSource).toMatch(/\bhandlePortalLink\(/)
  })

  it('the request body is only ever parsed for householdId — no subscription/customer id or url is ever read from it', () => {
    expect(portalSource).not.toMatch(/body\.(subscription|customer|url)/i)
  })

  it('never logs the portal url returned by handlePortalLink (only a generic error on the catch-all path)', () => {
    expect(portalSource).not.toMatch(/console\.(log|info|debug)\(/)
    const errorCalls = portalSource.match(/console\.error\([^)]*\)/g) ?? []
    for (const call of errorCalls) expect(call).not.toMatch(/result\.url|\.url\b/)
  })
})

describe('portal-link API base is hardcoded with zero override (6B.2)', () => {
  it('defines the official Lemon Squeezy API base as a literal constant', () => {
    expect(portalSource).toMatch(/OFFICIAL_API_BASE\s*=\s*['"]https:\/\/api\.lemonsqueezy\.com\/v1['"]/)
  })

  it('never reads an env var to override the API base', () => {
    expect(portalSource).not.toMatch(/LEMON_SQUEEZY_API_BASE_URL/)
  })

  it('applies a request timeout to the provider GET call', () => {
    expect(portalSource).toMatch(/AbortController/)
    expect(portalSource).toMatch(/PROVIDER_TIMEOUT_MS/)
  })
})

describe('checkout-create / portal-link CORS never uses a wildcard origin (6B.2)', () => {
  for (const [name, source] of [['checkout-create', checkoutSource], ['portal-link', portalSource]] as const) {
    it(`${name}: Access-Control-Allow-Origin is only ever the caller's own already-allowlisted origin, never '*'`, () => {
      expect(source).not.toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/)
      expect(source).toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*originHeader/)
    })

    it(`${name}: the allowlist is read from MONEIRO_ALLOWED_ORIGINS, never hardcoded or open`, () => {
      expect(source).toMatch(/Deno\.env\.get\(['"]MONEIRO_ALLOWED_ORIGINS['"]\)/)
    })

    it(`${name}: OPTIONS is handled explicitly (a real preflight response, not a fallthrough)`, () => {
      expect(source).toMatch(/req\.method\s*===\s*['"]OPTIONS['"]/)
    })
  }
})

describe('checkout-create / portal-link stay verify_jwt=true — the Supabase-managed default (6B.2)', () => {
  it('config.toml never disables JWT verification for checkout-create', () => {
    expect(configToml).not.toMatch(/\[functions\.checkout-create\]/)
  })

  it('config.toml never disables JWT verification for portal-link', () => {
    expect(configToml).not.toMatch(/\[functions\.portal-link\]/)
  })

  it('the only verify_jwt=false sections remain the two already justified in 5S.7c.1d/6B.1', () => {
    const sections = (configToml.match(/^\[functions\.([^\]]+)\]/gm) ?? []).map((s) => s.replace(/^\[functions\.|\]$/g, ''))
    expect(sections.sort()).toEqual(['fxmockprovider-localtest', 'lemon-squeezy-webhook'].sort())
  })
})
