/**
 * Supabase Data API types.
 *
 * GENERATED — do not edit by hand. Regenerate with:
 *   node scripts/db/generateTypes.mjs
 *
 * The generator runs against the LOCAL stack replayed from
 * `supabase/migrations`, never against a linked remote project, so these types
 * describe the schema this repository actually defines.
 *
 * Three corrections are applied on top of the raw generator output, each
 * derived from the live catalog and each asserted to match before it is
 * applied. See `scripts/db/generateTypes.mjs` for the reasoning, and
 * `scripts/db/generateTypes.test.ts` for the tests that pin it.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Lets createClient infer the right options instead of requiring
  // createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY).
  // The pinned CLI does not emit this; postgrest-js reads it to enable
  // PostgREST 13+/14+ typing such as maxAffected.
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      account_deletion_operations: {
        Row: {
          attempt_count: number
          last_error_code: string | null
          operation_id: string
          prepared_at: string
          state: string
          user_id: string
        }
        Insert: {
          attempt_count?: number
          last_error_code?: string | null
          operation_id?: string
          prepared_at?: string
          state?: string
          user_id: string
        }
        Update: {
          attempt_count?: number
          last_error_code?: string | null
          operation_id?: string
          prepared_at?: string
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      account_deletion_tombstones: {
        Row: {
          created_at: string
          expires_at: string
          hash_version: number
          id: string
          resource_id_hmac: string
          resource_type: string
          test_mode: boolean
        }
        Insert: {
          created_at?: string
          expires_at: string
          hash_version?: number
          id?: string
          resource_id_hmac: string
          resource_type: string
          test_mode: boolean
        }
        Update: {
          created_at?: string
          expires_at?: string
          hash_version?: number
          id?: string
          resource_id_hmac?: string
          resource_type?: string
          test_mode?: boolean
        }
        Relationships: []
      }
      account_reconciliations: {
        Row: {
          account_id: string
          calculated_closing_balance: number | null
          client_request_id: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          currency: string
          difference: number | null
          household_id: string
          id: string
          import_id: string | null
          note: string | null
          period_end: string | null
          period_start: string | null
          reopened_at: string | null
          reopened_by: string | null
          statement_closing_balance: number
          statement_opening_balance: number
          status: string
          updated_at: string
        }
        Insert: {
          account_id: string
          calculated_closing_balance?: number | null
          client_request_id: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          currency: string
          difference?: number | null
          household_id: string
          id?: string
          import_id?: string | null
          note?: string | null
          period_end?: string | null
          period_start?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          statement_closing_balance: number
          statement_opening_balance: number
          status?: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          calculated_closing_balance?: number | null
          client_request_id?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          currency?: string
          difference?: number | null
          household_id?: string
          id?: string
          import_id?: string | null
          note?: string | null
          period_end?: string | null
          period_start?: string | null
          reopened_at?: string | null
          reopened_by?: string | null
          statement_closing_balance?: number
          statement_opening_balance?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_reconciliations_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "account_reconciliations_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_reconciliations_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "account_reconciliations_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "account_reconciliations_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_reconciliations_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_imports"
            referencedColumns: ["id"]
          },
        ]
      }
      accounts: {
        Row: {
          available_for_spending: boolean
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
          overdraft_limit: number | null
          type: string
          updated_at: string
        }
        Insert: {
          available_for_spending?: boolean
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
          overdraft_limit?: number | null
          type: string
          updated_at?: string
        }
        Update: {
          available_for_spending?: boolean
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
          overdraft_limit?: number | null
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
      bank_statement_imports: {
        Row: {
          account_id: string
          client_request_id: string
          committed_at: string | null
          created_at: string
          currency: string
          file_hash: string
          file_name: string | null
          format: string
          household_id: string
          id: string
          imported_by: string
          period_end: string | null
          period_start: string | null
          statement_closing_balance: number | null
          statement_opening_balance: number | null
          status: string
          updated_at: string
        }
        Insert: {
          account_id: string
          client_request_id: string
          committed_at?: string | null
          created_at?: string
          currency: string
          file_hash: string
          file_name?: string | null
          format: string
          household_id: string
          id?: string
          imported_by: string
          period_end?: string | null
          period_start?: string | null
          statement_closing_balance?: number | null
          statement_opening_balance?: number | null
          status?: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          client_request_id?: string
          committed_at?: string | null
          created_at?: string
          currency?: string
          file_hash?: string
          file_name?: string | null
          format?: string
          household_id?: string
          id?: string
          imported_by?: string
          period_end?: string | null
          period_start?: string | null
          statement_closing_balance?: number | null
          statement_opening_balance?: number | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_statement_imports_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "bank_statement_imports_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_imports_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "bank_statement_imports_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "bank_statement_imports_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_statement_lines: {
        Row: {
          account_id: string
          balance_after: number | null
          balance_delta: number
          booking_date: string
          created_at: string
          currency: string
          description: string
          external_id: string | null
          fingerprint: string
          household_id: string
          id: string
          ignored_reason: string | null
          import_id: string
          is_archived: boolean
          merchant: string | null
          raw_amount: number
          reference: string | null
          status: string
          value_date: string | null
        }
        Insert: {
          account_id: string
          balance_after?: number | null
          balance_delta: number
          booking_date: string
          created_at?: string
          currency: string
          description: string
          external_id?: string | null
          fingerprint: string
          household_id: string
          id?: string
          ignored_reason?: string | null
          import_id: string
          is_archived?: boolean
          merchant?: string | null
          raw_amount: number
          reference?: string | null
          status?: string
          value_date?: string | null
        }
        Update: {
          account_id?: string
          balance_after?: number | null
          balance_delta?: number
          booking_date?: string
          created_at?: string
          currency?: string
          description?: string
          external_id?: string | null
          fingerprint?: string
          household_id?: string
          id?: string
          ignored_reason?: string | null
          import_id?: string
          is_archived?: boolean
          merchant?: string | null
          raw_amount?: number
          reference?: string | null
          status?: string
          value_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bank_statement_lines_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "bank_statement_lines_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_lines_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "bank_statement_lines_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "bank_statement_lines_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_lines_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_lines_import_same_household"
            columns: ["import_id", "household_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_imports"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      billing_checkout_intents: {
        Row: {
          billing_period: string
          checkout_expires_at: string | null
          checkout_url: string | null
          consumed_at: string | null
          created_at: string
          error_code: string | null
          household_id: string
          id: string
          lease_expires_at: string | null
          ls_checkout_id: string | null
          ls_variant_id: string
          requested_by: string
          status: string
          updated_at: string
        }
        Insert: {
          billing_period: string
          checkout_expires_at?: string | null
          checkout_url?: string | null
          consumed_at?: string | null
          created_at?: string
          error_code?: string | null
          household_id: string
          id?: string
          lease_expires_at?: string | null
          ls_checkout_id?: string | null
          ls_variant_id: string
          requested_by: string
          status: string
          updated_at?: string
        }
        Update: {
          billing_period?: string
          checkout_expires_at?: string | null
          checkout_url?: string | null
          consumed_at?: string | null
          created_at?: string
          error_code?: string | null
          household_id?: string
          id?: string
          lease_expires_at?: string | null
          ls_checkout_id?: string | null
          ls_variant_id?: string
          requested_by?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_checkout_intents_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_customers: {
        Row: {
          created_at: string
          household_id: string
          ls_customer_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          household_id: string
          ls_customer_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          household_id?: string
          ls_customer_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_customers_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: true
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_allocations: {
        Row: {
          amount: number
          category_id: string
          category_kind: string
          created_at: string
          household_id: string
          id: string
          period_id: string
          updated_at: string
        }
        Insert: {
          amount?: number
          category_id: string
          category_kind?: string
          created_at?: string
          household_id: string
          id?: string
          period_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          category_id?: string
          category_kind?: string
          created_at?: string
          household_id?: string
          id?: string
          period_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_allocations_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_allocations_category_is_expense"
            columns: ["category_id", "category_kind"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "kind"]
          },
          {
            foreignKeyName: "budget_allocations_category_same_household"
            columns: ["category_id", "household_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "budget_allocations_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_allocations_period_id_fkey"
            columns: ["period_id"]
            isOneToOne: false
            referencedRelation: "budget_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_allocations_period_same_household"
            columns: ["period_id", "household_id"]
            isOneToOne: false
            referencedRelation: "budget_periods"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      budget_periods: {
        Row: {
          created_at: string
          currency: string
          household_id: string
          id: string
          month: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          currency: string
          household_id: string
          id?: string
          month: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          household_id?: string
          id?: string
          month?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_periods_currency_is_base"
            columns: ["household_id", "currency"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id", "base_currency"]
          },
          {
            foreignKeyName: "budget_periods_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          color: string | null
          created_at: string
          household_id: string
          icon: string | null
          id: string
          is_archived: boolean
          is_default: boolean
          is_essential: boolean
          key: string | null
          kind: string
          name: string | null
          parent_id: string | null
          updated_at: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          household_id: string
          icon?: string | null
          id?: string
          is_archived?: boolean
          is_default?: boolean
          is_essential?: boolean
          key?: string | null
          kind: string
          name?: string | null
          parent_id?: string | null
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          household_id?: string
          icon?: string | null
          id?: string
          is_archived?: boolean
          is_default?: boolean
          is_essential?: boolean
          key?: string | null
          kind?: string
          name?: string | null
          parent_id?: string | null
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
          {
            foreignKeyName: "categories_parent_household_fk"
            columns: ["parent_id", "household_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      categorization_rules: {
        Row: {
          category_id: string
          created_at: string
          enabled: boolean
          household_id: string
          id: string
          match_field: string
          pattern: string
          priority: number
          updated_at: string
        }
        Insert: {
          category_id: string
          created_at?: string
          enabled?: boolean
          household_id: string
          id?: string
          match_field?: string
          pattern: string
          priority?: number
          updated_at?: string
        }
        Update: {
          category_id?: string
          created_at?: string
          enabled?: boolean
          household_id?: string
          id?: string
          match_field?: string
          pattern?: string
          priority?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categorization_rules_category_household_fk"
            columns: ["category_id", "household_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "categorization_rules_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      debt_details: {
        Row: {
          account_id: string
          allows_extra_payment: boolean
          amortization_method: string | null
          annual_fee: number | null
          apr: number
          balloon_amount: number | null
          contract_status: string
          created_at: string
          credit_limit: number | null
          creditor: string | null
          due_day: number | null
          first_payment_date: string | null
          grace_period_days: number | null
          household_id: string
          id: string
          initial_principal: number | null
          interest_basis: string | null
          interest_calculation_method: string | null
          interest_only_installments: number | null
          interest_rate_type: string | null
          is_archived: boolean
          last_payment_date: string | null
          maturity_date: string | null
          min_payment: number | null
          min_payment_floor: number | null
          min_payment_mode: string | null
          min_payment_percent: number | null
          next_payment_date: string | null
          original_term_installments: number | null
          payment_frequency: string | null
          periodic_fee: number | null
          prepayment_penalty_type: string | null
          prepayment_penalty_value: number | null
          product_kind: string | null
          promo_apr: number | null
          promo_end_date: string | null
          rate_reset_date: string | null
          remaining_installments: number | null
          scheduled_payment: number | null
          start_date: string | null
          statement_day: number | null
          strategy: string | null
          term_months: number | null
          updated_at: string
        }
        Insert: {
          account_id: string
          allows_extra_payment?: boolean
          amortization_method?: string | null
          annual_fee?: number | null
          apr?: number
          balloon_amount?: number | null
          contract_status?: string
          created_at?: string
          credit_limit?: number | null
          creditor?: string | null
          due_day?: number | null
          first_payment_date?: string | null
          grace_period_days?: number | null
          household_id: string
          id?: string
          initial_principal?: number | null
          interest_basis?: string | null
          interest_calculation_method?: string | null
          interest_only_installments?: number | null
          interest_rate_type?: string | null
          is_archived?: boolean
          last_payment_date?: string | null
          maturity_date?: string | null
          min_payment?: number | null
          min_payment_floor?: number | null
          min_payment_mode?: string | null
          min_payment_percent?: number | null
          next_payment_date?: string | null
          original_term_installments?: number | null
          payment_frequency?: string | null
          periodic_fee?: number | null
          prepayment_penalty_type?: string | null
          prepayment_penalty_value?: number | null
          product_kind?: string | null
          promo_apr?: number | null
          promo_end_date?: string | null
          rate_reset_date?: string | null
          remaining_installments?: number | null
          scheduled_payment?: number | null
          start_date?: string | null
          statement_day?: number | null
          strategy?: string | null
          term_months?: number | null
          updated_at?: string
        }
        Update: {
          account_id?: string
          allows_extra_payment?: boolean
          amortization_method?: string | null
          annual_fee?: number | null
          apr?: number
          balloon_amount?: number | null
          contract_status?: string
          created_at?: string
          credit_limit?: number | null
          creditor?: string | null
          due_day?: number | null
          first_payment_date?: string | null
          grace_period_days?: number | null
          household_id?: string
          id?: string
          initial_principal?: number | null
          interest_basis?: string | null
          interest_calculation_method?: string | null
          interest_only_installments?: number | null
          interest_rate_type?: string | null
          is_archived?: boolean
          last_payment_date?: string | null
          maturity_date?: string | null
          min_payment?: number | null
          min_payment_floor?: number | null
          min_payment_mode?: string | null
          min_payment_percent?: number | null
          next_payment_date?: string | null
          original_term_installments?: number | null
          payment_frequency?: string | null
          periodic_fee?: number | null
          prepayment_penalty_type?: string | null
          prepayment_penalty_value?: number | null
          product_kind?: string | null
          promo_apr?: number | null
          promo_end_date?: string | null
          rate_reset_date?: string | null
          remaining_installments?: number | null
          scheduled_payment?: number | null
          start_date?: string | null
          statement_day?: number | null
          strategy?: string | null
          term_months?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "debt_details_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "debt_details_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_details_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "debt_details_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "debt_details_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      debt_payments: {
        Row: {
          advanced_next_payment_date: string | null
          client_request_id: string
          created_at: string
          debt_account_id: string
          debt_currency: string
          debt_detail_id: string
          fee_source_amount: number
          fee_transaction_id: string | null
          fulfills_scheduled_payment: boolean
          household_id: string
          id: string
          interest_source_amount: number
          interest_transaction_id: string | null
          is_archived: boolean
          notes: string | null
          payment_date: string
          payment_kind: string
          previous_next_payment_date: string | null
          principal_debt_amount: number
          principal_source_amount: number
          principal_transaction_id: string
          source_account_id: string
          source_currency: string
          total_source_amount: number
          transfer_exchange_rate: number | null
          updated_at: string
        }
        Insert: {
          advanced_next_payment_date?: string | null
          client_request_id: string
          created_at?: string
          debt_account_id: string
          debt_currency: string
          debt_detail_id: string
          fee_source_amount?: number
          fee_transaction_id?: string | null
          fulfills_scheduled_payment?: boolean
          household_id: string
          id?: string
          interest_source_amount?: number
          interest_transaction_id?: string | null
          is_archived?: boolean
          notes?: string | null
          payment_date: string
          payment_kind: string
          previous_next_payment_date?: string | null
          principal_debt_amount: number
          principal_source_amount: number
          principal_transaction_id: string
          source_account_id: string
          source_currency: string
          total_source_amount: number
          transfer_exchange_rate?: number | null
          updated_at?: string
        }
        Update: {
          advanced_next_payment_date?: string | null
          client_request_id?: string
          created_at?: string
          debt_account_id?: string
          debt_currency?: string
          debt_detail_id?: string
          fee_source_amount?: number
          fee_transaction_id?: string | null
          fulfills_scheduled_payment?: boolean
          household_id?: string
          id?: string
          interest_source_amount?: number
          interest_transaction_id?: string | null
          is_archived?: boolean
          notes?: string | null
          payment_date?: string
          payment_kind?: string
          previous_next_payment_date?: string | null
          principal_debt_amount?: number
          principal_source_amount?: number
          principal_transaction_id?: string
          source_account_id?: string
          source_currency?: string
          total_source_amount?: number
          transfer_exchange_rate?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "debt_payments_debt_account_id_fkey"
            columns: ["debt_account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "debt_payments_debt_account_id_fkey"
            columns: ["debt_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_payments_debt_detail_id_fkey"
            columns: ["debt_detail_id"]
            isOneToOne: false
            referencedRelation: "debt_details"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_payments_fee_transaction_id_fkey"
            columns: ["fee_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_payments_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_payments_interest_transaction_id_fkey"
            columns: ["interest_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_payments_principal_transaction_id_fkey"
            columns: ["principal_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_payments_principal_txn_same_household"
            columns: ["principal_transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "debt_payments_same_household_debt"
            columns: ["debt_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "debt_payments_same_household_debt"
            columns: ["debt_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "debt_payments_same_household_source"
            columns: ["source_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "debt_payments_same_household_source"
            columns: ["source_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "debt_payments_source_account_id_fkey"
            columns: ["source_account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "debt_payments_source_account_id_fkey"
            columns: ["source_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      debt_rate_periods: {
        Row: {
          annual_rate: number
          created_at: string
          debt_detail_id: string
          effective_from: string
          household_id: string
          id: string
          note: string | null
          source: string
        }
        Insert: {
          annual_rate: number
          created_at?: string
          debt_detail_id: string
          effective_from: string
          household_id: string
          id?: string
          note?: string | null
          source?: string
        }
        Update: {
          annual_rate?: number
          created_at?: string
          debt_detail_id?: string
          effective_from?: string
          household_id?: string
          id?: string
          note?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "debt_rate_periods_debt_detail_id_fkey"
            columns: ["debt_detail_id"]
            isOneToOne: false
            referencedRelation: "debt_details"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_rate_periods_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "debt_rate_periods_same_household"
            columns: ["debt_detail_id", "household_id"]
            isOneToOne: false
            referencedRelation: "debt_details"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      fx_provider_rate_limits: {
        Row: {
          created_at: string
          request_count: number
          updated_at: string
          user_id: string
          window_start: string
        }
        Insert: {
          created_at?: string
          request_count?: number
          updated_at?: string
          user_id: string
          window_start?: string
        }
        Update: {
          created_at?: string
          request_count?: number
          updated_at?: string
          user_id?: string
          window_start?: string
        }
        Relationships: []
      }
      fx_rates: {
        Row: {
          base_currency: string
          created_at: string
          fetched_at: string
          id: string
          is_stale: boolean
          metadata: Json
          provider_effective_date: string
          provider_key: string | null
          quote_currency: string
          rate: number
          rate_date: string
          rate_kind: string
          source: string
        }
        Insert: {
          base_currency: string
          created_at?: string
          fetched_at?: string
          id?: string
          is_stale?: boolean
          metadata?: Json
          provider_effective_date: string
          provider_key?: string | null
          quote_currency: string
          rate: number
          rate_date: string
          rate_kind: string
          source: string
        }
        Update: {
          base_currency?: string
          created_at?: string
          fetched_at?: string
          id?: string
          is_stale?: boolean
          metadata?: Json
          provider_effective_date?: string
          provider_key?: string | null
          quote_currency?: string
          rate?: number
          rate_date?: string
          rate_kind?: string
          source?: string
        }
        Relationships: []
      }
      fx_sync_state: {
        Row: {
          base_currency: string
          last_attempt_at: string
          last_effective_date: string | null
          last_status: string
          quote_currency: string
          source: string
        }
        Insert: {
          base_currency: string
          last_attempt_at?: string
          last_effective_date?: string | null
          last_status: string
          quote_currency: string
          source: string
        }
        Update: {
          base_currency?: string
          last_attempt_at?: string
          last_effective_date?: string | null
          last_status?: string
          quote_currency?: string
          source?: string
        }
        Relationships: []
      }
      goal_reserve_events: {
        Row: {
          account_id: string
          amount: number
          client_request_id: string
          created_at: string
          currency: string
          event_type: string
          goal_id: string
          household_id: string
          id: string
          is_archived: boolean
          note: string | null
          occurred_at: string
        }
        Insert: {
          account_id: string
          amount: number
          client_request_id: string
          created_at?: string
          currency: string
          event_type: string
          goal_id: string
          household_id: string
          id?: string
          is_archived?: boolean
          note?: string | null
          occurred_at: string
        }
        Update: {
          account_id?: string
          amount?: number
          client_request_id?: string
          created_at?: string
          currency?: string
          event_type?: string
          goal_id?: string
          household_id?: string
          id?: string
          is_archived?: boolean
          note?: string | null
          occurred_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "goal_reserve_events_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goal_reserve_events_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_goal_id_fkey"
            columns: ["goal_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goal_reserve_events_goal_same_household"
            columns: ["goal_id", "household_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_household_id_fkey"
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
          base_currency: string
          created_at: string
          created_by: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          base_currency: string
          created_at?: string
          created_by: string
          id?: string
          name?: string
          updated_at?: string
        }
        Update: {
          base_currency?: string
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
      receipt_audit_events: {
        Row: {
          actor: string
          created_at: string
          detail: Json
          event_type: string
          household_id: string
          id: string
          receipt_id: string
        }
        Insert: {
          actor: string
          created_at?: string
          detail?: Json
          event_type: string
          household_id: string
          id?: string
          receipt_id: string
        }
        Update: {
          actor?: string
          created_at?: string
          detail?: Json
          event_type?: string
          household_id?: string
          id?: string
          receipt_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "receipt_audit_receipt_household_fk"
            columns: ["receipt_id", "household_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      receipt_items: {
        Row: {
          created_at: string
          description: string
          household_id: string
          id: string
          line_total: number | null
          position: number
          quantity: number | null
          receipt_id: string
          unit_price: number | null
        }
        Insert: {
          created_at?: string
          description: string
          household_id: string
          id?: string
          line_total?: number | null
          position: number
          quantity?: number | null
          receipt_id: string
          unit_price?: number | null
        }
        Update: {
          created_at?: string
          description?: string
          household_id?: string
          id?: string
          line_total?: number | null
          position?: number
          quantity?: number | null
          receipt_id?: string
          unit_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "receipt_items_receipt_household_fk"
            columns: ["receipt_id", "household_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      receipts: {
        Row: {
          account_charge_amount: number
          account_currency: string
          client_request_id: string
          content_fingerprint: string
          created_at: string
          created_by: string
          description: string | null
          discount: number | null
          household_id: string
          id: string
          image_sha256: string
          is_archived: boolean
          merchant: string | null
          ocr_locale: string | null
          possible_duplicate_confirmed: boolean
          receipt_currency: string
          receipt_date: string
          receipt_exchange_rate: number | null
          receipt_exchange_rate_date: string | null
          receipt_exchange_rate_origin: string | null
          receipt_exchange_rate_provider: string | null
          receipt_fx_rate_id: string | null
          receipt_total: number
          subtotal: number | null
          tax: number | null
          tip: number | null
          transaction_id: string
          updated_at: string
        }
        Insert: {
          account_charge_amount: number
          account_currency: string
          client_request_id: string
          content_fingerprint: string
          created_at?: string
          created_by: string
          description?: string | null
          discount?: number | null
          household_id: string
          id?: string
          image_sha256: string
          is_archived?: boolean
          merchant?: string | null
          ocr_locale?: string | null
          possible_duplicate_confirmed?: boolean
          receipt_currency: string
          receipt_date: string
          receipt_exchange_rate?: number | null
          receipt_exchange_rate_date?: string | null
          receipt_exchange_rate_origin?: string | null
          receipt_exchange_rate_provider?: string | null
          receipt_fx_rate_id?: string | null
          receipt_total: number
          subtotal?: number | null
          tax?: number | null
          tip?: number | null
          transaction_id: string
          updated_at?: string
        }
        Update: {
          account_charge_amount?: number
          account_currency?: string
          client_request_id?: string
          content_fingerprint?: string
          created_at?: string
          created_by?: string
          description?: string | null
          discount?: number | null
          household_id?: string
          id?: string
          image_sha256?: string
          is_archived?: boolean
          merchant?: string | null
          ocr_locale?: string | null
          possible_duplicate_confirmed?: boolean
          receipt_currency?: string
          receipt_date?: string
          receipt_exchange_rate?: number | null
          receipt_exchange_rate_date?: string | null
          receipt_exchange_rate_origin?: string | null
          receipt_exchange_rate_provider?: string | null
          receipt_fx_rate_id?: string | null
          receipt_total?: number
          subtotal?: number | null
          tax?: number | null
          tip?: number | null
          transaction_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "receipts_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_receipt_fx_rate_id_fkey"
            columns: ["receipt_fx_rate_id"]
            isOneToOne: false
            referencedRelation: "fx_rates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receipts_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: true
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      reconciliation_audit_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          household_id: string
          id: string
          metadata: Json
          reconciliation_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          household_id: string
          id?: string
          metadata?: Json
          reconciliation_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          household_id?: string
          id?: string
          metadata?: Json
          reconciliation_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reconciliation_audit_events_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_audit_events_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "account_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      reconciliation_items: {
        Row: {
          account_id: string
          created_at: string
          effect_amount: number
          household_id: string
          id: string
          is_archived: boolean
          reconciliation_id: string
          statement_line_id: string | null
          transaction_id: string
        }
        Insert: {
          account_id: string
          created_at?: string
          effect_amount: number
          household_id: string
          id?: string
          is_archived?: boolean
          reconciliation_id: string
          statement_line_id?: string | null
          transaction_id: string
        }
        Update: {
          account_id?: string
          created_at?: string
          effect_amount?: number
          household_id?: string
          id?: string
          is_archived?: boolean
          reconciliation_id?: string
          statement_line_id?: string | null
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reconciliation_items_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "reconciliation_items_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_items_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_items_recon_same_household"
            columns: ["reconciliation_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_reconciliations"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "reconciliation_items_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "account_reconciliations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_items_statement_line_id_fkey"
            columns: ["statement_line_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_items_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_items_txn_same_household"
            columns: ["transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      recurring_occurrences: {
        Row: {
          created_at: string
          due_date: string
          household_id: string
          id: string
          rule_id: string
          status: string
          transaction_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          due_date: string
          household_id: string
          id?: string
          rule_id: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          due_date?: string
          household_id?: string
          id?: string
          rule_id?: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recurring_occurrences_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_occurrences_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "recurring_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_occurrences_rule_same_household"
            columns: ["rule_id", "household_id"]
            isOneToOne: false
            referencedRelation: "recurring_rules"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "recurring_occurrences_txn_same_household"
            columns: ["transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      recurring_rules: {
        Row: {
          account_id: string
          amount: number
          archived_from_status: string | null
          category_id: string | null
          category_kind: string | null
          created_at: string
          currency: string
          description: string | null
          end_date: string | null
          frequency: string
          goal_id: string | null
          household_id: string
          id: string
          include_in_safe_to_spend: boolean
          kind: string
          merchant: string | null
          next_due_date: string | null
          start_date: string
          status: string
          to_account_id: string | null
          to_amount: number | null
          to_currency: string | null
          updated_at: string
        }
        Insert: {
          account_id: string
          amount: number
          archived_from_status?: string | null
          category_id?: string | null
          category_kind?: string | null
          created_at?: string
          currency: string
          description?: string | null
          end_date?: string | null
          frequency: string
          goal_id?: string | null
          household_id: string
          id?: string
          include_in_safe_to_spend?: boolean
          kind: string
          merchant?: string | null
          next_due_date?: string | null
          start_date: string
          status?: string
          to_account_id?: string | null
          to_amount?: number | null
          to_currency?: string | null
          updated_at?: string
        }
        Update: {
          account_id?: string
          amount?: number
          archived_from_status?: string | null
          category_id?: string | null
          category_kind?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          end_date?: string | null
          frequency?: string
          goal_id?: string | null
          household_id?: string
          id?: string
          include_in_safe_to_spend?: boolean
          kind?: string
          merchant?: string | null
          next_due_date?: string | null
          start_date?: string
          status?: string
          to_account_id?: string | null
          to_amount?: number | null
          to_currency?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recurring_rules_account_currency_match"
            columns: ["account_id", "currency"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "currency"]
          },
          {
            foreignKeyName: "recurring_rules_account_currency_match"
            columns: ["account_id", "currency"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "currency"]
          },
          {
            foreignKeyName: "recurring_rules_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "recurring_rules_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_rules_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "recurring_rules_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "recurring_rules_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_rules_category_kind_match"
            columns: ["category_id", "category_kind"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "kind"]
          },
          {
            foreignKeyName: "recurring_rules_category_same_household"
            columns: ["category_id", "household_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "recurring_rules_goal_same_household"
            columns: ["goal_id", "household_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "recurring_rules_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_rules_to_account_currency_match"
            columns: ["to_account_id", "to_currency"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "currency"]
          },
          {
            foreignKeyName: "recurring_rules_to_account_currency_match"
            columns: ["to_account_id", "to_currency"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "currency"]
          },
          {
            foreignKeyName: "recurring_rules_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "recurring_rules_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recurring_rules_to_account_same_household"
            columns: ["to_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "recurring_rules_to_account_same_household"
            columns: ["to_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      savings_details: {
        Row: {
          account_id: string
          apy: number
          auto_renewal: boolean
          compounding: string
          contract_status: string
          contribution_frequency: string | null
          created_at: string
          early_withdrawal_penalty_type: string
          early_withdrawal_penalty_value: number | null
          goal_amount: number | null
          goal_date: string | null
          household_id: string
          id: string
          interest_method: string
          interest_payout_frequency: string | null
          is_archived: boolean
          maturity_date: string | null
          notice_period_days: number | null
          planned_contribution: number | null
          product_type: string
          rate_kind: string
          rate_type: string
          savings_kind: string
          start_date: string | null
          term_months: number | null
          updated_at: string
          withholding_tax_rate: number | null
        }
        Insert: {
          account_id: string
          apy?: number
          auto_renewal?: boolean
          compounding?: string
          contract_status?: string
          contribution_frequency?: string | null
          created_at?: string
          early_withdrawal_penalty_type?: string
          early_withdrawal_penalty_value?: number | null
          goal_amount?: number | null
          goal_date?: string | null
          household_id: string
          id?: string
          interest_method?: string
          interest_payout_frequency?: string | null
          is_archived?: boolean
          maturity_date?: string | null
          notice_period_days?: number | null
          planned_contribution?: number | null
          product_type?: string
          rate_kind?: string
          rate_type?: string
          savings_kind?: string
          start_date?: string | null
          term_months?: number | null
          updated_at?: string
          withholding_tax_rate?: number | null
        }
        Update: {
          account_id?: string
          apy?: number
          auto_renewal?: boolean
          compounding?: string
          contract_status?: string
          contribution_frequency?: string | null
          created_at?: string
          early_withdrawal_penalty_type?: string
          early_withdrawal_penalty_value?: number | null
          goal_amount?: number | null
          goal_date?: string | null
          household_id?: string
          id?: string
          interest_method?: string
          interest_payout_frequency?: string | null
          is_archived?: boolean
          maturity_date?: string | null
          notice_period_days?: number | null
          planned_contribution?: number | null
          product_type?: string
          rate_kind?: string
          rate_type?: string
          savings_kind?: string
          start_date?: string | null
          term_months?: number | null
          updated_at?: string
          withholding_tax_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "savings_details_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "savings_details_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_details_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "savings_details_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "savings_details_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      savings_goals: {
        Row: {
          archived_from_status: string | null
          created_at: string
          currency: string
          emergency_months: number | null
          funding_mode: string
          goal_type: string
          household_id: string
          id: string
          include_in_safe_to_spend: boolean
          linked_account_id: string | null
          note: string | null
          priority: string
          status: string
          target_amount: number
          target_date: string | null
          title: string
          updated_at: string
        }
        Insert: {
          archived_from_status?: string | null
          created_at?: string
          currency: string
          emergency_months?: number | null
          funding_mode: string
          goal_type: string
          household_id: string
          id?: string
          include_in_safe_to_spend?: boolean
          linked_account_id?: string | null
          note?: string | null
          priority?: string
          status?: string
          target_amount: number
          target_date?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          archived_from_status?: string | null
          created_at?: string
          currency?: string
          emergency_months?: number | null
          funding_mode?: string
          goal_type?: string
          household_id?: string
          id?: string
          include_in_safe_to_spend?: boolean
          linked_account_id?: string | null
          note?: string | null
          priority?: string
          status?: string
          target_amount?: number
          target_date?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "savings_goals_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_goals_linked_account_id_fkey"
            columns: ["linked_account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "savings_goals_linked_account_id_fkey"
            columns: ["linked_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_goals_linked_same_household"
            columns: ["linked_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "savings_goals_linked_same_household"
            columns: ["linked_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      savings_interest_events: {
        Row: {
          client_request_id: string
          created_at: string
          currency: string
          event_date: string
          fee_amount: number
          fee_transaction_id: string | null
          gross_amount: number
          household_id: string
          id: string
          income_transaction_id: string
          is_archived: boolean
          net_amount: number
          note: string | null
          savings_account_id: string
          updated_at: string
          withholding_amount: number
          withholding_transaction_id: string | null
        }
        Insert: {
          client_request_id: string
          created_at?: string
          currency: string
          event_date: string
          fee_amount?: number
          fee_transaction_id?: string | null
          gross_amount: number
          household_id: string
          id?: string
          income_transaction_id: string
          is_archived?: boolean
          net_amount: number
          note?: string | null
          savings_account_id: string
          updated_at?: string
          withholding_amount?: number
          withholding_transaction_id?: string | null
        }
        Update: {
          client_request_id?: string
          created_at?: string
          currency?: string
          event_date?: string
          fee_amount?: number
          fee_transaction_id?: string | null
          gross_amount?: number
          household_id?: string
          id?: string
          income_transaction_id?: string
          is_archived?: boolean
          net_amount?: number
          note?: string | null
          savings_account_id?: string
          updated_at?: string
          withholding_amount?: number
          withholding_transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "savings_interest_account_same_household"
            columns: ["savings_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "savings_interest_account_same_household"
            columns: ["savings_account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "savings_interest_events_fee_transaction_id_fkey"
            columns: ["fee_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_interest_events_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_interest_events_income_transaction_id_fkey"
            columns: ["income_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_interest_events_savings_account_id_fkey"
            columns: ["savings_account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "savings_interest_events_savings_account_id_fkey"
            columns: ["savings_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_interest_events_withholding_transaction_id_fkey"
            columns: ["withholding_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_interest_income_txn_same_household"
            columns: ["income_transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      savings_rate_periods: {
        Row: {
          annual_rate: number
          created_at: string
          effective_from: string
          household_id: string
          id: string
          note: string | null
          savings_detail_id: string
          source: string
        }
        Insert: {
          annual_rate: number
          created_at?: string
          effective_from: string
          household_id: string
          id?: string
          note?: string | null
          savings_detail_id: string
          source?: string
        }
        Update: {
          annual_rate?: number
          created_at?: string
          effective_from?: string
          household_id?: string
          id?: string
          note?: string | null
          savings_detail_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "savings_rate_periods_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_rate_periods_same_household"
            columns: ["savings_detail_id", "household_id"]
            isOneToOne: false
            referencedRelation: "savings_details"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "savings_rate_periods_savings_detail_id_fkey"
            columns: ["savings_detail_id"]
            isOneToOne: false
            referencedRelation: "savings_details"
            referencedColumns: ["id"]
          },
        ]
      }
      statement_import_profiles: {
        Row: {
          account_id: string | null
          column_mapping: Json
          created_at: string
          created_by: string
          date_format: string
          decimal_separator: string
          delimiter: string
          encoding: string
          format: string
          has_header: boolean
          household_id: string
          id: string
          institution_name: string | null
          is_archived: boolean
          name: string
          sign_convention: string
          thousands_separator: string | null
          updated_at: string
        }
        Insert: {
          account_id?: string | null
          column_mapping: Json
          created_at?: string
          created_by?: string
          date_format: string
          decimal_separator: string
          delimiter: string
          encoding?: string
          format?: string
          has_header?: boolean
          household_id: string
          id?: string
          institution_name?: string | null
          is_archived?: boolean
          name: string
          sign_convention: string
          thousands_separator?: string | null
          updated_at?: string
        }
        Update: {
          account_id?: string | null
          column_mapping?: Json
          created_at?: string
          created_by?: string
          date_format?: string
          decimal_separator?: string
          delimiter?: string
          encoding?: string
          format?: string
          has_header?: boolean
          household_id?: string
          id?: string
          institution_name?: string | null
          is_archived?: boolean
          name?: string
          sign_convention?: string
          thousands_separator?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "statement_import_profiles_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "statement_import_profiles_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statement_import_profiles_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "statement_import_profiles_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "statement_import_profiles_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      statement_transaction_matches: {
        Row: {
          account_id: string
          allocated_amount: number
          confidence: number | null
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          household_id: string
          id: string
          reasons: string[]
          statement_line_id: string
          status: string
          transaction_id: string
        }
        Insert: {
          account_id: string
          allocated_amount: number
          confidence?: number | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          household_id: string
          id?: string
          reasons?: string[]
          statement_line_id: string
          status?: string
          transaction_id: string
        }
        Update: {
          account_id?: string
          allocated_amount?: number
          confidence?: number | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          household_id?: string
          id?: string
          reasons?: string[]
          statement_line_id?: string
          status?: string
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "statement_matches_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "statement_matches_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "statement_matches_line_same_household"
            columns: ["statement_line_id", "household_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_lines"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "statement_matches_txn_same_household"
            columns: ["transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "statement_transaction_matches_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "statement_transaction_matches_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statement_transaction_matches_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statement_transaction_matches_statement_line_id_fkey"
            columns: ["statement_line_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statement_transaction_matches_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_webhook_events: {
        Row: {
          event_name: string
          id: string
          ls_signature: string
          processed_at: string
          resource_id: string
          resource_type: string
          test_mode: boolean
        }
        Insert: {
          event_name: string
          id?: string
          ls_signature: string
          processed_at?: string
          resource_id: string
          resource_type: string
          test_mode?: boolean
        }
        Update: {
          event_name?: string
          id?: string
          ls_signature?: string
          processed_at?: string
          resource_id?: string
          resource_type?: string
          test_mode?: boolean
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          access_revoked_at: string | null
          access_revoked_reason: string | null
          created_at: string
          ends_at: string | null
          household_id: string
          id: string
          last_effective_payment_at: string | null
          last_effective_payment_invoice_id: string | null
          ls_customer_id: string
          ls_subscription_id: string
          pause_mode: string | null
          provider_updated_at: string
          renews_at: string | null
          status: string
          test_mode: boolean
          trial_ends_at: string | null
          updated_at: string
          variant_id: string
        }
        Insert: {
          access_revoked_at?: string | null
          access_revoked_reason?: string | null
          created_at?: string
          ends_at?: string | null
          household_id: string
          id?: string
          last_effective_payment_at?: string | null
          last_effective_payment_invoice_id?: string | null
          ls_customer_id: string
          ls_subscription_id: string
          pause_mode?: string | null
          provider_updated_at: string
          renews_at?: string | null
          status: string
          test_mode?: boolean
          trial_ends_at?: string | null
          updated_at?: string
          variant_id: string
        }
        Update: {
          access_revoked_at?: string | null
          access_revoked_reason?: string | null
          created_at?: string
          ends_at?: string | null
          household_id?: string
          id?: string
          last_effective_payment_at?: string | null
          last_effective_payment_invoice_id?: string | null
          ls_customer_id?: string
          ls_subscription_id?: string
          pause_mode?: string | null
          provider_updated_at?: string
          renews_at?: string | null
          status?: string
          test_mode?: boolean
          trial_ends_at?: string | null
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_household_customer_fkey"
            columns: ["household_id", "ls_customer_id"]
            isOneToOne: false
            referencedRelation: "billing_customers"
            referencedColumns: ["household_id", "ls_customer_id"]
          },
          {
            foreignKeyName: "subscriptions_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_classification_events: {
        Row: {
          actor: string
          created_at: string
          detail: Json
          event_type: string
          from_state: string | null
          household_id: string
          id: string
          review_id: string
          to_state: string
        }
        Insert: {
          actor: string
          created_at?: string
          detail?: Json
          event_type: string
          from_state?: string | null
          household_id: string
          id?: string
          review_id: string
          to_state: string
        }
        Update: {
          actor?: string
          created_at?: string
          detail?: Json
          event_type?: string
          from_state?: string | null
          household_id?: string
          id?: string
          review_id?: string
          to_state?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_classification_events_review_household_fk"
            columns: ["review_id", "household_id"]
            isOneToOne: false
            referencedRelation: "tax_classification_reviews"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      tax_classification_reviews: {
        Row: {
          created_at: string
          household_id: string
          id: string
          label: string | null
          pack_id: string
          state: string
          transaction_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          label?: string | null
          pack_id: string
          state?: string
          transaction_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          label?: string | null
          pack_id?: string
          state?: string
          transaction_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_classification_reviews_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_classification_reviews_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "tax_packs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_classification_reviews_txn_household_fk"
            columns: ["transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      tax_export_items: {
        Row: {
          amount_text: string
          created_at: string
          currency: string
          household_id: string
          id: string
          manifest_id: string
          occurred_on: string
          review_label: string | null
          review_state: string
          transaction_id: string
        }
        Insert: {
          amount_text: string
          created_at?: string
          currency: string
          household_id: string
          id?: string
          manifest_id: string
          occurred_on: string
          review_label?: string | null
          review_state: string
          transaction_id: string
        }
        Update: {
          amount_text?: string
          created_at?: string
          currency?: string
          household_id?: string
          id?: string
          manifest_id?: string
          occurred_on?: string
          review_label?: string | null
          review_state?: string
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_export_items_manifest_household_fk"
            columns: ["manifest_id", "household_id"]
            isOneToOne: false
            referencedRelation: "tax_export_manifests"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "tax_export_items_txn_household_fk"
            columns: ["transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      tax_export_manifests: {
        Row: {
          content_sha256: string
          created_at: string
          created_by: string
          household_id: string
          id: string
          item_count: number
          pack_id: string
          pack_version: number
          version: number
        }
        Insert: {
          content_sha256: string
          created_at?: string
          created_by: string
          household_id: string
          id?: string
          item_count: number
          pack_id: string
          pack_version: number
          version: number
        }
        Update: {
          content_sha256?: string
          created_at?: string
          created_by?: string
          household_id?: string
          id?: string
          item_count?: number
          pack_id?: string
          pack_version?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tax_export_manifests_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tax_export_manifests_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "tax_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_jurisdictions: {
        Row: {
          code: string
          created_at: string
          name: string
          status: string
          version: number
        }
        Insert: {
          code: string
          created_at?: string
          name: string
          status?: string
          version?: number
        }
        Update: {
          code?: string
          created_at?: string
          name?: string
          status?: string
          version?: number
        }
        Relationships: []
      }
      tax_packs: {
        Row: {
          created_at: string
          id: string
          jurisdiction_code: string
          status: string
          tax_year: number
          version: number
        }
        Insert: {
          created_at?: string
          id?: string
          jurisdiction_code: string
          status?: string
          tax_year: number
          version?: number
        }
        Update: {
          created_at?: string
          id?: string
          jurisdiction_code?: string
          status?: string
          tax_year?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tax_packs_jurisdiction_code_fkey"
            columns: ["jurisdiction_code"]
            isOneToOne: false
            referencedRelation: "tax_jurisdictions"
            referencedColumns: ["code"]
          },
        ]
      }
      tax_sources: {
        Row: {
          accessed_on: string | null
          created_at: string
          id: string
          jurisdiction_code: string
          publisher: string
          status: string
          title: string
          url: string | null
          version: number
        }
        Insert: {
          accessed_on?: string | null
          created_at?: string
          id?: string
          jurisdiction_code: string
          publisher: string
          status?: string
          title: string
          url?: string | null
          version?: number
        }
        Update: {
          accessed_on?: string | null
          created_at?: string
          id?: string
          jurisdiction_code?: string
          publisher?: string
          status?: string
          title?: string
          url?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tax_sources_jurisdiction_code_fkey"
            columns: ["jurisdiction_code"]
            isOneToOne: false
            referencedRelation: "tax_jurisdictions"
            referencedColumns: ["code"]
          },
        ]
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
      transaction_reviews: {
        Row: {
          household_id: string
          reviewed_at: string
          reviewed_by: string | null
          transaction_id: string
        }
        Insert: {
          household_id: string
          reviewed_at?: string
          reviewed_by?: string | null
          transaction_id: string
        }
        Update: {
          household_id?: string
          reviewed_at?: string
          reviewed_by?: string | null
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transaction_reviews_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_reviews_transaction_household_fk"
            columns: ["transaction_id", "household_id"]
            isOneToOne: true
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      transaction_tags: {
        Row: {
          created_at: string
          household_id: string
          id: string
          tag: string
          transaction_id: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          tag: string
          transaction_id: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          tag?: string
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transaction_tags_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_tags_transaction_household_fk"
            columns: ["transaction_id", "household_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      transaction_templates: {
        Row: {
          account_id: string
          amount: number
          category_id: string | null
          created_at: string
          currency: string
          household_id: string
          id: string
          merchant: string | null
          name: string
          position: number
          type: string
        }
        Insert: {
          account_id: string
          amount: number
          category_id?: string | null
          created_at?: string
          currency: string
          household_id: string
          id?: string
          merchant?: string | null
          name: string
          position?: number
          type: string
        }
        Update: {
          account_id?: string
          amount?: number
          category_id?: string | null
          created_at?: string
          currency?: string
          household_id?: string
          id?: string
          merchant?: string | null
          name?: string
          position?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "transaction_templates_account_currency_fk"
            columns: ["account_id", "currency"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "currency"]
          },
          {
            foreignKeyName: "transaction_templates_account_currency_fk"
            columns: ["account_id", "currency"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "currency"]
          },
          {
            foreignKeyName: "transaction_templates_account_household_fk"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "transaction_templates_account_household_fk"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "transaction_templates_category_household_fk"
            columns: ["category_id", "household_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "transaction_templates_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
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
          client_request_id: string | null
          created_at: string
          currency: string
          description: string | null
          description_search: string | null
          exchange_rate: number | null
          exchange_rate_date: string | null
          exchange_rate_origin: string | null
          exchange_rate_provider: string | null
          fx_rate_id: string | null
          household_id: string
          id: string
          is_archived: boolean
          merchant: string | null
          merchant_search: string | null
          occurred_at: string
          source: string
          status: string
          to_account_id: string | null
          to_amount: number | null
          to_currency: string | null
          transfer_exchange_rate: number | null
          transfer_exchange_rate_date: string | null
          transfer_exchange_rate_origin: string | null
          transfer_exchange_rate_provider: string | null
          transfer_fx_rate_id: string | null
          type: string
          updated_at: string
        }
        Insert: {
          account_id: string
          amount: number
          base_amount?: number | null
          base_currency?: string | null
          category_id?: string | null
          client_request_id?: string | null
          created_at?: string
          currency: string
          description?: string | null
          description_search?: string | null
          exchange_rate?: number | null
          exchange_rate_date?: string | null
          exchange_rate_origin?: string | null
          exchange_rate_provider?: string | null
          fx_rate_id?: string | null
          household_id: string
          id?: string
          is_archived?: boolean
          merchant?: string | null
          merchant_search?: string | null
          occurred_at: string
          source?: string
          status?: string
          to_account_id?: string | null
          to_amount?: number | null
          to_currency?: string | null
          transfer_exchange_rate?: number | null
          transfer_exchange_rate_date?: string | null
          transfer_exchange_rate_origin?: string | null
          transfer_exchange_rate_provider?: string | null
          transfer_fx_rate_id?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          amount?: number
          base_amount?: number | null
          base_currency?: string | null
          category_id?: string | null
          client_request_id?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          description_search?: string | null
          exchange_rate?: number | null
          exchange_rate_date?: string | null
          exchange_rate_origin?: string | null
          exchange_rate_provider?: string | null
          fx_rate_id?: string | null
          household_id?: string
          id?: string
          is_archived?: boolean
          merchant?: string | null
          merchant_search?: string | null
          occurred_at?: string
          source?: string
          status?: string
          to_account_id?: string | null
          to_amount?: number | null
          to_currency?: string | null
          transfer_exchange_rate?: number | null
          transfer_exchange_rate_date?: string | null
          transfer_exchange_rate_origin?: string | null
          transfer_exchange_rate_provider?: string | null
          transfer_fx_rate_id?: string | null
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
            foreignKeyName: "transactions_fx_rate_id_fkey"
            columns: ["fx_rate_id"]
            isOneToOne: false
            referencedRelation: "fx_rates"
            referencedColumns: ["id"]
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
          {
            foreignKeyName: "transactions_transfer_fx_rate_id_fkey"
            columns: ["transfer_fx_rate_id"]
            isOneToOne: false
            referencedRelation: "fx_rates"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      account_balances: {
        Row: {
          account_id: string | null
          available_for_spending: boolean | null
          balance: number | null
          currency: string | null
          household_id: string | null
          include_in_net_worth: boolean | null
          is_liability: boolean | null
          overdraft_limit: number | null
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
      account_reserved_totals: {
        Row: {
          account_id: string | null
          household_id: string | null
          reserved: number | null
        }
        Relationships: [
          {
            foreignKeyName: "goal_reserve_events_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goal_reserve_events_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "account_balances"
            referencedColumns: ["account_id", "household_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_account_same_household"
            columns: ["account_id", "household_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_progress: {
        Row: {
          allocation_id: string | null
          category_id: string | null
          currency: string | null
          household_id: string | null
          month: string | null
          period_id: string | null
          planned: string | null
          remaining: string | null
          spent_cleared: string | null
          spent_pending: string | null
          unconverted_count: number | null
        }
        Relationships: [
          {
            foreignKeyName: "budget_allocations_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_allocations_category_same_household"
            columns: ["category_id", "household_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "budget_allocations_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_allocations_period_id_fkey"
            columns: ["period_id"]
            isOneToOne: false
            referencedRelation: "budget_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budget_allocations_period_same_household"
            columns: ["period_id", "household_id"]
            isOneToOne: false
            referencedRelation: "budget_periods"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      goal_reserved_totals: {
        Row: {
          goal_id: string | null
          household_id: string | null
          reserved: number | null
        }
        Relationships: [
          {
            foreignKeyName: "goal_reserve_events_goal_id_fkey"
            columns: ["goal_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goal_reserve_events_goal_same_household"
            columns: ["goal_id", "household_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "goal_reserve_events_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      transaction_effects: {
        Row: {
          account_id: string | null
          currency: string | null
          effect: number | null
          household_id: string | null
          is_archived: boolean | null
          occurred_at: string | null
          status: string | null
          transaction_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      advance_debt_due: {
        Args: { p_date: string; p_freq: string }
        Returns: string
      }
      archive_account: { Args: { p_account_id: string }; Returns: undefined }
      archive_budget_period: {
        Args: { p_period_id: string }
        Returns: undefined
      }
      archive_category: { Args: { p_category_id: string }; Returns: undefined }
      archive_debt_payment: {
        Args: { p_payment_id: string }
        Returns: undefined
      }
      archive_goal_reserve_event: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      archive_receipt: { Args: { p_receipt_id: string }; Returns: undefined }
      archive_recurring_rule: {
        Args: { p_rule_id: string }
        Returns: undefined
      }
      archive_savings_goal: { Args: { p_goal_id: string }; Returns: undefined }
      archive_savings_interest: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      archive_statement_import_profile: {
        Args: { p_profile_id: string }
        Returns: undefined
      }
      archive_transaction: {
        Args: { p_transaction_id: string }
        Returns: undefined
      }
      classify_tax_review: {
        Args: {
          p_household_id: string
          p_pack_id: string
          p_transaction_id: string
        }
        Returns: string
      }
      complete_account_reconciliation: {
        Args: { p_reconciliation_id: string }
        Returns: undefined
      }
      confirm_statement_allocations: {
        Args: {
          p_allocations: Json
          p_client_request_id: string
          p_line_id: string
        }
        Returns: undefined
      }
      confirm_statement_match: {
        Args: { p_match_id: string }
        Returns: undefined
      }
      consume_fx_provider_quota: {
        Args: { p_limit?: number; p_user_id: string; p_window_seconds?: number }
        Returns: {
          allowed: boolean
          remaining: number
          retry_after_seconds: number
        }[]
      }
      create_account_reconciliation: {
        Args: {
          p_account_id: string
          p_client_request_id: string
          p_closing_balance: string
          p_import_id?: string | null
          p_note?: string | null
          p_opening_balance: string
          p_period_end?: string | null
          p_period_start?: string | null
        }
        Returns: string
      }
      create_account_with_debt: {
        Args: {
          p_allows_extra_payment?: boolean | null
          p_annual_fee?: string | null
          p_apr?: string | null
          p_credit_limit?: string | null
          p_creditor?: string | null
          p_currency: string
          p_current_balance: string
          p_due_day?: number | null
          p_grace_period_days?: number | null
          p_household_id: string
          p_include_in_net_worth?: boolean | null
          p_initial_principal?: string | null
          p_institution?: string | null
          p_interest_rate_type?: string | null
          p_maturity_date?: string | null
          p_min_payment?: string | null
          p_min_payment_floor?: string | null
          p_min_payment_mode?: string | null
          p_min_payment_percent?: string | null
          p_name: string
          p_next_payment_date?: string | null
          p_payment_frequency?: string | null
          p_product_kind?: string | null
          p_promo_apr?: string | null
          p_promo_end_date?: string | null
          p_rate_reset_date?: string | null
          p_scheduled_payment?: string | null
          p_start_date?: string | null
          p_statement_day?: number | null
          p_strategy?: string | null
          p_term_months?: number | null
          p_type: string
        }
        Returns: string
      }
      create_account_with_savings: {
        Args: {
          p_apy?: string | null
          p_available_for_spending?: boolean | null
          p_compounding?: string | null
          p_contribution_frequency?: string | null
          p_currency: string
          p_current_balance: string
          p_goal_amount?: string | null
          p_goal_date?: string | null
          p_household_id: string
          p_include_in_net_worth?: boolean | null
          p_institution?: string | null
          p_maturity_date?: string | null
          p_name: string
          p_notice_period_days?: number | null
          p_planned_contribution?: string | null
          p_savings_kind?: string | null
          p_start_date?: string | null
        }
        Returns: string
      }
      create_reconciliation_adjustment: {
        Args: {
          p_amount: string
          p_client_request_id: string
          p_date: string
          p_reason: string
          p_reconciliation_id: string
        }
        Returns: string
      }
      create_tax_export_manifest: {
        Args: { p_household_id: string; p_pack_id: string }
        Returns: string
      }
      create_transaction_from_statement_line: {
        Args: {
          p_category_id?: string | null
          p_client_request_id: string
          p_line_id: string
          p_source_account_id?: string | null
          p_to_amount?: string | null
          p_transfer_exchange_rate?: string | null
          p_type: string
        }
        Returns: string
      }
      ensure_personal_setup: { Args: never; Returns: string }
      fail_checkout_intent: {
        Args: { p_error_code: string; p_intent_id: string }
        Returns: undefined
      }
      finalize_account_deletion: {
        Args: { p_household_id: string; p_tombstones: Json; p_user_id: string }
        Returns: undefined
      }
      finalize_checkout_intent: {
        Args: {
          p_checkout_expires_at: string
          p_checkout_url: string
          p_intent_id: string
          p_ls_checkout_id: string
        }
        Returns: undefined
      }
      generate_occurrences: {
        Args: { p_rule: string; p_until: string }
        Returns: number
      }
      get_household_entitlements: {
        Args: { p_household_id: string }
        Returns: {
          accounts_limit: number | null
          budgets_limit: number | null
          effective_until: string | null
          goals_limit: number | null
          plan: string
          receipt_ocr_limit: number | null
          recurring_rules_limit: number | null
          statement_imports_limit: number | null
          status: string | null
        }[]
      }
      get_ready_checkout_intent: {
        Args: { p_household_id: string }
        Returns: {
          billing_period: string
          checkout_expires_at: string
          checkout_url: string
          intent_id: string
          ls_variant_id: string
        }[]
      }
      get_report_cash_flow_daily: {
        Args: {
          p_account_ids?: string[] | null
          p_category_ids?: string[] | null
          p_currencies?: string[] | null
          p_date_from: string
          p_date_to: string
          p_household_id: string
        }
        Returns: {
          currency: string
          expense_amount: string
          income_amount: string
          report_date: string
          status: string
          transaction_count: number
        }[]
      }
      get_report_net_worth_daily: {
        Args: {
          p_account_ids?: string[] | null
          p_currencies?: string[] | null
          p_date_from: string
          p_date_to: string
          p_household_id: string
        }
        Returns: {
          account_count: number
          currency: string
          effect_count: number
          net_worth: string
          report_date: string
        }[]
      }
      get_report_spending_by_category: {
        Args: {
          p_account_ids?: string[] | null
          p_category_ids?: string[] | null
          p_currencies?: string[] | null
          p_date_from: string
          p_date_to: string
          p_household_id: string
        }
        Returns: {
          category_id: string
          category_key: string
          category_name: string
          currency: string
          expense_amount: string
          first_occurred_at: string
          last_occurred_at: string
          status: string
          transaction_count: number
        }[]
      }
      get_transactions_by_ids: {
        Args: { p_household_id: string; p_transaction_ids: string[] }
        Returns: {
          account_id: string
          amount: string
          base_amount: string | null
          category_id: string | null
          created_at: string
          currency: string
          description: string | null
          id: string
          is_archived: boolean
          merchant: string | null
          occurred_at: string
          source: string
          status: string
          to_account_id: string | null
          to_amount: string | null
          to_currency: string | null
          type: string
        }[]
      }
      household_plan_snapshot: {
        Args: { p_household_id: string }
        Returns: {
          accounts_limit: number
          budgets_limit: number
          effective_until: string
          goals_limit: number
          plan: string
          receipt_ocr_limit: number
          recurring_rules_limit: number
          statement_imports_limit: number
          status: string
        }[]
      }
      ignore_statement_line: {
        Args: { p_line_id: string; p_reason: string }
        Returns: undefined
      }
      list_account_ledger_page: {
        Args: {
          p_account_id: string
          p_cursor_created_at?: string | null
          p_cursor_id?: string | null
          p_cursor_occurred_at?: string | null
          p_household_id: string
          p_limit?: number | null
        }
        Returns: {
          account_id: string
          amount: string
          base_amount: string | null
          category_id: string | null
          created_at: string
          currency: string
          description: string | null
          id: string
          is_archived: boolean
          merchant: string | null
          occurred_at: string
          source: string
          status: string
          to_account_id: string | null
          to_amount: string | null
          to_currency: string | null
          type: string
        }[]
      }
      list_archived_transactions_page: {
        Args: {
          p_cursor_created_at?: string | null
          p_cursor_id?: string | null
          p_cursor_occurred_at?: string | null
          p_household_id: string
          p_limit?: number | null
        }
        Returns: {
          account_id: string
          amount: string
          base_amount: string
          category_id: string
          created_at: string
          currency: string
          description: string
          id: string
          is_archived: boolean
          merchant: string
          occurred_at: string
          source: string
          status: string
          to_account_id: string
          to_amount: string
          to_currency: string
          type: string
        }[]
      }
      list_debt_payments_page: {
        Args: {
          p_cursor_created_at?: string | null
          p_cursor_id?: string | null
          p_cursor_payment_date?: string | null
          p_debt_account_id: string
          p_household_id: string
          p_include_archived?: boolean | null
          p_limit?: number | null
        }
        Returns: {
          created_at: string
          debt_account_id: string
          debt_currency: string
          fee_source_amount: string
          fulfills_scheduled_payment: boolean
          id: string
          interest_source_amount: string
          is_archived: boolean
          notes: string | null
          payment_date: string
          payment_kind: string
          principal_debt_amount: string
          principal_source_amount: string
          source_account_id: string
          source_currency: string
          total_source_amount: string
          transfer_exchange_rate: string | null
        }[]
      }
      list_debt_rate_periods_page: {
        Args: {
          p_cursor_effective_from?: string | null
          p_cursor_id?: string | null
          p_debt_detail_id: string
          p_household_id: string
          p_limit?: number | null
        }
        Returns: {
          annual_rate: string
          debt_detail_id: string
          effective_from: string
          id: string
          note: string
          source: string
        }[]
      }
      list_goal_reserve_events_page: {
        Args: {
          p_cursor_created_at?: string | null
          p_cursor_id?: string | null
          p_cursor_occurred_at?: string | null
          p_goal_id: string
          p_household_id: string
          p_limit?: number | null
        }
        Returns: {
          account_id: string
          amount: string
          created_at: string
          currency: string
          event_type: string
          goal_id: string
          id: string
          is_archived: boolean
          note: string
          occurred_at: string
        }[]
      }
      list_receipt_audit_events_page: {
        Args: {
          p_cursor_created_at?: string | null
          p_cursor_id?: string | null
          p_household_id: string
          p_limit?: number | null
          p_receipt_id: string
        }
        Returns: {
          actor: string
          created_at: string
          detail: Json
          event_type: string
          id: string
        }[]
      }
      list_receipts_page: {
        Args: {
          p_cursor_created_at?: string | null
          p_cursor_id?: string | null
          p_cursor_receipt_date?: string | null
          p_household_id: string
          p_include_archived?: boolean | null
          p_limit?: number | null
        }
        Returns: {
          account_charge_amount: string
          account_currency: string
          content_fingerprint: string
          created_at: string
          created_by: string
          description: string
          discount: string
          household_id: string
          id: string
          image_sha256: string
          is_archived: boolean
          merchant: string
          ocr_locale: string
          possible_duplicate_confirmed: boolean
          receipt_currency: string
          receipt_date: string
          receipt_exchange_rate: string
          receipt_exchange_rate_date: string
          receipt_exchange_rate_origin: string
          receipt_exchange_rate_provider: string
          receipt_fx_rate_id: string
          receipt_total: string
          subtotal: string
          tax: string
          tip: string
          transaction_id: string
        }[]
      }
      list_savings_interest_events_page: {
        Args: {
          p_cursor_created_at?: string | null
          p_cursor_event_date?: string | null
          p_cursor_id?: string | null
          p_household_id: string
          p_limit?: number | null
          p_savings_account_id: string
        }
        Returns: {
          created_at: string
          currency: string
          event_date: string
          fee_amount: string
          gross_amount: string
          id: string
          is_archived: boolean
          net_amount: string
          note: string
          savings_account_id: string
          withholding_amount: string
        }[]
      }
      list_savings_rate_periods_page: {
        Args: {
          p_cursor_effective_from?: string | null
          p_cursor_id?: string | null
          p_household_id: string
          p_limit?: number | null
          p_savings_detail_id: string
        }
        Returns: {
          annual_rate: string
          effective_from: string
          id: string
          note: string
          savings_detail_id: string
          source: string
        }[]
      }
      list_transaction_currencies: {
        Args: { p_household_id: string }
        Returns: {
          currency: string
        }[]
      }
      list_transactions_page: {
        Args: {
          p_account_id?: string | null
          p_category_id?: string | null
          p_currency?: string | null
          p_cursor_created_at?: string | null
          p_cursor_id?: string | null
          p_cursor_occurred_at?: string | null
          p_date_from?: string | null
          p_date_to?: string | null
          p_household_id: string
          p_limit?: number | null
          p_search?: string | null
          p_type?: string | null
          p_without_category?: boolean | null
        }
        Returns: {
          account_id: string
          amount: string
          base_amount: string | null
          category_id: string | null
          created_at: string
          currency: string
          description: string | null
          id: string
          is_archived: boolean
          merchant: string | null
          occurred_at: string
          source: string
          status: string
          to_account_id: string | null
          to_amount: string | null
          to_currency: string | null
          type: string
        }[]
      }
      mark_occurrence_paid: {
        Args: { p_occurrence: string; p_paid_date?: string }
        Returns: string
      }
      mark_occurrence_skipped: {
        Args: { p_occurrence: string }
        Returns: undefined
      }
      open_tax_classification: {
        Args: {
          p_household_id: string
          p_pack_id: string
          p_transaction_id: string
        }
        Returns: string
      }
      override_tax_classification: {
        Args: { p_label: string; p_reason: string; p_review_id: string }
        Returns: undefined
      }
      process_lemon_squeezy_webhook: {
        Args: {
          p_event_name: string
          p_ls_signature: string
          p_payload: Json
          p_resource_id: string
          p_resource_type: string
          p_test_mode: boolean
        }
        Returns: string
      }
      purge_expired_deletion_tombstones: { Args: never; Returns: undefined }
      raise_entitlement_limit_exceeded: {
        Args: {
          p_current: number
          p_feature: string
          p_limit: number
          p_limit_type: string
          p_period?: string | null
          p_plan: string
        }
        Returns: undefined
      }
      record_card_charge: {
        Args: {
          p_amount: string
          p_card_account_id: string
          p_charge_date: string
          p_charge_kind: string
          p_client_request_id: string
          p_notes?: string | null
        }
        Returns: string
      }
      record_debt_payment: {
        Args: {
          p_client_request_id: string
          p_debt_account_id: string
          p_fee_source_amount: string
          p_fulfills_scheduled_payment?: boolean | null
          p_interest_source_amount: string
          p_notes?: string | null
          p_payment_date: string
          p_payment_kind: string
          p_principal_debt_amount: string
          p_principal_source_amount: string
          p_source_account_id: string
          p_total_source_amount: string
          p_transfer_exchange_rate?: string | null
        }
        Returns: string
      }
      record_deletion_attempt_failure: {
        Args: { p_error_code: string; p_user_id: string }
        Returns: undefined
      }
      record_receipt_expense: {
        Args: {
          p_account_charge_amount: string
          p_account_decimals: number
          p_account_id: string
          p_base_fx_rate_id: string | null
          p_base_provider: string | null
          p_base_rate: string | null
          p_base_rate_date: string | null
          p_base_rate_origin: string | null
          p_category_id: string | null
          p_client_request_id: string
          p_content_fingerprint: string
          p_description: string | null
          p_discount: string | null
          p_image_sha256: string
          p_items: Json
          p_merchant: string | null
          p_note: string | null
          p_ocr_locale: string | null
          p_possible_duplicate_confirmed: boolean
          p_receipt_currency: string
          p_receipt_date: string
          p_receipt_fx_rate_id: string | null
          p_receipt_provider: string | null
          p_receipt_rate: string | null
          p_receipt_rate_date: string | null
          p_receipt_rate_origin: string | null
          p_receipt_total: string
          p_status: string
          p_subtotal: string | null
          p_tax: string | null
          p_tip: string | null
        }
        Returns: Json
      }
      record_reconciliation_audit: {
        Args: {
          p_action: string
          p_household_id: string
          p_metadata?: Json | null
          p_reconciliation_id: string
        }
        Returns: undefined
      }
      record_savings_interest: {
        Args: {
          p_client_request_id: string
          p_event_date: string
          p_fee_amount: string
          p_gross_amount: string
          p_note?: string | null
          p_savings_account_id: string
          p_withholding_amount: string
        }
        Returns: string
      }
      release_goal_funds: {
        Args: {
          p_account_id: string
          p_amount: string
          p_client_request_id: string
          p_goal_id: string
          p_note?: string | null
          p_occurred_at: string
        }
        Returns: string
      }
      reopen_account_reconciliation: {
        Args: { p_reconciliation_id: string }
        Returns: undefined
      }
      reserve_checkout_intent: {
        Args: {
          p_billing_period: string
          p_household_id: string
          p_lease_seconds?: number | null
          p_ls_variant_id: string
          p_requested_by: string
        }
        Returns: {
          checkout_expires_at: string
          checkout_url: string
          intent_id: string
          lease_expires_at: string
          outcome: string
        }[]
      }
      reserve_goal_funds: {
        Args: {
          p_account_id: string
          p_amount: string
          p_client_request_id: string
          p_goal_id: string
          p_note?: string | null
          p_occurred_at: string
        }
        Returns: string
      }
      restore_account: { Args: { p_account_id: string }; Returns: undefined }
      restore_budget_period: {
        Args: { p_period_id: string }
        Returns: undefined
      }
      restore_category: { Args: { p_category_id: string }; Returns: undefined }
      restore_debt_payment: {
        Args: { p_payment_id: string }
        Returns: undefined
      }
      restore_goal_reserve_event: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      restore_occurrence: { Args: { p_occurrence: string }; Returns: undefined }
      restore_receipt: { Args: { p_receipt_id: string }; Returns: undefined }
      restore_recurring_rule: {
        Args: { p_rule_id: string }
        Returns: undefined
      }
      restore_savings_goal: { Args: { p_goal_id: string }; Returns: undefined }
      restore_savings_interest: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      restore_statement_import_profile: {
        Args: { p_profile_id: string }
        Returns: undefined
      }
      restore_statement_line: {
        Args: { p_line_id: string }
        Returns: undefined
      }
      restore_transaction: {
        Args: { p_transaction_id: string }
        Returns: undefined
      }
      review_tax_classification: {
        Args: { p_label: string; p_review_id: string }
        Returns: undefined
      }
      save_debt_contract: {
        Args: {
          p_account_id: string
          p_amortization_method?: string | null
          p_balloon_amount?: string | null
          p_contract_start_date?: string | null
          p_contract_status?: string | null
          p_contractual_payment_amount?: string | null
          p_creditor?: string | null
          p_current_apr?: string | null
          p_day_count_basis?: string | null
          p_first_payment_date?: string | null
          p_initial_rate_effective_from?: string | null
          p_interest_calculation_method?: string | null
          p_interest_only_installments?: number | null
          p_next_payment_date?: string | null
          p_original_principal?: string | null
          p_original_term_installments?: number | null
          p_payment_frequency?: string | null
          p_periodic_fee?: string | null
          p_prepayment_penalty_type?: string | null
          p_prepayment_penalty_value?: string | null
          p_rate_type?: string | null
          p_remaining_installments?: number | null
          p_scheduled_maturity_date?: string | null
        }
        Returns: string
      }
      save_savings_goal: {
        Args: {
          p_currency: string
          p_emergency_months?: number | null
          p_funding_mode: string
          p_goal_id: string
          p_goal_type: string
          p_household_id?: string | null
          p_include_in_safe_to_spend?: boolean | null
          p_linked_account_id?: string | null
          p_note?: string | null
          p_priority?: string | null
          p_status?: string | null
          p_target_amount: string
          p_target_date?: string | null
          p_title: string
        }
        Returns: string
      }
      statement_line_is_locked: {
        Args: { p_line_id: string }
        Returns: boolean
      }
      summarize_debt_payments: {
        Args: { p_debt_account_id: string; p_household_id: string }
        Returns: {
          archived_count: number
          debt_currency: string | null
          fee_paid: string
          interest_paid: string
          payment_count: number
          principal_paid: string
          principal_paid_debt: string
          scheduled_fulfilled_count: number
          source_currency: string | null
          source_currency_count: number
          total_paid: string
        }[]
      }
      summarize_essential_spend: {
        Args: { p_household_id: string; p_since: string; p_until: string }
        Returns: {
          base_currency: string
          cleared_count: number
          cleared_total: string
          pending_count: number
          pending_total: string
          unconverted_count: number
          window_since: string
          window_until: string
        }[]
      }
      summarize_goal_account_reserves: {
        Args: { p_household_id: string }
        Returns: {
          account_id: string
          currency: string
          goal_id: string
          reserved: string
        }[]
      }
      summarize_savings_interest: {
        Args: { p_household_id: string }
        Returns: {
          currency: string
          event_count: number
          fee_amount: string
          gross_amount: string
          net_amount: string
          savings_account_id: string
          withholding_amount: string
        }[]
      }
      transaction_search_key: { Args: { p_value: string }; Returns: string }
      unconfirm_statement_match: {
        Args: { p_match_id: string }
        Returns: undefined
      }
      update_account_with_debt: {
        Args: {
          p_account_id: string
          p_allows_extra_payment?: boolean | null
          p_annual_fee?: string | null
          p_apr?: string | null
          p_credit_limit?: string | null
          p_creditor?: string | null
          p_due_day?: number | null
          p_grace_period_days?: number | null
          p_include_in_net_worth?: boolean | null
          p_initial_principal?: string | null
          p_institution?: string | null
          p_interest_rate_type?: string | null
          p_maturity_date?: string | null
          p_min_payment?: string | null
          p_min_payment_floor?: string | null
          p_min_payment_mode?: string | null
          p_min_payment_percent?: string | null
          p_name: string
          p_next_payment_date?: string | null
          p_payment_frequency?: string | null
          p_product_kind?: string | null
          p_promo_apr?: string | null
          p_promo_end_date?: string | null
          p_rate_reset_date?: string | null
          p_scheduled_payment?: string | null
          p_start_date?: string | null
          p_statement_day?: number | null
          p_strategy?: string | null
          p_term_months?: number | null
        }
        Returns: undefined
      }
      update_account_with_savings: {
        Args: {
          p_account_id: string
          p_apy?: string | null
          p_available_for_spending?: boolean | null
          p_compounding?: string | null
          p_contribution_frequency?: string | null
          p_goal_amount?: string | null
          p_goal_date?: string | null
          p_include_in_net_worth?: boolean | null
          p_institution?: string | null
          p_maturity_date?: string | null
          p_name: string
          p_notice_period_days?: number | null
          p_planned_contribution?: string | null
          p_savings_kind?: string | null
          p_start_date?: string | null
        }
        Returns: undefined
      }
      update_receipt_expense: {
        Args: {
          p_category_id: string | null
          p_description: string | null
          p_discount: string | null
          p_items: Json
          p_merchant: string | null
          p_note: string | null
          p_receipt_date: string
          p_receipt_id: string
          p_status: string
          p_subtotal: string | null
          p_tax: string | null
          p_tip: string | null
        }
        Returns: undefined
      }
      verify_active_session: {
        Args: { p_session_id: string; p_user_id: string }
        Returns: boolean
      }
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
export type TransactionUpdate = Tbl['transactions']['Update']
export type AccountBalanceRow = Vw['account_balances']['Row']
export type RecurringRuleRow = Tbl['recurring_rules']['Row']
export type RecurringRuleInsert = Tbl['recurring_rules']['Insert']
export type RecurringOccurrenceRow = Tbl['recurring_occurrences']['Row']
export type BudgetPeriodRow = Tbl['budget_periods']['Row']
export type BudgetAllocationRow = Tbl['budget_allocations']['Insert']
export type BudgetProgressRow = Vw['budget_progress']['Row']
export type DebtDetailRow = Tbl['debt_details']['Row']
export type DebtDetailInsert = Tbl['debt_details']['Insert']
export type SavingsDetailRow = Tbl['savings_details']['Row']
export type SavingsDetailInsert = Tbl['savings_details']['Insert']
export type DebtPaymentRow = Tbl['debt_payments']['Row']
export type DebtPaymentInsert = Tbl['debt_payments']['Insert']
export type DebtRatePeriodRow = Tbl['debt_rate_periods']['Row']
export type DebtRatePeriodInsert = Tbl['debt_rate_periods']['Insert']
export type SavingsGoalRow = Tbl['savings_goals']['Row']
export type SavingsGoalInsert = Tbl['savings_goals']['Insert']
export type GoalReserveEventRow = Tbl['goal_reserve_events']['Row']
export type SavingsRatePeriodRow = Tbl['savings_rate_periods']['Row']
export type SavingsRatePeriodInsert = Tbl['savings_rate_periods']['Insert']
export type SavingsInterestEventRow = Tbl['savings_interest_events']['Row']
export type AccountReservedTotalRow = Vw['account_reserved_totals']['Row']
export type GoalReservedTotalRow = Vw['goal_reserved_totals']['Row']
export type BankStatementImportRow = Tbl['bank_statement_imports']['Row']
export type BankStatementImportInsert = Tbl['bank_statement_imports']['Insert']
export type BankStatementLineRow = Tbl['bank_statement_lines']['Row']
export type BankStatementLineInsert = Tbl['bank_statement_lines']['Insert']
export type StatementMatchRow = Tbl['statement_transaction_matches']['Row']
export type StatementMatchInsert = Tbl['statement_transaction_matches']['Insert']
export type AccountReconciliationRow = Tbl['account_reconciliations']['Row']
export type ReconciliationItemRow = Tbl['reconciliation_items']['Row']
export type ReconciliationAuditRow = Tbl['reconciliation_audit_events']['Row']
export type TransactionEffectRow = Vw['transaction_effects']['Row']
export type StatementImportProfileRow = Tbl['statement_import_profiles']['Row']
export type StatementImportProfileInsert =
  Tbl['statement_import_profiles']['Insert']
export type StatementImportProfileUpdate =
  Tbl['statement_import_profiles']['Update']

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

export type FxRateRow = Tbl['fx_rates']['Row']
export type FxRateInsert = Tbl['fx_rates']['Insert']
export type FxSyncStateRow = Tbl['fx_sync_state']['Row']
export type ReceiptRow = Tbl['receipts']['Row']
export type ReceiptItemRow = Tbl['receipt_items']['Row']
export type ReceiptAuditRow = Tbl['receipt_audit_events']['Row']

/** Etapa 6A.3b — the single typed shape for get_household_entitlements()'s
 *  return row. */
export type HouseholdEntitlementsRow =
  Database['public']['Functions']['get_household_entitlements']['Returns'][number]
