import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DIAGNOSTIC_SURFACES } from './diagnosticsStore'

/**
 * AN-1 — structural proof that local diagnostics cannot exfiltrate.
 *
 * Counts are only privacy-safe if no code path can transmit them. This file
 * fails the suite if the diagnostics feature ever gains a network primitive,
 * a database/client primitive, a clock (timestamps fingerprint usage), an
 * identifier, or storage outside its own `moneiro.diagnostics.*` keys —
 * mirroring the boundary-test discipline of the AI insight engine.
 */

const DIR = join(process.cwd(), 'src', 'features', 'diagnostics')

function sources(): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
        out.push({ file: entry, text: readFileSync(full, 'utf8') })
      }
    }
  }
  walk(DIR)
  return out
}

// Comments describe the rule; they must not be mistaken for breaking it.
const stripComments = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('diagnostics cannot leave the device', () => {
  const files = sources()

  it('touches the expected files only', () => {
    expect(files.map((f) => f.file).sort()).toEqual([
      'DiagnosticsSection.tsx',
      'diagnosticsStore.ts',
      'useDiagnosticsVisit.ts',
    ])
  })

  it.each([
    'fetch(',
    'XMLHttpRequest',
    'WebSocket',
    'EventSource',
    'sendBeacon',
    'supabase',
    '.rpc(',
    '.from(',
    'Date.now',
    'new Date(',
    'performance.now',
    'fingerprint',
    'deviceId',
    'userId',
    'householdId',
    'accountId',
  ])('no %s anywhere in the feature', (primitive) => {
    const offenders = files.filter(({ text }) => stripComments(text).includes(primitive))
    expect(offenders.map((f) => f.file)).toEqual([])
  })

  it('stores only under its own key prefix', () => {
    // The store itself is the one allowed localStorage touchpoint; every
    // other file must go through it (or not store at all).
    const rest = files.filter(({ file }) => file !== 'diagnosticsStore.ts')
    const offenders = rest.filter(({ text }) => {
      const code = stripComments(text)
      return (
        code.includes('localStorage') ||
        [...code.matchAll(/['"]moneiro\.([a-z0-9.]+)['"]/g)].some((m) => !m[1]!.startsWith('diagnostics.'))
      )
    })
    expect(offenders.map((f) => f.file)).toEqual([])
  })

  it('the event set is exactly the eight closed surfaces', () => {
    expect([...DIAGNOSTIC_SURFACES]).toEqual([
      'today',
      'money',
      'plans',
      'documents',
      'reports',
      'ai',
      'settings',
      'help',
    ])
  })
})
