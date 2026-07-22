import { describe, expect, it } from 'vitest'
import { ro } from './locales/ro'
import { en } from './locales/en'

/** Recursively collects dotted key paths from a nested dictionary object. */
function keyPaths(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object') return [prefix]
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    keyPaths(v, prefix ? `${prefix}.${k}` : k),
  )
}

describe('RO/EN dictionaries', () => {
  it('have identical key structures', () => {
    const roKeys = keyPaths(ro).sort()
    const enKeys = keyPaths(en).sort()
    expect(enKeys).toEqual(roKeys)
  })

  it('provide distinct, non-empty translations', () => {
    expect(ro.auth.signIn.title).not.toBe(en.auth.signIn.title)
    for (const path of keyPaths(ro)) {
      const value = path
        .split('.')
        .reduce<unknown>((acc, k) => (acc as Record<string, unknown>)[k], ro)
      expect(String(value).length, path).toBeGreaterThan(0)
    }
  })
})
