import { describe, expect, it } from 'vitest'
import { ro } from './locales/ro'
import { en } from './locales/en'
import commonEn from './locales/en/common'
import commonRo from './locales/ro/common'
import navigationEn from './locales/en/navigation'
import navigationRo from './locales/ro/navigation'
import authEn from './locales/en/auth'
import authRo from './locales/ro/auth'
import onboardingEn from './locales/en/onboarding'
import onboardingRo from './locales/ro/onboarding'
import settingsEn from './locales/en/settings'
import settingsRo from './locales/ro/settings'
import errorsEn from './locales/en/errors'
import errorsRo from './locales/ro/errors'
import accessibilityEn from './locales/en/accessibility'
import accessibilityRo from './locales/ro/accessibility'
import moneyEn from './locales/en/money'
import moneyRo from './locales/ro/money'
import planningEn from './locales/en/planning'
import planningRo from './locales/ro/planning'
import debtsEn from './locales/en/debts'
import debtsRo from './locales/ro/debts'
import savingsEn from './locales/en/savings'
import savingsRo from './locales/ro/savings'

/** Recursively collects dotted key paths from a nested dictionary object. */
function keyPaths(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object') return [prefix]
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    keyPaths(v, prefix ? `${prefix}.${k}` : k),
  )
}
function values(obj: unknown): string[] {
  if (obj === null || typeof obj !== 'object') return [String(obj)]
  return Object.values(obj as Record<string, unknown>).flatMap(values)
}

const NAMESPACES: Record<string, [unknown, unknown]> = {
  common: [commonEn, commonRo],
  navigation: [navigationEn, navigationRo],
  auth: [authEn, authRo],
  onboarding: [onboardingEn, onboardingRo],
  settings: [settingsEn, settingsRo],
  errors: [errorsEn, errorsRo],
  accessibility: [accessibilityEn, accessibilityRo],
  // Financial namespaces (Etapa 5A.1c) — split from the legacy monolith by domain.
  money: [moneyEn, moneyRo],
  planning: [planningEn, planningRo],
  debts: [debtsEn, debtsRo],
  savings: [savingsEn, savingsRo],
}

describe('i18n namespaces (5A.1b core + 5A.1c financial) — parity per namespace', () => {
  for (const [ns, [nsEn, nsRo]] of Object.entries(NAMESPACES)) {
    it(`${ns}: EN and RO have exactly the same keys, all non-empty`, () => {
      const enKeys = keyPaths(nsEn).sort()
      const roKeys = keyPaths(nsRo).sort()
      expect(roKeys, `${ns} key mismatch`).toEqual(enKeys) // no missing, no extra
      expect(new Set(enKeys).size).toBe(enKeys.length) // no duplicates
      for (const v of values(nsEn)) expect(v.length).toBeGreaterThan(0)
      for (const v of values(nsRo)) expect(v.length).toBeGreaterThan(0)
    })
  }

  it('EN and RO differ (real translations, not copies) for sample keys', () => {
    expect(authEn.signIn.title).not.toBe(authRo.signIn.title)
    expect(commonEn.save).not.toBe(commonRo.save)
    expect(moneyEn.today.title).not.toBe(moneyRo.today.title)
    expect(debtsEn.debt.title).not.toBe(debtsRo.debt.title)
    expect(savingsEn.goal.title).not.toBe(savingsRo.goal.title)
  })
})

describe('legacy `translation` namespace — controlled allowlist', () => {
  // Roots that MAY still live in the legacy monolith (deferred to 5A.1d).
  const ALLOWED_LEGACY_ROOTS = new Set([
    'app', 'language', 'config', 'placeholders', 'help', 'reconciliation', 'receipts', 'dev',
  ])
  // Roots migrated to physical namespaces (5A.1b core + 5A.1c financial) —
  // MUST NOT reappear in the legacy dictionary.
  const MIGRATED_ROOTS = [
    // 5A.1b
    'common', 'nav', 'auth', 'onboarding', 'settings', 'errors', 'a11y', 'accessibility', 'navigation',
    // 5A.1c
    'household', 'today', 'categories', 'finance', 'fx', 'plans', 'planning',
  ]

  it('legacy still mirrors EN/RO for the deferred modules', () => {
    expect(keyPaths(en).sort()).toEqual(keyPaths(ro).sort())
  })

  it('no migrated root remains in the legacy dictionary', () => {
    for (const root of MIGRATED_ROOTS) {
      expect(root in en, `migrated root '${root}' still in legacy EN`).toBe(false)
      expect(root in ro, `migrated root '${root}' still in legacy RO`).toBe(false)
    }
  })

  it('only approved roots remain in legacy (no unapproved new root)', () => {
    for (const root of Object.keys(ro)) {
      expect(ALLOWED_LEGACY_ROOTS.has(root), `unapproved legacy root '${root}'`).toBe(true)
    }
    // and the allowlist is exactly the 8 remaining roots
    expect(Object.keys(ro).sort()).toEqual([...ALLOWED_LEGACY_ROOTS].sort())
  })
})
