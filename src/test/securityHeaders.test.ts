import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 7B — static/contractual checks for `public/_headers` (Cloudflare
 * Pages response-headers format). No network access, no env values: this
 * only ever reads the file from disk. See docs/security.md for the full
 * origin inventory this CSP is built from.
 */

const HEADERS_PATH = resolve(process.cwd(), 'public/_headers')
const headersFile = readFileSync(HEADERS_PATH, 'utf8')

function headerValue(name: string): string {
  const re = new RegExp(`^\\s*${name}:\\s*(.+)$`, 'm')
  const match = re.exec(headersFile)
  if (!match) throw new Error(`Header "${name}" not found in public/_headers`)
  return (match[1] ?? '').trim()
}

function cspDirective(csp: string, directive: string): string[] {
  const re = new RegExp(`(?:^|;)\\s*${directive}\\s+([^;]*)`)
  const match = re.exec(csp)
  return match ? (match[1] ?? '').trim().split(/\s+/) : []
}

describe('public/_headers — path coverage', () => {
  it('applies to every route (SPA pages and static assets) via a single "/*" block', () => {
    expect(headersFile).toMatch(/^\/\*\s*$/m)
  })

  it('vite.config.ts does not override the default publicDir/outDir, so public/ copies verbatim into dist/', () => {
    const viteConfig = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8')
    expect(viteConfig).not.toMatch(/publicDir\s*:/)
    expect(viteConfig).not.toMatch(/outDir\s*:/)
  })
})

describe('public/_headers — Content-Security-Policy', () => {
  const csp = headerValue('Content-Security-Policy')

  it('sets a restrictive default-src', () => {
    expect(cspDirective(csp, 'default-src')).toEqual(["'self'"])
  })

  it('locks down object-src, base-uri, and frame-ancestors', () => {
    expect(cspDirective(csp, 'object-src')).toEqual(["'none'"])
    expect(cspDirective(csp, 'base-uri')).toEqual(["'self'"])
    expect(cspDirective(csp, 'frame-ancestors')).toEqual(["'none'"])
    expect(cspDirective(csp, 'form-action')).toEqual(["'self'"])
  })

  it('never allows script-src unsafe-inline or unsafe-eval anywhere in the policy', () => {
    expect(csp).not.toMatch(/unsafe-eval/)
    const scriptSrc = cspDirective(csp, 'script-src')
    expect(scriptSrc).not.toContain("'unsafe-inline'")
  })

  it('the only unsafe-inline exception is style-src, and it is documented as such', () => {
    const styleSrc = cspDirective(csp, 'style-src')
    expect(styleSrc).toContain("'unsafe-inline'")
    // Confirm no other directive smuggles unsafe-inline in.
    const directivesWithUnsafeInline = csp
      .split(';')
      .map((d) => d.trim())
      .filter((d) => d.includes('unsafe-inline'))
    expect(directivesWithUnsafeInline).toHaveLength(1)
    expect(directivesWithUnsafeInline[0]).toMatch(/^style-src\b/)
  })

  it('never contains a bare global wildcard source ("*") on any directive', () => {
    const directives = csp.split(';').map((d) => d.trim()).filter(Boolean)
    for (const directive of directives) {
      const tokens = directive.split(/\s+/).slice(1)
      expect(tokens, `directive "${directive}" must not use a bare "*" source`).not.toContain('*')
    }
  })

  it('allows exactly the vendor origins the app actually calls, and nothing else, in connect-src', () => {
    const connectSrc = cspDirective(csp, 'connect-src')
    expect(connectSrc).toEqual(
      expect.arrayContaining([
        "'self'",
        'https://*.supabase.co',
        'https://api.pwnedpasswords.com',
        'https://challenges.cloudflare.com',
        'https://cdn.jsdelivr.net',
        'https://tessdata.projectnaptha.com',
      ]),
    )
    expect(connectSrc).toHaveLength(6)
  })

  it('does not allow-list Lemon Squeezy — checkout/portal are full-page navigations, never embedded', () => {
    expect(csp.toLowerCase()).not.toMatch(/lemonsqueezy|lemon-squeezy|lmsqueezy/)
  })

  it('allows the Cloudflare Turnstile script and its verification iframe (active remote CAPTCHA, 5S.3c)', () => {
    expect(cspDirective(csp, 'script-src')).toContain('https://challenges.cloudflare.com')
    expect(cspDirective(csp, 'frame-src')).toEqual(['https://challenges.cloudflare.com'])
  })

  it('allows same-origin workers plus the Tesseract.js CDN worker script (receipts OCR, flag-gated)', () => {
    const workerSrc = cspDirective(csp, 'worker-src')
    expect(workerSrc).toEqual(expect.arrayContaining(["'self'", 'https://cdn.jsdelivr.net']))
  })

  it('allows same-origin plus blob: images (receipt preview via URL.createObjectURL), nothing else', () => {
    expect(cspDirective(csp, 'img-src')).toEqual(["'self'", 'blob:'])
  })
})

describe('public/_headers — other response headers', () => {
  it('sets X-Content-Type-Options: nosniff', () => {
    expect(headerValue('X-Content-Type-Options')).toBe('nosniff')
  })

  it('sets a Referrer-Policy', () => {
    expect(headerValue('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
  })

  it('sets a restrictive Permissions-Policy denying unused device features', () => {
    const value = headerValue('Permissions-Policy')
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
      expect(value).toMatch(new RegExp(`${feature}=\\(\\)`))
    }
  })

  it('sets Strict-Transport-Security for HTTPS production', () => {
    const value = headerValue('Strict-Transport-Security')
    expect(value).toMatch(/max-age=\d+/)
    expect(value).toMatch(/includeSubDomains/)
  })

  it('sets X-Frame-Options as a defense-in-depth fallback alongside frame-ancestors', () => {
    expect(headerValue('X-Frame-Options')).toBe('DENY')
  })
})

describe('public/_headers — no secrets or environment-specific values', () => {
  it('contains no Supabase project ref, service key, or other secret-shaped token', () => {
    expect(headersFile).not.toMatch(/service_role/i)
    expect(headersFile).not.toMatch(/sb_secret/i)
    expect(headersFile).not.toMatch(/[a-z0-9]{20,}\.supabase\.co/i)
  })

  it('contains no localhost/dev-only origin', () => {
    expect(headersFile).not.toMatch(/localhost|127\.0\.0\.1/)
  })
})
