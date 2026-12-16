import { randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  Database,
  ProfileInsert,
  ScopeType,
  SignupRequestRow,
  UserRole,
  UserRoleInsert,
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

function createProfilesTable(client: SupabaseClient<Database>) {
  return client.from("profiles") as unknown as {
    insert: (values: ProfileInsert) => {
      select: (columns: string) => {
        single: () => Promise<{
          data: { id: string } | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
    delete: () => {
      eq: (column: "id", value: string) => Promise<{ error: PostgrestErrorLike | null }>;
    };
  };
}

function createUserRolesTable(client: SupabaseClient<Database>) {
  return client.from("user_roles") as unknown as {
    insert: (values: UserRoleInsert) => Promise<{ error: PostgrestErrorLike | null }>;
    delete: () => {
      eq: (
        column: "profile_id",
        value: string,
      ) => Promise<{ error: PostgrestErrorLike | null }>;
    };
  };
}

// 승인 마지막 단계(신청 상태 변경)가 실패하면 — 예: 다른 관리자가 그 사이에
// 반려를 확정한 경우 — 이번 승인에서 만든 역할·프로필·인증 계정을 되돌린다.
// 앞 단계 삭제가 실패하면 뒤 단계는 건너뛴다(남은 데이터 서로 연결 유지).
async function rollbackApprovedAccount(
  client: SupabaseClient<Database>,
  profileId: string,
  authUserId: string,
): Promise<boolean> {
  const { error: roleDeleteError } = await createUserRolesTable(client)
    .delete()
    .eq("profile_id", profileId);

  if (roleDeleteError) {
    logServerError(
      "SIGNUP_REQUEST_ROLLBACK_ROLE_FAILED",
      `profile ${profileId}: ${roleDeleteError.message ?? ""}`,
    );
    return false;
  }

  const { error: profileDeleteError } = await createProfilesTable(client)
    .delete()
    .eq("id", profileId);

  if (profileDeleteError) {
    logServerError(
      "SIGNUP_REQUEST_ROLLBACK_PROFILE_FAILED",
      `profile ${profileId}: ${profileDeleteError.message ?? ""}`,
    );
    return false;
  }

  const { error: authDeleteError } = await client.auth.admin.deleteUser(authUserId);

  if (authDeleteError) {
    logServerError(
      "SIGNUP_REQUEST_ROLLBACK_AUTH_FAILED",
      `auth user ${authUserId}: ${authDeleteError.message ?? ""}`,
    );
    return false;
  }

  return true;
}

// 저장 요청의 응답이 오류로 왔다고 해서 DB에 반영되지 않았다고 단정할 수 없다
// (응답만 유실될 수 있음). 그래서 되돌리기 전에 실제 상태를 다시 조회한다.
// "unknown"이면 아무것도 지우지 않는다.
type SavedCheck = "saved" | "not_saved" | "unknown";

function isSameTimestamp(a: string | null, b: string) {
  if (!a) {
    return false;
  }

  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  return !Number.isNaN(aMs) && aMs === bMs;
}

async function checkProfileSavedForAuthUser(
  client: SupabaseClient<Database>,
  authUserId: string,
): Promise<{ result: SavedCheck; profileId: string | null }> {
  const table = client.from("profiles") as unknown as {
    select: (columns: string) => {
      eq: (
        column: "auth_user_id",
        value: string,
      ) => {
        maybeSingle: () => Promise<{
          data: { id: string } | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
  };
  const { data, error } = await table
    .select("id")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (error) {
    logServerError(
      "SIGNUP_REQUEST_PROFILE_RECHECK_FAILED",
      `auth user ${authUserId}: ${error.message ?? ""}`,
    );
    return { result: "unknown", profileId: null };
  }

  return data
    ? { result: "saved", profileId: data.id }
    : { result: "not_saved", profileId: null };
}

async function checkRoleSavedForProfile(
  client: SupabaseClient<Database>,
  profileId: string,
  role: UserRole,
): Promise<SavedCheck> {
  const table = client.from("user_roles") as unknown as {
    select: (columns: string) => {
      eq: (
        column: "profile_id" | "role",
        value: string,
      ) => {
        eq: (
          column: "profile_id" | "role",
          value: string,
        ) => {
          limit: (count: number) => Promise<{
            data: { id: string }[] | null;
            error: PostgrestErrorLike | null;
          }>;
        };
      };
    };
  };
  const { data, error } = await table
    .select("id")
    .eq("profile_id", profileId)
    .eq("role", role)
    .limit(1);

  if (error) {
    logServerError(
      "SIGNUP_REQUEST_ROLE_RECHECK_FAILED",
      `profile ${profileId}: ${error.message ?? ""}`,
    );
    return "unknown";
  }

  return (data ?? []).length > 0 ? "saved" : "not_saved";
}

// 최종 승인 저장의 결과를 신청 건을 다시 읽어 판정한다.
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

  const { data: authData, error: authError } = await client.auth.admin.createUser({
    email: request.email,
    password: generateTemporaryPassword(),
    email_confirm: true,
    user_metadata: {
      full_name: request.name,
      role: request.requested_role,
    },
  });

  if (authError || !authData.user) {
    logServerError("SIGNUP_REQUEST_AUTH_CREATE_FAILED", authError?.message ?? "");
    await releaseApprovalClaim(client, request.id, claimedAt);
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

  const authUserId = authData.user.id;
  const profilesTable = createProfilesTable(client);
  const profileInsert: ProfileInsert = {
    auth_user_id: authUserId,
    full_name: request.name,
    display_name: request.name,
    email: request.email,
    primary_role: request.requested_role,
    status: "active",
    preferred_language: request.requested_locale ?? "ko",
    country_id: affiliation?.countryId || null,
    region_id: affiliation?.regionId || null,
    organization_id: affiliation?.organizationId || null,
    church_id: affiliation?.churchId || null,
    group_id: affiliation?.groupId || null,
  };
  const { data: profile, error: profileError } = await profilesTable
    .insert(profileInsert)
    .select("id")
    .single();

  let profileId = profile?.id ?? null;

  if (profileError || !profileId) {
    logServerError("SIGNUP_REQUEST_PROFILE_CREATE_FAILED", profileError?.message ?? "");

    // 응답만 유실되고 프로필은 저장됐을 수 있으니 다시 확인한다.
    const profileCheck = await checkProfileSavedForAuthUser(client, authUserId);

    if (profileCheck.result === "saved" && profileCheck.profileId) {
      profileId = profileCheck.profileId;
    } else if (profileCheck.result === "unknown") {
      // 저장 여부를 모르므로 아무것도 지우지 않는다. 선점은 5분 뒤 만료되고,
      // 같은 이메일 재승인은 이메일 중복 확인에서 막힌다.
      return {
        ok: false,
        error: {
          status: 500,
          code: "SIGNUP_REQUEST_PROFILE_CREATE_UNCONFIRMED",
          message:
            "프로필 생성 결과를 확인하지 못했습니다. 잠시 후 새로고침해 회원 목록과 가입 신청 상태를 확인해 주세요.",
        },
      };
    } else {
      await client.auth.admin.deleteUser(authUserId);
      await releaseApprovalClaim(client, request.id, claimedAt);
      return {
        ok: false,
        error: {
          status: 500,
          code: "SIGNUP_REQUEST_PROFILE_CREATE_FAILED",
          message: "프로필 생성 중 오류가 발생했습니다.",
        },
      };
    }
  }

  const userRolesTable = createUserRolesTable(client);
  const roleInsert: UserRoleInsert = {
    profile_id: profileId,
    role: request.requested_role,
    scope_type: effectiveScopeType,
    scope_id: effectiveScopeType === "global" ? null : effectiveScopeId,
    granted_by: admin.profile.id,
    status: "active",
    is_active: true,
  };
  const { error: roleError } = await userRolesTable.insert(roleInsert);

  if (roleError) {
    logServerError("SIGNUP_REQUEST_ROLE_CREATE_FAILED", roleError.message ?? "");

    // 응답만 유실되고 역할은 저장됐을 수 있으니 다시 확인한다.
    const roleCheck = await checkRoleSavedForProfile(
      client,
      profileId,
      request.requested_role,
    );

    if (roleCheck === "unknown") {
      return {
        ok: false,
        error: {
          status: 500,
          code: "SIGNUP_REQUEST_ROLE_CREATE_UNCONFIRMED",
          message:
            "역할 부여 결과를 확인하지 못했습니다. 잠시 후 새로고침해 회원 목록과 가입 신청 상태를 확인해 주세요.",
        },
      };
    }

    if (roleCheck === "not_saved") {
      await profilesTable.delete().eq("id", profileId);
      await client.auth.admin.deleteUser(authUserId);
      await releaseApprovalClaim(client, request.id, claimedAt);
      return {
        ok: false,
        error: {
          status: 500,
          code: "SIGNUP_REQUEST_ROLE_CREATE_FAILED",
          message: "역할 부여 중 오류가 발생했습니다.",
        },
      };
    }
    // saved: 역할이 실제로 저장됐으므로 그대로 최종 승인 단계로 진행한다.
  }

  const now = new Date().toISOString();
  const updateTable = createSignupRequestsUpdateTable(client);
  const { data: updated, error: updateError } = await updateTable
    .update({
      status: "approved",
      reviewed_by: admin.profile.id,
      reviewed_at: now,
      created_profile_id: profileId,
      approval_claimed_at: null,
      approval_claimed_by: null,
      updated_at: now,
    })
    .eq("id", request.id)
    .eq("status", "pending")
    .eq("approval_claimed_at", claimedAt)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (updateError || !updated) {
    logServerError(
      "SIGNUP_REQUEST_UPDATE_FAILED",
      updateError?.message ??
        "signup request claim was lost (expired and processed concurrently)",
    );

    // 오류 응답이어도 DB에는 승인이 반영됐을 수 있다(응답 유실).
    // 신청 건을 다시 읽어 확인한 뒤에만 되돌린다.
    const outcome = await checkApprovalOutcome(
      client,
      request.id,
      profileId,
      claimedAt,
    );

    if (outcome === "approved_by_me") {
      return { ok: true, data: { profile_id: profileId } };
    }

    if (outcome === "unknown") {
      // 승인 여부를 모르므로 아무것도 지우지 않고 선점도 그대로 둔다.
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

    let finalOutcome: ApprovalOutcome = outcome;

    if (outcome === "still_mine") {
      // 먼저 내 선점을 풀어, 늦게 도착한 승인 저장이 더는 적용되지 않게 막은
      // 뒤에 되돌린다(최종 저장은 내 선점일 때만 적용됨).
      const release = await releaseApprovalClaim(client, request.id, claimedAt);

      if (release !== "released") {
        finalOutcome = await checkApprovalOutcome(
          client,
          request.id,
          profileId,
          claimedAt,
        );

        if (finalOutcome === "approved_by_me") {
          return { ok: true, data: { profile_id: profileId } };
        }

        if (finalOutcome !== "processed_by_other") {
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
      }
    }

    const rolledBack = await rollbackApprovedAccount(client, profileId, authUserId);

    if (finalOutcome === "processed_by_other") {
      // 그 사이 다른 관리자가 반려·승인했거나 선점을 가져감.
      return {
        ok: false,
        error: {
          status: 409,
          code: "SIGNUP_REQUEST_NOT_PENDING",
          message: rolledBack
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
        message: rolledBack
          ? "가입 신청 상태 갱신 중 오류가 발생해 만들던 계정을 취소했습니다. 다시 시도해 주세요."
          : "가입 신청 상태 갱신 중 오류가 발생했고 만들던 계정을 정리하지 못했습니다. 회원 목록을 확인해 주세요.",
      },
    };
  }

  return { ok: true, data: { profile_id: profileId } };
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
