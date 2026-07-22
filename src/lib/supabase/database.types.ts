/**
 * Minimal hand-written types for the Data API surface this app uses.
 * Regenerate with `supabase gen types typescript` once a project is linked.
 *
 * These are `type` aliases (not `interface`) on purpose: supabase-js checks the
 * schema against `Record<string, unknown>`, and only object *type aliases* are
 * assignable to an index signature — interfaces are not.
 */
export type ProfileRow = {
  id: string
  display_name: string | null
  country_code: string | null
  fiscal_residence_country_code: string | null
  locale: string | null
  base_currency: string | null
  timezone: string | null
  simple_mode: boolean
  onboarding_completed: boolean
  created_at: string
  updated_at: string
}

/** Columns the client may write. `id`/timestamps are never client-writable. */
export type ProfileUpdate = {
  display_name?: string | null
  country_code?: string | null
  fiscal_residence_country_code?: string | null
  locale?: string | null
  base_currency?: string | null
  timezone?: string | null
  simple_mode?: boolean
  onboarding_completed?: boolean
}

export type ProfileInsert = ProfileUpdate & { id: string }

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow
        Insert: ProfileInsert
        Update: ProfileUpdate
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
