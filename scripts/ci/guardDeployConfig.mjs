#!/usr/bin/env node
/**
 * Etapa 12A.1 — the runtime guard step for the dormant
 * `.github/workflows/cloudflare-pages.yml` deploy workflow. Confirms every
 * required production configuration value is present and not an obvious
 * localhost/placeholder value, WITHOUT ever printing the value itself —
 * only the variable NAME and a pass/fail verdict ever reach stdout/stderr.
 *
 * The pure functions below (`isLocalhostLike`, `isPlaceholderLike`,
 * `validateRequired`, `validateUrl`) are unit-tested with synthetic,
 * clearly-fake values in guardDeployConfig.test.ts — never real secrets.
 * `main()` itself reads real `process.env` and is intentionally excluded
 * from that suite: exercising it meaningfully would require real
 * production secrets this repo does not have and must never fabricate.
 *
 * No network, no Cloudflare/Supabase/Sentry contact of any kind — this
 * script only inspects environment variable values already provided to
 * its own process by the workflow that invoked it.
 *
 * Usage (inside the guarded workflow only): node scripts/ci/guardDeployConfig.mjs
 */

const LOCALHOST_PATTERNS = [/localhost/i, /127\.0\.0\.1/, /0\.0\.0\.0/, /(^|[^:\w])::1($|[^\w])/]

const PLACEHOLDER_PATTERNS = [
  /^change[-_]?me$/i,
  /^your[-_]/i,
  /^example$/i,
  /^placeholder$/i,
  /^x{4,}$/i,
  /^todo$/i,
  /^tbd$/i,
  /^<.*>$/,
  /^\$\{.*\}$/,
  /^fill[-_]?me[-_]?in$/i,
]

export function isLocalhostLike(value) {
  return LOCALHOST_PATTERNS.some((p) => p.test(value))
}

export function isPlaceholderLike(value) {
  return PLACEHOLDER_PATTERNS.some((p) => p.test(value.trim()))
}

/** Fails closed on empty/missing, localhost-shaped, or placeholder-shaped values. */
export function validateRequired(name, value) {
  if (!value || value.trim() === '') return { ok: false, reason: 'missing or empty' }
  if (isLocalhostLike(value)) return { ok: false, reason: 'looks like a localhost/loopback address, not a production value' }
  if (isPlaceholderLike(value)) return { ok: false, reason: 'looks like an unfilled placeholder value' }
  return { ok: true }
}

/** Same as validateRequired, plus: must parse as a real https:// URL. */
export function validateUrl(name, value) {
  const base = validateRequired(name, value)
  if (!base.ok) return base
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    return { ok: false, reason: 'not a valid URL' }
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'must be an https:// URL' }
  return { ok: true }
}

/** Always-required, every deploy. */
const REQUIRED = [
  { name: 'CLOUDFLARE_API_TOKEN', validate: validateRequired },
  { name: 'CLOUDFLARE_ACCOUNT_ID', validate: validateRequired },
  { name: 'CLOUDFLARE_PAGES_PROJECT_NAME', validate: validateRequired },
  { name: 'VITE_SUPABASE_URL', validate: validateUrl },
  { name: 'VITE_SUPABASE_PUBLISHABLE_KEY', validate: validateRequired },
]

/**
 * Mirrors the app's own fail-closed contract (src/lib/env.ts): a feature
 * flag set to 'true' makes its paired value required too, so a half-set
 * production config is caught here rather than shipping a silently-broken
 * feature.
 */
export function conditionalChecks(env) {
  const results = []
  if ((env.VITE_CAPTCHA_ENABLED ?? '').trim() === 'true') {
    results.push({ name: 'VITE_TURNSTILE_SITE_KEY', ...validateRequired('VITE_TURNSTILE_SITE_KEY', env.VITE_TURNSTILE_SITE_KEY ?? '') })
  }
  if ((env.VITE_SENTRY_ENABLED ?? '').trim() === 'true') {
    results.push({ name: 'VITE_SENTRY_DSN', ...validateUrl('VITE_SENTRY_DSN', env.VITE_SENTRY_DSN ?? '') })
  }
  return results
}

export function runAllChecks(env) {
  const results = REQUIRED.map(({ name, validate }) => ({ name, ...validate(name, env[name] ?? '') }))
  results.push(...conditionalChecks(env))
  return results
}

function main() {
  const results = runAllChecks(process.env)
  let allOk = true
  for (const r of results) {
    if (r.ok) {
      console.log(`[deploy-config-guard] OK   ${r.name}`)
    } else {
      allOk = false
      console.error(`[deploy-config-guard] FAIL ${r.name}: ${r.reason}`)
    }
  }
  if (!allOk) {
    console.error('[deploy-config-guard] one or more required production values are missing or look wrong. Refusing to deploy.')
    process.exit(1)
  }
  console.log(`[deploy-config-guard] OK — ${results.length} required value(s) present and plausible.`)
}

import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main()
}
