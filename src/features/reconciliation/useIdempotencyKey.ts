import { useCallback, useRef } from 'react'

/**
 * Premium 1.0 Gate 9b-c-a — one idempotency key per INTENT, not per call.
 *
 * `create_account_reconciliation` deduplicates on
 * `account_reconciliations.client_request_id`, which is UNIQUE. That guarantee
 * only helps if a RETRY of the same intent presents the SAME key — and the
 * service used to mint `crypto.randomUUID()` inside itself, on every call, so a
 * retry after an ambiguous failure (timeout, dropped response, the request that
 * actually succeeded but never answered) was a brand-new request as far as the
 * index was concerned, and created a second reconciliation.
 *
 * This holds the key against a SIGNATURE of the intent:
 *
 *  - the same intent retried → the same key, so the database collapses the
 *    duplicate instead of creating one;
 *  - a different intent (any business field changed) → a new key, because it is
 *    genuinely a different request;
 *  - a confirmed success, or an explicit abandon → the key is released, so the
 *    next intent starts fresh.
 *
 * It deliberately does NOT retry anything by itself. A blind automatic retry
 * would hide the failure it is meant to survive; this only makes the retry the
 * USER chooses safe.
 *
 * The key lives in a ref, so two clicks in the same tick observe the same value
 * — the same reason `useSingleFlight` keeps its flag in a ref.
 */
export interface IdempotencyKey {
  /**
   * The key for this intent. Stable while the signature is unchanged, so
   * calling it twice for the same intent returns the same value.
   */
  keyFor: (signature: string) => string
  /** Releases the key after a confirmed success or an explicit abandon. */
  release: () => void
  /** The key currently held, or null. Exposed for tests and diagnostics. */
  current: () => { signature: string; key: string } | null
}

export function useIdempotencyKey(newId: () => string = () => crypto.randomUUID()): IdempotencyKey {
  const held = useRef<{ signature: string; key: string } | null>(null)

  const keyFor = useCallback(
    (signature: string) => {
      if (held.current && held.current.signature === signature) return held.current.key
      const key = newId()
      held.current = { signature, key }
      return key
    },
    [newId],
  )

  const release = useCallback(() => {
    held.current = null
  }, [])

  const current = useCallback(() => held.current, [])

  return { keyFor, release, current }
}

/**
 * A stable signature for a create-reconciliation intent.
 *
 * Every field the RPC receives is in it, so two intents that differ in ANY
 * business value are different intents; and the order is fixed, so the same
 * intent always produces the same string.
 */
export function reconciliationIntentSignature(input: {
  accountId: string
  openingBalance: string
  closingBalance: string
  periodStart: string | null
  periodEnd: string | null
  importId: string | null
  note: string | null
}): string {
  return [
    input.accountId,
    input.openingBalance,
    input.closingBalance,
    input.periodStart ?? '',
    input.periodEnd ?? '',
    input.importId ?? '',
    input.note ?? '',
  ].join('|')
}
