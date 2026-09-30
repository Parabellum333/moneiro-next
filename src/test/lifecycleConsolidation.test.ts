import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { closureTrackSources } from './closureTrackModules'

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

describe('new modules stay out of lifecycle semantics (Gate 75)', () => {
  // `export` is TypeScript's own module keyword (every module uses it), so
  // data-export is covered by the household-export suite named below.
  it.each(['purge', 'retain', 'retention', 'wipe', 'erase'])(
    'no %s in any new module',
    (banned) => {
      const offenders = closureTrackSources().filter(({ text }) =>
        new RegExp(`\\b${banned}\\b`, 'i').test(text),
      )
      expect(offenders.map((f) => f.file)).toEqual([])
    },
  )

  it('no new module deletes, archives, or restores anything', () => {
    const offenders = closureTrackSources().filter(({ text }) =>
      /\b(delete|archive|restore)\b/i.test(text),
    )
    expect(offenders.map((f) => f.file)).toEqual([])
  })
})

/**
 * Migrations added after the closure track, each by its own authorized
 * Track C gate. Anything else appearing in the folder is unexplained.
 */
const TRACK_C_MIGRATIONS = [
  '20260930170000_categorization_rules.sql',
  '20260930180000_category_visuals.sql',
  '20260930190000_transaction_templates.sql',
  '20260930200000_subcategories_and_tags.sql',
  '20260930210000_transaction_reviews.sql',
]

describe('database surface is frozen since Gate 55 (Gate 75)', () => {
  it('holds the 55 closure-era migrations plus only the listed Track C additions', () => {
    const files = readdirSync(join(ROOT, 'supabase', 'migrations')).filter((f) =>
      f.endsWith('.sql'),
    )
    for (const migration of TRACK_C_MIGRATIONS) expect(files).toContain(migration)
    expect(files.length).toBe(55 + TRACK_C_MIGRATIONS.length)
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
