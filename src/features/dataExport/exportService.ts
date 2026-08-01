import { FunctionsHttpError } from '@supabase/supabase-js'
import { getSupabaseClient } from '@/lib/supabase/client'

/**
 * Etapa 7C.1 — frontend access to the export-household Edge Function.
 * Mirrors checkoutService.ts's own pattern: `functions.invoke()` attaches
 * the caller's own Supabase session JWT automatically — this module never
 * reads or forwards a token itself, and never sends a household id or any
 * other body (the handler derives the household entirely server-side).
 */

export type ExportErrorReason = 'not_owner' | 'unauthorized' | 'export_too_large' | 'generic'

export type ExportOutcome =
  | { status: 'ok'; blob: Blob; filename: string }
  | { status: 'error'; reason: ExportErrorReason }

const EXPORT_REASONS = new Set<ExportErrorReason>(['not_owner', 'unauthorized', 'export_too_large'])
const DEFAULT_FILENAME = 'moneiro-export.zip'

/** Same pattern as checkoutService.ts's readErrorReason — never a raw/internal message. */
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

function extractFilename(contentDisposition: string | null): string {
  if (!contentDisposition) return DEFAULT_FILENAME
  const match = /filename="([^"]+)"/.exec(contentDisposition)
  return match?.[1] || DEFAULT_FILENAME
}

export async function exportHousehold(): Promise<ExportOutcome> {
  const { data, error, response } = await getSupabaseClient().functions.invoke('export-household', {
    method: 'POST',
  })
  if (error) {
    const reason = await readErrorReason(error)
    return {
      status: 'error',
      reason: reason && EXPORT_REASONS.has(reason as ExportErrorReason) ? (reason as ExportErrorReason) : 'generic',
    }
  }
  if (!(data instanceof Blob)) return { status: 'error', reason: 'generic' }
  return { status: 'ok', blob: data, filename: extractFilename(response?.headers.get('Content-Disposition') ?? null) }
}

/**
 * Triggers a local-only browser download. `URL.createObjectURL` produces a
 * `blob:` URL scoped to this tab/session only — never a public or
 * server-persisted URL — and is revoked immediately after the click, so it
 * cannot outlive this one download.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
