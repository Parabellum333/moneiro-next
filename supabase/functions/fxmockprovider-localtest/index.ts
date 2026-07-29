// Security Gate 5S.7c.1b — LOCAL-TEST-ONLY mock Frankfurter provider.
//
// Never deploy this function. It exists solely so security-tests-fx/fxEdgeLocal
// .test.ts can point fx-rates' FX_PROVIDER_BASE_URL at something reachable —
// a Node HTTP server on the host's 127.0.0.1 is NOT reachable from inside the
// Supabase local edge-runtime's Docker container (confirmed empirically while
// building this suite), but a sibling function IS, via the edge-runtime's own
// internal loopback listener. fx-rates' own resolveProviderBaseUrl() guard
// (see supabase/functions/fx-rates/index.ts) still only ever accepts a
// 127.0.0.1 override — this function is what makes that literal, genuine
// loopback address actually reachable in a local test run.
//
// Security Gate 5S.7c.1d — an audit (5S.7c.1c) found this function had NO
// runtime defense of its own: `supabase functions deploy` (bare, no function
// name) deploys every function under supabase/functions/, and this one
// carries `verify_jwt = false` (supabase/config.toml) because it is called
// unauthenticated, server-to-server, by fx-rates itself. Combined, an
// accidental bare deploy would have made this a public, unauthenticated
// endpoint. It now processes NOTHING — not even far enough to look like an
// FX mock — unless ALL of the following hold, checked before any payload or
// provider-response logic runs:
//   1. FX_LOCAL_TEST_MODE === '1' in THIS function's own environment (never
//      set outside a deliberate `supabase functions serve --env-file ...`
//      run — see security-tests-fx/fxEdgeLocal.test.ts);
//   2. FX_LOCAL_MOCK_TOKEN is present in that same environment — generated
//      fresh, per test run, by the test harness. There is no default,
//      fallback, or hardcoded token anywhere in this file: if the env var is
//      absent, there is nothing to compare against, so the request is
//      refused, full stop;
//   3. that token is at least MIN_TOKEN_LENGTH characters — a coarse proxy
//      for "this was really generated," not a real entropy measurement;
//   4. the INCOMING REQUEST carries the identical value in a dedicated
//      internal header (TOKEN_HEADER) — never a query string, URL segment,
//      or body field, all of which are far more likely to be logged, cached,
//      or proxied than a header only fx-rates itself ever sets.
// Any other case returns a bare, generic 404 — it never reveals that this is
// a mock, never processes the payload, never runs the provider-response
// logic below, never echoes an env var or the token (not even on failure),
// and never falls back to any default token.
const MIN_TOKEN_LENGTH = 32
const TOKEN_HEADER = 'x-moneiro-local-fx-token'

/**
 * Not perfectly constant-time (the length check short-circuits before the
 * loop), but this compares a per-run ephemeral local-dev token, not a
 * production secret under a real network-timing threat model — this avoids
 * the obvious "return the instant a character differs" leak without
 * over-engineering a fixed-length-hash comparison for a value that only ever
 * lives for the duration of one local test run.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function notFound(): Response {
  return new Response(JSON.stringify({ status: 404, message: 'not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve((req: Request) => {
  if (Deno.env.get('FX_LOCAL_TEST_MODE') !== '1') return notFound()
  const serverToken = Deno.env.get('FX_LOCAL_MOCK_TOKEN')
  if (!serverToken || serverToken.length < MIN_TOKEN_LENGTH) return notFound()
  const requestToken = req.headers.get(TOKEN_HEADER)
  if (!requestToken || !timingSafeEqual(requestToken, serverToken)) return notFound()

  // Deliberately stateless below this point — no shared/module-level
  // mutable state, since the test never needs to configure it out-of-band.
  // Always answers a real Frankfurter v2 response shape, EXCEPT when the
  // requested quote currency is the literal string "XXX" (ISO 4217's
  // reserved "no currency" code — never a real one), in which case it
  // returns a synthetic upstream failure. The test controls success/failure
  // purely by which pair it asks fx-rates to resolve.
  const url = new URL(req.url)
  const match = url.pathname.match(/\/rate\/([A-Za-z]{3})\/([A-Za-z]{3})/)
  if (!match) return notFound()
  const base = match[1]!.toUpperCase()
  const quote = match[2]!.toUpperCase()
  if (quote === 'XXX') {
    return new Response(JSON.stringify({ error: 'synthetic local-test provider failure' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const date = url.searchParams.get('date') ?? new Date().toISOString().slice(0, 10)
  return new Response(JSON.stringify({ date, base, quote, rate: 1.2345 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
