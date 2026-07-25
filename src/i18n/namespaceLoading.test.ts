import { createInstance } from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import { lazyBackend } from './lazyBackend'
import { resources, CORE_NAMESPACES, LAZY_NAMESPACES } from './index'

/**
 * Etapa 5A.1d — the legacy `translation` namespace is fully gone. This builds its
 * OWN i18n instance (the shared test setup preloads everything for component tests)
 * wired exactly like the app: only the core namespaces are bundled, everything else
 * arrives through the lazy backend. It proves `translation` is absent everywhere,
 * `common` is the default, and every feature namespace resolves only after an
 * on-demand load — so sign-in and the shell never pull them until used.
 */
const i18n = createInstance()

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

describe('legacy `translation` namespace is gone (5A.1d)', () => {
  it('is absent from the runtime config (core, lazy, resources)', () => {
    expect(CORE_NAMESPACES).not.toContain('translation')
    expect(LAZY_NAMESPACES).not.toContain('translation')
    expect(Object.keys(resources.en)).not.toContain('translation')
    expect(Object.keys(resources.ro)).not.toContain('translation')
  })

  it('is never a resource bundle, and `common` is the default namespace', () => {
    expect(i18n.hasResourceBundle('en', 'translation')).toBe(false)
    expect(CORE_NAMESPACES[0]).toBe('common')
    const dns = i18n.options.defaultNS
    expect(Array.isArray(dns) ? dns[0] : dns).toBe('common')
  })
})

describe('namespace loading', () => {
  const LAZY = ['auth', 'onboarding', 'settings', 'money', 'planning', 'debts', 'savings', 'receipts', 'reconciliation', 'documents', 'reports', 'ai', 'help']

  it('has every feature namespace configured lazy (not core)', () => {
    for (const ns of LAZY) {
      expect(LAZY_NAMESPACES).toContain(ns)
      expect(CORE_NAMESPACES).not.toContain(ns)
    }
  })

  it('resolves core namespaces immediately (no lazy load, no raw keys)', () => {
    expect(i18n.hasResourceBundle('en', 'common')).toBe(true)
    expect(i18n.t('common:save')).toBe('Save')
    expect(i18n.t('navigation:today')).toBe('Today')
    expect(i18n.t('errors:goHome')).not.toContain('errors:')
    // A relocated key (was legacy `config.*`) now resolves from core `common`.
    expect(i18n.t('common:config.title')).not.toContain('config')
  })

  it('does NOT preload any feature namespace', () => {
    for (const ns of LAZY) {
      expect(i18n.hasResourceBundle('en', ns), `${ns} must not be preloaded`).toBe(false)
    }
  })

  it('loads each feature namespace on demand, then resolves it (no raw key)', async () => {
    const checks: Record<string, string> = {
      money: 'money:txn.amount',
      planning: 'planning:budget.title',
      debts: 'debts:debt.title',
      savings: 'savings:goal.title',
      receipts: 'receipts:review.save',
      reconciliation: 'reconciliation:title',
      documents: 'documents:title',
      reports: 'reports:title',
      ai: 'ai:title',
      help: 'help:title',
    }
    for (const [ns, key] of Object.entries(checks)) {
      expect(i18n.hasResourceBundle('en', ns)).toBe(false)
      await i18n.loadNamespaces(ns)
      expect(i18n.hasResourceBundle('en', ns)).toBe(true)
      const value = i18n.t(key as 'money:txn.amount')
      expect(value.length).toBeGreaterThan(0)
      expect(value).not.toContain(':') // fully resolved, not a raw `ns:key`
    }
  })

  it('switches locale and lazy-loads that locale’s namespace', async () => {
    await i18n.changeLanguage('ro')
    await i18n.loadNamespaces('reconciliation')
    expect(i18n.t('common:save')).toBe('Salvează')
    expect(i18n.t('reconciliation:title')).not.toContain('reconciliation:')
    await i18n.changeLanguage('en')
  })
})
