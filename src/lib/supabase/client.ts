import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseConfig } from '@/lib/env'
import type { Database } from './database.types'

/** Thrown when Supabase is used without configuration. Handled by ConfigGate. */
export class SupabaseConfigError extends Error {
  constructor() {
    super('Supabase is not configured')
    this.name = 'SupabaseConfigError'
  }
}

let cached: SupabaseClient<Database> | null = null

/**
 * Returns the singleton Supabase client. Supabase owns session persistence and
 * refresh (we never hand-store the user in localStorage). Uses the PKCE flow so
 * email confirmation and password-recovery links are handled in the browser.
 */
export function getSupabaseClient(): SupabaseClient<Database> {
  if (!supabaseConfig) throw new SupabaseConfigError()
  if (!cached) {
    cached = createClient<Database>(
      supabaseConfig.url,
      supabaseConfig.publishableKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
        },
      },
    )
  }
  return cached
}
