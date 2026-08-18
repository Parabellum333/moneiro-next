import { RECON_LIMITS } from '@/features/reconciliation/queryScope'
import { candidateEligibility } from '@/features/reconciliation/reconcileModel'
import type { CandidateView } from '@/features/reconciliation/reconcileModel'
import type { ReconcileIdentity, SectionErrors } from '@/features/reconciliation/components/ReconcileView'
import type { BankStatementLineRow, StatementMatchRow } from '@/lib/supabase/database.types'
import type { ReconciliationResult } from '@/features/reconciliation/domain/reconciliationMath'

/**
 * Premium 1.0 Gate 9b-c-a — deterministic, entirely synthetic fixtures for the
 * dev-only Reconciliation preview (`/dev/app-shell/reconcile-*`).
 *
 * Dev-only: imported exclusively from `AppShellPreviewHarness.tsx`, itself
 * routed only under `import.meta.env.DEV || VITE_E2E` (`src/app/routes.tsx`),
 * so it is stripped from a real production build — proven by
 * `devRoutesIsolation.test.ts` and by a direct grep of `dist/`.
 *
 * No real person, no real bank, no real balance. Every date is an ISO constant
 * and every amount an exact decimal string, both formatted by the REAL helpers
 * in the harness, so a locale bug shows up in the preview instead of hiding
 * behind a literal (the lesson from Gate 9b-b.1).
 *
 * Nothing here computes money: the `ReconciliationResult` values below are the
 * shape `computeLiveReconciliation` returns, used verbatim.
 */

export const RECONCILE_SCENARIOS = [
  'reconcile-start',
  'reconcile-overview',
  'reconcile-suggestions',
  'reconcile-confirmed',
  'reconcile-unmatched',
  'reconcile-ignored',
  'reconcile-empty',
  'reconcile-partial-error',
  'reconcile-lines-truncated',
  'reconcile-candidates-truncated',
  'reconcile-completed',
  'reconcile-reopen',
  'reconcile-mutation-pending',
  'reconcile-mutation-error',
  'reconcile-multicurrency',
  'reconcile-long-content',
] as const

export type ReconcileScenario = (typeof RECONCILE_SCENARIOS)[number]

export function isReconcileScenario(value: string | undefined): value is ReconcileScenario {
  return (RECONCILE_SCENARIOS as readonly string[]).includes(value ?? '')
}

export const RECONCILE_SCENARIO_LABEL: Record<ReconcileScenario, string> = {
  'reconcile-start': 'Reconcile: start',
  'reconcile-overview': 'Reconcile: overview',
  'reconcile-suggestions': 'Reconcile: suggestions',
  'reconcile-confirmed': 'Reconcile: confirmed',
  'reconcile-unmatched': 'Reconcile: unmatched',
  'reconcile-ignored': 'Reconcile: ignored',
  'reconcile-empty': 'Reconcile: empty',
  'reconcile-partial-error': 'Reconcile: partial error',
  'reconcile-lines-truncated': 'Reconcile: lines truncated',
  'reconcile-candidates-truncated': 'Reconcile: candidates truncated',
  'reconcile-completed': 'Reconcile: completed',
  'reconcile-reopen': 'Reconcile: reopen',
  'reconcile-mutation-pending': 'Reconcile: pending',
  'reconcile-mutation-error': 'Reconcile: error',
  'reconcile-multicurrency': 'Reconcile: multi-currency',
  'reconcile-long-content': 'Reconcile: long content',
}

/* ------------------------------------------------------------------- lines */

const line = (over: Record<string, unknown> & { id: string }): BankStatementLineRow =>
  ({
    household_id: 'dev-preview-household-fixture',
    import_id: 'imp-1',
    account_id: 'acc-checking',
    external_id: null,
    booking_date: '2026-03-02',
    value_date: null,
    description: 'Fixture grocery store',
    merchant: 'Fixture Market',
    reference: null,
    raw_amount: '-128.4000',
    balance_delta: '-128.4000',
    currency: 'RON',
    balance_after: null,
    fingerprint: `fp-${over.id}`,
    status: 'unmatched',
    ignored_reason: null,
    is_archived: false,
    created_at: '2026-03-04T09:00:00Z',
    ...over,
  }) as unknown as BankStatementLineRow

export const FIXTURE_LINES: BankStatementLineRow[] = [
  line({ id: 'line-1' }),
  line({
    id: 'line-2',
    status: 'suggested',
    description: 'Fixture salary',
    merchant: null,
    balance_delta: '4200.0000',
    raw_amount: '4200.0000',
    booking_date: '2026-03-03',
  }),
  line({
    id: 'line-3',
    status: 'matched',
    description: 'Fixture transport pass',
    balance_delta: '-80.0000',
    raw_amount: '-80.0000',
    booking_date: '2026-03-05',
  }),
  line({
    id: 'line-4',
    status: 'created',
    description: 'Fixture pharmacy',
    balance_delta: '-64.5000',
    raw_amount: '-64.5000',
    booking_date: '2026-03-07',
  }),
  line({
    id: 'line-5',
    status: 'ignored',
    description: 'Fixture bank fee',
    merchant: null,
    balance_delta: '-3.0000',
    raw_amount: '-3.0000',
    booking_date: '2026-03-08',
    ignored_reason: 'Already recorded manually',
  }),
  line({
    id: 'line-6',
    description: 'Fixture coffee',
    balance_delta: '-19.0000',
    raw_amount: '-19.0000',
    booking_date: '2026-03-09',
  }),
]

/** Every row matched, for the finalized scenario. */
export const COMPLETED_LINES: BankStatementLineRow[] = FIXTURE_LINES.map((row) => ({
  ...row,
  status: 'matched',
}))

/** A long, wrapping statement — the phone scroll and truncation proof. */
export const LONG_LINES: BankStatementLineRow[] = Array.from({ length: 30 }, (_, index) =>
  line({
    id: `long-line-${index + 1}`,
    description: `Fixture recurring charge ${index + 1} with a deliberately long description to prove wrapping without clipping the amount`,
    balance_delta: `-${(index + 1) * 7}.0000`,
    raw_amount: `-${(index + 1) * 7}.0000`,
    status: index % 5 === 0 ? 'matched' : index % 7 === 0 ? 'ignored' : 'unmatched',
  }),
)

/**
 * A HONESTLY truncated read: exactly `RECON_LIMITS.lines` rows, which is what
 * the real capped query returns. Gate 9b-b.1 established the rule — a fixture
 * that flags truncation over six rows makes the surface contradict itself.
 */
export const TRUNCATED_LINES: BankStatementLineRow[] = Array.from(
  { length: RECON_LIMITS.lines },
  (_, index) =>
    line({
      id: `capped-line-${index + 1}`,
      description: `Fixture capped row ${index + 1}`,
      balance_delta: `-${((index % 40) + 1) * 3}.0000`,
      raw_amount: `-${((index % 40) + 1) * 3}.0000`,
      status: index % 6 === 0 ? 'matched' : index % 11 === 0 ? 'ignored' : 'unmatched',
    }),
)

/** A second currency, shown as a SEPARATE account — never converted or summed. */
export const EUR_LINES: BankStatementLineRow[] = [
  line({
    id: 'eur-line-1',
    account_id: 'acc-eur',
    currency: 'EUR',
    description: 'Fixture EUR subscription',
    balance_delta: '-12.9900',
    raw_amount: '-12.9900',
  }),
  line({
    id: 'eur-line-2',
    account_id: 'acc-eur',
    currency: 'EUR',
    description: 'Fixture EUR transfer in',
    balance_delta: '250.0000',
    raw_amount: '250.0000',
    booking_date: '2026-03-06',
  }),
]

/* ----------------------------------------------------------------- matches */

export const FIXTURE_MATCHES: StatementMatchRow[] = [
  {
    id: 'match-1',
    household_id: 'dev-preview-household-fixture',
    account_id: 'acc-checking',
    transaction_id: 'tx-transport',
    statement_line_id: 'line-3',
    status: 'confirmed',
    allocated_amount: '80.0000',
  },
] as unknown as StatementMatchRow[]

/* -------------------------------------------------------------- candidates */

const candidate = (over: Partial<CandidateView> & { transactionId: string }): CandidateView => {
  const base = {
    label: 'Fixture market run',
    score: 0.87,
    reasons: ['amount_exact', 'date_same'],
    allocatedAmount: '128.4000',
    occurredOn: '2026-03-02',
    occurredLabel: '',
    currency: 'RON',
    accountId: 'acc-checking',
    alreadyReconciled: false,
    ...over,
  }
  // Derived by the SAME rule production uses, never hand-set in the fixture.
  return { ...base, eligibility: candidateEligibility(base) }
}

/**
 * The engine's own ranking, in the engine's own order — deliberately NOT sorted
 * by score here, because the surface must show what the engine returned.
 */
export const FIXTURE_CANDIDATES: CandidateView[] = [
  candidate({ transactionId: 'tx-market', label: 'Fixture market run', score: 0.94 }),
  candidate({
    transactionId: 'tx-corner',
    label: 'Fixture corner shop',
    score: 0.61,
    reasons: ['date_close', 'text_similar'],
    allocatedAmount: '128.4000',
    occurredOn: '2026-03-01',
  }),
  candidate({
    transactionId: 'tx-old',
    label: 'Fixture grocery (already reconciled)',
    score: 0.55,
    reasons: ['amount_exact', 'already_reconciled'],
    occurredOn: '2026-02-27',
    alreadyReconciled: true,
  }),
]

/* -------------------------------------------------------------- the result */

/**
 * The shape `computeLiveReconciliation` returns. Used verbatim — this module
 * computes nothing.
 */
const engineResult = (over: Partial<ReconciliationResult> = {}): ReconciliationResult =>
  ({
    reconciledMovements: '-80.0000',
    calculatedClosingBalance: '8120.0000',
    difference: '300.5000',
    pendingTotal: '0.0000',
    balanced: false,
    canComplete: false,
    unresolvedLineCount: 3,
    ...over,
  }) as ReconciliationResult

const BALANCED = engineResult({
  reconciledMovements: '-220.5000',
  calculatedClosingBalance: '8420.5000',
  difference: '0.0000',
  balanced: true,
  canComplete: true,
  unresolvedLineCount: 0,
})

/* ---------------------------------------------------------------- fixture */

export interface ReconcileFixture {
  /** The real route this scenario previews. */
  routeUnderTest: string
  identity: ReconcileIdentity
  /** Null when there is no reconciliation yet — the start surface. */
  result: ReconciliationResult | null
  lines: BankStatementLineRow[]
  matches: StatementMatchRow[]
  candidates: CandidateView[]
  /** The line the inspector opens on, if any. */
  selectedLineId: string | null
  sectionErrors: SectionErrors
  linesTruncated: boolean
  candidatesTruncated: boolean
  partial: boolean
  readOnly: boolean
  canReopen: boolean
  finalizeLooksReady: boolean
  finalizePending: boolean
  pendingLineAction: { lineId: string; action: string } | null
  finalizeError: string | null
  isLiability: boolean
  currency: string
  accountName: string
}

const NO_ERRORS: SectionErrors = { lines: false, candidates: false, summary: false, imports: false }

const IDENTITY: ReconcileIdentity = {
  accountName: 'Fixture checking',
  currency: 'RON',
  status: 'draft',
  importLabel: 'fixture-statement.csv',
  importHref: '/app/money/statements/imp-1',
  // Both are ISO in the fixture and formatted by the harness with the REAL
  // helpers; these two are the already-formatted slots the view receives.
  periodLabel: null,
  openingLabel: null,
  closingLabel: null,
}

const BASE: ReconcileFixture = {
  routeUnderTest: '/app/money/:accountId/reconcile',
  identity: IDENTITY,
  result: engineResult(),
  lines: FIXTURE_LINES,
  matches: FIXTURE_MATCHES,
  candidates: [],
  selectedLineId: null,
  sectionErrors: NO_ERRORS,
  linesTruncated: false,
  candidatesTruncated: false,
  partial: false,
  readOnly: false,
  canReopen: false,
  finalizeLooksReady: false,
  finalizePending: false,
  pendingLineAction: null,
  finalizeError: null,
  isLiability: false,
  currency: 'RON',
  accountName: 'Fixture checking',
}

const fixture = (over: Partial<ReconcileFixture> = {}): ReconcileFixture => ({ ...BASE, ...over })

export function reconcileFixtureFor(scenario: ReconcileScenario): ReconcileFixture {
  switch (scenario) {
    case 'reconcile-start':
      return fixture({
        result: null,
        lines: [],
        matches: [],
        identity: { ...IDENTITY, status: null, importLabel: null, importHref: null },
      })

    case 'reconcile-suggestions':
      return fixture({ selectedLineId: 'line-1', candidates: FIXTURE_CANDIDATES })

    case 'reconcile-confirmed':
      return fixture({ selectedLineId: 'line-3', candidates: FIXTURE_CANDIDATES.slice(0, 1) })

    case 'reconcile-unmatched':
      return fixture({ selectedLineId: 'line-1', candidates: [] })

    case 'reconcile-ignored':
      return fixture({ selectedLineId: 'line-5', candidates: [] })

    case 'reconcile-empty':
      return fixture({ lines: [], matches: [], result: engineResult({ unresolvedLineCount: 0 }) })

    case 'reconcile-partial-error':
      // The candidates read failed; the summary and the rows are unaffected.
      return fixture({
        selectedLineId: 'line-1',
        sectionErrors: { ...NO_ERRORS, candidates: true },
      })

    case 'reconcile-lines-truncated':
      return fixture({ lines: TRUNCATED_LINES, linesTruncated: true, partial: true })

    case 'reconcile-candidates-truncated':
      return fixture({
        selectedLineId: 'line-1',
        candidates: FIXTURE_CANDIDATES,
        candidatesTruncated: true,
        partial: true,
      })

    case 'reconcile-completed':
      return fixture({
        identity: { ...IDENTITY, status: 'completed' },
        lines: COMPLETED_LINES,
        result: BALANCED,
        readOnly: true,
        finalizeLooksReady: true,
      })

    case 'reconcile-reopen':
      return fixture({
        identity: { ...IDENTITY, status: 'completed' },
        lines: COMPLETED_LINES,
        result: BALANCED,
        readOnly: true,
        canReopen: true,
        finalizeLooksReady: true,
      })

    case 'reconcile-mutation-pending':
      return fixture({
        result: BALANCED,
        lines: COMPLETED_LINES,
        finalizeLooksReady: true,
        finalizePending: true,
      })

    case 'reconcile-mutation-error':
      return fixture({
        selectedLineId: 'line-1',
        candidates: FIXTURE_CANDIDATES.slice(0, 1),
        finalizeError: 'errors.generic',
      })

    case 'reconcile-multicurrency':
      // A DIFFERENT account, in its own currency. Nothing is converted and
      // nothing is summed across currencies — the surface reconciles one
      // account at a time, and that is the whole point of showing it.
      return fixture({
        accountName: 'Fixture EUR account',
        currency: 'EUR',
        identity: { ...IDENTITY, accountName: 'Fixture EUR account', currency: 'EUR' },
        lines: EUR_LINES,
        matches: [],
        result: engineResult({
          reconciledMovements: '0.0000',
          calculatedClosingBalance: '1800.0000',
          difference: '237.0100',
          unresolvedLineCount: 2,
        }),
      })

    case 'reconcile-long-content':
      return fixture({ lines: LONG_LINES })

    case 'reconcile-overview':
    default:
      return fixture()
  }
}

/** The ISO values the harness formats with the real helpers. */
export const FIXTURE_PERIOD = { start: '2026-03-01', end: '2026-03-31' }
export const FIXTURE_OPENING = '8200.0000'
export const FIXTURE_CLOSING = '8420.5000'
