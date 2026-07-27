import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  RECOVERY_SESSION_TTL_MS,
  clearRecoverySession,
  hasValidRecoverySession,
  markRecoverySession,
} from './recoverySession'

const STORAGE_KEY = 'moneiro.auth.recovery'

beforeEach(() => {
  window.sessionStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-07-27T12:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
  window.sessionStorage.clear()
})

describe('recoverySession — marker lifecycle', () => {
  it('a freshly marked session is valid for its own user id', () => {
    markRecoverySession('user-1')
    expect(hasValidRecoverySession('user-1')).toBe(true)
  })

  it('stores only a user id and an expiry timestamp — no token, password, or link', () => {
    markRecoverySession('user-1')
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw ?? '{}')
    expect(Object.keys(parsed).sort()).toEqual(['expiresAt', 'userId'])
    expect(parsed.userId).toBe('user-1')
    expect(typeof parsed.expiresAt).toBe('number')
  })

  it('is missing/invalid when nothing was ever marked', () => {
    expect(hasValidRecoverySession('user-1')).toBe(false)
    expect(hasValidRecoverySession(null)).toBe(false)
    expect(hasValidRecoverySession(undefined)).toBe(false)
  })

  it('a marker cannot be reused for a different user (required test 5)', () => {
    markRecoverySession('user-1')
    expect(hasValidRecoverySession('user-2')).toBe(false)
    // The marker itself is untouched by a mismatched check — it is still
    // valid for the user it actually belongs to.
    expect(hasValidRecoverySession('user-1')).toBe(true)
  })

  it('expires after RECOVERY_SESSION_TTL_MS (required test 6)', () => {
    markRecoverySession('user-1')
    expect(hasValidRecoverySession('user-1')).toBe(true)

    vi.advanceTimersByTime(RECOVERY_SESSION_TTL_MS - 1)
    expect(hasValidRecoverySession('user-1')).toBe(true)

    vi.advanceTimersByTime(1)
    expect(hasValidRecoverySession('user-1')).toBe(false)
  })

  it('clearRecoverySession removes the marker outright', () => {
    markRecoverySession('user-1')
    clearRecoverySession()
    expect(hasValidRecoverySession('user-1')).toBe(false)
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('malformed sessionStorage content is treated as no marker, not a crash', () => {
    window.sessionStorage.setItem(STORAGE_KEY, 'not-json')
    expect(hasValidRecoverySession('user-1')).toBe(false)

    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ userId: 'user-1' }))
    expect(hasValidRecoverySession('user-1')).toBe(false)
  })

  it('uses sessionStorage — required test 10 (never persists to localStorage)', () => {
    // Functional proof (not a method spy — jsdom's Storage instances are
    // Proxy-backed, which makes spying `setItem`/`getItem` directly on either
    // the instance or `Storage.prototype` unreliable in this environment):
    // the marker is readable straight out of `window.sessionStorage`, and
    // gone from it after clearing.
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    markRecoverySession('user-1')
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeTruthy()
    clearRecoverySession()
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('the module source never references localStorage at all (static, environment-independent proof)', () => {
    // Complements the sessionStorage spy above with a check that holds even in
    // a test environment where `window.localStorage` itself may be unavailable
    // (confirmed to be the case in this project's Vitest/jsdom setup) — the
    // same static-scan technique src/app/noReactRouterRsc.test.ts already uses
    // for a different guarantee.
    const source = readFileSync(
      resolve(process.cwd(), 'src/features/auth/recoverySession.ts'),
      'utf8',
    )
    expect(source).not.toMatch(/\blocalStorage\b/)
  })
})
