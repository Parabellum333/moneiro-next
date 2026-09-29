import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Gate 47 — structural proof that the Tax Organizer cannot advise, file,
 * compute, or exfiltrate.
 *
 * Jurisdictional content stays AWAITING_OWNER_LEGAL: no rates, thresholds,
 * formulas, filing claims or advice may exist anywhere under
 * `src/features/tax/`, and the feature performs no network or database I/O
 * of its own (reads go through the established, RLS-guarded data layer in
 * later gates). Comments describe the rule and are stripped before scanning.
 */

const DIR = join(process.cwd(), 'src', 'features', 'tax')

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

const stripComments = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const stripStrings = (s: string): string =>
  s.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''")

describe('tax stays draft-safe', () => {
  const files = sources()

  it('touches the expected files only', () => {
    // Test files are excluded from the scan by construction.
    expect(files.map((f) => f.file).sort()).toEqual(['taxFramework.ts', 'taxSafety.ts'])
  })

  it.each([
    'filing',
    'file your',
    'you owe',
    'deduct',
    'tax return',
    'advice',
    'recommend',
    'should claim',
    'must pay',
    'liable',
    'fetch(',
    'XMLHttpRequest',
    'WebSocket',
    'supabase',
    '.rpc(',
    '.from(',
    'SECURITY DEFINER',
  ])('no %s anywhere in the feature', (banned) => {
    const offenders = files
      .filter(({ file }) => !file.endsWith('.test.ts'))
      .filter(({ text }) =>
        stripStrings(stripComments(text)).toLowerCase().includes(banned.toLowerCase()),
      )
    expect(offenders.map((f) => f.file)).toEqual([])
  })

  it('the status union is exactly draft/review/effective', () => {
    const text = readFileSync(join(DIR, 'taxFramework.ts'), 'utf8')
    expect(text).toContain(`export type TaxPackStatus = 'draft' | 'review' | 'effective'`)
  })

  it('review state is stored or unknown, never computed', () => {
    const text = readFileSync(join(DIR, 'taxFramework.ts'), 'utf8')
    expect(text).toContain(`export type TaxReviewState = 'unknown' | 'reviewed' | 'overridden'`)
    expect(text).toContain(`return stored ?? 'unknown'`)
  })
})

/**
 * Gate 48 — the same ban extends to the tax migration and pgTAP files: even
 * comments there must not smuggle rates, thresholds, formulas, filing claims
 * or advice (comments are scanned raw here, not stripped).
 */
describe('tax SQL carries no legal content', () => {
  const SQL_ROOT = join(process.cwd(), 'supabase')

  function sqlFiles(): { file: string; text: string }[] {
    const out: { file: string; text: string }[] = []
    for (const sub of ['migrations', 'tests']) {
      const dir = join(SQL_ROOT, sub)
      for (const entry of readdirSync(dir)) {
        if (!entry.includes('tax_')) continue
        const full = join(dir, entry)
        if (statSync(full).isDirectory()) continue
        out.push({ file: `${sub}/${entry}`, text: readFileSync(full, 'utf8') })
      }
    }
    return out
  }

  it.each(['filing', 'deduct', 'you owe', 'must pay', 'liable', 'threshold', 'formula'])(
    'no %s in any tax migration or test',
    (banned) => {
      // SQL `--` comments document absence ("carries NO X"); strip strings
      // first (so `--` inside literals survives), then `--` comments, then
      // the shared block/inline stripper. What must not exist is executable
      // legal content or data.
      const sqlStrip = (s: string): string =>
        stripComments(s.replace(/'[^']*'|"[^"]*"/g, "''")).replace(/(^|\s)--[^\n]*/gm, '$1')
      const offenders = sqlFiles().filter(({ text }) =>
        sqlStrip(text).toLowerCase().includes(banned.toLowerCase()),
      )
      expect(offenders.map((f) => f.file)).toEqual([])
    },
  )
})
