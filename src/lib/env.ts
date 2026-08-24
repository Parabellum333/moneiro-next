/**
 * Environment configuration. Only the two public Supabase variables are read
 * here. Anything sensitive (service_role, secret keys, DB password, personal
 * tokens) must never reach the client bundle and is intentionally absent.
 */
export interface SupabaseConfig {
  url: string
  publishableKey: string
}

function read(name: string): string {
  const value = import.meta.env[name]
  return typeof value === 'string' ? value.trim() : ''
}

const url = read('VITE_SUPABASE_URL')
const publishableKey = read('VITE_SUPABASE_PUBLISHABLE_KEY')

export const supabaseConfig: SupabaseConfig | null =
  url && publishableKey ? { url, publishableKey } : null

export const isSupabaseConfigured = supabaseConfig !== null

export const isProduction = import.meta.env.PROD

/**
 * AI is still a `PagePlaceholder` stub. Reports became a real destination in
 * Gate 28 and is deliberately not controlled by this flag. This is not a
 * security boundary; it only prevents a placeholder promise in production.
 */
export const showAiPlaceholderPage = !isProduction

/**
 * Cloudflare Turnstile CAPTCHA (Security Gate 5S.3a — frontend preparation
 * only). OFF unless explicitly 'true', so an unset/misconfigured value never
 * changes existing Auth behavior. `turnstileSiteKey` is the PUBLIC site key
 * only — never a secret — and is `null` when unset, which the CAPTCHA
 * component treats as a fail-closed configuration error whenever the feature
 * is enabled. See docs/security.md for the remote-activation plan (5S.3b).
 */
export const captchaEnabled = read('VITE_CAPTCHA_ENABLED') === 'true'
export const turnstileSiteKey = read('VITE_TURNSTILE_SITE_KEY') || null

/**
 * Etapa 11B.1 — Sentry error monitoring (see docs/security.md). OFF unless
 * BOTH this flag is explicitly 'true' AND a DSN is present — an empty/absent
 * DSN alone already means "disabled", but requiring the flag too means a DSN
 * that leaks into an environment by accident can never silently turn
 * monitoring on. The DSN is a public per-project ingest address, not a
 * secret (see .env.example) — never `SENTRY_AUTH_TOKEN`, which this project
 * never configures.
 */
export const sentryEnabled = read('VITE_SENTRY_ENABLED') === 'true'
export const sentryDsn = read('VITE_SENTRY_DSN') || null
