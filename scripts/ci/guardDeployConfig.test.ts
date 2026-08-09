import { describe, expect, it } from 'vitest'
import { conditionalChecks, isLocalhostLike, isPlaceholderLike, runAllChecks, validateRequired, validateUrl } from './guardDeployConfig.mjs'

/**
 * Etapa 12A.1 — every value in this file is synthetic and clearly fake
 * (never a real Cloudflare/Supabase/Sentry credential). This tests the
 * pure validation logic only — main()'s real process.env read is
 * deliberately not exercised here (see guardDeployConfig.mjs's own doc
 * comment).
 */

describe('isLocalhostLike', () => {
  it('flags localhost/loopback-shaped values', () => {
    expect(isLocalhostLike('http://localhost:5173')).toBe(true)
    expect(isLocalhostLike('http://127.0.0.1:4173')).toBe(true)
    expect(isLocalhostLike('http://0.0.0.0:8080')).toBe(true)
  })
  it('does not flag a real-shaped production host', () => {
    expect(isLocalhostLike('https://synthetic-project-id.supabase.co')).toBe(false)
  })
})

describe('isPlaceholderLike', () => {
  it('flags common unfilled-placeholder shapes', () => {
    expect(isPlaceholderLike('changeme')).toBe(true)
    expect(isPlaceholderLike('your-account-id')).toBe(true)
    expect(isPlaceholderLike('<fill-me-in>')).toBe(true)
    expect(isPlaceholderLike('xxxxxxxx')).toBe(true)
    expect(isPlaceholderLike('TODO')).toBe(true)
  })
  it('does not flag a real-shaped synthetic value', () => {
    expect(isPlaceholderLike('a1b2c3d4e5f6-synthetic-not-real-id')).toBe(false)
  })
})

describe('validateRequired', () => {
  it('fails closed on empty/missing', () => {
    expect(validateRequired('X', '').ok).toBe(false)
    expect(validateRequired('X', '   ').ok).toBe(false)
  })
  it('fails on localhost and placeholder values', () => {
    expect(validateRequired('X', 'http://localhost:3000').ok).toBe(false)
    expect(validateRequired('X', 'changeme').ok).toBe(false)
  })
  it('passes a plausible synthetic value', () => {
    expect(validateRequired('X', 'synthetic-not-real-value-1234567890').ok).toBe(true)
  })
})

describe('validateUrl', () => {
  it('requires https', () => {
    expect(validateUrl('X', 'http://synthetic-project.supabase.co').ok).toBe(false)
  })
  it('rejects malformed URLs', () => {
    expect(validateUrl('X', 'not a url').ok).toBe(false)
  })
  it('rejects a localhost URL even if syntactically valid https', () => {
    expect(validateUrl('X', 'https://localhost:5173').ok).toBe(false)
  })
  it('accepts a well-formed https URL', () => {
    expect(validateUrl('X', 'https://synthetic-project-id.supabase.co').ok).toBe(true)
  })
})

describe('conditionalChecks', () => {
  it('requires VITE_TURNSTILE_SITE_KEY only when VITE_CAPTCHA_ENABLED is true', () => {
    expect(conditionalChecks({ VITE_CAPTCHA_ENABLED: 'false' })).toEqual([])
    const withCaptcha = conditionalChecks({ VITE_CAPTCHA_ENABLED: 'true', VITE_TURNSTILE_SITE_KEY: '' })
    expect(withCaptcha).toHaveLength(1)
    expect(withCaptcha[0]!.name).toBe('VITE_TURNSTILE_SITE_KEY')
    expect(withCaptcha[0]!.ok).toBe(false)
  })
  it('requires VITE_SENTRY_DSN only when VITE_SENTRY_ENABLED is true', () => {
    expect(conditionalChecks({ VITE_SENTRY_ENABLED: 'false' })).toEqual([])
    const withSentry = conditionalChecks({ VITE_SENTRY_ENABLED: 'true', VITE_SENTRY_DSN: 'https://synthetic-key@o1.ingest.sentry.io/1' })
    expect(withSentry).toHaveLength(1)
    expect(withSentry[0]!.ok).toBe(true)
  })
})

describe('runAllChecks', () => {
  it('fails when required values are missing, regardless of optional ones', () => {
    const results = runAllChecks({})
    expect(results.some((r) => !r.ok)).toBe(true)
  })
  it('passes when every required synthetic value is present and plausible', () => {
    const env = {
      CLOUDFLARE_API_TOKEN: 'synthetic-token-not-real-abcdef1234567890',
      CLOUDFLARE_ACCOUNT_ID: 'synthetic-account-id-not-real-0987654321',
      CLOUDFLARE_PAGES_PROJECT_NAME: 'moneiro-web-synthetic',
      VITE_SUPABASE_URL: 'https://synthetic-project-id.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_not_real_1234567890',
    }
    const results = runAllChecks(env)
    expect(results.every((r) => r.ok)).toBe(true)
  })
})
