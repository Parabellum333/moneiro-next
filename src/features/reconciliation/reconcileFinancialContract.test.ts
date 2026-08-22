import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 9b-c-a — the financial contract, asserted against the REAL
 * diff rather than against intentions.
 *
 * The reconciliation surface may only DISPLAY values the existing engine and
 * the existing RPCs produced. These tests read the working tree's own diff
 * against the gate's base commit, so a file this gate must not touch failing
 * to be touched is a fact, not a claim.
 *
 * `F-9b-2` stays **OPEN — deferred to Gate 11**: `ignoreLine`/`restoreLine`
 * still write `bank_statement_lines.status` through PostgREST. The last test
 * here proves that contract is unchanged.
 */

const ROOT = process.cwd()

/** The commit Gate 9b-c-a builds on. */
const BASE = '679b0cb1f6c5f28a0a418ab707d80b427f8880fb'

/**
 * Gate 9b-e-b — the END of Gate 9b-c's diff.
 *
 * This file asserts what GATE 9b-C did and did not touch. While that gate was
 * uncommitted, "its diff" was `BASE..worktree`. It is now the committed range
 * `BASE..HEAD_OF_9b_C`, and comparing against the working tree instead would
 * silently re-aim these assertions at every later gate — which is exactly what
 * happened when Gate 9b-e added a migration: a test whose subject is Gate 9b-c
 * started failing for a file Gate 9b-c never had.
 *
 * Pinning both ends keeps the guarantee permanent and true, instead of turning
 * it into a moving assertion about whatever is in progress today.
 */
const GATE_9B_C_HEAD = '39dc0173a77d74e80e269f7f539849c3bb45b499'

/**
 * Every path Gate 9b-c touched.
 *
 * A commit-to-commit diff already lists added files, so the working tree is
 * not consulted at all — scanning untracked files here would attribute
 * whatever is in progress today to a gate that shipped weeks ago.
 */
function changedPaths(): string[] {
  const tracked = execFileSync('git', ['diff', '--name-only', BASE, GATE_9B_C_HEAD], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return tracked
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

const CHANGED = changedPaths()

const read = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

/** The pure presentation layer — nothing here may reach data. */
const PURE_VIEWS = ['src/features/reconciliation/components/ReconcileView.tsx']

describe('the money engine is untouched', () => {
  it.each([
    'src/features/planning/safeToSpend.ts',
    'src/features/reconciliation/domain/reconciliationMath.ts',
    'src/features/reconciliation/domain/statementMatchingEngine.ts',
    'src/features/reconciliation/reconLiveMath.ts',
    'src/features/finance/money.ts',
  ])('%s is not in this gate diff', (path) => {
    expect(CHANGED, `${path} was modified`).not.toContain(path)
  })

  it('no matching or scoring file is touched at all', () => {
    const forbidden = CHANGED.filter(
      (path) =>
        path.includes('statementMatchingEngine') ||
        path.includes('reconciliationMath') ||
        path.includes('safeToSpend'),
    )
    expect(forbidden).toEqual([])
  })
})

describe('no SQL, migration, RPC or RLS is touched', () => {
  it('the gate adds and edits no .sql file', () => {
    expect(CHANGED.filter((path) => path.endsWith('.sql'))).toEqual([])
  })

  it('nothing under supabase/ is touched', () => {
    expect(CHANGED.filter((path) => path.startsWith('supabase/'))).toEqual([])
  })

  it('the generated database types are unchanged', () => {
    expect(CHANGED).not.toContain('src/lib/supabase/database.types.ts')
  })
})

describe('the surface computes no money of its own', () => {
  const SURFACE = [
    ...PURE_VIEWS,
    'src/features/reconciliation/pages/ReconcilePage.tsx',
    'src/features/reconciliation/reconcileModel.ts',
    'src/features/reconciliation/reconcileContract.ts',
  ]

  it.each(SURFACE)('%s runs no arithmetic on amounts', (path) => {
    const source = read(path)
    expect(source).not.toContain('toMinorUnits')
    expect(source).not.toContain('fromMinorUnits')
    expect(source).not.toContain('sumAmounts')
    expect(source).not.toContain('parseFloat(')
    expect(source).not.toContain('toFixed(')
    expect(source).not.toMatch(/\bBigInt\(/)
  })

  it.each(SURFACE)('%s never writes a balance', (path) => {
    const source = read(path)
    expect(source).not.toContain('account_balances')
    expect(source).not.toContain('recomputeBalance')
    expect(source).not.toContain('setBalance')
  })

  it.each(SURFACE)('%s converts no currency and mixes none', (path) => {
    const source = read(path)
    expect(source).not.toContain('convertAmount')
    expect(source).not.toContain('exchangeRate')
    expect(source).not.toContain('useFxRate')
    expect(source).not.toContain('baseCurrency')
  })

  it('formats money only through the shared formatter', () => {
    for (const path of SURFACE) {
      const source = read(path)
      if (source.includes('formatMoney')) {
        expect(source).toContain("from '@/features/finance/money'")
      }
      expect(source).not.toContain('new Intl.NumberFormat')
    }
  })

  it('takes its figures from the existing engine, not from a parallel one', () => {
    const container = read('src/features/reconciliation/pages/ReconcilePage.tsx')
    expect(container).toContain('computeLiveReconciliation')
    expect(container).toContain('suggestMatches')
    expect(container).toContain('buildCandidates')
  })
})

describe('the pure view owns no data access', () => {
  it.each(PURE_VIEWS)('%s never touches the Supabase client', (path) => {
    const source = read(path)
    expect(source).not.toContain('getSupabaseClient')
    expect(source).not.toContain('@/lib/supabase/client')
    expect(source).not.toContain('.from(')
    expect(source).not.toContain('.rpc(')
  })

  it.each(PURE_VIEWS)('%s issues no query and no mutation', (path) => {
    const source = read(path)
    expect(source).not.toContain('useQuery')
    expect(source).not.toContain('useMutation')
    expect(source).not.toContain('@tanstack/react-query')
    expect(source).not.toContain('useReconciliation')
  })

  it.each(PURE_VIEWS)('%s reads no route state', (path) => {
    const source = read(path)
    expect(source).not.toContain('useParams')
    expect(source).not.toContain('useSearchParams')
    expect(source).not.toContain('useNavigate')
  })

  it('the container returns exactly that view', () => {
    const container = read('src/features/reconciliation/pages/ReconcilePage.tsx')
    expect(container).toContain("from '../components/ReconcileView'")
    expect(container).toContain('<ReconcileView')
  })
})

describe('the engine result is displayed, never reinterpreted', () => {
  it('the model passes score and reasons straight through', () => {
    const model = read('src/features/reconciliation/reconcileModel.ts')
    expect(model).toContain('score: suggestion.score')
    expect(model).toContain('reasons: suggestion.reasons')
  })

  it('the model never re-sorts or re-filters the engine ranking', () => {
    const model = read('src/features/reconciliation/reconcileModel.ts')
    const suggestionsBlock = model.slice(model.indexOf('buildCandidateViews'))
    expect(suggestionsBlock).not.toContain('.sort(')
    expect(suggestionsBlock).not.toContain('.filter(')
  })

  it('the container does not re-score after calling the engine', () => {
    const container = read('src/features/reconciliation/pages/ReconcilePage.tsx')
    // A display cap is allowed; changing the ORDER or the score is not.
    expect(container).not.toContain('.sort(')
    expect(container).toContain('INSPECTOR_CANDIDATE_LIMIT')
  })
})

describe('F-9b-2 is CLOSED (Gate 11-b)', () => {
  it('ignoreLine goes through an RPC, not a table write', () => {
    const service = read('src/features/reconciliation/reconciliationService.ts')
    expect(service).toMatch(
      /export async function ignoreLine[\s\S]*?\.rpc\('ignore_statement_line'/,
    )
  })

  it('restoreLine goes through an RPC, not a table write', () => {
    const service = read('src/features/reconciliation/reconciliationService.ts')
    expect(service).toMatch(
      /export async function restoreLine[\s\S]*?\.rpc\('restore_statement_line'/,
    )
  })

  it('NOTHING in the client updates bank_statement_lines any more', () => {
    // The finding was never only about those two functions: the table's
    // blanket UPDATE grant exposed raw_amount, fingerprint and booking_date
    // just as easily. A guard trigger now refuses every client UPDATE, and
    // this is the check that keeps the client honest about it.
    // Comments are stripped first: the doc block above `ignoreLine` quotes the
    // OLD `.update({ status })` call to explain what changed, and prose about
    // code is not code.
    const service = read('src/features/reconciliation/reconciliationService.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
    const writes = [
      ...service.matchAll(/\.from\('bank_statement_lines'\)\s*\n?\s*\.(\w+)\(/g),
    ].map((m) => m[1])
    expect(writes).not.toContain('update')
    expect(writes).not.toContain('delete')
    // The import still INSERTs — that path is untouched by the guard.
    expect(writes).toContain('upsert')
  })

  it('the state machine the browser used to own is now enforced server-side', () => {
    const migration = read(
      'supabase/migrations/20260821215621_debt_payment_restore_and_line_lifecycle.sql',
    )
    expect(migration).toContain('only an open line can be ignored')
    expect(migration).toContain('only an ignored line can be restored')
    expect(migration).toContain('this line is part of a completed reconciliation')
    expect(migration).toContain('guard_statement_line_lifecycle')
  })

  it('and both transitions are audited, which they never were', () => {
    const migration = read(
      'supabase/migrations/20260821215621_debt_payment_restore_and_line_lifecycle.sql',
    )
    expect(migration).toContain("'line_ignored'")
    expect(migration).toContain("'line_restored'")
  })
})

describe('the client calls only the RPCs that already existed', () => {
  it('adds none and renames none', () => {
    const service = read('src/features/reconciliation/reconciliationService.ts')
    const called = [...service.matchAll(/\.rpc\('([a-z_]+)'/g)].map((match) => match[1]).sort()
    expect(called).toEqual([
      'complete_account_reconciliation',
      'confirm_statement_allocations',
      'confirm_statement_match',
      'create_account_reconciliation',
      'create_reconciliation_adjustment',
      'create_transaction_from_statement_line',
      // Gate 11-b — the two that close F-9b-2. Nothing else was added and
      // nothing was renamed.
      'ignore_statement_line',
      'reopen_account_reconciliation',
      'restore_statement_line',
      'unconfirm_statement_match',
    ])
  })

  it('the only service change is who supplies the idempotency key', () => {
    const diff = execFileSync(
      'git',
      ['diff', BASE, GATE_9B_C_HEAD, '--', 'src/features/reconciliation/reconciliationService.ts'],
      { cwd: ROOT, encoding: 'utf8' },
    )
    const added = diff
      .split('\n')
      .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
      .join('\n')
    const removed = diff
      .split('\n')
      .filter((line) => line.startsWith('-') && !line.startsWith('---'))
      .join('\n')
    // The generated-per-call UUID is gone; the caller's key takes its place.
    expect(removed).toContain('crypto.randomUUID()')
    expect(added).toContain('input.clientRequestId')
    // No query, filter, limit or RPC name moved.
    expect(added).not.toContain('.rpc(')
    expect(added).not.toContain('.limit(')
    expect(added).not.toContain('.eq(')
  })
})
