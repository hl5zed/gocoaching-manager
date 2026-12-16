import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  getCurrentWeekRangeInTimezone,
  getEffectiveTimezone,
} from "@/lib/timezone";
import type {
  ProfileRow,
  RelationshipType,
  ScopeType,
  UserRole,
  WeeklyLogInsert,
  WeeklyLogStatus,
  WeeklyLogUpdate,
} from "@/types/database";

const MAX_TEXT_LENGTH = 2000;
const MAX_RECENT_WEEKLY_LOGS_LIMIT = 500;

function isIsoDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function normalizeWeekStartDate(value: string | null | undefined) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return isIsoDateKey(trimmed) ? trimmed : null;
}

type WeeklyLogRole = {
  role: UserRole;
  scope_type: ScopeType;
  scope_id: string | null;
  status: "active";
};

type WeeklyLogProfile = Pick<
  ProfileRow,
  "id" | "email" | "full_name" | "display_name" | "status" | "timezone"
>;

type RelationshipRow = {
  id: string;
  relationship_type: RelationshipType;
  status: string;
  scope_type: ScopeType;
  scope_id: string | null;
  started_at: string;
  created_at: string;
  coach_profile_id: string;
};

type CoachProfileRow = Pick<
  ProfileRow,
  "id" | "display_name" | "full_name" | "email"
>;

type WeeklyLogRow = {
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
};

type WeeklyLogRecord = Omit<WeeklyLogRow, "deleted_at">;

type WeeklyLogsSelectChain = {
  eq: (
    column: "relationship_id" | "coachee_profile_id" | "week_start" | "id",
    value: string,
  ) => WeeklyLogsSelectChain;
  is: (
    column: "deleted_at",
    value: null,
  ) => {
    maybeSingle: () => Promise<{
      data: WeeklyLogRecord | null;
      error: PostgrestErrorLike | null;
    }>;
  };
};

type WeeklyLogsTable = {
  select: (columns: string) => WeeklyLogsSelectChain;
  insert: (values: WeeklyLogInsert) => {
    select: (columns: string) => {
      single: () => Promise<{
        data: WeeklyLogRecord | null;
        error: PostgrestErrorLike | null;
      }>;
    };
  };
  update: (values: WeeklyLogUpdate) => WeeklyLogsUpdateChain;
};

type WeeklyLogsListQuery = PromiseLike<{
  data: WeeklyLogRecord[] | null;
  error: PostgrestErrorLike | null;
}> & {
  eq: (
    column: "status",
    value: WeeklyLogStatus,
  ) => WeeklyLogsListQuery;
  gte: (column: "week_start", value: string) => WeeklyLogsListQuery;
  lte: (column: "week_start", value: string) => WeeklyLogsListQuery;
  limit: (count: number) => WeeklyLogsListQuery;
  or: (filters: string) => WeeklyLogsListQuery;
  order: (
    column: "week_start" | "created_at",
    options: { ascending: boolean },
  ) => WeeklyLogsListQuery;
};

type WeeklyLogsListSelectChain = {
  eq: (
    column: "relationship_id" | "coachee_profile_id",
    value: string,
  ) => WeeklyLogsListSelectChain;
  is: (column: "deleted_at", value: null) => WeeklyLogsListQuery;
};

type WeeklyLogsListTable = {
  select: (columns: string) => WeeklyLogsListSelectChain;
};

type WeeklyLogsUpdateChain = {
  eq: {
    (column: "id" | "coachee_profile_id", value: string): WeeklyLogsUpdateChain;
    (column: "version", value: number): WeeklyLogsUpdateChain;
  };
  is: (
    column: "deleted_at",
    value: null,
  ) => {
    select: (columns: string) => {
      maybeSingle: () => Promise<{
        data: WeeklyLogRecord | null;
        error: PostgrestErrorLike | null;
      }>;
    };
  };
};

type PostgrestErrorLike = {
  code?: string;
  message?: string;
  details?: string;
};

export type MyWeeklyLogRelationship = {
  id: string;
  relationshipType: RelationshipType;
  status: string;
  scopeType: ScopeType;
  scopeId: string | null;
  startedAt: string;
  createdAt: string;
  coach: {
    displayName: string | null;
    fullName: string | null;
    email: string | null;
  } | null;
};

export type MyWeeklyLogEntry = {
  id: string;
  relationshipId: string;
  weekStart: string;
  weekEnd: string;
  gratitude: string | null;
  prayerRequest: string | null;
  progressSummary: string | null;
  difficulty: string | null;
  messageToCoach: string | null;
  status: WeeklyLogStatus;
  version: number;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MyWeeklyLogPageDataResult =
  | {
      ok: true;
      data: {
        authEmail: string | null;
        profile: WeeklyLogProfile | null;
        roles: WeeklyLogRole[];
        relationships: MyWeeklyLogRelationship[];
        selectedRelationshipId: string | null;
        currentWeek: {
          weekStart: string;
          weekEnd: string;
        };
        weeklyLog: MyWeeklyLogEntry | null;
        weeklyLogs: MyWeeklyLogEntry[];
      };
    }
  | {
      ok: false;
      error: {
        code: "UNAUTHORIZED" | "MY_WEEKLY_LOG_FETCH_FAILED";
        message: string;
      };
    };

export type SaveMyWeeklyLogResult =
  | {
      ok: true;
      data: {
        relationshipId: string;
        status: WeeklyLogStatus;
        weekStart: string;
        /** 한 주 유예로 지난주 기록에 저장했는지 */
        savedToPreviousWeek: boolean;
      };
    }
  | {
      ok: false;
      error: {
        status: 400 | 401 | 404 | 409 | 500;
        code: string;
        message: string;
      };
    };

export type RemoveMyWeeklyLogResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      error: {
        status: 400 | 401 | 403 | 404 | 500;
        code: string;
        message: string;
      };
    };

export type RecentMyWeeklyLogsResult =
  | {
      ok: true;
      data: MyWeeklyLogEntry[];
    }
  | {
      ok: false;
      error: {
        status: 401 | 404 | 500;
        code: string;
        message: string;
      };
    };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type WeeklyLogDeleteRow = {
  id: string;
  relationship_id: string;
  coachee_profile_id: string;
  deleted_at: string | null;
};

type WeeklyLogsSoftDeleteTable = {
  select: (columns: "id, relationship_id, coachee_profile_id, deleted_at") => {
    eq: (column: "id", value: string) => {
      maybeSingle: () => Promise<{
        data: WeeklyLogDeleteRow | null;
        error: PostgrestErrorLike | null;
      }>;
    };
  };
  update: (values: { deleted_at: string; updated_at: string }) => {
    eq: (column: "id", value: string) => {
      eq: (column: "coachee_profile_id", value: string) => {
        is: (column: "deleted_at", value: null) => Promise<{
          error: PostgrestErrorLike | null;
        }>;
      };
    };
  };
};

function logServerError(code: string, message: string) {
  console.error(`[${code}] ${message}`);
}

function logWeeklyLogDeleteFailure(
  reason: string,
  metadata: {
    currentProfileId?: string | null;
    details?: string;
    id?: string;
    message?: string;
    code?: string;
  },
) {
  console.error("[MY_WEEKLY_LOG_DELETE_FAILED]", {
    reason,
    currentProfileIdExists: Boolean(metadata.currentProfileId),
    details: metadata.details,
    id: metadata.id,
    message: metadata.message,
    code: metadata.code,
  });
}

function normalizeTextarea(value: unknown, fieldLabel: string) {
  if (value === null || value === undefined) {
    return {
      ok: true as const,
      value: null,
    };
  }

  if (typeof value !== "string") {
    return {
      ok: false as const,
      message: `${fieldLabel}은(는) 텍스트여야 합니다.`,
    };
  }

  const normalized = value.trim();

  if (normalized.length === 0) {
    return {
      ok: true as const,
      value: null,
    };
  }

  if (normalized.length > MAX_TEXT_LENGTH) {
    return {
      ok: false as const,
      message: `${fieldLabel}은(는) 2000자 이하여야 합니다.`,
    };
  }

  return {
    ok: true as const,
    value: normalized,
  };
}

function normalizeRelationshipId(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeIntent(value: unknown): WeeklyLogStatus | null {
  if (value === "draft" || value === "submitted") {
    return value;
  }

  return null;
}

/** 작성 화면이 본 기록 ID. 빈 문자열이면 "이번 주 기록이 없던 화면". 형식이 틀리면 undefined. */
function normalizeExpectedWeeklyLogId(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return /^[0-9a-f-]{36}$/i.test(trimmed) ? trimmed : undefined;
}

/** 작성 화면이 본 버전. 빈 값이면 null, 형식이 틀리면 undefined. */
function normalizeExpectedVersion(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (!/^\d{1,9}$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return parsed > 0 ? parsed : undefined;
}

function addDaysToDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * 작성 화면이 보낸 주차를 저장 대상 주차로 확정한다.
 * 이번 주 또는 바로 지난주(한 주 유예)만 허용하고, 그보다 오래된 주차나 미래 주차는 거절한다.
 */
function resolveTargetWeek(
  requestedWeekStart: string,
  currentWeek: { weekStart: string; weekEnd: string },
) {
  if (requestedWeekStart === currentWeek.weekStart) {
    return currentWeek;
  }

  const previousWeekStart = addDaysToDateKey(currentWeek.weekStart, -7);

  if (requestedWeekStart === previousWeekStart) {
    return {
      weekStart: previousWeekStart,
      weekEnd: addDaysToDateKey(previousWeekStart, 6),
    };
  }

  return null;
}

function normalizePositiveInteger(value: number | null | undefined) {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? Math.min(value, MAX_RECENT_WEEKLY_LOGS_LIMIT)
    : null;
}

function normalizeOptionalWeeklyStatus(value: string | null | undefined) {
  return value === "draft" || value === "submitted" ? value : null;
}

function buildIlikePattern(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed || /[(),]/.test(trimmed)) return null;
  return `%${trimmed.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

export function getCurrentWeekRange(
  timezone = getEffectiveTimezone(),
  referenceDate = new Date(),
) {
  return getCurrentWeekRangeInTimezone(timezone, referenceDate);
}

function mapRelationship(
  relationship: RelationshipRow,
  coachMap: Map<
    string,
    {
      displayName: string | null;
      fullName: string | null;
      email: string | null;
    }
  >,
): MyWeeklyLogRelationship {
  return {
    id: relationship.id,
    relationshipType: relationship.relationship_type,
    status: relationship.status,
    scopeType: relationship.scope_type,
    scopeId: relationship.scope_id,
    startedAt: relationship.started_at,
    createdAt: relationship.created_at,
    coach: coachMap.get(relationship.coach_profile_id) ?? null,
  };
}

function mapWeeklyLog(log: WeeklyLogRecord): MyWeeklyLogEntry {
  return {
    id: log.id,
    relationshipId: log.relationship_id,
    weekStart: log.week_start,
    weekEnd: log.week_end,
    gratitude: log.gratitude,
    prayerRequest: log.prayer_request,
    progressSummary: log.progress_summary,
    difficulty: log.difficulty,
    messageToCoach: log.message_to_coach,
    status: log.status,
    version: log.version,
    submittedAt: log.submitted_at,
    createdAt: log.created_at,
    updatedAt: log.updated_at,
  };
}

async function getCurrentProfileAndRoles() {
  const session = await getSession();

  if (!session.user) {
    return {
      ok: false as const,
      error: {
        code: "UNAUTHORIZED" as const,
        message: "로그인이 필요합니다.",
      },
    };
  }

  const supabase = await createSupabaseServerClient();
  const verifiedProfileId = await getVerifiedProfileId();

  const profileQuery = supabase
    .from("profiles")
    .select("id, email, full_name, display_name, status, timezone")
    .is("deleted_at", null)
    .neq("status", "anonymized");

  const { data: profile, error: profileError } = verifiedProfileId
    ? await profileQuery.eq("id", verifiedProfileId).maybeSingle()
    : await profileQuery.eq("auth_user_id", session.user.id).maybeSingle();

  if (profileError) {
    return {
      ok: false as const,
      error: {
        code: "MY_WEEKLY_LOG_FETCH_FAILED" as const,
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  if (!profile) {
    return {
      ok: true as const,
      data: {
        authEmail: session.user.email,
        profile: null,
        roles: [] as WeeklyLogRole[],
      },
    };
  }

  const profileRecord = profile as WeeklyLogProfile;
  const { data: roles, error: rolesError } = await supabase
    .from("user_roles")
    .select("role, scope_type, scope_id, status")
    .eq("profile_id", profileRecord.id)
    .eq("status", "active")
    .eq("is_active", true)
    .is("deleted_at", null)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);

  if (rolesError) {
    return {
      ok: false as const,
      error: {
        code: "MY_WEEKLY_LOG_FETCH_FAILED" as const,
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  return {
    ok: true as const,
    data: {
      authEmail: session.user.email,
      profile: profileRecord,
      roles: (roles ?? []) as WeeklyLogRole[],
    },
  };
}

async function getOwnRelationships(
  serviceClient: NonNullable<ReturnType<typeof createSupabaseServiceClient>["client"]>,
  profileId: string,
) {
  const { data: relationships, error: relationshipsError } = await serviceClient
    .from("coaching_relationships")
    .select(
      "id, coach_profile_id, relationship_type, status, scope_type, scope_id, started_at, created_at",
    )
    .eq("coachee_profile_id", profileId)
    .is("deleted_at", null)
    .order("started_at", { ascending: false })
    .order("created_at", { ascending: false });

  if (relationshipsError) {
    return {
      relationships: [] as RelationshipRow[],
      error: relationshipsError,
    };
  }

  return {
    relationships: (relationships ?? []) as RelationshipRow[],
    error: null as PostgrestErrorLike | null,
  };
}

async function getCoachMap(
  serviceClient: NonNullable<ReturnType<typeof createSupabaseServiceClient>["client"]>,
  relationships: RelationshipRow[],
) {
  const coachIds = [...new Set(relationships.map((row) => row.coach_profile_id))];

  if (coachIds.length === 0) {
    return {
      coachMap: new Map<
        string,
        {
          displayName: string | null;
          fullName: string | null;
          email: string | null;
        }
      >(),
      error: null as PostgrestErrorLike | null,
    };
  }

  const { data: coaches, error } = await serviceClient
    .from("profiles")
    .select("id, display_name, full_name, email")
    .in("id", coachIds)
    .is("deleted_at", null)
    .neq("status", "anonymized");

  if (error) {
    return {
      coachMap: new Map<
        string,
        {
          displayName: string | null;
          fullName: string | null;
          email: string | null;
        }
      >(),
      error,
    };
  }

  return {
    coachMap: new Map(
      ((coaches ?? []) as CoachProfileRow[]).map((coach) => [
        coach.id,
        {
          displayName: coach.display_name,
          fullName: coach.full_name,
          email: coach.email,
        },
      ]),
    ),
    error: null as PostgrestErrorLike | null,
  };
}

function createWeeklyLogsTable(
  serviceClient: NonNullable<ReturnType<typeof createSupabaseServiceClient>["client"]>,
) : WeeklyLogsTable {
  return serviceClient.from("weekly_logs") as unknown as WeeklyLogsTable;
}

function createWeeklyLogsListTable(
  serviceClient: NonNullable<ReturnType<typeof createSupabaseServiceClient>["client"]>,
): WeeklyLogsListTable {
  return serviceClient.from("weekly_logs") as unknown as WeeklyLogsListTable;
}

function createWeeklyLogsSoftDeleteTable(
  serviceClient: NonNullable<ReturnType<typeof createSupabaseServiceClient>["client"]>,
): WeeklyLogsSoftDeleteTable {
  return serviceClient.from("weekly_logs") as unknown as WeeklyLogsSoftDeleteTable;
}

export async function getMyWeeklyLogPageData({
  relationshipId,
}: {
  relationshipId?: string | null;
} = {}): Promise<MyWeeklyLogPageDataResult> {
  const me = await getCurrentProfileAndRoles();

  if (!me.ok) {
    return me;
  }

  if (me.data.profile === null) {
    const currentWeek = getCurrentWeekRange();
    return {
      ok: true,
      data: {
        authEmail: me.data.authEmail,
        profile: null,
        roles: [],
        relationships: [],
        selectedRelationshipId: null,
        currentWeek,
        weeklyLog: null,
        weeklyLogs: [],
      },
    };
  }

  const { client: serviceClient, error: serviceClientError } =
    createSupabaseServiceClient();
  const effectiveTimezone = getEffectiveTimezone(me.data.profile.timezone);
  const currentWeek = getCurrentWeekRange(effectiveTimezone);

  if (!serviceClient) {
    logServerError(
      "SERVICE_CLIENT_UNAVAILABLE",
      serviceClientError ?? "Weekly log service client is unavailable.",
    );
    return {
      ok: false,
      error: {
        code: "MY_WEEKLY_LOG_FETCH_FAILED",
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  const relationshipsResult = await getOwnRelationships(
    serviceClient,
    me.data.profile.id,
  );

  if (relationshipsResult.error) {
    logServerError(
      "MY_WEEKLY_LOG_RELATIONSHIPS_FAILED",
      relationshipsResult.error.message ??
        "Weekly log relationships lookup failed.",
    );
    return {
      ok: false,
      error: {
        code: "MY_WEEKLY_LOG_FETCH_FAILED",
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  const coachMapResult = await getCoachMap(
    serviceClient,
    relationshipsResult.relationships,
  );

  if (coachMapResult.error) {
    logServerError(
      "MY_WEEKLY_LOG_COACHES_FAILED",
      coachMapResult.error.message ?? "Weekly log coach lookup failed.",
    );
    return {
      ok: false,
      error: {
        code: "MY_WEEKLY_LOG_FETCH_FAILED",
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  const mappedRelationships = relationshipsResult.relationships.map((row) =>
    mapRelationship(row, coachMapResult.coachMap),
  );

  const activeRelationships = mappedRelationships.filter(
    (relationship) => relationship.status === "active",
  );

  let selectedRelationshipId: string | null = null;

  if (relationshipId) {
    selectedRelationshipId = activeRelationships.some(
      (relationship) => relationship.id === relationshipId,
    )
      ? relationshipId
      : null;
  }

  if (!selectedRelationshipId) {
    if (activeRelationships.length === 1) {
      selectedRelationshipId = activeRelationships[0]?.id ?? null;
    } else if (activeRelationships.length > 1) {
      selectedRelationshipId = activeRelationships[0]?.id ?? null;
    }
  }

  let weeklyLog: MyWeeklyLogEntry | null = null;
  let weeklyLogs: MyWeeklyLogEntry[] = [];

  if (selectedRelationshipId) {
    const weeklyLogsTable = createWeeklyLogsTable(serviceClient);
    const { data: log, error: logError } = await weeklyLogsTable
      .select(
        "id, relationship_id, coachee_profile_id, week_start, week_end, gratitude, prayer_request, progress_summary, difficulty, message_to_coach, status, version, submitted_at, created_at, updated_at",
      )
      .eq("relationship_id", selectedRelationshipId)
      .eq("coachee_profile_id", me.data.profile.id)
      .eq("week_start", currentWeek.weekStart)
      .is("deleted_at", null)
      .maybeSingle();

    if (logError) {
      logServerError(
        "MY_WEEKLY_LOG_CURRENT_FAILED",
        logError.message ?? "Current weekly log lookup failed.",
      );
      return {
        ok: false,
        error: {
          code: "MY_WEEKLY_LOG_FETCH_FAILED",
          message: "지금 주간 기록을 불러올 수 없습니다.",
        },
      };
    }

    weeklyLog = log ? mapWeeklyLog(log) : null;

    const weeklyLogsListTable = createWeeklyLogsListTable(serviceClient);
    const { data: logs, error: logsError } = await weeklyLogsListTable
      .select(
        "id, relationship_id, coachee_profile_id, week_start, week_end, gratitude, prayer_request, progress_summary, difficulty, message_to_coach, status, version, submitted_at, created_at, updated_at",
      )
      .eq("relationship_id", selectedRelationshipId)
      .eq("coachee_profile_id", me.data.profile.id)
      .is("deleted_at", null)
      .order("week_start", { ascending: false })
      .order("created_at", { ascending: false });

    if (logsError) {
      logServerError(
        "MY_WEEKLY_LOG_LIST_FAILED",
        logsError.message ?? "Weekly log list lookup failed.",
      );
      return {
        ok: false,
        error: {
          code: "MY_WEEKLY_LOG_FETCH_FAILED",
          message: "지금 주간 기록을 불러올 수 없습니다.",
        },
      };
    }

    weeklyLogs = (logs ?? []).map(mapWeeklyLog);
  }

  return {
    ok: true,
    data: {
      authEmail: me.data.authEmail,
      profile: me.data.profile,
      roles: me.data.roles,
      relationships: activeRelationships,
      selectedRelationshipId,
      currentWeek,
      weeklyLog,
      weeklyLogs,
    },
  };
}

export async function saveMyWeeklyLog(input: {
  relationship_id?: unknown;
  gratitude?: unknown;
  prayer_request?: unknown;
  progress_summary?: unknown;
  difficulty?: unknown;
  message_to_coach?: unknown;
  intent?: unknown;
  /** 작성 화면이 보던 주차의 시작일(YYYY-MM-DD). */
  week_start?: unknown;
  /** 작성 화면이 보던 기록 ID. 빈 값이면 기록이 없던 화면. */
  expected_weekly_log_id?: unknown;
  /** 작성 화면이 보던 기록 버전. 빈 값이면 기록이 없던 화면. */
  expected_version?: unknown;
  /** 작성 화면이 기록을 불러온 코칭 관계 ID. 다른 관계를 골라 저장하면 기록이 없던 화면으로 본다. */
  expected_relationship_id?: unknown;
}): Promise<SaveMyWeeklyLogResult> {
  const me = await getCurrentProfileAndRoles();

  if (!me.ok) {
    return {
      ok: false,
      error: {
        status: 401,
        code: me.error.code,
        message: me.error.message,
      },
    };
  }

  if (me.data.profile === null) {
    return {
      ok: false,
      error: {
        status: 404,
        code: "PROFILE_NOT_FOUND",
        message: "아직 프로필이 생성되지 않았습니다.",
      },
    };
  }

  const relationshipId = normalizeRelationshipId(input.relationship_id);
  const intent = normalizeIntent(input.intent);
  const requestedWeekStart = normalizeWeekStartDate(
    typeof input.week_start === "string" ? input.week_start : null,
  );
  const expectedWeeklyLogId = normalizeExpectedWeeklyLogId(
    input.expected_weekly_log_id,
  );
  const expectedVersion = normalizeExpectedVersion(input.expected_version);
  const gratitude = normalizeTextarea(input.gratitude, "감사 제목");
  const prayerRequest = normalizeTextarea(
    input.prayer_request,
    "기도 제목",
  );
  const progressSummary = normalizeTextarea(
    input.progress_summary,
    "진행 상황",
  );
  const difficulty = normalizeTextarea(input.difficulty, "어려웠던 점");
  const messageToCoach = normalizeTextarea(
    input.message_to_coach,
    "코치에게 남길 말",
  );

  if (!relationshipId) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "MISSING_RELATIONSHIP",
        message: "코칭 관계를 선택해 주세요.",
      },
    };
  }

  if (!intent) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "INVALID_STATUS",
        message: "올바른 저장 작업을 선택해 주세요.",
      },
    };
  }

  if (
    !requestedWeekStart ||
    expectedWeeklyLogId === undefined ||
    expectedVersion === undefined ||
    (expectedWeeklyLogId === null) !== (expectedVersion === null)
  ) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "INVALID_WEEKLY_LOG_CONTEXT",
        message:
          "작성 화면 정보가 올바르지 않습니다. 화면을 새로 불러온 뒤 다시 저장해 주세요.",
      },
    };
  }

  const textValidation = [
    gratitude,
    prayerRequest,
    progressSummary,
    difficulty,
    messageToCoach,
  ].find((result) => !result.ok);

  if (textValidation && !textValidation.ok) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "INVALID_TEXT_FIELD",
        message: textValidation.message,
      },
    };
  }

  const { client: serviceClient, error: serviceClientError } =
    createSupabaseServiceClient();

  if (!serviceClient) {
    logServerError(
      "SERVICE_CLIENT_UNAVAILABLE",
      serviceClientError ?? "Weekly log service client is unavailable.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "SERVICE_CLIENT_UNAVAILABLE",
        message: "주간 기록 서비스를 지금 사용할 수 없습니다.",
      },
    };
  }

  const relationshipsResult = await getOwnRelationships(
    serviceClient,
    me.data.profile.id,
  );

  if (relationshipsResult.error) {
    logServerError(
      "MY_WEEKLY_LOG_RELATIONSHIP_VALIDATION_FAILED",
      relationshipsResult.error.message ??
        "Weekly log relationship validation failed.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "RELATIONSHIP_VALIDATION_FAILED",
        message: "지금 코칭 관계를 확인할 수 없습니다.",
      },
    };
  }

  const selectedRelationship = relationshipsResult.relationships.find(
    (relationship) =>
      relationship.id === relationshipId && relationship.status === "active",
  );

  if (!selectedRelationship) {
    return {
      ok: false,
      error: {
        status: 404,
        code: "RELATIONSHIP_NOT_FOUND",
        message: "이 계정에 연결된 활성 코칭 관계가 없습니다.",
      },
    };
  }

  const effectiveTimezone = getEffectiveTimezone(me.data.profile.timezone);
  const currentWeek = getCurrentWeekRange(effectiveTimezone);
  const targetWeek = resolveTargetWeek(requestedWeekStart, currentWeek);

  if (!targetWeek) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "WEEKLY_LOG_WEEK_EXPIRED",
        message:
          "작성하던 주차가 지나 저장할 수 없습니다. 화면을 새로 불러와 이번 주 기록을 작성해 주세요.",
      },
    };
  }

  const versionConflictError = {
    ok: false as const,
    error: {
      status: 409 as const,
      code: "WEEKLY_LOG_VERSION_CONFLICT",
      message:
        "다른 화면에서 이 주간 기록이 먼저 저장되었습니다. 화면을 새로 불러온 뒤 다시 저장해 주세요.",
    },
  };

  const weeklyLogsTable = createWeeklyLogsTable(serviceClient);
  const { data: existingLog, error: existingLogError } = await weeklyLogsTable
    .select(
      "id, relationship_id, coachee_profile_id, week_start, week_end, gratitude, prayer_request, progress_summary, difficulty, message_to_coach, status, version, submitted_at, created_at, updated_at",
    )
    .eq("relationship_id", selectedRelationship.id)
    .eq("coachee_profile_id", me.data.profile.id)
    .eq("week_start", targetWeek.weekStart)
    .is("deleted_at", null)
    .maybeSingle();

  if (existingLogError) {
    logServerError(
      "MY_WEEKLY_LOG_LOOKUP_FAILED",
      existingLogError.message ?? "Weekly log lookup failed.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "WEEKLY_LOG_LOOKUP_FAILED",
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  // 작성 화면이 본 기록과 지금 저장된 기록이 같은지 확인한다.
  // 화면에 기록이 없었는데 지금은 있거나, 기록 ID·버전이 다르면 다른 화면에서 먼저 저장된 것이다.
  // 선택 칸에서 화면이 불러온 관계와 다른 관계를 골랐다면 그 관계의 기록은 본 적이 없으므로 "기록 없음"으로 본다.
  const expectedRelationshipId = normalizeRelationshipId(
    input.expected_relationship_id,
  );
  const sameRelationshipAsScreen =
    expectedRelationshipId.length === 0 ||
    expectedRelationshipId === selectedRelationship.id;
  const screenWeeklyLogId = sameRelationshipAsScreen ? expectedWeeklyLogId : null;
  const screenVersion = sameRelationshipAsScreen ? expectedVersion : null;

  if (existingLog) {
    if (
      existingLog.id !== screenWeeklyLogId ||
      existingLog.version !== screenVersion
    ) {
      return versionConflictError;
    }
  } else if (screenWeeklyLogId !== null) {
    return versionConflictError;
  }

  const now = new Date().toISOString();
  const nextStatus: WeeklyLogStatus = intent;

  if (!existingLog) {
    const insertPayload: WeeklyLogInsert = {
      relationship_id: selectedRelationship.id,
      coachee_profile_id: me.data.profile.id,
      week_start: targetWeek.weekStart,
      week_end: targetWeek.weekEnd,
      gratitude: gratitude.value,
      prayer_request: prayerRequest.value,
      progress_summary: progressSummary.value,
      difficulty: difficulty.value,
      message_to_coach: messageToCoach.value,
      status: nextStatus,
      version: 1,
      submitted_at: nextStatus === "submitted" ? now : null,
      created_at: now,
      updated_at: now,
    };

    const { error: insertError } = await weeklyLogsTable
      .insert(insertPayload)
      .select(
        "id, relationship_id, coachee_profile_id, week_start, week_end, gratitude, prayer_request, progress_summary, difficulty, message_to_coach, status, version, submitted_at, created_at, updated_at",
      )
      .single();

    if (insertError) {
      // 같은 관계·주차 고유 인덱스 위반: 다른 화면이 거의 동시에 처음 기록을 만든 경우
      if (insertError.code === "23505") {
        return versionConflictError;
      }

      logServerError(
        "MY_WEEKLY_LOG_CREATE_FAILED",
        insertError.message ?? "Weekly log create failed.",
      );
      return {
        ok: false,
        error: {
          status: 500,
        code: "WEEKLY_LOG_CREATE_FAILED",
          message: "지금 주간 기록을 저장할 수 없습니다.",
        },
      };
    }
  } else {
    // 제출한 기록을 임시 저장으로 되돌리는 것은 허용하지 않는다(제출 취소는 별도 절차).
    if (existingLog.status === "submitted" && nextStatus === "draft") {
      return {
        ok: false,
        error: {
          status: 409,
          code: "WEEKLY_LOG_ALREADY_SUBMITTED",
          message:
            "이미 제출한 주간 기록은 임시 저장으로 되돌릴 수 없습니다. 내용을 고친 뒤 다시 제출해 주세요.",
        },
      };
    }

    const updatePayload: WeeklyLogUpdate = {
      gratitude: gratitude.value,
      prayer_request: prayerRequest.value,
      progress_summary: progressSummary.value,
      difficulty: difficulty.value,
      message_to_coach: messageToCoach.value,
      status: nextStatus,
      submitted_at: nextStatus === "submitted" ? now : null,
      version: existingLog.version + 1,
      updated_at: now,
    };

    // 화면이 본 버전과 같을 때만 바꾼다. 그 사이 다른 저장이 끼어들면 바뀐 행이 없다.
    const { data: updatedLog, error: updateError } = await weeklyLogsTable
      .update(updatePayload)
      .eq("id", existingLog.id)
      .eq("coachee_profile_id", me.data.profile.id)
      .eq("version", existingLog.version)
      .is("deleted_at", null)
      .select(
        "id, relationship_id, coachee_profile_id, week_start, week_end, gratitude, prayer_request, progress_summary, difficulty, message_to_coach, status, version, submitted_at, created_at, updated_at",
      )
      .maybeSingle();

    if (updateError) {
      logServerError(
        "MY_WEEKLY_LOG_UPDATE_FAILED",
        updateError.message ?? "Weekly log update failed.",
      );
      return {
        ok: false,
        error: {
          status: 500,
        code: "WEEKLY_LOG_UPDATE_FAILED",
          message: "지금 주간 기록을 저장할 수 없습니다.",
      },
    };
  }

    if (!updatedLog) {
      return versionConflictError;
    }
  }

  return {
    ok: true,
    data: {
      relationshipId: selectedRelationship.id,
      status: nextStatus,
      weekStart: targetWeek.weekStart,
      savedToPreviousWeek: targetWeek.weekStart !== currentWeek.weekStart,
    },
  };
}

export async function removeMyWeeklyLog(input: {
  weekly_log_id?: unknown;
}): Promise<RemoveMyWeeklyLogResult> {
  const me = await getCurrentProfileAndRoles();

  if (!me.ok) {
    return {
      ok: false,
      error: {
        status: 401,
        code: me.error.code,
        message: me.error.message,
      },
    };
  }

  if (me.data.profile === null) {
    return {
      ok: false,
      error: {
        status: 404,
        code: "PROFILE_NOT_FOUND",
        message: "아직 프로필이 생성되지 않았습니다.",
      },
    };
  }

  const weeklyLogId =
    typeof input.weekly_log_id === "string" ? input.weekly_log_id.trim() : "";

  if (!weeklyLogId || !UUID_PATTERN.test(weeklyLogId)) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "INVALID_WEEKLY_LOG_ID",
        message: "주간 기록 ID를 확인할 수 없습니다.",
      },
    };
  }

  const { client: serviceClient, error: serviceClientError } =
    createSupabaseServiceClient();

  if (!serviceClient) {
    logWeeklyLogDeleteFailure("service client unavailable", {
      id: weeklyLogId,
      message: serviceClientError ?? undefined,
    });
    return {
      ok: false,
      error: {
        status: 500,
        code: "SERVICE_CLIENT_UNAVAILABLE",
        message: "주간 기록 처리에 실패했습니다.",
      },
    };
  }

  const weeklyLogsTable = createWeeklyLogsSoftDeleteTable(serviceClient);
  const { data: weeklyLog, error: lookupError } = await weeklyLogsTable
    .select("id, relationship_id, coachee_profile_id, deleted_at")
    .eq("id", weeklyLogId)
    .maybeSingle();

  if (lookupError) {
    logWeeklyLogDeleteFailure("weekly log lookup failed", {
      currentProfileId: me.data.profile.id,
      id: weeklyLogId,
      message: lookupError.message,
      code: lookupError.code,
      details: lookupError.details,
    });
    return {
      ok: false,
      error: {
        status: 500,
        code: "WEEKLY_LOG_LOOKUP_FAILED",
        message: "주간 기록 처리에 실패했습니다.",
      },
    };
  }

  if (!weeklyLog || weeklyLog.deleted_at) {
    return {
      ok: false,
      error: {
        status: 404,
        code: "WEEKLY_LOG_NOT_FOUND",
        message: "주간 기록을 찾을 수 없습니다.",
      },
    };
  }

  if (weeklyLog.coachee_profile_id !== me.data.profile.id) {
    return {
      ok: false,
      error: {
        status: 403,
        code: "WEEKLY_LOG_ACCESS_DENIED",
        message: "이 주간 기록에 접근할 권한이 없습니다.",
      },
    };
  }

  const relationshipsResult = await getOwnRelationships(
    serviceClient,
    me.data.profile.id,
  );

  if (relationshipsResult.error) {
    logWeeklyLogDeleteFailure("relationship validation failed", {
      currentProfileId: me.data.profile.id,
      id: weeklyLogId,
      message: relationshipsResult.error.message,
      code: relationshipsResult.error.code,
      details: relationshipsResult.error.details,
    });
    return {
      ok: false,
      error: {
        status: 500,
        code: "RELATIONSHIP_VALIDATION_FAILED",
        message: "주간 기록 처리에 실패했습니다.",
      },
    };
  }

  const hasOwnRelationship = relationshipsResult.relationships.some(
    (relationship) => relationship.id === weeklyLog.relationship_id,
  );

  if (!hasOwnRelationship) {
    return {
      ok: false,
      error: {
        status: 403,
        code: "WEEKLY_LOG_ACCESS_DENIED",
        message: "이 주간 기록에 접근할 권한이 없습니다.",
      },
    };
  }

  const now = new Date().toISOString();
  const { error: updateError } = await weeklyLogsTable
    .update({
      deleted_at: now,
      updated_at: now,
    })
    .eq("id", weeklyLogId)
    .eq("coachee_profile_id", me.data.profile.id)
    .is("deleted_at", null);

  if (updateError) {
    logWeeklyLogDeleteFailure("weekly log soft delete failed", {
      currentProfileId: me.data.profile.id,
      id: weeklyLogId,
      message: updateError.message,
      code: updateError.code,
      details: updateError.details,
    });
    return {
      ok: false,
      error: {
        status: 500,
        code: "WEEKLY_LOG_SOFT_DELETE_FAILED",
        message: "주간 기록 처리에 실패했습니다.",
      },
    };
  }

  return {
    ok: true,
  };
}

export async function getRecentMyWeeklyLogs({
  limit = 3,
  search = null,
  status = null,
  profileId = null,
  weekStartFrom = null,
  weekStartTo = null,
}: {
  limit?: number | null;
  search?: string | null;
  status?: string | null;
  /** 페이지에서 이미 조회한 profile id — profiles 재조회 생략 */
  profileId?: string | null;
  /** week_start 하한 (YYYY-MM-DD) */
  weekStartFrom?: string | null;
  /** week_start 상한 (YYYY-MM-DD) */
  weekStartTo?: string | null;
} = {}): Promise<RecentMyWeeklyLogsResult> {
  let coacheeProfileId: string;

  if (profileId) {
    const session = await getSession();
    if (!session.user) {
      return {
        ok: false,
        error: {
          status: 401,
          code: "UNAUTHORIZED",
          message: "로그인이 필요합니다.",
        },
      };
    }
    coacheeProfileId = profileId;
  } else {
    const me = await getCurrentProfileAndRoles();

    if (!me.ok) {
      return {
        ok: false,
        error: {
          status: 401,
          code: me.error.code,
          message: me.error.message,
        },
      };
    }

    if (me.data.profile === null) {
      return {
        ok: false,
        error: {
          status: 404,
          code: "PROFILE_NOT_FOUND",
          message: "아직 프로필이 생성되지 않았습니다.",
        },
      };
    }

    coacheeProfileId = me.data.profile.id;
  }

  const { client: serviceClient, error: serviceClientError } =
    createSupabaseServiceClient();

  if (!serviceClient) {
    logServerError(
      "SERVICE_CLIENT_UNAVAILABLE",
      serviceClientError ?? "Weekly log service client is unavailable.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "SERVICE_CLIENT_UNAVAILABLE",
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  const weeklyLogsListTable = createWeeklyLogsListTable(serviceClient);
  let query = weeklyLogsListTable
    .select(
      "id, relationship_id, coachee_profile_id, week_start, week_end, gratitude, prayer_request, progress_summary, difficulty, message_to_coach, status, version, submitted_at, created_at, updated_at",
    )
    .eq("coachee_profile_id", coacheeProfileId)
    .is("deleted_at", null);
  const normalizedWeekStartFrom = normalizeWeekStartDate(weekStartFrom);
  const normalizedWeekStartTo = normalizeWeekStartDate(weekStartTo);
  const normalizedStatus = normalizeOptionalWeeklyStatus(status);
  const searchPattern = buildIlikePattern(search);
  const normalizedLimit =
    limit === null ? MAX_RECENT_WEEKLY_LOGS_LIMIT : normalizePositiveInteger(limit);

  if (normalizedWeekStartFrom) {
    query = query.gte("week_start", normalizedWeekStartFrom);
  }

  if (normalizedWeekStartTo) {
    query = query.lte("week_start", normalizedWeekStartTo);
  }

  if (normalizedStatus) {
    query = query.eq("status", normalizedStatus);
  }

  if (searchPattern) {
    query = query.or(
      [
        `gratitude.ilike.${searchPattern}`,
        `prayer_request.ilike.${searchPattern}`,
        `progress_summary.ilike.${searchPattern}`,
        `difficulty.ilike.${searchPattern}`,
        `message_to_coach.ilike.${searchPattern}`,
      ].join(","),
    );
  }

  let orderedQuery = query
    .order("week_start", { ascending: false })
    .order("created_at", { ascending: false });

  if (normalizedLimit) {
    orderedQuery = orderedQuery.limit(normalizedLimit);
  }

  const { data, error } = await orderedQuery;

  if (error) {
    logServerError(
      "MY_WEEKLY_LOG_RECENT_LIST_FAILED",
      error.message ?? "Recent weekly log lookup failed.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "MY_WEEKLY_LOG_FETCH_FAILED",
        message: "지금 주간 기록을 불러올 수 없습니다.",
      },
    };
  }

  return {
    ok: true,
    data: (data ?? []).map(mapWeeklyLog),
  };
}
