import { beforeEach, describe, expect, it } from 'vitest'
import {
  getVisits,
  isEnabled,
  recordSurfaceVisit,
  resetAll,
  setEnabled,
  surfaceForPathname,
  type DiagnosticsBackend,
} from './diagnosticsStore'

function fakeBackend(): DiagnosticsBackend & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
}

describe('diagnostics store — opt-in local counts', () => {
  let backend: ReturnType<typeof fakeBackend>

  beforeEach(() => {
    backend = fakeBackend()
  })

  it('is disabled by default and records nothing', () => {
    expect(isEnabled(backend)).toBe(false)
    recordSurfaceVisit(backend, 'today')
    expect(backend.store.size).toBe(0)
    expect(getVisits(backend)).toEqual({
      today: 0, money: 0, plans: 0, documents: 0, reports: 0, ai: 0, settings: 0, help: 0,
    })
  })

  it('counts per surface once enabled and persists across instances', () => {
    setEnabled(backend, true)
    recordSurfaceVisit(backend, 'today')
    recordSurfaceVisit(backend, 'today')
    recordSurfaceVisit(backend, 'money')
    const visits = getVisits(backend)
    expect(visits.today).toBe(2)
    expect(visits.money).toBe(1)
    expect(visits.ai).toBe(0)
    // Same backend = same device: a fresh reader sees the same counts.
    expect(getVisits(backend).today).toBe(2)
  })

  it('ignores unknown surfaces and corrupt payloads', () => {
    setEnabled(backend, true)
    recordSurfaceVisit(backend, 'billing')
    recordSurfaceVisit(backend, '')
    expect(getVisits(backend).today).toBe(0)
    backend.store.set('moneiro.diagnostics.visits.v1', 'not-json{{{')
    expect(getVisits(backend).today).toBe(0)
  })

  it('reset deletes everything including the opt-in', () => {
    setEnabled(backend, true)
    recordSurfaceVisit(backend, 'today')
    resetAll(backend)
    expect(isEnabled(backend)).toBe(false)
    expect(backend.store.size).toBe(0)
  })

  it('disabling stops recording but keeps existing counts until reset', () => {
    setEnabled(backend, true)
    recordSurfaceVisit(backend, 'today')
    setEnabled(backend, false)
    expect(isEnabled(backend)).toBe(false)
    recordSurfaceVisit(backend, 'today')
    // Disabled reads as empty; the stored payload is stale until reset.
    expect(getVisits(backend).today).toBe(0)
  })
})

describe('surfaceForPathname — shell routes only', () => {
  it.each([
    ['/app/today', 'today'],
    ['/app/money/acc-1', 'money'],
    ['/app/plans', 'plans'],
    ['/app/documents', 'documents'],
    ['/app/reports', 'reports'],
    ['/app/ai', 'ai'],
    ['/app/settings', 'settings'],
    ['/app/help', 'help'],
  ] as const)('%s maps to %s', (path, surface) => {
    expect(surfaceForPathname(path)).toBe(surface)
  })

  it('returns null outside the app shell', () => {
    for (const path of ['/', '/auth/sign-in', '/onboarding', '/pricing', '/dev/money']) {
      expect(surfaceForPathname(path)).toBeNull()
    }
  })
})
