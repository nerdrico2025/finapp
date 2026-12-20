export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

// ─── Supabase Database type (inline — required for PostgREST type inference) ──

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          email: string
          full_name: string | null
          avatar_url: string | null
          currency: string
          locale: string
          role: 'admin' | 'user'
          created_by: string | null
          created_at: string
          updated_at: string
          google_access_token: string | null
          google_refresh_token: string | null
          google_token_expiry: string | null
          plan_type: 'free' | 'pro_pf' | 'pro_pj'
          plan_pf_active: boolean
          plan_pj_active: boolean
          stripe_customer_id: string | null
          subscription_id: string | null
          subscription_status: string | null
          current_period_end: string | null
          show_swing_trades: boolean
          show_option_trades: boolean
        }
        Insert: {
          id: string
          email: string
          full_name?: string | null
          avatar_url?: string | null
          currency?: string
          locale?: string
          role?: 'admin' | 'user'
          created_by?: string | null
          created_at?: string
          updated_at?: string
          google_access_token?: string | null
          google_refresh_token?: string | null
          google_token_expiry?: string | null
          plan_type?: 'free' | 'pro_pf' | 'pro_pj'
          plan_pf_active?: boolean
          plan_pj_active?: boolean
          stripe_customer_id?: string | null
          subscription_id?: string | null
          subscription_status?: string | null
          current_period_end?: string | null
          show_swing_trades?: boolean
          show_option_trades?: boolean
        }
        Update: {
          email?: string
          full_name?: string | null
          avatar_url?: string | null
          currency?: string
          locale?: string
          role?: 'admin' | 'user'
          created_by?: string | null
          updated_at?: string
          google_access_token?: string | null
          google_refresh_token?: string | null
          google_token_expiry?: string | null
          plan_type?: 'free' | 'pro_pf' | 'pro_pj'
          plan_pf_active?: boolean
          plan_pj_active?: boolean
          stripe_customer_id?: string | null
          subscription_id?: string | null
          subscription_status?: string | null
          current_period_end?: string | null
          show_swing_trades?: boolean
          show_option_trades?: boolean
        }
        Relationships: never[]
      }
      accounts: {
        Row: {
          id: string
          user_id: string
          entity_id: string | null
          name: string
          type: 'checking' | 'savings' | 'credit_card' | 'investment' | 'wallet' | 'other'
          balance: number
          initial_balance: number
          color: string | null
          icon: string | null
          is_active: boolean
          include_in_total: boolean
          total_contributed: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          entity_id?: string | null
          name: string
          type: 'checking' | 'savings' | 'credit_card' | 'investment' | 'wallet' | 'other'
          balance: number
          initial_balance: number
          color?: string | null
          icon?: string | null
          is_active?: boolean
          include_in_total?: boolean
          total_contributed?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          entity_id?: string | null
          name?: string
          type?: 'checking' | 'savings' | 'credit_card' | 'investment' | 'wallet' | 'other'
          balance?: number
          initial_balance?: number
          color?: string | null
          icon?: string | null
          is_active?: boolean
          include_in_total?: boolean
          total_contributed?: number
          updated_at?: string
        }
        Relationships: never[]
      }
      categories: {
        Row: {
          id: string
          user_id: string | null
          entity_id: string | null
          name: string
          type: 'income' | 'expense'
          color: string | null
          icon: string | null
          parent_id: string | null
          is_default: boolean
          dre_group: string | null
          nature: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id?: string | null
          entity_id?: string | null
          name: string
          type: 'income' | 'expense'
          color?: string | null
          icon?: string | null
          parent_id?: string | null
          is_default?: boolean
          dre_group?: string | null
          nature?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          entity_id?: string | null
          name?: string
          type?: 'income' | 'expense'
          color?: string | null
          icon?: string | null
          parent_id?: string | null
          is_default?: boolean
          dre_group?: string | null
          nature?: string | null
          updated_at?: string
        }
        Relationships: never[]
      }
      transactions: {
        Row: {
          id: string
          user_id: string
          entity_id: string | null
          account_id: string
          category_id: string | null
          category_source: 'manual' | 'rule' | 'ai' | 'keyword' | 'auto' | 'propagated' | null
          type: 'income' | 'expense' | 'transfer' | 'investment_out' | 'investment_in'
          amount: number
          description: string | null
          notes: string | null
          date: string
          status: 'pending' | 'completed' | 'cancelled'
          recurring_rule_id: string | null
          destination_account_id: string | null
          transfer_amount: number | null
          transfer_pair_id: string | null
          is_mirror: boolean
          transfer_status: TransferStatus | null
          tags: string[] | null
          attachments: string[] | null
          import_hash: string | null
          bank_transaction_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          entity_id?: string | null
          account_id: string
          category_id?: string | null
          category_source?: 'manual' | 'rule' | 'ai' | 'keyword' | 'auto' | 'propagated' | null
          type: 'income' | 'expense' | 'transfer' | 'investment_out' | 'investment_in'
          amount: number
          description?: string | null
          notes?: string | null
          date: string
          status?: 'pending' | 'completed' | 'cancelled'
          recurring_rule_id?: string | null
          destination_account_id?: string | null
          transfer_amount?: number | null
          transfer_pair_id?: string | null
          is_mirror?: boolean
          transfer_status?: TransferStatus | null
          tags?: string[] | null
          attachments?: string[] | null
          import_hash?: string | null
          bank_transaction_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          entity_id?: string | null
          account_id?: string
          category_id?: string | null
          category_source?: 'manual' | 'rule' | 'ai' | 'keyword' | 'auto' | 'propagated' | null
          type?: 'income' | 'expense' | 'transfer' | 'investment_out' | 'investment_in'
          amount?: number
          description?: string | null
          notes?: string | null
          date?: string
          status?: 'pending' | 'completed' | 'cancelled'
          destination_account_id?: string | null
          transfer_amount?: number | null
          transfer_pair_id?: string | null
          is_mirror?: boolean
          transfer_status?: TransferStatus | null
          tags?: string[] | null
          attachments?: string[] | null
          import_hash?: string | null
          bank_transaction_id?: string | null
          updated_at?: string
        }
        Relationships: never[]
      }
      recurring_rules: {
        Row: {
          id: string
          user_id: string
          entity_id: string | null
          account_id: string
          category_id: string | null
          type: 'income' | 'expense' | 'transfer'
          amount: number
          name: string
          frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'
          start_date: string
          end_date: string | null
          next_date: string
          last_generated_date: string | null
          is_active: boolean
          auto_create: boolean
          bill_alert_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          entity_id?: string | null
          account_id: string
          category_id?: string | null
          type: 'income' | 'expense' | 'transfer'
          amount: number
          name: string
          frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'
          start_date: string
          end_date?: string | null
          next_date: string
          last_generated_date?: string | null
          is_active?: boolean
          auto_create?: boolean
          bill_alert_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          entity_id?: string | null
          account_id?: string
          category_id?: string | null
          type?: 'income' | 'expense' | 'transfer'
          amount?: number
          name?: string
          frequency?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'
          start_date?: string
          end_date?: string | null
          next_date?: string
          last_generated_date?: string | null
          is_active?: boolean
          auto_create?: boolean
          bill_alert_id?: string | null
          updated_at?: string
        }
        Relationships: never[]
      }
      bill_alerts: {
        Row: {
          id: string
          user_id: string
          entity_id: string | null
          name: string
          amount: number | null
          type: 'income' | 'expense'
          frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'
          /** Só relevante quando frequency = 'monthly' — ver next_date para as demais. */
          day_of_month: number | null
          /** Âncora de recorrência para frequency != 'monthly' (mesmo espírito de
           *  recurring_rules.next_date). NULL para alertas mensais que ainda usam
           *  só day_of_month. */
          next_date: string | null
          days_before: number
          is_active: boolean
          end_date: string | null
          created_at: string
          updated_at: string
          google_event_id: string | null
          google_reminder_event_id: string | null
        }
        Insert: {
          id?: string
          user_id: string
          entity_id?: string | null
          name: string
          amount?: number | null
          type?: 'income' | 'expense'
          frequency?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'
          day_of_month?: number | null
          next_date?: string | null
          days_before?: number
          is_active?: boolean
          end_date?: string | null
          created_at?: string
          updated_at?: string
          google_event_id?: string | null
          google_reminder_event_id?: string | null
        }
        Update: {
          entity_id?: string | null
          name?: string
          amount?: number | null
          type?: 'income' | 'expense'
          frequency?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'
          day_of_month?: number | null
          next_date?: string | null
          days_before?: number
          is_active?: boolean
          end_date?: string | null
          updated_at?: string
          google_event_id?: string | null
          google_reminder_event_id?: string | null
        }
        Relationships: never[]
      }
      budgets: {
        Row: {
          id: string
          user_id: string
          entity_id: string | null
          category_id: string
          name: string
          amount: number
          period_start: string
          period_end: string
          spent: number
          is_recurring: boolean
          recurrence_frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | null
          alert_threshold: number | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          entity_id?: string | null
          category_id: string
          name: string
          amount: number
          period_start: string
          period_end: string
          spent?: number
          is_recurring?: boolean
          recurrence_frequency?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | null
          alert_threshold?: number | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          entity_id?: string | null
          category_id?: string
          name?: string
          amount?: number
          period_start?: string
          period_end?: string
          spent?: number
          is_recurring?: boolean
          recurrence_frequency?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | null
          alert_threshold?: number | null
          updated_at?: string
        }
        Relationships: never[]
      }
      goals: {
        Row: {
          id: string
          user_id: string
          entity_id: string | null
          account_id: string | null
          name: string
          description: string | null
          target_amount: number
          current_amount: number
          target_date: string | null
          status: 'active' | 'completed' | 'cancelled'
          icon: string | null
          color: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          entity_id?: string | null
          account_id?: string | null
          name: string
          description?: string | null
          target_amount: number
          current_amount?: number
          target_date?: string | null
          status?: 'active' | 'completed' | 'cancelled'
          icon?: string | null
          color?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          entity_id?: string | null
          account_id?: string | null
          name?: string
          description?: string | null
          target_amount?: number
          current_amount?: number
          target_date?: string | null
          status?: 'active' | 'completed' | 'cancelled'
          icon?: string | null
          color?: string | null
          updated_at?: string
        }
        Relationships: never[]
      }
      entities: {
        Row: {
          id: string
          owner_id: string
          name: string
          type: 'personal' | 'business'
          cnpj: string | null
          tax_regime: string | null
          activity: string | null
          logo_url: string | null
          monthly_income: number | null
          created_at: string
        }
        Insert: {
          id?: string
          owner_id: string
          name: string
          type: 'personal' | 'business'
          cnpj?: string | null
          tax_regime?: string | null
          activity?: string | null
          logo_url?: string | null
          created_at?: string
        }
        Update: {
          name?: string
          type?: 'personal' | 'business'
          cnpj?: string | null
          tax_regime?: string | null
          activity?: string | null
          logo_url?: string | null
          monthly_income?: number | null
        }
        Relationships: never[]
      }
      entity_members: {
        Row: {
          id: string
          entity_id: string
          user_id: string
          role: 'owner' | 'admin' | 'member'
          invited_by: string | null
          accepted_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          entity_id: string
          user_id: string
          role?: 'owner' | 'admin' | 'member'
          invited_by?: string | null
          accepted_at?: string | null
          created_at?: string
        }
        Update: {
          role?: 'owner' | 'admin' | 'member'
          invited_by?: string | null
          accepted_at?: string | null
        }
        Relationships: never[]
      }
      trade_operations: {
        Row: {
          id: string
          user_id: string
          entity_id: string | null
          type: 'swing' | 'options'
          ticker: string
          entry_date: string
          exit_date: string | null
          entry_price: number
          exit_price: number | null
          quantity: number
          fees: number
          status: 'open' | 'closed'
          notes: string | null
          stop_loss: number | null
          target_price: number | null
          option_series: string | null
          option_type: 'call' | 'put' | null
          expiration_date: string | null
          premium: number | null
          option_status: OptionStatus | null
          position: OptionPosition
          strike: number | null
          underlying_price_at_exercise: number | null
          current_premium: number | null
          current_premium_updated_at: string | null
          google_event_id: string | null
          google_reminder_event_id: string | null
          /** Operação montada do extrato da corretora (migração 20261220001); NULL = cadastrada à mão. */
          import_key?: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          entity_id?: string | null
          type: 'swing' | 'options'
          ticker: string
          entry_date: string
          exit_date?: string | null
          entry_price: number
          exit_price?: number | null
          quantity: number
          fees?: number
          status?: 'open' | 'closed'
          notes?: string | null
          stop_loss?: number | null
          target_price?: number | null
          option_series?: string | null
          option_type?: 'call' | 'put' | null
          expiration_date?: string | null
          premium?: number | null
          option_status?: OptionStatus | null
          position?: OptionPosition
          strike?: number | null
          underlying_price_at_exercise?: number | null
          current_premium?: number | null
          current_premium_updated_at?: string | null
          google_event_id?: string | null
          google_reminder_event_id?: string | null
          import_key?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          entity_id?: string | null
          type?: 'swing' | 'options'
          ticker?: string
          entry_date?: string
          exit_date?: string | null
          entry_price?: number
          exit_price?: number | null
          quantity?: number
          fees?: number
          status?: 'open' | 'closed'
          notes?: string | null
          stop_loss?: number | null
          target_price?: number | null
          option_series?: string | null
          option_type?: 'call' | 'put' | null
          expiration_date?: string | null
          premium?: number | null
          option_status?: OptionStatus | null
          position?: OptionPosition
          strike?: number | null
          underlying_price_at_exercise?: number | null
          current_premium?: number | null
          current_premium_updated_at?: string | null
          google_event_id?: string | null
          google_reminder_event_id?: string | null
          import_key?: string | null
          updated_at?: string
        }
        Relationships: never[]
      }
      stripe_events: {
        Row: {
          id: string
          stripe_event_id: string
          type: string
          payload: Json
          processed_at: string
        }
        Insert: {
          id?: string
          stripe_event_id: string
          type: string
          payload: Json
          processed_at?: string
        }
        Update: {
          type?: string
          payload?: Json
          processed_at?: string
        }
        Relationships: never[]
      }
    }
    Views: Record<never, never>
    Functions: Record<never, never>
    Enums: {
      account_type: 'checking' | 'savings' | 'credit_card' | 'investment' | 'wallet' | 'other'
      category_type: 'income' | 'expense'
      transaction_type: 'income' | 'expense' | 'transfer' | 'investment_out' | 'investment_in'
      transaction_status: 'pending' | 'completed' | 'cancelled'
      recurrence_frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'
      alert_type: 'bill_due' | 'budget_exceeded' | 'goal_achieved' | 'low_balance' | 'custom'
      alert_status: 'active' | 'dismissed' | 'snoozed'
      goal_status: 'active' | 'completed' | 'cancelled'
    }
  }
}

// ─── Convenience type aliases (derived from Database) ─────────────────────────

type Tables = Database['public']['Tables']

export type Profile = Tables['profiles']['Row']
export type Account = Tables['accounts']['Row']
export type Category = Tables['categories']['Row']
export type Transaction = Tables['transactions']['Row']
export type CategorySource = NonNullable<Transaction['category_source']>
export type RecurringRule = Tables['recurring_rules']['Row']
export type BillAlert = Tables['bill_alerts']['Row']
export type Budget = Tables['budgets']['Row']
export type Goal = Tables['goals']['Row']
export type Entity = Tables['entities']['Row']
export type EntityMember = Tables['entity_members']['Row']
export type OptionPosition = 'holder' | 'writer'
export type OptionStatus = 'open' | 'closed' | 'exercised' | 'expired'
export type TradeOperation = Tables['trade_operations']['Row']

// ─── Entity type aliases ───────────────────────────────────────────────────────

export type EntityType = 'personal' | 'business'
export type EntityMemberRole = 'owner' | 'admin' | 'member'

// ─── Enum type aliases ─────────────────────────────────────────────────────────

export type AccountType = Database['public']['Enums']['account_type']
export type CategoryType = Database['public']['Enums']['category_type']
export type TransactionType = Database['public']['Enums']['transaction_type']
export type TransactionStatus = Database['public']['Enums']['transaction_status']
export type TransferStatus = 'matched' | 'pending' | 'suggested'
export type RecurrenceFrequency = Database['public']['Enums']['recurrence_frequency']
export type AlertType = Database['public']['Enums']['alert_type']
export type AlertStatus = Database['public']['Enums']['alert_status']
export type GoalStatus = Database['public']['Enums']['goal_status']
