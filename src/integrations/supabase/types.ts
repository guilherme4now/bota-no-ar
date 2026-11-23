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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      agent_registry: {
        Row: {
          category: string
          created_at: string
          description: string
          display_name: string
          id: string
          instructions: string
          is_enabled: boolean
          license_notice: string
          slug: string
          source_path: string
        }
        Insert: {
          category: string
          created_at?: string
          description: string
          display_name: string
          id?: string
          instructions?: string
          is_enabled?: boolean
          license_notice?: string
          slug: string
          source_path: string
        }
        Update: {
          category?: string
          created_at?: string
          description?: string
          display_name?: string
          id?: string
          instructions?: string
          is_enabled?: boolean
          license_notice?: string
          slug?: string
          source_path?: string
        }
        Relationships: []
      }
      agent_request_claims: {
        Row: {
          channel: string
          created_at: string
          request_id: string
          user_id: string | null
        }
        Insert: {
          channel: string
          created_at?: string
          request_id: string
          user_id?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          request_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      agent_usage: {
        Row: {
          agent_slug: string
          completion_tokens: number
          created_at: string
          id: string
          prompt_tokens: number
          tokens_used: number
          user_id: string
        }
        Insert: {
          agent_slug: string
          completion_tokens?: number
          created_at?: string
          id?: string
          prompt_tokens?: number
          tokens_used: number
          user_id?: string
        }
        Update: {
          agent_slug?: string
          completion_tokens?: number
          created_at?: string
          id?: string
          prompt_tokens?: number
          tokens_used?: number
          user_id?: string
        }
        Relationships: []
      }
      app_secrets: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          key: string
          updated_at: string | null
          value: string
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          key: string
          updated_at?: string | null
          value: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          key?: string
          updated_at?: string | null
          value?: string
        }
        Relationships: []
      }
      audit_events: {
        Row: {
          actor_user_id: string
          company_id: string
          created_at: string
          details: Json
          entity_id: string
          entity_type: string
          event_type: string
          id: string
          unit_id: string | null
        }
        Insert: {
          actor_user_id?: string
          company_id: string
          created_at?: string
          details?: Json
          entity_id: string
          entity_type: string
          event_type: string
          id?: string
          unit_id?: string | null
        }
        Update: {
          actor_user_id?: string
          company_id?: string
          created_at?: string
          details?: Json
          entity_id?: string
          entity_type?: string
          event_type?: string
          id?: string
          unit_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_events_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      bolso_audit_events: {
        Row: {
          created_at: string
          details: Json | null
          event_type: string
          id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          details?: Json | null
          event_type: string
          id?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          details?: Json | null
          event_type?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      bolso_bank_connections: {
        Row: {
          created_at: string
          id: string
          institution_name: string
          last_attempt_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          institution_name?: string
          last_attempt_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          institution_name?: string
          last_attempt_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      bolso_message_consents: {
        Row: {
          consent_text: string | null
          consent_type: string
          created_at: string
          granted: boolean
          granted_at: string | null
          id: string
          revoked_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          consent_text?: string | null
          consent_type: string
          created_at?: string
          granted?: boolean
          granted_at?: string | null
          id?: string
          revoked_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          consent_text?: string | null
          consent_type?: string
          created_at?: string
          granted?: boolean
          granted_at?: string | null
          id?: string
          revoked_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      bolso_notification_prefs: {
        Row: {
          alert_days: string
          alert_time: string
          created_at: string
          frequency: string
          id: string
          max_messages_per_day: number
          paused: boolean
          quiet_end: string | null
          quiet_start: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          alert_days?: string
          alert_time?: string
          created_at?: string
          frequency?: string
          id?: string
          max_messages_per_day?: number
          paused?: boolean
          quiet_end?: string | null
          quiet_start?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          alert_days?: string
          alert_time?: string
          created_at?: string
          frequency?: string
          id?: string
          max_messages_per_day?: number
          paused?: boolean
          quiet_end?: string | null
          quiet_start?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      bolso_personality: {
        Row: {
          address_form: string
          created_at: string
          id: string
          tone: string
          updated_at: string
          use_slang: boolean
          user_id: string
        }
        Insert: {
          address_form?: string
          created_at?: string
          id?: string
          tone?: string
          updated_at?: string
          use_slang?: boolean
          user_id?: string
        }
        Update: {
          address_form?: string
          created_at?: string
          id?: string
          tone?: string
          updated_at?: string
          use_slang?: boolean
          user_id?: string
        }
        Relationships: []
      }
      bolso_profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
          onboarding_completed: boolean
          onboarding_step: string
          phone: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          display_name?: string
          id?: string
          onboarding_completed?: boolean
          onboarding_step?: string
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          onboarding_completed?: boolean
          onboarding_step?: string
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      call_records: {
        Row: {
          assignee_id: string | null
          caller_user_id: string | null
          company_id: string | null
          created_at: string
          duration_minutes: number | null
          id: string
          notes: string | null
          scheduled_at: string | null
          status: string
          subject: string
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          caller_user_id?: string | null
          company_id?: string | null
          created_at?: string
          duration_minutes?: number | null
          id?: string
          notes?: string | null
          scheduled_at?: string | null
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          caller_user_id?: string | null
          company_id?: string | null
          created_at?: string
          duration_minutes?: number | null
          id?: string
          notes?: string | null
          scheduled_at?: string | null
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_records_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          created_at: string
          id: string
          name: string
          status: string
          suspended_at: string | null
          suspended_by: string | null
          suspended_reason: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          status?: string
          suspended_at?: string | null
          suspended_by?: string | null
          suspended_reason?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          status?: string
          suspended_at?: string | null
          suspended_by?: string | null
          suspended_reason?: string | null
        }
        Relationships: []
      }
      company_members: {
        Row: {
          company_id: string
          created_at: string
          id: string
          role: string
          unit_id: string | null
          user_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          role: string
          unit_id?: string | null
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          role?: string
          unit_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_members_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      company_units: {
        Row: {
          company_id: string
          created_at: string
          id: string
          name: string
          timezone: string
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          name: string
          timezone?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          name?: string
          timezone?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_units_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      module_introductions: {
        Row: {
          completed_at: string | null
          created_at: string
          id: string
          module_key: string
          preview_seen: boolean
          scope_key: string
          updated_at: string
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          id?: string
          module_key: string
          preview_seen?: boolean
          scope_key?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          id?: string
          module_key?: string
          preview_seen?: boolean
          scope_key?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      organization_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          company_id: string
          created_at: string
          created_by: string
          email: string
          expires_at: string
          id: string
          role: string
          token_hash: string
          unit_id: string | null
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          company_id: string
          created_at?: string
          created_by?: string
          email: string
          expires_at: string
          id?: string
          role: string
          token_hash: string
          unit_id?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          email?: string
          expires_at?: string
          id?: string
          role?: string
          token_hash?: string
          unit_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invites_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_modules: {
        Row: {
          company_id: string
          enabled: boolean
          id: string
          module_key: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          company_id: string
          enabled?: boolean
          id?: string
          module_key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          company_id?: string
          enabled?: boolean
          id?: string
          module_key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_modules_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          created_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_token_pool: {
        Row: {
          consumed_tokens: number
          id: number
          reserved_tokens: number
          total_tokens: number
          updated_at: string
        }
        Insert: {
          consumed_tokens?: number
          id?: number
          reserved_tokens?: number
          total_tokens?: number
          updated_at?: string
        }
        Update: {
          consumed_tokens?: number
          id?: number
          reserved_tokens?: number
          total_tokens?: number
          updated_at?: string
        }
        Relationships: []
      }
      platform_token_pool_history: {
        Row: {
          actor_user_id: string | null
          balance_after: number
          created_at: string
          id: string
          kind: string
          note: string | null
          tokens: number
        }
        Insert: {
          actor_user_id?: string | null
          balance_after: number
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          tokens: number
        }
        Update: {
          actor_user_id?: string | null
          balance_after?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          tokens?: number
        }
        Relationships: []
      }
      protege_assets: {
        Row: {
          created_at: string
          details: Json
          id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          details: Json
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          details?: Json
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      protege_profiles: {
        Row: {
          created_at: string
          id: string
          state: Json
          updated_at: string
          user_id: string
          version: number
        }
        Insert: {
          created_at?: string
          id?: string
          state?: Json
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          created_at?: string
          id?: string
          state?: Json
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      protege_record_events: {
        Row: {
          action: string
          created_at: string
          id: string
          kind: string
          record_id: string
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: string
          kind: string
          record_id: string
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          kind?: string
          record_id?: string
          user_id?: string
        }
        Relationships: []
      }
      protege_records: {
        Row: {
          asset_id: string | null
          created_at: string
          details: Json
          id: string
          kind: string
          updated_at: string
          user_id: string
        }
        Insert: {
          asset_id?: string | null
          created_at?: string
          details: Json
          id?: string
          kind: string
          updated_at?: string
          user_id: string
        }
        Update: {
          asset_id?: string | null
          created_at?: string
          details?: Json
          id?: string
          kind?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "protege_records_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "protege_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_crm_records: {
        Row: {
          company_id: string
          created_at: string
          deleted_at: string | null
          employee_id: string
          follow_up_at: string | null
          id: string
          notes: string
          stage: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          deleted_at?: string | null
          employee_id: string
          follow_up_at?: string | null
          id?: string
          notes?: string
          stage?: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          deleted_at?: string | null
          employee_id?: string
          follow_up_at?: string | null
          id?: string
          notes?: string
          stage?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_crm_records_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_crm_records_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "scale_employees"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_employee_availability: {
        Row: {
          company_id: string
          created_at: string
          day_of_week: number
          employee_id: string
          end_time: string
          id: string
          is_available: boolean
          note: string | null
          start_time: string
          unit_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          day_of_week: number
          employee_id: string
          end_time?: string
          id?: string
          is_available?: boolean
          note?: string | null
          start_time?: string
          unit_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          day_of_week?: number
          employee_id?: string
          end_time?: string
          id?: string
          is_available?: boolean
          note?: string | null
          start_time?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_employee_availability_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_employee_availability_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "scale_employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_employee_availability_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_employees: {
        Row: {
          active: boolean
          company_id: string
          created_at: string
          display_name: string
          id: string
          job_title: string
          phone: string | null
          unit_id: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          active?: boolean
          company_id: string
          created_at?: string
          display_name: string
          id?: string
          job_title?: string
          phone?: string | null
          unit_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          active?: boolean
          company_id?: string
          created_at?: string
          display_name?: string
          id?: string
          job_title?: string
          phone?: string | null
          unit_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scale_employees_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_employees_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_publications: {
        Row: {
          company_id: string
          id: string
          period_end: string
          period_start: string
          published_at: string
          published_by: string
          unit_id: string
        }
        Insert: {
          company_id: string
          id?: string
          period_end: string
          period_start: string
          published_at?: string
          published_by?: string
          unit_id: string
        }
        Update: {
          company_id?: string
          id?: string
          period_end?: string
          period_start?: string
          published_at?: string
          published_by?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_publications_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_publications_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_rule_versions: {
        Row: {
          archived_at: string
          archived_by: string | null
          daily_max_minutes: number | null
          effective_from: string | null
          effective_to: string | null
          id: string
          min_coverage: number | null
          min_intrajourney_break_minutes: number | null
          min_rest_minutes: number | null
          notes: string | null
          rest_day: string | null
          rule_id: string
          source: string | null
          version_number: number
          weekly_max_minutes: number | null
          weekly_rest_minutes: number | null
        }
        Insert: {
          archived_at?: string
          archived_by?: string | null
          daily_max_minutes?: number | null
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          min_coverage?: number | null
          min_intrajourney_break_minutes?: number | null
          min_rest_minutes?: number | null
          notes?: string | null
          rest_day?: string | null
          rule_id: string
          source?: string | null
          version_number: number
          weekly_max_minutes?: number | null
          weekly_rest_minutes?: number | null
        }
        Update: {
          archived_at?: string
          archived_by?: string | null
          daily_max_minutes?: number | null
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          min_coverage?: number | null
          min_intrajourney_break_minutes?: number | null
          min_rest_minutes?: number | null
          notes?: string | null
          rest_day?: string | null
          rule_id?: string
          source?: string | null
          version_number?: number
          weekly_max_minutes?: number | null
          weekly_rest_minutes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "scale_rule_versions_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "scale_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_rules: {
        Row: {
          company_id: string
          created_at: string
          created_by: string
          daily_max_minutes: number
          effective_from: string
          effective_to: string | null
          id: string
          is_current: boolean
          min_coverage: number
          min_intrajourney_break_minutes: number
          min_rest_minutes: number
          notes: string | null
          responsible_user_id: string | null
          rest_day: string
          source: string
          unit_id: string | null
          version_number: number
          weekly_max_minutes: number
          weekly_rest_minutes: number
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string
          daily_max_minutes?: number
          effective_from: string
          effective_to?: string | null
          id?: string
          is_current?: boolean
          min_coverage?: number
          min_intrajourney_break_minutes?: number
          min_rest_minutes?: number
          notes?: string | null
          responsible_user_id?: string | null
          rest_day?: string
          source?: string
          unit_id?: string | null
          version_number?: number
          weekly_max_minutes?: number
          weekly_rest_minutes?: number
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string
          daily_max_minutes?: number
          effective_from?: string
          effective_to?: string | null
          id?: string
          is_current?: boolean
          min_coverage?: number
          min_intrajourney_break_minutes?: number
          min_rest_minutes?: number
          notes?: string | null
          responsible_user_id?: string | null
          rest_day?: string
          source?: string
          unit_id?: string | null
          version_number?: number
          weekly_max_minutes?: number
          weekly_rest_minutes?: number
        }
        Relationships: [
          {
            foreignKeyName: "scale_rules_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_rules_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_schedule_versions: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          company_id: string
          id: string
          period_end: string
          period_start: string
          publication_id: string | null
          published_at: string
          published_by: string
          rules_snapshot: Json
          shift_snapshot: Json
          unit_id: string
          version_label: string
        }
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          company_id: string
          id?: string
          period_end: string
          period_start: string
          publication_id?: string | null
          published_at?: string
          published_by?: string
          rules_snapshot?: Json
          shift_snapshot?: Json
          unit_id: string
          version_label?: string
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          company_id?: string
          id?: string
          period_end?: string
          period_start?: string
          publication_id?: string | null
          published_at?: string
          published_by?: string
          rules_snapshot?: Json
          shift_snapshot?: Json
          unit_id?: string
          version_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_schedule_versions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_schedule_versions_publication_id_fkey"
            columns: ["publication_id"]
            isOneToOne: false
            referencedRelation: "scale_publications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_schedule_versions_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_setup_audit: {
        Row: {
          actor_id: string
          company_id: string
          created_at: string
          id: string
          new_value: Json
          old_value: Json | null
          source: string
          unit_id: string
        }
        Insert: {
          actor_id: string
          company_id: string
          created_at?: string
          id?: string
          new_value: Json
          old_value?: Json | null
          source?: string
          unit_id: string
        }
        Update: {
          actor_id?: string
          company_id?: string
          created_at?: string
          id?: string
          new_value?: Json
          old_value?: Json | null
          source?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_setup_audit_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_setup_audit_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_setup_configs: {
        Row: {
          answers: Json
          company_id: string
          created_at: string
          deleted_at: string | null
          id: string
          status: string
          step: number
          unit_id: string
          updated_at: string
          updated_by: string
          version: number
        }
        Insert: {
          answers?: Json
          company_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          status?: string
          step?: number
          unit_id: string
          updated_at?: string
          updated_by?: string
          version?: number
        }
        Update: {
          answers?: Json
          company_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          status?: string
          step?: number
          unit_id?: string
          updated_at?: string
          updated_by?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "scale_setup_configs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_setup_configs_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: true
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_shift_confirmations: {
        Row: {
          company_id: string
          employee_id: string
          id: string
          message: string | null
          responded_at: string
          response: string
          shift_id: string
          unit_id: string
        }
        Insert: {
          company_id: string
          employee_id: string
          id?: string
          message?: string | null
          responded_at?: string
          response: string
          shift_id: string
          unit_id: string
        }
        Update: {
          company_id?: string
          employee_id?: string
          id?: string
          message?: string | null
          responded_at?: string
          response?: string
          shift_id?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_shift_confirmations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shift_confirmations_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "scale_employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shift_confirmations_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "scale_shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shift_confirmations_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_shift_requests: {
        Row: {
          company_id: string
          created_at: string
          id: string
          reason: string | null
          request_type: string
          requested_ends_at: string | null
          requested_starts_at: string | null
          requester_employee_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          target_shift_id: string | null
          unit_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          reason?: string | null
          request_type: string
          requested_ends_at?: string | null
          requested_starts_at?: string | null
          requester_employee_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_shift_id?: string | null
          unit_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          reason?: string | null
          request_type?: string
          requested_ends_at?: string | null
          requested_starts_at?: string | null
          requester_employee_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_shift_id?: string | null
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_shift_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shift_requests_requester_employee_id_fkey"
            columns: ["requester_employee_id"]
            isOneToOne: false
            referencedRelation: "scale_employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shift_requests_target_shift_id_fkey"
            columns: ["target_shift_id"]
            isOneToOne: false
            referencedRelation: "scale_shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shift_requests_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_shifts: {
        Row: {
          break_minutes: number
          company_id: string
          created_by: string
          employee_id: string
          ends_at: string
          id: string
          plan_id: string | null
          sector_name: string | null
          shift_name: string | null
          starts_at: string
          status: string
          unit_id: string
          updated_at: string
        }
        Insert: {
          break_minutes?: number
          company_id: string
          created_by?: string
          employee_id: string
          ends_at: string
          id?: string
          plan_id?: string | null
          sector_name?: string | null
          shift_name?: string | null
          starts_at: string
          status?: string
          unit_id: string
          updated_at?: string
        }
        Update: {
          break_minutes?: number
          company_id?: string
          created_by?: string
          employee_id?: string
          ends_at?: string
          id?: string
          plan_id?: string | null
          sector_name?: string | null
          shift_name?: string | null
          starts_at?: string
          status?: string
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_shifts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shifts_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "scale_employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shifts_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "scale_weekly_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_shifts_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_vacations: {
        Row: {
          approved_by: string | null
          cancelled_by: string | null
          company_id: string
          created_at: string
          deleted_at: string | null
          employee_id: string
          end_date: string
          id: string
          note: string
          start_date: string
          status: string
          unit_id: string
          updated_at: string
          version: number
        }
        Insert: {
          approved_by?: string | null
          cancelled_by?: string | null
          company_id: string
          created_at?: string
          deleted_at?: string | null
          employee_id: string
          end_date: string
          id?: string
          note?: string
          start_date: string
          status?: string
          unit_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          approved_by?: string | null
          cancelled_by?: string | null
          company_id?: string
          created_at?: string
          deleted_at?: string | null
          employee_id?: string
          end_date?: string
          id?: string
          note?: string
          start_date?: string
          status?: string
          unit_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "scale_vacations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_vacations_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "scale_employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_vacations_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_weekly_plans: {
        Row: {
          assignments: Json
          company_id: string
          created_at: string
          created_by: string
          deleted_at: string | null
          id: string
          period_start: string
          published_at: string | null
          setup_version: number
          status: string
          summary: Json
          timezone_snapshot: string
          unit_id: string
          updated_at: string
          version: number
        }
        Insert: {
          assignments?: Json
          company_id: string
          created_at?: string
          created_by: string
          deleted_at?: string | null
          id?: string
          period_start: string
          published_at?: string | null
          setup_version: number
          status?: string
          summary?: Json
          timezone_snapshot?: string
          unit_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          assignments?: Json
          company_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          id?: string
          period_start?: string
          published_at?: string | null
          setup_version?: number
          status?: string
          summary?: Json
          timezone_snapshot?: string
          unit_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "scale_weekly_plans_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_weekly_plans_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "company_units"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          created_at: string
          features: Json
          id: string
          is_active: boolean
          monthly_message_quota: number
          monthly_token_quota: number
          name: string
          price_cents: number
        }
        Insert: {
          created_at?: string
          features?: Json
          id?: string
          is_active?: boolean
          monthly_message_quota?: number
          monthly_token_quota?: number
          name: string
          price_cents: number
        }
        Update: {
          created_at?: string
          features?: Json
          id?: string
          is_active?: boolean
          monthly_message_quota?: number
          monthly_token_quota?: number
          name?: string
          price_cents?: number
        }
        Relationships: []
      }
      support_tickets: {
        Row: {
          assignee_id: string | null
          category: string
          company_id: string | null
          created_at: string
          description: string
          id: string
          priority: string
          requester_user_id: string
          status: string
          subject: string
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          category?: string
          company_id?: string | null
          created_at?: string
          description: string
          id?: string
          priority?: string
          requester_user_id?: string
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          category?: string
          company_id?: string | null
          created_at?: string
          description?: string
          id?: string
          priority?: string
          requester_user_id?: string
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_replies: {
        Row: {
          author_user_id: string
          body: string
          created_at: string
          id: string
          is_internal: boolean
          ticket_id: string
        }
        Insert: {
          author_user_id?: string
          body: string
          created_at?: string
          id?: string
          is_internal?: boolean
          ticket_id: string
        }
        Update: {
          author_user_id?: string
          body?: string
          created_at?: string
          id?: string
          is_internal?: boolean
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_replies_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      token_coupon_redemptions: {
        Row: {
          coupon_id: string
          created_at: string
          discount_applied_percent: number
          id: string
          package_id: string
          tokens_purchased: number
          user_id: string
        }
        Insert: {
          coupon_id: string
          created_at?: string
          discount_applied_percent?: number
          id?: string
          package_id: string
          tokens_purchased: number
          user_id: string
        }
        Update: {
          coupon_id?: string
          created_at?: string
          discount_applied_percent?: number
          id?: string
          package_id?: string
          tokens_purchased?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "token_coupon_redemptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "token_coupons"
            referencedColumns: ["id"]
          },
        ]
      }
      token_coupons: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          discount_percent: number
          expires_at: string | null
          id: string
          is_active: boolean
          max_redemptions: number
          redemptions_count: number
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_percent?: number
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_redemptions?: number
          redemptions_count?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_percent?: number
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_redemptions?: number
          redemptions_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      token_ledger: {
        Row: {
          actor_user_id: string | null
          agent_slug: string | null
          balance_after: number
          created_at: string
          id: string
          kind: string
          note: string | null
          tokens: number
          user_id: string
        }
        Insert: {
          actor_user_id?: string | null
          agent_slug?: string | null
          balance_after: number
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          tokens: number
          user_id: string
        }
        Update: {
          actor_user_id?: string | null
          agent_slug?: string | null
          balance_after?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          tokens?: number
          user_id?: string
        }
        Relationships: []
      }
      user_subscriptions: {
        Row: {
          billing_period_end: string
          billing_period_start: string
          created_at: string
          id: string
          plan_id: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          billing_period_end?: string
          billing_period_start?: string
          created_at?: string
          id?: string
          plan_id: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          billing_period_end?: string
          billing_period_start?: string
          created_at?: string
          id?: string
          plan_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      user_token_balances: {
        Row: {
          balance_tokens: number
          is_suspended: boolean
          suspended_at: string | null
          suspended_reason: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          balance_tokens?: number
          is_suspended?: boolean
          suspended_at?: string | null
          suspended_reason?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          balance_tokens?: number
          is_suspended?: boolean
          suspended_at?: string | null
          suspended_reason?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wallet_accounts: {
        Row: {
          created_at: string
          currency: string
          id: string
          name: string
          opening_balance_cents: number
          user_id: string
        }
        Insert: {
          created_at?: string
          currency?: string
          id?: string
          name: string
          opening_balance_cents?: number
          user_id?: string
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          name?: string
          opening_balance_cents?: number
          user_id?: string
        }
        Relationships: []
      }
      wallet_budgets: {
        Row: {
          alert_percent: number
          category_id: string | null
          created_at: string
          id: string
          limit_cents: number
          period_end: string
          period_start: string
          user_id: string
        }
        Insert: {
          alert_percent?: number
          category_id?: string | null
          created_at?: string
          id?: string
          limit_cents: number
          period_end: string
          period_start: string
          user_id?: string
        }
        Update: {
          alert_percent?: number
          category_id?: string | null
          created_at?: string
          id?: string
          limit_cents?: number
          period_end?: string
          period_start?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_budgets_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "wallet_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_categories: {
        Row: {
          created_at: string
          id: string
          kind: string
          name: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind?: string
          name: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      wallet_entries: {
        Row: {
          account_id: string
          amount_cents: number
          category_id: string
          created_at: string
          deleted_at: string | null
          description: string | null
          entry_date: string
          id: string
          kind: string
          recurrence: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_id: string
          amount_cents: number
          category_id: string
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          entry_date: string
          id?: string
          kind: string
          recurrence?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          account_id?: string
          amount_cents?: number
          category_id?: string
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          entry_date?: string
          id?: string
          kind?: string
          recurrence?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_entries_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "wallet_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_entries_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "wallet_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          attempts: number
          created_at: string
          error_message: string | null
          event_id: string | null
          event_type: string
          id: string
          instance_name: string | null
          locked_at: string | null
          payload: Json | null
          processed_at: string | null
          processing_status: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          error_message?: string | null
          event_id?: string | null
          event_type: string
          id?: string
          instance_name?: string | null
          locked_at?: string | null
          payload?: Json | null
          processed_at?: string | null
          processing_status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          error_message?: string | null
          event_id?: string | null
          event_type?: string
          id?: string
          instance_name?: string | null
          locked_at?: string | null
          payload?: Json | null
          processed_at?: string | null
          processing_status?: string
        }
        Relationships: []
      }
      whatsapp_instances: {
        Row: {
          company_id: string
          connection_status: string
          created_at: string | null
          created_by: string | null
          evolution_api_token: string | null
          id: string
          instance_name: string
          last_connected_at: string | null
          last_disconnected_at: string | null
          module_key: string
          phone_number: string | null
          profile_name: string | null
          qr_code: string | null
          qr_code_base64: string | null
          updated_at: string | null
          webhook_configured: boolean | null
          webhook_url: string | null
          welcome_claimed_at: string | null
          welcome_error: string | null
          welcome_message_id: string | null
          welcome_sent_at: string | null
          welcome_status: string | null
        }
        Insert: {
          company_id: string
          connection_status?: string
          created_at?: string | null
          created_by?: string | null
          evolution_api_token?: string | null
          id?: string
          instance_name: string
          last_connected_at?: string | null
          last_disconnected_at?: string | null
          module_key?: string
          phone_number?: string | null
          profile_name?: string | null
          qr_code?: string | null
          qr_code_base64?: string | null
          updated_at?: string | null
          webhook_configured?: boolean | null
          webhook_url?: string | null
          welcome_claimed_at?: string | null
          welcome_error?: string | null
          welcome_message_id?: string | null
          welcome_sent_at?: string | null
          welcome_status?: string | null
        }
        Update: {
          company_id?: string
          connection_status?: string
          created_at?: string | null
          created_by?: string | null
          evolution_api_token?: string | null
          id?: string
          instance_name?: string
          last_connected_at?: string | null
          last_disconnected_at?: string | null
          module_key?: string
          phone_number?: string | null
          profile_name?: string | null
          qr_code?: string | null
          qr_code_base64?: string | null
          updated_at?: string | null
          webhook_configured?: boolean | null
          webhook_url?: string | null
          welcome_claimed_at?: string | null
          welcome_error?: string | null
          welcome_message_id?: string | null
          welcome_sent_at?: string | null
          welcome_status?: string | null
        }
        Relationships: []
      }
      whatsapp_messages: {
        Row: {
          body: string | null
          created_at: string
          direction: string
          id: string
          instance_id: string
          message_id: string
          raw_payload: Json | null
          remote_phone: string
          status: string
          tenant_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          direction: string
          id?: string
          instance_id: string
          message_id: string
          raw_payload?: Json | null
          remote_phone: string
          status?: string
          tenant_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          direction?: string
          id?: string
          instance_id?: string
          message_id?: string
          raw_payload?: Json | null
          remote_phone?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_instance_id_fkey"
            columns: ["instance_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_instances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_messages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_provider_configs: {
        Row: {
          access_token_masked: string | null
          api_key_masked: string | null
          base_url: string | null
          company_id: string
          created_at: string | null
          created_by: string | null
          enabled: boolean
          environment: string
          id: string
          instance_name: string | null
          last_test_result: string | null
          last_tested_at: string | null
          phone_number_id: string | null
          provider: string
          status: string
          updated_at: string | null
          verify_token_masked: string | null
          waba_id: string | null
          webhook_validated: boolean | null
          whatsapp_number: string | null
        }
        Insert: {
          access_token_masked?: string | null
          api_key_masked?: string | null
          base_url?: string | null
          company_id: string
          created_at?: string | null
          created_by?: string | null
          enabled?: boolean
          environment?: string
          id?: string
          instance_name?: string | null
          last_test_result?: string | null
          last_tested_at?: string | null
          phone_number_id?: string | null
          provider: string
          status?: string
          updated_at?: string | null
          verify_token_masked?: string | null
          waba_id?: string | null
          webhook_validated?: boolean | null
          whatsapp_number?: string | null
        }
        Update: {
          access_token_masked?: string | null
          api_key_masked?: string | null
          base_url?: string | null
          company_id?: string
          created_at?: string | null
          created_by?: string | null
          enabled?: boolean
          environment?: string
          id?: string
          instance_name?: string | null
          last_test_result?: string | null
          last_tested_at?: string | null
          phone_number_id?: string | null
          provider?: string
          status?: string
          updated_at?: string | null
          verify_token_masked?: string | null
          waba_id?: string | null
          webhook_validated?: boolean | null
          whatsapp_number?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_company_invite: {
        Args: { p_token: string }
        Returns: {
          company_id: string
          created_at: string
          id: string
          role: string
          unit_id: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "company_members"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_adjust_token_pool: {
        Args: { p_kind: string; p_note: string; p_tokens: number }
        Returns: {
          consumed_tokens: number
          reserved_tokens: number
          total_tokens: number
          updated_at: string
        }[]
      }
      admin_create_coupon: {
        Args: {
          p_code: string
          p_description: string
          p_discount_percent: number
          p_expires_at: string
          p_max_redemptions: number
        }
        Returns: string
      }
      admin_get_token_pool: {
        Args: never
        Returns: {
          consumed_tokens: number
          reserved_tokens: number
          total_tokens: number
          updated_at: string
        }[]
      }
      admin_global_consumption: {
        Args: never
        Returns: {
          balance_tokens: number
          email: string
          is_suspended: boolean
          total_consumed: number
          user_id: string
        }[]
      }
      admin_list_coupons: {
        Args: never
        Returns: {
          code: string
          created_at: string
          description: string
          discount_percent: number
          expires_at: string
          id: string
          is_active: boolean
          max_redemptions: number
          redemptions_count: number
        }[]
      }
      admin_list_errors: {
        Args: never
        Returns: {
          created_at: string
          error_message: string
          event_type: string
          id: string
          instance_name: string
        }[]
      }
      admin_list_pool_history: {
        Args: never
        Returns: {
          actor_user_id: string
          balance_after: number
          created_at: string
          id: string
          kind: string
          note: string
          tokens: number
        }[]
      }
      admin_list_users: {
        Args: never
        Returns: {
          balance_tokens: number
          created_at: string
          email: string
          is_suspended: boolean
          organization_count: number
          suspended_reason: string
          user_id: string
          whatsapp_connections: number
        }[]
      }
      admin_recharge_tokens: {
        Args: { p_note: string; p_tokens: number; p_user: string }
        Returns: number
      }
      admin_set_user_suspended: {
        Args: { p_reason: string; p_suspended: boolean; p_user: string }
        Returns: undefined
      }
      admin_update_coupon: {
        Args: {
          p_coupon_id: string
          p_description: string
          p_discount_percent: number
          p_expires_at: string
          p_is_active: boolean
          p_max_redemptions: number
        }
        Returns: undefined
      }
      approve_shift_request: {
        Args: { p_approve: boolean; p_request_id: string }
        Returns: {
          company_id: string
          created_at: string
          id: string
          reason: string | null
          request_type: string
          requested_ends_at: string | null
          requested_starts_at: string | null
          requester_employee_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          target_shift_id: string | null
          unit_id: string
        }
        SetofOptions: {
          from: "*"
          to: "scale_shift_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      commit_scale_week: {
        Args: {
          p_actor: string
          p_assignments: Json
          p_company: string
          p_plan: string
          p_publish: boolean
          p_setup_version: number
          p_start: string
          p_summary: Json
          p_unit: string
          p_version: number
        }
        Returns: string
      }
      consume_agent_tokens: {
        Args: { p_agent_slug: string; p_tokens: number }
        Returns: number
      }
      create_company_invite: {
        Args: {
          p_company_id: string
          p_email: string
          p_expires_at?: string
          p_role: string
          p_unit_id?: string
        }
        Returns: {
          expires_at: string
          invite_id: string
          invite_token: string
        }[]
      }
      create_company_unit: {
        Args: { p_company_id: string; p_name: string; p_timezone?: string }
        Returns: {
          company_id: string
          created_at: string
          id: string
          name: string
          timezone: string
        }
        SetofOptions: {
          from: "*"
          to: "company_units"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_company_with_unit: {
        Args: {
          p_company_name: string
          p_timezone?: string
          p_unit_name: string
        }
        Returns: {
          company_id: string
          unit_id: string
        }[]
      }
      has_company_access: {
        Args: {
          p_company_id: string
          p_manager_only?: boolean
          p_unit_id?: string
        }
        Returns: boolean
      }
      has_company_admin_access: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      is_platform_admin: { Args: never; Returns: boolean }
      publish_schedule: {
        Args: {
          p_period_end: string
          p_period_start: string
          p_unit_id: string
        }
        Returns: {
          company_id: string
          id: string
          period_end: string
          period_start: string
          published_at: string
          published_by: string
          unit_id: string
        }
        SetofOptions: {
          from: "*"
          to: "scale_publications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      refund_agent_tokens: {
        Args: { p_agent_slug: string; p_tokens: number; p_user: string }
        Returns: number
      }
      remove_company_member: {
        Args: { p_member_id: string }
        Returns: undefined
      }
      reserve_agent_tokens: {
        Args: { p_agent_slug: string; p_tokens: number; p_user: string }
        Returns: number
      }
      revoke_invite: { Args: { p_invite_id: string }; Returns: undefined }
      save_scale_crm_contact: {
        Args: {
          p_company_id: string
          p_employee_id: string
          p_follow_up: string
          p_job: string
          p_name: string
          p_notes: string
          p_phone: string
          p_stage: string
          p_unit_id: string
        }
        Returns: string
      }
      scale_effective_setup: {
        Args: { p_setup: Json; p_start: string }
        Returns: Json
      }
      scale_vacation_workdays: {
        Args: { p_employee: string; p_setup: Json; p_start: string }
        Returns: number
      }
      set_company_module: {
        Args: { p_company_id: string; p_enabled: boolean; p_module_key: string }
        Returns: {
          company_id: string
          enabled: boolean
          id: string
          module_key: string
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "organization_modules"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_member_role: {
        Args: { p_member_id: string; p_new_role: string }
        Returns: {
          company_id: string
          created_at: string
          id: string
          role: string
          unit_id: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "company_members"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      suspend_organization: {
        Args: { p_company_id: string; p_reason: string; p_suspend: boolean }
        Returns: {
          created_at: string
          id: string
          name: string
          status: string
          suspended_at: string | null
          suspended_by: string | null
          suspended_reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "companies"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      validate_token_coupon: {
        Args: { p_code: string }
        Returns: {
          code: string
          description: string
          discount_percent: number
          id: string
        }[]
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
