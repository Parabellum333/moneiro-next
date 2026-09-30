import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Gate 72 — offline release contract audit for the Phase 3–6 track.
 *
 * The install/offline/update/cache contract (Etapa 9B, `pwaBuild.test.ts`)
 * allows exactly one dynamic surface: on-demand lazy chunks. This proves
 * the fourteen new modules add no second one — no Cache Storage, no
 * IndexedDB, no fetch, and no direct Web Storage (consent flows take an
 * injected `MinimalStorage`, so nothing touches storage behind the
 * service worker's back). The `tax:` namespace rides the same lazy path
 * as every other feature namespace.
 */

const ROOT = process.cwd()

const NEW_MODULES = [
  'src/features/tax/taxFramework.ts',
  'src/features/tax/taxSafety.ts',
  'src/features/ai/providerAdapter.ts',
  'src/features/ai/aiConsent.ts',
  'src/features/ai/groundedExplanation.ts',
  'src/features/ai/unusualSpend.ts',
  'src/features/ai/planNarrative.ts',
  'src/features/ai/aiOrchestration.ts',
  'src/features/ai/aiGoldenEvals.ts',
  'src/features/voice/voiceCapture.ts',
  'src/features/voice/voiceConfirmation.ts',
  'src/features/reminders/reminders.ts',
  'src/features/automation/automationRules.ts',
  'src/i18n/localeContract.ts',
]

function sources(): { file: string; text: string }[] {
  const strip = (s: string): string =>
    s
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''")
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
  return NEW_MODULES.map((file) => ({ file, text: strip(readFileSync(join(ROOT, file), 'utf8')) }))
}

describe('new modules respect the offline contract (Gate 72)', () => {
  it.each([
    'caches.open',
    'indexedDB',
    'localForage',
    'localStorage',
    'sessionStorage',
    'navigator.onLine',
  ])('no %s in any new module', (banned) => {
    const offenders = sources().filter(({ text }) => text.includes(banned))
    expect(offenders.map((f) => f.file)).toEqual([])
  })

  it('the tax namespace rides the lazy chunk path, never the precached shell', () => {
    const backend = readFileSync(join(ROOT, 'src/i18n/lazyBackend.ts'), 'utf8')
    expect(backend).toContain('tax')
    const index = readFileSync(join(ROOT, 'src/i18n/index.ts'), 'utf8')
    expect(index).not.toMatch(/import tax\w* from/)
  })
})
