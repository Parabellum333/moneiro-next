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
// Deliberately stateless — no shared/module-level mutable state, since the
// test never needs to configure it out-of-band. It always answers a real
// Frankfurter v2 response shape, EXCEPT when the requested quote currency is
// the literal string "XXX" (ISO 4217's reserved "no currency" code — never a
// real one), in which case it returns a synthetic upstream failure. The test
// controls success/failure purely by which pair it asks fx-rates to resolve.
Deno.serve((req: Request) => {
  const url = new URL(req.url)
  const match = url.pathname.match(/\/rate\/([A-Za-z]{3})\/([A-Za-z]{3})/)
  if (!match) return new Response(JSON.stringify({ status: 404, message: 'not found' }), { status: 404 })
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
