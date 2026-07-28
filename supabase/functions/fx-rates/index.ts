// Etapa 3C.6 (+ hotfix 3C.6a: Frankfurter v2) — fx-rates edge function. The ONLY
// writer of public.fx_rates (service role). Requires an authenticated user, reads
// the cache first, calls Frankfurter v2 (/rate/{base}/{quote}) at most once per
// source on a miss — the preferred source then, only for a coverage gap, the
// global blend — is idempotent + concurrency-safe, backfills up to 7 days for
// weekends/holidays, never returns a future rate, and NEVER sends any
// personal/financial data to the provider (only the pair, date and provider
// filter). This ports the pure, unit-tested logic in
// src/features/fx/{edgeHandler,provider,sources,dates}.ts. Real provider calls
// are additionally capped at 60/user/rolling-hour via the atomic
// consume_fx_provider_quota() Postgres function (Security Gate 5S.7c.1) —
// cache hits and cooldown-skipped attempts never consume quota.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/
function isValidIsoDate(iso: string): boolean {
  if (!ISO_RE.test(iso)) return false
  const [y, m, d] = iso.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1) return false
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
}
function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const yy = m <= 2 ? y - 1 : y
  const era = Math.floor((yy >= 0 ? yy : yy - 399) / 400)
  const yoe = yy - era * 400
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}
function daysBetween(a: string, b: string): number { return dayNumber(a) - dayNumber(b) }
function addDays(iso: string, delta: number): string {
  const z = dayNumber(iso) + delta + 719468
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const y = yoe + era * 400
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp + (mp < 10 ? 3 : -9)
  const yr = m <= 2 ? y + 1 : y
  return `${String(yr).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
const isFutureDate = (iso: string, today: string) => daysBetween(iso, today) > 0

type Source = 'NBM' | 'ECB' | 'FRANKFURTER_BLEND'
const ECB = new Set(['EUR', 'USD', 'JPY', 'BGN', 'CZK', 'DKK', 'GBP', 'HUF', 'PLN', 'RON', 'SEK', 'CHF', 'ISK', 'NOK', 'TRY', 'AUD', 'BRL', 'CAD', 'CNY', 'HKD', 'IDR', 'ILS', 'INR', 'KRW', 'MXN', 'MYR', 'NZD', 'PHP', 'SGD', 'THB', 'ZAR'])
const ecbCovers = (b: string, q: string) => ECB.has(b) && ECB.has(q)
const nbmCovers = (b: string, q: string) => b === 'MDL' || q === 'MDL'
function chooseSource(b: string, q: string, residency: string): Source {
  if (residency === 'MD' && nbmCovers(b, q)) return 'NBM'
  if (ecbCovers(b, q)) return 'ECB'
  return 'FRANKFURTER_BLEND'
}
const providerFilterFor = (s: Source) => (s === 'ECB' ? 'ECB' : s === 'NBM' ? 'NBM' : null)
const rateKindFor = (s: Source) => (s === 'FRANKFURTER_BLEND' ? 'blended_reference' : 'official_reference')

const cc = (c: string) => c.trim().toUpperCase().replace(/[^A-Z]/g, '')
// Frankfurter v2: GET /v2/rate/{base}/{quote}?date=YYYY-MM-DD[&providers=ECB|NBM]
function buildProviderUrl(base: string, quote: string, date: string, source: Source, baseUrl: string): string {
  const params = new URLSearchParams({ date })
  const f = providerFilterFor(source)
  if (f) params.set('providers', f)
  return `${baseUrl.replace(/\/$/, '')}/rate/${cc(base)}/${cc(quote)}?${params.toString()}`
}
// Lossless: extract the exact lexical rate from the v2 body's "rate" field. Error
// bodies ({"status":404|422,...}) and pair mismatches yield null (no invented rate).
function parseFrankfurterRate(rawText: string, quote: string): { rate: string; effectiveDate: string } | null {
  if (/"status"\s*:\s*\d/.test(rawText)) return null
  const quoteMatch = rawText.match(/"quote"\s*:\s*"([A-Za-z]{3})"/)
  if (quoteMatch && quoteMatch[1].toUpperCase() !== cc(quote)) return null
  const dateMatch = rawText.match(/"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/)
  const rateMatch = rawText.match(/"rate"\s*:\s*(-?\d+(?:\.\d+)?)/)
  if (!dateMatch || !rateMatch) return null
  const rate = rateMatch[1]
  if (!/^\d+(\.\d+)?$/.test(rate) || /^0+(\.0+)?$/.test(rate)) return null
  return { rate, effectiveDate: dateMatch[1] }
}

const STALE_DAYS = 3
const BACKFILL_DAYS = 7
const MAX_HISTORY_DAYS = 3660
const ISO_CCY = /^[A-Z]{3}$/
const json = (body: unknown, status = 200, extraHeaders?: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } })

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'unauthorized' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const providerBase = Deno.env.get('FX_PROVIDER_BASE_URL') ?? 'https://api.frankfurter.dev/v2'
  const cooldownSeconds = Number(Deno.env.get('FX_PROVIDER_COOLDOWN_SECONDS') ?? '3600')

  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return json({ error: 'unauthorized' }, 401)

  let body: { base?: string; quote?: string; date?: string; residency?: string; source?: string }
  try {
    const text = await req.text()
    if (text.length > 512) return json({ error: 'payload_too_large' }, 413)
    body = JSON.parse(text || '{}')
  } catch {
    return json({ error: 'invalid_body' }, 400)
  }

  const base = (body.base ?? '').toUpperCase()
  const quote = (body.quote ?? '').toUpperCase()
  const date = body.date ?? ''
  if (!ISO_CCY.test(base) || !ISO_CCY.test(quote)) return json({ status: 'invalid', code: 'invalid_currency' }, 400)
  if (base === quote) return json({ status: 'identity', rate: '1' })
  if (!isValidIsoDate(date)) return json({ status: 'invalid', code: 'invalid_date' }, 400)
  const today = new Date().toISOString().slice(0, 10)
  if (isFutureDate(date, today)) return json({ status: 'invalid', code: 'future_date' }, 400)
  if (daysBetween(today, date) > MAX_HISTORY_DAYS) return json({ status: 'invalid', code: 'date_out_of_range' }, 400)

  const source = body.source && body.source !== 'AUTO' && ['NBM', 'ECB', 'FRANKFURTER_BLEND'].includes(body.source)
    ? (body.source as Source)
    : chooseSource(base, quote, body.residency === 'MD' ? 'MD' : 'OTHER')

  const admin = createClient(supabaseUrl, serviceKey)

  // Security Gate 5S.7c.1 — atomic per-user quota for real Frankfurter calls
  // (max 60/hour, enforced in Postgres). `user.id` is always the identity
  // verified above via auth.getUser() — never a value read from the request
  // body. Called immediately before each real provider fetch attempt, so a
  // cache hit or a cooldown-skipped attempt never consumes quota. A failed
  // check fails closed (the caller returns 503 without calling the provider);
  // no SQL/error detail is ever included in the response.
  const consumeProviderQuota = async (): Promise<{ allowed: boolean; retryAfterSeconds: number } | null> => {
    const { data, error } = await admin.rpc('consume_fx_provider_quota', { p_user_id: user.id })
    const row = data?.[0] as { allowed: boolean; remaining: number; retry_after_seconds: number } | undefined
    if (error || !row) return null
    return { allowed: row.allowed, retryAfterSeconds: row.retry_after_seconds }
  }

  const SEL = 'id, base_currency, quote_currency, source, rate_kind, rate::text, rate_date, provider_effective_date, is_stale, provider_key'
  type Row = { id: string; base_currency: string; quote_currency: string; source: Source; rate_kind: string; rate: string; rate_date: string; provider_effective_date: string; is_stale: boolean; provider_key: string | null }

  // The result reflects the REAL source that served the rate (a blend fallback
  // reports FRANKFURTER_BLEND, never the preferred source it stood in for).
  const okResult = (r: Row, warnings: string[], externalCalls: number) => {
    const effectiveDate = r.provider_effective_date
    const staleDays = Math.max(0, daysBetween(date, effectiveDate))
    const w = [...warnings]
    if (staleDays > STALE_DAYS && !w.includes('stale_rate')) w.push('stale_rate')
    return json({ status: 'ok', rate: r.rate, base, quote, source: r.source, rateKind: r.rate_kind, requestedDate: date, effectiveDate, staleDays, isReference: true, fxRateId: r.id, provider: r.provider_key ?? undefined, warnings: w, externalCalls })
  }
  const getCached = async (src: Source) =>
    (await admin.from('fx_rates').select(SEL).eq('base_currency', base).eq('quote_currency', quote).eq('source', src).eq('rate_date', date).maybeSingle()).data as Row | null
  const getBackfill = async (src: Source) =>
    (await admin.from('fx_rates').select(SEL).eq('base_currency', base).eq('quote_currency', quote).eq('source', src).lte('rate_date', date).gte('rate_date', addDays(date, -BACKFILL_DAYS)).order('rate_date', { ascending: false }).limit(1).maybeSingle()).data as Row | null

  // 1. Exact cache hit (preferred, then blend for an ECB-coverage-gap pair).
  const cached = await getCached(source)
  if (cached) return okResult(cached, [], 0)
  if (source === 'ECB') {
    const bc = await getCached('FRANKFURTER_BLEND')
    if (bc) return okResult(bc, [], 0)
  }

  const syncRow = await admin.from('fx_sync_state').select('last_attempt_at, last_status').eq('base_currency', base).eq('quote_currency', quote).eq('source', source).maybeSingle()
  const inCooldown = syncRow.data && (syncRow.data.last_status === 'error' || syncRow.data.last_status === 'missing') && (Date.now() - Date.parse(syncRow.data.last_attempt_at)) / 1000 < cooldownSeconds
  const recordSync = (status: string, effectiveDate?: string) =>
    admin.from('fx_sync_state').upsert({ base_currency: base, quote_currency: quote, source, last_attempt_at: new Date().toISOString(), last_status: status, last_effective_date: effectiveDate ?? null }, { onConflict: 'base_currency,quote_currency,source' })

  let externalCalls = 0
  if (!inCooldown) {
    // Preferred source, then the blend as a coverage fallback. A transport outage
    // stops the loop (never overwrite a valid cached rate); a coverage gap
    // (404/422/parse miss) falls through to the next source.
    const attempts: Source[] = source === 'FRANKFURTER_BLEND' ? ['FRANKFURTER_BLEND'] : [source, 'FRANKFURTER_BLEND']
    let outage = false
    for (const src of attempts) {
      if (src !== source) {
        const bc = await getCached(src)
        if (bc) { await recordSync('missing'); return okResult(bc, [], externalCalls) }
      }

      // Consume one quota unit for this real attempt — see consumeProviderQuota above.
      const quota = await consumeProviderQuota()
      if (quota === null) return json({ error: 'rate_limit_unavailable' }, 503)
      if (!quota.allowed) return json({ error: 'rate_limited' }, 429, { 'Retry-After': String(quota.retryAfterSeconds) })

      externalCalls++
      let resp: { ok: boolean; status: number; text: string }
      try {
        const r = await fetch(buildProviderUrl(base, quote, date, src, providerBase), { headers: { Accept: 'application/json' } })
        resp = { ok: r.ok, status: r.status, text: await r.text() }
      } catch {
        resp = { ok: false, status: 0, text: '' }
      }
      if (!resp.ok && (resp.status === 0 || resp.status >= 500)) { outage = true; break }
      if (resp.ok) {
        const parsed = parseFrankfurterRate(resp.text, quote)
        if (parsed && !isFutureDate(parsed.effectiveDate, today)) {
          const staleDays = Math.max(0, daysBetween(date, parsed.effectiveDate))
          await admin.from('fx_rates').upsert(
            { base_currency: base, quote_currency: quote, source: src, rate_kind: rateKindFor(src), rate: parsed.rate, rate_date: date, provider_effective_date: parsed.effectiveDate, is_stale: staleDays > STALE_DAYS, provider_key: `frankfurter:${src}` },
            { onConflict: 'base_currency,quote_currency,rate_date,source', ignoreDuplicates: true },
          )
          await recordSync('ok', parsed.effectiveDate)
          const row = await getCached(src)
          if (row) return okResult(row, [], externalCalls)
        }
      }
      // Coverage gap for `src` → try the next source.
    }
    await recordSync(outage ? 'error' : 'missing')
  }

  // 2. Miss / outage / cooldown → last cached rate in the window (preferred, then blend).
  const prev = (await getBackfill(source)) ?? (source !== 'FRANKFURTER_BLEND' ? await getBackfill('FRANKFURTER_BLEND') : null)
  if (prev) return okResult(prev, ['previous_rate_used'], externalCalls)

  return json({ status: 'missing_rate', base, quote, source, requestedDate: date, externalCalls }, 200)
})
