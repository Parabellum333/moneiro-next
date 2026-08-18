import { useCallback, useRef, useState } from 'react'

/**
 * Premium 1.0 Gate 9b-c-a — one write at a time, per surface.
 *
 * A double click on Confirm or Finalize must not issue two mutations. React
 * Query's `isPending` is not enough on its own: it flips on a re-render, and
 * two clicks in the same tick both read the pre-render value. This holds the
 * flag in a REF, so the second call sees it synchronously and is dropped.
 *
 * What this does and does not prove:
 *
 *  - It prevents a second CLIENT request while one is in flight. That is a UI
 *    guarantee, tested in `reconcileConcurrency.test.tsx`.
 *  - It is NOT a distributed lock. Two tabs, two devices or a retry after a
 *    timeout can still reach the server twice. That case is handled where it
 *    has to be — in the database: `confirm_statement_match` and
 *    `complete_account_reconciliation` both `select … for update` and return
 *    early when the row is already in the target state, and
 *    `account_reconciliations.client_request_id` is UNIQUE.
 *  - It says nothing about real PostgreSQL concurrency, which cannot be
 *    demonstrated without an executable database.
 *
 * `context` describes the in-flight call so a surface can disable exactly the
 * controls that belong to it rather than freezing the whole page.
 */
export interface SingleFlight<TContext> {
  /** True while a call is in flight. */
  pending: boolean
  /** What is in flight, or null. */
  context: TContext | null
  /**
   * Runs `task` unless one is already running, in which case the call is
   * dropped and `false` is returned. Always clears the flag, including on
   * failure, so a rejected write never wedges the surface.
   */
  run: (task: () => Promise<void>, context?: TContext) => Promise<boolean>
}

export function useSingleFlight<TContext = void>(): SingleFlight<TContext> {
  const inFlight = useRef(false)
  const [pending, setPending] = useState(false)
  const [context, setContext] = useState<TContext | null>(null)

  const run = useCallback(async (task: () => Promise<void>, nextContext?: TContext) => {
    // Read and set synchronously: two clicks in the same tick must not both
    // pass this gate, which a state-based check cannot guarantee.
    if (inFlight.current) return false
    inFlight.current = true
    setPending(true)
    setContext((nextContext ?? null) as TContext | null)
    try {
      await task()
      return true
    } finally {
      inFlight.current = false
      setPending(false)
      setContext(null)
    }
  }, [])

  return { pending, context, run }
}
