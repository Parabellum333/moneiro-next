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
          created_at: string
          household_id: string
          id: string
          is_archived: boolean
          is_default: boolean
          is_essential: boolean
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
          is_essential?: boolean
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
          is_essential?: boolean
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
      receipts: {
        Row: {
          account_charge_amount: string
          account_currency: string
          client_request_id: string
          content_fingerprint: string
          created_at: string
          created_by: string
          description: string | null
          discount: string | null
          household_id: string
          id: string
          image_sha256: string
          is_archived: boolean
          merchant: string | null
          ocr_locale: string | null
          possible_duplicate_confirmed: boolean
          receipt_currency: string
          receipt_date: string
          receipt_exchange_rate: string | null
          receipt_exchange_rate_date: string | null
          receipt_exchange_rate_origin: string | null
          receipt_exchange_rate_provider: string | null
          receipt_fx_rate_id: string | null
          receipt_total: string
          subtotal: string | null
          tax: string | null
          tip: string | null
          transaction_id: string
          updated_at: string
        }
        Insert: {
          account_charge_amount: string
          account_currency: string
          client_request_id: string
          content_fingerprint: string
          created_at?: string
          created_by: string
          description?: string | null
          discount?: string | null
          household_id: string
          id?: string
          image_sha256: string
          is_archived?: boolean
          merchant?: string | null
          ocr_locale?: string | null
          possible_duplicate_confirmed?: boolean
          receipt_currency: string
          receipt_date: string
          receipt_exchange_rate?: string | null
          receipt_exchange_rate_date?: string | null
          receipt_exchange_rate_origin?: string | null
          receipt_exchange_rate_provider?: string | null
          receipt_fx_rate_id?: string | null
          receipt_total: string
          subtotal?: string | null
          tax?: string | null
          tip?: string | null
          transaction_id: string
          updated_at?: string
        }
        Update: {
          account_charge_amount?: string
          account_currency?: string
          is_archived?: boolean
          merchant?: string | null
          receipt_date?: string
        }
        Relationships: []
      }
      receipt_items: {
        Row: {
          created_at: string
          description: string
          household_id: string
          id: string
          line_total: string | null
          position: number
          quantity: string | null
          receipt_id: string
          unit_price: string | null
        }
        Insert: {
          created_at?: string
          description: string
          household_id: string
          id?: string
          line_total?: string | null
          position: number
          quantity?: string | null
          receipt_id: string
          unit_price?: string | null
        }
        Update: {
          description?: string
          line_total?: string | null
          position?: number
          quantity?: string | null
          unit_price?: string | null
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
          detail?: Json
          event_type?: string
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
          client_request_id: string | null
          created_at: string
          currency: string
          description: string | null
          exchange_rate: number | null
          exchange_rate_date: string | null
          exchange_rate_origin: string | null
          exchange_rate_provider: string | null
          fx_rate_id: string | null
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
          exchange_rate?: number | null
          exchange_rate_date?: string | null
          exchange_rate_origin?: string | null
          exchange_rate_provider?: string | null
          fx_rate_id?: string | null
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
          exchange_rate?: number | null
          exchange_rate_date?: string | null
          exchange_rate_origin?: string | null
          exchange_rate_provider?: string | null
          fx_rate_id?: string | null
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
      archive_debt_payment: {
        Args: { p_payment_id: string }
        Returns: undefined
      }
      archive_goal_reserve_event: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      archive_savings_interest: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      archive_receipt: {
        Args: { p_receipt_id: string }
        Returns: undefined
      }
      restore_receipt: {
        Args: { p_receipt_id: string }
        Returns: undefined
      }
      record_receipt_expense: {
        Args: {
          p_client_request_id: string
          p_account_id: string
          p_category_id: string | null
          p_status: string
          p_note: string | null
          p_merchant: string | null
          p_description: string | null
          p_receipt_date: string
          p_receipt_currency: string
          p_receipt_total: string
          p_subtotal: string | null
          p_tax: string | null
          p_discount: string | null
          p_tip: string | null
          p_account_charge_amount: string
          p_account_decimals: number
          p_receipt_rate: string | null
          p_receipt_rate_origin: string | null
          p_receipt_fx_rate_id: string | null
          p_receipt_rate_date: string | null
          p_receipt_provider: string | null
          p_base_rate: string | null
          p_base_rate_origin: string | null
          p_base_fx_rate_id: string | null
          p_base_rate_date: string | null
          p_base_provider: string | null
          p_image_sha256: string
          p_content_fingerprint: string
          p_ocr_locale: string | null
          p_possible_duplicate_confirmed: boolean
          p_items: Json
        }
        Returns: Json
      }
      update_receipt_expense: {
        Args: {
          p_receipt_id: string
          p_category_id: string | null
          p_status: string
          p_note: string | null
          p_merchant: string | null
          p_description: string | null
          p_receipt_date: string
          p_subtotal: string | null
          p_tax: string | null
          p_discount: string | null
          p_tip: string | null
          p_items: Json
        }
        Returns: undefined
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
      create_account_reconciliation: {
        Args: {
          p_account_id: string
          p_client_request_id: string
          p_closing_balance: string
          p_import_id?: string
          p_note?: string
          p_opening_balance: string
          p_period_end?: string
          p_period_start?: string
        }
        Returns: string
      }
      create_account_with_debt: {
        Args: {
          p_allows_extra_payment?: boolean
          p_annual_fee?: string
          p_apr?: string
          p_credit_limit?: string
          p_creditor?: string
          p_currency: string
          p_current_balance: string
          p_due_day?: number
          p_grace_period_days?: number
          p_household_id: string
          p_include_in_net_worth?: boolean
          p_initial_principal?: string
          p_institution?: string
          p_interest_rate_type?: string
          p_maturity_date?: string
          p_min_payment?: string
          p_min_payment_floor?: string
          p_min_payment_mode?: string
          p_min_payment_percent?: string
          p_name: string
          p_next_payment_date?: string
          p_payment_frequency?: string
          p_product_kind?: string
          p_promo_apr?: string
          p_promo_end_date?: string
          p_rate_reset_date?: string
          p_scheduled_payment?: string
          p_start_date?: string
          p_statement_day?: number
          p_strategy?: string
          p_term_months?: number
          p_type: string
        }
        Returns: string
      }
      create_account_with_savings: {
        Args: {
          p_apy?: string
          p_available_for_spending?: boolean
          p_compounding?: string
          p_contribution_frequency?: string
          p_currency: string
          p_current_balance: string
          p_goal_amount?: string
          p_goal_date?: string
          p_household_id: string
          p_include_in_net_worth?: boolean
          p_institution?: string
          p_maturity_date?: string
          p_name: string
          p_notice_period_days?: number
          p_planned_contribution?: string
          p_savings_kind?: string
          p_start_date?: string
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
      create_transaction_from_statement_line: {
        Args: {
          p_category_id?: string
          p_client_request_id: string
          p_line_id: string
          p_source_account_id?: string
          p_to_amount?: string
          p_transfer_exchange_rate?: string
          p_type: string
        }
        Returns: string
      }
      ensure_personal_setup: { Args: never; Returns: string }
      generate_occurrences: {
        Args: { p_rule: string; p_until: string }
        Returns: number
      }
      // Etapa 6A.3b — hand-maintained, not machine-regenerated: `supabase
      // gen types --local` (the only remote-free variant of the repo's own
      // generation mechanism) was tried first, but it drops every `| null`
      // union from RPC Args/Returns shapes for this schema (a demonstrated
      // CLI defect, not a real signature change — reproduced against this
      // exact function and reverted rather than silently weakening every
      // other RPC's types in this file). This entry mirrors
      // get_household_entitlements(household_id)'s real `returns table (...)`
      // in supabase/migrations/20260730094607_billing_entitlement_enforcement.sql
      // exactly: `plan` is always 'free'/'pro' (never null); every other
      // column is genuinely nullable (no subscription → status/
      // effective_until are null; Pro → every limit is null).
      get_household_entitlements: {
        Args: { p_household_id: string }
        Returns: {
          plan: string
          status: string | null
          effective_until: string | null
          accounts_limit: number | null
          budgets_limit: number | null
          recurring_rules_limit: number | null
          goals_limit: number | null
          statement_imports_limit: number | null
          receipt_ocr_limit: number | null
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
      record_card_charge: {
        Args: {
          p_amount: string
          p_card_account_id: string
          p_charge_date: string
          p_charge_kind: string
          p_client_request_id: string
          p_notes?: string
        }
        Returns: string
      }
      record_debt_payment: {
        Args: {
          p_client_request_id: string
          p_debt_account_id: string
          p_fee_source_amount: string
          p_fulfills_scheduled_payment?: boolean
          p_interest_source_amount: string
          p_notes?: string
          p_payment_date: string
          p_payment_kind: string
          p_principal_debt_amount: string
          p_principal_source_amount: string
          p_source_account_id: string
          p_total_source_amount: string
          p_transfer_exchange_rate?: string
        }
        Returns: string
      }
      record_reconciliation_audit: {
        Args: {
          p_action: string
          p_household_id: string
          p_metadata?: Json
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
          p_note?: string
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
          p_note?: string
          p_occurred_at: string
        }
        Returns: string
      }
      reopen_account_reconciliation: {
        Args: { p_reconciliation_id: string }
        Returns: undefined
      }
      reserve_goal_funds: {
        Args: {
          p_account_id: string
          p_amount: string
          p_client_request_id: string
          p_goal_id: string
          p_note?: string
          p_occurred_at: string
        }
        Returns: string
      }
      restore_occurrence: { Args: { p_occurrence: string }; Returns: undefined }
      save_debt_contract: {
        Args: {
          p_account_id: string
          p_amortization_method?: string
          p_balloon_amount?: string
          p_contract_start_date?: string
          p_contract_status?: string
          p_contractual_payment_amount?: string
          p_creditor?: string
          p_current_apr?: string
          p_day_count_basis?: string
          p_first_payment_date?: string
          p_initial_rate_effective_from?: string
          p_interest_calculation_method?: string
          p_interest_only_installments?: number
          p_next_payment_date?: string
          p_original_principal?: string
          p_original_term_installments?: number
          p_payment_frequency?: string
          p_periodic_fee?: string
          p_prepayment_penalty_type?: string
          p_prepayment_penalty_value?: string
          p_rate_type?: string
          p_remaining_installments?: number
          p_scheduled_maturity_date?: string
        }
        Returns: string
      }
      save_savings_goal: {
        Args: {
          p_currency: string
          p_emergency_months?: number
          p_funding_mode: string
          p_goal_id: string
          p_goal_type: string
          p_household_id?: string
          p_include_in_safe_to_spend?: boolean
          p_linked_account_id?: string
          p_note?: string
          p_priority?: string
          p_status?: string
          p_target_amount: string
          p_target_date?: string
          p_title: string
        }
        Returns: string
      }
      unconfirm_statement_match: {
        Args: { p_match_id: string }
        Returns: undefined
      }
      update_account_with_debt: {
        Args: {
          p_account_id: string
          p_allows_extra_payment?: boolean
          p_annual_fee?: string
          p_apr?: string
          p_credit_limit?: string
          p_creditor?: string
          p_due_day?: number
          p_grace_period_days?: number
          p_include_in_net_worth?: boolean
          p_initial_principal?: string
          p_institution?: string
          p_interest_rate_type?: string
          p_maturity_date?: string
          p_min_payment?: string
          p_min_payment_floor?: string
          p_min_payment_mode?: string
          p_min_payment_percent?: string
          p_name: string
          p_next_payment_date?: string
          p_payment_frequency?: string
          p_product_kind?: string
          p_promo_apr?: string
          p_promo_end_date?: string
          p_rate_reset_date?: string
          p_scheduled_payment?: string
          p_start_date?: string
          p_statement_day?: number
          p_strategy?: string
          p_term_months?: number
        }
        Returns: undefined
      }
      update_account_with_savings: {
        Args: {
          p_account_id: string
          p_apy?: string
          p_available_for_spending?: boolean
          p_compounding?: string
          p_contribution_frequency?: string
          p_goal_amount?: string
          p_goal_date?: string
          p_include_in_net_worth?: boolean
          p_institution?: string
          p_maturity_date?: string
          p_name: string
          p_notice_period_days?: number
          p_planned_contribution?: string
          p_savings_kind?: string
          p_start_date?: string
        }
        Returns: undefined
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
