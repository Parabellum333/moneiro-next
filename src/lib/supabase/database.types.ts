/**
 * Supabase Data API types.
 * Generated from the linked dev project schema via:
 *   supabase gen types --linked --schema public
 * Do not edit the generated block by hand — regenerate instead.
 * The convenience aliases at the bottom are what the app imports.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          created_at: string
          currency: string
          household_id: string
          id: string
          include_in_net_worth: boolean
          initial_balance: number
          institution: string | null
          is_archived: boolean
          is_liability: boolean
          name: string
          type: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          currency: string
          household_id: string
          id?: string
          include_in_net_worth?: boolean
          initial_balance?: number
          institution?: string | null
          is_archived?: boolean
          is_liability?: boolean
          name: string
          type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          household_id?: string
          id?: string
          include_in_net_worth?: boolean
          initial_balance?: number
          institution?: string | null
          is_archived?: boolean
          is_liability?: boolean
          name?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "accounts_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          household_id: string
          id: string
          is_archived: boolean
          is_default: boolean
          key: string | null
          kind: string
          name: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          is_archived?: boolean
          is_default?: boolean
          key?: string | null
          kind: string
          name?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          is_archived?: boolean
          is_default?: boolean
          key?: string | null
          kind?: string
          name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      household_members: {
        Row: {
          created_at: string
          household_id: string
          id: string
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "household_members_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      households: {
        Row: {
          base_currency: string | null
          created_at: string
          created_by: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          base_currency?: string | null
          created_at?: string
          created_by: string
          id?: string
          name?: string
          updated_at?: string
        }
        Update: {
          base_currency?: string | null
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          base_currency: string | null
          country_code: string | null
          created_at: string
          display_name: string | null
          fiscal_residence_country_code: string | null
          id: string
          locale: string | null
          onboarding_completed: boolean
          simple_mode: boolean
          timezone: string | null
          updated_at: string
        }
        Insert: {
          base_currency?: string | null
          country_code?: string | null
          created_at?: string
          display_name?: string | null
          fiscal_residence_country_code?: string | null
          id: string
          locale?: string | null
          onboarding_completed?: boolean
          simple_mode?: boolean
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          base_currency?: string | null
          country_code?: string | null
          created_at?: string
          display_name?: string | null
          fiscal_residence_country_code?: string | null
          id?: string
          locale?: string | null
          onboarding_completed?: boolean
          simple_mode?: boolean
          timezone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      transaction_splits: {
        Row: {
          amount: number
          category_id: string | null
          created_at: string
          description: string | null
          id: string
          transaction_id: string
          updated_at: string
        }
        Insert: {
          amount: number
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          transaction_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          transaction_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "transaction_splits_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_splits_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions: {
        Row: {
          account_id: string
          amount: number
          base_amount: number | null
          base_currency: string | null
          category_id: string | null
          created_at: string
          currency: string
          description: string | null
          exchange_rate: number | null
          household_id: string
          id: string
          is_archived: boolean
          merchant: string | null
          occurred_at: string
          source: string
          status: string
          to_account_id: string | null
          to_amount: number | null
          to_currency: string | null
          transfer_exchange_rate: number | null
          type: string
          updated_at: string
        }
        Insert: {
          account_id: string
          amount: number
          base_amount?: number | null
          base_currency?: string | null
          category_id?: string | null
          created_at?: string
          currency: string
          description?: string | null
          exchange_rate?: number | null
          household_id: string
          id?: string
          is_archived?: boolean
          merchant?: string | null
          occurred_at: string
          source?: string
          status?: string
          to_account_id?: string | null
          to_amount?: number | null
          to_currency?: string | null
          transfer_exchange_rate?: number | null
          type: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          amount?: number
          base_amount?: number | null
          base_currency?: string | null
          category_id?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          exchange_rate?: number | null
          household_id?: string
          id?: string
          is_archived?: boolean
          merchant?: string | null
          occurred_at?: string
          source?: string
          status?: string
          to_account_id?: string | null
          to_amount?: number | null
          to_currency?: string | null
          transfer_exchange_rate?: number | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_account_currency_match"
            columns: ["account_id", "currency"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "currency"]
          },
          {
            foreignKeyName: "transactions_account_currency_match"
            columns: ["account_id", "currency"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "currency"]
          },
          {
            foreignKeyName: "transactions_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "transactions_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "transactions_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "transactions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_category_same_household"
            columns: ["category_id", "household_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "transactions_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_to_account_currency_match"
            columns: ["to_account_id", "to_currency"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "currency"]
          },
          {
            foreignKeyName: "transactions_to_account_currency_match"
            columns: ["to_account_id", "to_currency"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "currency"]
          },
          {
            foreignKeyName: "transactions_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "transactions_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_to_account_same_household"
            columns: ["to_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "transactions_to_account_same_household"
            columns: ["to_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
    }
    Views: {
      account_balances: {
        Row: {
          account_id: string | null
          balance: number | null
          currency: string | null
          household_id: string | null
          include_in_net_worth: boolean | null
          is_liability: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "accounts_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      ensure_personal_setup: { Args: never; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

// --- App-level convenience aliases -----------------------------------------
type Tbl = Database['public']['Tables']
type Vw = Database['public']['Views']

export type ProfileRow = Tbl['profiles']['Row']
export type ProfileInsert = Tbl['profiles']['Insert']
export type HouseholdRow = Tbl['households']['Row']
export type HouseholdMemberRow = Tbl['household_members']['Row']
export type AccountRow = Tbl['accounts']['Row']
export type AccountInsert = Tbl['accounts']['Insert']
export type CategoryRow = Tbl['categories']['Row']
export type TransactionRow = Tbl['transactions']['Row']
export type TransactionInsert = Tbl['transactions']['Insert']
export type AccountBalanceRow = Vw['account_balances']['Row']

/** Columns the client may write on a profile (id/timestamps excluded). */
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
