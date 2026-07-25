import { beforeAll, describe, expect, it } from 'vitest'
import i18n from './index'

/**
 * Etapa 5A.1b — the real app i18n: core namespaces resolve immediately
 * (preloaded), lazy namespaces resolve ONLY after they are loaded, and no key
 * ever surfaces as a raw `ns:key` string once loaded.
 */
beforeAll(async () => {
  await i18n.changeLanguage('en')
})

describe('namespace loading', () => {
  it('resolves core namespaces immediately (no lazy load, no raw keys)', () => {
    expect(i18n.hasResourceBundle('en', 'common')).toBe(true)
    expect(i18n.t('common:save')).toBe('Save')
    expect(i18n.t('navigation:today')).toBe('Today')
    expect(i18n.t('errors:goHome')).not.toContain('errors:')
    // Legacy (deferred) still resolves via the translation namespace.
    expect(i18n.t('finance.txn.amount')).not.toContain('finance.')
  })

  it('loads a lazy namespace only on demand, then resolves it', async () => {
    expect(i18n.hasResourceBundle('en', 'settings')).toBe(false) // not preloaded
    await i18n.loadNamespaces('settings')
    expect(i18n.hasResourceBundle('en', 'settings')).toBe(true)
    expect(i18n.t('settings:title')).not.toContain('settings:') // a real value now
  })

  it('loads auth lazily and resolves its keys (no raw key leak)', async () => {
    await i18n.loadNamespaces('auth')
    const title = i18n.t('auth:signIn.title')
    expect(title.length).toBeGreaterThan(0)
    expect(title).not.toContain('auth:')
  })

  it('switches locale and lazy-loads that locale’s namespace', async () => {
    await i18n.changeLanguage('ro')
    await i18n.loadNamespaces('settings')
    expect(i18n.t('common:save')).toBe('Salvează')
    expect(i18n.t('settings:title')).not.toContain('settings:')
    await i18n.changeLanguage('en')
  })
})
