import { useState } from 'react'
import { AllocationEditorModal } from '@/features/reconciliation/components/AllocationEditorModal'
import type { MatchCandidate } from '@/features/reconciliation/domain/statementMatchingEngine'
import type { BankStatementLineRow } from '@/lib/supabase/database.types'

/**
 * DEV / e2e ONLY harness (never in production builds). Mounts the REAL
 * many-to-many allocation editor with in-memory data so the Playwright spec can
 * exercise the exact component + exact allocation math (validation, totals,
 * over-allocation, candidate filtering). The atomic RPC itself is covered by
 * pgTAP + live DB checks — this harness never touches the network.
 */

const LINE = {
  id: 'line-1',
  account_id: 'acc1',
  currency: 'RON',
  balance_delta: 100,
  description: 'Bundle payment',
  merchant: null,
  booking_date: '2026-07-23',
  is_archived: false,
  status: 'unmatched',
} as unknown as BankStatementLineRow

const CANDIDATES: MatchCandidate[] = [
  { transaction_id: 't60', account_id: 'acc1', currency: 'RON', effect: '60', occurred_at: '2026-07-23', description: 'Part 60', merchant: null, already_reconciled: false },
  { transaction_id: 't40', account_id: 'acc1', currency: 'RON', effect: '40', occurred_at: '2026-07-23', description: 'Part 40', merchant: null, already_reconciled: false },
  { transaction_id: 't50', account_id: 'acc1', currency: 'RON', effect: '50', occurred_at: '2026-07-23', description: 'Part 50', merchant: null, already_reconciled: false },
  { transaction_id: 't30', account_id: 'acc1', currency: 'RON', effect: '30', occurred_at: '2026-07-23', description: 'Part 30', merchant: null, already_reconciled: false },
  { transaction_id: 'topp', account_id: 'acc1', currency: 'RON', effect: '-20', occurred_at: '2026-07-23', description: 'Opposite sign', merchant: null, already_reconciled: false },
  { transaction_id: 'teur', account_id: 'acc1', currency: 'EUR', effect: '30', occurred_at: '2026-07-23', description: 'Euro transaction', merchant: null, already_reconciled: false },
  { transaction_id: 'trec', account_id: 'acc1', currency: 'RON', effect: '25', occurred_at: '2026-07-23', description: 'Reconciled transaction', merchant: null, already_reconciled: true },
]

export function AllocationEditorHarness() {
  const [open, setOpen] = useState(true)
  return (
    <div style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>Allocation editor harness</h1>
      {!open && <p data-testid="editor-closed">closed</p>}
      <button type="button" data-testid="reopen" onClick={() => setOpen(true)}>reopen</button>
      <AllocationEditorModal
        open={open}
        onClose={() => setOpen(false)}
        line={LINE}
        candidates={CANDIDATES}
        initialAllocations={[]}
      />
    </div>
  )
}
