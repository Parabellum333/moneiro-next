// Etapa 6B.1 — lemon-squeezy-webhook Edge Function. Server-to-server only:
// no CORS headers of any kind (never a wildcard origin), POST only,
// verify_jwt=false for this function specifically (supabase/config.toml) —
// authentication is EXCLUSIVELY the Lemon Squeezy HMAC-SHA256 signature over
// the raw request body, verified by the shared handler below before
// anything else happens (in particular, before any JSON.parse).
//
// Thin entrypoint, same architecture as fx-rates (Security Gate 5S.7c.1b):
// every real decision (signature/structure/allowlist validation, event
// routing) lives in handleLemonSqueezyWebhook()
// (src/features/billing/webhookHandler.ts), imported directly — production
// and webhookHandler.test.ts run the identical function. This file only:
// reads the raw body exactly once, reads headers/env, wires the
// service_role RPC call, and maps the handler's result to an HTTP response.
//
// Never logs the raw body, the signing secret, an email/name/card detail, or
// a Lemon Squeezy portal/checkout URL. Never sends an outbound request to
// Lemon Squeezy — the only outbound call this function makes is the local
// Postgres RPC via the Supabase client.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleLemonSqueezyWebhook } from '../../../src/features/billing/webhookHandler.ts'
import type { SanitizedWebhookCall, WebhookConfig } from '../../../src/features/billing/webhookHandler.ts'

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function parseVariantIds(raw: string | undefined): Set<string> | undefined {
  if (!raw) return undefined
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  return ids.length > 0 ? new Set(ids) : undefined
}

function parseExpectTestMode(raw: string | undefined): boolean | undefined {
  if (raw === 'true') return true
  if (raw === 'false') return false
  return undefined // absent or any other value -> fail closed (WebhookConfig treats undefined as invalid)
}

function readConfig(): WebhookConfig {
  return {
    secret: Deno.env.get('LEMON_SQUEEZY_WEBHOOK_SECRET') || undefined,
    storeId: Deno.env.get('LEMON_SQUEEZY_STORE_ID') || undefined,
    allowedVariantIds: parseVariantIds(Deno.env.get('LEMON_SQUEEZY_PRO_VARIANT_IDS')),
    expectTestMode: parseExpectTestMode(Deno.env.get('LEMON_SQUEEZY_EXPECT_TEST_MODE')),
    // Etapa 7C.2b — a DIFFERENT secret from LEMON_SQUEEZY_WEBHOOK_SECRET
    // above, never reused. Missing is not fail-closed for this webhook (see
    // WebhookConfig's own doc comment) — it only disables the tombstone
    // lookup, not signature verification.
    tombstoneSecret: Deno.env.get('MONEIRO_DELETION_TOMBSTONE_SECRET') || undefined,
  }
}

Deno.serve(async (req: Request) => {
  try {
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

    // Raw text, read exactly once, BEFORE any JSON.parse — the shared
    // handler verifies the HMAC signature over these exact bytes first.
    const rawBody = await req.text()
    const signature = req.headers.get('X-Signature') ?? req.headers.get('x-signature')
    const eventName = req.headers.get('X-Event-Name') ?? req.headers.get('x-event-name')

    const config = readConfig()

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    const processWebhook = async (call: SanitizedWebhookCall): Promise<string> => {
      const { data, error } = await admin.rpc('process_lemon_squeezy_webhook', {
        p_ls_signature: call.lsSignature,
        p_event_name: call.eventName,
        p_resource_type: call.resourceType,
        p_resource_id: call.resourceId,
        p_test_mode: call.testMode,
        p_payload: call.payload,
      })
      if (error) throw error
      return data as string
    }

    const result = await handleLemonSqueezyWebhook(rawBody, signature, eventName, config, { processWebhook })

    switch (result.httpStatus) {
      case 500:
        // Generic body regardless of the specific internal reason
        // (missing_secret / config_invalid / processing_failed) — never
        // hints at which one to a caller.
        return json({ error: 'internal_error' }, 500)
      case 401:
        // Generic body regardless of the specific internal reason
        // (missing/malformed/mismatched signature) — never confirms which.
        return json({ error: 'unauthorized' }, 401)
      case 413:
        return json({ error: 'payload_too_large' }, 413)
      case 400:
        return json({ error: result.reason }, 400)
      case 200:
        return json({ outcome: result.outcome }, 200)
    }
  } catch (e) {
    // Server-side only (never in the response, never the raw body/secret/
    // event details): the bare error message, for ops visibility.
    console.error('[lemon-squeezy-webhook] unhandled error:', e instanceof Error ? e.message : String(e))
    return json({ error: 'internal_error' }, 500)
  }
})
