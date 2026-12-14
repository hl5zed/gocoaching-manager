import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createMoksilgiVersion } from "./moksilgi-versions";
import {
  getMoksilgiAreaTemplates,
  type MoksilgiAreaTemplate,
} from "@/lib/api/admin/moksilgi-templates";
import type { ServiceClient } from "./context";
import type {
  InsertDto,
  Json,
  MoksilgiAreaKey,
  MoksilgiMeasurementType,
  MoksilgiStatus,
  Tables,
  UpdateDto,
} from "@/types/database";

const PLAN_SELECT =
  "id, profile_id, title, subtitle, period_start, period_end, written_at, author_name, region_name, team_name, regional_leader_name, coach_name, role_label, generation_label, mission_statement, mission_bible_verse, mission_description, vision_year, vision_statement, vision_metrics, vision_target, vision_description, core_values_json, main_goal, main_goal_description, version_number, version_type, status, created_at, updated_at";
const AREA_SELECT =
  "id, plan_id, area_key, area_title, area_subtitle, sort_order";
// 숨긴(사용 안 함) 영역까지 함께 읽을 때 쓴다. deleted_at이 있으면 숨긴 영역이다.
const AREA_STATE_SELECT =
  "id, plan_id, area_key, area_title, area_subtitle, sort_order, deleted_at, updated_at";
const DETAIL_GOAL_SELECT =
  "id, plan_id, area_id, title, description, annual_target, monthly_target, unit, measurement_type, strategies_json, sort_order, created_at, updated_at";

const PLAN_STATUSES = new Set<MoksilgiStatus>(["draft", "active", "archived"]);
const MEASUREMENT_TYPES = new Set<MoksilgiMeasurementType>([
  "daily_check",
  "weekly_count",
  "monthly_number",
  "monthly_comment",
]);

const DEFAULT_CORE_VALUES: MoksilgiCoreValue[] = [
  { value_name: "", meaning: "", practice_example: "" },
  { value_name: "", meaning: "", practice_example: "" },
  { value_name: "", meaning: "", practice_example: "" },
];

const DEFAULT_AREAS: Array<{
  area_key: MoksilgiAreaKey;
  area_title: string;
  area_subtitle: string;
  sort_order: number;
}> = [
  {
    area_key: "spiritual",
    area_title: "영적 성장",
    area_subtitle: "예수님은 하나님 앞에서 사랑스러워 가시더라",
    sort_order: 1,
  },
  {
    area_key: "intellectual",
    area_title: "지적 성장",
    area_subtitle: "예수님은 지혜가 자라며",
    sort_order: 2,
  },
  {
    area_key: "physical",
    area_title: "육체적 성장",
    area_subtitle: "예수님은 키가 자라며",
    sort_order: 3,
  },
  {
    area_key: "social",
    area_title: "사회적 성장",
    area_subtitle: "예수님은 사람 앞에서 사랑스러워 가시더라",
    sort_order: 4,
  },
];

// "기타"(other) 영역은 더 이상 생성·표시하지 않는다. DB 값은 그대로 유지한다.
const HIDDEN_AREA_KEYS = new Set<MoksilgiAreaKey>(["other"]);

type ServiceSupabaseClient = ServiceClient;

type PostgrestErrorLike = {
  code?: string;
  message?: string;
  details?: string;
};

type ProfileIdRow = { id: string };
type IdRow = { id: string };

export type MoksilgiCoreValue = {
  value_name: string;
  meaning: string;
  practice_example: string;
};

export type MoksilgiPlan = Pick<
  Tables<"moksilgi_plans">,
  | "id"
  | "profile_id"
  | "title"
  | "subtitle"
  | "period_start"
  | "period_end"
  | "written_at"
  | "author_name"
  | "region_name"
  | "team_name"
  | "regional_leader_name"
  | "coach_name"
  | "role_label"
  | "generation_label"
  | "mission_statement"
  | "mission_bible_verse"
  | "mission_description"
  | "vision_year"
  | "vision_statement"
  | "vision_metrics"
  | "vision_target"
  | "vision_description"
  | "core_values_json"
  | "main_goal"
  | "main_goal_description"
  | "version_number"
  | "version_type"
  | "status"
  | "created_at"
  | "updated_at"
>;

export type MoksilgiGoalArea = Pick<
  Tables<"moksilgi_goal_areas">,
  "id" | "plan_id" | "area_key" | "area_title" | "area_subtitle" | "sort_order"
>;

type MoksilgiGoalAreaState = MoksilgiGoalArea &
  Pick<Tables<"moksilgi_goal_areas">, "deleted_at" | "updated_at">;

export type MoksilgiDetailGoal = Pick<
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
  | "created_at"
  | "updated_at"
>;

export type GetMyMoksilgiResult =
  | {
      ok: true;
      data: {
        plan: MoksilgiPlan | null;
        areas: MoksilgiGoalArea[];
        /** 코치이가 "사용 안 함"으로 숨긴 영역. 작성 화면에서 다시 보이게 할 때 쓴다. */
        hiddenAreas: MoksilgiGoalArea[];
        detailGoals: MoksilgiDetailGoal[];
        defaultCoreValues: MoksilgiCoreValue[];
      };
    }
  | {
      ok: false;
      error: {
        code:
          | "UNAUTHORIZED"
          | "PROFILE_NOT_FOUND"
          | "PROFILE_QUERY_FAILED"
          | "MOKSILGI_QUERY_FAILED"
          | "SAVE_FAILED"
          | "VALIDATION_FAILED"
          | "NOT_FOUND";
        message: string;
      };
    };

type MoksilgiError = Extract<GetMyMoksilgiResult, { ok: false }>["error"];

export type SaveMoksilgiResult =
  | { ok: true; planId: string }
  | { ok: false; error: MoksilgiError };

type CurrentProfileContext =
  | { ok: true; profileId: string; serviceClient: ServiceSupabaseClient }
  | { ok: false; error: MoksilgiError };

type PlanOrderChain = {
  order: (
    column: "updated_at" | "created_at" | "id",
    options: { ascending: boolean },
  ) => PlanOrderChain;
  limit: (count: 1) => {
    maybeSingle: () => Promise<{
      data: MoksilgiPlan | null;
      error: PostgrestErrorLike | null;
    }>;
  };
};

type PlanTable = {
  select: (columns: typeof PLAN_SELECT) => {
    eq: (column: "profile_id", value: string) => {
      eq: (column: "status", value: MoksilgiStatus) => {
        is: (column: "deleted_at", value: null) => PlanOrderChain;
      };
    };
  };
  insert: (values: InsertDto<"moksilgi_plans">) => {
    select: (columns: "id") => {
      single: () => Promise<{ data: IdRow | null; error: PostgrestErrorLike | null }>;
    };
  };
  update: (values: UpdateDto<"moksilgi_plans">) => {
    eq: (column: "id" | "profile_id", value: string) => {
      eq: (column: "id" | "profile_id", value: string) => {
        is: (column: "deleted_at", value: null) => {
          select: {
            (columns: "id"): {
              maybeSingle: () => Promise<{
                data: IdRow | null;
                error: PostgrestErrorLike | null;
              }>;
            };
            (columns: typeof PLAN_SELECT): {
              maybeSingle: () => Promise<{
                data: MoksilgiPlan | null;
                error: PostgrestErrorLike | null;
              }>;
            };
          };
        };
      };
    };
  };
};

type AreaTable = {
  select: (columns: typeof AREA_SELECT | "id, area_key") => {
    eq: (column: "plan_id", value: string) => {
      is: (column: "deleted_at", value: null) => {
        order: (
          column: "sort_order",
          options: { ascending: boolean },
        ) => Promise<{
          data: MoksilgiGoalArea[] | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
  };
  insert: (values: Array<InsertDto<"moksilgi_goal_areas">>) => Promise<{
    data: null;
    error: PostgrestErrorLike | null;
  }>;
  update: (values: UpdateDto<"moksilgi_goal_areas">) => {
    eq: (column: "id" | "plan_id", value: string) => {
      eq: (column: "id" | "plan_id", value: string) => {
        is: (column: "deleted_at", value: null) => {
          select: (columns: "id") => {
            maybeSingle: () => Promise<{
              data: IdRow | null;
              error: PostgrestErrorLike | null;
            }>;
          };
        };
      };
    };
  };
};

type DetailGoalTable = {
  select: (columns: typeof DETAIL_GOAL_SELECT) => {
    eq: (column: "plan_id", value: string) => {
      is: (column: "deleted_at", value: null) => {
        order: (
          column: "sort_order",
          options: { ascending: boolean },
        ) => Promise<{
          data: MoksilgiDetailGoal[] | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
  };
  insert: (values: InsertDto<"moksilgi_detail_goals">) => {
    select: (columns: "id") => {
      single: () => Promise<{ data: IdRow | null; error: PostgrestErrorLike | null }>;
    };
  };
  update: (values: UpdateDto<"moksilgi_detail_goals">) => {
    eq: (column: "id" | "plan_id" | "area_id", value: string) => {
      eq: (column: "id" | "plan_id" | "area_id", value: string) => {
        eq: (column: "id" | "plan_id" | "area_id", value: string) => {
          is: (
            column: "deleted_at",
            value: null,
          ) => Promise<{ data: null; error: PostgrestErrorLike | null }> & {
            select: (columns: "id") => {
              maybeSingle: () => Promise<{
                data: IdRow | null;
                error: PostgrestErrorLike | null;
              }>;
            };
          };
        };
      };
    };
  };
};

function planTable(client: ServiceSupabaseClient) {
  return client.from("moksilgi_plans") as unknown as PlanTable;
}

// 버전 번호를 "읽은 값 그대로일 때만" 올리기 위한 좁은 타입(낙관적 잠금).
type PlanVersionTable = {
  select: (columns: "version_number") => {
    eq: (column: "id", value: string) => {
      eq: (column: "profile_id", value: string) => {
        is: (column: "deleted_at", value: null) => {
          maybeSingle: () => Promise<{
            data: { version_number: number } | null;
            error: PostgrestErrorLike | null;
          }>;
        };
      };
    };
  };
  update: (values: UpdateDto<"moksilgi_plans">) => {
    eq: (column: "id", value: string) => {
      eq: (column: "profile_id", value: string) => {
        eq: (column: "version_number", value: number) => {
          is: (column: "deleted_at", value: null) => {
            select: (columns: typeof PLAN_SELECT) => {
              maybeSingle: () => Promise<{
                data: MoksilgiPlan | null;
                error: PostgrestErrorLike | null;
              }>;
            };
          };
        };
      };
    };
  };
};

function planVersionTable(client: ServiceSupabaseClient) {
  return client.from("moksilgi_plans") as unknown as PlanVersionTable;
}

const PLAN_VERSION_BUMP_MAX_ATTEMPTS = 3;

/**
 * 계획 행을 고치면서 버전 번호를 1 올린다.
 * 저장이 동시에 들어와 같은 번호를 두 번 쓰지 않도록, 읽은 번호가 DB에 그대로 있을 때만 갱신하고
 * 그사이 다른 저장이 번호를 올렸으면 최신 번호를 다시 읽어 최대 3번까지 다시 시도한다.
 * 성공하면 갱신된 계획 행(새 버전 번호 포함)을 돌려준다.
 */
async function updatePlanWithNextVersion({
  expectedVersionNumber,
  planId,
  profileId,
  serviceClient,
  values,
}: {
  expectedVersionNumber: number;
  planId: string;
  profileId: string;
  serviceClient: ServiceSupabaseClient;
  values: Omit<UpdateDto<"moksilgi_plans">, "version_number">;
}): Promise<{ ok: true; plan: MoksilgiPlan } | { ok: false; error: PostgrestErrorLike | null }> {
  let expected = expectedVersionNumber;

  for (let attempt = 0; attempt < PLAN_VERSION_BUMP_MAX_ATTEMPTS; attempt += 1) {
    const { data: updatedPlan, error } = await planVersionTable(serviceClient)
      .update({ ...values, version_number: expected + 1 })
      .eq("id", planId)
      .eq("profile_id", profileId)
      .eq("version_number", expected)
      .is("deleted_at", null)
      .select(PLAN_SELECT)
      .maybeSingle();

    if (error) {
      return { ok: false, error };
    }

    if (updatedPlan) {
      return { ok: true, plan: updatedPlan };
    }

    // 갱신된 행이 없으면 다른 저장이 먼저 번호를 올린 것이다. 최신 번호로 다시 시도한다.
    const { data: latest, error: latestError } = await planVersionTable(serviceClient)
      .select("version_number")
      .eq("id", planId)
      .eq("profile_id", profileId)
      .is("deleted_at", null)
      .maybeSingle();

    if (latestError || !latest) {
      return { ok: false, error: latestError };
    }

    expected = latest.version_number;
  }

  return { ok: false, error: null };
}

function areaTable(client: ServiceSupabaseClient) {
  return client.from("moksilgi_goal_areas") as unknown as AreaTable;
}

// 숨긴 영역(deleted_at 있음)까지 함께 읽고, 숨김/다시 보이기를 저장할 때 쓰는 좁은 타입.
type AreaStateTable = {
  select: (columns: typeof AREA_STATE_SELECT) => {
    eq: (column: "plan_id", value: string) => {
      order: (
        column: "sort_order",
        options: { ascending: boolean },
      ) => Promise<{
        data: MoksilgiGoalAreaState[] | null;
        error: PostgrestErrorLike | null;
      }>;
    };
  };
  update: (values: UpdateDto<"moksilgi_goal_areas">) => {
    eq: (column: "id", value: string) => {
      eq: (column: "plan_id", value: string) => {
        select: (columns: "id") => {
          maybeSingle: () => Promise<{
            data: IdRow | null;
            error: PostgrestErrorLike | null;
          }>;
        };
      };
    };
  };
  // 여러 영역을 한 문장(INSERT ... ON CONFLICT (id) DO UPDATE)으로 함께 저장한다.
  // 한 문장이므로 전부 반영되거나 하나도 반영되지 않는다.
  upsert: (
    values: Array<AreaStateUpsertRow>,
    options: { onConflict: "id" },
  ) => {
    select: (columns: "id") => Promise<{
      data: IdRow[] | null;
      error: PostgrestErrorLike | null;
    }>;
  };
};

// 모든 행이 같은 칼럼을 갖도록 고정한다(빠진 칼럼이 NULL로 채워지는 일을 막는다).
type AreaStateUpsertRow = Pick<
  Tables<"moksilgi_goal_areas">,
  | "id"
  | "plan_id"
  | "area_key"
  | "area_title"
  | "area_subtitle"
  | "sort_order"
  | "deleted_at"
  | "updated_at"
>;

function areaStateTable(client: ServiceSupabaseClient) {
  return client.from("moksilgi_goal_areas") as unknown as AreaStateTable;
}

type AreaSlot = {
  areaKey: MoksilgiAreaKey;
  /** 지금 보이는 영역. 없으면 숨긴 상태다. */
  live: MoksilgiGoalAreaState | null;
  /** 숨긴 영역 중 가장 최근 것. 다시 보이게 할 때 이 행을 되살린다. */
  hidden: MoksilgiGoalAreaState | null;
};

// 기본 4칸(영적/지적/육체적/사회적) 순서대로 보이는 행과 숨긴 행을 정리한다.
function toAreaSlots(rows: MoksilgiGoalAreaState[]): AreaSlot[] {
  return DEFAULT_AREAS.map((defaults) => {
    const sameKey = rows.filter((row) => row.area_key === defaults.area_key);
    const live = sameKey.find((row) => row.deleted_at === null) ?? null;
    const hidden =
      sameKey
        .filter((row) => row.deleted_at !== null)
        .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))[0] ?? null;

    return { areaKey: defaults.area_key, live, hidden };
  });
}

function toPublicArea(row: MoksilgiGoalAreaState): MoksilgiGoalArea {
  return {
    id: row.id,
    plan_id: row.plan_id,
    area_key: row.area_key,
    area_title: row.area_title,
    area_subtitle: row.area_subtitle,
    sort_order: row.sort_order,
  };
}

function detailGoalTable(client: ServiceSupabaseClient) {
  return client.from("moksilgi_detail_goals") as unknown as DetailGoalTable;
}

function normalizeString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(value: unknown, maxLength: number, label: string) {
  const normalized = normalizeString(value);

  if (normalized.length === 0) {
    return { ok: true as const, value: null };
  }

  if (normalized.length > maxLength) {
    return {
      ok: false as const,
      message: `${label}은(는) ${maxLength}자 이하여야 합니다.`,
    };
  }

  return { ok: true as const, value: normalized };
}

function requiredText(value: unknown, maxLength: number, label: string) {
  const normalized = normalizeString(value);

  if (normalized.length === 0) {
    return { ok: false as const, message: `${label}을(를) 입력해 주세요.` };
  }

  if (normalized.length > maxLength) {
    return {
      ok: false as const,
      message: `${label}은(는) ${maxLength}자 이하여야 합니다.`,
    };
  }

  return { ok: true as const, value: normalized };
}

function nullableDate(value: unknown) {
  const normalized = normalizeString(value);
  return normalized.length > 0 ? normalized : null;
}

function nullableNumber(value: unknown, label: string) {
  const normalized = normalizeString(value);

  if (normalized.length === 0) {
    return { ok: true as const, value: null };
  }

  const numberValue = Number(normalized);

  if (!Number.isFinite(numberValue)) {
    return { ok: false as const, message: `${label}은(는) 숫자여야 합니다.` };
  }

  return { ok: true as const, value: numberValue };
}

function coreValuesFromForm(formData: FormData): MoksilgiCoreValue[] {
  return [0, 1, 2, 3, 4]
    .map((index) => ({
      value_name: normalizeString(formData.get(`core_value_name_${index}`)),
      meaning: normalizeString(formData.get(`core_value_meaning_${index}`)),
      practice_example: normalizeString(formData.get(`core_value_practice_${index}`)),
    }))
    .filter(
      (value) =>
        value.value_name.length > 0 ||
        value.meaning.length > 0 ||
        value.practice_example.length > 0,
    )
    .slice(0, 5);
}

function strategiesFromForm(formData: FormData): string[] {
  return [1, 2, 3, 4, 5]
    .map((index) => normalizeString(formData.get(`strategy_${index}`)))
    .filter((strategy) => strategy.length > 0)
    .slice(0, 5);
}

async function getCurrentProfileContext(): Promise<CurrentProfileContext> {
  const session = await getSession();

  if (!session.user) {
    return {
      ok: false,
      error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." },
    };
  }

  const supabase = await createSupabaseServerClient();
  const verifiedProfileId = await getVerifiedProfileId();

  // proxy가 같은 요청에서 deleted_at/anonymized 조건으로 검증한 profile id는 재조회하지 않는다.
  if (verifiedProfileId) {
    return { ok: true, profileId: verifiedProfileId, serviceClient: supabase };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id")
    .is("deleted_at", null)
    .neq("status", "anonymized")
    .eq("auth_user_id", session.user.id)
    .maybeSingle();

  if (profileError) {
    return {
      ok: false,
      error: { code: "PROFILE_QUERY_FAILED", message: "프로필을 불러올 수 없습니다." },
    };
  }

  if (!profile) {
    return {
      ok: false,
      error: {
        code: "PROFILE_NOT_FOUND",
        message: "아직 프로필이 생성되지 않았습니다.",
      },
    };
  }

  return { ok: true, profileId: (profile as ProfileIdRow).id, serviceClient: supabase };
}

async function getOwnedPlan(
  serviceClient: ServiceSupabaseClient,
  profileId: string,
) {
  return planTable(serviceClient)
    .select(PLAN_SELECT)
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

async function ensureDefaultAreas(
  serviceClient: ServiceSupabaseClient,
  planId: string,
): Promise<{ ok: boolean; areas: MoksilgiGoalArea[]; hiddenAreas: MoksilgiGoalArea[] }> {
  // 숨긴 영역(deleted_at 있음)도 함께 읽는다. 숨긴 칸은 "빠진 칸"이 아니므로 다시 만들지 않는다.
  const { data: rows, error } = await areaStateTable(serviceClient)
    .select(AREA_STATE_SELECT)
    .eq("plan_id", planId)
    .order("sort_order", { ascending: true });

  if (error) {
    return { ok: false, areas: [], hiddenAreas: [] };
  }

  const allRows = rows ?? [];
  const liveAreas = allRows.filter((row) => row.deleted_at === null).map(toPublicArea);
  const slots = toAreaSlots(allRows);
  const hiddenAreas = slots.flatMap((slot) =>
    slot.live === null && slot.hidden ? [toPublicArea(slot.hidden)] : [],
  );
  const missingKeys = new Set(
    slots.filter((slot) => slot.live === null && slot.hidden === null).map((slot) => slot.areaKey),
  );
  const now = new Date().toISOString();
  const missingAreas = DEFAULT_AREAS.filter((area) => missingKeys.has(area.area_key)).map(
    (area) => ({
      plan_id: planId,
      area_key: area.area_key,
      area_title: area.area_title,
      area_subtitle: area.area_subtitle,
      sort_order: area.sort_order,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    }),
  );

  if (missingAreas.length === 0) {
    return { ok: true, areas: liveAreas, hiddenAreas };
  }

  const { error: insertError } = await areaTable(serviceClient).insert(missingAreas);
  // 23505(중복): 같은 화면이 동시에 열려 다른 요청이 먼저 기본 영역을 만든 경우다.
  // (plan_id, area_key) 중복 방지 인덱스(0053)가 두 번째 생성을 막은 것이므로 오류로 보지 않고 다시 읽는다.
  if (insertError && insertError.code !== "23505") {
    return { ok: false, areas: liveAreas, hiddenAreas };
  }

  // INSERT 후 최신 목록 재조회
  const { data: updatedAreas } = await areaTable(serviceClient)
    .select(AREA_SELECT)
    .eq("plan_id", planId)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true });

  return { ok: true, areas: updatedAreas ?? liveAreas, hiddenAreas };
}

async function createCurrentPlanVersionSnapshot({
  changeReason,
  knownPlan,
  planId,
  profileId,
  serviceClient,
  versionNumber,
}: {
  changeReason: string;
  /** 방금 update로 받은 최신 plan 행. 있으면 plan 재조회를 생략한다. */
  knownPlan?: MoksilgiPlan;
  planId: string;
  profileId: string;
  serviceClient: ServiceSupabaseClient;
  versionNumber: number;
}) {
  // getOwnedPlan과 같은 조건: active 상태가 아니면 스냅샷을 만들지 않는다.
  if (knownPlan && knownPlan.status !== "active") {
    return;
  }

  const [planResult, areasResult, detailGoalsResult] = await Promise.all([
    knownPlan
      ? Promise.resolve({ data: knownPlan, error: null })
      : getOwnedPlan(serviceClient, profileId),
    areaTable(serviceClient)
      .select(AREA_SELECT)
      .eq("plan_id", planId)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
    detailGoalTable(serviceClient)
      .select(DETAIL_GOAL_SELECT)
      .eq("plan_id", planId)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
  ]);

  if (planResult.error || areasResult.error || detailGoalsResult.error) {
    console.error("[MOKSILGI_VERSION_SNAPSHOT_FETCH_FAILED]", {
      planId,
      planError: planResult.error,
      areasError: areasResult.error,
      detailGoalsError: detailGoalsResult.error,
    });
    return;
  }

  if (!planResult.data || planResult.data.id !== planId) {
    return;
  }

  const result = await createMoksilgiVersion({
    plan_id: planId,
    version_number: versionNumber,
    version_type: "self_updated",
    snapshot_json: {
      plan: planResult.data,
      goal_areas: areasResult.data ?? [],
      detail_goals: detailGoalsResult.data ?? [],
    },
    change_reason: changeReason,
    created_by: profileId,
  });

  if (!result.ok) {
    console.error("[MOKSILGI_VERSION_SNAPSHOT_CREATE_FAILED]", {
      planId,
      error: result.error,
    });
  }
}

async function markPlanSelfUpdated({
  changeReason,
  plan,
  profileId,
  serviceClient,
}: {
  changeReason: string;
  plan: MoksilgiPlan;
  profileId: string;
  serviceClient: ServiceSupabaseClient;
}) {
  const now = new Date().toISOString();
  const result = await updatePlanWithNextVersion({
    expectedVersionNumber: plan.version_number,
    planId: plan.id,
    profileId,
    serviceClient,
    values: {
      version_type: "self_updated",
      change_reason: changeReason,
      submitted_at: null,
      approved_at: null,
      approved_by_profile_id: null,
      updated_at: now,
    },
  });

  if (!result.ok) {
    console.error("[MOKSILGI_VERSION_STATUS_UPDATE_FAILED]", {
      planId: plan.id,
      error: result.error,
    });
    return;
  }

  await createCurrentPlanVersionSnapshot({
    changeReason,
    knownPlan: result.plan,
    planId: plan.id,
    profileId,
    serviceClient,
    versionNumber: result.plan.version_number,
  });
}

export async function getMyMoksilgi(knownProfileId?: string): Promise<GetMyMoksilgiResult> {
  let context: CurrentProfileContext;

  if (knownProfileId) {
    const session = await getSession();
    if (!session.user) {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." },
      };
    }

    let supabase: ServiceSupabaseClient;
    try {
      supabase = await createSupabaseServerClient();
    } catch (error) {
      console.error("[MOKSILGI_SERVER_CLIENT_UNAVAILABLE]", error);
      return {
        ok: false,
        error: { code: "MOKSILGI_QUERY_FAILED", message: "지금 목실기를 불러올 수 없습니다." },
      };
    }

    context = { ok: true, profileId: knownProfileId, serviceClient: supabase };
  } else {
    context = await getCurrentProfileContext();
  }

  if (!context.ok) {
    return { ok: false, error: context.error };
  }

  const { data: plan, error: planError } = await getOwnedPlan(
    context.serviceClient,
    context.profileId,
  );

  if (planError) {
    return {
      ok: false,
      error: {
        code: "MOKSILGI_QUERY_FAILED",
        message: "지금 목실기를 불러올 수 없습니다.",
      },
    };
  }

  if (!plan) {
    return {
      ok: true,
      data: {
        plan: null,
        areas: [],
        hiddenAreas: [],
        detailGoals: [],
        defaultCoreValues: DEFAULT_CORE_VALUES,
      },
    };
  }

  const [areasResult, detailGoalsResult] = await Promise.all([
    ensureDefaultAreas(context.serviceClient, plan.id),
    detailGoalTable(context.serviceClient)
      .select(DETAIL_GOAL_SELECT)
      .eq("plan_id", plan.id)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
  ]);

  if (!areasResult.ok) {
    return {
      ok: false,
      error: {
        code: "MOKSILGI_QUERY_FAILED",
        message: "목표 영역을 불러올 수 없습니다.",
      },
    };
  }

  if (detailGoalsResult.error) {
    return {
      ok: false,
      error: {
        code: "MOKSILGI_QUERY_FAILED",
        message: "세부 목표를 불러올 수 없습니다.",
      },
    };
  }

  const visibleAreas = areasResult.areas.filter(
    (area) => !HIDDEN_AREA_KEYS.has(area.area_key),
  );
  const visibleAreaIds = new Set(visibleAreas.map((area) => area.id));

  return {
    ok: true,
    data: {
      plan,
      areas: visibleAreas,
      hiddenAreas: areasResult.hiddenAreas,
      detailGoals: (detailGoalsResult.data ?? []).filter((goal) =>
        visibleAreaIds.has(goal.area_id),
      ),
      defaultCoreValues: DEFAULT_CORE_VALUES,
    },
  };
}

export async function saveMyMoksilgiPlan(
  formData: FormData,
): Promise<SaveMoksilgiResult> {
  const context = await getCurrentProfileContext();

  if (!context.ok) {
    return { ok: false, error: context.error };
  }

  const title = requiredText(formData.get("title"), 160, "제목");
  const subtitle = nullableText(formData.get("subtitle"), 160, "부제");
  const visionYear = nullableNumber(formData.get("vision_year"), "비전 목표 연도");

  if (!title.ok) {
    return { ok: false, error: { code: "VALIDATION_FAILED", message: title.message } };
  }

  if (!subtitle.ok) {
    return { ok: false, error: { code: "VALIDATION_FAILED", message: subtitle.message } };
  }

  if (!visionYear.ok) {
    return { ok: false, error: { code: "VALIDATION_FAILED", message: visionYear.message } };
  }

  const textFields = {
    author_name: nullableText(formData.get("author_name"), 120, "작성자"),
    region_name: nullableText(
      formData.get("region_name"),
      120,
      "국가/소속/공동체",
    ),
    team_name: nullableText(formData.get("team_name"), 120, "팀"),
    regional_leader_name: nullableText(
      formData.get("regional_leader_name"),
      120,
      "지역팀장",
    ),
    coach_name: nullableText(formData.get("coach_name"), 120, "코치"),
    role_label: nullableText(formData.get("role_label"), 80, "직책"),
    generation_label: nullableText(formData.get("generation_label"), 80, "세대"),
    mission_statement: nullableText(
      formData.get("mission_statement"),
      3000,
      "사명선언 문장",
    ),
    mission_bible_verse: nullableText(
      formData.get("mission_bible_verse"),
      120,
      "관련 성경구절",
    ),
    mission_description: nullableText(
      formData.get("mission_description"),
      4000,
      "사명 설명",
    ),
    vision_statement: nullableText(
      formData.get("vision_statement"),
      3000,
      "비전 문장",
    ),
    vision_metrics: nullableText(formData.get("vision_metrics"), 1000, "핵심 수치"),
    vision_target: nullableText(formData.get("vision_target"), 1000, "대상"),
    vision_description: nullableText(
      formData.get("vision_description"),
      4000,
      "비전 설명",
    ),
    main_goal: nullableText(formData.get("main_goal"), 1000, "전체 목표 문장"),
    main_goal_description: nullableText(
      formData.get("main_goal_description"),
      3000,
      "목표 설명",
    ),
  };

  for (const field of Object.values(textFields)) {
    if (!field.ok) {
      return { ok: false, error: { code: "VALIDATION_FAILED", message: field.message } };
    }
  }

  const statusValue = normalizeString(formData.get("status"));
  const status = PLAN_STATUSES.has(statusValue as MoksilgiStatus)
    ? (statusValue as MoksilgiStatus)
    : "draft";
  const now = new Date().toISOString();
  const planId = normalizeString(formData.get("plan_id"));
  const payload = {
    title: title.value,
    subtitle: subtitle.value ?? "목실기와 체크리스트",
    period_start: nullableDate(formData.get("period_start")),
    period_end: nullableDate(formData.get("period_end")),
    written_at: nullableDate(formData.get("written_at")),
    author_name: textFields.author_name.value,
    region_name: textFields.region_name.value,
    team_name: textFields.team_name.value,
    regional_leader_name: textFields.regional_leader_name.value,
    coach_name: textFields.coach_name.value,
    role_label: textFields.role_label.value,
    generation_label: textFields.generation_label.value,
    mission_statement: textFields.mission_statement.value,
    mission_bible_verse: textFields.mission_bible_verse.value,
    mission_description: textFields.mission_description.value,
    vision_year: visionYear.value,
    vision_statement: textFields.vision_statement.value,
    vision_metrics: textFields.vision_metrics.value,
    vision_target: textFields.vision_target.value,
    vision_description: textFields.vision_description.value,
    core_values_json: coreValuesFromForm(formData) as unknown as NonNullable<Json>,
    main_goal: textFields.main_goal.value,
    main_goal_description: textFields.main_goal_description.value,
    status,
    updated_at: now,
  };

  if (planId.length > 0) {
    const { data: existingPlan, error: existingPlanError } = await getOwnedPlan(
      context.serviceClient,
      context.profileId,
    );

    if (existingPlanError || !existingPlan || existingPlan.id !== planId) {
      return { ok: false, error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." } };
    }

    const updateResult = await updatePlanWithNextVersion({
      expectedVersionNumber: existingPlan.version_number,
      planId,
      profileId: context.profileId,
      serviceClient: context.serviceClient,
      values: {
        ...payload,
        version_type: "self_updated",
        change_reason: "목실기 기본 정보 수정",
        submitted_at: null,
        approved_at: null,
        approved_by_profile_id: null,
      },
    });

    if (!updateResult.ok) {
      return { ok: false, error: { code: "SAVE_FAILED", message: "목실기를 저장할 수 없습니다." } };
    }

    const updatedPlan = updateResult.plan;
    const nextVersionNumber = updatedPlan.version_number;

    // 기존 plan은 조회 시점(getMyMoksilgi)에 기본 영역이 이미 보장되므로 ensureDefaultAreas를 생략한다.
    await createCurrentPlanVersionSnapshot({
      changeReason: "목실기 기본 정보 수정",
      knownPlan: updatedPlan,
      planId: updatedPlan.id,
      profileId: context.profileId,
      serviceClient: context.serviceClient,
      versionNumber: nextVersionNumber,
    });
    return { ok: true, planId: updatedPlan.id };
  }

  const insertPayload: InsertDto<"moksilgi_plans"> = {
    ...payload,
    profile_id: context.profileId,
    created_at: now,
    deleted_at: null,
  };
  const { data: createdPlan, error } = await planTable(context.serviceClient)
    .insert(insertPayload)
    .select("id")
    .single();

  if (error || !createdPlan) {
    return { ok: false, error: { code: "SAVE_FAILED", message: "목실기를 저장할 수 없습니다." } };
  }

  await ensureDefaultAreas(context.serviceClient, createdPlan.id);
  return { ok: true, planId: createdPlan.id };
}

export async function saveMyMoksilgiDetailGoal(
  formData: FormData,
): Promise<SaveMoksilgiResult> {
  const context = await getCurrentProfileContext();

  if (!context.ok) {
    return { ok: false, error: context.error };
  }

  const planId = normalizeString(formData.get("plan_id"));
  const areaId = normalizeString(formData.get("area_id"));
  const detailGoalId = normalizeString(formData.get("detail_goal_id"));
  const title = requiredText(formData.get("detail_title"), 300, "세부 목표 제목");
  const description = nullableText(formData.get("detail_description"), 3000, "세부 목표 설명");
  const annualTarget = nullableNumber(formData.get("annual_target"), "연간 목표량");
  const monthlyTarget = nullableNumber(formData.get("monthly_target"), "월 목표량");
  const unit = nullableText(formData.get("unit"), 40, "단위");

  if (!title.ok) {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: title.message },
    };
  }

  if (!description.ok) {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: description.message },
    };
  }

  if (!annualTarget.ok) {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: annualTarget.message },
    };
  }

  if (!monthlyTarget.ok) {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: monthlyTarget.message },
    };
  }

  if (!unit.ok) {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: unit.message },
    };
  }

  const measurementTypeValue = normalizeString(formData.get("measurement_type"));
  const measurementType = MEASUREMENT_TYPES.has(
    measurementTypeValue as MoksilgiMeasurementType,
  )
    ? (measurementTypeValue as MoksilgiMeasurementType)
    : "monthly_number";

  const { data: plan, error: planError } = await getOwnedPlan(
    context.serviceClient,
    context.profileId,
  );

  if (planError || !plan || plan.id !== planId || areaId.length === 0) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." },
    };
  }

  const { data: areas, error: areasError } = await areaTable(context.serviceClient)
    .select(AREA_SELECT)
    .eq("plan_id", plan.id)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true });

  if (
    areasError ||
    !(areas ?? []).some(
      (area) => area.id === areaId && !HIDDEN_AREA_KEYS.has(area.area_key),
    )
  ) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목표 영역을 찾을 수 없습니다." },
    };
  }

  const now = new Date().toISOString();
  const payload = {
    title: title.value,
    description: description.value,
    annual_target: annualTarget.value,
    monthly_target: monthlyTarget.value,
    unit: unit.value,
    measurement_type: measurementType,
    strategies_json: strategiesFromForm(formData) as unknown as NonNullable<Json>,
    updated_at: now,
  };

  if (detailGoalId.length > 0) {
    const { data: updatedGoal, error } = await detailGoalTable(context.serviceClient)
      .update(payload)
      .eq("id", detailGoalId)
      .eq("plan_id", plan.id)
      .eq("area_id", areaId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();

    if (error || !updatedGoal) {
      return { ok: false, error: { code: "SAVE_FAILED", message: "세부 목표를 저장할 수 없습니다." } };
    }

    await markPlanSelfUpdated({
      changeReason: "세부 목표 수정",
      plan,
      profileId: context.profileId,
      serviceClient: context.serviceClient,
    });
    return { ok: true, planId: plan.id };
  }

  const detailGoalsForArea = (await detailGoalTable(context.serviceClient)
    .select(DETAIL_GOAL_SELECT)
    .eq("plan_id", plan.id)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true })).data?.filter(
    (goal) => goal.area_id === areaId,
  ) ?? [];
  const insertPayload: InsertDto<"moksilgi_detail_goals"> = {
    ...payload,
    plan_id: plan.id,
    area_id: areaId,
    sort_order: detailGoalsForArea.length + 1,
    created_at: now,
    deleted_at: null,
  };
  const { data: createdGoal, error } = await detailGoalTable(context.serviceClient)
    .insert(insertPayload)
    .select("id")
    .single();

  if (error || !createdGoal) {
    return { ok: false, error: { code: "SAVE_FAILED", message: "세부 목표를 저장할 수 없습니다." } };
  }

  await markPlanSelfUpdated({
    changeReason: "세부 목표 추가",
    plan,
    profileId: context.profileId,
    serviceClient: context.serviceClient,
  });
  return { ok: true, planId: plan.id };
}

export async function deleteMyMoksilgiDetailGoal(
  formData: FormData,
): Promise<SaveMoksilgiResult> {
  const context = await getCurrentProfileContext();

  if (!context.ok) {
    return { ok: false, error: context.error };
  }

  const planId = normalizeString(formData.get("plan_id"));
  const areaId = normalizeString(formData.get("area_id"));
  const detailGoalId = normalizeString(formData.get("detail_goal_id"));

  if (detailGoalId.length === 0 || areaId.length === 0) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "세부 목표 정보를 찾을 수 없습니다." },
    };
  }

  const { data: plan, error: planError } = await getOwnedPlan(
    context.serviceClient,
    context.profileId,
  );

  if (planError || !plan || plan.id !== planId) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." },
    };
  }

  const { data: existingGoals, error: existingGoalsError } = await detailGoalTable(
    context.serviceClient,
  )
    .select(DETAIL_GOAL_SELECT)
    .eq("plan_id", plan.id)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true });

  const targetGoal = existingGoalsError
    ? undefined
    : existingGoals?.find(
        (goal) => goal.id === detailGoalId && goal.area_id === areaId,
      );

  if (!targetGoal) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "세부 목표를 찾을 수 없습니다." },
    };
  }

  const now = new Date().toISOString();
  // RETURNING(.select())을 요청하면 업데이트된 새 행이 SELECT 정책(deleted_at IS NULL)을
  // 더 이상 만족하지 않아 Postgres가 "new row violates row-level security policy" 에러로
  // UPDATE 전체를 롤백한다. RETURNING 없이 실행해야 소프트 삭제가 실제로 반영된다.
  const { error } = await detailGoalTable(context.serviceClient)
    .update({ deleted_at: now, updated_at: now })
    .eq("id", detailGoalId)
    .eq("plan_id", plan.id)
    .eq("area_id", areaId)
    .is("deleted_at", null);

  if (error) {
    console.error("[MOKSILGI_DETAIL_GOAL_DELETE_FAILED]", {
      detailGoalId,
      planId: plan.id,
      areaId,
      error,
    });
    return {
      ok: false,
      error: { code: "SAVE_FAILED", message: "세부 목표를 삭제할 수 없습니다." },
    };
  }

  await markPlanSelfUpdated({
    changeReason: "세부 목표 삭제",
    plan,
    profileId: context.profileId,
    serviceClient: context.serviceClient,
  });
  return { ok: true, planId: plan.id };
}

// 목표 영역 이름·설명이 기본값(영적/지적/육체적/사회적)과 다르면 사용자가 직접 정한 영역이다.
// 내부 area_key와 집계 기준은 그대로 두고 화면에 보이는 이름만 바꾼다.
export function isCustomMoksilgiArea(
  area: Pick<MoksilgiGoalArea, "area_key" | "area_title" | "area_subtitle">,
): boolean {
  const defaults = DEFAULT_AREAS.find((item) => item.area_key === area.area_key);

  if (!defaults) {
    return false;
  }

  return (
    area.area_title !== defaults.area_title ||
    (area.area_subtitle ?? "") !== defaults.area_subtitle
  );
}

export async function saveMyMoksilgiAreaLabel(
  formData: FormData,
): Promise<SaveMoksilgiResult> {
  const context = await getCurrentProfileContext();

  if (!context.ok) {
    return { ok: false, error: context.error };
  }

  const planId = normalizeString(formData.get("plan_id"));
  const areaId = normalizeString(formData.get("area_id"));
  const shouldReset = normalizeString(formData.get("reset")) === "1";

  const { data: plan, error: planError } = await getOwnedPlan(
    context.serviceClient,
    context.profileId,
  );

  if (planError || !plan || plan.id !== planId || areaId.length === 0) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." },
    };
  }

  const { data: areas, error: areasError } = await areaTable(context.serviceClient)
    .select(AREA_SELECT)
    .eq("plan_id", plan.id)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true });

  const area = (areas ?? []).find(
    (item) => item.id === areaId && !HIDDEN_AREA_KEYS.has(item.area_key),
  );
  const defaults = area
    ? DEFAULT_AREAS.find((item) => item.area_key === area.area_key)
    : undefined;

  if (areasError || !area || !defaults) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목표 영역을 찾을 수 없습니다." },
    };
  }

  let nextTitle = defaults.area_title;
  let nextSubtitle: string | null = defaults.area_subtitle;

  if (!shouldReset) {
    const title = requiredText(formData.get("area_title"), 40, "영역 이름");
    const subtitle = nullableText(formData.get("area_subtitle"), 200, "영역 설명");

    if (!title.ok) {
      return { ok: false, error: { code: "VALIDATION_FAILED", message: title.message } };
    }

    if (!subtitle.ok) {
      return { ok: false, error: { code: "VALIDATION_FAILED", message: subtitle.message } };
    }

    nextTitle = title.value;
    nextSubtitle = subtitle.value;
  }

  if (area.area_title === nextTitle && (area.area_subtitle ?? null) === nextSubtitle) {
    return { ok: true, planId: plan.id };
  }

  const { data: updatedArea, error } = await areaTable(context.serviceClient)
    .update({
      area_title: nextTitle,
      area_subtitle: nextSubtitle,
      updated_at: new Date().toISOString(),
    })
    .eq("id", area.id)
    .eq("plan_id", plan.id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error || !updatedArea) {
    return {
      ok: false,
      error: { code: "SAVE_FAILED", message: "목표 영역 이름을 저장할 수 없습니다." },
    };
  }

  await markPlanSelfUpdated({
    changeReason: shouldReset ? "목표 영역 이름 기본값 복원" : "목표 영역 이름 수정",
    plan,
    profileId: context.profileId,
    serviceClient: context.serviceClient,
  });
  return { ok: true, planId: plan.id };
}

export type MoksilgiAreaTemplateOption = Pick<
  MoksilgiAreaTemplate,
  "id" | "name" | "description" | "areas"
>;

// 관리자가 만든 영역 양식 중 코치이에게 보이도록 켠 것만 돌려준다.
export async function getActiveMoksilgiAreaTemplateOptions(): Promise<MoksilgiAreaTemplateOption[]> {
  const { templates } = await getMoksilgiAreaTemplates();

  return templates
    .filter((template) => template.is_active)
    .map(({ id, name, description, areas }) => ({ id, name, description, areas }));
}

/**
 * 영역 양식을 적용한다: 양식의 n번째 영역 이름·설명이 목표 n번 칸에 들어간다.
 * 양식에 없는 칸은 세부 목표가 없으면 숨기고(사용 안 함), 있으면 기본 이름으로 남긴다.
 * 양식에 있는 칸이 숨겨져 있었다면 다시 보이게 한다.
 * 세부 목표·기록·area_key·성취율 계산은 바뀌지 않는다.
 */
export async function applyMyMoksilgiAreaTemplate(
  formData: FormData,
): Promise<SaveMoksilgiResult> {
  const context = await getCurrentProfileContext();

  if (!context.ok) {
    return { ok: false, error: context.error };
  }

  const planId = normalizeString(formData.get("plan_id"));
  const templateId = normalizeString(formData.get("template_id"));
  const templates = await getActiveMoksilgiAreaTemplateOptions();
  const template = templates.find((item) => item.id === templateId);

  if (!template) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "적용할 영역 양식을 찾을 수 없습니다." },
    };
  }

  const { data: plan, error: planError } = await getOwnedPlan(
    context.serviceClient,
    context.profileId,
  );

  if (planError || !plan || plan.id !== planId) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." },
    };
  }

  const loaded = await loadAreaSlotsWithGoals(context.serviceClient, plan.id);

  if (!loaded.ok) {
    return {
      ok: false,
      error: { code: "MOKSILGI_QUERY_FAILED", message: "목표 영역을 불러올 수 없습니다." },
    };
  }

  const now = new Date().toISOString();
  // 바뀌는 영역을 먼저 모두 모은 뒤 한 번에 저장한다(중간 실패로 일부 칸만 바뀌지 않도록).
  const changedRows: AreaStateUpsertRow[] = [];

  for (const [index, slot] of loaded.slots.entries()) {
    const defaults = DEFAULT_AREAS[index];
    const current = slot.live ?? slot.hidden;
    if (!defaults || !current) {
      continue;
    }

    const templateArea = template.areas[index];
    let nextTitle = defaults.area_title;
    let nextSubtitle: string | null = defaults.area_subtitle;
    let nextDeletedAt: string | null = null;

    if (templateArea) {
      // 양식에 있는 칸: 이름을 바꾸고, 숨겨져 있었다면 다시 보이게 한다.
      nextTitle = templateArea.title;
      nextSubtitle = templateArea.subtitle;
    } else if (!slot.live) {
      // 양식에 없고 이미 숨긴 칸은 그대로 둔다.
      continue;
    } else if (!loaded.usedAreaIds.has(slot.live.id)) {
      // 양식에 없고 세부 목표도 없는 칸은 숨긴다(사용 안 함).
      nextDeletedAt = now;
    }
    // 양식에 없지만 세부 목표가 있는 칸은 기록을 지키기 위해 기본 이름으로 남겨 둔다.

    const unchanged =
      current.area_title === nextTitle &&
      (current.area_subtitle ?? null) === nextSubtitle &&
      (current.deleted_at === null) === (nextDeletedAt === null);

    if (unchanged) {
      continue;
    }

    changedRows.push({
      id: current.id,
      plan_id: plan.id,
      area_key: current.area_key,
      area_title: nextTitle,
      area_subtitle: nextSubtitle,
      sort_order: current.sort_order,
      deleted_at: nextDeletedAt,
      updated_at: now,
    });
  }

  if (changedRows.length > 0) {
    const { data: savedRows, error } = await areaStateTable(context.serviceClient)
      .upsert(changedRows, { onConflict: "id" })
      .select("id");

    if (error || (savedRows ?? []).length !== changedRows.length) {
      console.error("[MOKSILGI_AREA_TEMPLATE_APPLY_FAILED]", {
        planId: plan.id,
        expected: changedRows.length,
        saved: savedRows?.length ?? 0,
        error,
      });
      return {
        ok: false,
        error: {
          code: "SAVE_FAILED",
          // 오류가 나면 한 문장 전체가 취소되어 아무 칸도 바뀌지 않는다.
          message: error
            ? "영역 양식을 적용하지 못했습니다. 아무 칸도 바뀌지 않았으니 다시 시도해 주세요."
            : "영역 양식을 적용하지 못했습니다. 화면을 새로고침해 결과를 확인해 주세요.",
        },
      };
    }

    await markPlanSelfUpdated({
      changeReason: `목표 영역 양식 적용: ${template.name}`,
      plan,
      profileId: context.profileId,
      serviceClient: context.serviceClient,
    });
  }

  return { ok: true, planId: plan.id };
}

// 영역 칸(숨긴 것 포함)과 세부 목표가 있는 영역 id를 함께 읽는다.
async function loadAreaSlotsWithGoals(
  serviceClient: ServiceSupabaseClient,
  planId: string,
): Promise<{ ok: true; slots: AreaSlot[]; usedAreaIds: Set<string> } | { ok: false }> {
  const [areasResult, goalsResult] = await Promise.all([
    areaStateTable(serviceClient)
      .select(AREA_STATE_SELECT)
      .eq("plan_id", planId)
      .order("sort_order", { ascending: true }),
    detailGoalTable(serviceClient)
      .select(DETAIL_GOAL_SELECT)
      .eq("plan_id", planId)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
  ]);

  if (areasResult.error || goalsResult.error) {
    return { ok: false };
  }

  return {
    ok: true,
    slots: toAreaSlots(areasResult.data ?? []),
    usedAreaIds: new Set((goalsResult.data ?? []).map((goal) => goal.area_id)),
  };
}

/**
 * 목표 영역을 "사용 안 함"으로 숨기거나 다시 보이게 한다.
 * 숨기기는 deleted_at만 채우므로 area_key·성취율 계산 규칙은 바뀌지 않는다.
 * 세부 목표가 있는 영역은 숨길 수 없고, 보이는 영역은 하나 이상 남아야 한다.
 */
export async function setMyMoksilgiAreaVisibility(
  formData: FormData,
): Promise<SaveMoksilgiResult> {
  const context = await getCurrentProfileContext();

  if (!context.ok) {
    return { ok: false, error: context.error };
  }

  const planId = normalizeString(formData.get("plan_id"));
  const areaKey = normalizeString(formData.get("area_key"));
  const mode = normalizeString(formData.get("mode"));

  if (mode !== "hide" && mode !== "show") {
    return {
      ok: false,
      error: { code: "VALIDATION_FAILED", message: "요청을 처리할 수 없습니다." },
    };
  }

  const { data: plan, error: planError } = await getOwnedPlan(
    context.serviceClient,
    context.profileId,
  );

  if (planError || !plan || plan.id !== planId) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목실기 정보를 찾을 수 없습니다." },
    };
  }

  const loaded = await loadAreaSlotsWithGoals(context.serviceClient, plan.id);

  if (!loaded.ok) {
    return {
      ok: false,
      error: { code: "MOKSILGI_QUERY_FAILED", message: "목표 영역을 불러올 수 없습니다." },
    };
  }

  const slot = loaded.slots.find((item) => item.areaKey === areaKey);
  const target = mode === "hide" ? slot?.live : slot?.live ? null : slot?.hidden;

  if (!slot || !target) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "목표 영역을 찾을 수 없습니다." },
    };
  }

  if (mode === "hide") {
    if (loaded.usedAreaIds.has(target.id)) {
      return {
        ok: false,
        error: {
          code: "VALIDATION_FAILED",
          message: "세부 목표가 있는 영역은 숨길 수 없습니다. 세부 목표를 먼저 정리해 주세요.",
        },
      };
    }

    const liveCount = loaded.slots.filter((item) => item.live !== null).length;
    if (liveCount <= 1) {
      return {
        ok: false,
        error: { code: "VALIDATION_FAILED", message: "목표 영역은 하나 이상 남아 있어야 합니다." },
      };
    }
  }

  const now = new Date().toISOString();
  const { data: updatedArea, error } = await areaStateTable(context.serviceClient)
    .update({ deleted_at: mode === "hide" ? now : null, updated_at: now })
    .eq("id", target.id)
    .eq("plan_id", plan.id)
    .select("id")
    .maybeSingle();

  if (error || !updatedArea) {
    return {
      ok: false,
      error: { code: "SAVE_FAILED", message: "목표 영역을 저장할 수 없습니다." },
    };
  }

  await markPlanSelfUpdated({
    changeReason:
      mode === "hide"
        ? `목표 영역 숨기기: ${target.area_title}`
        : `목표 영역 다시 보이기: ${target.area_title}`,
    plan,
    profileId: context.profileId,
    serviceClient: context.serviceClient,
  });
  return { ok: true, planId: plan.id };
}

export const MOKSILGI_VERSION_TYPES = [
  "draft",
  "submitted",
  "approved",
  "self_updated",
  "review_requested",
] as const;

export type MoksilgiVersionType = (typeof MOKSILGI_VERSION_TYPES)[number];

export function isMoksilgiVersionType(value: unknown): value is MoksilgiVersionType {
  return (
    typeof value === "string" &&
    (MOKSILGI_VERSION_TYPES as readonly string[]).includes(value)
  );
}

export const MOKSILGI_VERSION_TYPE_LABELS: Record<MoksilgiVersionType, string> = {
  draft: "작성 중",
  submitted: "코치 검토 대기",
  approved: "코치 승인 완료",
  self_updated: "자기 업데이트",
  review_requested: "코치 재검토 요청",
};
