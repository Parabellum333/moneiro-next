import { isPseudoLanguage, pseudoBundle, pseudoEnabled } from './pseudo'

// Etapa 5A.1b→5A.1d — the dependency-free i18next backend. Each lazy namespace/
// locale is its own Vite chunk (via import.meta.glob), fetched on demand. Shared
// by the app instance (index.ts) and the lazy-loading test so both exercise the
// exact same chunk-loading path — no second i18n system, no new library.
// `dev` is deliberately excluded: it is bundled only into the dev-only UI gallery
// (which registers it via addResourceBundle), so it never ships to production.
const lazyModules = import.meta.glob(
  './locales/*/{auth,onboarding,settings,money,planning,debts,savings,receipts,reconciliation,documents,reports,ai,tax,help,public}.ts',
  { import: 'default' },
)

export const lazyBackend = {
  type: 'backend' as const,
  init() {},
  read(lng: string, ns: string, callback: (err: unknown, data: unknown) => void) {
    // Etapa 5A.2 — a pseudo-locale has no files of its own: it lazily loads the
    // canonical EN chunk for this namespace and transforms it in place. Lazy
    // loading is therefore identical to a real language, and the pseudo text can
    // never drift from the source.
    const pseudo = pseudoEnabled && isPseudoLanguage(lng)
    const loader = lazyModules[`./locales/${pseudo ? 'en' : lng}/${ns}.ts`]
    if (!loader) {
      callback(new Error(`no lazy namespace ${lng}/${ns}`), null)
      return
    }
    void loader()
      .then((mod) => callback(null, pseudo ? pseudoBundle(mod, lng) : mod))
      .catch((e) => callback(e, null))
  },
}
