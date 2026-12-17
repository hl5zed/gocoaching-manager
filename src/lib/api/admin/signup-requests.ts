import { randomBytes, randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  Database,
  ScopeType,
  SignupRequestRow,
  UserRole,
} from "@/types/database";

// Mirrors ROLE_SCOPE_RULES in src/app/api/admin/users/route.ts and
// src/app/admin/users/AdminUserDirectCreatePanel.tsx — this project already
// duplicates this map between client/server rather than sharing a module.
const ROLE_SCOPE_RULES: Partial<Record<UserRole, ScopeType[]>> = {
  country_admin: ["country"],
  organization_admin: ["organization"],
  church_admin: ["church"],
  group_leader: ["group"],
  coach_maker: ["organization", "church", "group"],
  coach: ["organization", "church", "group", "coach"],
  coachee: ["organization", "church", "group"],
};

export type SignupRequestApprovalAffiliation = {
  scopeType?: ScopeType | null;
  scopeId?: string | null;
  countryId?: string | null;
  regionId?: string | null;
  organizationId?: string | null;
  churchId?: string | null;
  groupId?: string | null;
};

type PostgrestErrorLike = {
  code?: string;
  message?: string;
};

export type SignupRequestActionError = {
  status: number;
  code: string;
  message: string;
};

export type SignupRequestActionResult<TData> =
  | { ok: true; data: TData }
  | { ok: false; error: SignupRequestActionError };

function logServerError(code: string, message: string) {
  console.error(`[${code}] ${message}`);
}

async function requireSuperAdmin(): Promise<
  { ok: true } | { ok: false; error: SignupRequestActionError }
> {
  const admin = await requireAdminProfile();

  if (!admin.ok) {
    return {
      ok: false,
      error: { status: admin.status, code: admin.code, message: admin.message },
    };
  }

  if (!admin.roles.includes("super_admin")) {
    return {
      ok: false,
      error: {
        status: 403,
        code: "SUPER_ADMIN_ROLE_REQUIRED",
        message: "이 작업은 최고 관리자만 수행할 수 있습니다.",
      },
    };
  }

  return { ok: true };
}

function generateTemporaryPassword() {
  return randomBytes(24).toString("base64url");
}

function isDuplicateAuthUserError(error: PostgrestErrorLike | null) {
  return (error?.message ?? "").toLowerCase().includes("already been registered");
}

type SignupRequestsUpdateValues = {
  status?: "approved" | "rejected";
  rejected_reason?: string | null;
  reviewed_by?: string;
  reviewed_at?: string;
  created_profile_id?: string | null;
  approval_claimed_at?: string | null;
  approval_claimed_by?: string | null;
  updated_at: string;
};

type SignupRequestsUpdateFilter = {
  eq: (
    column: "id" | "status" | "approval_claimed_at",
    value: string,
  ) => SignupRequestsUpdateFilter;
  is: (column: "deleted_at", value: null) => SignupRequestsUpdateFilter;
  or: (filters: string) => SignupRequestsUpdateFilter;
  select: (columns: string) => {
    maybeSingle: () => Promise<{
      data: { id: string } | null;
      error: PostgrestErrorLike | null;
    }>;
  };
};

// 승인 선점(approval_claimed_at)이 이 시간보다 오래되면 만료로 보고
// 다른 관리자가 다시 승인·반려할 수 있다(승인 도중 서버가 멈춘 경우 대비).
const APPROVAL_CLAIM_TIMEOUT_MS = 5 * 60 * 1000;

// "선점 없음 또는 만료된 선점" 조건(PostgREST or 필터).
function unclaimedOrStaleFilter(nowMs: number) {
  const staleBefore = new Date(nowMs - APPROVAL_CLAIM_TIMEOUT_MS).toISOString();
  return `approval_claimed_at.is.null,approval_claimed_at.lt.${staleBefore}`;
}

function createSignupRequestsListTable(client: SupabaseClient<Database>) {
  return client.from("signup_requests") as unknown as {
    select: (columns: string) => {
      eq: (
        column: "status",
        value: string,
      ) => {
        is: (
          column: "deleted_at",
          value: null,
        ) => {
          order: (
            column: string,
            options: { ascending: boolean },
          ) => Promise<{
            data: SignupRequestRow[] | null;
            error: PostgrestErrorLike | null;
          }>;
        };
      };
    };
  };
}

function createSignupRequestsLookupTable(client: SupabaseClient<Database>) {
  return client.from("signup_requests") as unknown as {
    select: (columns: string) => {
      eq: (
        column: "id",
        value: string,
      ) => {
        is: (
          column: "deleted_at",
          value: null,
        ) => {
          maybeSingle: () => Promise<{
            data: SignupRequestRow | null;
            error: PostgrestErrorLike | null;
          }>;
        };
      };
    };
  };
}

function createSignupRequestsUpdateTable(client: SupabaseClient<Database>) {
  return client.from("signup_requests") as unknown as {
    update: (values: SignupRequestsUpdateValues) => SignupRequestsUpdateFilter;
  };
}

// 승인 실패 시 이번 승인이 잡은 선점만 푼다(다른 관리자의 새 선점은 건드리지 않음).
async function releaseApprovalClaim(
  client: SupabaseClient<Database>,
  signupRequestId: string,
  claimedAt: string,
): Promise<"released" | "not_matched" | "error"> {
  const { data, error } = await createSignupRequestsUpdateTable(client)
    .update({
      approval_claimed_at: null,
      approval_claimed_by: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", signupRequestId)
    .eq("status", "pending")
    .eq("approval_claimed_at", claimedAt)
    .select("id")
    .maybeSingle();

  if (error) {
    logServerError(
      "SIGNUP_REQUEST_CLAIM_RELEASE_FAILED",
      `request ${signupRequestId}: ${error.message ?? ""}`,
    );
    return "error";
  }

  return data ? "released" : "not_matched";
}

function createProfileLookupTable(client: SupabaseClient<Database>) {
  return client.from("profiles") as unknown as {
    select: (columns: string) => {
      eq: (
        column: "email",
        value: string,
      ) => {
        is: (
          column: "deleted_at",
          value: null,
        ) => {
          maybeSingle: () => Promise<{
            data: { id: string } | null;
            error: PostgrestErrorLike | null;
          }>;
        };
      };
    };
  };
}

// finalize_signup_approval(0074)이 거부할 때 돌려주는 코드. 이 코드가 오면
// 응답이 도착한 것이므로 DB 트랜잭션이 확실히 되돌려졌다.
const SIGNUP_APPROVAL_REJECTIONS = [
  "SIGNUP_APPROVAL_INVALID_INPUT",
  "SIGNUP_APPROVAL_NOT_FOUND",
  "SIGNUP_APPROVAL_NOT_PENDING",
  "SIGNUP_APPROVAL_CLAIM_LOST",
  "SIGNUP_APPROVAL_EMAIL_REGISTERED",
] as const;

function isSameTimestamp(a: string | null, b: string) {
  if (!a) {
    return false;
  }

  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  return !Number.isNaN(aMs) && aMs === bMs;
}

// 최종 승인(finalize_signup_approval) 응답이 유실됐을 때 신청 건을 다시 읽어 판정한다.
// - approved_by_me: 이번 승인으로 확정됨(되돌리면 안 됨)
// - still_mine: 아직 대기 중이고 내 선점 그대로(반영 안 된 것이 확실)
// - processed_by_other: 다른 관리자가 반려·승인했거나 선점을 가져감
// - unknown: 다시 읽지 못함
type ApprovalOutcome =
  | "approved_by_me"
  | "still_mine"
  | "processed_by_other"
  | "unknown";

async function checkApprovalOutcome(
  client: SupabaseClient<Database>,
  signupRequestId: string,
  profileId: string,
  claimedAt: string,
): Promise<ApprovalOutcome> {
  const table = client.from("signup_requests") as unknown as {
    select: (columns: string) => {
      eq: (
        column: "id",
        value: string,
      ) => {
        maybeSingle: () => Promise<{
          data: {
            status: SignupRequestRow["status"];
            created_profile_id: string | null;
            approval_claimed_at: string | null;
            deleted_at: string | null;
          } | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
  };
  const { data, error } = await table
    .select("status, created_profile_id, approval_claimed_at, deleted_at")
    .eq("id", signupRequestId)
    .maybeSingle();

  if (error || !data) {
    logServerError(
      "SIGNUP_REQUEST_OUTCOME_RECHECK_FAILED",
      `request ${signupRequestId}: ${error?.message ?? "row not found"}`,
    );
    return "unknown";
  }

  if (data.status === "approved" && data.created_profile_id === profileId) {
    return "approved_by_me";
  }

  if (
    data.status === "pending" &&
    data.deleted_at === null &&
    isSameTimestamp(data.approval_claimed_at, claimedAt)
  ) {
    return "still_mine";
  }

  return "processed_by_other";
}

// ---------------------------------------------------------------------------
// 승인 처리 기록(0075 signup_approval_attempts)
// 인증 계정을 만들기 전에 기록하고, 끝나면 completed/cleaned로 바꾼다.
// 끊긴 승인(creating으로 남은 기록)은 recoverStaleSignupApprovalAttempts가 정리한다.
// ---------------------------------------------------------------------------

type SignupApprovalAttemptStatus = "creating" | "completed" | "cleaned";

type SignupApprovalAttemptRow = {
  id: string;
  signup_request_id: string;
  claimed_at: string;
  auth_user_id: string;
  profile_id: string;
  cleanup_attempts: number;
};

// 선점 만료(5분)보다 넉넉하게 기다린 뒤 정리한다.
const APPROVAL_ATTEMPT_STALE_MS = 10 * 60 * 1000;
// 목록을 열 때마다 정리하므로 한 번에 처리하는 건수를 작게 둔다.
const APPROVAL_ATTEMPT_RECOVERY_BATCH = 5;

function createSignupApprovalAttemptsTable(client: SupabaseClient<Database>) {
  return (client as unknown as SupabaseClient).from("signup_approval_attempts") as unknown as {
    insert: (values: {
      signup_request_id: string;
      claimed_at: string;
      admin_profile_id: string;
      auth_user_id: string;
      profile_id: string;
    }) => Promise<{ error: PostgrestErrorLike | null }>;
    update: (values: {
      status?: SignupApprovalAttemptStatus;
      cleanup_attempts?: number;
      last_error?: string | null;
      updated_at: string;
    }) => {
      eq: (
        column: "auth_user_id" | "status",
        value: string,
      ) => {
        eq: (
          column: "auth_user_id" | "status",
          value: string,
        ) => Promise<{ error: PostgrestErrorLike | null }>;
      };
    };
    select: (columns: string) => {
      eq: (
        column: "status",
        value: SignupApprovalAttemptStatus,
      ) => {
        lt: (
          column: "created_at",
          value: string,
        ) => {
          order: (
            column: "created_at",
            options: { ascending: boolean },
          ) => {
            limit: (count: number) => Promise<{
              data: SignupApprovalAttemptRow[] | null;
              error: PostgrestErrorLike | null;
            }>;
          };
        };
      };
    };
  };
}

// 처리 중(creating)인 기록만 바꾼다. 실패해도 승인 결과에는 영향이 없다
// (남은 기록은 정리 작업이 실제 데이터를 보고 다시 판정한다).
async function finishSignupApprovalAttempt(
  client: SupabaseClient<Database>,
  authUserId: string,
  status: "completed" | "cleaned",
) {
  const { error } = await createSignupApprovalAttemptsTable(client)
    .update({ status, updated_at: new Date().toISOString() })
    .eq("auth_user_id", authUserId)
    .eq("status", "creating");

  if (error) {
    logServerError(
      "SIGNUP_APPROVAL_ATTEMPT_UPDATE_FAILED",
      `auth user ${authUserId}: ${error.message ?? ""}`,
    );
  }
}

type AuthUserLookup = "exists" | "missing" | "unknown";

async function lookupAuthUser(
  client: SupabaseClient<Database>,
  authUserId: string,
): Promise<AuthUserLookup> {
  const { data, error } = await client.auth.admin.getUserById(authUserId);

  if (!error && data.user) {
    return "exists";
  }

  if (error?.status === 404) {
    return "missing";
  }

  logServerError(
    "SIGNUP_APPROVAL_AUTH_LOOKUP_FAILED",
    `auth user ${authUserId}: ${error?.message ?? "no user returned"}`,
  );
  return "unknown";
}

// 프로필이 있는지 확인한다. 프로필은 0074 함수 안에서 승인 확정과 함께만 만들어지므로
// 프로필 ID 또는 인증 계정에 연결된 프로필이 있으면 승인이 끝난 것이다.
async function hasProfileForAttempt(
  client: SupabaseClient<Database>,
  attempt: SignupApprovalAttemptRow,
): Promise<boolean | null> {
  const table = client.from("profiles") as unknown as {
    select: (columns: string) => {
      or: (filters: string) => {
        limit: (count: number) => Promise<{
          data: { id: string }[] | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
  };
  const { data, error } = await table
    .select("id")
    .or(`id.eq.${attempt.profile_id},auth_user_id.eq.${attempt.auth_user_id}`)
    .limit(1);

  if (error) {
    logServerError(
      "SIGNUP_APPROVAL_PROFILE_LOOKUP_FAILED",
      `attempt ${attempt.id}: ${error.message ?? ""}`,
    );
    return null;
  }

  return (data ?? []).length > 0;
}

async function recordCleanupFailure(
  client: SupabaseClient<Database>,
  attempt: SignupApprovalAttemptRow,
  message: string,
) {
  const { error } = await createSignupApprovalAttemptsTable(client)
    .update({
      cleanup_attempts: attempt.cleanup_attempts + 1,
      last_error: message.slice(0, 500),
      updated_at: new Date().toISOString(),
    })
    .eq("auth_user_id", attempt.auth_user_id)
    .eq("status", "creating");

  if (error) {
    logServerError(
      "SIGNUP_APPROVAL_ATTEMPT_UPDATE_FAILED",
      `attempt ${attempt.id}: ${error.message ?? ""}`,
    );
  }
}

async function recoverSignupApprovalAttempt(
  client: SupabaseClient<Database>,
  attempt: SignupApprovalAttemptRow,
) {
  const hadProfile = await hasProfileForAttempt(client, attempt);

  if (hadProfile === null) {
    return;
  }

  if (hadProfile) {
    await finishSignupApprovalAttempt(client, attempt.auth_user_id, "completed");
    return;
  }

  // 아직 이 승인의 선점이 남아 있으면 먼저 풀어, 이 승인이 더는 확정되지 않게 막는다.
  const release = await releaseApprovalClaim(
    client,
    attempt.signup_request_id,
    attempt.claimed_at,
  );

  if (release === "error") {
    return;
  }

  // 선점을 푸는 사이 승인이 확정됐을 수 있으니 한 번 더 확인한다.
  const hasProfileNow = await hasProfileForAttempt(client, attempt);

  if (hasProfileNow === null) {
    return;
  }

  if (hasProfileNow) {
    await finishSignupApprovalAttempt(client, attempt.auth_user_id, "completed");
    return;
  }

  const authUser = await lookupAuthUser(client, attempt.auth_user_id);

  if (authUser === "unknown") {
    await recordCleanupFailure(client, attempt, "auth user lookup failed");
    return;
  }

  if (authUser === "exists") {
    const { error: deleteError } = await client.auth.admin.deleteUser(
      attempt.auth_user_id,
    );

    if (deleteError && deleteError.status !== 404) {
      logServerError(
        "SIGNUP_APPROVAL_RECOVERY_AUTH_DELETE_FAILED",
        `auth user ${attempt.auth_user_id}: ${deleteError.message ?? ""}`,
      );
      await recordCleanupFailure(client, attempt, deleteError.message ?? "auth delete failed");
      return;
    }
  }

  await finishSignupApprovalAttempt(client, attempt.auth_user_id, "cleaned");
}

// 같은 신청 건에 대해 이전 승인(선점 만료)이 처리 중으로 남긴 기록을 먼저 정리한다.
// 선점은 5분, 일반 정리는 10분 뒤라서 그 사이 다시 승인하면 남은 인증 계정 때문에
// 새 계정 생성이 "이미 등록된 이메일"로 막혔다. 지금 선점은 이번 승인 것이므로
// 이전 승인은 더 확정될 수 없고(0074 함수는 선점 시각이 같을 때만 승인), 안전하게 정리할 수 있다.
// 실패해도 승인 흐름은 그대로 이어 간다(남은 기록은 일반 정리 작업이 다시 본다).
async function recoverPriorAttemptsForRequest(
  client: SupabaseClient<Database>,
  signupRequestId: string,
  currentClaimedAt: string,
) {
  try {
    const table = (client as unknown as SupabaseClient).from("signup_approval_attempts");
    const { data, error } = await table
      .select("id, signup_request_id, claimed_at, auth_user_id, profile_id, cleanup_attempts")
      .eq("signup_request_id", signupRequestId)
      .eq("status", "creating")
      .neq("claimed_at", currentClaimedAt)
      .order("created_at", { ascending: true })
      .limit(APPROVAL_ATTEMPT_RECOVERY_BATCH);

    if (error) {
      logServerError(
        "SIGNUP_APPROVAL_PRIOR_RECOVERY_LIST_FAILED",
        `request ${signupRequestId}: ${error.message ?? ""}`,
      );
      return;
    }

    for (const attempt of (data ?? []) as SignupApprovalAttemptRow[]) {
      await recoverSignupApprovalAttempt(client, attempt);
    }
  } catch (caught) {
    logServerError(
      "SIGNUP_APPROVAL_PRIOR_RECOVERY_FAILED",
      caught instanceof Error ? caught.message : String(caught),
    );
  }
}

// 10분 넘게 처리 중으로 남은 승인 기록을 정리한다. 실패해도 호출한 화면에는 영향이 없다.
async function recoverStaleSignupApprovalAttempts(client: SupabaseClient<Database>) {
  try {
    const staleBefore = new Date(Date.now() - APPROVAL_ATTEMPT_STALE_MS).toISOString();
    const { data, error } = await createSignupApprovalAttemptsTable(client)
      .select("id, signup_request_id, claimed_at, auth_user_id, profile_id, cleanup_attempts")
      .eq("status", "creating")
      .lt("created_at", staleBefore)
      .order("created_at", { ascending: true })
      .limit(APPROVAL_ATTEMPT_RECOVERY_BATCH);

    if (error) {
      logServerError("SIGNUP_APPROVAL_RECOVERY_LIST_FAILED", error.message ?? "");
      return;
    }

    for (const attempt of data ?? []) {
      await recoverSignupApprovalAttempt(client, attempt);
    }
  } catch (caught) {
    logServerError(
      "SIGNUP_APPROVAL_RECOVERY_FAILED",
      caught instanceof Error ? caught.message : String(caught),
    );
  }
}

export async function getPendingSignupRequests(): Promise<
  SignupRequestActionResult<SignupRequestRow[]>
> {
  const authorized = await requireSuperAdmin();

  if (!authorized.ok) {
    return authorized;
  }

  const { client, error: clientError } = createSupabaseAdminClient();

  if (!client) {
    logServerError(
      "SERVICE_CLIENT_UNAVAILABLE",
      clientError ?? "Signup request service client is unavailable.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "SERVICE_CLIENT_UNAVAILABLE",
        message: "지금 가입 신청 목록을 불러올 수 없습니다.",
      },
    };
  }

  // 끊긴 승인이 남긴 인증 계정·선점을 먼저 정리한다(정리된 선점은 목록에 바로 반영).
  await recoverStaleSignupApprovalAttempts(client);

  const signupRequestsTable = createSignupRequestsListTable(client);
  const { data, error } = await signupRequestsTable
    .select("*")
    .eq("status", "pending")
    .is("deleted_at", null)
    .order("created_at", { ascending: true });

  if (error) {
    logServerError("SIGNUP_REQUESTS_LIST_FAILED", error.message ?? "");
    return {
      ok: false,
      error: {
        status: 500,
        code: "SIGNUP_REQUESTS_LIST_FAILED",
        message: "지금 가입 신청 목록을 불러올 수 없습니다.",
      },
    };
  }

  return { ok: true, data: data ?? [] };
}

export async function approveSignupRequest({
  signupRequestId,
  affiliation,
}: {
  signupRequestId: string;
  affiliation?: SignupRequestApprovalAffiliation;
}): Promise<SignupRequestActionResult<{ profile_id: string }>> {
  const authorized = await requireSuperAdmin();

  if (!authorized.ok) {
    return authorized;
  }

  const admin = await requireAdminProfile();

  if (!admin.ok) {
    return {
      ok: false,
      error: { status: admin.status, code: admin.code, message: admin.message },
    };
  }

  const { client, error: clientError } = createSupabaseAdminClient();

  if (!client) {
    logServerError(
      "SERVICE_CLIENT_UNAVAILABLE",
      clientError ?? "Signup request service client is unavailable.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "SERVICE_CLIENT_UNAVAILABLE",
        message: "지금 가입 신청을 승인할 수 없습니다.",
      },
    };
  }

  const lookupTable = createSignupRequestsLookupTable(client);
  const { data: request, error: lookupError } = await lookupTable
    .select("*")
    .eq("id", signupRequestId)
    .is("deleted_at", null)
    .maybeSingle();

  if (lookupError) {
    logServerError("SIGNUP_REQUEST_LOOKUP_FAILED", lookupError.message ?? "");
    return {
      ok: false,
      error: {
        status: 500,
        code: "SIGNUP_REQUEST_LOOKUP_FAILED",
        message: "지금 가입 신청을 불러올 수 없습니다.",
      },
    };
  }

  if (!request || request.status !== "pending") {
    return {
      ok: false,
      error: {
        status: 409,
        code: "SIGNUP_REQUEST_NOT_PENDING",
        message: "이미 처리된 가입 신청입니다. 새로고침 후 다시 시도해 주세요.",
      },
    };
  }

  const allowedScopeTypes = ROLE_SCOPE_RULES[request.requested_role] ?? [];
  const effectiveScopeType =
    affiliation?.scopeType ?? request.scope_type;
  const effectiveScopeId = affiliation?.scopeId ?? request.scope_id;

  if (
    allowedScopeTypes.length > 0 &&
    !allowedScopeTypes.includes(effectiveScopeType)
  ) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "SIGNUP_REQUEST_INVALID_SCOPE_TYPE",
        message: "선택한 권한 범위 유형은 이 역할에 허용되지 않습니다.",
      },
    };
  }

  if (effectiveScopeType !== "global" && !effectiveScopeId) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "SIGNUP_REQUEST_SCOPE_ID_REQUIRED",
        message: "선택한 권한 범위에는 범위 대상을 지정해야 합니다.",
      },
    };
  }

  const profileLookupTable = createProfileLookupTable(client);
  const { data: existingProfile, error: existingProfileError } = await profileLookupTable
    .select("id")
    .eq("email", request.email)
    .is("deleted_at", null)
    .maybeSingle();

  if (existingProfileError) {
    logServerError(
      "SIGNUP_REQUEST_PROFILE_LOOKUP_FAILED",
      existingProfileError.message ?? "",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "SIGNUP_REQUEST_PROFILE_LOOKUP_FAILED",
        message: "지금 가입 신청을 승인할 수 없습니다.",
      },
    };
  }

  if (existingProfile !== null) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "SIGNUP_REQUEST_EMAIL_ALREADY_REGISTERED",
        message: "이미 등록된 이메일입니다.",
      },
    };
  }

  // 계정을 만들기 전에 신청 건을 선점한다. 선점 중에는 다른 관리자의
  // 승인·반려가 막힌다(5분 지나면 만료).
  const claimNowMs = Date.now();
  const claimedAt = new Date(claimNowMs).toISOString();
  const { data: claimed, error: claimError } = await createSignupRequestsUpdateTable(client)
    .update({
      approval_claimed_at: claimedAt,
      approval_claimed_by: admin.profile.id,
      updated_at: claimedAt,
    })
    .eq("id", request.id)
    .eq("status", "pending")
    .is("deleted_at", null)
    .or(unclaimedOrStaleFilter(claimNowMs))
    .select("id")
    .maybeSingle();

  if (claimError) {
    logServerError("SIGNUP_REQUEST_CLAIM_FAILED", claimError.message ?? "");
    return {
      ok: false,
      error: {
        status: 500,
        code: "SIGNUP_REQUEST_CLAIM_FAILED",
        message: "지금 가입 신청을 승인할 수 없습니다.",
      },
    };
  }

  if (!claimed) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "SIGNUP_REQUEST_NOT_PENDING",
        message:
          "다른 관리자가 이 가입 신청을 처리하는 중이거나 이미 처리했습니다. 새로고침 후 다시 확인해 주세요.",
      },
    };
  }

  // 선점이 만료된 이전 승인이 남긴 인증 계정이 있으면 먼저 정리한다.
  await recoverPriorAttemptsForRequest(client, request.id, claimedAt);

  // 인증 계정 ID와 프로필 ID를 미리 정해 처리 기록에 남긴다. 계정 생성 응답이
  // 유실되거나 서버가 중간에 꺼져도 정리 작업이 어떤 계정을 지울지 알 수 있다.
  // 프로필 ID는 응답 유실 시 신청 행의 created_profile_id로 확정 여부를 확인하는 데도 쓴다.
  const authUserId = randomUUID();
  const profileId = randomUUID();

  const { error: attemptError } = await createSignupApprovalAttemptsTable(client).insert({
    signup_request_id: request.id,
    claimed_at: claimedAt,
    admin_profile_id: admin.profile.id,
    auth_user_id: authUserId,
    profile_id: profileId,
  });

  if (attemptError) {
    // 기록 없이 계정을 만들면 끊겼을 때 정리할 수 없으므로 여기서 멈춘다.
    logServerError("SIGNUP_APPROVAL_ATTEMPT_CREATE_FAILED", attemptError.message ?? "");
    await releaseApprovalClaim(client, request.id, claimedAt);
    return {
      ok: false,
      error: {
        status: 500,
        code: "SIGNUP_APPROVAL_ATTEMPT_CREATE_FAILED",
        message: "지금 가입 신청을 승인할 수 없습니다. 잠시 후 다시 시도해 주세요.",
      },
    };
  }

  const { data: authData, error: authError } = await client.auth.admin.createUser({
    id: authUserId,
    email: request.email,
    password: generateTemporaryPassword(),
    email_confirm: true,
    user_metadata: {
      full_name: request.name,
      role: request.requested_role,
    },
  });

  if (authError || authData.user?.id !== authUserId) {
    logServerError("SIGNUP_REQUEST_AUTH_CREATE_FAILED", authError?.message ?? "");

    // 응답만 유실되고 계정은 만들어졌을 수 있으니 미리 정한 ID로 확인한다.
    const authUser = await lookupAuthUser(client, authUserId);
    // 인증 서버의 오류 응답이 도착했으면 생성 요청은 끝난 것이라 "없음"을 믿을 수 있다.
    // 응답 없이 끊겼으면 요청이 늦게 처리될 수 있어 "없음"도 확정하지 않는다.
    const authResponseArrived =
      typeof authError?.status === "number" && authError.status > 0;

    if (authUser === "unknown" || (authUser === "missing" && !authResponseArrived)) {
      // 계정이 생겼는지 모르므로 기록을 처리 중으로 두고 정리 작업에 맡긴다.
      return {
        ok: false,
        error: {
          status: 500,
          code: "SIGNUP_REQUEST_AUTH_CREATE_UNCONFIRMED",
          message:
            "계정 생성 결과를 확인하지 못했습니다. 잠시 후 새로고침해 가입 신청 상태를 확인해 주세요.",
        },
      };
    }

    if (authUser === "missing") {
      await releaseApprovalClaim(client, request.id, claimedAt);
      await finishSignupApprovalAttempt(client, authUserId, "cleaned");
      return {
        ok: false,
        error: {
          status: isDuplicateAuthUserError(authError) ? 409 : 500,
          code: isDuplicateAuthUserError(authError)
            ? "SIGNUP_REQUEST_EMAIL_ALREADY_REGISTERED"
            : "SIGNUP_REQUEST_AUTH_CREATE_FAILED",
          message: isDuplicateAuthUserError(authError)
            ? "이미 등록된 이메일입니다."
            : "계정 생성 중 오류가 발생했습니다.",
        },
      };
    }
    // exists: 계정은 실제로 만들어졌으므로 그대로 승인을 이어 간다.
  }

  // 프로필 생성·역할 부여·신청 승인 확정을 DB 한 트랜잭션으로 처리한다(0074).
  // 실패하면 셋 다 되돌려지므로 앱은 인증 계정만 정리하면 된다.
  const { data: finalized, error: finalizeError } = await client.rpc(
    "finalize_signup_approval",
    {
      p_signup_request_id: request.id,
      p_claimed_at: claimedAt,
      p_admin_profile_id: admin.profile.id,
      p_profile_id: profileId,
      p_auth_user_id: authUserId,
      p_scope_type: effectiveScopeType,
      p_scope_id: effectiveScopeType === "global" ? null : effectiveScopeId,
      p_country_id: affiliation?.countryId || null,
      p_region_id: affiliation?.regionId || null,
      p_organization_id: affiliation?.organizationId || null,
      p_church_id: affiliation?.churchId || null,
      p_group_id: affiliation?.groupId || null,
    },
  );

  const finalizedRow = Array.isArray(finalized) ? finalized[0] : null;

  if (!finalizeError && finalizedRow?.approved_profile_id === profileId) {
    await finishSignupApprovalAttempt(client, authUserId, "completed");
    return { ok: true, data: { profile_id: profileId } };
  }

  const finalizeMessage =
    finalizeError?.message ?? "finalize_signup_approval returned no row";
  logServerError("SIGNUP_REQUEST_FINALIZE_FAILED", finalizeMessage);

  // DB가 거부 코드를 돌려준 경우는 응답이 도착한 것이므로 트랜잭션이 확실히 되돌려졌다.
  const rejection =
    SIGNUP_APPROVAL_REJECTIONS.find((code) => finalizeMessage.includes(code)) ?? null;
  let processedByOther =
    rejection === "SIGNUP_APPROVAL_NOT_PENDING" ||
    rejection === "SIGNUP_APPROVAL_CLAIM_LOST" ||
    rejection === "SIGNUP_APPROVAL_NOT_FOUND";

  if (!rejection) {
    // 응답 유실 등으로 결과를 모른다. 신청 건을 다시 읽어 확인한 뒤에만 정리한다.
    let outcome = await checkApprovalOutcome(client, request.id, profileId, claimedAt);

    if (outcome === "still_mine") {
      // 먼저 내 선점을 풀어, 늦게 도착한 승인 처리가 더는 적용되지 않게 막는다
      // (DB 함수는 내 선점일 때만 승인한다).
      const release = await releaseApprovalClaim(client, request.id, claimedAt);

      if (release !== "released") {
        outcome = await checkApprovalOutcome(client, request.id, profileId, claimedAt);

        if (outcome === "still_mine") {
          outcome = "unknown";
        }
      }
    }

    if (outcome === "approved_by_me") {
      await finishSignupApprovalAttempt(client, authUserId, "completed");
      return { ok: true, data: { profile_id: profileId } };
    }

    if (outcome === "unknown") {
      // 승인 여부를 모르므로 아무것도 지우지 않고 선점도 그대로 둔다.
      // 처리 기록이 남아 있으므로 정리 작업이 나중에 실제 데이터를 보고 정리한다.
      return {
        ok: false,
        error: {
          status: 500,
          code: "SIGNUP_REQUEST_UPDATE_UNCONFIRMED",
          message:
            "승인 결과를 확인하지 못했습니다. 잠시 후 새로고침해 가입 신청 상태와 회원 목록을 확인해 주세요.",
        },
      };
    }

    processedByOther = outcome === "processed_by_other";
  } else {
    // 내 선점이 남아 있으면 푼다(다른 관리자의 선점은 건드리지 않음).
    await releaseApprovalClaim(client, request.id, claimedAt);
  }

  // 여기까지 오면 이번 승인은 확정되지 않았고 프로필·역할도 없다. 인증 계정만 정리한다.
  const { error: authDeleteError } = await client.auth.admin.deleteUser(authUserId);
  const cleanedUp = !authDeleteError || authDeleteError.status === 404;

  if (cleanedUp) {
    await finishSignupApprovalAttempt(client, authUserId, "cleaned");
  } else {
    // 처리 기록을 처리 중으로 남겨 정리 작업이 다시 시도하게 한다.
    logServerError(
      "SIGNUP_REQUEST_ROLLBACK_AUTH_FAILED",
      `auth user ${authUserId}: ${authDeleteError?.message ?? ""}`,
    );
  }

  if (rejection === "SIGNUP_APPROVAL_EMAIL_REGISTERED") {
    return {
      ok: false,
      error: {
        status: 409,
        code: "SIGNUP_REQUEST_EMAIL_ALREADY_REGISTERED",
        message: "이미 등록된 이메일입니다.",
      },
    };
  }

  if (processedByOther) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "SIGNUP_REQUEST_NOT_PENDING",
        message: cleanedUp
          ? "승인하는 사이 다른 관리자가 이 가입 신청을 처리했습니다. 만들던 계정은 취소했습니다. 새로고침 후 확인해 주세요."
          : "승인하는 사이 다른 관리자가 이 가입 신청을 처리했습니다. 만들던 계정을 정리하지 못했으니 회원 목록을 확인해 주세요.",
      },
    };
  }

  return {
    ok: false,
    error: {
      status: 500,
      code: "SIGNUP_REQUEST_UPDATE_FAILED",
      message: cleanedUp
        ? "가입 승인 처리 중 오류가 발생해 만들던 계정을 취소했습니다. 다시 시도해 주세요."
        : "가입 승인 처리 중 오류가 발생했고 만들던 계정을 정리하지 못했습니다. 회원 목록을 확인해 주세요.",
    },
  };
}

export async function rejectSignupRequest({
  signupRequestId,
  reason,
}: {
  signupRequestId: string;
  reason: string | null;
}): Promise<SignupRequestActionResult<{ id: string }>> {
  const authorized = await requireSuperAdmin();

  if (!authorized.ok) {
    return authorized;
  }

  const admin = await requireAdminProfile();

  if (!admin.ok) {
    return {
      ok: false,
      error: { status: admin.status, code: admin.code, message: admin.message },
    };
  }

  const { client, error: clientError } = createSupabaseAdminClient();

  if (!client) {
    logServerError(
      "SERVICE_CLIENT_UNAVAILABLE",
      clientError ?? "Signup request service client is unavailable.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "SERVICE_CLIENT_UNAVAILABLE",
        message: "지금 가입 신청을 반려할 수 없습니다.",
      },
    };
  }

  const now = new Date().toISOString();
  const updateTable = createSignupRequestsUpdateTable(client);
  const { data, error } = await updateTable
    .update({
      status: "rejected",
      rejected_reason: reason,
      reviewed_by: admin.profile.id,
      reviewed_at: now,
      approval_claimed_at: null,
      approval_claimed_by: null,
      updated_at: now,
    })
    .eq("id", signupRequestId)
    .eq("status", "pending")
    .is("deleted_at", null)
    .or(unclaimedOrStaleFilter(Date.now()))
    .select("id")
    .maybeSingle();

  if (error) {
    logServerError("SIGNUP_REQUEST_REJECT_FAILED", error.message ?? "");
    return {
      ok: false,
      error: {
        status: 500,
        code: "SIGNUP_REQUEST_REJECT_FAILED",
        message: "가입 신청 반려 중 오류가 발생했습니다.",
      },
    };
  }

  if (!data) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "SIGNUP_REQUEST_NOT_PENDING",
        message:
          "다른 관리자가 이 가입 신청을 승인하는 중이거나 이미 처리했습니다. 새로고침 후 다시 확인해 주세요.",
      },
    };
  }

  return { ok: true, data: { id: data.id } };
}
