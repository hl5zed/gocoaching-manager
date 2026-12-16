import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { buildMoksilgiExcelSummary } from "@/lib/coaching/moksilgi-excel-rates";
import { buildMoksilgiPeriodMonths } from "@/lib/coaching/moksilgi-period";
import { getMoksilgiContext, type ServiceClient } from "./context";
import type {
  InsertDto,
  Json,
  MoksilgiAreaKey,
  MoksilgiMeasurementType,
  Tables,
  UpdateDto,
} from "@/types/database";

type ErrorCode =
  | "UNAUTHORIZED"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_QUERY_FAILED"
  | "MOKSILGI_QUERY_FAILED"
  | "VALIDATION_FAILED"
  | "SAVE_FAILED"
  | "NOT_FOUND";
type SafeError = { code: ErrorCode; message: string };

type PostgrestErrorLike = { code?: string; message?: string; details?: string };
type IdRow = { id: string };
type PlanRow = Pick<
  Tables<"moksilgi_plans">,
  "id" | "profile_id" | "title" | "period_start" | "period_end" | "author_name"
>;

export type MoksilgiMonthlyRecord = Pick<
  Tables<"moksilgi_monthly_records">,
  | "id"
  | "plan_id"
  | "area_id"
  | "detail_goal_id"
  | "profile_id"
  | "year"
  | "month"
  | "target_value"
  | "actual_value"
  | "achievement_rate"
  | "daily_checks_json"
  | "weekly_counts_json"
  | "comment"
  | "created_at"
  | "updated_at"
>;

export type MoksilgiMonthlySummary = Pick<
  Tables<"moksilgi_monthly_summaries">,
  | "id"
  | "plan_id"
  | "profile_id"
  | "year"
  | "month"
  | "spiritual_rate"
  | "intellectual_rate"
  | "physical_rate"
  | "social_rate"
  | "other_rate"
  | "total_rate"
  | "average_rate"
  | "created_at"
  | "updated_at"
>;

export type MoksilgiMonthlyArea = Pick<
  Tables<"moksilgi_goal_areas">,
  "id" | "plan_id" | "area_key" | "area_title" | "area_subtitle" | "sort_order"
>;

export type MoksilgiMonthlyDetailGoal = Pick<
  Tables<"moksilgi_detail_goals">,
  | "id"
  | "plan_id"
  | "area_id"
  | "title"
  | "description"
  | "annual_target"
  | "monthly_target"
  | "unit"
  | "measurement_type"
  | "strategies_json"
  | "sort_order"
>;

export type GetMyMoksilgiMonthlyResult =
  | {
      ok: true;
      data: {
        plan: PlanRow | null;
        areas: MoksilgiMonthlyArea[];
        detailGoals: MoksilgiMonthlyDetailGoal[];
        records: MoksilgiMonthlyRecord[];
        summary: MoksilgiMonthlySummary | null;
        yearlySummaries: MoksilgiMonthlySummary[];
        year: number;
        month: number;
      };
    }
  | { ok: false; error: SafeError };

export type SaveMyMoksilgiMonthlyRecordResult =
  | { ok: true }
  | { ok: false; error: SafeError };

const AREA_KEYS: MoksilgiAreaKey[] = [
  "spiritual",
  "intellectual",
  "physical",
  "social",
  "other",
];

// "기타"(other) 영역은 기록·집계 대상에서 제외한다. DB 값은 그대로 유지한다.
const HIDDEN_AREA_KEY: MoksilgiAreaKey = "other";

const RECORD_SELECT =
  "id, plan_id, area_id, detail_goal_id, profile_id, year, month, target_value, actual_value, achievement_rate, daily_checks_json, weekly_counts_json, comment, created_at, updated_at";
const SUMMARY_SELECT =
  "id, plan_id, profile_id, year, month, spiritual_rate, intellectual_rate, physical_rate, social_rate, other_rate, total_rate, average_rate, created_at, updated_at";

function recordTable(client: ServiceClient) {
  return client.from("moksilgi_monthly_records");
}

function summaryTable(client: ServiceClient) {
  return client.from("moksilgi_monthly_summaries");
}

function detailGoalTable(client: ServiceClient) {
  return client.from("moksilgi_detail_goals");
}

function safeInt(value: unknown, fallback: number) {
  if (typeof value !== "string" && typeof value !== "number") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

function validateYearMonth(year: number, month: number): SafeError | null {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { code: "VALIDATION_FAILED", message: "연도가 올바르지 않습니다." };
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { code: "VALIDATION_FAILED", message: "월이 올바르지 않습니다." };
  }
  return null;
}

function numberOrNull(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function textOrNull(value: unknown, maxLength: number) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, maxLength);
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function sanitizeDailyChecks(formData: FormData, year: number, month: number) {
  const checks: Record<string, boolean> = {};
  for (let day = 1; day <= daysInMonth(year, month); day += 1) {
    checks[String(day)] = formData.get(`day_${day}`) === "on";
  }
  return checks;
}

function sanitizeWeeklyCounts(formData: FormData) {
  const counts: Record<string, number> = {};
  for (let week = 1; week <= 5; week += 1) {
    const value = numberOrNull(formData.get(`week${week}`));
    counts[`week${week}`] = value ?? 0;
  }
  return counts;
}

function sumObjectNumbers(values: Record<string, number>) {
  return Object.values(values).reduce((sum, value) => sum + value, 0);
}

function countTrue(values: Record<string, boolean>) {
  return Object.values(values).filter(Boolean).length;
}

function calculateAchievementRate(actual: number | null, target: number | null) {
  if (!target || target <= 0 || actual === null) return 0;
  return Math.max(0, (actual / target) * 100);
}

function capForSummary(value: number) {
  return Math.max(0, value);
}

type MonthlyPerfStage =
  | "monthly.context"
  | "monthly.plan"
  | "monthly.page_data"
  | "monthly.save.round1"
  | "monthly.save.upsert"
  | "monthly.save.summary";

function markMonthlyPerf(stage: MonthlyPerfStage, durationMs: number) {
  if (process.env.NODE_ENV !== "development") {
    return;
  }

  console.info(
    `[API_PERFORMANCE] ${JSON.stringify({
      route: "/my-coaching/moksilgi/monthly",
      stage,
      durationMs: Math.round(durationMs),
    })}`,
  );
}

async function getOwnedPlan(client: ServiceClient, profileId: string) {
  return client
    .from("moksilgi_plans")
    .select("id, profile_id, title, period_start, period_end, author_name")
    .eq("profile_id", profileId)
    .eq("status", "active")
    .is("deleted_at", null)
    // Duplicate active plans are data anomalies; keep the normal case unchanged
    // while making anomaly reads deterministic and newest-created first.
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
}

async function getPlanData(client: ServiceClient, planId: string) {
  const [areasResult, detailsResult] = await Promise.all([
    client
      .from("moksilgi_goal_areas")
      .select("id, plan_id, area_key, area_title, area_subtitle, sort_order")
      .eq("plan_id", planId)
      .neq("area_key", HIDDEN_AREA_KEY)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
    client
      .from("moksilgi_detail_goals")
      .select("id, plan_id, area_id, title, description, annual_target, monthly_target, unit, measurement_type, strategies_json, sort_order")
      .eq("plan_id", planId)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
  ]);
  return { areasResult, detailsResult };
}

type SummaryStructureArea = Pick<MoksilgiMonthlyArea, "id" | "area_key">;
type SummaryStructureDetail = Pick<MoksilgiMonthlyDetailGoal, "id" | "area_id">;

/** summary 재계산용 최소 컬럼만 조회 (저장 시 full getPlanData 대체) */
async function getSummaryStructure(client: ServiceClient, planId: string) {
  const [areasResult, detailsResult] = await Promise.all([
    client
      .from("moksilgi_goal_areas")
      .select("id, area_key")
      .eq("plan_id", planId)
      .neq("area_key", HIDDEN_AREA_KEY)
      .is("deleted_at", null),
    client
      .from("moksilgi_detail_goals")
      .select("id, area_id")
      .eq("plan_id", planId)
      .is("deleted_at", null),
  ]);
  return { areasResult, detailsResult };
}

export async function getMyMoksilgiMonthly(
  year: number,
  month: number,
  options?: {
    profileId?: string;
    serviceClient?: ServiceClient;
    /**
     * 호출부에서 미리 조회한 moksilgi plan — 제공 시 plan DB 조회를 생략합니다.
     * undefined(미전달) vs null(조회했으나 없음)을 구별합니다.
     */
    preloadedPlan?: {
      id: string;
      profile_id: string;
      title: string | null;
      period_start: string | null;
      period_end: string | null;
      author_name: string | null;
    } | null;
  },
): Promise<GetMyMoksilgiMonthlyResult> {
  const validation = validateYearMonth(year, month);
  if (validation) return { ok: false, error: validation };

  const contextStartedAt = performance.now();
  const context = await getMoksilgiContext(
    options?.profileId || options?.serviceClient
      ? {
          profileId: options.profileId,
          serviceClient: options.serviceClient,
        }
      : undefined,
  );
  markMonthlyPerf("monthly.context", performance.now() - contextStartedAt);
  if (!context.ok) return { ok: false, error: context.error };

  const planStartedAt = performance.now();
  let ownedPlan: PlanRow | null;

  if (options?.preloadedPlan !== undefined) {
    // 페이지에서 병렬로 미리 조회한 plan을 재사용 — DB 왕복 생략
    ownedPlan = options.preloadedPlan as PlanRow | null;
    markMonthlyPerf("monthly.plan", performance.now() - planStartedAt);
  } else {
    const { data: plan, error: planError } = await getOwnedPlan(
      context.serviceClient,
      context.profileId,
    );
    markMonthlyPerf("monthly.plan", performance.now() - planStartedAt);
    if (planError) {
      return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "목실기 정보를 불러올 수 없습니다." } };
    }
    ownedPlan = plan as PlanRow | null;
  }

  if (!ownedPlan) {
    return {
      ok: true,
      data: {
        plan: null,
        areas: [],
        detailGoals: [],
        records: [],
        summary: null,
        yearlySummaries: [],
        year,
        month,
      },
    };
  }

  const pageDataStartedAt = performance.now();
  const [
    { areasResult, detailsResult },
    recordsResult,
    yearlySummariesResult,
    yearlyRecordsResult,
  ] = await Promise.all([
    getPlanData(context.serviceClient, ownedPlan.id),
    context.serviceClient
      .from("moksilgi_monthly_records")
      .select(RECORD_SELECT)
      .eq("plan_id", ownedPlan.id)
      .eq("profile_id", context.profileId)
      .eq("year", year)
      .eq("month", month)
      .is("deleted_at", null),
    context.serviceClient
      .from("moksilgi_monthly_summaries")
      .select(SUMMARY_SELECT)
      .eq("plan_id", ownedPlan.id)
      .eq("profile_id", context.profileId)
      .eq("year", year)
      .is("deleted_at", null)
      .order("month", { ascending: true }),
    context.serviceClient
      .from("moksilgi_monthly_records")
      .select("detail_goal_id, month, achievement_rate, actual_value")
      .eq("plan_id", ownedPlan.id)
      .eq("profile_id", context.profileId)
      .eq("year", year)
      .is("deleted_at", null),
  ]);
  markMonthlyPerf("monthly.page_data", performance.now() - pageDataStartedAt);

  if (areasResult.error || detailsResult.error) {
    return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "목실기 목표를 불러올 수 없습니다." } };
  }

  if (recordsResult.error || yearlySummariesResult.error || yearlyRecordsResult.error) {
    return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "월별 기록을 불러올 수 없습니다." } };
  }

  const areas = (areasResult.data ?? []) as MoksilgiMonthlyArea[];
  const visibleAreaIds = new Set(areas.map((area) => area.id));
  const detailGoals = ((detailsResult.data ?? []) as MoksilgiMonthlyDetailGoal[]).filter(
    (goal) => visibleAreaIds.has(goal.area_id),
  );
  const yearlyRecords = (yearlyRecordsResult.data ?? []) as Array<{
    detail_goal_id: string;
    month: number;
    achievement_rate: number | null;
    actual_value: number | null;
  }>;

  // 엑셀 목실기 성취표 방식(연간 기준): 그 달 실적 ÷ 목표량 → 영역 평균
  // → total_rate = "1~4 종합"(영역 합), average_rate = "평균"(종합 ÷ 목표가 있는 영역 수).
  // 누적 합산은 화면의 "누적" 행에서 월별 값을 다시 더해 계산한다.
  const excelSummary = buildMoksilgiExcelSummary({
    periodMonths: buildMoksilgiPeriodMonths(`${year}-01-01`, `${year}-12-31`),
    areas: areas.map((area) => ({ id: area.id, area_key: area.area_key })),
    goals: detailGoals.map((goal) => ({
      id: goal.id,
      area_id: goal.area_id,
      measurement_type: goal.measurement_type,
      annual_target: goal.annual_target,
    })),
    records: yearlyRecords.map((record) => ({
      detail_goal_id: record.detail_goal_id,
      year,
      month: record.month,
      actual_value: record.actual_value,
    })),
  });
  const yearlySummaries: MoksilgiMonthlySummary[] = excelSummary.rows
    .filter((row) => row.hasRecords)
    .map((row) => ({
      id: `computed-${row.month}`,
      plan_id: ownedPlan.id,
      profile_id: context.profileId,
      year,
      month: row.month,
      spiritual_rate: row.areaRates.spiritual,
      intellectual_rate: row.areaRates.intellectual,
      physical_rate: row.areaRates.physical,
      social_rate: row.areaRates.social,
      other_rate: 0,
      total_rate: row.totalRate,
      average_rate: row.averageRate,
      created_at: "",
      updated_at: "",
    }));

  return {
    ok: true,
    data: {
      plan: ownedPlan,
      areas,
      detailGoals,
      records: (recordsResult.data ?? []) as MoksilgiMonthlyRecord[],
      summary: yearlySummaries.find((summary) => summary.month === month) ?? null,
      yearlySummaries,
      year,
      month,
    },
  };
}

/**
 * 이미 가져온 context/areas/details를 재사용해서 summary를 업서트합니다.
 * saveMyMoksilgiMonthlyRecord에서 context를 다시 조회하지 않도록 분리된 내부 헬퍼입니다.
 */
async function recalculateSummaryWithContext(
  context: { ok: true; profileId: string; serviceClient: ServiceClient },
  planId: string,
  areas: SummaryStructureArea[],
  details: SummaryStructureDetail[],
  year: number,
  month: number,
): Promise<SaveMyMoksilgiMonthlyRecordResult> {
  const summaryStartedAt = performance.now();
  const [recordsResult, summaryCheckResult] = await Promise.all([
    context.serviceClient
      .from("moksilgi_monthly_records")
      .select("detail_goal_id, achievement_rate")
      .eq("plan_id", planId)
      .eq("profile_id", context.profileId)
      .eq("year", year)
      .eq("month", month)
      .is("deleted_at", null),
    context.serviceClient
      .from("moksilgi_monthly_summaries")
      .select("id")
      .eq("plan_id", planId)
      .eq("profile_id", context.profileId)
      .eq("year", year)
      .eq("month", month)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);
  const { data: records, error: recordsError } = recordsResult;
  const { data: existing, error: existingError } = summaryCheckResult;
  if (recordsError) {
    return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "월별 기록을 불러올 수 없습니다." } };
  }
  // summaryCheckResult 조회 실패 시 INSERT를 시도하면 unique constraint 위반이 발생할 수 있으므로 중단.
  if (existingError) {
    markMonthlyPerf("monthly.save.summary", performance.now() - summaryStartedAt);
    return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "월별 요약 상태를 확인할 수 없습니다." } };
  }

  const recordMap = new Map(
    ((records ?? []) as Array<{ detail_goal_id: string; achievement_rate: number }>).map((record) => [
      record.detail_goal_id,
      capForSummary(record.achievement_rate),
    ]),
  );
  const areaRates = new Map<MoksilgiAreaKey, number>();
  const activeAreaRates: number[] = [];
  for (const area of areas) {
    const areaDetails = details.filter((detail) => detail.area_id === area.id);
    if (areaDetails.length === 0) {
      areaRates.set(area.area_key, 0);
      continue;
    }
    const rate =
      areaDetails.reduce((sum, detail) => sum + (recordMap.get(detail.id) ?? 0), 0) /
      areaDetails.length;
    areaRates.set(area.area_key, rate);
    activeAreaRates.push(rate);
  }

  const values = {
    spiritual_rate: areaRates.get("spiritual") ?? 0,
    intellectual_rate: areaRates.get("intellectual") ?? 0,
    physical_rate: areaRates.get("physical") ?? 0,
    social_rate: areaRates.get("social") ?? 0,
    other_rate: areaRates.get("other") ?? 0,
  };
  const totalRate = AREA_KEYS.reduce((sum, key) => sum + (areaRates.get(key) ?? 0), 0);
  const averageRate =
    activeAreaRates.length > 0
      ? activeAreaRates.reduce((sum, value) => sum + value, 0) / activeAreaRates.length
      : 0;
  const now = new Date().toISOString();
  const existingSummary = existing as IdRow | null;

  if (existingSummary) {
    // UPDATE 후 row를 select해서 실제로 반영됐는지 확인.
    // Supabase .update().eq() 는 RLS에 의해 0 rows 업데이트돼도 error=null을 반환할 수 있으므로
    // .select("id").maybeSingle()로 명시적으로 검증한다.
    const { data: updated, error } = await summaryTable(context.serviceClient)
      .update({ ...values, total_rate: totalRate, average_rate: averageRate, updated_at: now })
      .eq("id", existingSummary.id)
      .select("id")
      .maybeSingle();
    markMonthlyPerf("monthly.save.summary", performance.now() - summaryStartedAt);
    if (error || !updated) {
      return { ok: false, error: { code: "SAVE_FAILED", message: "월별 요약을 저장할 수 없습니다." } };
    }
    return { ok: true };
  }

  const { error } = await summaryTable(context.serviceClient).insert({
    plan_id: planId,
    profile_id: context.profileId,
    year,
    month,
    ...values,
    total_rate: totalRate,
    average_rate: averageRate,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  });
  markMonthlyPerf("monthly.save.summary", performance.now() - summaryStartedAt);
  return error ? { ok: false, error: { code: "SAVE_FAILED", message: "월별 요약을 저장할 수 없습니다." } } : { ok: true };
}

export async function recalculateMyMoksilgiMonthlySummary(
  planId: string,
  year: number,
  month: number,
): Promise<SaveMyMoksilgiMonthlyRecordResult> {
  const context = await getMoksilgiContext();
  if (!context.ok) return { ok: false, error: context.error };

  const { data: plan } = await getOwnedPlan(context.serviceClient, context.profileId);
  const ownedPlan = plan as PlanRow | null;
  if (!ownedPlan || ownedPlan.id !== planId) {
    return { ok: false, error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." } };
  }

  const { areasResult, detailsResult } = await getPlanData(context.serviceClient, planId);
  if (areasResult.error || detailsResult.error) {
    return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "목실기 목표를 불러올 수 없습니다." } };
  }

  const areas = (areasResult.data ?? []) as MoksilgiMonthlyArea[];
  const details = (detailsResult.data ?? []) as MoksilgiMonthlyDetailGoal[];

  return recalculateSummaryWithContext(
    context,
    planId,
    areas.map((area) => ({ id: area.id, area_key: area.area_key })),
    details.map((detail) => ({ id: detail.id, area_id: detail.area_id })),
    year,
    month,
  );
}

// 세부 목표 저장 시 필요한 최소 필드 타입
type SaveDetailGoal = Pick<
  MoksilgiMonthlyDetailGoal,
  "id" | "plan_id" | "area_id" | "measurement_type" | "monthly_target" | "unit"
>;

/**
 * 세부 목표 하나의 입력값으로 저장할 월별 기록 값(목표량·실적·성취율·체크·코멘트)을 계산한다.
 * 목표 하나 저장과 영역 저장이 같은 규칙을 쓰도록 한곳에 둔다.
 */
function buildMonthlyRecordValues(
  detail: SaveDetailGoal,
  formData: FormData,
  year: number,
  month: number,
) {
  const targetValue = numberOrNull(formData.get("target_value")) ?? detail.monthly_target;
  let actualValue = numberOrNull(formData.get("actual_value"));
  let dailyChecks: Record<string, boolean> = {};
  let weeklyCounts: Record<string, number> = {};

  if (detail.measurement_type === "daily_check") {
    dailyChecks = sanitizeDailyChecks(formData, year, month);
    actualValue = countTrue(dailyChecks);
  }
  if (detail.measurement_type === "weekly_count") {
    weeklyCounts = sanitizeWeeklyCounts(formData);
    actualValue = sumObjectNumbers(weeklyCounts);
  }

  const fallbackTarget =
    detail.measurement_type === "daily_check" && !targetValue
      ? daysInMonth(year, month)
      : targetValue;
  const achievementRate =
    detail.measurement_type === "monthly_comment" && (!actualValue || !fallbackTarget)
      ? 0
      : calculateAchievementRate(actualValue, fallbackTarget);

  return {
    target_value: fallbackTarget,
    actual_value: actualValue,
    achievement_rate: achievementRate,
    daily_checks_json: dailyChecks as unknown as NonNullable<Json>,
    weekly_counts_json: weeklyCounts as unknown as NonNullable<Json>,
    comment: textOrNull(formData.get("comment"), 2000),
  };
}

/**
 * 화면을 연 시점의 체크 날짜(daily_checks_base)와 비교해 사용자가 바꾼 날짜만 돌려준다.
 * DB 함수는 이 날짜만 최신 기록에 덮어써서, 그 사이 홈에서 체크한 날짜를 지우지 않는다.
 * 기준값이 없으면(예전 화면에서 보낸 요청) null을 돌려주고 전체를 그대로 저장한다.
 */
function changedDailyChecks(
  formData: FormData,
  year: number,
  month: number,
): Record<string, boolean> | null {
  const baseValue = formData.get("daily_checks_base");
  if (typeof baseValue !== "string") return null;
  const baseDays = new Set(
    baseValue
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  );
  const current = sanitizeDailyChecks(formData, year, month);
  const changes: Record<string, boolean> = {};
  for (const [day, checked] of Object.entries(current)) {
    if (checked !== baseDays.has(day)) {
      changes[day] = checked;
    }
  }
  return changes;
}

export type SaveMyMoksilgiMonthlyAreaRecordsInput = {
  year: number;
  month: number;
  areaId: string;
  /** 세부 목표별 입력값(이름 앞부분을 뗀 목표 하나 저장과 같은 필드 이름) */
  goals: Array<{ detailGoalId: string; formData: FormData }>;
};

/**
 * 한 영역의 세부 목표 기록을 한 번에 저장한다.
 * 로그인·기획안·세부 목표 확인은 한 번만 하고, 기록 저장·년 목표량 수정·월별 요약 계산은
 * DB 함수 save_my_moksilgi_monthly_area_records(0062) 하나의 트랜잭션으로 처리한다.
 * 하나라도 실패하면 아무것도 저장되지 않는다.
 */
export async function saveMyMoksilgiMonthlyAreaRecords(
  input: SaveMyMoksilgiMonthlyAreaRecordsInput,
): Promise<SaveMyMoksilgiMonthlyRecordResult> {
  const { year, month } = input;
  const validation = validateYearMonth(year, month);
  if (validation) return { ok: false, error: validation };

  const areaId = input.areaId.trim();
  const goalIds = [...new Set(input.goals.map((goal) => goal.detailGoalId))];
  if (areaId.length === 0 || goalIds.length === 0 || goalIds.length !== input.goals.length) {
    return { ok: false, error: { code: "VALIDATION_FAILED", message: "저장할 세부 목표가 올바르지 않습니다." } };
  }

  const verifiedProfileId = await getVerifiedProfileId();
  const context = await getMoksilgiContext(
    verifiedProfileId ? { profileId: verifiedProfileId } : undefined,
  );
  if (!context.ok) return { ok: false, error: context.error };

  const [planResult, detailsResult] = await Promise.all([
    getOwnedPlan(context.serviceClient, context.profileId),
    context.serviceClient
      .from("moksilgi_detail_goals")
      .select("id, plan_id, area_id, measurement_type, monthly_target, unit")
      .in("id", goalIds)
      .is("deleted_at", null),
  ]);

  const ownedPlan = planResult.data as PlanRow | null;
  if (planResult.error || detailsResult.error) {
    return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "목실기 목표를 불러올 수 없습니다." } };
  }
  if (!ownedPlan) {
    return { ok: false, error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." } };
  }

  const detailById = new Map(
    ((detailsResult.data ?? []) as SaveDetailGoal[]).map((detail) => [detail.id, detail]),
  );

  const items: Json[] = [];
  for (const goal of input.goals) {
    const detail = detailById.get(goal.detailGoalId);
    // 보안: 세부 목표가 사용자의 plan·이 영역에 속하는지 확인(DB 함수도 다시 확인한다)
    if (!detail || detail.plan_id !== ownedPlan.id || detail.area_id !== areaId) {
      return { ok: false, error: { code: "NOT_FOUND", message: "세부 목표를 찾을 수 없습니다." } };
    }
    const annualTarget = numberOrNull(goal.formData.get("annual_target"));
    items.push({
      detail_goal_id: detail.id,
      ...buildMonthlyRecordValues(detail, goal.formData, year, month),
      annual_target: annualTarget !== null && annualTarget >= 0 ? annualTarget : null,
      daily_check_changes:
        detail.measurement_type === "daily_check"
          ? changedDailyChecks(goal.formData, year, month)
          : null,
    });
  }

  const saveStartedAt = performance.now();
  const { error } = await context.serviceClient.rpc("save_my_moksilgi_monthly_area_records", {
    p_plan_id: ownedPlan.id,
    p_area_id: areaId,
    p_year: year,
    p_month: month,
    p_items: items,
  });
  markMonthlyPerf("monthly.save.upsert", performance.now() - saveStartedAt);

  if (error) {
    console.error("[MOKSILGI_MONTHLY_AREA_SAVE_FAILED]", error.message);
    return { ok: false, error: { code: "SAVE_FAILED", message: "월별 기록을 저장할 수 없습니다." } };
  }
  return { ok: true };
}

export async function saveMyMoksilgiMonthlyRecord(
  formData: FormData,
): Promise<SaveMyMoksilgiMonthlyRecordResult> {
  const year = safeInt(formData.get("year"), new Date().getFullYear());
  const month = safeInt(formData.get("month"), new Date().getMonth() + 1);
  const validation = validateYearMonth(year, month);
  if (validation) return { ok: false, error: validation };

  const contextStartedAt = performance.now();
  const verifiedProfileId = await getVerifiedProfileId();
  const context = await getMoksilgiContext(
    verifiedProfileId ? { profileId: verifiedProfileId } : undefined,
  );
  markMonthlyPerf("monthly.context", performance.now() - contextStartedAt);
  if (!context.ok) return { ok: false, error: context.error };

  const detailGoalId =
    typeof formData.get("detail_goal_id") === "string"
      ? String(formData.get("detail_goal_id"))
      : "";
  if (detailGoalId.length === 0) {
    return { ok: false, error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." } };
  }

  // Round 1 (병렬): plan + 세부목표 + 기존 기록 동시 조회.
  const round1StartedAt = performance.now();
  const [planResult, detailResult, existingResult] = await Promise.all([
    getOwnedPlan(context.serviceClient, context.profileId),
    context.serviceClient
      .from("moksilgi_detail_goals")
      .select("id, plan_id, area_id, measurement_type, monthly_target, unit")
      .eq("id", detailGoalId)
      .is("deleted_at", null)
      .maybeSingle(),
    context.serviceClient
      .from("moksilgi_monthly_records")
      .select("id")
      .eq("detail_goal_id", detailGoalId)
      .eq("profile_id", context.profileId)
      .eq("year", year)
      .eq("month", month)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);
  markMonthlyPerf("monthly.save.round1", performance.now() - round1StartedAt);

  const ownedPlan = planResult.data as PlanRow | null;
  const detail = detailResult.data as SaveDetailGoal | null;
  const existingRecord = existingResult.data as IdRow | null;

  if (!ownedPlan || !detail) {
    return { ok: false, error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." } };
  }
  // 보안: 세부 목표가 사용자의 plan에 속하는지 확인
  if (detail.plan_id !== ownedPlan.id) {
    return { ok: false, error: { code: "NOT_FOUND", message: "세부 목표를 찾을 수 없습니다." } };
  }

  const now = new Date().toISOString();
  const payload = {
    ...buildMonthlyRecordValues(detail, formData, year, month),
    updated_at: now,
  };

  // Round 2 (병렬): record upsert + summary 구조 lightweight 조회.
  const upsertStartedAt = performance.now();
  const upsertP: PromiseLike<{ data: IdRow | null; error: PostgrestErrorLike | null }> =
    existingRecord !== null
      ? recordTable(context.serviceClient)
          .update(payload)
          .eq("id", existingRecord.id)
          .eq("profile_id", context.profileId)
          .is("deleted_at", null)
          .select("id")
          .maybeSingle()
      : recordTable(context.serviceClient)
          .insert({
            ...payload,
            plan_id: ownedPlan.id,
            area_id: detail.area_id,
            detail_goal_id: detail.id,
            profile_id: context.profileId,
            year,
            month,
            created_at: now,
            deleted_at: null,
          } as InsertDto<"moksilgi_monthly_records">)
          .select("id")
                .single();

  const [upsertResult, { areasResult, detailsResult }] = await Promise.all([
    upsertP,
    getSummaryStructure(context.serviceClient, ownedPlan.id),
  ]);
  markMonthlyPerf("monthly.save.upsert", performance.now() - upsertStartedAt);

  if (upsertResult.error || !upsertResult.data) {
    return { ok: false, error: { code: "SAVE_FAILED", message: "월별 기록을 저장할 수 없습니다." } };
  }
  if (areasResult.error || detailsResult.error) {
    return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "목실기 목표를 불러올 수 없습니다." } };
  }

  // 년 목표량(annual_target) 수정 — 폼에서 유효한 값이 오면 목표에 반영(연간 기준 달성률의 분모).
  // detail은 위에서 사용자 plan 소속임을 검증했으므로 안전하게 업데이트한다.
  const annualTargetInput = numberOrNull(formData.get("annual_target"));
  if (annualTargetInput !== null && annualTargetInput >= 0) {
    await detailGoalTable(context.serviceClient)
      .update({ annual_target: annualTargetInput, updated_at: now })
      .eq("id", detail.id)
      .eq("plan_id", ownedPlan.id)
      .is("deleted_at", null);
  }

  const areas = (areasResult.data ?? []) as SummaryStructureArea[];
  const details = (detailsResult.data ?? []) as SummaryStructureDetail[];

  return recalculateSummaryWithContext(context, ownedPlan.id, areas, details, year, month);
}

type DailyCheckRecordRow = Pick<
  Tables<"moksilgi_monthly_records">,
  "id" | "target_value" | "daily_checks_json" | "updated_at"
>;

const DAILY_CHECK_MAX_ATTEMPTS = 3;
const UNIQUE_VIOLATION_CODE = "23505";

function readDailyChecks(value: Json | null, year: number, month: number) {
  const checks: Record<string, boolean> = {};
  const source =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
  for (let day = 1; day <= daysInMonth(year, month); day += 1) {
    checks[String(day)] = source[String(day)] === true;
  }
  return checks;
}

/**
 * 홈 화면 "오늘 할 일" 체크 전용 저장.
 * 지정한 날짜 하나의 체크 상태만 바꾸고 코멘트·월 목표량·다른 날짜 체크는 그대로 둔다.
 * 다른 기기에서 동시에 저장해도 덮어쓰지 않도록, 읽은 시점의 updated_at과 같을 때만
 * 수정하고 다르면 최신 기록을 다시 읽어 재시도한다.
 */
export async function toggleMyMoksilgiDailyCheck(
  formData: FormData,
): Promise<SaveMyMoksilgiMonthlyRecordResult> {
  const year = safeInt(formData.get("year"), new Date().getFullYear());
  const month = safeInt(formData.get("month"), new Date().getMonth() + 1);
  const validation = validateYearMonth(year, month);
  if (validation) return { ok: false, error: validation };

  const day = safeInt(formData.get("day"), 0);
  if (day < 1 || day > daysInMonth(year, month)) {
    return { ok: false, error: { code: "VALIDATION_FAILED", message: "날짜가 올바르지 않습니다." } };
  }
  const checked = formData.get("checked") === "on";

  const detailGoalId =
    typeof formData.get("detail_goal_id") === "string"
      ? String(formData.get("detail_goal_id"))
      : "";
  if (detailGoalId.length === 0) {
    return { ok: false, error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." } };
  }

  const verifiedProfileId = await getVerifiedProfileId();
  const context = await getMoksilgiContext(
    verifiedProfileId ? { profileId: verifiedProfileId } : undefined,
  );
  if (!context.ok) return { ok: false, error: context.error };

  const [planResult, detailResult] = await Promise.all([
    getOwnedPlan(context.serviceClient, context.profileId),
    context.serviceClient
      .from("moksilgi_detail_goals")
      .select("id, plan_id, area_id, measurement_type, monthly_target, unit")
      .eq("id", detailGoalId)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);

  const ownedPlan = planResult.data as PlanRow | null;
  const detail = detailResult.data as SaveDetailGoal | null;
  if (!ownedPlan || !detail) {
    return { ok: false, error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." } };
  }
  // 보안: 세부 목표가 사용자의 plan에 속하는지 확인
  if (detail.plan_id !== ownedPlan.id) {
    return { ok: false, error: { code: "NOT_FOUND", message: "세부 목표를 찾을 수 없습니다." } };
  }
  if (detail.measurement_type !== "daily_check") {
    return { ok: false, error: { code: "VALIDATION_FAILED", message: "매일 체크하는 목표가 아닙니다." } };
  }

  let saved = false;
  for (let attempt = 0; attempt < DAILY_CHECK_MAX_ATTEMPTS && !saved; attempt += 1) {
    const { data: existingData, error: existingError } = await recordTable(context.serviceClient)
      .select("id, target_value, daily_checks_json, updated_at")
      .eq("detail_goal_id", detail.id)
      .eq("profile_id", context.profileId)
      .eq("year", year)
      .eq("month", month)
      .is("deleted_at", null)
      .maybeSingle();
    if (existingError) {
      return { ok: false, error: { code: "MOKSILGI_QUERY_FAILED", message: "월별 기록을 불러올 수 없습니다." } };
    }
    const existing = existingData as DailyCheckRecordRow | null;

    const dailyChecks = readDailyChecks(existing?.daily_checks_json ?? null, year, month);
    dailyChecks[String(day)] = checked;
    const actualValue = countTrue(dailyChecks);
    // 저장된 이 달 목표량을 우선 사용하고, 없을 때만 세부 목표 기본값을 쓴다(전체 저장과 같은 기준).
    const targetValue =
      existing?.target_value || detail.monthly_target || daysInMonth(year, month);
    const now = new Date().toISOString();
    const changes = {
      actual_value: actualValue,
      achievement_rate: calculateAchievementRate(actualValue, targetValue),
      daily_checks_json: dailyChecks as unknown as NonNullable<Json>,
      updated_at: now,
    };

    if (existing) {
      const { data: updated, error: updateError } = await recordTable(context.serviceClient)
        .update({ ...changes, target_value: targetValue })
        .eq("id", existing.id)
        .eq("profile_id", context.profileId)
        .eq("updated_at", existing.updated_at)
        .is("deleted_at", null)
        .select("id");
      if (updateError) {
        return { ok: false, error: { code: "SAVE_FAILED", message: "오늘 할 일 체크를 저장할 수 없습니다." } };
      }
      // 0건이면 그 사이 다른 곳에서 바뀐 것이므로 다시 읽어 재시도한다.
      saved = (updated ?? []).length > 0;
    } else {
      const { error: insertError } = await recordTable(context.serviceClient)
        .insert({
          ...changes,
          target_value: targetValue,
          weekly_counts_json: {} as NonNullable<Json>,
          comment: null,
          plan_id: ownedPlan.id,
          area_id: detail.area_id,
          detail_goal_id: detail.id,
          profile_id: context.profileId,
          year,
          month,
          created_at: now,
          deleted_at: null,
        } as InsertDto<"moksilgi_monthly_records">)
        .select("id")
        .single();
      if (insertError && insertError.code !== UNIQUE_VIOLATION_CODE) {
        return { ok: false, error: { code: "SAVE_FAILED", message: "오늘 할 일 체크를 저장할 수 없습니다." } };
      }
      // 고유 인덱스 충돌이면 다른 곳에서 먼저 만든 것이므로 다시 읽어 수정으로 재시도한다.
      saved = !insertError;
    }
  }

  if (!saved) {
    return {
      ok: false,
      error: { code: "SAVE_FAILED", message: "다른 곳에서 동시에 수정 중입니다. 잠시 후 다시 시도해 주세요." },
    };
  }

  // 요약은 영역 저장(0062)과 같은 잠금 안에서 DB가 다시 계산한다(0063).
  // 잠금을 얻은 뒤 커밋된 기록을 읽으므로 동시에 저장해도 요약이 최신 기록과 어긋나지 않는다.
  const { error: summaryError } = await context.serviceClient.rpc(
    "recalculate_my_moksilgi_monthly_summary",
    { p_plan_id: ownedPlan.id, p_year: year, p_month: month },
  );
  if (summaryError) {
    console.error("[MOKSILGI_MONTHLY_SUMMARY_RECALC_FAILED]", summaryError.message);
    return { ok: false, error: { code: "SAVE_FAILED", message: "월별 요약을 저장할 수 없습니다." } };
  }
  return { ok: true };
}
