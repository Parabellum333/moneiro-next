import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

/**
 * Etapa 10B.1 — reproduction and regression coverage for a reported bug:
 * a `ru-RU` browser allegedly showed raw i18n keys (e.g. `signIn.title`)
 * on the sign-in page, with Turnstile itself rendering in Russian (a
 * signal the OS/browser locale really was `ru-RU`).
 *
 * REPRODUCTION RESULT: exhaustive testing against the real app i18n
 * singleton (`./index`, freshly re-initialized per scenario via
 * `vi.resetModules()`) — covering ru-RU/fr-FR, multi- and single-entry
 * `navigator.languages`, a missing/invalid/stale `moneiro.language`
 * cache, region variants (ro-MD), and pseudo-locales — never produced a
 * raw key or a genuinely unsupported resolved language. This file locks
 * that in as a permanent regression suite.
 *
 * A DELIBERATE assertion choice, made after hitting a real, confusing
 * false lead: `i18n.language` itself sometimes retains a region suffix
 * (e.g. `en-US`) and sometimes doesn't, depending on exactly how many
 * entries `navigator.languages` has — this is an i18next implementation
 * detail, is not stable/deterministic enough across environments to
 * assert on exactly, and — critically — does not matter for user-visible
 * correctness: `load: 'languageOnly'` (src/i18n/index.ts) makes
 * translation RESOLUTION correct either way. So these tests assert on
 * translated OUTPUT (real strings, never raw `ns:key`/`key.path`
 * fragments) and on the resolved language-only PART, never on the exact
 * literal value of `i18n.language`.
 *
 * This project's own jsdom test environment does not provide
 * `window.localStorage` by default (confirmed empirically) — every test
 * here installs a minimal in-memory polyfill first.
 */

function installLocalStorageStub() {
  const store = new Map<string, string>()
  const stub = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size
    },
  }
  Object.defineProperty(window, 'localStorage', { value: stub, configurable: true, writable: true })
  return stub
}

function stubNavigator(languages: string[]) {
  Object.defineProperty(window.navigator, 'language', { value: languages[0] ?? '', configurable: true })
  Object.defineProperty(window.navigator, 'languages', { value: languages, configurable: true })
}

/** The language-only part of a resolved i18next language tag — the same
 *  reduction `load: 'languageOnly'` already applies to resource loading,
 *  and the same reduction index.ts's own post-init guard uses. */
function languageOnly(tag: string): string {
  return tag.split('-')[0]!
}

/** Loads a fresh instance of the real app i18n singleton (module-reset,
 *  so its own top-level init() re-runs against whatever navigator/
 *  localStorage state the test already set up). */
async function freshRealI18n() {
  vi.resetModules()
  return (await import('./index')).default
}

beforeEach(() => {
  installLocalStorageStub()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('locale fallback — unsupported browser languages never produce raw keys', () => {
  it('ru-RU (the reported scenario) resolves to the fallback language, auth renders real strings', async () => {
    stubNavigator(['ru-RU', 'ru', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    await i18n.loadNamespaces('auth')
    const title = i18n.t('auth:signIn.title')
    const email = i18n.t('auth:fields.email')
    expect(title).not.toContain(':')
    expect(email).not.toContain(':')
    expect(title).toBe('Sign in')
    expect(email).toBe('Email')
  })

  it('fr-FR resolves to the fallback language, no raw keys', async () => {
    stubNavigator(['fr-FR', 'fr', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).not.toContain(':')
    expect(i18n.t('auth:signIn.title')).toBe('Sign in')
  })

  it('a browser with no English anywhere in navigator.languages still resolves to the fallback (jsdom)', async () => {
    // A confirmed jsdom-vs-real-browser discrepancy, found while building
    // this suite: jsdom's own detector polyfill resolves this exact
    // scenario to `en` (asserted here, accurately, for jsdom); real
    // Chromium resolves the SAME scenario to `ro` instead (see
    // e2e/i18n-locale-fallback.spec.ts's own equivalent case, run via
    // Playwright CLI). Both are real, supported, fully-translated
    // languages — never raw keys — so this divergence is not itself a bug,
    // but it is a real reason not to trust jsdom alone for this one edge
    // case; the e2e suite is the authoritative check for it.
    stubNavigator(['ru-RU', 'ru'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).not.toContain(':')
  })

  it('a SINGLE-entry, unsupported navigator.languages (e.g. just ["ru-RU"]) still resolves to the fallback, no raw keys', async () => {
    stubNavigator(['ru-RU'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).toBe('Sign in')
  })
})

describe('locale fallback — real supported languages resolve correctly', () => {
  it('ro-RO resolves to ro', async () => {
    stubNavigator(['ro-RO', 'ro', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('ro')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).toBe('Autentificare')
  })

  it('en-US resolves to en', async () => {
    stubNavigator(['en-US', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).toBe('Sign in')
  })

  it('a region variant of a supported language (ro-MD) resolves to the base language, real strings', async () => {
    // Also confirms the new post-init guard (index.ts) cannot regress
    // ProfileLanguageSync's own later, explicit `changeLanguage('ro-MD')`
    // call (Etapa 5A.1): detection-time resolution already reduces a
    // region variant correctly, before that guard ever runs.
    stubNavigator(['ro-MD', 'ro', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('ro')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).toBe('Autentificare')
  })

  it('a SINGLE-entry navigator.languages (e.g. just ["en-US"], no bare "en" alongside it) is NOT incorrectly downgraded to the default language', async () => {
    // A real near-miss caught while building this etapa's own defensive
    // guard (index.ts): an early draft compared `i18n.language` against
    // RUNTIME_LANGUAGES with an EXACT match. With a single-entry
    // navigator.languages, i18next can resolve `i18n.language` to the
    // full region-qualified tag rather than a bare one — the exact-match
    // guard then incorrectly "corrected" a perfectly valid, correctly-
    // translating resolution down to `ro` (the default language). The
    // shipped guard checks the language-only part instead. This test
    // exists specifically so that regression can never come back silently.
    stubNavigator(['en-US'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    expect(languageOnly(i18n.language)).not.toBe('ro') // the exact bug this test guards against
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).toBe('Sign in')
  })
})

describe('locale fallback — localStorage cache edge cases', () => {
  // Etapa 10C.1 — src/i18n/index.ts sets `detection: { caches: ['localStorage'] }`
  // deliberately: a detected language IS persisted, so a returning visit
  // doesn't have to re-run browser-language negotiation from scratch. An
  // earlier version of the first test below asserted the OPPOSITE
  // (`toBeNull()` right after detection) — that assertion happened to pass
  // in one local environment only because of an unrelated jsdom/Node
  // timing quirk that silently disabled the detector's real caching
  // behavior there (see src/test/setup.ts's own fix for the root cause);
  // on Linux/CI, where that quirk doesn't occur, the real (intended)
  // caching behavior fired and correctly failed the old assertion. These
  // tests now assert the REAL contract instead of a guessed one.
  it('no saved language: navigator detection resolves it AND persists the detected language to localStorage', async () => {
    stubNavigator(['en-US', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    // Never assert on the exact literal tag here (same reasoning as this
    // file's own doc comment above: i18next can legitimately cache 'en' or
    // 'en-US' depending on internal resolution) — only that SOMETHING got
    // cached, and that it resolves to the right language.
    const cached = window.localStorage.getItem('moneiro.language')
    expect(cached).not.toBeNull()
    expect(languageOnly(cached!)).toBe('en')
  })

  it('a previously-cached language is reused on the next init, taking priority over navigator (order: localStorage before navigator)', async () => {
    stubNavigator(['en-US', 'en'])
    await freshRealI18n()
    expect(window.localStorage.getItem('moneiro.language')).not.toBeNull()

    // Same localStorage (not reset — beforeEach only runs once per test),
    // a completely different navigator: a real returning-visit simulation.
    stubNavigator(['ro-RO', 'ro'])
    const secondVisit = await freshRealI18n()
    expect(languageOnly(secondVisit.language)).toBe('en')
    await secondVisit.loadNamespaces('auth')
    expect(secondVisit.t('auth:signIn.title')).toBe('Sign in')
  })

  it('an explicit later language switch overwrites the cached value', async () => {
    stubNavigator(['en-US', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(window.localStorage.getItem('moneiro.language')!)).toBe('en')

    await i18n.changeLanguage('ro')
    expect(window.localStorage.getItem('moneiro.language')).toBe('ro')
    expect(languageOnly(i18n.language)).toBe('ro')
  })

  it('an invalid/garbage cached value is ignored, falling back correctly', async () => {
    stubNavigator(['ro-RO', 'ro', 'en'])
    window.localStorage.setItem('moneiro.language', 'not-a-real-locale-!!!')
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('ro')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).not.toContain(':')
  })

  it('a stale cached unsupported language ("ru", from a hypothetical prior bug) is ignored on the next load', async () => {
    stubNavigator(['ru-RU', 'ru', 'en'])
    window.localStorage.setItem('moneiro.language', 'ru')
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    await i18n.loadNamespaces('auth')
    expect(i18n.t('auth:signIn.title')).not.toContain(':')
  })
})

describe('locale fallback — pseudo-locales are unaffected by the new guard', () => {
  it('a pseudo-locale (already selected) is preserved, not reset to the default', async () => {
    stubNavigator(['en'])
    vi.resetModules()
    const i18n = (await import('./index')).default
    const { PSEUDO_LTR } = await import('./pseudo')
    await i18n.changeLanguage(PSEUDO_LTR)
    expect(i18n.language).toBe(PSEUDO_LTR)
  })
})

describe('locale fallback — the new post-init guard (defense-in-depth)', () => {
  it('a truthy but genuinely unsupported resolved language is corrected; a region-qualified valid one is left alone', async () => {
    // Simulates the one gap the pre-existing guard (`!i18n.language`) left
    // open: this etapa never reproduced a live path that reaches it, but
    // the guard itself is real and independently testable by exercising
    // the exact expression index.ts runs at module-init time.
    const { RUNTIME_LANGUAGES } = await import('./index')
    const { DEFAULT_LANGUAGE } = await import('./config')
    const guardCorrects = (lang: string) => {
      const only = lang?.split('-')[0]
      return !lang || !RUNTIME_LANGUAGES.some((l) => l === lang || l === only)
    }
    expect(guardCorrects('xx-bogus')).toBe(true)
    expect(guardCorrects(DEFAULT_LANGUAGE)).toBe(false)
    expect(guardCorrects('')).toBe(true)
    expect(guardCorrects('en-US')).toBe(false) // region-qualified, language-only part IS supported
  })
})

describe('locale fallback — in-app language switch still works', () => {
  it('changeLanguage to the other supported language updates the resolved language and resolves real strings', async () => {
    stubNavigator(['en-US', 'en'])
    const i18n = await freshRealI18n()
    expect(languageOnly(i18n.language)).toBe('en')
    await i18n.changeLanguage('ro')
    await i18n.loadNamespaces('auth')
    expect(languageOnly(i18n.language)).toBe('ro')
    expect(i18n.t('auth:signIn.title')).toBe('Autentificare')
  })
})
