import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminInvitations } from "@/lib/api/admin/invitations";
import { getPendingSignupRequests } from "@/lib/api/admin/signup-requests";
import { resolveAdminProfileScope } from "@/lib/auth/admin-scope";
import type { RequireAdminProfileResult } from "@/lib/auth/require-admin-profile";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  getCurrentWeekRangeInTimezone,
  getEffectiveTimezone,
} from "@/lib/timezone";
import type { Database, WeeklyLogStatus } from "@/types/database";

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
const SCOPED_PROFILE_LIMIT = 5000;
const ID_CHUNK_SIZE = 150;

type ServiceClient = SupabaseClient<Database>;

export type AdminOperationalMetrics = {
  newMembersLast7Days: number;
  activeRelationships: number;
  activeCoaches: number;
  activeCoachees: number;
  // 진행 중 관계가 있는 코칭 대상자 중 이번 주 기록을 제출한 사람 수
  submittedThisWeek: number;
  weekStart: string;
  weekEnd: string;
};

export type AdminOperationalMetricsResult = {
  metrics: AdminOperationalMetrics | null;
  error: string | null;
};

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];

  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }

  return chunks;
}

type RelationshipPair = {
  coach_profile_id: string;
  coachee_profile_id: string;
};

async function loadActiveRelationships(
  client: ServiceClient,
  coacheeIds: string[] | null,
): Promise<RelationshipPair[] | null> {
  const baseQuery = () =>
    client
      .from("coaching_relationships")
      .select("coach_profile_id, coachee_profile_id")
      .eq("status", "active")
      .is("deleted_at", null);

  if (coacheeIds === null) {
    const { data, error } = await baseQuery();
    return error ? null : ((data ?? []) as RelationshipPair[]);
  }

  const results = await Promise.all(
    chunk(coacheeIds, ID_CHUNK_SIZE).map((ids) =>
      baseQuery().in("coachee_profile_id", ids),
    ),
  );

  if (results.some((result) => result.error)) {
    return null;
  }

  return results.flatMap((result) => (result.data ?? []) as RelationshipPair[]);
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
  if (coacheeIds.length === 0) {
    return new Set();
  }

  // 코치 대시보드와 같은 기준: 이번 주와 겹치는 기록 중 제출된 것
  const results = await Promise.all(
    chunk(coacheeIds, ID_CHUNK_SIZE).map((ids) =>
      client
        .from("weekly_logs")
        .select("coachee_profile_id, status, submitted_at")
        .in("coachee_profile_id", ids)
        .lte("week_start", weekEnd)
        .gte("week_end", weekStart)
        .is("deleted_at", null),
    ),
  );

  if (results.some((result) => result.error)) {
    return null;
  }

  const submitted = new Set<string>();

  for (const result of results) {
    for (const row of (result.data ?? []) as WeeklyLogSubmissionRow[]) {
      if (row.status === "submitted" || row.submitted_at) {
        submitted.add(row.coachee_profile_id);
      }
    }
  }

  return submitted;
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

  const scope = await resolveAdminProfileScope(
    admin.supabase,
    admin.profile.id,
    admin.roles,
  );
  const weekRange = getCurrentWeekRangeInTimezone(getEffectiveTimezone(null));
  const emptyMetrics: AdminOperationalMetrics = {
    newMembersLast7Days: 0,
    activeRelationships: 0,
    activeCoaches: 0,
    activeCoachees: 0,
    submittedThisWeek: 0,
    weekStart: weekRange.weekStart,
    weekEnd: weekRange.weekEnd,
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
  let scopedProfileIds: string[] | null = null;

  if (scope.kind === "scoped") {
    newMembersQuery = newMembersQuery.or(scope.orFilter);

    const { data, error } = await client
      .from("profiles")
      .select("id")
      .is("deleted_at", null)
      .or(scope.orFilter)
      .range(0, SCOPED_PROFILE_LIMIT - 1);

    if (error) {
      return { metrics: null, error: "지금 운영 지표를 불러올 수 없습니다." };
    }

    scopedProfileIds = ((data ?? []) as Array<{ id: string }>).map(
      (row) => row.id,
    );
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
  const submitted = await loadSubmittedCoacheeIds(
    client,
    coacheeIds,
    weekRange.weekStart,
    weekRange.weekEnd,
  );

  if (submitted === null) {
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
    },
    error: null,
  };
}
