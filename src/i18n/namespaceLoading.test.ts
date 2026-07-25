import { createInstance } from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import { lazyBackend } from './lazyBackend'
import { resources, CORE_NAMESPACES, LAZY_NAMESPACES } from './index'

/**
 * Etapa 5A.1b core + 5A.1c financial. Builds its OWN i18n instance (the shared
 * test setup preloads everything for component tests) wired exactly like the app:
 * core namespaces bundled, the rest behind the lazy backend. Proves the financial
 * namespaces (money/planning/debts/savings) are NOT preloaded and resolve only
 * after an on-demand load — so sign-in and the shell never pull them until used.
 */
const i18n = createInstance()

// Only the core namespaces are bundled — the rest arrive through the lazy backend.
// (The shared `resources` object is mutated in place when other suites preload, so
// we pick the core namespaces explicitly rather than passing it whole.)
const pick = (lng: 'en' | 'ro') =>
  Object.fromEntries(CORE_NAMESPACES.map((ns) => [ns, resources[lng][ns as keyof (typeof resources)[typeof lng]]]))
const coreResources = { en: pick('en'), ro: pick('ro') }

beforeAll(async () => {
  await i18n.use(lazyBackend).init({
    resources: coreResources,
    lng: 'en',
    fallbackLng: 'en',
    ns: [...CORE_NAMESPACES],
    defaultNS: [...CORE_NAMESPACES],
    partialBundledLanguages: true,
    interpolation: { escapeValue: false },
    returnNull: false,
  })
})

describe('namespace loading', () => {
  it('has the financial namespaces configured lazy (not core)', () => {
    for (const ns of ['money', 'planning', 'debts', 'savings']) {
      expect(LAZY_NAMESPACES).toContain(ns)
      expect(CORE_NAMESPACES).not.toContain(ns)
    }
  })

  it('resolves core namespaces immediately (no lazy load, no raw keys)', () => {
    expect(i18n.hasResourceBundle('en', 'common')).toBe(true)
    expect(i18n.t('common:save')).toBe('Save')
    expect(i18n.t('navigation:today')).toBe('Today')
    expect(i18n.t('errors:goHome')).not.toContain('errors:')
    // Legacy (deferred) still resolves via the translation namespace.
    expect(i18n.t('config.title')).not.toContain('config.')
  })

  it('does NOT preload the financial namespaces', () => {
    for (const ns of ['money', 'planning', 'debts', 'savings']) {
      expect(i18n.hasResourceBundle('en', ns), `${ns} must not be preloaded`).toBe(false)
    }
  })

  it('loads each financial namespace on demand, then resolves it (no raw key)', async () => {
    const checks = {
      money: 'money:txn.amount',
      planning: 'planning:budget.title',
      debts: 'debts:debt.title',
      savings: 'savings:goal.title',
    } as const
    for (const [ns, key] of Object.entries(checks)) {
      await i18n.loadNamespaces(ns)
      expect(i18n.hasResourceBundle('en', ns)).toBe(true)
      const value = i18n.t(key as 'money:txn.amount')
      expect(value.length).toBeGreaterThan(0)
      expect(value).not.toContain(':') // fully resolved, not a raw `ns:key`
    }
  })

  it('switches locale and lazy-loads that locale’s namespace', async () => {
    await i18n.changeLanguage('ro')
    await i18n.loadNamespaces('money')
    expect(i18n.t('common:save')).toBe('Salvează')
    expect(i18n.t('money:today.title')).not.toContain('money:')
    await i18n.changeLanguage('en')
  })
})
