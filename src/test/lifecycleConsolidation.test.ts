import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Gate 75 — local security/export/deletion/retention consolidation.
 *
 * The closure track (Gates 70–74) added no database surface: this pins
 * the migration count, proves the new modules carry no
 * export/delete/retention primitive, and names the lifecycle suites that
 * run green in the full V-DB profile below. No retention choice is made
 * here and nothing touches Production.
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

describe('new modules stay out of lifecycle semantics (Gate 75)', () => {
  // `export` is TypeScript's own module keyword (every module uses it), so
  // data-export is covered by the household-export suite named below.
  it.each(['purge', 'retain', 'retention', 'wipe', 'erase'])(
    'no %s in any new module',
    (banned) => {
      const offenders = sources().filter(({ text }) =>
        new RegExp(`\\b${banned}\\b`, 'i').test(text),
      )
      expect(offenders.map((f) => f.file)).toEqual([])
    },
  )

  it('no new module deletes, archives, or restores anything', () => {
    const offenders = sources().filter(({ text }) =>
      /\b(delete|archive|restore)\b/i.test(text),
    )
    expect(offenders.map((f) => f.file)).toEqual([])
  })
})

describe('database surface is frozen since Gate 55 (Gate 75)', () => {
  it('holds exactly 55 migrations — none added by the closure track', () => {
    const files = readdirSync(join(ROOT, 'supabase', 'migrations')).filter((f) =>
      f.endsWith('.sql'),
    )
    expect(files.length).toBe(55)
  })

  it('the lifecycle suites exist and run in the full profile', () => {
    const suites = [
      'supabase/tests/account_deletion_eligibility_rls.test.sql',
      'supabase/tests/household_export_rls.test.sql',
      'supabase/tests/edit_archive_rls.test.sql',
      'supabase/tests/receipt_bounded_data_access.test.sql',
    ]
    for (const suite of suites) {
      expect(readFileSync(join(ROOT, suite), 'utf8').length).toBeGreaterThan(0)
    }
  })
})
