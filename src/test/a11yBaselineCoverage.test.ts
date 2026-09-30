import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BaselineEntry } from './a11y'

/**
 * Premium 1.0 Gate 4b — static coverage check over the shared a11y baseline
 * (`a11yBaseline.json`). This is NOT an axe scan — it never renders
 * anything or runs a browser. It cross-references every baseline entry
 * against the actual test source that could produce it, so a baseline entry
 * for a surface nobody scans anymore (a "stale" entry — the underlying
 * finding may have been fixed, or the surface renamed/removed) gets caught
 * as a real, deterministic failure instead of silently lingering forever.
 *
 * Complements (not replaces) the per-call `console.warn` reporting already
 * done by `expectNoA11yViolations` (src/test/a11y.ts) and the Playwright
 * spec's own `checkA11y` (e2e/accessibility.spec.ts): those report *known*
 * vs *new* findings at scan time (a new, unbaselined moderate/minor finding
 * fails the calling test outright — see both helpers' policy). This file
 * reports the complementary case: baseline entries that no scan can ever
 * reach anymore.
 */

const testDir = import.meta.dirname
const baseline = JSON.parse(
  readFileSync(join(testDir, 'a11yBaseline.json'), 'utf8'),
) as BaselineEntry[]

function jsdomTestSource(): string {
  return readdirSync(testDir)
    .filter((f) => /^a11y.*\.test\.tsx$/.test(f))
    .map((f) => readFileSync(join(testDir, f), 'utf8'))
    .join('\n')
}

function chromiumSpecSource(): string {
  return readFileSync(join(testDir, '../../e2e/accessibility.spec.ts'), 'utf8')
}

describe('a11y baseline coverage (static, no browser/axe involved)', () => {
  const jsdomSource = jsdomTestSource()
  const chromiumSource = chromiumSpecSource()

  it('every baseline entry is a well-formed, non-wildcard, targeted entry', () => {
    for (const entry of baseline) {
      expect(entry.surface, 'surface must be a specific string, not a wildcard').not.toBe('*')
      expect(entry.rule, 'rule must be a specific axe rule id, not a wildcard').not.toBe('*')
      expect(['jsdom', 'chromium']).toContain(entry.environment)
      expect(['moderate', 'minor']).toContain(entry.impact)
      expect(entry.maxCount).toBeGreaterThan(0)
      expect(entry.target.length).toBeGreaterThan(0)
      expect(entry.reason.length).toBeGreaterThan(20)
      expect(entry.owner.length).toBeGreaterThan(0)
      expect(entry.removeByGate.length).toBeGreaterThan(0)
    }
  })

  it('has zero stale entries — every surface string is still referenced by a real test', () => {
    const stale = baseline.filter((entry) => {
      const source = entry.environment === 'jsdom' ? jsdomSource : chromiumSource
      const needle = `'${entry.surface}'`
      return !source.includes(needle)
    })
    expect(
      stale,
      `stale baseline entries (surface no longer scanned by any test) — remove or update: ${JSON.stringify(stale, null, 2)}`,
    ).toEqual([])
  })

  it('reports totals by impact and by environment (informational)', () => {
    const byImpact: Record<string, number> = {}
    const byEnvironment: Record<string, number> = {}
    for (const entry of baseline) {
      byImpact[entry.impact] = (byImpact[entry.impact] ?? 0) + 1
      byEnvironment[entry.environment] = (byEnvironment[entry.environment] ?? 0) + 1
    }
    const summary = baseline
      .map((e) => `  - [${e.environment}${e.viewport ? `/${e.viewport}` : ''}] ${e.surface} / ${e.rule} (${e.impact}, owner: ${e.owner})`)
      .join('\n')
    console.warn(
      `[a11y] baseline coverage: ${baseline.length} known entries — by impact: ${JSON.stringify(byImpact)} — by environment: ${JSON.stringify(byEnvironment)}\n${summary}`,
    )
    // Gate 37 — zero known findings is the healthy end state, not a failure:
    // the baseline closed completely when the last reproducible finding
    // (Onboarding landmark) was fixed with reproduced proof. No assertion on
    // the count; the report above is the record.
  })
})
