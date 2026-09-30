import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Gate 70 — auth/onboarding/household/role regression matrix.
 *
 * The Phase 3–6 surfaces (tax, ai, voice, reminders, automation, locales)
 * are pure client modules. This proves they carry no auth primitive, no
 * session access, no role decision, and no invite mechanism — the
 * household role model stays exactly where Gates 20-b/22 left it, and no
 * invite-only mechanism was introduced.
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
  // Comments document absence ("no secret", "owner gate"); strings carry
  // copy. Neither executes, so strip both like the feature boundaries.
  const strip = (s: string): string =>
    s
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''")
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
  return NEW_MODULES.map((file) => ({ file, text: strip(readFileSync(join(ROOT, file), 'utf8')) }))
}

describe('new surfaces carry no auth surface (Gate 70)', () => {
  it.each([
    'auth.uid',
    'getUser',
    'getSession',
    'service_role',
    'service-role',
    'apiKey',
    'apikey',
    'secret',
    'invite',
    'invitation',
  ])('no %s in any new module', (banned) => {
    const offenders = sources().filter(({ text }) =>
      text.toLowerCase().includes(banned.toLowerCase()),
    )
    expect(offenders.map((f) => f.file)).toEqual([])
  })

  it('makes no household role decision outside the canonical model', () => {
    const offenders = sources().filter(({ text }) =>
      /\b(owner|admin|member|viewer)\b/.test(text),
    )
    expect(offenders.map((f) => f.file)).toEqual([])
  })

  it('all fourteen modules exist (matrix covers the whole track)', () => {
    for (const { file } of sources()) {
      expect(statSync(join(ROOT, file)).isFile()).toBe(true)
    }
  })
})

describe('household role model is untouched (Gate 70)', () => {
  it('the canonical roles still live in exactly one migration', () => {
    const dir = join(ROOT, 'supabase', 'migrations')
    const hits: string[] = []
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith('.sql')) continue
      const text = readFileSync(join(dir, entry), 'utf8')
      if (text.includes("check (role in ('owner', 'admin', 'member', 'viewer'))")) {
        hits.push(entry)
      }
    }
    expect(hits).toEqual(['20260722221554_finance_core.sql'])
  })
})
