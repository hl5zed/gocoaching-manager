import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminInvitations } from "@/lib/api/admin/invitations";
import { getPendingSignupRequests } from "@/lib/api/admin/signup-requests";
import {
  resolveAdminProfileScope,
  type AdminProfileScopeFilter,
} from "@/lib/auth/admin-scope";
import type { RequireAdminProfileResult } from "@/lib/auth/require-admin-profile";
import { fetchAllByIdChunks, fetchAllPages } from "@/lib/supabase/fetch-in-chunks";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  getCurrentMonthInTimezone,
  getCurrentWeekRangeInTimezone,
  getCurrentYearInTimezone,
  getEffectiveTimezone,
} from "@/lib/timezone";
import type {
  Database,
  PersonalRecordStatus,
  UserRole,
  WeeklyLogStatus,
} from "@/types/database";

type AuthorizedAdminProfile = Extract<RequireAdminProfileResult, { ok: true }>;

const INVITATION_COUNT_LIMIT = 100;
const EXPIRING_SOON_MS = 3 * 24 * 60 * 60 * 1000;

export type AdminPendingCount = {
  count: number;
  // 조회 상한에 도달해 실제 건수가 더 많을 수 있을 때 true
  hasMore: boolean;
};

export type AdminPendingTaskCounts = {
  // super_admin이 아니면 null (가입 승인은 최고 관리자 전용)
  signupRequests: AdminPendingCount | null;
  pendingInvitations: AdminPendingCount;
  expiringSoonInvitations: AdminPendingCount;
  overdueInvitations: AdminPendingCount;
  errors: string[];
};

/**
 * 관리자 개요의 '처리 대기 작업' 건수를 모은다.
 * 새 쿼리를 만들지 않고 권한 범위가 이미 적용된 기존 조회 함수만 재사용한다.
 */
export async function getAdminPendingTaskCounts(
  admin: AuthorizedAdminProfile,
): Promise<AdminPendingTaskCounts> {
  const isSuperAdmin = admin.roles.includes("super_admin");
  const errors: string[] = [];

  const [signupResult, invitationsResult] = await Promise.all([
    isSuperAdmin ? getPendingSignupRequests() : Promise.resolve(null),
    getAdminInvitations({
      authorizedAdmin: admin,
      q: "",
      role: "all",
      status: "pending",
      page: 1,
      limit: INVITATION_COUNT_LIMIT,
    }),
  ]);

  let signupRequests: AdminPendingCount | null = null;

  if (signupResult) {
    if (signupResult.ok) {
      signupRequests = { count: signupResult.data.length, hasMore: false };
    } else {
      errors.push("가입 신청");
    }
  }

  if (invitationsResult.error) {
    errors.push("초대");
  }

  const now = Date.now();
  const pendingInvitations = invitationsResult.invitations.filter(
    (invitation) => invitation.accepted_at === null,
  );
  let expiringSoon = 0;
  let overdue = 0;

  for (const invitation of pendingInvitations) {
    const expiresAt = new Date(invitation.expires_at).getTime();

    if (Number.isNaN(expiresAt)) {
      continue;
    }

    if (expiresAt <= now) {
      overdue += 1;
    } else if (expiresAt - now <= EXPIRING_SOON_MS) {
      expiringSoon += 1;
    }
  }

  const hasMore = invitationsResult.hasNext;

  return {
    signupRequests,
    pendingInvitations: {
      count: pendingInvitations.length - overdue,
      hasMore,
    },
    expiringSoonInvitations: { count: expiringSoon, hasMore },
    overdueInvitations: { count: overdue, hasMore },
    errors,
  };
}

const NEW_MEMBER_DAYS = 7;

type ServiceClient = SupabaseClient<Database>;

/**
 * 범위 관리자 소속 회원 id를 모두 읽는다.
 * Supabase는 한 번에 최대 1000행만 돌려주므로 id 순으로 1000행씩 끝까지 나눠 읽는다.
 */
async function loadScopedProfileIds(
  client: ServiceClient,
  orFilter: string,
): Promise<string[] | null> {
  const { data, error } = await fetchAllPages<{ id: string }>((from, to) =>
    client
      .from("profiles")
      .select("id")
      .is("deleted_at", null)
      .or(orFilter)
      .order("id", { ascending: true })
      .range(from, to),
  );

  return error ? null : data.map((row) => row.id);
}

type OverviewScope =
  | {
      ok: true;
      scope: AdminProfileScopeFilter;
      /** 범위 관리자 소속 회원 id. 전체·범위 없음 관리자는 null */
      scopedProfileIds: string[] | null;
    }
  | { ok: false };

/**
 * 관리자 범위와 범위 안 회원 id를 읽는다.
 * React cache로 감싸 같은 요청(같은 admin 객체) 안에서는 한 번만 계산하므로,
 * 운영 지표와 최근 활동이 함께 불려도 범위 계산·회원 목록 조회가 중복되지 않는다.
 * 요청이 끝나면 버려지므로 다른 요청·다른 관리자와 공유되지 않는다.
 */
const loadOverviewScope = cache(
  async (admin: AuthorizedAdminProfile): Promise<OverviewScope> => {
    const scope = await resolveAdminProfileScope(
      admin.supabase,
      admin.profile.id,
      admin.roles,
    );

    if (scope.kind !== "scoped") {
      return { ok: true, scope, scopedProfileIds: null };
    }

    const { client } = createSupabaseServiceClient();

    if (!client) {
      return { ok: false };
    }

    const scopedProfileIds = await loadScopedProfileIds(client, scope.orFilter);

    return scopedProfileIds === null
      ? { ok: false }
      : { ok: true, scope, scopedProfileIds };
  },
);

export type AdminOperationalMetrics = {
  newMembersLast7Days: number;
  activeRelationships: number;
  activeCoaches: number;
  activeCoachees: number;
  // 진행 중 관계가 있는 코칭 대상자 중 이번 주 기록을 제출한 사람 수
  submittedThisWeek: number;
  // 이번 주 코치 공유 일일 기록을 1회 이상 제출한 코칭 대상자 수
  submittedDailyThisWeek: number;
  // 이번 달 코치 공유 월간 회고를 제출한 코칭 대상자 수
  submittedMonthlyThisMonth: number;
  weekStart: string;
  weekEnd: string;
  year: number;
  month: number;
};

export type AdminOperationalMetricsResult = {
  metrics: AdminOperationalMetrics | null;
  error: string | null;
};

type RelationshipPair = {
  coach_profile_id: string;
  coachee_profile_id: string;
};

async function loadActiveRelationships(
  client: ServiceClient,
  coacheeIds: string[] | null,
): Promise<RelationshipPair[] | null> {
  // 페이지 경계에서 중복·누락이 없도록 고유 칼럼(id)으로 정렬해 1000행씩 읽는다.
  const baseQuery = () =>
    client
      .from("coaching_relationships")
      .select("coach_profile_id, coachee_profile_id")
      .eq("status", "active")
      .is("deleted_at", null);

  const { data, error } =
    coacheeIds === null
      ? await fetchAllPages<RelationshipPair>((from, to) =>
          baseQuery().order("id", { ascending: true }).range(from, to),
        )
      : await fetchAllByIdChunks<RelationshipPair>(coacheeIds, (ids, from, to) =>
          baseQuery()
            .in("coachee_profile_id", ids)
            .order("id", { ascending: true })
            .range(from, to),
        );

  return error ? null : data;
}

type WeeklyLogSubmissionRow = {
  coachee_profile_id: string;
  status: WeeklyLogStatus;
  submitted_at: string | null;
};

async function loadSubmittedCoacheeIds(
  client: ServiceClient,
  coacheeIds: string[],
  weekStart: string,
  weekEnd: string,
): Promise<Set<string> | null> {
  // 코치 대시보드와 같은 기준: 이번 주와 겹치는 기록 중 제출된 것
  const { data, error } = await fetchAllByIdChunks<WeeklyLogSubmissionRow>(
    coacheeIds,
    (ids, from, to) =>
      client
        .from("weekly_logs")
        .select("coachee_profile_id, status, submitted_at")
        .in("coachee_profile_id", ids)
        .lte("week_start", weekEnd)
        .gte("week_end", weekStart)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
  );

  if (error) {
    return null;
  }

  const submitted = new Set<string>();

  for (const row of data) {
    if (row.status === "submitted" || row.submitted_at) {
      submitted.add(row.coachee_profile_id);
    }
  }

  return submitted;
}

type PersonalRecordSubmissionRow = {
  profile_id: string;
  status: PersonalRecordStatus;
  submitted_at: string | null;
};

function collectSubmittedProfileIds(result: {
  data: PersonalRecordSubmissionRow[];
  error: unknown;
}): Set<string> | null {
  if (result.error) {
    return null;
  }

  const submitted = new Set<string>();

  for (const row of result.data) {
    if (row.status === "submitted" || row.submitted_at) {
      submitted.add(row.profile_id);
    }
  }

  return submitted;
}

// 개인 기록은 코치 대시보드와 같은 기준으로 코치에게 공유된 기록만 집계한다.
async function loadDailySubmittedProfileIds(
  client: ServiceClient,
  coacheeIds: string[],
  weekStart: string,
  weekEnd: string,
): Promise<Set<string> | null> {
  const result = await fetchAllByIdChunks<PersonalRecordSubmissionRow>(
    coacheeIds,
    (ids, from, to) =>
      client
        .from("daily_records")
        .select("profile_id, status, submitted_at")
        .in("profile_id", ids)
        .eq("shared_with_coach", true)
        .eq("visibility", "coach")
        .gte("record_date", weekStart)
        .lte("record_date", weekEnd)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
  );

  return collectSubmittedProfileIds(result);
}

async function loadMonthlySubmittedProfileIds(
  client: ServiceClient,
  coacheeIds: string[],
  year: number,
  month: number,
): Promise<Set<string> | null> {
  const result = await fetchAllByIdChunks<PersonalRecordSubmissionRow>(
    coacheeIds,
    (ids, from, to) =>
      client
        .from("monthly_reflections")
        .select("profile_id, status, submitted_at")
        .in("profile_id", ids)
        .eq("shared_with_coach", true)
        .eq("visibility", "coach")
        .eq("year", year)
        .eq("month", month)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
  );

  return collectSubmittedProfileIds(result);
}

/**
 * 관리자 개요의 '운영 지표'를 계산한다.
 * 회원 목록과 같은 범위(resolveAdminProfileScope)를 읽기 용도로만 사용하며,
 * 범위 한정 관리자는 범위 안 회원이 코칭 대상자인 관계·기록만 집계한다.
 */
export async function getAdminOperationalMetrics(
  admin: AuthorizedAdminProfile,
): Promise<AdminOperationalMetricsResult> {
  const { client } = createSupabaseServiceClient();

  if (!client) {
    return { metrics: null, error: "지금 운영 지표를 불러올 수 없습니다." };
  }

  const overviewScope = await loadOverviewScope(admin);

  if (!overviewScope.ok) {
    return { metrics: null, error: "지금 운영 지표를 불러올 수 없습니다." };
  }

  const { scope, scopedProfileIds } = overviewScope;
  const timezone = getEffectiveTimezone(null);
  const weekRange = getCurrentWeekRangeInTimezone(timezone);
  const emptyMetrics: AdminOperationalMetrics = {
    newMembersLast7Days: 0,
    activeRelationships: 0,
    activeCoaches: 0,
    activeCoachees: 0,
    submittedThisWeek: 0,
    submittedDailyThisWeek: 0,
    submittedMonthlyThisMonth: 0,
    weekStart: weekRange.weekStart,
    weekEnd: weekRange.weekEnd,
    year: getCurrentYearInTimezone(timezone),
    month: getCurrentMonthInTimezone(timezone),
  };

  if (scope.kind === "none") {
    return { metrics: emptyMetrics, error: null };
  }

  const since = new Date(
    Date.now() - NEW_MEMBER_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  let newMembersQuery = client
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .is("deleted_at", null)
    .gte("created_at", since);

  if (scope.kind === "scoped") {
    newMembersQuery = newMembersQuery.or(scope.orFilter);
  }

  const [newMembersResult, relationships] = await Promise.all([
    newMembersQuery,
    loadActiveRelationships(client, scopedProfileIds),
  ]);

  if (newMembersResult.error || relationships === null) {
    return { metrics: null, error: "지금 운영 지표를 불러올 수 없습니다." };
  }

  const coachIds = new Set(relationships.map((row) => row.coach_profile_id));
  const coacheeIds = Array.from(
    new Set(relationships.map((row) => row.coachee_profile_id)),
  );
  const [submitted, dailySubmitted, monthlySubmitted] = await Promise.all([
    loadSubmittedCoacheeIds(
      client,
      coacheeIds,
      weekRange.weekStart,
      weekRange.weekEnd,
    ),
    loadDailySubmittedProfileIds(
      client,
      coacheeIds,
      weekRange.weekStart,
      weekRange.weekEnd,
    ),
    loadMonthlySubmittedProfileIds(
      client,
      coacheeIds,
      emptyMetrics.year,
      emptyMetrics.month,
    ),
  ]);

  if (submitted === null || dailySubmitted === null || monthlySubmitted === null) {
    return { metrics: null, error: "지금 운영 지표를 불러올 수 없습니다." };
  }

  return {
    metrics: {
      ...emptyMetrics,
      newMembersLast7Days: newMembersResult.count ?? 0,
      activeRelationships: relationships.length,
      activeCoaches: coachIds.size,
      activeCoachees: coacheeIds.length,
      submittedThisWeek: submitted.size,
      submittedDailyThisWeek: dailySubmitted.size,
      submittedMonthlyThisMonth: monthlySubmitted.size,
    },
    error: null,
  };
}

const RECENT_ACTIVITY_PER_SOURCE = 5;
const RECENT_ACTIVITY_LIMIT = 8;

export type AdminRecentActivityKind =
  | "member_joined"
  | "invitation_sent"
  | "invitation_accepted"
  | "relationship_started";

export type AdminRecentActivityItem = {
  id: string;
  kind: AdminRecentActivityKind;
  occurredAt: string;
  // 화면 표시용 주체 (회원 이름, 초대 이메일 등)
  subject: string;
  // 보조 정보 (초대 역할, 코치 이름 등)
  detail: string | null;
  invitedRole: UserRole | null;
};

export type AdminRecentActivityResult = {
  items: AdminRecentActivityItem[];
  error: string | null;
};

type ProfileNameRow = {
  id: string;
  display_name: string | null;
  full_name: string | null;
  email: string | null;
  created_at: string;
};

type RecentRelationshipRow = {
  id: string;
  coach_profile_id: string;
  coachee_profile_id: string;
  started_at: string;
  created_at: string;
};

function profileDisplayName(profile: ProfileNameRow | undefined) {
  return (
    profile?.display_name?.trim() ||
    profile?.full_name?.trim() ||
    profile?.email?.trim() ||
    "이름 없음"
  );
}

/**
 * 최근 코칭 관계를 한 번의 요청으로 읽는다.
 * 범위 관리자는 코칭 대상자 프로필을 inner 연결해 범위 조건·삭제 여부를 DB에서 판정하고,
 * 정렬과 상위 건수 제한도 DB에서 한다. 회원 수와 관계없이 요청은 1번이다.
 * 판정 기준(범위 안이면서 삭제되지 않은 코칭 대상자)은 범위 회원 id 목록 방식과 같다.
 */
async function loadRecentRelationships(
  client: ServiceClient,
  scope: AdminProfileScopeFilter,
): Promise<RecentRelationshipRow[] | null> {
  if (scope.kind === "none") {
    return [];
  }

  if (scope.kind === "global") {
    const { data, error } = await client
      .from("coaching_relationships")
      .select("id, coach_profile_id, coachee_profile_id, started_at, created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(RECENT_ACTIVITY_PER_SOURCE);

    return error ? null : ((data ?? []) as RecentRelationshipRow[]);
  }

  const { data, error } = await client
    .from("coaching_relationships")
    .select(
      "id, coach_profile_id, coachee_profile_id, started_at, created_at, coachee:profiles!coaching_relationships_coachee_profile_id_fkey!inner(id)",
    )
    .is("deleted_at", null)
    .is("coachee.deleted_at", null)
    .or(scope.orFilter, { referencedTable: "coachee" })
    .order("created_at", { ascending: false })
    .limit(RECENT_ACTIVITY_PER_SOURCE);

  if (error) {
    return null;
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    coach_profile_id: row.coach_profile_id,
    coachee_profile_id: row.coachee_profile_id,
    started_at: row.started_at,
    created_at: row.created_at,
  }));
}

/**
 * 관리자 개요의 '최근 활동'을 만든다.
 * audit_logs 대신 범위가 적용되는 출처(신규 회원, 초대, 코칭 관계)만 합쳐
 * 범위 한정 관리자에게 범위 밖 기록이 노출되지 않게 한다.
 */
export async function getAdminRecentActivity(
  admin: AuthorizedAdminProfile,
): Promise<AdminRecentActivityResult> {
  const { client } = createSupabaseServiceClient();
  const failure = { items: [], error: "지금 최근 활동을 불러올 수 없습니다." };

  if (!client) {
    return failure;
  }

  const overviewScope = await loadOverviewScope(admin);

  if (!overviewScope.ok) {
    return failure;
  }

  const { scope } = overviewScope;

  if (scope.kind === "none") {
    return { items: [], error: null };
  }

  let recentMembersQuery = client
    .from("profiles")
    .select("id, display_name, full_name, email, created_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(RECENT_ACTIVITY_PER_SOURCE);

  if (scope.kind === "scoped") {
    recentMembersQuery = recentMembersQuery.or(scope.orFilter);
  }

  const [membersResult, invitationsResult, relationships] = await Promise.all([
    recentMembersQuery,
    getAdminInvitations({
      authorizedAdmin: admin,
      q: "",
      role: "all",
      status: "all",
      page: 1,
      limit: RECENT_ACTIVITY_PER_SOURCE,
    }),
    loadRecentRelationships(client, scope),
  ]);

  if (membersResult.error || invitationsResult.error || relationships === null) {
    return failure;
  }

  const relationshipProfileIds = Array.from(
    new Set(
      relationships.flatMap((row) => [
        row.coach_profile_id,
        row.coachee_profile_id,
      ]),
    ),
  );
  const nameMap = new Map<string, ProfileNameRow>();

  if (relationshipProfileIds.length > 0) {
    const { data, error } = await client
      .from("profiles")
      .select("id, display_name, full_name, email, created_at")
      .in("id", relationshipProfileIds);

    if (error) {
      return failure;
    }

    for (const row of (data ?? []) as ProfileNameRow[]) {
      nameMap.set(row.id, row);
    }
  }

  const items: AdminRecentActivityItem[] = [];

  for (const member of (membersResult.data ?? []) as ProfileNameRow[]) {
    items.push({
      id: `member-${member.id}`,
      kind: "member_joined",
      occurredAt: member.created_at,
      subject: profileDisplayName(member),
      detail: null,
      invitedRole: null,
    });
  }

  for (const invitation of invitationsResult.invitations) {
    const accepted = Boolean(invitation.accepted_at);
    items.push({
      id: `invitation-${invitation.id}`,
      kind: accepted ? "invitation_accepted" : "invitation_sent",
      occurredAt: invitation.accepted_at ?? invitation.created_at,
      subject: invitation.email,
      detail: null,
      invitedRole: invitation.invited_role,
    });
  }

  for (const relationship of relationships) {
    items.push({
      id: `relationship-${relationship.id}`,
      kind: "relationship_started",
      occurredAt: relationship.created_at,
      subject: profileDisplayName(nameMap.get(relationship.coachee_profile_id)),
      detail: profileDisplayName(nameMap.get(relationship.coach_profile_id)),
      invitedRole: null,
    });
  }

  items.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  return { items: items.slice(0, RECENT_ACTIVITY_LIMIT), error: null };
}
