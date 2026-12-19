// =============================================================================
// src/types/database.ts
// Updated: 2026-05-07
// Migration baseline: docs/legacy-migrations 0001-0012 + supabase/migrations 0013+
// Source: PROJECT_spec.md + current migrations in this repository
//
// SCHEMA_MISMATCH:
// - The current codebase uses audit actions `invitation_created` and
//   `invitation_revoked`, but those values are not listed in the canonical
//   PROJECT_spec.md audit action enum list provided for this task.
// - To keep type safety aligned with existing DB/code assumptions, both values
//   are included below in addition to the canonical spec values.
// - Tables such as goals, weekly_log_items, notifications, sync_events, and
//   level_promotion_requests are modeled from PROJECT_spec.md because their
//   defining SQL migrations are not present in the inspected baseline of this
//   repository yet.
// =============================================================================

import type { Database as GeneratedDatabase } from "./supabase";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export const PROFILE_STATUSES = [
  "active",
  "inactive",
  "suspended",
  "archived",
  "anonymized",
] as const;
export type ProfileStatus = (typeof PROFILE_STATUSES)[number];

export const GO_STATUSES = ["active", "paused", "completed", "archived"] as const;
export type GoalStatus = (typeof GO_STATUSES)[number];

export const GOAL_PRIORITIES = ["low", "normal", "high"] as const;
export type GoalPriority = (typeof GOAL_PRIORITIES)[number];

export const MOKSILGI_STATUSES = ["draft", "active", "archived"] as const;
export type MoksilgiStatus = (typeof MOKSILGI_STATUSES)[number];

export const MOKSILGI_VERSION_TYPES = [
  "draft",
  "submitted",
  "approved",
  "self_updated",
  "review_requested",
] as const;
export type MoksilgiVersionType = (typeof MOKSILGI_VERSION_TYPES)[number];

export const MOKSILGI_REVIEW_STATUSES = [
  "reviewing",
  "changes_requested",
  "confirmed",
  "approved",
] as const;
export type MoksilgiReviewStatus = (typeof MOKSILGI_REVIEW_STATUSES)[number];

export const MOKSILGI_AREA_KEYS = [
  "spiritual",
  "intellectual",
  "physical",
  "social",
  "other",
] as const;
export type MoksilgiAreaKey = (typeof MOKSILGI_AREA_KEYS)[number];

export const MOKSILGI_MEASUREMENT_TYPES = [
  "daily_check",
  "weekly_count",
  "monthly_number",
  "monthly_comment",
] as const;
export type MoksilgiMeasurementType =
  (typeof MOKSILGI_MEASUREMENT_TYPES)[number];

export const COACHING_RELATIONSHIP_STATUSES = [
  "active",
  "paused",
  "ended",
  "archived",
] as const;
export type CoachingRelationshipStatus =
  (typeof COACHING_RELATIONSHIP_STATUSES)[number];

export const RELATIONSHIP_TYPES = [
  "individual_coaching",
  "group_coaching",
  "leadership_coaching",
  "pastoral_coaching",
  "missionary_coaching",
] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const USER_ROLES = [
  "super_admin",
  "country_admin",
  "organization_admin",
  "church_admin",
  "group_leader",
  "coach_maker",
  "coach",
  "coachee",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SCOPE_TYPES = [
  "global",
  "country",
  "region",
  "organization",
  "church",
  "group",
  "cohort",
  "coach",
] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

export const INVITATION_STATUSES = [
  "pending",
  "accepted",
  "expired",
  "revoked",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const SIGNUP_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
] as const;
export type SignupRequestStatus = (typeof SIGNUP_REQUEST_STATUSES)[number];

export const WEEKLY_LOG_STATUSES = ["draft", "submitted", "archived"] as const;
export type WeeklyLogStatus = (typeof WEEKLY_LOG_STATUSES)[number];

export const PERSONAL_RECORD_VISIBILITIES = ["private", "coach"] as const;
export type PersonalRecordVisibility =
  (typeof PERSONAL_RECORD_VISIBILITIES)[number];

export const PERSONAL_RECORD_STATUSES = [
  "draft",
  "submitted",
  "reviewed",
] as const;
export type PersonalRecordStatus = (typeof PERSONAL_RECORD_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  "weekly_log_reminder",
  "feedback_received",
  "promotion_candidate",
  "promotion_approved",
  "promotion_rejected",
  "risk_attention",
  "care_prompt_created",
  "coach_assignment",
  "system_notice",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CARE_PROMPT_STATUSES = [
  "pending",
  "acknowledged",
  "followed_up",
  "resolved",
  "dismissed",
] as const;
export type CarePromptStatus = (typeof CARE_PROMPT_STATUSES)[number];

export const SYNC_STATUSES = [
  "local_saved",
  "waiting_to_sync",
  "syncing",
  "synced",
  "sync_failed",
  "conflict_detected",
  "resolved",
] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const COACH_FEEDBACK_STATUSES = [
  "draft",
  "published",
  "archived",
] as const;
export type CoachFeedbackStatus = (typeof COACH_FEEDBACK_STATUSES)[number];

export const PROMOTION_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
] as const;
export type PromotionRequestStatus =
  (typeof PROMOTION_REQUEST_STATUSES)[number];

export const AUDIT_ACTIONS = [
  "role_changed",
  "profile_updated_by_admin",
  "profile_self_updated",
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
  "snapshot_recalculated",
  "rls_policy_sensitive_action",
  "user_requested_erasure",
  "profile_anonymized",
  "private_reflections_deleted",
  "feedback_anonymized",
  "lineage_preserved_anonymized",
  "permanent_delete_completed",
  "auth_user_disconnected",
  "account_deletion_requested",
  "account_deletion_completed",
  "invitation_accepted",
  "lineage_parent_changed",
  "lineage_subtree_rebuilt",
  "lineage_rebuild_failed",
  "invitation_created",
  "invitation_revoked",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const USER_ROLE_STATUSES = ["active", "inactive", "revoked"] as const;
export type UserRoleStatus = (typeof USER_ROLE_STATUSES)[number];

export const ORGANIZATION_TYPES = [
  "denomination",
  "mission_body",
  "church_network",
  "local_ministry",
  "nonprofit",
  "other",
] as const;
export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];

export const TRANSLATION_REVIEW_STATUSES = [
  "draft",
  "approved",
  "rejected",
] as const;
export type TranslationReviewStatus =
  (typeof TRANSLATION_REVIEW_STATUSES)[number];

export const RISK_LEVELS = ["low", "medium", "high", "critical"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

type TableDefinition<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
};

type TablesMap = {
  profiles: TableDefinition<
    {
      id: string;
      auth_user_id: string | null;
      full_name: string | null;
      display_name: string | null;
      email: string | null;
      phone: string | null;
      country_id: string | null;
      region_id: string | null;
      organization_id: string | null;
      church_id: string | null;
      ministry_position: string | null;
      group_id: string | null;
      cohort_id: string | null;
      primary_role: UserRole | null;
      growth_level_id: string | null;
      generation_number: number | null;
      parent_coach_id: string | null;
      growth_level_updated_at: string | null;
      promoted_by: string | null;
      status: ProfileStatus;
      preferred_language: string | null;
      timezone: string | null;
      preferred_locale: string | null;
      locale_updated_at: string | null;
      anonymized_at: string | null;
      anonymized_by: string | null;
      erasure_requested_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      auth_user_id?: string | null;
      full_name?: string | null;
      display_name?: string | null;
      email?: string | null;
      phone?: string | null;
      country_id?: string | null;
      region_id?: string | null;
      organization_id?: string | null;
      church_id?: string | null;
      ministry_position?: string | null;
      group_id?: string | null;
      cohort_id?: string | null;
      primary_role?: UserRole | null;
      growth_level_id?: string | null;
      generation_number?: number | null;
      parent_coach_id?: string | null;
      growth_level_updated_at?: string | null;
      promoted_by?: string | null;
      status?: ProfileStatus;
      preferred_language?: string | null;
      timezone?: string | null;
      preferred_locale?: string | null;
      locale_updated_at?: string | null;
      anonymized_at?: string | null;
      anonymized_by?: string | null;
      erasure_requested_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      auth_user_id?: string | null;
      full_name?: string | null;
      display_name?: string | null;
      email?: string | null;
      phone?: string | null;
      country_id?: string | null;
      region_id?: string | null;
      organization_id?: string | null;
      church_id?: string | null;
      ministry_position?: string | null;
      group_id?: string | null;
      cohort_id?: string | null;
      primary_role?: UserRole | null;
      growth_level_id?: string | null;
      generation_number?: number | null;
      parent_coach_id?: string | null;
      growth_level_updated_at?: string | null;
      promoted_by?: string | null;
      status?: ProfileStatus;
      preferred_language?: string | null;
      timezone?: string | null;
      preferred_locale?: string | null;
      locale_updated_at?: string | null;
      anonymized_at?: string | null;
      anonymized_by?: string | null;
      erasure_requested_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  profile_generation_history: TableDefinition<
    {
      id: string;
      profile_id: string;
      old_generation_number: number | null;
      new_generation_number: number | null;
      changed_by_auth_user_id: string | null;
      changed_by_profile_id: string | null;
      change_source: string;
      reason: string | null;
      created_at: string;
    },
    {
      id?: string;
      profile_id: string;
      old_generation_number?: number | null;
      new_generation_number?: number | null;
      changed_by_auth_user_id?: string | null;
      changed_by_profile_id?: string | null;
      change_source?: string;
      reason?: string | null;
      created_at?: string;
    },
    {
      id?: string;
      profile_id?: string;
      old_generation_number?: number | null;
      new_generation_number?: number | null;
      changed_by_auth_user_id?: string | null;
      changed_by_profile_id?: string | null;
      change_source?: string;
      reason?: string | null;
      created_at?: string;
    }
  >;
  goals: TableDefinition<
    {
      id: string;
      profile_id: string;
      relationship_id: string | null;
      title: string;
      description: string | null;
      category: string | null;
      target_value: number | null;
      current_value: number | null;
      unit: string | null;
      status: GoalStatus;
      priority: GoalPriority;
      start_date: string | null;
      due_date: string | null;
      completed_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      relationship_id?: string | null;
      title: string;
      description?: string | null;
      category?: string | null;
      target_value?: number | null;
      current_value?: number | null;
      unit?: string | null;
      status?: GoalStatus;
      priority?: GoalPriority;
      start_date?: string | null;
      due_date?: string | null;
      completed_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      relationship_id?: string | null;
      title?: string;
      description?: string | null;
      category?: string | null;
      target_value?: number | null;
      current_value?: number | null;
      unit?: string | null;
      status?: GoalStatus;
      priority?: GoalPriority;
      start_date?: string | null;
      due_date?: string | null;
      completed_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  moksilgi_plans: TableDefinition<
    {
      id: string;
      profile_id: string;
      title: string;
      subtitle: string;
      period_start: string | null;
      period_end: string | null;
      written_at: string | null;
      author_name: string | null;
      region_name: string | null;
      team_name: string | null;
      regional_leader_name: string | null;
      coach_name: string | null;
      role_label: string | null;
      generation_label: string | null;
      mission_statement: string | null;
      mission_bible_verse: string | null;
      mission_description: string | null;
      vision_year: number | null;
      vision_statement: string | null;
      vision_metrics: string | null;
      vision_target: string | null;
      vision_description: string | null;
      core_values_json: Json;
      main_goal: string | null;
      main_goal_description: string | null;
      version_number: number;
      version_type: MoksilgiVersionType;
      change_reason: string | null;
      submitted_at: string | null;
      approved_at: string | null;
      approved_by_profile_id: string | null;
      status: MoksilgiStatus;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      title?: string;
      subtitle?: string;
      period_start?: string | null;
      period_end?: string | null;
      written_at?: string | null;
      author_name?: string | null;
      region_name?: string | null;
      team_name?: string | null;
      regional_leader_name?: string | null;
      coach_name?: string | null;
      role_label?: string | null;
      generation_label?: string | null;
      mission_statement?: string | null;
      mission_bible_verse?: string | null;
      mission_description?: string | null;
      vision_year?: number | null;
      vision_statement?: string | null;
      vision_metrics?: string | null;
      vision_target?: string | null;
      vision_description?: string | null;
      core_values_json?: Json;
      main_goal?: string | null;
      main_goal_description?: string | null;
      version_number?: number;
      version_type?: MoksilgiVersionType;
      change_reason?: string | null;
      submitted_at?: string | null;
      approved_at?: string | null;
      approved_by_profile_id?: string | null;
      status?: MoksilgiStatus;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      title?: string;
      subtitle?: string;
      period_start?: string | null;
      period_end?: string | null;
      written_at?: string | null;
      author_name?: string | null;
      region_name?: string | null;
      team_name?: string | null;
      regional_leader_name?: string | null;
      coach_name?: string | null;
      role_label?: string | null;
      generation_label?: string | null;
      mission_statement?: string | null;
      mission_bible_verse?: string | null;
      mission_description?: string | null;
      vision_year?: number | null;
      vision_statement?: string | null;
      vision_metrics?: string | null;
      vision_target?: string | null;
      vision_description?: string | null;
      core_values_json?: Json;
      main_goal?: string | null;
      main_goal_description?: string | null;
      version_number?: number;
      version_type?: MoksilgiVersionType;
      change_reason?: string | null;
      submitted_at?: string | null;
      approved_at?: string | null;
      approved_by_profile_id?: string | null;
      status?: MoksilgiStatus;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  moksilgi_plan_versions: TableDefinition<
    {
      id: string;
      plan_id: string;
      version_number: number;
      version_type: MoksilgiVersionType;
      snapshot_json: Json;
      change_reason: string | null;
      created_by: string;
      is_approved: boolean;
      approved_at: string | null;
      approved_by: string | null;
      created_at: string;
    },
    {
      id?: string;
      plan_id: string;
      version_number: number;
      version_type: MoksilgiVersionType;
      snapshot_json?: Json;
      change_reason?: string | null;
      created_by: string;
      is_approved?: boolean;
      approved_at?: string | null;
      approved_by?: string | null;
      created_at?: string;
    },
    {
      id?: string;
      plan_id?: string;
      version_number?: number;
      version_type?: MoksilgiVersionType;
      snapshot_json?: Json;
      change_reason?: string | null;
      created_by?: string;
      is_approved?: boolean;
      approved_at?: string | null;
      approved_by?: string | null;
      created_at?: string;
    }
  >;
  moksilgi_plan_reviews: TableDefinition<
    {
      id: string;
      plan_id: string;
      version_id: string | null;
      coach_profile_id: string;
      review_status: MoksilgiReviewStatus;
      feedback_content: string | null;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      plan_id: string;
      version_id?: string | null;
      coach_profile_id: string;
      review_status?: MoksilgiReviewStatus;
      feedback_content?: string | null;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      plan_id?: string;
      version_id?: string | null;
      coach_profile_id?: string;
      review_status?: MoksilgiReviewStatus;
      feedback_content?: string | null;
      created_at?: string;
      updated_at?: string;
    }
  >;
  moksilgi_goal_areas: TableDefinition<
    {
      id: string;
      plan_id: string;
      area_key: MoksilgiAreaKey;
      area_title: string;
      area_subtitle: string | null;
      sort_order: number;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      plan_id: string;
      area_key: MoksilgiAreaKey;
      area_title: string;
      area_subtitle?: string | null;
      sort_order?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      plan_id?: string;
      area_key?: MoksilgiAreaKey;
      area_title?: string;
      area_subtitle?: string | null;
      sort_order?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  moksilgi_detail_goals: TableDefinition<
    {
      id: string;
      plan_id: string;
      area_id: string;
      title: string;
      description: string | null;
      annual_target: number | null;
      monthly_target: number | null;
      unit: string | null;
      measurement_type: MoksilgiMeasurementType;
      strategies_json: Json;
      sort_order: number;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      plan_id: string;
      area_id: string;
      title: string;
      description?: string | null;
      annual_target?: number | null;
      monthly_target?: number | null;
      unit?: string | null;
      measurement_type?: MoksilgiMeasurementType;
      strategies_json?: Json;
      sort_order?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      plan_id?: string;
      area_id?: string;
      title?: string;
      description?: string | null;
      annual_target?: number | null;
      monthly_target?: number | null;
      unit?: string | null;
      measurement_type?: MoksilgiMeasurementType;
      strategies_json?: Json;
      sort_order?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  moksilgi_monthly_records: TableDefinition<
    {
      id: string;
      plan_id: string;
      area_id: string;
      detail_goal_id: string;
      profile_id: string;
      year: number;
      month: number;
      target_value: number | null;
      actual_value: number | null;
      achievement_rate: number;
      daily_checks_json: Json;
      weekly_counts_json: Json;
      comment: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      plan_id: string;
      area_id: string;
      detail_goal_id: string;
      profile_id: string;
      year: number;
      month: number;
      target_value?: number | null;
      actual_value?: number | null;
      achievement_rate?: number;
      daily_checks_json?: Json;
      weekly_counts_json?: Json;
      comment?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      plan_id?: string;
      area_id?: string;
      detail_goal_id?: string;
      profile_id?: string;
      year?: number;
      month?: number;
      target_value?: number | null;
      actual_value?: number | null;
      achievement_rate?: number;
      daily_checks_json?: Json;
      weekly_counts_json?: Json;
      comment?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  moksilgi_monthly_summaries: TableDefinition<
    {
      id: string;
      plan_id: string;
      profile_id: string;
      year: number;
      month: number;
      spiritual_rate: number;
      intellectual_rate: number;
      physical_rate: number;
      social_rate: number;
      other_rate: number;
      total_rate: number;
      average_rate: number;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      plan_id: string;
      profile_id: string;
      year: number;
      month: number;
      spiritual_rate?: number;
      intellectual_rate?: number;
      physical_rate?: number;
      social_rate?: number;
      other_rate?: number;
      total_rate?: number;
      average_rate?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      plan_id?: string;
      profile_id?: string;
      year?: number;
      month?: number;
      spiritual_rate?: number;
      intellectual_rate?: number;
      physical_rate?: number;
      social_rate?: number;
      other_rate?: number;
      total_rate?: number;
      average_rate?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  daily_records: TableDefinition<
    {
      id: string;
      profile_id: string;
      relationship_id: string | null;
      record_date: string;
      title: string | null;
      reflection: string | null;
      practice: string | null;
      prayer_request: string | null;
      visibility: PersonalRecordVisibility;
      shared_with_coach: boolean;
      status: PersonalRecordStatus;
      submitted_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      relationship_id?: string | null;
      record_date: string;
      title?: string | null;
      reflection?: string | null;
      practice?: string | null;
      prayer_request?: string | null;
      visibility?: PersonalRecordVisibility;
      shared_with_coach?: boolean;
      status?: PersonalRecordStatus;
      submitted_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      relationship_id?: string | null;
      record_date?: string;
      title?: string | null;
      reflection?: string | null;
      practice?: string | null;
      prayer_request?: string | null;
      visibility?: PersonalRecordVisibility;
      shared_with_coach?: boolean;
      status?: PersonalRecordStatus;
      submitted_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  monthly_reflections: TableDefinition<
    {
      id: string;
      profile_id: string;
      relationship_id: string | null;
      year: number;
      month: number;
      summary: string | null;
      growth_points: string | null;
      difficulty: string | null;
      next_month_plan: string | null;
      visibility: PersonalRecordVisibility;
      shared_with_coach: boolean;
      status: PersonalRecordStatus;
      submitted_at: string | null;
      reviewed_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      relationship_id?: string | null;
      year: number;
      month: number;
      summary?: string | null;
      growth_points?: string | null;
      difficulty?: string | null;
      next_month_plan?: string | null;
      visibility?: PersonalRecordVisibility;
      shared_with_coach?: boolean;
      status?: PersonalRecordStatus;
      submitted_at?: string | null;
      reviewed_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      relationship_id?: string | null;
      year?: number;
      month?: number;
      summary?: string | null;
      growth_points?: string | null;
      difficulty?: string | null;
      next_month_plan?: string | null;
      visibility?: PersonalRecordVisibility;
      shared_with_coach?: boolean;
      status?: PersonalRecordStatus;
      submitted_at?: string | null;
      reviewed_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  weekly_logs: TableDefinition<
    {
      id: string;
      relationship_id: string;
      coachee_profile_id: string;
      week_start: string;
      week_end: string;
      gratitude: string | null;
      prayer_request: string | null;
      progress_summary: string | null;
      difficulty: string | null;
      message_to_coach: string | null;
      status: WeeklyLogStatus;
      version: number;
      submitted_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      relationship_id: string;
      coachee_profile_id: string;
      week_start: string;
      week_end: string;
      gratitude?: string | null;
      prayer_request?: string | null;
      progress_summary?: string | null;
      difficulty?: string | null;
      message_to_coach?: string | null;
      status?: WeeklyLogStatus;
      version?: number;
      submitted_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      relationship_id?: string;
      coachee_profile_id?: string;
      week_start?: string;
      week_end?: string;
      gratitude?: string | null;
      prayer_request?: string | null;
      progress_summary?: string | null;
      difficulty?: string | null;
      message_to_coach?: string | null;
      status?: WeeklyLogStatus;
      version?: number;
      submitted_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  weekly_log_items: TableDefinition<
    {
      id: string;
      weekly_log_id: string;
      goal_id: string | null;
      title: string | null;
      note: string | null;
      target_value_at_time: number;
      actual_value: number | null;
      version: number;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      weekly_log_id: string;
      goal_id?: string | null;
      title?: string | null;
      note?: string | null;
      target_value_at_time: number;
      actual_value?: number | null;
      version?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      weekly_log_id?: string;
      goal_id?: string | null;
      title?: string | null;
      note?: string | null;
      target_value_at_time?: number;
      actual_value?: number | null;
      version?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  coaching_relationships: TableDefinition<
    {
      id: string;
      coach_profile_id: string;
      coachee_profile_id: string;
      relationship_type: RelationshipType;
      status: CoachingRelationshipStatus;
      scope_type: ScopeType;
      scope_id: string | null;
      started_at: string;
      ended_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      coach_profile_id: string;
      coachee_profile_id: string;
      relationship_type: RelationshipType;
      status?: CoachingRelationshipStatus;
      scope_type?: ScopeType;
      scope_id?: string | null;
      started_at?: string;
      ended_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      coach_profile_id?: string;
      coachee_profile_id?: string;
      relationship_type?: RelationshipType;
      status?: CoachingRelationshipStatus;
      scope_type?: ScopeType;
      scope_id?: string | null;
      started_at?: string;
      ended_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  coaching_generations: TableDefinition<
    {
      id: string;
      profile_id: string;
      parent_profile_id: string | null;
      root_profile_id: string | null;
      generation_number: number;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      parent_profile_id?: string | null;
      root_profile_id?: string | null;
      generation_number: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      parent_profile_id?: string | null;
      root_profile_id?: string | null;
      generation_number?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  coach_feedback: TableDefinition<
    {
      id: string;
      weekly_log_id: string;
      relationship_id: string;
      coach_profile_id: string;
      coachee_profile_id: string;
      feedback_text: string;
      encouragement: string | null;
      next_step: string | null;
      status: CoachFeedbackStatus;
      version: number;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      weekly_log_id: string;
      relationship_id: string;
      coach_profile_id: string;
      coachee_profile_id: string;
      feedback_text: string;
      encouragement?: string | null;
      next_step?: string | null;
      status?: CoachFeedbackStatus;
      version?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      weekly_log_id?: string;
      relationship_id?: string;
      coach_profile_id?: string;
      coachee_profile_id?: string;
      feedback_text?: string;
      encouragement?: string | null;
      next_step?: string | null;
      status?: CoachFeedbackStatus;
      version?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  invitations: TableDefinition<
    {
      id: string;
      invited_email: string;
      invited_role: UserRole;
      scope_type: ScopeType;
      scope_id: string | null;
      invited_by: string | null;
      token_hash: string;
      status: InvitationStatus;
      expires_at: string;
      accepted_at: string | null;
      accepted_by: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      invited_email: string;
      invited_role: UserRole;
      scope_type: ScopeType;
      scope_id?: string | null;
      invited_by?: string | null;
      token_hash: string;
      status?: InvitationStatus;
      expires_at: string;
      accepted_at?: string | null;
      accepted_by?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      invited_email?: string;
      invited_role?: UserRole;
      scope_type?: ScopeType;
      scope_id?: string | null;
      invited_by?: string | null;
      token_hash?: string;
      status?: InvitationStatus;
      expires_at?: string;
      accepted_at?: string | null;
      accepted_by?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  signup_requests: TableDefinition<
    {
      id: string;
      email: string;
      name: string;
      requested_role: UserRole;
      scope_type: ScopeType;
      scope_id: string | null;
      requested_locale: string | null;
      affiliation_text: string | null;
      region_text: string | null;
      generation_text: string | null;
      ministry_position: string | null;
      self_introduction: string | null;
      status: SignupRequestStatus;
      rejected_reason: string | null;
      reviewed_by: string | null;
      reviewed_at: string | null;
      created_profile_id: string | null;
      approval_claimed_at: string | null;
      approval_claimed_by: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      email: string;
      name: string;
      requested_role: UserRole;
      scope_type?: ScopeType;
      scope_id?: string | null;
      requested_locale?: string | null;
      affiliation_text?: string | null;
      region_text?: string | null;
      generation_text?: string | null;
      ministry_position?: string | null;
      self_introduction?: string | null;
      status?: SignupRequestStatus;
      rejected_reason?: string | null;
      reviewed_by?: string | null;
      reviewed_at?: string | null;
      created_profile_id?: string | null;
      approval_claimed_at?: string | null;
      approval_claimed_by?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      email?: string;
      name?: string;
      requested_role?: UserRole;
      scope_type?: ScopeType;
      scope_id?: string | null;
      requested_locale?: string | null;
      affiliation_text?: string | null;
      region_text?: string | null;
      generation_text?: string | null;
      ministry_position?: string | null;
      self_introduction?: string | null;
      status?: SignupRequestStatus;
      rejected_reason?: string | null;
      reviewed_by?: string | null;
      reviewed_at?: string | null;
      created_profile_id?: string | null;
      approval_claimed_at?: string | null;
      approval_claimed_by?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  user_roles: TableDefinition<
    {
      id: string;
      profile_id: string;
      role: UserRole;
      scope_type: ScopeType;
      scope_id: string | null;
      granted_by: string | null;
      granted_at: string;
      expires_at: string | null;
      status: UserRoleStatus;
      is_active: boolean;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      role: UserRole;
      scope_type: ScopeType;
      scope_id?: string | null;
      granted_by?: string | null;
      granted_at?: string;
      expires_at?: string | null;
      status?: UserRoleStatus;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      role?: UserRole;
      scope_type?: ScopeType;
      scope_id?: string | null;
      granted_by?: string | null;
      granted_at?: string;
      expires_at?: string | null;
      status?: UserRoleStatus;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  audit_logs: TableDefinition<
    {
      id: string;
      actor_id: string | null;
      action: AuditAction;
      table_name: string;
      record_id: string | null;
      old_values: Json | null;
      new_values: Json | null;
      reason: string | null;
      request_id: string | null;
      ip_address: string | null;
      user_agent: string | null;
      created_at: string;
    },
    {
      id?: string;
      actor_id?: string | null;
      action: AuditAction;
      table_name: string;
      record_id?: string | null;
      old_values?: Json | null;
      new_values?: Json | null;
      reason?: string | null;
      request_id?: string | null;
      ip_address?: string | null;
      user_agent?: string | null;
      created_at?: string;
    },
    {
      id?: string;
      actor_id?: string | null;
      action?: AuditAction;
      table_name?: string;
      record_id?: string | null;
      old_values?: Json | null;
      new_values?: Json | null;
      reason?: string | null;
      request_id?: string | null;
      ip_address?: string | null;
      user_agent?: string | null;
      created_at?: string;
    }
  >;
  care_prompts: TableDefinition<
    {
      id: string;
      profile_id: string;
      status: CarePromptStatus;
      prompt_text: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      status?: CarePromptStatus;
      prompt_text?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      status?: CarePromptStatus;
      prompt_text?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  notifications: TableDefinition<
    {
      id: string;
      profile_id: string;
      type: NotificationType;
      title: string | null;
      body: string | null;
      read_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      type: NotificationType;
      title?: string | null;
      body?: string | null;
      read_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      type?: NotificationType;
      title?: string | null;
      body?: string | null;
      read_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  sync_events: TableDefinition<
    {
      id: string;
      profile_id: string | null;
      entity_type: string;
      entity_id: string;
      sync_status: SyncStatus;
      payload: Json | null;
      last_error: string | null;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      profile_id?: string | null;
      entity_type: string;
      entity_id: string;
      sync_status: SyncStatus;
      payload?: Json | null;
      last_error?: string | null;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      profile_id?: string | null;
      entity_type?: string;
      entity_id?: string;
      sync_status?: SyncStatus;
      payload?: Json | null;
      last_error?: string | null;
      created_at?: string;
      updated_at?: string;
    }
  >;
  level_promotion_requests: TableDefinition<
    {
      id: string;
      profile_id: string;
      requested_by: string | null;
      approved_by: string | null;
      growth_level_id: string | null;
      status: PromotionRequestStatus;
      reason: string | null;
      reviewed_at: string | null;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      requested_by?: string | null;
      approved_by?: string | null;
      growth_level_id?: string | null;
      status?: PromotionRequestStatus;
      reason?: string | null;
      reviewed_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      requested_by?: string | null;
      approved_by?: string | null;
      growth_level_id?: string | null;
      status?: PromotionRequestStatus;
      reason?: string | null;
      reviewed_at?: string | null;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  supported_languages: TableDefinition<
    {
      code: string;
      english_name: string;
      native_name: string | null;
      is_active: boolean;
      created_at: string;
      updated_at: string;
    },
    {
      code: string;
      english_name: string;
      native_name?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    },
    {
      code?: string;
      english_name?: string;
      native_name?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    }
  >;
  translation_namespaces: TableDefinition<
    {
      id: string;
      name: string;
      description: string | null;
      is_active: boolean;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      name: string;
      description?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      name?: string;
      description?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    }
  >;
  translation_keys: TableDefinition<
    {
      id: string;
      namespace_id: string;
      key: string;
      description: string | null;
      is_active: boolean;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      namespace_id: string;
      key: string;
      description?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      namespace_id?: string;
      key?: string;
      description?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    }
  >;
  translation_values: TableDefinition<
    {
      id: string;
      translation_key_id: string;
      language_code: string;
      value: string;
      review_status: TranslationReviewStatus;
      is_machine_translated: boolean;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      translation_key_id: string;
      language_code: string;
      value: string;
      review_status?: TranslationReviewStatus;
      is_machine_translated?: boolean;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      translation_key_id?: string;
      language_code?: string;
      value?: string;
      review_status?: TranslationReviewStatus;
      is_machine_translated?: boolean;
      created_at?: string;
      updated_at?: string;
    }
  >;
  growth_levels: TableDefinition<
    {
      id: string;
      code: string;
      name: string;
      description: string | null;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      code: string;
      name: string;
      description?: string | null;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      code?: string;
      name?: string;
      description?: string | null;
      created_at?: string;
      updated_at?: string;
    }
  >;
  countries: TableDefinition<
    {
      id: string;
      name: string;
      code: string;
      is_active: boolean;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      name: string;
      code: string;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      name?: string;
      code?: string;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    }
  >;
  regions: TableDefinition<
    {
      id: string;
      country_id: string | null;
      name: string;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      country_id?: string | null;
      name: string;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      country_id?: string | null;
      name?: string;
      created_at?: string;
      updated_at?: string;
    }
  >;
  generation_options: TableDefinition<
    {
      id: string;
      generation_number: number;
      label: string;
      scope_type: string;
      scope_id: string | null;
      is_active: boolean;
      sort_order: number;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      generation_number: number;
      label: string;
      scope_type?: string;
      scope_id?: string | null;
      is_active?: boolean;
      sort_order?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      generation_number?: number;
      label?: string;
      scope_type?: string;
      scope_id?: string | null;
      is_active?: boolean;
      sort_order?: number;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  organizations: TableDefinition<
    {
      id: string;
      country_id: string;
      organization_type: OrganizationType;
      name: string;
      default_timezone: string | null;
      is_active: boolean;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      country_id: string;
      organization_type: OrganizationType;
      name: string;
      default_timezone?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      country_id?: string;
      organization_type?: OrganizationType;
      name?: string;
      default_timezone?: string | null;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  churches: TableDefinition<
    {
      id: string;
      organization_id: string | null;
      name: string;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      organization_id?: string | null;
      name: string;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      organization_id?: string | null;
      name?: string;
      created_at?: string;
      updated_at?: string;
    }
  >;
  groups: TableDefinition<
    {
      id: string;
      church_id: string | null;
      name: string;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      church_id?: string | null;
      name: string;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      church_id?: string | null;
      name?: string;
      created_at?: string;
      updated_at?: string;
    }
  >;
  cohorts: TableDefinition<
    {
      id: string;
      group_id: string | null;
      name: string;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      group_id?: string | null;
      name: string;
      created_at?: string;
      updated_at?: string;
    },
    {
      id?: string;
      group_id?: string | null;
      name?: string;
      created_at?: string;
      updated_at?: string;
    }
  >;
  coach_action_notes: TableDefinition<
    {
      id: string;
      organization_id: string | null;
      church_id: string | null;
      coach_id: string | null;
      target_user_id: string | null;
      target_type: string;
      target_name: string;
      team_id: string | null;
      team_name: string | null;
      region: string | null;
      action_type: string;
      priority: string;
      status: string;
      note: string;
      due_date: string | null;
      created_by: string;
      created_at: string;
      updated_at: string;
      completed_at: string | null;
      deleted_at: string | null;
    },
    {
      id?: string;
      organization_id?: string | null;
      church_id?: string | null;
      coach_id?: string | null;
      target_user_id?: string | null;
      target_type: string;
      target_name: string;
      team_id?: string | null;
      team_name?: string | null;
      region?: string | null;
      action_type: string;
      priority?: string;
      status?: string;
      note: string;
      due_date?: string | null;
      created_by: string;
      created_at?: string;
      updated_at?: string;
      completed_at?: string | null;
      deleted_at?: string | null;
    },
    {
      id?: string;
      organization_id?: string | null;
      church_id?: string | null;
      coach_id?: string | null;
      target_user_id?: string | null;
      target_type?: string;
      target_name?: string;
      team_id?: string | null;
      team_name?: string | null;
      region?: string | null;
      action_type?: string;
      priority?: string;
      status?: string;
      note?: string;
      due_date?: string | null;
      created_by?: string;
      created_at?: string;
      updated_at?: string;
      completed_at?: string | null;
      deleted_at?: string | null;
    }
  >;
  spiritual_entries: TableDefinition<
    {
      id: string;
      profile_id: string;
      entry_date: string;
      title: string | null;
      content: string;
      mood: string | null;
      visibility: string;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      entry_date: string;
      title?: string | null;
      content: string;
      mood?: string | null;
      visibility?: string;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      entry_date?: string;
      title?: string | null;
      content?: string;
      mood?: string | null;
      visibility?: string;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  prayer_requests: TableDefinition<
    {
      id: string;
      profile_id: string;
      request_text: string;
      answered_text: string | null;
      status: string;
      visibility: string;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      request_text: string;
      answered_text?: string | null;
      status?: string;
      visibility?: string;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      request_text?: string;
      answered_text?: string | null;
      status?: string;
      visibility?: string;
      created_at?: string;
      updated_at?: string;
      deleted_at?: string | null;
    }
  >;
  ai_companion_messages: TableDefinition<
    {
      id: string;
      profile_id: string;
      conversation_id: string;
      role: string;
      content: string;
      provider: string;
      model: string | null;
      input_tokens: number | null;
      output_tokens: number | null;
      user_local_date: string;
      created_at: string;
      deleted_at: string | null;
    },
    {
      id?: string;
      profile_id: string;
      conversation_id?: string;
      role: string;
      content: string;
      provider: string;
      model?: string | null;
      input_tokens?: number | null;
      output_tokens?: number | null;
      user_local_date: string;
      created_at?: string;
      deleted_at?: string | null;
    },
    {
      id?: string;
      profile_id?: string;
      conversation_id?: string;
      role?: string;
      content?: string;
      provider?: string;
      model?: string | null;
      input_tokens?: number | null;
      output_tokens?: number | null;
      user_local_date?: string;
      created_at?: string;
      deleted_at?: string | null;
    }
  >;
};

type PublicEnums = {
  profile_status_enum: ProfileStatus;
  goal_status_enum: GoalStatus;
  coaching_relationship_status_enum: CoachingRelationshipStatus;
  relationship_type_enum: RelationshipType;
  system_role_enum: UserRole;
  scope_type_enum: ScopeType;
  invitation_status_enum: InvitationStatus;
  weekly_log_status_enum: WeeklyLogStatus;
  notification_type_enum: NotificationType;
  care_prompt_status_enum: CarePromptStatus;
  sync_status_enum: SyncStatus;
  coach_feedback_status_enum: CoachFeedbackStatus;
  promotion_request_status_enum: PromotionRequestStatus;
  audit_action_enum: AuditAction;
  user_role_status_enum: UserRoleStatus;
  organization_type_enum: OrganizationType;
  translation_review_status_enum: TranslationReviewStatus;
  risk_level_enum: RiskLevel;
};

// -----------------------------------------------------------------------------
// Database 타입 (2026-12-14 전환)
//   - 기본은 운영 DB에서 생성한 타입(src/types/supabase.ts)을 쓴다.
//     테이블 목록·컬럼·관계(Relationships)·함수는 실제 DB를 그대로 따른다.
//   - DB는 역할·상태 같은 값을 text + CHECK로 저장해서 생성 타입에서는 string이 된다.
//     위의 TablesMap(수동 타입)이 더 좁은 타입(예: "coach" | "coachee")을 갖고 있으면
//     그 컬럼만 수동 타입으로 덮어쓴다. DB가 null을 허용하면 null은 그대로 남긴다.
//   - TablesMap에만 있고 DB에 없는 테이블·컬럼은 무시된다.
// -----------------------------------------------------------------------------
type GeneratedPublic = GeneratedDatabase["public"];
type GeneratedTables = GeneratedPublic["Tables"];

type NarrowColumn<Manual, Generated> = [Manual] extends [Generated]
  ? null extends Generated
    ? Manual | null
    : Manual
  : Generated;

type NarrowColumns<Generated, Manual> = {
  [K in keyof Generated]: K extends keyof Manual
    ? NarrowColumn<Manual[K], Generated[K]>
    : Generated[K];
};

type NarrowTable<
  Generated extends {
    Row: unknown;
    Insert: unknown;
    Update: unknown;
    Relationships: unknown;
  },
  Manual,
> = Manual extends { Row: infer ManualRow; Insert: infer ManualInsert; Update: infer ManualUpdate }
  ? {
      Row: NarrowColumns<Generated["Row"], ManualRow>;
      Insert: NarrowColumns<Generated["Insert"], ManualInsert>;
      Update: NarrowColumns<Generated["Update"], ManualUpdate>;
      Relationships: Generated["Relationships"];
    }
  : Generated;

type NarrowedTables = {
  [T in keyof GeneratedTables]: T extends keyof TablesMap
    ? NarrowTable<GeneratedTables[T], TablesMap[T]>
    : GeneratedTables[T];
};

export type Database = {
  __InternalSupabase: GeneratedDatabase["__InternalSupabase"];
  public: {
    Tables: NarrowedTables;
    Views: GeneratedPublic["Views"];
    // accept_invitation은 앱이 p_full_name에 null을 넘기므로(초대 수락 LOCK 흐름) 기존 수동 정의를 유지한다.
    Functions: Omit<GeneratedPublic["Functions"], "accept_invitation"> & {
      accept_invitation: {
        Args: {
          p_token: string;
          p_auth_user_id: string;
          p_email: string;
          p_full_name?: string | null;
          p_display_name?: string | null;
          // 0067: 국가·직분·세대를 수락 트랜잭션 안에서 저장한다.
          p_country_id?: string | null;
          p_ministry_position?: string | null;
          p_generation_number?: number | null;
        };
        Returns: Json;
      };
      // 0060: 코치메이커 범위 조회용 읽기 전용 함수(service_role 전용). 타입 재생성 전까지 수동 정의한다.
      get_scoped_active_relationships: {
        Args: { p_scopes: Json };
        Returns: {
          id: string;
          coach_profile_id: string;
          coachee_profile_id: string;
          relationship_type: string;
          status: string;
          scope_type: string;
          scope_id: string | null;
          started_at: string;
          created_at: string;
        }[];
      };
      get_moksilgi_plan_owner_ids: {
        Args: { p_profile_ids: string[] };
        Returns: { profile_id: string }[];
      };
      // 0077: 권한 범위(회원 목록 또는 전체)와 검색 조건으로 걸러 기획안을 돌려준다(인자는 요청 본문).
      // service_role 전용. 실제로는 moksilgi_plans 행 전체(SETOF)를 돌려준다. 호출부(selectMoksilgiPlans)가
      // 표 조회와 같은 타입으로 다루므로, 타입 계산이 무거워지지 않게 여기서는 핵심 열만 적는다.
      get_moksilgi_plans_in_scope: {
        Args: {
          p_profile_ids?: string[] | null;
          p_all_profiles?: boolean;
          p_search?: string | null;
          p_region_name?: string | null;
          p_generation_label?: string | null;
          p_team_name?: string | null;
          p_role_label?: string | null;
        };
        Returns: { id: string; profile_id: string }[];
      };
      get_genealogy_scoped_relationships: {
        Args: { p_scopes: Json; p_status: string };
        Returns: {
          id: string;
          coach_profile_id: string;
          coachee_profile_id: string;
          status: string;
          scope_type: string;
          scope_id: string | null;
          created_at: string;
          updated_at: string;
        }[];
      };
      get_admin_overview_metrics: {
        Args: {
          p_scopes: Json | null;
          p_week_start: string;
          p_week_end: string;
          p_year: number;
          p_month: number;
        };
        Returns: {
          active_relationships: number;
          active_coaches: number;
          active_coachees: number;
          submitted_weekly: number;
          submitted_daily: number;
          submitted_monthly: number;
        }[];
      };
      get_genealogy_assign_candidates: {
        Args: { p_scopes: Json };
        Returns: {
          id: string;
          email: string | null;
          full_name: string | null;
          display_name: string | null;
          primary_role: UserRole | null;
          ministry_position: string | null;
          status: ProfileStatus;
          country_id: string | null;
          region_id: string | null;
          organization_id: string | null;
          church_id: string | null;
          group_id: string | null;
          generation_number: number | null;
          candidate_roles: UserRole[];
        }[];
      };
      get_genealogy_relationship_profiles: {
        Args: { p_scopes: Json; p_status: string };
        Returns: {
          id: string;
          email: string | null;
          full_name: string | null;
          display_name: string | null;
          primary_role: UserRole | null;
          ministry_position: string | null;
          status: ProfileStatus;
          country_id: string | null;
          region_id: string | null;
          organization_id: string | null;
          church_id: string | null;
          group_id: string | null;
          generation_number: number | null;
          candidate_roles: UserRole[];
        }[];
      };
      change_individual_coach: {
        Args: {
          p_relationship_id: string;
          p_expected_coach_profile_id: string;
          p_new_coach_profile_id: string;
          p_generation_number?: number | null;
        };
        Returns: {
          ended_relationship_id: string;
          new_relationship_id: string;
          changed_at: string;
        }[];
      };
      save_coach_moksilgi_review: {
        Args: {
          p_plan_id: string;
          p_coach_profile_id: string;
          p_expected_version_number: number;
          p_review_status: string;
          p_feedback_content: string;
        };
        Returns: {
          review_id: string;
          version_id: string | null;
          plan_version_type: string;
        }[];
      };
      // 0074: 가입 승인 프로필·역할·신청 확정을 한 트랜잭션으로 (service_role 전용)
      finalize_signup_approval: {
        Args: {
          p_signup_request_id: string;
          p_claimed_at: string;
          p_admin_profile_id: string;
          p_profile_id: string;
          p_auth_user_id: string;
          p_scope_type: ScopeType;
          p_scope_id?: string | null;
          p_country_id?: string | null;
          p_region_id?: string | null;
          p_organization_id?: string | null;
          p_church_id?: string | null;
          p_group_id?: string | null;
        };
        Returns: {
          approval_outcome: "approved" | "already_approved";
          approved_profile_id: string;
        }[];
      };
      // 0073: AI 동반자 일일 횟수 선점·완료·해제 (service_role 전용)
      reserve_ai_companion_request: {
        Args: {
          p_profile_id: string;
          p_request_id: string;
          p_user_local_date: string;
          p_max_daily: number;
        };
        Returns: {
          outcome: "reserved" | "limit_reached" | "in_progress" | "completed";
          attempt_id: string | null;
          remaining_today: number;
          answer: string | null;
          answer_model: string | null;
          answer_provider: string | null;
        }[];
      };
      complete_ai_companion_request: {
        Args: {
          p_profile_id: string;
          p_request_id: string;
          p_attempt_id: string;
          p_user_message: string;
          p_assistant_message: string;
          p_provider: string;
          p_model: string | null;
          p_input_tokens: number | null;
          p_output_tokens: number | null;
        };
        Returns: string;
      };
      release_ai_companion_request: {
        Args: {
          p_profile_id: string;
          p_request_id: string;
          p_attempt_id: string;
        };
        Returns: boolean;
      };
      submit_my_moksilgi: {
        Args: {
          p_plan_id: string;
          p_profile_id: string;
        };
        Returns: {
          version_id: string;
          version_number: number;
        }[];
      };
      record_my_moksilgi_self_update: {
        Args: {
          p_plan_id: string;
          p_profile_id: string;
          p_change_reason: string;
        };
        Returns: {
          version_id: string;
          version_number: number;
        }[];
      };
      save_my_moksilgi_detail_goal: {
        Args: {
          p_plan_id: string;
          p_profile_id: string;
          p_area_id: string;
          p_detail_goal_id: string | null;
          p_action: string;
          p_values: Json;
        };
        Returns: {
          detail_goal_id: string;
          version_number: number;
        }[];
      };
      save_my_moksilgi_plan_info: {
        Args: {
          p_plan_id: string;
          p_profile_id: string;
          p_values: Json;
        };
        Returns: {
          plan_id: string;
          version_number: number;
        }[];
      };
      save_my_moksilgi_areas: {
        Args: {
          p_plan_id: string;
          p_profile_id: string;
          p_changes: Json;
          p_change_reason: string;
        };
        Returns: {
          changed_count: number;
          version_number: number;
        }[];
      };
      save_my_moksilgi_monthly_area_records: {
        Args: {
          p_plan_id: string;
          p_area_id: string;
          p_year: number;
          p_month: number;
          p_items: Json;
        };
        Returns: number;
      };
      recalculate_my_moksilgi_monthly_summary: {
        Args: { p_plan_id: string; p_year: number; p_month: number };
        Returns: undefined;
      };
      toggle_my_moksilgi_daily_check: {
        Args: {
          p_plan_id: string;
          p_detail_goal_id: string;
          p_year: number;
          p_month: number;
          p_day: number;
          p_checked: boolean;
        };
        Returns: undefined;
      };
    };
    Enums: GeneratedPublic["Enums"];
    CompositeTypes: GeneratedPublic["CompositeTypes"];
  };
};

type PublicTables = Database["public"]["Tables"];
type PublicEnumsMap = Database["public"]["Enums"];

export type Tables<T extends keyof PublicTables> = PublicTables[T]["Row"];
export type InsertDto<T extends keyof PublicTables> = PublicTables[T]["Insert"];
export type UpdateDto<T extends keyof PublicTables> = PublicTables[T]["Update"];
export type Enums<T extends keyof PublicEnumsMap> = PublicEnumsMap[T];

export type ProfileRow = Tables<"profiles">;
export type ProfileGenerationHistoryRow =
  Tables<"profile_generation_history">;
export type UserRoleRow = Tables<"user_roles">;
export type InvitationRow = Tables<"invitations">;
export type SignupRequestRow = Tables<"signup_requests">;
export type SignupRequestInsert = InsertDto<"signup_requests">;
export type WeeklyLogRow = Tables<"weekly_logs">;
export type DailyRecordRow = Tables<"daily_records">;
export type MonthlyReflectionRow = Tables<"monthly_reflections">;
export type AuditLogRow = Tables<"audit_logs">;
export type SupportedLanguageRow = Tables<"supported_languages">;
export type TranslationNamespaceRow = Tables<"translation_namespaces">;
export type TranslationKeyRow = Tables<"translation_keys">;
export type TranslationValueRow = Tables<"translation_values">;
export type GrowthLevelRow = Tables<"growth_levels">;
export type CountryRow = Tables<"countries">;
export type RegionRow = Tables<"regions">;
export type OrganizationRow = Tables<"organizations">;
export type ChurchRow = Tables<"churches">;
export type GroupRow = Tables<"groups">;
export type CohortRow = Tables<"cohorts">;

export type ProfileInsert = InsertDto<"profiles">;
export type ProfileUpdate = UpdateDto<"profiles">;
export type UserRoleInsert = InsertDto<"user_roles">;
export type AuditLogInsert = InsertDto<"audit_logs">;
export type InvitationInsert = InsertDto<"invitations">;
export type WeeklyLogInsert = InsertDto<"weekly_logs">;
export type WeeklyLogUpdate = UpdateDto<"weekly_logs">;
export type DailyRecordInsert = InsertDto<"daily_records">;
export type DailyRecordUpdate = UpdateDto<"daily_records">;
export type MonthlyReflectionInsert = InsertDto<"monthly_reflections">;
export type MonthlyReflectionUpdate = UpdateDto<"monthly_reflections">;
export type TranslationValueInsert = InsertDto<"translation_values">;
export type TranslationValueUpdate = UpdateDto<"translation_values">;
export type CoachActionNoteRow = Tables<"coach_action_notes">;
export type CoachActionNoteInsert = InsertDto<"coach_action_notes">;
export type CoachActionNoteUpdate = UpdateDto<"coach_action_notes">;
export type SpiritualEntryRow = Tables<"spiritual_entries">;
export type SpiritualEntryInsert = InsertDto<"spiritual_entries">;
export type SpiritualEntryUpdate = UpdateDto<"spiritual_entries">;
export type PrayerRequestRow = Tables<"prayer_requests">;
export type PrayerRequestInsert = InsertDto<"prayer_requests">;
export type PrayerRequestUpdate = UpdateDto<"prayer_requests">;
export type AiCompanionMessageRow = Tables<"ai_companion_messages">;
export type AiCompanionMessageInsert = InsertDto<"ai_companion_messages">;
