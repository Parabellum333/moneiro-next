import { FunctionsHttpError } from '@supabase/supabase-js'
import { getSupabaseClient } from '@/lib/supabase/client'
import type { DeletionEligibilityBody, DeletionEligibilityReason } from './deletionEligibilityHandler'

/**
 * Etapa 7C.2a — frontend access to the account-deletion-status Edge
 * Function. Mirrors exportService.ts's/checkoutService.ts's own pattern:
 * `functions.invoke()` attaches the caller's own Supabase session JWT
 * automatically — this module never reads or forwards a token itself, and
 * never sends a household id or any other body (the handler derives
 * everything server-side).
 */

export type { DeletionEligibilityReason }

export type DeletionEligibility = DeletionEligibilityBody

export type DeletionEligibilityOutcome =
  | { status: 'ok'; result: DeletionEligibility }
  | { status: 'error'; reason: 'unauthorized' | 'generic' }

/** Same pattern as checkoutService.ts's/exportService.ts's readErrorReason — never a raw/internal message. */
async function readErrorReason(error: unknown): Promise<string | null> {
  if (!(error instanceof FunctionsHttpError)) return null
  try {
    const body: unknown = await error.context.json()
    if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
      return (body as { error: string }).error
    }
  } catch {
    // Non-JSON or already-consumed body — generic fallback below.
  }
  return null
}

export async function getDeletionEligibility(): Promise<DeletionEligibilityOutcome> {
  const { data, error } = await getSupabaseClient().functions.invoke('account-deletion-status', {
    method: 'POST',
  })
  if (error) {
    const reason = await readErrorReason(error)
    return { status: 'error', reason: reason === 'unauthorized' ? 'unauthorized' : 'generic' }
  }
  if (!data || typeof data !== 'object') return { status: 'error', reason: 'generic' }
  return { status: 'ok', result: data as DeletionEligibility }
}
