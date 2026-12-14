// =============================================================================
// src/types/supabase.ts
// GENERATED FILE — do not edit manually.
//
// 운영 DB(public 스키마)에서 생성한 타입. migration을 적용한 뒤 다시 생성한다:
//   supabase gen types typescript --project-id uivnofkmtnnvsnlzjcai --schema public > src/types/supabase.ts
//   (생성 후 이 머리말을 다시 붙인다)
//
// 2026-12-14 기준: 아직 앱의 Supabase 클라이언트는 src/types/database.ts의 수동 Database 타입을 쓴다.
// 이 파일로 전환하는 작업은 단계적으로 진행한다.
// =============================================================================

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
      ai_companion_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          deleted_at: string | null
          id: string
          input_tokens: number | null
          model: string | null
          output_tokens: number | null
          profile_id: string
          provider: string
          role: string
          user_local_date: string
        }
        ComputedFields: never
        Insert: {
          content: string
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          input_tokens?: number | null
          model?: string | null
          output_tokens?: number | null
          profile_id: string
          provider: string
          role: string
          user_local_date: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          input_tokens?: number | null
          model?: string | null
          output_tokens?: number | null
          profile_id?: string
          provider?: string
          role?: string
          user_local_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_companion_messages_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: Database["public"]["Enums"]["audit_action_enum"]
          actor_id: string | null
          created_at: string
          id: string
          ip_address: string | null
          new_values: Json | null
          old_values: Json | null
          reason: string | null
          record_id: string | null
          request_id: string | null
          table_name: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: Database["public"]["Enums"]["audit_action_enum"]
          actor_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          new_values?: Json | null
          old_values?: Json | null
          reason?: string | null
          record_id?: string | null
          request_id?: string | null
          table_name: string
          user_agent?: string | null
        }
        Update: {
          action?: Database["public"]["Enums"]["audit_action_enum"]
          actor_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          new_values?: Json | null
          old_values?: Json | null
          reason?: string | null
          record_id?: string | null
          request_id?: string | null
          table_name?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      churches: {
        Row: {
          country_id: string
          created_at: string
          default_language: string | null
          default_timezone: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          region_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country_id: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          region_id?: string | null
          updated_at?: string
        }
        Update: {
          country_id?: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          region_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "churches_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "churches_default_language_fkey"
            columns: ["default_language"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "churches_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "churches_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_action_notes: {
        Row: {
          action_type: string
          church_id: string | null
          coach_id: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          deleted_at: string | null
          due_date: string | null
          id: string
          note: string
          organization_id: string | null
          priority: string
          region: string | null
          status: string
          target_name: string
          target_type: string
          target_user_id: string | null
          team_id: string | null
          team_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          church_id?: string | null
          coach_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by: string
          deleted_at?: string | null
          due_date?: string | null
          id?: string
          note: string
          organization_id?: string | null
          priority?: string
          region?: string | null
          status?: string
          target_name: string
          target_type: string
          target_user_id?: string | null
          team_id?: string | null
          team_name?: string | null
          updated_at?: string
        }
        Update: {
          action_type?: string
          church_id?: string | null
          coach_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          due_date?: string | null
          id?: string
          note?: string
          organization_id?: string | null
          priority?: string
          region?: string | null
          status?: string
          target_name?: string
          target_type?: string
          target_user_id?: string | null
          team_id?: string | null
          team_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_action_notes_church_id_fkey"
            columns: ["church_id"]
            isOneToOne: false
            referencedRelation: "churches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_action_notes_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_action_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_action_notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_action_notes_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_feedback: {
        Row: {
          coach_profile_id: string
          coachee_profile_id: string
          created_at: string
          deleted_at: string | null
          encouragement: string | null
          feedback_text: string
          id: string
          next_step: string | null
          relationship_id: string
          status: string
          updated_at: string
          version: number
          weekly_log_id: string
        }
        ComputedFields: never
        Insert: {
          coach_profile_id: string
          coachee_profile_id: string
          created_at?: string
          deleted_at?: string | null
          encouragement?: string | null
          feedback_text: string
          id?: string
          next_step?: string | null
          relationship_id: string
          status?: string
          updated_at?: string
          version?: number
          weekly_log_id: string
        }
        Update: {
          coach_profile_id?: string
          coachee_profile_id?: string
          created_at?: string
          deleted_at?: string | null
          encouragement?: string | null
          feedback_text?: string
          id?: string
          next_step?: string | null
          relationship_id?: string
          status?: string
          updated_at?: string
          version?: number
          weekly_log_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_feedback_coach_profile_id_fkey"
            columns: ["coach_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_feedback_coachee_profile_id_fkey"
            columns: ["coachee_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_feedback_relationship_id_fkey"
            columns: ["relationship_id"]
            isOneToOne: false
            referencedRelation: "coaching_relationships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_feedback_weekly_log_id_fkey"
            columns: ["weekly_log_id"]
            isOneToOne: false
            referencedRelation: "weekly_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      coaching_relationships: {
        Row: {
          coach_profile_id: string
          coachee_profile_id: string
          created_at: string
          deleted_at: string | null
          ended_at: string | null
          id: string
          relationship_type: string
          scope_id: string | null
          scope_type: string
          started_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          coach_profile_id: string
          coachee_profile_id: string
          created_at?: string
          deleted_at?: string | null
          ended_at?: string | null
          id?: string
          relationship_type: string
          scope_id?: string | null
          scope_type?: string
          started_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          coach_profile_id?: string
          coachee_profile_id?: string
          created_at?: string
          deleted_at?: string | null
          ended_at?: string | null
          id?: string
          relationship_type?: string
          scope_id?: string | null
          scope_type?: string
          started_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_relationships_coach_profile_id_fkey"
            columns: ["coach_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaching_relationships_coachee_profile_id_fkey"
            columns: ["coachee_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cohorts: {
        Row: {
          church_id: string | null
          cohort_label: string | null
          cohort_year: number | null
          created_at: string
          default_language: string | null
          default_timezone: string | null
          deleted_at: string | null
          group_id: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          church_id?: string | null
          cohort_label?: string | null
          cohort_year?: number | null
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          group_id?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id?: string | null
          updated_at?: string
        }
        Update: {
          church_id?: string | null
          cohort_label?: string | null
          cohort_year?: number | null
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          group_id?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cohorts_church_id_fkey"
            columns: ["church_id"]
            isOneToOne: false
            referencedRelation: "churches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cohorts_default_language_fkey"
            columns: ["default_language"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "cohorts_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cohorts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      countries: {
        Row: {
          code: string
          created_at: string
          default_language: string | null
          default_timezone: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "countries_default_language_fkey"
            columns: ["default_language"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
        ]
      }
      daily_records: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          practice: string | null
          prayer_request: string | null
          profile_id: string
          record_date: string
          reflection: string | null
          relationship_id: string | null
          shared_with_coach: boolean
          status: string
          submitted_at: string | null
          title: string | null
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          practice?: string | null
          prayer_request?: string | null
          profile_id: string
          record_date: string
          reflection?: string | null
          relationship_id?: string | null
          shared_with_coach?: boolean
          status?: string
          submitted_at?: string | null
          title?: string | null
          updated_at?: string
          visibility?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          practice?: string | null
          prayer_request?: string | null
          profile_id?: string
          record_date?: string
          reflection?: string | null
          relationship_id?: string | null
          shared_with_coach?: boolean
          status?: string
          submitted_at?: string | null
          title?: string | null
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_records_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_records_relationship_id_fkey"
            columns: ["relationship_id"]
            isOneToOne: false
            referencedRelation: "coaching_relationships"
            referencedColumns: ["id"]
          },
        ]
      }
      generation_options: {
        Row: {
          created_at: string
          deleted_at: string | null
          generation_number: number
          id: string
          is_active: boolean
          label: string
          scope_id: string | null
          scope_type: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          generation_number: number
          id?: string
          is_active?: boolean
          label: string
          scope_id?: string | null
          scope_type?: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          generation_number?: number
          id?: string
          is_active?: boolean
          label?: string
          scope_id?: string | null
          scope_type?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      goals: {
        Row: {
          category: string | null
          completed_at: string | null
          created_at: string
          current_value: number | null
          deleted_at: string | null
          description: string | null
          due_date: string | null
          id: string
          priority: string
          profile_id: string
          relationship_id: string | null
          start_date: string | null
          status: string
          target_value: number | null
          title: string
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          completed_at?: string | null
          created_at?: string
          current_value?: number | null
          deleted_at?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string
          profile_id: string
          relationship_id?: string | null
          start_date?: string | null
          status?: string
          target_value?: number | null
          title: string
          unit?: string | null
          updated_at?: string
        }
        Update: {
          category?: string | null
          completed_at?: string | null
          created_at?: string
          current_value?: number | null
          deleted_at?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string
          profile_id?: string
          relationship_id?: string | null
          start_date?: string | null
          status?: string
          target_value?: number | null
          title?: string
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "goals_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goals_relationship_id_fkey"
            columns: ["relationship_id"]
            isOneToOne: false
            referencedRelation: "coaching_relationships"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          church_id: string | null
          created_at: string
          default_language: string | null
          default_timezone: string | null
          deleted_at: string | null
          group_type: Database["public"]["Enums"]["group_type_enum"]
          id: string
          is_active: boolean
          name: string
          organization_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          church_id?: string | null
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          group_type: Database["public"]["Enums"]["group_type_enum"]
          id?: string
          is_active?: boolean
          name: string
          organization_id?: string | null
          updated_at?: string
        }
        Update: {
          church_id?: string | null
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          group_type?: Database["public"]["Enums"]["group_type_enum"]
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_church_id_fkey"
            columns: ["church_id"]
            isOneToOne: false
            referencedRelation: "churches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_default_language_fkey"
            columns: ["default_language"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "groups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      growth_levels: {
        Row: {
          code: string
          created_at: string
          deleted_at: string | null
          description: string | null
          id: string
          is_active: boolean
          is_system_level: boolean
          level_number: number
          name_en: string
          name_ko: string
          name_th: string | null
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_system_level?: boolean
          level_number: number
          name_en: string
          name_ko: string
          name_th?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          is_system_level?: boolean
          level_number?: number
          name_en?: string
          name_ko?: string
          name_th?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          deleted_at: string | null
          expires_at: string
          id: string
          invited_by: string | null
          invited_email: string
          invited_role: Database["public"]["Enums"]["system_role_enum"]
          scope_id: string | null
          scope_type: Database["public"]["Enums"]["scope_type_enum"]
          status: Database["public"]["Enums"]["invitation_status_enum"]
          token_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          deleted_at?: string | null
          expires_at: string
          id?: string
          invited_by?: string | null
          invited_email: string
          invited_role: Database["public"]["Enums"]["system_role_enum"]
          scope_id?: string | null
          scope_type: Database["public"]["Enums"]["scope_type_enum"]
          status?: Database["public"]["Enums"]["invitation_status_enum"]
          token_hash: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          deleted_at?: string | null
          expires_at?: string
          id?: string
          invited_by?: string | null
          invited_email?: string
          invited_role?: Database["public"]["Enums"]["system_role_enum"]
          scope_id?: string | null
          scope_type?: Database["public"]["Enums"]["scope_type_enum"]
          status?: Database["public"]["Enums"]["invitation_status_enum"]
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      keepalive_ping: {
        Row: {
          id: number
        }
        ComputedFields: never
        Insert: {
          id: number
        }
        Update: {
          id?: number
        }
        Relationships: []
      }
      moksilgi_detail_goals: {
        Row: {
          annual_target: number | null
          area_id: string
          created_at: string
          deleted_at: string | null
          description: string | null
          id: string
          measurement_type: string
          monthly_target: number | null
          plan_id: string
          sort_order: number
          strategies_json: NonNullable<Json>
          title: string
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          annual_target?: number | null
          area_id: string
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          id?: string
          measurement_type?: string
          monthly_target?: number | null
          plan_id: string
          sort_order?: number
          strategies_json?: NonNullable<Json>
          title: string
          unit?: string | null
          updated_at?: string
        }
        Update: {
          annual_target?: number | null
          area_id?: string
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          id?: string
          measurement_type?: string
          monthly_target?: number | null
          plan_id?: string
          sort_order?: number
          strategies_json?: NonNullable<Json>
          title?: string
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "moksilgi_detail_goals_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_goal_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_detail_goals_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      moksilgi_goal_areas: {
        Row: {
          area_key: string
          area_subtitle: string | null
          area_title: string
          created_at: string
          deleted_at: string | null
          id: string
          plan_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area_key: string
          area_subtitle?: string | null
          area_title: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          plan_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          area_key?: string
          area_subtitle?: string | null
          area_title?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          plan_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "moksilgi_goal_areas_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      moksilgi_monthly_records: {
        Row: {
          achievement_rate: number
          actual_value: number | null
          area_id: string
          comment: string | null
          created_at: string
          daily_checks_json: NonNullable<Json>
          deleted_at: string | null
          detail_goal_id: string
          id: string
          month: number
          plan_id: string
          profile_id: string
          target_value: number | null
          updated_at: string
          weekly_counts_json: NonNullable<Json>
          year: number
        }
        ComputedFields: never
        Insert: {
          achievement_rate?: number
          actual_value?: number | null
          area_id: string
          comment?: string | null
          created_at?: string
          daily_checks_json?: NonNullable<Json>
          deleted_at?: string | null
          detail_goal_id: string
          id?: string
          month: number
          plan_id: string
          profile_id: string
          target_value?: number | null
          updated_at?: string
          weekly_counts_json?: NonNullable<Json>
          year: number
        }
        Update: {
          achievement_rate?: number
          actual_value?: number | null
          area_id?: string
          comment?: string | null
          created_at?: string
          daily_checks_json?: NonNullable<Json>
          deleted_at?: string | null
          detail_goal_id?: string
          id?: string
          month?: number
          plan_id?: string
          profile_id?: string
          target_value?: number | null
          updated_at?: string
          weekly_counts_json?: NonNullable<Json>
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "moksilgi_monthly_records_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_goal_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_monthly_records_detail_goal_id_fkey"
            columns: ["detail_goal_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_detail_goals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_monthly_records_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_monthly_records_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      moksilgi_monthly_summaries: {
        Row: {
          average_rate: number
          created_at: string
          deleted_at: string | null
          id: string
          intellectual_rate: number
          month: number
          other_rate: number
          physical_rate: number
          plan_id: string
          profile_id: string
          social_rate: number
          spiritual_rate: number
          total_rate: number
          updated_at: string
          year: number
        }
        ComputedFields: never
        Insert: {
          average_rate?: number
          created_at?: string
          deleted_at?: string | null
          id?: string
          intellectual_rate?: number
          month: number
          other_rate?: number
          physical_rate?: number
          plan_id: string
          profile_id: string
          social_rate?: number
          spiritual_rate?: number
          total_rate?: number
          updated_at?: string
          year: number
        }
        Update: {
          average_rate?: number
          created_at?: string
          deleted_at?: string | null
          id?: string
          intellectual_rate?: number
          month?: number
          other_rate?: number
          physical_rate?: number
          plan_id?: string
          profile_id?: string
          social_rate?: number
          spiritual_rate?: number
          total_rate?: number
          updated_at?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "moksilgi_monthly_summaries_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_monthly_summaries_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      moksilgi_plan_reviews: {
        Row: {
          coach_profile_id: string
          created_at: string
          feedback_content: string | null
          id: string
          plan_id: string
          review_status: string
          updated_at: string
          version_id: string | null
        }
        ComputedFields: never
        Insert: {
          coach_profile_id: string
          created_at?: string
          feedback_content?: string | null
          id?: string
          plan_id: string
          review_status?: string
          updated_at?: string
          version_id?: string | null
        }
        Update: {
          coach_profile_id?: string
          created_at?: string
          feedback_content?: string | null
          id?: string
          plan_id?: string
          review_status?: string
          updated_at?: string
          version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "moksilgi_plan_reviews_coach_profile_id_fkey"
            columns: ["coach_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_plan_reviews_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_plan_reviews_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_plan_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      moksilgi_plan_versions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          change_reason: string | null
          created_at: string
          created_by: string
          id: string
          is_approved: boolean
          plan_id: string
          snapshot_json: NonNullable<Json>
          version_number: number
          version_type: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          change_reason?: string | null
          created_at?: string
          created_by: string
          id?: string
          is_approved?: boolean
          plan_id: string
          snapshot_json?: NonNullable<Json>
          version_number: number
          version_type: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          change_reason?: string | null
          created_at?: string
          created_by?: string
          id?: string
          is_approved?: boolean
          plan_id?: string
          snapshot_json?: NonNullable<Json>
          version_number?: number
          version_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "moksilgi_plan_versions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_plan_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_plan_versions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "moksilgi_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      moksilgi_plans: {
        Row: {
          approved_at: string | null
          approved_by_profile_id: string | null
          author_name: string | null
          change_reason: string | null
          coach_name: string | null
          core_values_json: NonNullable<Json>
          created_at: string
          deleted_at: string | null
          generation_label: string | null
          id: string
          main_goal: string | null
          main_goal_description: string | null
          mission_bible_verse: string | null
          mission_description: string | null
          mission_statement: string | null
          period_end: string | null
          period_start: string | null
          profile_id: string
          region_name: string | null
          regional_leader_name: string | null
          role_label: string | null
          status: string
          submitted_at: string | null
          subtitle: string
          team_name: string | null
          title: string
          updated_at: string
          version_number: number
          version_type: string
          vision_description: string | null
          vision_metrics: string | null
          vision_statement: string | null
          vision_target: string | null
          vision_year: number | null
          written_at: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by_profile_id?: string | null
          author_name?: string | null
          change_reason?: string | null
          coach_name?: string | null
          core_values_json?: NonNullable<Json>
          created_at?: string
          deleted_at?: string | null
          generation_label?: string | null
          id?: string
          main_goal?: string | null
          main_goal_description?: string | null
          mission_bible_verse?: string | null
          mission_description?: string | null
          mission_statement?: string | null
          period_end?: string | null
          period_start?: string | null
          profile_id: string
          region_name?: string | null
          regional_leader_name?: string | null
          role_label?: string | null
          status?: string
          submitted_at?: string | null
          subtitle?: string
          team_name?: string | null
          title?: string
          updated_at?: string
          version_number?: number
          version_type?: string
          vision_description?: string | null
          vision_metrics?: string | null
          vision_statement?: string | null
          vision_target?: string | null
          vision_year?: number | null
          written_at?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by_profile_id?: string | null
          author_name?: string | null
          change_reason?: string | null
          coach_name?: string | null
          core_values_json?: NonNullable<Json>
          created_at?: string
          deleted_at?: string | null
          generation_label?: string | null
          id?: string
          main_goal?: string | null
          main_goal_description?: string | null
          mission_bible_verse?: string | null
          mission_description?: string | null
          mission_statement?: string | null
          period_end?: string | null
          period_start?: string | null
          profile_id?: string
          region_name?: string | null
          regional_leader_name?: string | null
          role_label?: string | null
          status?: string
          submitted_at?: string | null
          subtitle?: string
          team_name?: string | null
          title?: string
          updated_at?: string
          version_number?: number
          version_type?: string
          vision_description?: string | null
          vision_metrics?: string | null
          vision_statement?: string | null
          vision_target?: string | null
          vision_year?: number | null
          written_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "moksilgi_plans_approved_by_profile_id_fkey"
            columns: ["approved_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moksilgi_plans_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_reflections: {
        Row: {
          created_at: string
          deleted_at: string | null
          difficulty: string | null
          growth_points: string | null
          id: string
          month: number
          next_month_plan: string | null
          profile_id: string
          relationship_id: string | null
          reviewed_at: string | null
          shared_with_coach: boolean
          status: string
          submitted_at: string | null
          summary: string | null
          updated_at: string
          visibility: string
          year: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          difficulty?: string | null
          growth_points?: string | null
          id?: string
          month: number
          next_month_plan?: string | null
          profile_id: string
          relationship_id?: string | null
          reviewed_at?: string | null
          shared_with_coach?: boolean
          status?: string
          submitted_at?: string | null
          summary?: string | null
          updated_at?: string
          visibility?: string
          year: number
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          difficulty?: string | null
          growth_points?: string | null
          id?: string
          month?: number
          next_month_plan?: string | null
          profile_id?: string
          relationship_id?: string | null
          reviewed_at?: string | null
          shared_with_coach?: boolean
          status?: string
          submitted_at?: string | null
          summary?: string | null
          updated_at?: string
          visibility?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "monthly_reflections_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_reflections_relationship_id_fkey"
            columns: ["relationship_id"]
            isOneToOne: false
            referencedRelation: "coaching_relationships"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          country_id: string
          created_at: string
          default_language: string | null
          default_timezone: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          organization_type: Database["public"]["Enums"]["organization_type_enum"]
          region_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country_id: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_type: Database["public"]["Enums"]["organization_type_enum"]
          region_id?: string | null
          updated_at?: string
        }
        Update: {
          country_id?: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_type?: Database["public"]["Enums"]["organization_type_enum"]
          region_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_default_language_fkey"
            columns: ["default_language"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organizations_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
        ]
      }
      prayer_requests: {
        Row: {
          answered_text: string | null
          created_at: string
          deleted_at: string | null
          id: string
          profile_id: string
          request_text: string
          status: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          answered_text?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          profile_id: string
          request_text: string
          status?: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          answered_text?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          profile_id?: string
          request_text?: string
          status?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "prayer_requests_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_generation_history: {
        Row: {
          change_source: string
          changed_by_auth_user_id: string | null
          changed_by_profile_id: string | null
          created_at: string
          id: string
          new_generation_number: number | null
          old_generation_number: number | null
          profile_id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          change_source?: string
          changed_by_auth_user_id?: string | null
          changed_by_profile_id?: string | null
          created_at?: string
          id?: string
          new_generation_number?: number | null
          old_generation_number?: number | null
          profile_id: string
          reason?: string | null
        }
        Update: {
          change_source?: string
          changed_by_auth_user_id?: string | null
          changed_by_profile_id?: string | null
          created_at?: string
          id?: string
          new_generation_number?: number | null
          old_generation_number?: number | null
          profile_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profile_generation_history_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          anonymized_at: string | null
          anonymized_by: string | null
          auth_user_id: string | null
          church_id: string | null
          cohort_id: string | null
          country_id: string | null
          created_at: string
          deleted_at: string | null
          display_name: string | null
          email: string | null
          erasure_requested_at: string | null
          full_name: string | null
          generation_number: number | null
          group_id: string | null
          growth_level_id: string | null
          growth_level_updated_at: string | null
          id: string
          locale_updated_at: string | null
          ministry_position: string | null
          organization_id: string | null
          parent_coach_id: string | null
          phone: string | null
          preferred_language: string | null
          preferred_locale: string | null
          primary_role: Database["public"]["Enums"]["system_role_enum"] | null
          promoted_by: string | null
          region_id: string | null
          status: Database["public"]["Enums"]["profile_status_enum"]
          timezone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          anonymized_at?: string | null
          anonymized_by?: string | null
          auth_user_id?: string | null
          church_id?: string | null
          cohort_id?: string | null
          country_id?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          email?: string | null
          erasure_requested_at?: string | null
          full_name?: string | null
          generation_number?: number | null
          group_id?: string | null
          growth_level_id?: string | null
          growth_level_updated_at?: string | null
          id?: string
          locale_updated_at?: string | null
          ministry_position?: string | null
          organization_id?: string | null
          parent_coach_id?: string | null
          phone?: string | null
          preferred_language?: string | null
          preferred_locale?: string | null
          primary_role?: Database["public"]["Enums"]["system_role_enum"] | null
          promoted_by?: string | null
          region_id?: string | null
          status?: Database["public"]["Enums"]["profile_status_enum"]
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          anonymized_at?: string | null
          anonymized_by?: string | null
          auth_user_id?: string | null
          church_id?: string | null
          cohort_id?: string | null
          country_id?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          email?: string | null
          erasure_requested_at?: string | null
          full_name?: string | null
          generation_number?: number | null
          group_id?: string | null
          growth_level_id?: string | null
          growth_level_updated_at?: string | null
          id?: string
          locale_updated_at?: string | null
          ministry_position?: string | null
          organization_id?: string | null
          parent_coach_id?: string | null
          phone?: string | null
          preferred_language?: string | null
          preferred_locale?: string | null
          primary_role?: Database["public"]["Enums"]["system_role_enum"] | null
          promoted_by?: string | null
          region_id?: string | null
          status?: Database["public"]["Enums"]["profile_status_enum"]
          timezone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_anonymized_by_fkey"
            columns: ["anonymized_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_church_id_fkey"
            columns: ["church_id"]
            isOneToOne: false
            referencedRelation: "churches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_growth_level_id_fkey"
            columns: ["growth_level_id"]
            isOneToOne: false
            referencedRelation: "growth_levels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_parent_coach_id_fkey"
            columns: ["parent_coach_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_preferred_language_fkey"
            columns: ["preferred_language"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "profiles_promoted_by_fkey"
            columns: ["promoted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
        ]
      }
      regions: {
        Row: {
          code: string
          country_id: string
          created_at: string
          default_language: string | null
          default_timezone: string | null
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          country_id: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          code?: string
          country_id?: string
          created_at?: string
          default_language?: string | null
          default_timezone?: string | null
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "regions_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regions_default_language_fkey"
            columns: ["default_language"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
        ]
      }
      signup_requests: {
        Row: {
          affiliation_text: string | null
          created_at: string
          created_profile_id: string | null
          deleted_at: string | null
          email: string
          generation_text: string | null
          id: string
          ministry_position: string | null
          name: string
          region_text: string | null
          rejected_reason: string | null
          requested_locale: string | null
          requested_role: string
          reviewed_at: string | null
          reviewed_by: string | null
          scope_id: string | null
          scope_type: string
          self_introduction: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          affiliation_text?: string | null
          created_at?: string
          created_profile_id?: string | null
          deleted_at?: string | null
          email: string
          generation_text?: string | null
          id?: string
          ministry_position?: string | null
          name: string
          region_text?: string | null
          rejected_reason?: string | null
          requested_locale?: string | null
          requested_role: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_id?: string | null
          scope_type?: string
          self_introduction?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          affiliation_text?: string | null
          created_at?: string
          created_profile_id?: string | null
          deleted_at?: string | null
          email?: string
          generation_text?: string | null
          id?: string
          ministry_position?: string | null
          name?: string
          region_text?: string | null
          rejected_reason?: string | null
          requested_locale?: string | null
          requested_role?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_id?: string | null
          scope_type?: string
          self_introduction?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "signup_requests_created_profile_id_fkey"
            columns: ["created_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signup_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      spiritual_entries: {
        Row: {
          content: string
          created_at: string
          deleted_at: string | null
          entry_date: string
          id: string
          mood: string | null
          profile_id: string
          title: string | null
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          deleted_at?: string | null
          entry_date: string
          id?: string
          mood?: string | null
          profile_id: string
          title?: string | null
          updated_at?: string
          visibility?: string
        }
        Update: {
          content?: string
          created_at?: string
          deleted_at?: string | null
          entry_date?: string
          id?: string
          mood?: string | null
          profile_id?: string
          title?: string | null
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "spiritual_entries_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      supported_languages: {
        Row: {
          code: string
          created_at: string
          id: number
          is_active: boolean
          is_rtl: boolean
          name: string
          native_name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: never
          is_active?: boolean
          is_rtl?: boolean
          name: string
          native_name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: never
          is_active?: boolean
          is_rtl?: boolean
          name?: string
          native_name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      system_announcements: {
        Row: {
          audience: string
          body: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          ends_at: string | null
          id: string
          is_active: boolean
          placement: string
          priority: number
          starts_at: string | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          audience: string
          body: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          placement: string
          priority?: number
          starts_at?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          audience?: string
          body?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          placement?: string
          priority?: number
          starts_at?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "system_announcements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "system_announcements_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      system_settings: {
        Row: {
          created_at: string
          description: string | null
          id: string
          key: string
          scope_id: string | null
          scope_type: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
          value_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          key: string
          scope_id?: string | null
          scope_type?: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
          value_type: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          key?: string
          scope_id?: string | null
          scope_type?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
          value_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "system_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      translation_keys: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          key: string
          namespace_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          key: string
          namespace_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          key?: string
          namespace_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "translation_keys_namespace_id_fkey"
            columns: ["namespace_id"]
            isOneToOne: false
            referencedRelation: "translation_namespaces"
            referencedColumns: ["id"]
          },
        ]
      }
      translation_namespaces: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      translation_values: {
        Row: {
          created_at: string
          id: string
          is_machine_translated: boolean
          language_code: string
          review_status: Database["public"]["Enums"]["translation_review_status_enum"]
          translation_key_id: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_machine_translated?: boolean
          language_code: string
          review_status?: Database["public"]["Enums"]["translation_review_status_enum"]
          translation_key_id: string
          updated_at?: string
          value: string
        }
        Update: {
          created_at?: string
          id?: string
          is_machine_translated?: boolean
          language_code?: string
          review_status?: Database["public"]["Enums"]["translation_review_status_enum"]
          translation_key_id?: string
          updated_at?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "translation_values_language_code_fkey"
            columns: ["language_code"]
            isOneToOne: false
            referencedRelation: "supported_languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "translation_values_translation_key_id_fkey"
            columns: ["translation_key_id"]
            isOneToOne: false
            referencedRelation: "translation_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          deleted_at: string | null
          expires_at: string | null
          granted_at: string
          granted_by: string | null
          id: string
          is_active: boolean
          profile_id: string
          role: Database["public"]["Enums"]["system_role_enum"]
          scope_id: string | null
          scope_type: Database["public"]["Enums"]["scope_type_enum"]
          status: Database["public"]["Enums"]["user_role_status_enum"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          id?: string
          is_active?: boolean
          profile_id: string
          role: Database["public"]["Enums"]["system_role_enum"]
          scope_id?: string | null
          scope_type: Database["public"]["Enums"]["scope_type_enum"]
          status?: Database["public"]["Enums"]["user_role_status_enum"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          id?: string
          is_active?: boolean
          profile_id?: string
          role?: Database["public"]["Enums"]["system_role_enum"]
          scope_id?: string | null
          scope_type?: Database["public"]["Enums"]["scope_type_enum"]
          status?: Database["public"]["Enums"]["user_role_status_enum"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_logs: {
        Row: {
          coachee_profile_id: string
          created_at: string
          deleted_at: string | null
          difficulty: string | null
          gratitude: string | null
          id: string
          message_to_coach: string | null
          prayer_request: string | null
          progress_summary: string | null
          relationship_id: string
          status: string
          submitted_at: string | null
          updated_at: string
          version: number
          week_end: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          coachee_profile_id: string
          created_at?: string
          deleted_at?: string | null
          difficulty?: string | null
          gratitude?: string | null
          id?: string
          message_to_coach?: string | null
          prayer_request?: string | null
          progress_summary?: string | null
          relationship_id: string
          status?: string
          submitted_at?: string | null
          updated_at?: string
          version?: number
          week_end: string
          week_start: string
        }
        Update: {
          coachee_profile_id?: string
          created_at?: string
          deleted_at?: string | null
          difficulty?: string | null
          gratitude?: string | null
          id?: string
          message_to_coach?: string | null
          prayer_request?: string | null
          progress_summary?: string | null
          relationship_id?: string
          status?: string
          submitted_at?: string | null
          updated_at?: string
          version?: number
          week_end?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_logs_coachee_profile_id_fkey"
            columns: ["coachee_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_logs_relationship_id_fkey"
            columns: ["relationship_id"]
            isOneToOne: false
            referencedRelation: "coaching_relationships"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invitation: {
        Args: {
          p_auth_user_id: string
          p_display_name?: string
          p_email: string
          p_full_name?: string
          p_token: string
        }
        Returns: Json
      }
      can_access_coach_action_note_scope: {
        Args: {
          p_church_id: string
          p_coach_id: string
          p_created_by: string
          p_organization_id: string
          p_target_user_id: string
        }
        Returns: boolean
      }
      can_manage_profile: {
        Args: { manager_id: string; target_profile_id: string }
        Returns: boolean
      }
      current_profile_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_current_profile_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      has_active_role: { Args: { p_roles: string[] }; Returns: boolean }
      has_role: {
        Args: {
          check_role: Database["public"]["Enums"]["system_role_enum"]
          profile_id: string
        }
        Returns: boolean
      }
      has_scope_access: {
        Args: {
          check_scope_id: string
          check_scope_type: Database["public"]["Enums"]["scope_type_enum"]
          profile_id: string
        }
        Returns: boolean
      }
      is_coach_for_coachee: {
        Args: { p_coachee_profile_id: string }
        Returns: boolean
      }
      is_coach_for_weekly_log: {
        Args: { p_weekly_log_id: string }
        Returns: boolean
      }
      is_own_or_empty_relationship: {
        Args: { p_profile_id: string; p_relationship_id: string }
        Returns: boolean
      }
      is_own_profile: { Args: { profile_id: string }; Returns: boolean }
      is_super_admin: { Args: { profile_id: string }; Returns: boolean }
    }
    Enums: {
      audit_action_enum:
        | "auth_user_disconnected"
        | "account_deletion_requested"
        | "account_deletion_completed"
        | "profile_updated_by_admin"
        | "role_changed"
        | "soft_delete_profile"
        | "restore_profile"
        | "hard_delete_record"
        | "coach_assigned"
        | "coach_changed"
        | "coaching_relationship_ended"
        | "growth_level_promoted"
        | "promotion_approved"
        | "promotion_rejected"
        | "weekly_log_soft_deleted"
        | "restore_weekly_log"
        | "lineage_parent_changed"
        | "lineage_subtree_rebuilt"
        | "lineage_rebuild_failed"
        | "user_requested_erasure"
        | "profile_anonymized"
        | "private_reflections_deleted"
        | "feedback_anonymized"
        | "lineage_preserved_anonymized"
        | "permanent_delete_completed"
        | "snapshot_recalculated"
        | "rls_policy_sensitive_action"
        | "profile_self_updated"
        | "invitation_created"
        | "invitation_accepted"
        | "invitation_revoked"
      care_prompt_status_enum:
        | "pending"
        | "acknowledged"
        | "followed_up"
        | "resolved"
        | "dismissed"
      coach_feedback_status_enum:
        | "draft"
        | "sent"
        | "read"
        | "responded"
        | "archived"
      coach_response_action_enum:
        | "sent_encouragement"
        | "wrote_feedback"
        | "scheduled_check_in"
        | "dismissed"
        | "resolved"
      coaching_relationship_status_enum:
        | "active"
        | "paused"
        | "ended"
        | "archived"
      goal_frequency_enum: "daily" | "weekly" | "monthly"
      goal_status_enum: "active" | "paused" | "completed" | "archived"
      goal_target_period_enum: "weekly" | "monthly" | "quarterly" | "yearly"
      group_type_enum:
        | "ministry_team"
        | "small_group"
        | "cohort_group"
        | "training_group"
        | "regional_group"
        | "other"
      invitation_status_enum: "pending" | "accepted" | "expired" | "revoked"
      notification_type_enum:
        | "weekly_log_reminder"
        | "feedback_received"
        | "promotion_candidate"
        | "promotion_approved"
        | "promotion_rejected"
        | "risk_attention"
        | "care_prompt_created"
        | "coach_assignment"
        | "system_notice"
      organization_type_enum:
        | "denomination"
        | "mission_body"
        | "church_network"
        | "local_ministry"
        | "nonprofit"
        | "other"
      period_type_enum: "weekly" | "monthly" | "quarterly" | "yearly"
      profile_status_enum:
        | "active"
        | "inactive"
        | "suspended"
        | "archived"
        | "anonymized"
      promotion_request_status_enum:
        | "pending"
        | "approved"
        | "rejected"
        | "cancelled"
      question_intent_enum:
        | "reflection"
        | "encouragement"
        | "diagnosis"
        | "action_step"
        | "spiritual_discernment"
        | "sustainability"
        | "relationship_care"
      question_type_enum:
        | "weekly_reflection"
        | "coach_feedback_prompt"
        | "blocker_discovery"
        | "care_prompt"
        | "next_step_planning"
        | "encouragement_prompt"
        | "ai_suggested"
      relationship_type_enum:
        | "individual_coaching"
        | "group_coaching"
        | "leadership_coaching"
        | "pastoral_coaching"
        | "missionary_coaching"
      risk_level_enum:
        | "stable"
        | "needs_encouragement"
        | "needs_coach_attention"
        | "needs_personal_care"
      scope_type_enum:
        | "global"
        | "country"
        | "region"
        | "organization"
        | "church"
        | "group"
        | "cohort"
        | "coach"
      sync_resolution_action_enum:
        | "kept_local"
        | "used_server"
        | "manually_merged"
        | "dismissed"
      sync_status_enum:
        | "local_saved"
        | "waiting_to_sync"
        | "syncing"
        | "synced"
        | "sync_failed"
        | "conflict_detected"
        | "resolved"
      system_role_enum:
        | "super_admin"
        | "country_admin"
        | "organization_admin"
        | "church_admin"
        | "group_leader"
        | "coach_maker"
        | "coach"
        | "coachee"
      translation_review_status_enum:
        | "ai_generated"
        | "user_reviewed"
        | "edited"
        | "approved"
      user_role_status_enum: "active" | "inactive" | "revoked"
      visibility_enum: "private" | "coach_visible" | "group_visible"
      weekly_log_status_enum: "draft" | "submitted" | "archived"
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
    Enums: {
      audit_action_enum: [
        "auth_user_disconnected",
        "account_deletion_requested",
        "account_deletion_completed",
        "profile_updated_by_admin",
        "role_changed",
        "soft_delete_profile",
        "restore_profile",
        "hard_delete_record",
        "coach_assigned",
        "coach_changed",
        "coaching_relationship_ended",
        "growth_level_promoted",
        "promotion_approved",
        "promotion_rejected",
        "weekly_log_soft_deleted",
        "restore_weekly_log",
        "lineage_parent_changed",
        "lineage_subtree_rebuilt",
        "lineage_rebuild_failed",
        "user_requested_erasure",
        "profile_anonymized",
        "private_reflections_deleted",
        "feedback_anonymized",
        "lineage_preserved_anonymized",
        "permanent_delete_completed",
        "snapshot_recalculated",
        "rls_policy_sensitive_action",
        "profile_self_updated",
        "invitation_created",
        "invitation_accepted",
        "invitation_revoked",
      ],
      care_prompt_status_enum: [
        "pending",
        "acknowledged",
        "followed_up",
        "resolved",
        "dismissed",
      ],
      coach_feedback_status_enum: [
        "draft",
        "sent",
        "read",
        "responded",
        "archived",
      ],
      coach_response_action_enum: [
        "sent_encouragement",
        "wrote_feedback",
        "scheduled_check_in",
        "dismissed",
        "resolved",
      ],
      coaching_relationship_status_enum: [
        "active",
        "paused",
        "ended",
        "archived",
      ],
      goal_frequency_enum: ["daily", "weekly", "monthly"],
      goal_status_enum: ["active", "paused", "completed", "archived"],
      goal_target_period_enum: ["weekly", "monthly", "quarterly", "yearly"],
      group_type_enum: [
        "ministry_team",
        "small_group",
        "cohort_group",
        "training_group",
        "regional_group",
        "other",
      ],
      invitation_status_enum: ["pending", "accepted", "expired", "revoked"],
      notification_type_enum: [
        "weekly_log_reminder",
        "feedback_received",
        "promotion_candidate",
        "promotion_approved",
        "promotion_rejected",
        "risk_attention",
        "care_prompt_created",
        "coach_assignment",
        "system_notice",
      ],
      organization_type_enum: [
        "denomination",
        "mission_body",
        "church_network",
        "local_ministry",
        "nonprofit",
        "other",
      ],
      period_type_enum: ["weekly", "monthly", "quarterly", "yearly"],
      profile_status_enum: [
        "active",
        "inactive",
        "suspended",
        "archived",
        "anonymized",
      ],
      promotion_request_status_enum: [
        "pending",
        "approved",
        "rejected",
        "cancelled",
      ],
      question_intent_enum: [
        "reflection",
        "encouragement",
        "diagnosis",
        "action_step",
        "spiritual_discernment",
        "sustainability",
        "relationship_care",
      ],
      question_type_enum: [
        "weekly_reflection",
        "coach_feedback_prompt",
        "blocker_discovery",
        "care_prompt",
        "next_step_planning",
        "encouragement_prompt",
        "ai_suggested",
      ],
      relationship_type_enum: [
        "individual_coaching",
        "group_coaching",
        "leadership_coaching",
        "pastoral_coaching",
        "missionary_coaching",
      ],
      risk_level_enum: [
        "stable",
        "needs_encouragement",
        "needs_coach_attention",
        "needs_personal_care",
      ],
      scope_type_enum: [
        "global",
        "country",
        "region",
        "organization",
        "church",
        "group",
        "cohort",
        "coach",
      ],
      sync_resolution_action_enum: [
        "kept_local",
        "used_server",
        "manually_merged",
        "dismissed",
      ],
      sync_status_enum: [
        "local_saved",
        "waiting_to_sync",
        "syncing",
        "synced",
        "sync_failed",
        "conflict_detected",
        "resolved",
      ],
      system_role_enum: [
        "super_admin",
        "country_admin",
        "organization_admin",
        "church_admin",
        "group_leader",
        "coach_maker",
        "coach",
        "coachee",
      ],
      translation_review_status_enum: [
        "ai_generated",
        "user_reviewed",
        "edited",
        "approved",
      ],
      user_role_status_enum: ["active", "inactive", "revoked"],
      visibility_enum: ["private", "coach_visible", "group_visible"],
      weekly_log_status_enum: ["draft", "submitted", "archived"],
    },
  },
} as const
