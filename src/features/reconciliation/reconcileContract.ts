import type { BadgeTone } from '@/components/ui'

/**
 * Premium 1.0 Gate 9b-c-a — the reconciliation surface's shared vocabulary.
 *
 * Everything here is a restatement of what the DATABASE already enforces, in a
 * form the UI can read. It exists so a user is told WHY something is
 * unavailable instead of discovering it from a rejected RPC — never to decide
 * anything the server does not already decide. Every rule below is traceable to
 * `supabase/migrations/20260723180535_reconciliation_engine.sql`.
 */

/**
 * The reconciliation lifecycle, exactly as stored.
 *
 *  - `draft`     — created, being worked on
 *  - `reopened`  — was completed, then reopened; its items are archived, so the
 *                  transactions it had locked are free again
 *  - `completed` — finalized; items snapshotted, matched transactions cleared
 */
export const RECONCILIATION_STATUSES = ['draft', 'reopened', 'completed'] as const
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number]

export function isReconciliationStatus(value: string): value is ReconciliationStatus {
  return (RECONCILIATION_STATUSES as readonly string[]).includes(value)
}

/** Tone is decoration only — every surface shows the status as text as well. */
export const RECONCILIATION_STATUS_TONE: Record<ReconciliationStatus, BadgeTone> = {
  draft: 'neutral',
  reopened: 'warning',
  completed: 'positive',
}

/**
 * A completed reconciliation is read-only.
 *
 * `complete_account_reconciliation` returns early for an already-completed row,
 * `confirm_statement_match` is blocked by the item lock it snapshotted, and
 * `guard_reconciled_transaction` rejects edits to the transactions it cleared.
 * The UI mirrors that; it does not invent it.
 */
export function isReconciliationReadOnly(status: string): boolean {
  return status === 'completed'
}

/** Only a completed reconciliation can be reopened — and only the latest one
 *  (`reopen_account_reconciliation` refuses when a later completed row exists). */
export function canReopen(status: string): boolean {
  return status === 'completed'
}

/** Statement-line statuses, as stored. `suggested` is still an OPEN line. */
export const RECONCILE_LINE_STATUSES = [
  'unmatched',
  'suggested',
  'matched',
  'created',
  'ignored',
] as const
export type ReconcileLineStatus = (typeof RECONCILE_LINE_STATUSES)[number]

export const RECONCILE_LINE_STATUS_TONE: Record<ReconcileLineStatus, BadgeTone> = {
  unmatched: 'neutral',
  suggested: 'primary',
  matched: 'positive',
  created: 'positive',
  ignored: 'warning',
}

/** A line that still needs a decision. The same predicate
 *  `complete_account_reconciliation` counts before it will finalize. */
export function isLineOpen(status: string): boolean {
  return status === 'unmatched' || status === 'suggested'
}

/**
 * What a user may do to one line, given the line's own status and whether the
 * reconciliation is read-only.
 *
 * `confirm` covers the propose→confirm pair the existing flow already performs
 * as one user action; `split` opens the allocation editor
 * (`confirm_statement_allocations`); `unconfirm` reverses a confirmed match
 * (`unconfirm_statement_match`).
 *
 * **F-9b-2 remains open and deferred to Gate 11**: `ignore` and `restore` still
 * write `bank_statement_lines.status` straight through PostgREST rather than
 * through an RPC. Gate 9b-c-a presents and guards them; it does not change that
 * contract, add an RPC, or extend their semantics.
 */
export interface LinePermissions {
  confirm: boolean
  split: boolean
  unconfirm: boolean
  ignore: boolean
  restore: boolean
  createTransaction: boolean
}

export const NO_LINE_PERMISSIONS: LinePermissions = {
  confirm: false,
  split: false,
  unconfirm: false,
  ignore: false,
  restore: false,
  createTransaction: false,
}

export function linePermissions(status: string, readOnly: boolean): LinePermissions {
  if (readOnly) return NO_LINE_PERMISSIONS
  const open = isLineOpen(status)
  return {
    confirm: open,
    split: open || status === 'matched',
    // A line whose transaction the line itself created cannot be unmatched
    // without deleting that transaction, so `created` keeps no unconfirm.
    unconfirm: status === 'matched',
    ignore: open,
    restore: status === 'ignored',
    createTransaction: open,
  }
}

/** The filters the line list offers, and which statuses each covers. */
export const RECONCILE_LINE_FILTERS = ['all', 'open', 'matched', 'ignored'] as const
export type ReconcileLineFilter = (typeof RECONCILE_LINE_FILTERS)[number]

export function lineMatchesFilter(status: string, filter: ReconcileLineFilter): boolean {
  switch (filter) {
    case 'open':
      return isLineOpen(status)
    case 'matched':
      return status === 'matched' || status === 'created'
    case 'ignored':
      return status === 'ignored'
    case 'all':
    default:
      return true
  }
}

/**
 * The one breakpoint at which the reconcile surface splits into a line list
 * plus a candidate inspector.
 *
 * MEASURED, not assumed, from the real shell: `main` is `max-w-6xl` (1152px)
 * and `mx-auto`, the sidebar is `w-64` (256px) from `lg` up, and the padding is
 * `lg:ps-8` (32px) plus the `--fab-gutter` (104px, Gate 9a.1).
 *
 *   content(W) = min(W − 256, 1152) − 136
 *
 *   | viewport | content | list beside a 352px inspector + 24px gap |
 *   |----------|---------|------------------------------------------|
 *   | 1024     | 632px   | 256px — unusable                         |
 *   | 1280     | 888px   | 512px — works                            |
 *   | 1366     | 974px   | 598px                                    |
 *   | 1440     | 1016px  | 640px                                    |
 *
 * The split therefore needs 352 + 24 + ~360 = ~736px of content, which first
 * exists at 1280. Below it the surface is a single vertical flow — the list,
 * then the selected line's inspector — so a phone never gets a two-pane layout
 * it cannot show. Verified geometrically in Chromium at all eight widths.
 */
export const RECONCILE_SPLIT_QUERY = '(min-width: 1280px)'
export const RECONCILE_LIST_CLASS = 'flex flex-col gap-3'
export const RECONCILE_INSPECTOR_CLASS = 'flex flex-col gap-3'
/**
 * The single column must be `minmax(0,1fr)` too, not the implicit `auto`.
 * A grid track sized `auto` is max-content, so a long row pushes the track
 * wider than the viewport and the whole page scrolls sideways — measured at
 * 390px, where the list track reached 486px inside a 390px viewport.
 */
export const RECONCILE_SPLIT_GRID_CLASS =
  'grid gap-6 grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_22rem]'

/** How many suggestions a line shows before the inspector is needed. */
export const INLINE_SUGGESTION_LIMIT = 1

/** How many candidates the inspector lists. Display only — the engine still
 *  scores every candidate it was given. */
export const INSPECTOR_CANDIDATE_LIMIT = 8
