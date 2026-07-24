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
