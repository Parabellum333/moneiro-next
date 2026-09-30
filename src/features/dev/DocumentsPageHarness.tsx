import { DocumentsPage } from '@/features/documents/DocumentsPage'

/**
 * Dev/e2e-only harness (Etapa 5A.1d) — not shipped in real production builds
 * (routed only under import.meta.env.DEV or VITE_E2E). Renders the real page shell
 * without auth/data to prove the lazy `documents` namespace loads and renders real
 * RO/EN copy with no raw `ns:key` leak and no horizontal overflow at every breakpoint.
 */
export function DocumentsPageHarness() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <DocumentsPage />
    </main>
  )
}
