import { vi } from 'vitest'

/**
 * Premium 1.0 Gate 9a.1 — lets a test choose which media queries match.
 *
 * `src/test/setup.ts` installs a stub that answers `false` to everything,
 * which is the right default. Components whose STRUCTURE (not just styling)
 * depends on a breakpoint — Money's account row is a link below `xl` and a
 * select button above it — need to exercise both sides for real, so this
 * replaces the stub for the duration of one test file.
 *
 * Returns a restore function; call it in `afterEach`.
 */
export function setMatchingMediaQueries(matching: string[]): () => void {
  const original = window.matchMedia
  window.matchMedia = ((query: string) =>
    ({
      matches: matching.includes(query),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }) as unknown as MediaQueryList) as typeof window.matchMedia
  return () => {
    window.matchMedia = original
  }
}
