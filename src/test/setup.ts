import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import i18n, { LAZY_NAMESPACES } from '../i18n'

// Preload every lazy namespace so component tests render real translations
// synchronously (no Suspense fallback mid-assertion). The lazy-loading behaviour
// itself is exercised in namespaceLoading.test.ts, which builds its own instance.
await i18n.loadNamespaces([...LAZY_NAMESPACES])

afterEach(() => {
  cleanup()
})

// jsdom does not implement matchMedia — provide a minimal stub.
if (!window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }) as unknown as MediaQueryList
}
