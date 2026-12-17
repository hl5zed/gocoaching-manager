import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { fetchAllByIdChunks, fetchAllPages } from "@/lib/supabase/fetch-in-chunks";
import { createApiPerformanceLogger } from "@/lib/performance";
import { BoundedTtlCache } from "@/lib/cache/bounded-ttl-cache";
import { InflightResults, type InflightLease } from "@/lib/cache/inflight-results";
import { buildMoksilgiExcelSummary } from "@/lib/coaching/moksilgi-excel-rates";
import {
  buildMoksilgiPeriodMonths,
  type MoksilgiPeriodMonth,
} from "@/lib/coaching/moksilgi-period";
import {
  DEFAULT_TIMEZONE,
  getCurrentMonthInTimezone,
  getCurrentYearInTimezone,
  getEffectiveTimezone,
} from "@/lib/timezone";
import type { ScopeType, Tables, UserRole } from "@/types/database";

const ALLOWED_ROLES = new Set<UserRole>([
  "coach_maker",
  "church_admin",
  "organization_admin",
  "country_admin",
  "super_admin",
]);
const BROAD_ACCESS_ROLES = new Set<UserRole>([
  "organization_admin",
  "country_admin",
  "super_admin",
]);
const MAX_DB_PREFILTER_PROFILE_IDS = 200;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const AFFILIATION_LOOKUP_CACHE_TTL_MS = 5 * 60 * 1000;
// 조회 조건마다 ID 조합 키가 생기므로 항목 수에 상한을 둔다.
const AFFILIATION_LOOKUP_CACHE_MAX_ENTRIES = 200;
// 페이지 이동 때 요약 카드 숫자를 위해 전체를 다시 계산하지 않도록 잠깐 저장해 둔다.
// 월 실적을 저장한 직후 최대 이 시간만큼 요약 숫자가 늦게 바뀔 수 있다(표 행은 매번 최신).
const PROGRESS_OVERVIEW_CACHE_TTL_MS = 60 * 1000;
const PROGRESS_OVERVIEW_CACHE_MAX_ENTRIES = 200;

type ServiceSupabaseClient = NonNullable<
  ReturnType<typeof createSupabaseServiceClient>["client"]
>;
type ProfileIdRow = { id: string };
type CurrentProfileRow = { id: string; timezone: string | null };
type CurrentRoleRow = {
  role: UserRole;
  scope_type: ScopeType;
  scope_id: string | null;
};

type ScopedRoleRow = CurrentRoleRow;

/**
 * 관계 조회 DB 함수(get_scoped_active_relationships, 0060)에 넘길 범위 목록.
 * 메모리 최종 판정(relationshipInPrefilterScope)에 쓰는 범위와 같다.
 */
function buildRelationshipScopes(roles: ScopedRoleRow[]) {
  return roles
    .filter((role) => role.scope_id && role.scope_type !== "global" && role.scope_type !== "coach")
    .map((role) => ({ scope_type: role.scope_type, scope_id: role.scope_id as string }));
}

function profileScopeFilter(role: ScopedRoleRow) {
  if (!role.scope_id) return null;

  switch (role.scope_type) {
    case "country":
      return `country_id.eq.${role.scope_id}`;
    case "region":
      return `region_id.eq.${role.scope_id}`;
    case "organization":
      return `organization_id.eq.${role.scope_id}`;
    case "church":
      return `church_id.eq.${role.scope_id}`;
    case "group":
      return `group_id.eq.${role.scope_id}`;
    case "cohort":
      return `cohort_id.eq.${role.scope_id}`;
    default:
      return null;
  }
}

/**
 * 목실기(목록·바로 보기·상세)에서 볼 수 있는 회원 profile id를 정한다. (2026-12-16 정책)
 * - 최고관리자 또는 global 범위 역할: 전체(null)
 * - 그 밖: 코치메이커·관리자 역할 범위(국가·지역·기관·교회·그룹·기수) 소속 회원
 *          + 본인이 직접 코치하는 활성 관계의 코치이
 * 코치이·코치 등 다른 역할의 범위는 쓰지 않는다.
 */
export async function resolveMoksilgiAccessibleProfileIds(
  serviceClient: ServiceSupabaseClient,
  profileId: string,
  roles: ScopedRoleRow[],
): Promise<{ ok: true; profileIds: string[] | null } | { ok: false }> {
  const managerRoles = roles.filter((role) => ALLOWED_ROLES.has(role.role));

  if (
    managerRoles.some((role) => role.role === "super_admin" || role.scope_type === "global")
  ) {
    return { ok: true, profileIds: null };
  }

  const scopeFilters = managerRoles
    .map(profileScopeFilter)
    .filter((value): value is string => value !== null);

  const [directResult, scopedResult] = await Promise.all([
    fetchAllPages<{ coachee_profile_id: string }>((from, to) =>
      serviceClient
        .from("coaching_relationships")
        .select("coachee_profile_id")
        .eq("coach_profile_id", profileId)
        .eq("status", "active")
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    scopeFilters.length > 0
      ? fetchAllPages<ProfileIdRow>((from, to) =>
          serviceClient
            .from("profiles")
            .select("id")
            .or(scopeFilters.join(","))
            .is("deleted_at", null)
            .order("id", { ascending: true })
            .range(from, to),
        )
      : Promise.resolve({ data: [] as ProfileIdRow[], error: null }),
  ]);

  if (directResult.error || scopedResult.error) {
    return { ok: false };
  }

  return {
    ok: true,
    profileIds: [
      ...new Set([
        ...(directResult.data ?? []).map((row) => row.coachee_profile_id),
        ...(scopedResult.data ?? []).map((row) => row.id),
      ]),
    ],
  };
}
type RelationshipRow = {
  id: string;
  coach_profile_id: string;
  coachee_profile_id: string;
  status: string;
  scope_type: ScopeType | null;
  scope_id: string | null;
};
type ProfileRow = Pick<
  Tables<"profiles">,
  | "id"
  | "display_name"
  | "full_name"
  | "email"
  | "country_id"
  | "region_id"
  | "organization_id"
  | "church_id"
  | "group_id"
  | "cohort_id"
  | "ministry_position"
  | "generation_number"
  | "primary_role"
>;
type CountryRow = Pick<Tables<"countries">, "id" | "name" | "code">;
type RegionRow = Pick<Tables<"regions">, "id" | "name">;
type OrganizationRow = Pick<Tables<"organizations">, "id" | "name">;
type ChurchRow = Pick<Tables<"churches">, "id" | "name">;
type GroupRow = Pick<Tables<"groups">, "id" | "name">;
type PlanRow = Pick<
  Tables<"moksilgi_plans">,
  | "id"
  | "profile_id"
  | "author_name"
  | "role_label"
  | "generation_label"
  | "region_name"
  | "team_name"
  | "updated_at"
  | "period_start"
  | "period_end"
>;
type SummaryRow = Pick<
  Tables<"moksilgi_monthly_summaries">,
  "plan_id" | "month" | "average_rate"
>;
type LookupQueryResult<TRow> = {
  data: TRow[];
  error: unknown;
};
const affiliationLookupCache = new BoundedTtlCache<Array<{ id: string }>>({
  maxEntries: AFFILIATION_LOOKUP_CACHE_MAX_ENTRIES,
  ttlMs: AFFILIATION_LOOKUP_CACHE_TTL_MS,
});

type ProgressOverviewCacheEntry = {
  expiresAt: number;
  averageRow: CoachMakerMoksilgiProgressAverageRow;
  overview: ReturnType<typeof buildProgressOverview>;
  upToCurrentRate: number;
};

const progressOverviewCache = new Map<string, ProgressOverviewCacheEntry>();
// 캐시가 비었을 때 같은 키의 요약 계산이 동시에 여러 번 돌지 않도록, 진행 중인 계산을 함께 쓴다.
const progressOverviewInflight = new InflightResults<ProgressOverviewCacheEntry>();

type ProgressOverviewLeaseHolder = {
  lease: InflightLease<ProgressOverviewCacheEntry> | null;
};

export type CoachMakerMoksilgiProgressFilters = {
  year: number;
  teamName?: string | null;
  regionName?: string | null;
  roleLabel?: string | null;
  generationLabel?: string | null;
  search?: string | null;
  page?: number | null;
  pageSize?: number | null;
};

export type CoachMakerMoksilgiProgressRow = {
  index: number;
  profile_id: string;
  plan_id: string;
  display_name: string | null;
  full_name: string | null;
  email: string | null;
  author_name: string | null;
  country_id: string | null;
  country_name: string | null;
  country_code: string | null;
  region_id: string | null;
  role_label: string | null;
  generation_label: string | null;
  generation_number: number | null;
  region_name: string | null;
  organization_id: string | null;
  organization_name: string | null;
  church_id: string | null;
  church_name: string | null;
  group_id: string | null;
  group_name: string | null;
  ministry_position: string | null;
  primary_role: UserRole | null;
  team_name: string | null;
  /** 기획안 기간 전체 개월 수(기간 없으면 12) — 월 성취율 환산 기준 */
  period_month_count: number;
  /** 선택 연도 중 기획안 기간 안에 드는 월 */
  period_months: number[];
  /** 선택 연도 중 기간 안에서 월 기록을 입력한 월(실적 0 포함) */
  recorded_months: number[];
  /** 기간 시작부터 이번 달까지(기간 안 월만, 빈 달은 0) 평균 */
  up_to_current_rate: number;
  month_1_rate: number;
  month_2_rate: number;
  month_3_rate: number;
  month_4_rate: number;
  month_5_rate: number;
  month_6_rate: number;
  month_7_rate: number;
  month_8_rate: number;
  month_9_rate: number;
  month_10_rate: number;
  month_11_rate: number;
  month_12_rate: number;
  cumulative_rate: number;
};

export type CoachMakerMoksilgiRelationshipProgressRow = {
  relationship_id: string;
  coach_profile_id: string;
  coachee_profile_id: string;
  coach_display_name: string | null;
  coach_full_name: string | null;
  coach_email: string | null;
  coachee_display_name: string | null;
  coachee_full_name: string | null;
  coachee_email: string | null;
  coachee_country_name: string | null;
  coachee_country_code: string | null;
  coachee_region_name: string | null;
  coachee_organization_name: string | null;
  coachee_church_name: string | null;
  coachee_group_name: string | null;
  coachee_ministry_position: string | null;
  coachee_generation_number: number | null;
  coachee_primary_role: UserRole | null;
  relationship_status: string;
  /** 코치이 기획안 기준 현재 월까지 평균(기획안 없으면 null) */
  coachee_up_to_current_rate: number | null;
  month_1_rate: number | null;
  month_2_rate: number | null;
  month_3_rate: number | null;
  month_4_rate: number | null;
  month_5_rate: number | null;
  month_6_rate: number | null;
  month_7_rate: number | null;
  month_8_rate: number | null;
  month_9_rate: number | null;
  month_10_rate: number | null;
  month_11_rate: number | null;
  month_12_rate: number | null;
};

export type CoachMakerMoksilgiProgressAverageRow = {
  month_1_rate: number;
  month_2_rate: number;
  month_3_rate: number;
  month_4_rate: number;
  month_5_rate: number;
  month_6_rate: number;
  month_7_rate: number;
  month_8_rate: number;
  month_9_rate: number;
  month_10_rate: number;
  month_11_rate: number;
  month_12_rate: number;
  cumulative_rate: number;
};

export type CoachMakerMoksilgiProgressPagination = {
  hasNext: boolean;
  hasPrevious: boolean;
  isPaginated: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  totalRows: number;
};

export type GetCoachMakerMoksilgiProgressErrorCode =
  | "UNAUTHORIZED"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_QUERY_FAILED"
  | "ROLES_QUERY_FAILED"
  | "ACCESS_DENIED"
  | "RELATIONSHIPS_QUERY_FAILED"
  | "MOKSILGI_QUERY_FAILED"
  | "PROFILES_QUERY_FAILED"
  | "SUMMARY_QUERY_FAILED";

export type GetCoachMakerMoksilgiProgressResult =
  | {
      data: {
        rows: CoachMakerMoksilgiProgressRow[];
        printRows: CoachMakerMoksilgiProgressRow[];
        printRelationshipRows: CoachMakerMoksilgiRelationshipProgressRow[];
        relationshipRows: CoachMakerMoksilgiRelationshipProgressRow[];
        averageRow: CoachMakerMoksilgiProgressAverageRow;
        overview: {
          careCounts: {
            attention: number;
            missing: number;
          };
          statusCounts: {
            completed: number;
            inProgress: number;
            notStarted: number;
          };
          totalRows: number;
        };
        pagination: CoachMakerMoksilgiProgressPagination;
        upToCurrentRate: number;
        year: number;
        timezone: string;
        scopeMode: "all" | "direct_coaching_relationships";
      };
      error: null;
    }
  | {
      data: null;
      error: {
        code: GetCoachMakerMoksilgiProgressErrorCode;
        message: string;
      };
    };

function getServiceClientResult():
  | { ok: true; serviceClient: ServiceSupabaseClient }
  | {
      ok: false;
      error: {
        code: "MOKSILGI_QUERY_FAILED";
        message: string;
      };
    } {
  const { client, error } = createSupabaseServiceClient();

  if (!client) {
    console.error("[COACH_MAKER_MOKSILGI_PROGRESS_SERVICE_CLIENT_UNAVAILABLE]", error);
    return {
      ok: false,
      error: {
        code: "MOKSILGI_QUERY_FAILED",
        message: "지금 전체 목실기 성취 현황을 불러올 수 없습니다.",
      },
    };
  }

  return { ok: true, serviceClient: client };
}

function validateYear(year: number) {
  return Number.isInteger(year) && year >= 2000 && year <= 2100;
}

function safeText(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function escapeIlikePattern(value: string) {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function buildIlikePattern(value: string | null | undefined) {
  const normalized = safeText(value);
  return normalized ? `%${escapeIlikePattern(normalized)}%` : null;
}

function buildPostgrestOrIlikePattern(value: string | null | undefined) {
  const normalized = safeText(value);
  if (!normalized || /[(),]/.test(normalized)) return null;
  return `%${escapeIlikePattern(normalized)}%`;
}

function profileIdCondition(profileIds: string[]) {
  return `profile_id.in.(${profileIds.join(",")})`;
}

function columnOrProfileCondition(
  column: string,
  pattern: string,
  profileIds: string[] | null,
) {
  const conditions = [`${column}.ilike.${pattern}`];

  if (profileIds && profileIds.length > 0) {
    conditions.push(profileIdCondition(profileIds));
  }

  return conditions.join(",");
}

function parseGenerationFilter(value: string | null | undefined) {
  const normalized = safeText(value);
  if (!normalized) return null;

  const match = normalized.match(/\d+/);
  if (!match) return null;

  const generation = Number.parseInt(match[0], 10);
  return Number.isInteger(generation) && generation > 0 ? generation : null;
}

function safeNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function uniqueNonNull(values: Array<string | null | undefined>) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function uniqueSortedNonNull(values: Array<string | null | undefined>) {
  return uniqueNonNull(values).sort();
}

function mapById<TRow extends { id: string }>(rows: TRow[]) {
  return new Map(rows.map((row) => [row.id, row]));
}

function getProfileScopeValue(profile: ProfileRow | undefined, scopeType: ScopeType) {
  switch (scopeType) {
    case "country":
      return profile?.country_id ?? null;
    case "region":
      return profile?.region_id ?? null;
    case "organization":
      return profile?.organization_id ?? null;
    case "church":
      return profile?.church_id ?? null;
    case "group":
      return profile?.group_id ?? null;
    case "cohort":
      return profile?.cohort_id ?? null;
    default:
      return null;
  }
}

/**
 * broad(전체 접근 아님) 경로의 DB 사전 필터와 같은 의미로 관계를 최종 판정한다.
 * 사전 필터가 꺼지는 경우(스코프 200명 초과, 조회 오류)에도 범위 밖 관계가 섞이지 않게 한다.
 * scopeRoles는 scope_id가 있고 global/coach가 아닌 역할만 담겨 있어야 한다.
 */
function relationshipInPrefilterScope(
  relationship: RelationshipRow,
  profilesById: Map<string, ProfileRow>,
  scopeRoles: ScopedRoleRow[],
) {
  const coach = profilesById.get(relationship.coach_profile_id);
  const coachee = profilesById.get(relationship.coachee_profile_id);

  return scopeRoles.some(
    (role) =>
      (relationship.scope_type === role.scope_type &&
        relationship.scope_id === role.scope_id) ||
      getProfileScopeValue(coach, role.scope_type) === role.scope_id ||
      getProfileScopeValue(coachee, role.scope_type) === role.scope_id,
  );
}

async function getCachedLookupRows<TRow extends { id: string }>(
  kind: string,
  ids: string[],
  loadRows: (lookupIds: string[]) => Promise<{
    data: TRow[] | null;
    error: unknown;
  }>,
): Promise<LookupQueryResult<TRow>> {
  const lookupIds = uniqueSortedNonNull(ids);

  if (lookupIds.length === 0) {
    return { data: [], error: null };
  }

  const cacheKey = `${kind}:${lookupIds.join(",")}`;
  const cached = affiliationLookupCache.get(cacheKey);

  if (cached) {
    return { data: cached as TRow[], error: null };
  }

  const { data, error } = await loadRows(lookupIds);

  if (error) {
    return { data: [], error };
  }

  const rows = data ?? [];

  // Affiliation data is editable in admin settings; this short server cache can delay
  // reflecting those edits for up to AFFILIATION_LOOKUP_CACHE_TTL_MS.
  affiliationLookupCache.set(cacheKey, rows);

  return { data: rows, error: null };
}

function limitedProfileIds(rows: ProfileIdRow[] | null) {
  if (!rows) return [];
  if (rows.length > MAX_DB_PREFILTER_PROFILE_IDS) return null;
  return rows.map((row) => row.id);
}

async function getProfileIdsBySearch(
  serviceClient: ServiceSupabaseClient,
  search: string | null | undefined,
) {
  const pattern = buildPostgrestOrIlikePattern(search);
  if (!pattern) return null;

  const { data, error } = await serviceClient
    .from("profiles")
    .select("id")
    .or(
      [
        `display_name.ilike.${pattern}`,
        `full_name.ilike.${pattern}`,
        `email.ilike.${pattern}`,
      ].join(","),
    )
    .is("deleted_at", null)
    .limit(MAX_DB_PREFILTER_PROFILE_IDS + 1);

  if (error) {
    console.error("[COACH_MAKER_MOKSILGI_PROGRESS_SEARCH_PREFILTER_FAILED]", error);
    return null;
  }

  return limitedProfileIds((data ?? []) as ProfileIdRow[]);
}

async function getProfileIdsByGeneration(
  serviceClient: ServiceSupabaseClient,
  generationLabel: string | null | undefined,
) {
  const generation = parseGenerationFilter(generationLabel);
  if (!generation) return null;

  const { data, error } = await serviceClient
    .from("profiles")
    .select("id")
    .eq("generation_number", generation)
    .is("deleted_at", null)
    .limit(MAX_DB_PREFILTER_PROFILE_IDS + 1);

  if (error) {
    console.error("[COACH_MAKER_MOKSILGI_PROGRESS_GENERATION_PREFILTER_FAILED]", error);
    return null;
  }

  return limitedProfileIds((data ?? []) as ProfileIdRow[]);
}

async function getProfileIdsByRegionName(
  serviceClient: ServiceSupabaseClient,
  regionName: string | null | undefined,
) {
  const pattern = buildIlikePattern(regionName);
  if (!pattern) return null;

  const { data: regions, error: regionsError } = await serviceClient
    .from("regions")
    .select("id")
    .ilike("name", pattern)
    .limit(MAX_DB_PREFILTER_PROFILE_IDS + 1);

  if (regionsError) {
    console.error("[COACH_MAKER_MOKSILGI_PROGRESS_REGION_PREFILTER_FAILED]", regionsError);
    return null;
  }

  const regionIds = uniqueNonNull(
    ((regions ?? []) as Array<{ id: string }>).map((region) => region.id),
  );
  if (regionIds.length === 0) return [];
  if (regionIds.length > MAX_DB_PREFILTER_PROFILE_IDS) return null;

  const { data: profiles, error: profilesError } = await serviceClient
    .from("profiles")
    .select("id")
    .in("region_id", regionIds)
    .is("deleted_at", null)
    .limit(MAX_DB_PREFILTER_PROFILE_IDS + 1);

  if (profilesError) {
    console.error(
      "[COACH_MAKER_MOKSILGI_PROGRESS_REGION_PROFILE_PREFILTER_FAILED]",
      profilesError,
    );
    return null;
  }

  return limitedProfileIds((profiles ?? []) as ProfileIdRow[]);
}

async function buildDbPrefilters(
  serviceClient: ServiceSupabaseClient,
  filters: CoachMakerMoksilgiProgressFilters,
) {
  const [searchProfileIds, generationProfileIds, regionProfileIds] =
    await Promise.all([
      getProfileIdsBySearch(serviceClient, filters.search),
      getProfileIdsByGeneration(serviceClient, filters.generationLabel),
      getProfileIdsByRegionName(serviceClient, filters.regionName),
    ]);

  return {
    searchProfileIds,
    generationProfileIds,
    regionProfileIds,
  };
}

type PlansDbPrefilters = Awaited<ReturnType<typeof buildDbPrefilters>>;

type PlansFilterableQuery = {
  in: (column: string, values: string[]) => PlansFilterableQuery;
  neq: (column: string, value: string) => PlansFilterableQuery;
  ilike: (column: string, pattern: string) => PlansFilterableQuery;
  or: (filters: string) => PlansFilterableQuery;
};

function applyMoksilgiPlansFiltersToQuery<T extends PlansFilterableQuery>(
  plansQuery: T,
  options: {
    accessibleProfileIds: string[] | null;
    dbPrefilters: PlansDbPrefilters;
    teamNamePattern: string | null;
    roleLabelPattern: string | null;
    regionNamePattern: string | null;
    generationLabelPattern: string | null;
    searchPattern: string | null;
  },
): T {
  // 보관(archived)된 기획안은 진행현황에서 뺀다. 같은 회원의 예전 기획안이 두 번째 줄로 나오지 않게 한다.
  let q: PlansFilterableQuery = plansQuery.neq("status", "archived");

  if (options.accessibleProfileIds) {
    q = q.in("profile_id", options.accessibleProfileIds);
  }

  if (options.teamNamePattern) {
    q = q.ilike("team_name", options.teamNamePattern);
  }

  if (options.roleLabelPattern) {
    q = q.ilike("role_label", options.roleLabelPattern);
  }

  if (options.regionNamePattern && options.dbPrefilters.regionProfileIds !== null) {
    q = q.or(
      columnOrProfileCondition(
        "region_name",
        options.regionNamePattern,
        options.dbPrefilters.regionProfileIds,
      ),
    );
  }

  if (options.generationLabelPattern && options.dbPrefilters.generationProfileIds !== null) {
    q = q.or(
      columnOrProfileCondition(
        "generation_label",
        options.generationLabelPattern,
        options.dbPrefilters.generationProfileIds,
      ),
    );
  }

  if (options.searchPattern && options.dbPrefilters.searchProfileIds !== null) {
    q = q.or(
      columnOrProfileCondition(
        "author_name",
        options.searchPattern,
        options.dbPrefilters.searchProfileIds,
      ),
    );
  }

  return q as T;
}

function average(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function normalizePagination(filters: CoachMakerMoksilgiProgressFilters) {
  const isPaginated = filters.page !== undefined || filters.pageSize !== undefined;
  const page = Number.isInteger(filters.page) && (filters.page ?? 0) > 0
    ? filters.page ?? 1
    : 1;
  const requestedPageSize =
    Number.isInteger(filters.pageSize) && (filters.pageSize ?? 0) > 0
      ? filters.pageSize ?? DEFAULT_PAGE_SIZE
      : DEFAULT_PAGE_SIZE;

  return {
    isPaginated,
    page,
    pageSize: Math.min(requestedPageSize, MAX_PAGE_SIZE),
  };
}

function buildPaginationMeta({
  isPaginated,
  page,
  pageSize,
  totalRows,
}: {
  isPaginated: boolean;
  page: number;
  pageSize: number;
  totalRows: number;
}) {
  const totalPages = isPaginated
    ? Math.max(1, Math.ceil(totalRows / pageSize))
    : 1;
  const safePage = isPaginated ? Math.min(page, totalPages) : 1;

  return {
    hasNext: isPaginated && safePage < totalPages,
    hasPrevious: isPaginated && safePage > 1,
    isPaginated,
    page: safePage,
    pageSize,
    totalPages,
    totalRows,
  };
}

function monthKey(month: number) {
  return `month_${month}_rate` as keyof CoachMakerMoksilgiProgressAverageRow;
}

function emptyAverageRow(): CoachMakerMoksilgiProgressAverageRow {
  return {
    month_1_rate: 0,
    month_2_rate: 0,
    month_3_rate: 0,
    month_4_rate: 0,
    month_5_rate: 0,
    month_6_rate: 0,
    month_7_rate: 0,
    month_8_rate: 0,
    month_9_rate: 0,
    month_10_rate: 0,
    month_11_rate: 0,
    month_12_rate: 0,
    cumulative_rate: 0,
  };
}

function calculateAverageRow(rows: CoachMakerMoksilgiProgressRow[]) {
  if (rows.length === 0) return emptyAverageRow();

  const averageRow = emptyAverageRow();
  const monthSums = Array.from({ length: 12 }, () => 0);
  let cumulativeSum = 0;

  for (const row of rows) {
    for (let month = 1; month <= 12; month += 1) {
      monthSums[month - 1] += safeNumber(row[monthKey(month)]);
    }

    cumulativeSum += safeNumber(row.cumulative_rate);
  }

  for (let month = 1; month <= 12; month += 1) {
    averageRow[monthKey(month)] = monthSums[month - 1] / rows.length;
  }

  averageRow.cumulative_rate = cumulativeSum / rows.length;

  return averageRow;
}

function buildProgressSummary(rows: CoachMakerMoksilgiProgressRow[]) {
  const averageRow = calculateAverageRow(rows);

  return {
    averageRow,
    // 회원마다 기획안 기간이 달라 월 평균 행이 아니라 회원별 현재 월까지 평균을 평균한다.
    upToCurrentRate: average(rows.map((row) => safeNumber(row.up_to_current_rate))),
  };
}

function getCurrentMonthCutoff(year: number, timezone: string) {
  const currentYear = getCurrentYearInTimezone(timezone);

  if (year < currentYear) return 12;
  if (year > currentYear) return 0;
  return getCurrentMonthInTimezone(timezone);
}

type PlanPeriodInfo = {
  /** 기획안 기간 전체(연도 걸침 포함) */
  allMonths: MoksilgiPeriodMonth[];
  /** 선택 연도 중 기간 안 월 */
  monthsInYear: number[];
};

/** 기획안 기간. 기간이 없거나 잘못되면 선택 연도 1~12월(예전 방식)로 본다. */
function getPlanPeriodInfo(
  plan: Pick<PlanRow, "period_start" | "period_end">,
  year: number,
): PlanPeriodInfo {
  const planMonths = buildMoksilgiPeriodMonths(plan.period_start, plan.period_end);
  const allMonths =
    planMonths.length > 0
      ? planMonths
      : buildMoksilgiPeriodMonths(`${year}-01-01`, `${year}-12-31`);

  return {
    allMonths,
    monthsInYear: allMonths.filter((item) => item.year === year).map((item) => item.month),
  };
}

/** 기간 시작부터 이번 달까지(선택 연도, 기간 안 월만) 월 성취율 평균. 빈 달은 0. */
function calculatePeriodUpToCurrentRate(
  monthRates: number[],
  monthsInYear: number[],
  year: number,
  timezone: string,
) {
  const cutoff = getCurrentMonthCutoff(year, timezone);
  const months = monthsInYear.filter((month) => month <= cutoff);
  if (months.length === 0) return 0;

  return average(months.map((month) => safeNumber(monthRates[month - 1])));
}

function calculateRowUpToCurrentRate(row: CoachMakerMoksilgiProgressRow) {
  return safeNumber(row.up_to_current_rate);
}

function hasProgressInput(row: CoachMakerMoksilgiProgressRow) {
  for (let month = 1; month <= 12; month += 1) {
    if (safeNumber(row[monthKey(month)]) > 0) {
      return true;
    }
  }

  return safeNumber(row.cumulative_rate) > 0;
}

function buildProgressOverview(rows: CoachMakerMoksilgiProgressRow[]) {
  const overview = {
    careCounts: {
      attention: 0,
      missing: 0,
    },
    statusCounts: {
      completed: 0,
      inProgress: 0,
      notStarted: 0,
    },
    totalRows: rows.length,
  };

  for (const row of rows) {
    const cumulativeRate = safeNumber(row.cumulative_rate);

    if (cumulativeRate >= 100) {
      overview.statusCounts.completed += 1;
    } else if (cumulativeRate > 0) {
      overview.statusCounts.inProgress += 1;
    } else {
      overview.statusCounts.notStarted += 1;
    }

    if (!hasProgressInput(row)) {
      overview.careCounts.missing += 1;
    } else if (calculateRowUpToCurrentRate(row) < 50) {
      overview.careCounts.attention += 1;
    }
  }

  return overview;
}

function matchesTextFilter(value: string | null, filter: string | null | undefined) {
  const normalizedFilter = safeText(filter)?.toLowerCase();
  if (!normalizedFilter) return true;

  return (value ?? "").toLowerCase().includes(normalizedFilter);
}

function matchesSearchFilter(
  row: CoachMakerMoksilgiProgressRow,
  search: string | null | undefined,
) {
  const normalizedSearch = safeText(search)?.toLowerCase();
  if (!normalizedSearch) return true;

  return [
    row.author_name,
    row.display_name,
    row.full_name,
    row.email,
  ].some((value) => (value ?? "").toLowerCase().includes(normalizedSearch));
}

function applyFilters(
  rows: CoachMakerMoksilgiProgressRow[],
  filters: CoachMakerMoksilgiProgressFilters,
) {
  return rows
    .filter((row) => matchesTextFilter(row.team_name, filters.teamName))
    .filter((row) => matchesTextFilter(row.region_name, filters.regionName))
    .filter((row) => matchesTextFilter(row.role_label, filters.roleLabel))
    .filter((row) => matchesTextFilter(row.generation_label, filters.generationLabel))
    .filter((row) => matchesSearchFilter(row, filters.search))
    .map((row, index) => ({ ...row, index: index + 1 }));
}

function buildProgressRows({
  filters,
  lookups,
  planRows,
  profilesById,
  selectedYear,
  summariesByPlanId,
  timezone,
}: {
  filters: CoachMakerMoksilgiProgressFilters;
  lookups: {
    churches: Map<string, ChurchRow>;
    countries: Map<string, CountryRow>;
    groups: Map<string, GroupRow>;
    organizations: Map<string, OrganizationRow>;
    regions: Map<string, RegionRow>;
  };
  planRows: PlanRow[];
  profilesById: Map<string, ProfileRow>;
  selectedYear: number;
  summariesByPlanId: Map<string, SummaryRow[]>;
  timezone: string;
}) {
  return applyFilters(
    planRows.map((plan, index) =>
      buildRow(
        plan,
        profilesById.get(plan.profile_id),
        lookups,
        summariesByPlanId.get(plan.id) ?? [],
        index + 1,
        selectedYear,
        timezone,
      ),
    ),
    { ...filters, year: selectedYear },
  );
}

function buildPrintRows(rows: CoachMakerMoksilgiProgressRow[]) {
  return rows;
}

function buildTableRows(
  rows: CoachMakerMoksilgiProgressRow[],
  pagination: Pick<CoachMakerMoksilgiProgressPagination, "isPaginated" | "page" | "pageSize">,
) {
  if (!pagination.isPaginated) {
    return rows;
  }

  const from = (pagination.page - 1) * pagination.pageSize;
  return rows.slice(from, from + pagination.pageSize);
}

function buildRow(
  plan: PlanRow,
  profile: ProfileRow | undefined,
  lookups: {
    churches: Map<string, ChurchRow>;
    countries: Map<string, CountryRow>;
    groups: Map<string, GroupRow>;
    organizations: Map<string, OrganizationRow>;
    regions: Map<string, RegionRow>;
  },
  summaries: SummaryRow[],
  index: number,
  year: number,
  timezone: string,
) {
  const monthRates = buildSafeMonthRates(summaries);
  const period = getPlanPeriodInfo(plan, year);
  const periodMonthCount = period.allMonths.length;
  const recordedMonths = [
    ...new Set(
      summaries
        .map((summary) => summary.month)
        .filter((month) => period.monthsInYear.includes(month)),
    ),
  ].sort((a, b) => a - b);

  return {
    index,
    profile_id: plan.profile_id,
    plan_id: plan.id,
    display_name: profile?.display_name ?? null,
    full_name: profile?.full_name ?? null,
    email: profile?.email ?? null,
    author_name: plan.author_name,
    country_id: profile?.country_id ?? null,
    country_name: profile?.country_id
      ? lookups.countries.get(profile.country_id)?.name ?? null
      : null,
    country_code: profile?.country_id
      ? lookups.countries.get(profile.country_id)?.code ?? null
      : null,
    region_id: profile?.region_id ?? null,
    role_label: plan.role_label,
    generation_label: profile?.generation_number
      ? `${profile.generation_number}세대`
      : plan.generation_label,
    generation_number: profile?.generation_number ?? null,
    region_name: profile?.region_id
      ? lookups.regions.get(profile.region_id)?.name ?? plan.region_name
      : plan.region_name,
    organization_id: profile?.organization_id ?? null,
    organization_name: profile?.organization_id
      ? lookups.organizations.get(profile.organization_id)?.name ?? null
      : null,
    church_id: profile?.church_id ?? null,
    church_name: profile?.church_id
      ? lookups.churches.get(profile.church_id)?.name ?? null
      : null,
    group_id: profile?.group_id ?? null,
    group_name: profile?.group_id
      ? lookups.groups.get(profile.group_id)?.name ?? plan.team_name
      : plan.team_name,
    ministry_position: profile?.ministry_position ?? null,
    primary_role: profile?.primary_role ?? null,
    team_name: plan.team_name,
    period_month_count: periodMonthCount,
    period_months: period.monthsInYear,
    recorded_months: recordedMonths,
    up_to_current_rate: calculatePeriodUpToCurrentRate(
      monthRates,
      period.monthsInYear,
      year,
      timezone,
    ),
    month_1_rate: monthRates[0],
    month_2_rate: monthRates[1],
    month_3_rate: monthRates[2],
    month_4_rate: monthRates[3],
    month_5_rate: monthRates[4],
    month_6_rate: monthRates[5],
    month_7_rate: monthRates[6],
    month_8_rate: monthRates[7],
    month_9_rate: monthRates[8],
    month_10_rate: monthRates[9],
    month_11_rate: monthRates[10],
    month_12_rate: monthRates[11],
    // 월 성취율은 기간 개월 수로 환산했으므로 합계 ÷ 개월 수 = 엑셀 총 달성률(선택 연도분)
    cumulative_rate:
      periodMonthCount > 0
        ? monthRates.reduce((sum, rate) => sum + rate, 0) / periodMonthCount
        : 0,
  } satisfies CoachMakerMoksilgiProgressRow;
}

/**
 * 엑셀 월 평균은 "기간 목표 대비 그 달 기여도"(8개월 기획안이면 완벽한 한 달 = 12.5%)이다.
 * 목록의 월 성취율·경고 기준(50%/80%)·완료 기준(누적 100%)을 유지하기 위해
 * 기획안 기간 개월 수를 곱해 "그 달 몫 대비"(100% = 계획한 한 달)로 환산한다.
 * (기간이 없으면 12개월로 본다.)
 * - 월 성취율 합계 ÷ 기간 개월 수(cumulative_rate) = 엑셀 총 달성률
 * - 현재 월까지 평균 = 기간 안 경과 월만의 평균(진도 대비 달성률)
 */

type ExcelAreaRow = Pick<Tables<"moksilgi_goal_areas">, "id" | "plan_id" | "area_key">;
type ExcelGoalRow = Pick<
  Tables<"moksilgi_detail_goals">,
  "id" | "plan_id" | "area_id" | "measurement_type" | "annual_target"
>;
type ExcelRecordRow = Pick<
  Tables<"moksilgi_monthly_records">,
  "plan_id" | "profile_id" | "detail_goal_id" | "month" | "actual_value"
>;

/**
 * 저장된 월별 요약 대신 실제 월 실적으로 엑셀 방식 월 성취율을 계산한다.
 * 반환 형태는 기존 SummaryRow와 같아서 아래 행/요약/개요 계산은 그대로 쓴다.
 */
async function loadExcelMonthlySummaries(
  serviceClient: ServiceSupabaseClient,
  plans: PlanRow[],
  year: number,
): Promise<{ data: SummaryRow[]; error: unknown }> {
  if (plans.length === 0) return { data: [], error: null };

  const planIds = plans.map((plan) => plan.id);
  const [areasResult, goalsResult, recordsResult] = await Promise.all([
    fetchAllByIdChunks<ExcelAreaRow>(planIds, (chunk, from, to) =>
      serviceClient
        .from("moksilgi_goal_areas")
        .select("id, plan_id, area_key")
        .in("plan_id", chunk)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllByIdChunks<ExcelGoalRow>(planIds, (chunk, from, to) =>
      serviceClient
        .from("moksilgi_detail_goals")
        .select("id, plan_id, area_id, measurement_type, annual_target")
        .in("plan_id", chunk)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllByIdChunks<ExcelRecordRow>(planIds, (chunk, from, to) =>
      serviceClient
        .from("moksilgi_monthly_records")
        .select("plan_id, profile_id, detail_goal_id, month, actual_value")
        .in("plan_id", chunk)
        .eq("year", year)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    ),
  ]);

  const error = areasResult.error ?? goalsResult.error ?? recordsResult.error;
  if (error) return { data: [], error };

  const groupByPlan = <TRow extends { plan_id: string }>(rows: TRow[]) => {
    const grouped = new Map<string, TRow[]>();
    for (const row of rows) {
      const current = grouped.get(row.plan_id) ?? [];
      current.push(row);
      grouped.set(row.plan_id, current);
    }
    return grouped;
  };
  const areasByPlan = groupByPlan(areasResult.data);
  const goalsByPlan = groupByPlan(goalsResult.data);
  const recordsByPlan = groupByPlan(recordsResult.data);
  const summaries: SummaryRow[] = [];

  for (const plan of plans) {
    // 기획안 소유자 본인의 기록만 계산한다(상세 화면과 같은 기준).
    const records = (recordsByPlan.get(plan.id) ?? []).filter(
      (record) => record.profile_id === plan.profile_id,
    );
    if (records.length === 0) continue;

    // 기획안 기간으로 계산한다(기간 밖 기록 제외 — 상세 화면과 같은 기준).
    const period = getPlanPeriodInfo(plan, year);
    const excel = buildMoksilgiExcelSummary({
      periodMonths: period.allMonths,
      areas: areasByPlan.get(plan.id) ?? [],
      goals: goalsByPlan.get(plan.id) ?? [],
      records: records.map((record) => ({
        detail_goal_id: record.detail_goal_id,
        year,
        month: record.month,
        actual_value: record.actual_value,
      })),
    });

    for (const row of excel.rows) {
      if (row.year !== year || !row.hasRecords) continue;
      summaries.push({
        plan_id: plan.id,
        month: row.month,
        average_rate: row.averageRate * period.allMonths.length,
      });
    }
  }

  return { data: summaries, error: null };
}

function buildSafeMonthRates(summaries: SummaryRow[]) {
  const monthRates: number[] = Array.from({ length: 12 }, () => 0);

  for (const summary of summaries) {
    const monthIndex = summary.month - 1;
    if (monthIndex < 0 || monthIndex >= monthRates.length) {
      continue;
    }

    if (
      typeof summary.average_rate === "number" &&
      Number.isFinite(summary.average_rate)
    ) {
      monthRates[monthIndex] = summary.average_rate;
    }
  }

  return monthRates;
}

function buildNullableMonthRates(summaries: SummaryRow[]) {
  const monthRates: Array<number | null> = Array.from({ length: 12 }, () => null);

  for (const summary of summaries) {
    const monthIndex = summary.month - 1;
    if (monthIndex < 0 || monthIndex >= monthRates.length) {
      continue;
    }

    if (
      typeof summary.average_rate === "number" &&
      Number.isFinite(summary.average_rate)
    ) {
      monthRates[monthIndex] = summary.average_rate;
    }
  }

  return monthRates;
}

function buildRelationshipProgressRows({
  profilesById,
  relationships,
  rowsByProfileId,
  summariesByPlanId,
}: {
  profilesById: Map<string, ProfileRow>;
  relationships: RelationshipRow[];
  rowsByProfileId: Map<string, CoachMakerMoksilgiProgressRow>;
  summariesByPlanId: Map<string, SummaryRow[]>;
}) {
  return relationships.map((relationship) => {
    const coacheeProgress = rowsByProfileId.get(relationship.coachee_profile_id);
    const summaries = coacheeProgress
      ? summariesByPlanId.get(coacheeProgress.plan_id) ?? []
      : [];
    const monthRates = buildNullableMonthRates(summaries);
    const coach = profilesById.get(relationship.coach_profile_id);
    const coachee = profilesById.get(relationship.coachee_profile_id);

    return {
      relationship_id: relationship.id,
      coach_profile_id: relationship.coach_profile_id,
      coachee_profile_id: relationship.coachee_profile_id,
      coach_display_name: coach?.display_name ?? null,
      coach_full_name: coach?.full_name ?? null,
      coach_email: coach?.email ?? null,
      coachee_display_name: coachee?.display_name ?? null,
      coachee_full_name: coachee?.full_name ?? null,
      coachee_email: coachee?.email ?? null,
      coachee_country_name: coacheeProgress?.country_name ?? null,
      coachee_country_code: coacheeProgress?.country_code ?? null,
      coachee_region_name: coacheeProgress?.region_name ?? null,
      coachee_organization_name: coacheeProgress?.organization_name ?? null,
      coachee_church_name: coacheeProgress?.church_name ?? null,
      coachee_group_name: coacheeProgress?.group_name ?? null,
      coachee_ministry_position: coacheeProgress?.ministry_position ?? null,
      coachee_generation_number: coacheeProgress?.generation_number ?? null,
      coachee_primary_role: coacheeProgress?.primary_role ?? null,
      relationship_status: relationship.status,
      coachee_up_to_current_rate: coacheeProgress?.up_to_current_rate ?? null,
      month_1_rate: monthRates[0],
      month_2_rate: monthRates[1],
      month_3_rate: monthRates[2],
      month_4_rate: monthRates[3],
      month_5_rate: monthRates[4],
      month_6_rate: monthRates[5],
      month_7_rate: monthRates[6],
      month_8_rate: monthRates[7],
      month_9_rate: monthRates[8],
      month_10_rate: monthRates[9],
      month_11_rate: monthRates[10],
      month_12_rate: monthRates[11],
    } satisfies CoachMakerMoksilgiRelationshipProgressRow;
  });
}

/**
 * 요약 캐시 키. 보는 사람·역할 범위·연도·시간대·서버 조회 조건이 모두 같을 때만 같은 숫자를 쓴다.
 * 페이지 번호·크기는 요약 숫자와 무관하므로 넣지 않는다.
 */
function buildProgressOverviewCacheKey({
  filters,
  profileId,
  roles,
  timezone,
  year,
}: {
  filters: CoachMakerMoksilgiProgressFilters;
  profileId: string;
  roles: ScopedRoleRow[];
  timezone: string;
  year: number;
}) {
  const roleKeys = roles
    .map((role) => `${role.role}:${role.scope_type}:${role.scope_id ?? ""}`)
    .sort();

  return JSON.stringify([
    profileId,
    roleKeys,
    year,
    timezone,
    filters.teamName ?? null,
    filters.regionName ?? null,
    filters.roleLabel ?? null,
    filters.generationLabel ?? null,
    filters.search ?? null,
  ]);
}

function getCachedProgressOverview(cacheKey: string) {
  const cached = progressOverviewCache.get(cacheKey);

  if (!cached) return null;

  if (cached.expiresAt <= Date.now()) {
    progressOverviewCache.delete(cacheKey);
    return null;
  }

  return cached;
}

function setCachedProgressOverview(
  cacheKey: string,
  entry: Omit<ProgressOverviewCacheEntry, "expiresAt">,
) {
  const now = Date.now();

  for (const [key, value] of progressOverviewCache) {
    if (value.expiresAt <= now) progressOverviewCache.delete(key);
  }

  // 상한을 넘으면 가장 먼저 넣은 항목부터 지운다(Map은 넣은 순서를 유지한다).
  while (progressOverviewCache.size >= PROGRESS_OVERVIEW_CACHE_MAX_ENTRIES) {
    const oldestKey = progressOverviewCache.keys().next().value;
    if (oldestKey === undefined) break;
    progressOverviewCache.delete(oldestKey);
  }

  const stored: ProgressOverviewCacheEntry = {
    ...entry,
    expiresAt: now + PROGRESS_OVERVIEW_CACHE_TTL_MS,
  };
  progressOverviewCache.set(cacheKey, stored);
  return stored;
}

export async function getCoachMakerMoksilgiProgress(
  filters: CoachMakerMoksilgiProgressFilters,
): Promise<GetCoachMakerMoksilgiProgressResult> {
  const overviewLeaseHolder: ProgressOverviewLeaseHolder = { lease: null };

  try {
    return await loadCoachMakerMoksilgiProgress(filters, overviewLeaseHolder);
  } finally {
    // 요약 계산을 맡았는데 중간에 오류·조기 반환으로 끝났으면, 기다리던 요청이 각자 계산하도록 풀어 준다.
    overviewLeaseHolder.lease?.settle(null);
  }
}

async function loadCoachMakerMoksilgiProgress(
  filters: CoachMakerMoksilgiProgressFilters,
  overviewLeaseHolder: ProgressOverviewLeaseHolder,
): Promise<GetCoachMakerMoksilgiProgressResult> {
  const perf = createApiPerformanceLogger("/coach-maker/moksilgi-progress");
  const requestedPagination = normalizePagination(filters);
  const selectedYear = validateYear(filters.year)
    ? filters.year
    : getCurrentYearInTimezone(DEFAULT_TIMEZONE);
  const session = await getSession();

  if (!session.user) {
    perf.mark("auth.session_missing");
    return {
      data: null,
      error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." },
    };
  }

  const supabase = await createSupabaseServerClient();
  const verifiedProfileId = await getVerifiedProfileId();

  const profileQuery = supabase
    .from("profiles")
    .select("id, timezone")
    .is("deleted_at", null)
    .eq("status", "active");
  const buildRolesQuery = (rolesProfileId: string) =>
    supabase
      .from("user_roles")
      .select("role, scope_type, scope_id")
      .eq("profile_id", rolesProfileId)
      .in("role", Array.from(ALLOWED_ROLES))
      .eq("status", "active")
      .eq("is_active", true)
      .is("deleted_at", null);

  // 미들웨어가 검증한 profile id가 있으면 profile과 roles를 동시에 조회한다.
  const [profileResult, earlyRolesResult] = await Promise.all([
    verifiedProfileId
      ? profileQuery.eq("id", verifiedProfileId).maybeSingle()
      : profileQuery.eq("auth_user_id", session.user.id).maybeSingle(),
    verifiedProfileId ? buildRolesQuery(verifiedProfileId) : Promise.resolve(null),
  ]);
  const { data: profile, error: profileError } = profileResult;

  perf.mark("auth.profile_lookup", profile ? 1 : 0);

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

  const profileRecord = profile as CurrentProfileRow;
  const profileId = profileRecord.id;
  const effectiveTimezone = getEffectiveTimezone(profileRecord.timezone);
  const { data: roles, error: rolesError } =
    earlyRolesResult ?? (await buildRolesQuery(profileId));

  perf.mark("auth.roles_lookup", roles?.length ?? 0);

  if (rolesError) {
    return {
      data: null,
      error: {
        code: "ROLES_QUERY_FAILED",
        message: "역할 정보를 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  const roleValues = ((roles ?? []) as CurrentRoleRow[]).map((role) => role.role);
  const hasAllowedRole = roleValues.some((role) => ALLOWED_ROLES.has(role));

  if (!hasAllowedRole) {
    perf.mark("auth.access_denied");
    return {
      data: null,
      error: {
        code: "ACCESS_DENIED",
        message: "코치메이커 권한이 없습니다.",
      },
    };
  }

  const serviceClientResult = getServiceClientResult();

  if (!serviceClientResult.ok) {
    perf.mark("service.service_client_unavailable");
    return { data: null, error: serviceClientResult.error };
  }

  const { serviceClient } = serviceClientResult;
  const hasBroadAccess = roleValues.some((role) => BROAD_ACCESS_ROLES.has(role));
  // 목실기 목록은 역할 범위(국가·기관·교회 등) 안의 회원 + 직접 코치하는 코치이로 제한한다.
  // 최고관리자·global 범위만 전체(null). 관계 표 범위는 아래 기존 기준을 그대로 쓴다.
  const accessResult = await resolveMoksilgiAccessibleProfileIds(
    serviceClient,
    profileId,
    (roles ?? []) as ScopedRoleRow[],
  );

  if (!accessResult.ok) {
    return {
      data: null,
      error: {
        code: "RELATIONSHIPS_QUERY_FAILED",
        message: "조회 범위를 확인하는 중 오류가 발생했습니다.",
      },
    };
  }

  let accessibleProfileIds: string[] | null = accessResult.profileIds;
  perf.mark("data.accessible_profiles", accessibleProfileIds?.length ?? -1);
  let activeRelationships: RelationshipRow[] = [];
  // broad 경로에서 전체 접근이 아닐 때만 설정. 관계 표를 메모리에서 최종 판정할 때 쓴다.
  let relationshipScopeRoles: ScopedRoleRow[] | null = null;

  if (!hasBroadAccess) {
    const { data: relationships, error: relationshipsError } =
      await fetchAllPages<RelationshipRow>((from, to) =>
        serviceClient
          .from("coaching_relationships")
          .select("id, coach_profile_id, coachee_profile_id, status, scope_type, scope_id")
          .eq("coach_profile_id", profileId)
          .eq("status", "active")
          .is("deleted_at", null)
          .order("id", { ascending: true })
          .range(from, to),
      );

    if (relationshipsError) {
      return {
        data: null,
        error: {
          code: "RELATIONSHIPS_QUERY_FAILED",
          message: "코칭 관계를 조회하는 중 오류가 발생했습니다.",
        },
      };
    }

    activeRelationships = (relationships ?? []) as RelationshipRow[];
    perf.mark("data.relationships_query", activeRelationships.length);

    if (accessibleProfileIds !== null && accessibleProfileIds.length === 0) {
      const averageRow = emptyAverageRow();
      const pagination = buildPaginationMeta({
        ...requestedPagination,
        totalRows: 0,
      });
      perf.mark("build.complete", 0);
      return {
        data: {
          rows: [],
          printRows: [],
          printRelationshipRows: [],
          relationshipRows: [],
          averageRow,
          overview: buildProgressOverview([]),
          pagination,
          upToCurrentRate: 0,
          year: selectedYear,
          timezone: effectiveTimezone,
          scopeMode: "direct_coaching_relationships",
        },
        error: null,
      };
    }
  } else {
    const scopeRoles = (roles ?? []) as ScopedRoleRow[];
    // super_admin 또는 global 스코프 역할이면 전체 관계 (coach-stats.ts와 같은 기준, 2026-11-23 정책 결정)
    const hasFullRelationshipAccess =
      roleValues.includes("super_admin") ||
      scopeRoles.some((role) => role.scope_type === "global");

    // 전체 범위가 아니면 범위 판정을 DB 함수(0060) 안에서 JOIN으로 처리해 담당 범위의 관계만 읽는다.
    // 범위 인원이 많아도 서비스 전체 관계를 읽지 않는다. 최종 판정은 프로필 로드 후 메모리에서 그대로 한다.
    const relationshipScopes = hasFullRelationshipAccess
      ? null
      : buildRelationshipScopes(scopeRoles);

    if (relationshipScopes !== null) {
      relationshipScopeRoles = scopeRoles.filter(
        (role) => role.scope_id && role.scope_type !== "global" && role.scope_type !== "coach",
      );
    }

    const { data: relationships, error: relationshipsError } =
      await fetchAllPages<RelationshipRow>((from, to) => {
        if (relationshipScopes !== null) {
          return serviceClient
            .rpc("get_scoped_active_relationships", { p_scopes: relationshipScopes })
            .select("id, coach_profile_id, coachee_profile_id, status, scope_type, scope_id")
            .order("id", { ascending: true })
            .range(from, to);
        }

        return serviceClient
          .from("coaching_relationships")
          .select("id, coach_profile_id, coachee_profile_id, status, scope_type, scope_id")
          .eq("status", "active")
          .is("deleted_at", null)
          .order("id", { ascending: true })
          .range(from, to);
      });

    if (relationshipsError) {
      return {
        data: null,
        error: {
          code: "RELATIONSHIPS_QUERY_FAILED",
          message: "코칭 관계를 조회하는 중 오류가 발생했습니다.",
        },
      };
    }

    activeRelationships = (relationships ?? []) as RelationshipRow[];
    perf.mark("data.relationships_query", activeRelationships.length);
  }

  // 범위 인원이 많으면 .in() 목록이 길어지므로 기획안이 있는 회원만 남긴다.
  // 서비스 전체 기획안을 읽지 않도록, 볼 수 있는 회원 목록을 DB 함수(0060)에 넘겨 그 안에서만 찾는다.
  if (accessibleProfileIds !== null && accessibleProfileIds.length > MAX_DB_PREFILTER_PROFILE_IDS) {
    const ownerCandidateIds = accessibleProfileIds;
    const { data: planOwners, error: planOwnersError } = await fetchAllPages<{
      profile_id: string;
    }>((from, to) =>
      serviceClient
        .rpc("get_moksilgi_plan_owner_ids", { p_profile_ids: ownerCandidateIds })
        .order("profile_id", { ascending: true })
        .range(from, to),
    );

    if (planOwnersError) {
      return {
        data: null,
        error: {
          code: "MOKSILGI_QUERY_FAILED",
          message: "목실기 정보를 조회하는 중 오류가 발생했습니다.",
        },
      };
    }

    const ownerIds = new Set(planOwners.map((row) => row.profile_id));
    accessibleProfileIds = accessibleProfileIds.filter((id) => ownerIds.has(id));
  }

  const dbPrefilters = await buildDbPrefilters(serviceClient, filters);
  perf.mark("prefilter.profile_ids");
  const teamNamePattern = buildIlikePattern(filters.teamName);
  const roleLabelPattern = buildIlikePattern(filters.roleLabel);
  const regionNamePattern = buildPostgrestOrIlikePattern(filters.regionName);
  const generationLabelPattern = buildPostgrestOrIlikePattern(filters.generationLabel);
  const searchPattern = buildPostgrestOrIlikePattern(filters.search);

  const plansFilterOptions = {
    accessibleProfileIds,
    dbPrefilters,
    teamNamePattern,
    roleLabelPattern,
    regionNamePattern,
    generationLabelPattern,
    searchPattern,
  };

  let planRows: PlanRow[] = [];
  let overviewPlanRows: PlanRow[] = [];
  let paginatedTotalRows: number | null = null;
  const overviewCacheKey = requestedPagination.isPaginated
    ? buildProgressOverviewCacheKey({
        filters,
        profileId,
        roles: (roles ?? []) as ScopedRoleRow[],
        timezone: effectiveTimezone,
        year: selectedYear,
      })
    : null;
  // 페이지 단위 요청에서 요약이 저장돼 있으면 전체 기획안 조회·전체 성취율 계산을 건너뛴다.
  let cachedOverview = overviewCacheKey ? getCachedProgressOverview(overviewCacheKey) : null;

  if (overviewCacheKey && !cachedOverview) {
    const inflightOverview = progressOverviewInflight.join(overviewCacheKey);

    if (inflightOverview) {
      // 같은 조건의 요약을 다른 요청이 계산 중이면 그 결과를 기다려 쓴다.
      // 그 계산이 실패하면(null) 이 요청이 직접 계산한다.
      const sharedOverview = await inflightOverview;
      perf.mark("cache.progress_overview_inflight", sharedOverview ? 1 : 0);
      if (sharedOverview) cachedOverview = sharedOverview;
    } else {
      overviewLeaseHolder.lease = progressOverviewInflight.lead(overviewCacheKey);
    }
  }
  perf.mark("cache.progress_overview", cachedOverview ? 1 : 0);

  if (requestedPagination.isPaginated) {
    const pageFrom = (requestedPagination.page - 1) * requestedPagination.pageSize;
    const pageTo = pageFrom + requestedPagination.pageSize - 1;
    const plansSelectQuery = () =>
      applyMoksilgiPlansFiltersToQuery(
        serviceClient
          .from("moksilgi_plans")
          .select(
            "id, profile_id, author_name, role_label, generation_label, region_name, team_name, updated_at, period_start, period_end",
          )
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id", { ascending: false }),
        plansFilterOptions,
      );

    const [{ count, error: countError }, plansPageResult, allPlansResult] =
      await Promise.all([
        applyMoksilgiPlansFiltersToQuery(
          serviceClient
            .from("moksilgi_plans")
            .select("id", { count: "exact", head: true })
            .is("deleted_at", null),
          plansFilterOptions,
        ),
        plansSelectQuery().range(pageFrom, pageTo),
        // 요약용 전체 목록: 1000행에서 잘리지 않도록 끝까지 페이징한다(정렬 마지막 키 id로 경계 안정).
        // 요약이 저장돼 있으면 읽지 않는다.
        cachedOverview
          ? Promise.resolve({ data: [] as PlanRow[], error: null })
          : fetchAllPages<PlanRow>((from, to) => plansSelectQuery().range(from, to)),
      ]);

    const { data: plans, error: plansError } = plansPageResult;
    const { data: allPlans, error: allPlansError } = allPlansResult;

    if (countError || plansError || allPlansError) {
      return {
        data: null,
        error: {
          code: "MOKSILGI_QUERY_FAILED",
          message: "목실기 정보를 조회하는 중 오류가 발생했습니다.",
        },
      };
    }

    planRows = (plans ?? []) as PlanRow[];
    // 요약이 저장돼 있으면 현재 페이지 기획안만 계산한다.
    overviewPlanRows = cachedOverview ? planRows : ((allPlans ?? []) as PlanRow[]);
    paginatedTotalRows = count ?? 0;
    perf.mark("data.plans_query", planRows.length);
    perf.mark("data.overview_plans_query", overviewPlanRows.length);
  } else {
    // 1000행에서 잘리지 않도록 끝까지 페이징한다(정렬 마지막 키 id로 경계 안정).
    const { data: plans, error: plansError } = await fetchAllPages<PlanRow>((from, to) =>
      applyMoksilgiPlansFiltersToQuery(
        serviceClient
          .from("moksilgi_plans")
          .select(
            "id, profile_id, author_name, role_label, generation_label, region_name, team_name, updated_at, period_start, period_end",
          )
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id", { ascending: false }),
        plansFilterOptions,
      ).range(from, to),
    );
    perf.mark("data.plans_query", plans?.length ?? 0);

    if (plansError) {
      return {
        data: null,
        error: {
          code: "MOKSILGI_QUERY_FAILED",
          message: "목실기 정보를 조회하는 중 오류가 발생했습니다.",
        },
      };
    }

    planRows = (plans ?? []) as PlanRow[];
    overviewPlanRows = planRows;
  }

  const profileIds = [
    ...new Set([
      ...overviewPlanRows.map((plan) => plan.profile_id),
      ...activeRelationships.flatMap((relationship) => [
        relationship.coach_profile_id,
        relationship.coachee_profile_id,
      ]),
    ]),
  ];
  const [profilesResult, summariesResult] = await Promise.all([
    fetchAllByIdChunks<ProfileRow>(profileIds, (chunk, from, to) =>
      serviceClient
        .from("profiles")
        .select(
          "id, display_name, full_name, email, country_id, region_id, organization_id, church_id, group_id, cohort_id, ministry_position, generation_number, primary_role",
        )
        .in("id", chunk)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    ),
    // 엑셀 목실기 성취표 방식: 저장된 요약 대신 월 실적에서 직접 계산한다.
    loadExcelMonthlySummaries(serviceClient, overviewPlanRows, selectedYear),
  ]);
  perf.mark(
    "data.profiles_summaries_query",
    (profilesResult.data?.length ?? 0) + (summariesResult.data?.length ?? 0),
  );

  if (profilesResult.error) {
    return {
      data: null,
      error: {
        code: "PROFILES_QUERY_FAILED",
        message: "프로필 정보를 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  if (summariesResult.error) {
    return {
      data: null,
      error: {
        code: "SUMMARY_QUERY_FAILED",
        message: "목실기 요약을 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  const profileRows = (profilesResult.data ?? []) as ProfileRow[];
  const countryIds = uniqueSortedNonNull(profileRows.map((profile) => profile.country_id));
  const regionIds = uniqueSortedNonNull(profileRows.map((profile) => profile.region_id));
  const organizationIds = uniqueSortedNonNull(
    profileRows.map((profile) => profile.organization_id),
  );
  const churchIds = uniqueSortedNonNull(profileRows.map((profile) => profile.church_id));
  const groupIds = uniqueSortedNonNull(profileRows.map((profile) => profile.group_id));
  const [
    countriesResult,
    regionsResult,
    organizationsResult,
    churchesResult,
    groupsResult,
  ] = await Promise.all([
    getCachedLookupRows<CountryRow>("countries", countryIds, async (lookupIds) => {
      const { data, error } = await serviceClient
        .from("countries")
        .select("id, name, code")
        .in("id", lookupIds);

      return { data: data as CountryRow[] | null, error };
    }),
    getCachedLookupRows<RegionRow>("regions", regionIds, async (lookupIds) => {
      const { data, error } = await serviceClient
        .from("regions")
        .select("id, name")
        .in("id", lookupIds);

      return { data: data as RegionRow[] | null, error };
    }),
    getCachedLookupRows<OrganizationRow>("organizations", organizationIds, async (lookupIds) => {
      const { data, error } = await serviceClient
        .from("organizations")
        .select("id, name")
        .in("id", lookupIds)
        .is("deleted_at", null);

      return { data: data as OrganizationRow[] | null, error };
    }),
    getCachedLookupRows<ChurchRow>("churches", churchIds, async (lookupIds) => {
      const { data, error } = await serviceClient
        .from("churches")
        .select("id, name")
        .in("id", lookupIds);

      return { data: data as ChurchRow[] | null, error };
    }),
    getCachedLookupRows<GroupRow>("groups", groupIds, async (lookupIds) => {
      const { data, error } = await serviceClient
        .from("groups")
        .select("id, name")
        .in("id", lookupIds)
        .is("deleted_at", null);

      return { data: data as GroupRow[] | null, error };
    }),
  ]);
  perf.mark(
    "lookup.affiliations_query",
    (countriesResult.data?.length ?? 0) +
      (regionsResult.data?.length ?? 0) +
      (organizationsResult.data?.length ?? 0) +
      (churchesResult.data?.length ?? 0) +
      (groupsResult.data?.length ?? 0),
  );

  const lookupError =
    countriesResult.error ??
    regionsResult.error ??
    organizationsResult.error ??
    churchesResult.error ??
    groupsResult.error;

  if (lookupError) {
    return {
      data: null,
      error: {
        code: "PROFILES_QUERY_FAILED",
        message: "소속 정보를 조회하는 중 오류가 발생했습니다.",
      },
    };
  }

  const profileById = mapById(profileRows);

  if (relationshipScopeRoles) {
    const scopeRolesForFilter = relationshipScopeRoles;
    const beforeCount = activeRelationships.length;
    activeRelationships = activeRelationships.filter((relationship) =>
      relationshipInPrefilterScope(relationship, profileById, scopeRolesForFilter),
    );
    // 제거된 관계 수. 정상(사전 필터 적용)이면 항상 0, 0이 아니면 폴백이 발생한 것.
    perf.mark("data.relationships_scope_filter", beforeCount - activeRelationships.length);
  }

  const lookups = {
    churches: mapById((churchesResult.data ?? []) as ChurchRow[]),
    countries: mapById((countriesResult.data ?? []) as CountryRow[]),
    groups: mapById((groupsResult.data ?? []) as GroupRow[]),
    organizations: mapById((organizationsResult.data ?? []) as OrganizationRow[]),
    regions: mapById((regionsResult.data ?? []) as RegionRow[]),
  };
  const summariesByPlanId = new Map<string, SummaryRow[]>();

  for (const summary of (summariesResult.data ?? []) as SummaryRow[]) {
    const current = summariesByPlanId.get(summary.plan_id) ?? [];
    current.push(summary);
    summariesByPlanId.set(summary.plan_id, current);
  }

  const overviewFilteredRows = buildProgressRows({
    filters,
    lookups,
    planRows: overviewPlanRows,
    profilesById: profileById,
    selectedYear,
    summariesByPlanId,
    timezone: effectiveTimezone,
  });
  const tableFilteredRows = requestedPagination.isPaginated
    ? buildProgressRows({
        filters,
        lookups,
        planRows,
        profilesById: profileById,
        selectedYear,
        summariesByPlanId,
        timezone: effectiveTimezone,
      })
    : overviewFilteredRows;
  const fullRows = buildPrintRows(overviewFilteredRows);
  let summary: ReturnType<typeof buildProgressSummary>;
  let overview: ReturnType<typeof buildProgressOverview>;

  if (cachedOverview) {
    summary = {
      averageRow: cachedOverview.averageRow,
      upToCurrentRate: cachedOverview.upToCurrentRate,
    };
    overview = cachedOverview.overview;
  } else {
    summary = buildProgressSummary(fullRows);
    overview = buildProgressOverview(fullRows);

    if (overviewCacheKey) {
      const storedOverview = setCachedProgressOverview(overviewCacheKey, {
        averageRow: summary.averageRow,
        overview,
        upToCurrentRate: summary.upToCurrentRate,
      });
      overviewLeaseHolder.lease?.settle(storedOverview);
    }
  }

  const pagination = buildPaginationMeta({
    ...requestedPagination,
    totalRows: paginatedTotalRows ?? fullRows.length,
  });
  // 인쇄용 전체 행은 페이지 없이 부르는 곳(인쇄 페이지·대시보드·보고서)에만 만든다.
  // 페이지 단위 목록 화면은 인쇄용 행을 쓰지 않는다.
  const printRows = requestedPagination.isPaginated ? [] : fullRows;
  const tableRows = requestedPagination.isPaginated
    ? tableFilteredRows.map((row, index) => ({ ...row, index: index + 1 }))
    : buildTableRows(fullRows, pagination);
  // 행은 기획안 updated_at 최신순이다. 같은 회원의 기획안이 여럿이면 가장 최근 것(첫 행)을 관계 보기에 쓴다.
  const firstRowByProfileId = (rows: CoachMakerMoksilgiProgressRow[]) => {
    const byProfileId = new Map<string, CoachMakerMoksilgiProgressRow>();
    for (const row of rows) {
      if (!byProfileId.has(row.profile_id)) byProfileId.set(row.profile_id, row);
    }
    return byProfileId;
  };
  const rowsByProfileId = firstRowByProfileId(tableRows);
  const printRowsByProfileId = firstRowByProfileId(printRows);
  const relationshipRows = buildRelationshipProgressRows({
    profilesById: profileById,
    relationships: activeRelationships,
    rowsByProfileId,
    summariesByPlanId,
  });
  const printRelationshipRows = requestedPagination.isPaginated
    ? []
    : buildRelationshipProgressRows({
        profilesById: profileById,
        relationships: activeRelationships,
        rowsByProfileId: printRowsByProfileId,
        summariesByPlanId,
      });

  perf.mark("build.rows", overviewFilteredRows.length);
  perf.mark("build.table_rows", tableRows.length);
  perf.mark("build.complete", tableRows.length);

  return {
    data: {
      rows: tableRows,
      printRows,
      printRelationshipRows,
      relationshipRows,
      averageRow: summary.averageRow,
      overview,
      pagination,
      upToCurrentRate: summary.upToCurrentRate,
      year: selectedYear,
      timezone: effectiveTimezone,
      scopeMode: accessibleProfileIds === null ? "all" : "direct_coaching_relationships",
    },
    error: null,
  };
}
