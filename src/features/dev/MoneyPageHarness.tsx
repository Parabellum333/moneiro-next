import { MoneyPage } from '@/features/money/MoneyPage'

/**
 * Dev/e2e-only harness for the Money page — not shipped in real production builds
 * (routed only under import.meta.env.DEV or VITE_E2E). Renders the real page shell
 * without auth/data: it proves the lazy `money` namespace loads and renders real
 * RO/EN copy (title, converter link, empty/loading state) with no raw `ns:key`
 * leak and no horizontal overflow at every breakpoint (Etapa 5A.1c).
 */
export function MoneyPageHarness() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <MoneyPage />
    </div>
  )
}
