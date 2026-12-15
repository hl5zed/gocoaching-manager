import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { pickLatestActivePlanPerProfile } from "@/lib/coaching/moksilgi-year-summary";
import { buildMoksilgiExcelSummary } from "@/lib/coaching/moksilgi-excel-rates";
import { buildMoksilgiPeriodMonths } from "@/lib/coaching/moksilgi-period";
import { ensureCoachLevelAccess } from "@/lib/auth/coach-api-access";
import { fetchAllByIdChunks } from "@/lib/supabase/fetch-in-chunks";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { Tables } from "@/types/database";

type ServiceSupabaseClient = NonNullable<
  ReturnType<typeof createSupabaseServiceClient>["client"]
>;

type RelationshipRow = {
  id: string;
  coachee_profile_id: string;
};

type CoacheeProfileRow = {
  id: string;
  display_name: string | null;
  full_name: string | null;
  email: string | null;
};

type MoksilgiPlanRow = Pick<
  Tables<"moksilgi_plans">,
  | "id"
  | "profile_id"
  | "title"
  | "subtitle"
  | "period_start"
  | "period_end"
  | "author_name"
  | "region_name"
  | "team_name"
  | "regional_leader_name"
  | "coach_name"
  | "role_label"
  | "generation_label"
  | "mission_statement"
  | "vision_year"
  | "vision_statement"
  | "main_goal"
  | "status"
  | "version_type"
  | "created_at"
  | "updated_at"
>;

type GoalAreaRow = Pick<
  Tables<"moksilgi_goal_areas">,
  "id" | "plan_id" | "area_key" | "area_title" | "area_subtitle" | "sort_order"
>;

/** 화면 표시용 영역 이름(코치이가 직접 정한 이름 포함). 달성률 계산에는 쓰지 않는다. */
export type CoachMoksilgiAreaLabel = Pick<
  Tables<"moksilgi_goal_areas">,
  "area_key" | "area_title" | "area_subtitle" | "sort_order"
>;

type DetailGoalRow = Pick<
  Tables<"moksilgi_detail_goals">,
  "id" | "plan_id" | "area_id" | "measurement_type" | "annual_target"
>;

type MonthlyRecordRow = Pick<
  Tables<"moksilgi_monthly_records">,
  "plan_id" | "profile_id" | "detail_goal_id" | "month" | "actual_value"
>;

export type CoachMoksilgiItem = MoksilgiPlanRow & {
  coachee_display_name: string | null;
  coachee_full_name: string | null;
  coachee_email: string | null;
  summary_year: number;
  summary_count: number;
  spiritual_rate: number;
  intellectual_rate: number;
  physical_rate: number;
  social_rate: number;
  other_rate: number;
  total_rate: number;
  average_rate: number;
  total_achievement_rate: number;
  area_labels: CoachMoksilgiAreaLabel[];
};

export type GetCoachMoksilgiErrorCode =
  | "UNAUTHORIZED"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_QUERY_FAILED"
  | "ROLES_QUERY_FAILED"
  | "ACCESS_DENIED"
  | "RELATIONSHIPS_QUERY_FAILED"
  | "MOKSILGI_QUERY_FAILED"
  | "COACHEE_PROFILES_QUERY_FAILED";

export type GetCoachMoksilgiResult =
  | { data: CoachMoksilgiItem[]; error: null }
  | {
      data: null;
      error: { code: GetCoachMoksilgiErrorCode; message: string };
    };

function getServiceClientResult():
  | { ok: true; serviceClient: ServiceSupabaseClient }
  | {
      ok: false;
      error: {
        code: "RELATIONSHIPS_QUERY_FAILED";
        message: string;
      };
    } {
  const { client, error } = createSupabaseServiceClient();

  if (!client) {
    console.error("[COACH_MOKSILGI_SERVICE_CLIENT_UNAVAILABLE]", error);
    return {
      ok: false,
      error: {
        code: "RELATIONSHIPS_QUERY_FAILED",
        message: "코칭 관계를 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  return { ok: true, serviceClient: client };
}

function validateYear(year: number) {
  return Number.isInteger(year) && year >= 2000 && year <= 2100;
}

function groupRowsByPlanId<T extends { plan_id: string }>(rows: T[]) {
  const grouped = new Map<string, T[]>();

  for (const row of rows) {
    const current = grouped.get(row.plan_id) ?? [];
    current.push(row);
    grouped.set(row.plan_id, current);
  }

  return grouped;
}

export async function getCoachMoksilgi(year: number): Promise<GetCoachMoksilgiResult> {
  const selectedYear = validateYear(year) ? year : new Date().getFullYear();
  const session = await getSession();

  if (!session.user) {
    return {
      data: null,
      error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." },
    };
  }

  const supabase = await createSupabaseServerClient();
  const verifiedProfileId = await getVerifiedProfileId();

  const profileQuery = supabase
    .from("profiles")
    .select("id")
    .is("deleted_at", null)
    .neq("status", "anonymized");

  const { data: profile, error: profileError } = verifiedProfileId
    ? await profileQuery.eq("id", verifiedProfileId).maybeSingle()
    : await profileQuery.eq("auth_user_id", session.user.id).maybeSingle();

  if (profileError) {
    return {
      data: null,
      error: {
        code: "PROFILE_QUERY_FAILED",
        message: "프로필을 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  if (!profile) {
    return {
      data: null,
      error: {
        code: "PROFILE_NOT_FOUND",
        message: "아직 프로필이 생성되지 않았습니다.",
      },
    };
  }

  const profileId = (profile as { id: string }).id;
  const coachAccess = await ensureCoachLevelAccess(supabase, profileId);

  if (!coachAccess.ok) {
    return {
      data: null,
      error: {
        code: coachAccess.code,
        message: coachAccess.message,
      },
    };
  }

  const serviceClientResult = getServiceClientResult();

  if (!serviceClientResult.ok) {
    return { data: null, error: serviceClientResult.error };
  }

  const { serviceClient } = serviceClientResult;
  const { data: relationships, error: relationshipsError } = await serviceClient
    .from("coaching_relationships")
    .select("id, coachee_profile_id")
    .eq("coach_profile_id", profileId)
    .eq("status", "active")
    .is("deleted_at", null);

  if (relationshipsError) {
    return {
      data: null,
      error: {
        code: "RELATIONSHIPS_QUERY_FAILED",
        message: "코칭 관계를 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  const relationshipRows = (relationships ?? []) as RelationshipRow[];

  if (relationshipRows.length === 0) {
    return { data: [], error: null };
  }

  const coacheeIds = [
    ...new Set(relationshipRows.map((relationship) => relationship.coachee_profile_id)),
  ];
  const [plansResult, coacheesResult] = await Promise.all([
    serviceClient
      .from("moksilgi_plans")
      .select(
        "id, profile_id, title, subtitle, period_start, period_end, author_name, region_name, team_name, regional_leader_name, coach_name, role_label, generation_label, mission_statement, vision_year, vision_statement, main_goal, status, version_type, created_at, updated_at",
      )
      .in("profile_id", coacheeIds)
      .eq("status", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }),
    serviceClient
      .from("profiles")
      .select("id, display_name, full_name, email")
      .in("id", coacheeIds)
      .is("deleted_at", null),
  ]);

  if (plansResult.error) {
    return {
      data: null,
      error: {
        code: "MOKSILGI_QUERY_FAILED",
        message: "코치이 목실기를 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  if (coacheesResult.error) {
    return {
      data: null,
      error: {
        code: "COACHEE_PROFILES_QUERY_FAILED",
        message: "코치이 정보를 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  const allPlans = (plansResult.data ?? []) as MoksilgiPlanRow[];

  if (allPlans.length === 0) {
    return { data: [], error: null };
  }

  const assignedCoacheeIds = new Set(coacheeIds);
  const plans = pickLatestActivePlanPerProfile(
    allPlans.filter((plan) => assignedCoacheeIds.has(plan.profile_id)),
  );

  if (plans.length === 0) {
    return { data: [], error: null };
  }

  const planIds = plans.map((plan) => plan.id);
  // 달성률은 상세 화면(/coach/moksilgi/[planId])의 "총 달성률"과 같은 엑셀 방식으로,
  // 저장된 월별 요약 대신 실제 월 실적에서 계산한다.
  const [recordsResult, areasResult, detailGoalsResult] = await Promise.all([
    fetchAllByIdChunks<MonthlyRecordRow>(planIds, (chunk, from, to) =>
      serviceClient
        .from("moksilgi_monthly_records")
        .select("plan_id, profile_id, detail_goal_id, month, actual_value")
        .in("plan_id", chunk)
        .eq("year", selectedYear)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    serviceClient
      .from("moksilgi_goal_areas")
      .select("id, plan_id, area_key, area_title, area_subtitle, sort_order")
      .in("plan_id", planIds)
      .is("deleted_at", null),
    fetchAllByIdChunks<DetailGoalRow>(planIds, (chunk, from, to) =>
      serviceClient
        .from("moksilgi_detail_goals")
        .select("id, plan_id, area_id, measurement_type, annual_target")
        .in("plan_id", chunk)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    ),
  ]);

  if (recordsResult.error || areasResult.error || detailGoalsResult.error) {
    return {
      data: null,
      error: {
        code: "MOKSILGI_QUERY_FAILED",
        message: "코치이 목실기 요약을 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  const coacheeMap = new Map(
    ((coacheesResult.data ?? []) as CoacheeProfileRow[]).map((coachee) => [
      coachee.id,
      coachee,
    ]),
  );
  const recordsByPlanId = groupRowsByPlanId(recordsResult.data);
  const areasByPlanId = groupRowsByPlanId((areasResult.data ?? []) as GoalAreaRow[]);
  const detailGoalsByPlanId = groupRowsByPlanId(detailGoalsResult.data);
  const yearMonths = buildMoksilgiPeriodMonths(`${selectedYear}-01-01`, `${selectedYear}-12-31`);

  return {
    data: plans.map((plan) => {
      const coachee = coacheeMap.get(plan.profile_id);
      const planAreas = areasByPlanId.get(plan.id) ?? [];
      // 기획안 소유자 본인의 기록만 계산한다(상세 화면과 같은 기준).
      const planRecords = (recordsByPlanId.get(plan.id) ?? []).filter(
        (record) => record.profile_id === plan.profile_id,
      );
      const excel = buildMoksilgiExcelSummary({
        periodMonths: yearMonths,
        areas: planAreas,
        goals: detailGoalsByPlanId.get(plan.id) ?? [],
        records: planRecords.map((record) => ({
          detail_goal_id: record.detail_goal_id,
          year: selectedYear,
          month: record.month,
          actual_value: record.actual_value,
        })),
      });
      const cumulativeAreas = excel.cumulative.areaRates;

      return {
        ...plan,
        coachee_display_name: coachee?.display_name ?? null,
        coachee_full_name: coachee?.full_name ?? null,
        coachee_email: coachee?.email ?? null,
        summary_year: selectedYear,
        summary_count: excel.rows.filter((row) => row.hasRecords).length,
        spiritual_rate: cumulativeAreas.spiritual,
        intellectual_rate: cumulativeAreas.intellectual,
        physical_rate: cumulativeAreas.physical,
        social_rate: cumulativeAreas.social,
        other_rate: 0,
        total_rate: excel.cumulative.totalRate,
        average_rate: excel.cumulative.averageRate,
        total_achievement_rate: excel.totalAchievementRate,
        area_labels: planAreas.map((area) => ({
          area_key: area.area_key,
          area_title: area.area_title,
          area_subtitle: area.area_subtitle,
          sort_order: area.sort_order,
        })),
      };
    }),
    error: null,
  };
}
