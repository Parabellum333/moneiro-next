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
 * Receipt scanning (Etapa 4A) is opt-in and OFF by default. The in-app entry
 * point appears only when this flag is explicitly 'true'; the /dev harness is
 * gated separately on DEV/VITE_E2E. Never enabled in a normal production build
 * unless deliberately set.
 */
export const receiptScanEnabled = read('VITE_RECEIPT_SCAN_ENABLED') === 'true'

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
