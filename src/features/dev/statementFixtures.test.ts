import { describe, expect, it } from 'vitest'
import { RECON_LIMITS } from '@/features/reconciliation/queryScope'
import { tallyLines } from '@/features/reconciliation/statementsModel'
import {
  STATEMENT_SCENARIOS,
  statementFixtureFor,
  TRUNCATED_DETAIL_LINES,
  TRUNCATED_FIXTURE_IMPORTS,
} from './statementFixtures'
import type { StatementScenario } from './statementFixtures'

/**
 * Premium 1.0 Gate 9b-b.1 — the fixtures cannot contradict themselves.
 *
 * V1's truncated detail scenario declared `isTruncated: true` while rendering
 * six rows, so the surface said "only the first 500 rows were loaded" and
 * "showing 6 of 6" at once. Both sentences were generated from the same
 * fixture, and both were on the same screenshot.
 *
 * The rule is now structural: a truncated fixture renders the REAL cap's worth
 * of rows, and a complete fixture declares nothing about a cap. These tests are
 * what stop a future fixture from taking the cheap route again.
 */

const DETAIL_SCENARIOS = STATEMENT_SCENARIOS.filter((scenario) =>
  statementFixtureFor(scenario).surface === 'detail',
)

const LIST_SCENARIOS = STATEMENT_SCENARIOS.filter((scenario) =>
  statementFixtureFor(scenario).surface === 'list',
)

describe('a truncated set renders the real cap', () => {
  it('the truncated statement has exactly RECON_LIMITS.lines rows', () => {
    expect(TRUNCATED_DETAIL_LINES).toHaveLength(RECON_LIMITS.lines)
  })

  it('the truncated import list has exactly RECON_LIMITS.imports rows', () => {
    expect(TRUNCATED_FIXTURE_IMPORTS).toHaveLength(RECON_LIMITS.imports)
  })

  it('the truncated detail scenario uses that set, not a six-row stand-in', () => {
    const fixture = statementFixtureFor('statement-detail-truncated')
    expect(fixture.detail.linesTruncated).toBe(true)
    expect(fixture.detail.lines).toHaveLength(RECON_LIMITS.lines)
  })

  it('the truncated list scenario uses that set too', () => {
    const fixture = statementFixtureFor('statements-truncated')
    expect(fixture.list.importsTruncated).toBe(true)
    expect(fixture.list.imports).toHaveLength(RECON_LIMITS.imports)
  })

  it('does not move Gate 9b-a limits to make the fixture easier', () => {
    expect(RECON_LIMITS.lines).toBe(500)
    expect(RECON_LIMITS.imports).toBe(200)
  })
})

describe('a complete set claims nothing about a cap', () => {
  it.each(DETAIL_SCENARIOS.filter((s) => s !== 'statement-detail-truncated'))(
    '%s is not flagged truncated',
    (scenario) => {
      expect(statementFixtureFor(scenario as StatementScenario).detail.linesTruncated).toBe(false)
    },
  )

  it.each(LIST_SCENARIOS.filter((s) => s !== 'statements-truncated'))(
    '%s is not flagged truncated',
    (scenario) => {
      const fixture = statementFixtureFor(scenario as StatementScenario)
      expect(fixture.list.importsTruncated).toBe(false)
      expect(fixture.list.countsTruncated).toBe(false)
    },
  )

  it('the six-row staging statement is complete — 6 of 6 is not truncation', () => {
    const fixture = statementFixtureFor('statement-detail-staging')
    const tally = tallyLines(fixture.detail.lines)
    expect(tally.total).toBe(fixture.detail.lines.length)
    expect(fixture.detail.linesTruncated).toBe(false)
  })
})

describe('loadedCount is always rows.length', () => {
  it.each(DETAIL_SCENARIOS)('%s: the tally counts exactly the rendered rows', (scenario) => {
    const fixture = statementFixtureFor(scenario as StatementScenario)
    expect(tallyLines(fixture.detail.lines).total).toBe(fixture.detail.lines.length)
  })

  it.each(LIST_SCENARIOS)('%s: every proved count belongs to a rendered import', (scenario) => {
    const fixture = statementFixtureFor(scenario as StatementScenario)
    const ids = new Set(fixture.list.imports.map((entry) => entry.id))
    for (const id of fixture.list.exactFor) {
      expect(ids.has(id), `${scenario} proves a count for an import it does not render: ${id}`).toBe(true)
    }
  })

  it('a capped count scan proves only some of the rendered imports', () => {
    const fixture = statementFixtureFor('statements-truncated')
    expect(fixture.list.countsTruncated).toBe(true)
    expect(fixture.list.exactFor.size).toBeGreaterThan(0)
    expect(fixture.list.exactFor.size).toBeLessThan(fixture.list.imports.length)
  })
})

describe('complete and truncated are mutually exclusive', () => {
  it('no scenario is both an empty set and a truncated one', () => {
    for (const scenario of STATEMENT_SCENARIOS) {
      const fixture = statementFixtureFor(scenario)
      if (fixture.detail.lines.length === 0) expect(fixture.detail.linesTruncated).toBe(false)
      if (fixture.list.imports.length === 0) expect(fixture.list.importsTruncated).toBe(false)
    }
  })

  it('a loading or error scenario never also claims truncation', () => {
    for (const scenario of STATEMENT_SCENARIOS) {
      const fixture = statementFixtureFor(scenario)
      if (fixture.list.isLoading || fixture.list.isError) {
        expect(fixture.list.importsTruncated).toBe(false)
      }
      if (fixture.detail.isLoading || fixture.detail.isError) {
        expect(fixture.detail.linesTruncated).toBe(false)
      }
    }
  })

  it('the parser truncation flag is independent of the query one', () => {
    // A file longer than MAX_LINES and a capped DB read are different facts;
    // the import scenario carries the first, never the second by accident.
    const fixture = statementFixtureFor('statement-import-truncated')
    expect(fixture.importStep.summary.truncatedByParser).toBe(true)
    expect(fixture.detail.linesTruncated).toBe(false)
  })
})

describe('the scenario name matches the lifecycle it previews', () => {
  const EXPECTED: Partial<Record<StatementScenario, string>> = {
    'statement-detail-staging': 'staging',
    'statement-detail-reviewed': 'reviewed',
    'statement-detail-committed': 'committed',
  }

  it.each(Object.entries(EXPECTED))('%s previews %s', (scenario, status) => {
    const fixture = statementFixtureFor(scenario as StatementScenario)
    expect(fixture.detail.import?.status).toBe(status)
  })

  it('a detail scenario without an import is exactly the not-found/error one', () => {
    for (const scenario of DETAIL_SCENARIOS) {
      const fixture = statementFixtureFor(scenario as StatementScenario)
      if (fixture.detail.import === null) {
        expect(fixture.detail.isError || fixture.detail.notFound).toBe(true)
      }
    }
  })

  it('every fixture import carries one of the four real statuses', () => {
    for (const scenario of STATEMENT_SCENARIOS) {
      const fixture = statementFixtureFor(scenario)
      for (const entry of [...fixture.list.imports, fixture.detail.import].filter(Boolean)) {
        expect(['staging', 'reviewed', 'committed', 'archived']).toContain(String(entry!.status))
      }
    }
  })
})

describe('every scenario names the route it previews', () => {
  it.each(STATEMENT_SCENARIOS)('%s', (scenario) => {
    const fixture = statementFixtureFor(scenario)
    const expected = {
      list: '/app/money/statements',
      import: '/app/money/statements/import',
      detail: '/app/money/statements/:importId',
    }[fixture.surface]
    expect(fixture.routeUnderTest).toBe(expected)
  })
})
