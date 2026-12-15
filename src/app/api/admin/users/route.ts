import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import {
  areProfileIdsWithinAdminScope,
  resolveAdminProfileScope,
  type AdminProfileScopeFilter,
} from "@/lib/auth/admin-scope";
import {
  createApiPerformanceLogger,
  logApiPerformance,
} from "@/lib/performance";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  SCOPE_TYPES,
  USER_ROLES,
  type ProfileInsert,
  type ProfileStatus,
  type ProfileUpdate,
  type ScopeType,
  type UserRole,
  type UserRoleInsert,
  type UserRoleStatus,
} from "@/types/database";


const noStoreHeaders = {
  "Cache-Control": "no-store",
};
const PATCH_PERFORMANCE_ROUTE = "/api/admin/users:PATCH";
const performanceIntentStages = new Set([
  "add_role",
  "create_profile",
  "update_profile",
  "update_role",
  "update_role_status",
  "update_role_scope",
  "update_status",
]);
const allowedRoles = new Set<UserRole>(USER_ROLES);
const allowedScopes = new Set<ScopeType>(SCOPE_TYPES);
const ROLE_SCOPE_RULES: Partial<Record<UserRole, ScopeType[]>> = {
  country_admin: ["country"],
  organization_admin: ["organization"],
  church_admin: ["church"],
  group_leader: ["group"],
  coach_maker: ["country", "organization", "church", "group"],
  coach: ["organization", "church", "group", "coach"],
  coachee: ["organization", "church", "group"],
};

type InsertSingleResult<TData> = Promise<{
  data: TData | null;
  error: { message?: string } | null;
}>;
type ProfilesInsertTable = {
  insert: (values: ProfileInsert) => {
    select: (columns: string) => {
      single: () => InsertSingleResult<{ id: string }>;
    };
  };
  update: (values: ProfileUpdate) => {
    eq: (column: "id", value: string) => Promise<{ error: { message?: string } | null }>;
  };
  delete: () => {
    eq: (column: "id", value: string) => Promise<{ error: { message?: string } | null }>;
  };
};
type UserRolesInsertTable = {
  insert: (values: UserRoleInsert) => Promise<{ error: { message?: string } | null }>;
};
type UserRolesUpdateTable = {
  update: (values: {
    role?: UserRole;
    scope_type?: ScopeType;
    scope_id?: string | null;
    status?: UserRoleStatus;
    is_active?: boolean;
    updated_at?: string;
  }) => {
    eq: (column: "id", value: string) => {
      eq: (column: "profile_id" | "status", value: string) => {
        is: (
          column: "deleted_at",
          value: null,
        ) => Promise<{ error: { message?: string } | null }>;
      };
    };
  };
};
type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>["client"]>;
type ApiPerformanceLogger = {
  mark: (stage: string, resultCount?: number) => void;
};
type ExistingProfileLookup = {
  id: string;
};
type ExistingCountryLookup = {
  id: string;
  is_active: boolean | null;
};
type ExistingOrganizationLookup = {
  id: string;
};
type ExistingLookup = {
  id: string;
};
type ProfileRoleLookup = {
  id: string;
  auth_user_id: string | null;
  primary_role: UserRole | null;
  status: ProfileStatus;
};
type ActiveRoleLookup = {
  id: string;
  role: UserRole;
  scope_type: ScopeType;
  scope_id: string | null;
};
type RoleStatusLookup = ActiveRoleLookup & {
  status: UserRoleStatus;
  is_active: boolean;
};

type CreateUserStage =
  | "auth"
  | "validation"
  | "profile"
  | "role"
  | "service";

type AffiliationLookupResult = {
  exists: boolean;
  ok: boolean;
};
type ProfileAffiliation = {
  country_id?: string | null;
  region_id?: string | null;
  organization_id?: string | null;
  church_id?: string | null;
  group_id?: string | null;
  cohort_id?: string | null;
};
type ScopeCondition = {
  column: keyof ProfileAffiliation;
  value: string;
};

function normalizeText(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeEmail(value: FormDataEntryValue | null) {
  return normalizeText(value).toLowerCase();
}

function normalizeOptionalText(value: FormDataEntryValue | null, maxLength: number) {
  const text = normalizeText(value);

  if (text.length === 0) {
    return {
      ok: true as const,
      value: null,
    };
  }

  if (text.length > maxLength) {
    return {
      ok: false as const,
      value: null,
    };
  }

  return {
    ok: true as const,
    value: text,
  };
}

function normalizeOptionalUuid(value: FormDataEntryValue | null) {
  const text = normalizeText(value);

  if (text.length === 0) {
    return {
      ok: true as const,
      value: null,
    };
  }

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!uuidPattern.test(text)) {
    return {
      ok: false as const,
      value: null,
    };
  }

  return {
    ok: true as const,
    value: text,
  };
}

function normalizeOptionalGeneration(value: FormDataEntryValue | null) {
  const text = normalizeText(value);

  if (text.length === 0) {
    return {
      ok: true as const,
      value: null,
    };
  }

  const generationMatch = text.match(/^(\d+)(?:\s*세대)?$/);
  const parsed = generationMatch
    ? Number.parseInt(generationMatch[1] ?? "", 10)
    : Number.NaN;

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99) {
    return {
      ok: false as const,
      value: null,
    };
  }

  return {
    ok: true as const,
    value: parsed,
  };
}

async function countryExists(adminClient: AdminClient, countryId: string) {
  const { data, error } = await adminClient
    .from("countries")
    .select("id, is_active")
    .eq("id", countryId)
    .maybeSingle();

  if (error) {
    console.error("[ADMIN_USERS_CREATE_INVALID_COUNTRY]", error.message);
    return {
      ok: false as const,
      exists: false,
    };
  }

  return {
    ok: true as const,
    exists: (data as ExistingCountryLookup | null) !== null,
    isActive: (data as ExistingCountryLookup | null)?.is_active !== false,
  };
}

async function organizationExists(
  adminClient: AdminClient,
  organizationId: string,
) {
  const { data, error } = await adminClient
    .from("organizations")
    .select("id")
    .eq("id", organizationId)
    .maybeSingle();

  if (error) {
    console.error("[ADMIN_USERS_ORGANIZATION_LOOKUP_FAILED]", error.message);
    return {
      ok: false as const,
      exists: false,
    };
  }

  return {
    ok: true as const,
    exists: (data as ExistingOrganizationLookup | null) !== null,
  };
}

async function lookupExists(
  adminClient: AdminClient,
  table: "churches" | "groups" | "regions",
  id: string,
) {
  let query = adminClient
    .from(table)
    .select("id")
    .eq("id", id)
    .maybeSingle();

  if (table === "groups") {
    query = adminClient
      .from(table)
      .select("id")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();
  }

  const { data, error } = await query;

  if (error) {
    console.error(`[ADMIN_USERS_${table.toUpperCase()}_LOOKUP_FAILED]`, error.message);
    return {
      ok: false as const,
      exists: false,
    };
  }

  return {
    ok: true as const,
    exists: (data as ExistingLookup | null) !== null,
  };
}

async function measureAffiliationLookup<TLookup extends AffiliationLookupResult>(
  stage: string,
  hasValue: boolean,
  lookup: () => Promise<TLookup>,
) {
  if (!hasValue) {
    logApiPerformance({
      deltaMs: 0,
      durationMs: 0,
      resultCount: 0,
      route: PATCH_PERFORMANCE_ROUTE,
      stage,
    });

    return null;
  }

  const startedAt = performance.now();
  const result = await lookup();
  const durationMs = performance.now() - startedAt;

  logApiPerformance({
    deltaMs: durationMs,
    durationMs,
    resultCount: result.exists ? 1 : 0,
    route: PATCH_PERFORMANCE_ROUTE,
    stage,
  });

  return result;
}

function isProbablyEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function warnCreateValidationFailed(reason: string, intent: string) {
  if (process.env.NODE_ENV !== "development") {
    return;
  }

  console.warn("[ADMIN_USERS_CREATE_VALIDATION_FAILED]", {
    intent: intent || "create_profile",
    reason,
  });
}

function getAdminUsersRedirect(request: Request, params: Record<string, string>) {
  const url = new URL("/admin/users", request.url);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  return NextResponse.redirect(url, {
    status: 303,
    headers: noStoreHeaders,
  });
}

function redirectWithError(
  request: Request,
  stage: CreateUserStage,
  code: string,
) {
  return getAdminUsersRedirect(request, {
    create_error_stage: stage,
    create_error: code,
  });
}

function redirectWithProfileUpdateError(request: Request, code: string) {
  return getAdminUsersRedirectWithMessage(request, {
    profile_error: code,
  });
}

function getRequiredUuid(value: FormDataEntryValue | null) {
  const normalized = normalizeOptionalUuid(value);

  return normalized.ok && normalized.value
    ? {
        ok: true as const,
        value: normalized.value,
      }
    : {
        ok: false as const,
        value: null,
      };
}

function getAdminUsersRedirectWithMessage(
  request: Request,
  params: Record<string, string>,
) {
  return getAdminUsersRedirect(request, params);
}

function getRoleScopeValidationResponse(error: string) {
  return NextResponse.json(
    { error },
    {
      status: 400,
      headers: noStoreHeaders,
    },
  );
}

function getScopeConditions(scope: AdminProfileScopeFilter) {
  if (scope.kind !== "scoped") {
    return [];
  }

  return scope.orFilter
    .split(",")
    .map((condition): ScopeCondition | null => {
      const match = condition.match(
        /^(country_id|region_id|organization_id|church_id|group_id|cohort_id)\.eq\.([0-9a-f-]+)$/i,
      );

      if (!match) {
        return null;
      }

      return {
        column: match[1] as keyof ProfileAffiliation,
        value: match[2],
      };
    })
    .filter((condition): condition is ScopeCondition => condition !== null);
}

function isAffiliationWithinAdminScope(
  scope: AdminProfileScopeFilter,
  affiliation: ProfileAffiliation,
) {
  if (scope.kind === "global") {
    return true;
  }

  if (scope.kind === "none") {
    return false;
  }

  return getScopeConditions(scope).some(
    (condition) => affiliation[condition.column] === condition.value,
  );
}

async function validateProfileWithinAdminScope({
  adminClient,
  adminScope,
  profileId,
}: {
  adminClient: AdminClient;
  adminScope: AdminProfileScopeFilter;
  profileId: string;
}) {
  return areProfileIdsWithinAdminScope(adminClient, adminScope, [profileId]);
}

async function loadOrganizationAffiliation(
  adminClient: AdminClient,
  organizationId: string,
): Promise<ProfileAffiliation | null> {
  const { data } = await adminClient
    .from("organizations")
    .select("id, country_id")
    .eq("id", organizationId)
    .maybeSingle();
  const row = data as { id: string; country_id?: string | null } | null;

  if (!row) {
    return null;
  }

  return {
    country_id: row?.country_id ?? null,
    organization_id: organizationId,
  };
}

async function loadChurchAffiliation(
  adminClient: AdminClient,
  churchId: string,
): Promise<ProfileAffiliation | null> {
  const { data } = await adminClient
    .from("churches")
    .select("id, organization_id")
    .eq("id", churchId)
    .maybeSingle();
  const row = data as { id: string; organization_id?: string | null } | null;

  if (!row) {
    return null;
  }

  const organizationAffiliation = row?.organization_id
    ? await loadOrganizationAffiliation(adminClient, row.organization_id)
    : null;

  return {
    ...(organizationAffiliation ?? {}),
    church_id: churchId,
    organization_id: row?.organization_id ?? null,
  };
}

async function loadScopeAffiliation(
  adminClient: AdminClient,
  scopeType: ScopeType,
  scopeId: string | null,
): Promise<ProfileAffiliation | null> {
  if (!scopeId) {
    return null;
  }

  if (scopeType === "country") {
    const { data } = await adminClient
      .from("countries")
      .select("id")
      .eq("id", scopeId)
      .maybeSingle();

    if (!data) {
      return null;
    }

    return { country_id: scopeId };
  }

  if (scopeType === "region") {
    const { data } = await adminClient
      .from("regions")
      .select("id, country_id")
      .eq("id", scopeId)
      .maybeSingle();
    const row = data as { id: string; country_id?: string | null } | null;

    if (!row) {
      return null;
    }

    return {
      country_id: row?.country_id ?? null,
      region_id: scopeId,
    };
  }

  if (scopeType === "organization") {
    return loadOrganizationAffiliation(adminClient, scopeId);
  }

  if (scopeType === "church") {
    return loadChurchAffiliation(adminClient, scopeId);
  }

  if (scopeType === "group") {
    const { data } = await adminClient
      .from("groups")
      .select("id, church_id")
      .eq("id", scopeId)
      .is("deleted_at", null)
      .maybeSingle();
    const row = data as { id: string; church_id?: string | null } | null;

    if (!row) {
      return null;
    }

    const churchAffiliation = row?.church_id
      ? await loadChurchAffiliation(adminClient, row.church_id)
      : null;

    return {
      ...(churchAffiliation ?? {}),
      group_id: scopeId,
      church_id: row?.church_id ?? null,
    };
  }

  if (scopeType === "coach") {
    const { data } = await adminClient
      .from("profiles")
      .select("country_id, region_id, organization_id, church_id, group_id, cohort_id")
      .eq("id", scopeId)
      .is("deleted_at", null)
      .maybeSingle();

    return (data as ProfileAffiliation | null) ?? null;
  }

  if (scopeType === "cohort") {
    return { cohort_id: scopeId };
  }

  return null;
}

async function validateRoleScopeWithinAdminScope({
  adminClient,
  adminScope,
  scopeType,
  scopeId,
}: {
  adminClient: AdminClient;
  adminScope: AdminProfileScopeFilter;
  scopeType: ScopeType;
  scopeId: string | null;
}) {
  const affiliation = await loadScopeAffiliation(adminClient, scopeType, scopeId);

  return Boolean(affiliation && isAffiliationWithinAdminScope(adminScope, affiliation));
}

async function handleRoleAdd({
  request,
  adminClient,
  adminScope,
  adminAuthUserId,
  adminProfileId,
  formData,
}: {
  request: Request;
  adminClient: AdminClient;
  adminScope: AdminProfileScopeFilter;
  adminAuthUserId: string;
  adminProfileId: string;
  formData: FormData;
}) {
  const profileId = normalizeText(formData.get("profile_id"));
  const role = normalizeText(formData.get("role"));
  const scopeType = normalizeText(formData.get("scope_type"));

  if (profileId.length === 0) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (!allowedRoles.has(role as UserRole)) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_role",
    });
  }

  if (role === "super_admin") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "super_admin_protected",
    });
  }

  if (!allowedScopes.has(scopeType as ScopeType)) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_scope",
    });
  }

  const allowedScopeTypes = ROLE_SCOPE_RULES[role as UserRole] ?? [];

  if (scopeType === "global") {
    return getRoleScopeValidationResponse(
      "super_admin이 아닌 역할에는 global 범위를 사용할 수 없습니다.",
    );
  }

  if (!allowedScopeTypes.includes(scopeType as ScopeType)) {
    return getRoleScopeValidationResponse(
      "선택한 역할에 허용되지 않은 권한 범위입니다.",
    );
  }

  const normalizedScopeId = normalizeOptionalUuid(formData.get("scope_id"));

  if (!normalizedScopeId.ok) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_scope_id",
    });
  }

  const scopeId = scopeType === "global" ? null : normalizedScopeId.value;

  if (scopeType !== "global" && !scopeId) {
    return getRoleScopeValidationResponse(
      "global이 아닌 권한 범위에는 범위 ID가 필요합니다.",
    );
  }

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id, auth_user_id, primary_role")
    .eq("id", profileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (profileError) {
    console.error("[ADMIN_USER_ROLE_ADD_PROFILE_LOOKUP_FAILED]", profileError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "profile_lookup_failed",
    });
  }

  const profileRow = profile as ProfileRoleLookup | null;

  if (!profileRow) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (profileRow.id === adminProfileId || profileRow.auth_user_id === adminAuthUserId) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "self_role_change",
    });
  }

  if (profileRow.primary_role === "super_admin") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "super_admin_protected",
    });
  }

  const targetInScope = await validateProfileWithinAdminScope({
    adminClient,
    adminScope,
    profileId,
  });

  if (!targetInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "permission_denied",
    });
  }

  const roleScopeInScope = await validateRoleScopeWithinAdminScope({
    adminClient,
    adminScope,
    scopeType: scopeType as ScopeType,
    scopeId,
  });

  if (!roleScopeInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "permission_denied",
    });
  }

  const { data: existingRole, error: existingRoleError } = await adminClient
    .from("user_roles")
    .select("id")
    .eq("profile_id", profileId)
    .eq("role", role as UserRole)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (existingRoleError) {
    console.error("[ADMIN_USER_ROLE_ADD_LOOKUP_FAILED]", existingRoleError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_lookup_failed",
    });
  }

  if (existingRole) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "duplicate_role",
    });
  }

  const roleInsert: UserRoleInsert = {
    profile_id: profileId,
    role: role as UserRole,
    scope_type: scopeType as ScopeType,
    scope_id: scopeId,
    granted_by: adminProfileId,
    status: "active",
    is_active: true,
  };
  const userRolesTable = adminClient.from("user_roles") as unknown as UserRolesInsertTable;
  const { error: roleInsertError } = await userRolesTable.insert(roleInsert);

  if (roleInsertError) {
    console.error("[ADMIN_USER_ROLE_ADD_FAILED]", roleInsertError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_add_failed",
    });
  }

  revalidateTag("admin-user-role-summary", "max");
  return getAdminUsersRedirectWithMessage(request, {
    role_added: "1",
  });
}

async function handleRoleUpdate({
  request,
  adminClient,
  adminScope,
  adminAuthUserId,
  adminProfileId,
  formData,
}: {
  request: Request;
  adminClient: AdminClient;
  adminScope: AdminProfileScopeFilter;
  adminAuthUserId: string;
  adminProfileId: string;
  formData: FormData;
}) {
  const profileId = normalizeText(formData.get("profile_id"));
  const roleId = normalizeText(formData.get("role_id"));
  const role = normalizeText(formData.get("role"));

  if (profileId.length === 0 || roleId.length === 0) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (!allowedRoles.has(role as UserRole)) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_role",
    });
  }

  if (role === "super_admin") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "super_admin_protected",
    });
  }

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id, auth_user_id, primary_role")
    .eq("id", profileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (profileError) {
    console.error("[ADMIN_USER_ROLE_PROFILE_LOOKUP_FAILED]", profileError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "profile_lookup_failed",
    });
  }

  const profileRow = profile as ProfileRoleLookup | null;

  if (!profileRow) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (profileRow.id === adminProfileId || profileRow.auth_user_id === adminAuthUserId) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "self_role_change",
    });
  }

  const targetInScope = await validateProfileWithinAdminScope({
    adminClient,
    adminScope,
    profileId,
  });

  if (!targetInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "permission_denied",
    });
  }

  const { data: activeRoles, error: activeRolesError } = await adminClient
    .from("user_roles")
    .select("id, role, scope_type, scope_id")
    .eq("profile_id", profileId)
    .eq("status", "active")
    .is("deleted_at", null)
    .order("granted_at", { ascending: false });

  if (activeRolesError) {
    console.error("[ADMIN_USER_ROLE_LOOKUP_FAILED]", activeRolesError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_lookup_failed",
    });
  }

  const currentRole = ((activeRoles ?? []) as ActiveRoleLookup[]).find(
    (roleRow) => roleRow.id === roleId,
  );

  if (!currentRole) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_not_found",
    });
  }

  if (profileRow.primary_role === "super_admin" || currentRole?.role === "super_admin") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "super_admin_protected",
    });
  }

  const existingScopeType = currentRole?.scope_type ?? "global";
  const existingScopeId = existingScopeType === "global" ? null : currentRole?.scope_id ?? null;
  const allowedScopeTypes = ROLE_SCOPE_RULES[role as UserRole] ?? [];

  if (
    existingScopeType === "global" ||
    !allowedScopeTypes.includes(existingScopeType as ScopeType)
  ) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_scope",
    });
  }

  const roleScopeInScope = await validateRoleScopeWithinAdminScope({
    adminClient,
    adminScope,
    scopeType: existingScopeType as ScopeType,
    scopeId: existingScopeId,
  });

  if (!roleScopeInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "permission_denied",
    });
  }

  const profilesTable = adminClient.from("profiles") as unknown as ProfilesInsertTable;
  const userRolesUpdateTable = adminClient.from("user_roles") as unknown as UserRolesUpdateTable;
  const { error: profileUpdateError } = await profilesTable
    .update({ primary_role: role as UserRole })
    .eq("id", profileId);

  if (profileUpdateError) {
    console.error("[ADMIN_USER_ROLE_PROFILE_UPDATE_FAILED]", profileUpdateError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_update_failed",
    });
  }

  const { error: roleUpdateError } = await userRolesUpdateTable
    .update({
      role: role as UserRole,
      scope_type: existingScopeType,
      scope_id: existingScopeId,
    })
    .eq("id", roleId)
    .eq("status", "active")
    .is("deleted_at", null);

  if (roleUpdateError) {
    console.error("[ADMIN_USER_ROLE_UPDATE_FAILED]", roleUpdateError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_update_failed",
    });
  }

  revalidateTag("admin-user-role-summary", "max");
  return getAdminUsersRedirectWithMessage(request, {
    role_updated: "1",
  });
}

async function handleRoleStatusUpdate({
  request,
  adminClient,
  adminScope,
  adminAuthUserId,
  adminProfileId,
  formData,
}: {
  request: Request;
  adminClient: AdminClient;
  adminScope: AdminProfileScopeFilter;
  adminAuthUserId: string;
  adminProfileId: string;
  formData: FormData;
}) {
  const profileId = normalizeText(formData.get("profile_id"));
  const roleId = normalizeText(formData.get("role_id"));
  const targetStatus = normalizeText(formData.get("target_role_status"));

  if (profileId.length === 0 || roleId.length === 0) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (targetStatus !== "active" && targetStatus !== "inactive") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_status",
    });
  }

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id, auth_user_id, primary_role")
    .eq("id", profileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (profileError) {
    console.error("[ADMIN_USER_ROLE_STATUS_PROFILE_LOOKUP_FAILED]", profileError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "profile_lookup_failed",
    });
  }

  const profileRow = profile as ProfileRoleLookup | null;

  if (!profileRow) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (profileRow.id === adminProfileId || profileRow.auth_user_id === adminAuthUserId) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "self_role_change",
    });
  }

  const targetInScope = await validateProfileWithinAdminScope({
    adminClient,
    adminScope,
    profileId,
  });

  if (!targetInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "permission_denied",
    });
  }

  const { data: roleRow, error: roleLookupError } = await adminClient
    .from("user_roles")
    .select("id, role, scope_type, scope_id, status, is_active")
    .eq("id", roleId)
    .eq("profile_id", profileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (roleLookupError) {
    console.error("[ADMIN_USER_ROLE_STATUS_LOOKUP_FAILED]", roleLookupError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_lookup_failed",
    });
  }

  const currentRole = roleRow as RoleStatusLookup | null;

  if (!currentRole) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_not_found",
    });
  }

  if (profileRow.primary_role === "super_admin" || currentRole.role === "super_admin") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "super_admin_protected",
    });
  }

  const roleScopeInScope = await validateRoleScopeWithinAdminScope({
    adminClient,
    adminScope,
    scopeType: currentRole.scope_type,
    scopeId: currentRole.scope_id,
  });

  if (!roleScopeInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "permission_denied",
    });
  }

  const userRolesUpdateTable = adminClient.from("user_roles") as unknown as UserRolesUpdateTable;
  const { error: updateError } = await userRolesUpdateTable
    .update({
      status: targetStatus as UserRoleStatus,
      is_active: targetStatus === "active",
      updated_at: new Date().toISOString(),
    })
    .eq("id", roleId)
    .eq("profile_id", profileId)
    .is("deleted_at", null);

  if (updateError) {
    console.error("[ADMIN_USER_ROLE_STATUS_UPDATE_FAILED]", updateError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_status_update_failed",
    });
  }

  return getAdminUsersRedirectWithMessage(request, {
    role_status_updated: targetStatus,
  });
}

/**
 * 기존 시스템 역할의 권한 범위(scope_type/scope_id)만 변경한다.
 * 역할 종류와 활성 상태는 그대로 두며, 역할 추가와 같은 범위 규칙을 적용한다.
 */
async function handleRoleScopeUpdate({
  request,
  adminClient,
  adminScope,
  adminAuthUserId,
  adminProfileId,
  formData,
}: {
  request: Request;
  adminClient: AdminClient;
  adminScope: AdminProfileScopeFilter;
  adminAuthUserId: string;
  adminProfileId: string;
  formData: FormData;
}) {
  const profileId = normalizeText(formData.get("profile_id"));
  const roleId = normalizeText(formData.get("role_id"));
  const scopeType = normalizeText(formData.get("scope_type"));

  if (profileId.length === 0 || roleId.length === 0) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (!allowedScopes.has(scopeType as ScopeType) || scopeType === "global") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_scope",
    });
  }

  const normalizedScopeId = normalizeOptionalUuid(formData.get("scope_id"));

  if (!normalizedScopeId.ok) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_scope_id",
    });
  }

  const scopeId = normalizedScopeId.value;

  if (!scopeId) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "missing_scope_id",
    });
  }

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id, auth_user_id, primary_role")
    .eq("id", profileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (profileError) {
    console.error("[ADMIN_USER_ROLE_SCOPE_PROFILE_LOOKUP_FAILED]", profileError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "profile_lookup_failed",
    });
  }

  const profileRow = profile as ProfileRoleLookup | null;

  if (!profileRow) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "member_not_found",
    });
  }

  if (profileRow.id === adminProfileId || profileRow.auth_user_id === adminAuthUserId) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "self_role_change",
    });
  }

  const targetInScope = await validateProfileWithinAdminScope({
    adminClient,
    adminScope,
    profileId,
  });

  if (!targetInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "permission_denied",
    });
  }

  const { data: roleRow, error: roleLookupError } = await adminClient
    .from("user_roles")
    .select("id, role, scope_type, scope_id, status, is_active")
    .eq("id", roleId)
    .eq("profile_id", profileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (roleLookupError) {
    console.error("[ADMIN_USER_ROLE_SCOPE_LOOKUP_FAILED]", roleLookupError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_lookup_failed",
    });
  }

  const currentRole = roleRow as RoleStatusLookup | null;

  if (!currentRole) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_not_found",
    });
  }

  if (profileRow.primary_role === "super_admin" || currentRole.role === "super_admin") {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "super_admin_protected",
    });
  }

  const allowedScopeTypes = ROLE_SCOPE_RULES[currentRole.role] ?? [];

  if (!allowedScopeTypes.includes(scopeType as ScopeType)) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "invalid_scope",
    });
  }

  // 범위가 한정된 관리자는 기존 범위와 새 범위가 모두 자기 범위 안이어야 한다.
  // 전체 범위 관리자는 예전 global 범위로 저장된 역할도 바로잡을 수 있다.
  if (adminScope.kind !== "global") {
    const currentScopeInScope = await validateRoleScopeWithinAdminScope({
      adminClient,
      adminScope,
      scopeType: currentRole.scope_type,
      scopeId: currentRole.scope_id,
    });

    if (!currentScopeInScope) {
      return getAdminUsersRedirectWithMessage(request, {
        role_error: "permission_denied",
      });
    }
  }

  const nextScopeInScope = await validateRoleScopeWithinAdminScope({
    adminClient,
    adminScope,
    scopeType: scopeType as ScopeType,
    scopeId,
  });

  if (!nextScopeInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "scope_not_found_or_denied",
    });
  }

  if (currentRole.scope_type === scopeType && currentRole.scope_id === scopeId) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "scope_unchanged",
    });
  }

  const { data: duplicateRole, error: duplicateRoleError } = await adminClient
    .from("user_roles")
    .select("id")
    .eq("profile_id", profileId)
    .eq("role", currentRole.role)
    .eq("scope_type", scopeType as ScopeType)
    .eq("scope_id", scopeId)
    .neq("id", roleId)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (duplicateRoleError) {
    console.error("[ADMIN_USER_ROLE_SCOPE_DUPLICATE_LOOKUP_FAILED]", duplicateRoleError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_lookup_failed",
    });
  }

  if (duplicateRole) {
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "duplicate_role_scope",
    });
  }

  const userRolesUpdateTable = adminClient.from("user_roles") as unknown as UserRolesUpdateTable;
  const { error: updateError } = await userRolesUpdateTable
    .update({
      scope_type: scopeType as ScopeType,
      scope_id: scopeId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", roleId)
    .eq("profile_id", profileId)
    .is("deleted_at", null);

  if (updateError) {
    console.error("[ADMIN_USER_ROLE_SCOPE_UPDATE_FAILED]", updateError.message);
    return getAdminUsersRedirectWithMessage(request, {
      role_error: "role_scope_update_failed",
    });
  }

  revalidateTag("admin-user-role-summary", "max");
  return getAdminUsersRedirectWithMessage(request, {
    role_scope_updated: "1",
  });
}

async function handleStatusUpdate({
  request,
  adminClient,
  adminScope,
  adminAuthUserId,
  adminProfileId,
  formData,
}: {
  request: Request;
  adminClient: AdminClient;
  adminScope: AdminProfileScopeFilter;
  adminAuthUserId: string;
  adminProfileId: string;
  formData: FormData;
}) {
  const profileId = normalizeText(formData.get("profile_id"));
  const targetStatus = normalizeText(formData.get("target_status"));

  if (profileId.length === 0) {
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "member_not_found",
    });
  }

  if (targetStatus !== "active" && targetStatus !== "inactive") {
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "invalid_status",
    });
  }

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id, auth_user_id, primary_role, status")
    .eq("id", profileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (profileError) {
    console.error("[ADMIN_USER_STATUS_PROFILE_LOOKUP_FAILED]", profileError.message);
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "profile_lookup_failed",
    });
  }

  const profileRow = profile as ProfileRoleLookup | null;

  if (!profileRow) {
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "member_not_found",
    });
  }

  if (
    targetStatus === "inactive" &&
    (profileRow.id === adminProfileId || profileRow.auth_user_id === adminAuthUserId)
  ) {
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "self_disable",
    });
  }

  const targetInScope = await validateProfileWithinAdminScope({
    adminClient,
    adminScope,
    profileId,
  });

  if (!targetInScope) {
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "permission_denied",
    });
  }

  const { data: activeRoles, error: activeRolesError } = await adminClient
    .from("user_roles")
    .select("id, role, scope_type, scope_id")
    .eq("profile_id", profileId)
    .eq("status", "active")
    .is("deleted_at", null);

  if (activeRolesError) {
    console.error("[ADMIN_USER_STATUS_ROLE_LOOKUP_FAILED]", activeRolesError.message);
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "role_lookup_failed",
    });
  }

  const hasSuperAdminRole =
    profileRow.primary_role === "super_admin" ||
    ((activeRoles ?? []) as ActiveRoleLookup[]).some(
      (roleRow) => roleRow.role === "super_admin",
    );

  if (hasSuperAdminRole) {
    return getAdminUsersRedirectWithMessage(request, {
      status_error: "super_admin_protected",
    });
  }

  const profilesTable = adminClient.from("profiles") as unknown as ProfilesInsertTable;
  const { error: updateError } = await profilesTable
    .update({ status: targetStatus as ProfileStatus })
    .eq("id", profileId);

  if (updateError) {
    console.error("[ADMIN_USER_STATUS_UPDATE_FAILED]", updateError.message);
    return getAdminUsersRedirectWithMessage(request, {
      status_error:
        targetStatus === "inactive" ? "disable_failed" : "reactivate_failed",
    });
  }

  revalidateTag("admin-user-role-summary", "max");
  return getAdminUsersRedirectWithMessage(request, {
    status_updated: targetStatus,
  });
}

async function handleProfileUpdate({
  request,
  adminClient,
  adminRoles,
  formData,
  perf,
}: {
  request: Request;
  adminClient: AdminClient;
  adminRoles: UserRole[];
  formData: FormData;
  perf?: ApiPerformanceLogger;
}) {
  if (!adminRoles.includes("super_admin")) {
    return redirectWithProfileUpdateError(request, "permission_denied");
  }

  const profileId = getRequiredUuid(formData.get("profile_id"));

  if (!profileId.ok) {
    return redirectWithProfileUpdateError(request, "member_not_found");
  }

  const fullName = normalizeText(formData.get("full_name"));
  const displayName = normalizeOptionalText(formData.get("display_name"), 120);
  const phone = normalizeOptionalText(formData.get("phone"), 40);
  const countryId = normalizeOptionalUuid(formData.get("country_id"));
  const regionId = normalizeOptionalUuid(formData.get("region_id"));
  const organizationId = normalizeOptionalUuid(formData.get("organization_id"));
  const churchId = normalizeOptionalUuid(formData.get("church_id"));
  const groupId = normalizeOptionalUuid(formData.get("group_id"));
  const ministryPosition = normalizeOptionalText(
    formData.get("ministry_position"),
    100,
  );
  const generationNumber = normalizeOptionalGeneration(
    formData.get("generation_number"),
  );
  const status = normalizeText(formData.get("status"));

  if (fullName.length === 0 || fullName.length > 120) {
    return redirectWithProfileUpdateError(request, "invalid_name");
  }

  if (!displayName.ok) {
    return redirectWithProfileUpdateError(request, "invalid_display_name");
  }

  if (!phone.ok) {
    return redirectWithProfileUpdateError(request, "invalid_phone");
  }

  if (!countryId.ok) {
    return redirectWithProfileUpdateError(request, "invalid_country");
  }

  if (!regionId.ok) {
    return redirectWithProfileUpdateError(request, "invalid_region");
  }

  if (!organizationId.ok) {
    return redirectWithProfileUpdateError(request, "invalid_organization");
  }

  if (!churchId.ok) {
    return redirectWithProfileUpdateError(request, "invalid_church");
  }

  if (!groupId.ok) {
    return redirectWithProfileUpdateError(request, "invalid_group");
  }

  if (!ministryPosition.ok) {
    return redirectWithProfileUpdateError(request, "invalid_ministry_position");
  }

  if (!generationNumber.ok) {
    return redirectWithProfileUpdateError(request, "invalid_generation");
  }

  if (
    status !== "active" &&
    status !== "inactive" &&
    status !== "suspended" &&
    status !== "archived" &&
    status !== "anonymized"
  ) {
    return redirectWithProfileUpdateError(request, "invalid_status");
  }

  perf?.mark("payload.validate", 1);

  const [
    countryLookup,
    organizationLookup,
    regionLookup,
    churchLookup,
    groupLookup,
  ] = await Promise.all([
    measureAffiliationLookup(
      "update.affiliations.country_lookup",
      Boolean(countryId.value),
      () => countryExists(adminClient, countryId.value ?? ""),
    ),
    measureAffiliationLookup(
      "update.affiliations.organization_lookup",
      Boolean(organizationId.value),
      () => organizationExists(adminClient, organizationId.value ?? ""),
    ),
    measureAffiliationLookup(
      "update.affiliations.region_lookup",
      Boolean(regionId.value),
      () => lookupExists(adminClient, "regions", regionId.value ?? ""),
    ),
    measureAffiliationLookup(
      "update.affiliations.church_lookup",
      Boolean(churchId.value),
      () => lookupExists(adminClient, "churches", churchId.value ?? ""),
    ),
    measureAffiliationLookup(
      "update.affiliations.group_lookup",
      Boolean(groupId.value),
      () => lookupExists(adminClient, "groups", groupId.value ?? ""),
    ),
  ]);

  perf?.mark(
    "update.affiliations.lookup_complete",
    [
      countryId.value,
      regionId.value,
      organizationId.value,
      churchId.value,
      groupId.value,
    ].filter(Boolean).length,
  );

  if (countryLookup) {
    if (!countryLookup.ok) {
      return redirectWithProfileUpdateError(request, "country_lookup_failed");
    }

    if (!countryLookup.exists) {
      return redirectWithProfileUpdateError(request, "country_not_found");
    }

    if (!countryLookup.isActive) {
      return redirectWithProfileUpdateError(request, "country_inactive");
    }
  }

  if (organizationLookup) {
    if (!organizationLookup.ok) {
      return redirectWithProfileUpdateError(request, "organization_lookup_failed");
    }

    if (!organizationLookup.exists) {
      return redirectWithProfileUpdateError(request, "organization_not_found");
    }
  }

  if (regionLookup) {
    if (!regionLookup.ok) {
      return redirectWithProfileUpdateError(request, "region_lookup_failed");
    }

    if (!regionLookup.exists) {
      return redirectWithProfileUpdateError(request, "region_not_found");
    }
  }

  if (churchLookup) {
    if (!churchLookup.ok) {
      return redirectWithProfileUpdateError(request, "church_lookup_failed");
    }

    if (!churchLookup.exists) {
      return redirectWithProfileUpdateError(request, "church_not_found");
    }
  }

  if (groupLookup) {
    if (!groupLookup.ok) {
      return redirectWithProfileUpdateError(request, "group_lookup_failed");
    }

    if (!groupLookup.exists) {
      return redirectWithProfileUpdateError(request, "group_not_found");
    }
  }

  perf?.mark(
    "update.affiliations",
    [
      countryId.value,
      regionId.value,
      organizationId.value,
      churchId.value,
      groupId.value,
    ].filter(Boolean).length,
  );

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id")
    .eq("id", profileId.value)
    .is("deleted_at", null)
    .maybeSingle();

  perf?.mark("target.profile_lookup", profile ? 1 : 0);

  if (profileError) {
    console.error("[ADMIN_USER_PROFILE_UPDATE_LOOKUP_FAILED]", profileError.message);
    return redirectWithProfileUpdateError(request, "profile_lookup_failed");
  }

  if (!profile) {
    return redirectWithProfileUpdateError(request, "member_not_found");
  }

  const profilesTable = adminClient.from("profiles") as unknown as ProfilesInsertTable;
  const updatePayload: ProfileUpdate = {
    full_name: fullName,
    display_name: displayName.value,
    phone: phone.value,
    country_id: countryId.value,
    region_id: regionId.value,
    organization_id: organizationId.value,
    church_id: churchId.value,
    group_id: groupId.value,
    ministry_position: ministryPosition.value,
    generation_number: generationNumber.value,
    status: status as ProfileStatus,
    updated_at: new Date().toISOString(),
  };
  const { error: updateError } = await profilesTable
    .update(updatePayload)
    .eq("id", profileId.value);

  perf?.mark("update.profile_update", updateError ? 0 : 1);

  if (updateError) {
    console.error("[ADMIN_USER_PROFILE_UPDATE_FAILED]", updateError.message);
    return redirectWithProfileUpdateError(request, "update_failed");
  }

  return getAdminUsersRedirectWithMessage(request, {
    profile_updated: "1",
  });
}

function isDuplicateAuthUserError(error: { message?: string } | null) {
  const message = error?.message?.toLowerCase() ?? "";

  return (
    message.includes("already") ||
    message.includes("exist") ||
    message.includes("registered")
  );
}

function formDataFromProfilePatch(input: unknown) {
  const source =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const formData = new FormData();
  const fieldMap: Record<string, string> = {
    profileId: "profile_id",
    profile_id: "profile_id",
    full_name: "full_name",
    display_name: "display_name",
    phone: "phone",
    country_id: "country_id",
    region_id: "region_id",
    organization_id: "organization_id",
    church_id: "church_id",
    group_id: "group_id",
    ministry_position: "ministry_position",
    generation_number: "generation_number",
    status: "status",
  };

  for (const [inputKey, formKey] of Object.entries(fieldMap)) {
    if (Object.prototype.hasOwnProperty.call(source, inputKey)) {
      const value = source[inputKey];
      formData.set(formKey, value === null || value === undefined ? "" : String(value));
    }
  }

  return formData;
}

function profilePatchJsonResponseFromRedirect(response: NextResponse) {
  const location = response.headers.get("location");
  const url = location ? new URL(location) : null;
  const error = url?.searchParams.get("profile_error");

  if (error) {
    return NextResponse.json(
      {
        ok: false,
        error,
      },
      {
        status: error === "permission_denied" ? 403 : 400,
        headers: noStoreHeaders,
      },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      message: "회원 정보가 수정되었습니다.",
    },
    {
      status: 200,
      headers: noStoreHeaders,
    },
  );
}

export async function POST(request: Request) {
  const perf = createApiPerformanceLogger("/api/admin/users:POST");
  const admin = await requireAdminProfile();

  if (!admin.ok) {
    perf.mark("auth_denied");
    return NextResponse.json(
      { error: "관리자 권한이 필요합니다." },
      {
        status: admin.status,
        headers: noStoreHeaders,
      },
    );
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    perf.mark("invalid_body");
    return redirectWithError(request, "validation", "invalid_body");
  }

  const fullName = normalizeText(formData.get("full_name"));
  const intent = normalizeText(formData.get("intent"));
  const email = normalizeEmail(formData.get("email"));
  const role = normalizeText(formData.get("role"));
  const scopeType = normalizeText(formData.get("scope_type"));
  const temporaryPassword = normalizeText(formData.get("temporary_password"));

  const { client: adminClient, error: adminClientError } =
    createSupabaseAdminClient();

  if (!adminClient) {
    console.error("[ADMIN_DIRECT_USER_CREATE_SERVICE_UNAVAILABLE]", adminClientError);
    perf.mark("service_client_unavailable");
    return redirectWithError(request, "service", "service_unavailable");
  }

  const typedAdminClient = adminClient as AdminClient;
  const adminScope = await resolveAdminProfileScope(
    admin.supabase,
    admin.profile.id,
    admin.roles,
  );
  const performanceIntent = intent || "create_profile";
  perf.mark(
    performanceIntentStages.has(performanceIntent)
      ? `intent:${performanceIntent}`
      : "intent:unknown",
  );

  if (intent === "update_role") {
    return handleRoleUpdate({
      request,
      adminClient: typedAdminClient,
      adminScope,
      adminAuthUserId: admin.authUserId,
      adminProfileId: admin.profile.id,
      formData,
    });
  }

  if (intent === "update_role_status") {
    return handleRoleStatusUpdate({
      request,
      adminClient: typedAdminClient,
      adminScope,
      adminAuthUserId: admin.authUserId,
      adminProfileId: admin.profile.id,
      formData,
    });
  }

  if (intent === "update_role_scope") {
    return handleRoleScopeUpdate({
      request,
      adminClient: typedAdminClient,
      adminScope,
      adminAuthUserId: admin.authUserId,
      adminProfileId: admin.profile.id,
      formData,
    });
  }

  if (intent === "add_role") {
    return handleRoleAdd({
      request,
      adminClient: typedAdminClient,
      adminScope,
      adminAuthUserId: admin.authUserId,
      adminProfileId: admin.profile.id,
      formData,
    });
  }

  if (intent === "update_status") {
    return handleStatusUpdate({
      request,
      adminClient: typedAdminClient,
      adminScope,
      adminAuthUserId: admin.authUserId,
      adminProfileId: admin.profile.id,
      formData,
    });
  }

  if (intent === "update_profile") {
    return handleProfileUpdate({
      request,
      adminClient: typedAdminClient,
      adminRoles: admin.roles,
      formData,
    });
  }

  if (intent.length > 0 && intent !== "create_profile") {
    return redirectWithError(request, "validation", "invalid_intent");
  }

  if (fullName.length === 0 || fullName.length > 120) {
    warnCreateValidationFailed("invalid_full_name", intent);
    return redirectWithError(request, "validation", "invalid_name");
  }

  if (!isProbablyEmail(email)) {
    warnCreateValidationFailed("invalid_email", intent);
    return redirectWithError(request, "validation", "invalid_email");
  }

  if (!allowedRoles.has(role as UserRole)) {
    warnCreateValidationFailed("invalid_role", intent);
    return redirectWithError(request, "validation", "invalid_role");
  }

  if (role === "super_admin") {
    return redirectWithError(request, "validation", "super_admin_protected");
  }

  if (!allowedScopes.has(scopeType as ScopeType)) {
    console.error("[ADMIN_USERS_CREATE_INVALID_SCOPE] invalid scope_type", scopeType);
    return redirectWithError(request, "validation", "invalid_scope");
  }

  const normalizedScopeId = normalizeOptionalUuid(formData.get("scope_id"));

  if (!normalizedScopeId.ok) {
    console.error("[ADMIN_USERS_CREATE_INVALID_SCOPE] invalid scope_id");
    return redirectWithError(request, "validation", "invalid_scope_id");
  }

  const scopeId: string | null =
    scopeType === "global" ? null : normalizedScopeId.value;

  if (scopeType !== "global" && !scopeId) {
    console.error("[ADMIN_USERS_CREATE_INVALID_SCOPE] missing scope_id", scopeType);
    return redirectWithError(request, "validation", "missing_scope_id");
  }

  const allowedScopeTypes = ROLE_SCOPE_RULES[role as UserRole] ?? [];

  if (
    scopeType === "global" ||
    !allowedScopeTypes.includes(scopeType as ScopeType)
  ) {
    console.error("[ADMIN_USERS_CREATE_INVALID_SCOPE] role-scope mismatch", {
      role,
      scopeType,
    });
    return redirectWithError(request, "validation", "invalid_scope");
  }

  if (temporaryPassword.length < 8 || temporaryPassword.length > 72) {
    warnCreateValidationFailed("invalid_temporary_password", intent);
    return redirectWithError(request, "validation", "invalid_password");
  }

  const countryId = normalizeOptionalUuid(formData.get("country_id"));
  const regionId = normalizeOptionalUuid(formData.get("region_id"));
  const organizationId = normalizeOptionalUuid(formData.get("organization_id"));
  const churchId = normalizeOptionalUuid(formData.get("church_id"));
  const groupId = normalizeOptionalUuid(formData.get("group_id"));
  const ministryPosition = normalizeOptionalText(
    formData.get("ministry_position"),
    100,
  );
  const generationNumber = normalizeOptionalGeneration(
    formData.get("generation_number"),
  );

  if (!countryId.ok) {
    console.error("[ADMIN_USERS_CREATE_INVALID_COUNTRY] invalid country_id");
    return redirectWithError(request, "validation", "invalid_country");
  }

  if (!regionId.ok) {
    warnCreateValidationFailed("invalid_region_id", intent);
    return redirectWithError(request, "validation", "invalid_region");
  }

  if (!organizationId.ok) {
    warnCreateValidationFailed("invalid_organization_id", intent);
    return redirectWithError(request, "validation", "invalid_organization");
  }

  if (!churchId.ok) {
    warnCreateValidationFailed("invalid_church_id", intent);
    return redirectWithError(request, "validation", "invalid_church");
  }

  if (!groupId.ok) {
    warnCreateValidationFailed("invalid_group_id", intent);
    return redirectWithError(request, "validation", "invalid_group");
  }

  if (!ministryPosition.ok) {
    warnCreateValidationFailed("invalid_ministry_position", intent);
    return redirectWithError(request, "validation", "invalid_ministry_position");
  }

  if (!generationNumber.ok) {
    console.error("[ADMIN_USERS_CREATE_INVALID_GENERATION]");
    return redirectWithError(request, "validation", "invalid_generation");
  }

  if (countryId.value) {
    const countryLookup = await countryExists(typedAdminClient, countryId.value);

    if (!countryLookup.ok) {
      return redirectWithError(request, "validation", "country_lookup_failed");
    }

    if (!countryLookup.exists) {
      console.error("[ADMIN_USERS_CREATE_INVALID_COUNTRY] country not found");
      return redirectWithError(request, "validation", "country_not_found");
    }

    if (!countryLookup.isActive) {
      console.error("[ADMIN_USERS_CREATE_INVALID_COUNTRY] inactive country");
      return redirectWithError(request, "validation", "country_inactive");
    }
  }

  if (organizationId.value) {
    const organizationLookup = await organizationExists(
      typedAdminClient,
      organizationId.value,
    );

    if (!organizationLookup.ok) {
      return redirectWithError(request, "validation", "organization_lookup_failed");
    }

    if (!organizationLookup.exists) {
      console.error("[ADMIN_USERS_CREATE_INVALID_ORGANIZATION] organization not found");
      return redirectWithError(request, "validation", "organization_not_found");
    }
  }

  if (regionId.value) {
    const regionLookup = await lookupExists(typedAdminClient, "regions", regionId.value);

    if (!regionLookup.ok) {
      return redirectWithError(request, "validation", "region_lookup_failed");
    }

    if (!regionLookup.exists) {
      console.error("[ADMIN_USERS_CREATE_INVALID_REGION] region not found");
      return redirectWithError(request, "validation", "region_not_found");
    }
  }

  if (churchId.value) {
    const churchLookup = await lookupExists(typedAdminClient, "churches", churchId.value);

    if (!churchLookup.ok) {
      return redirectWithError(request, "validation", "church_lookup_failed");
    }

    if (!churchLookup.exists) {
      console.error("[ADMIN_USERS_CREATE_INVALID_CHURCH] church not found");
      return redirectWithError(request, "validation", "church_not_found");
    }
  }

  if (groupId.value) {
    const groupLookup = await lookupExists(typedAdminClient, "groups", groupId.value);

    if (!groupLookup.ok) {
      return redirectWithError(request, "validation", "group_lookup_failed");
    }

    if (!groupLookup.exists) {
      console.error("[ADMIN_USERS_CREATE_INVALID_GROUP] group not found");
      return redirectWithError(request, "validation", "group_not_found");
    }
  }

  const draftAffiliation: ProfileAffiliation = {
    country_id: countryId.value,
    region_id: regionId.value,
    organization_id: organizationId.value,
    church_id: churchId.value,
    group_id: groupId.value,
  };

  if (!isAffiliationWithinAdminScope(adminScope, draftAffiliation)) {
    console.error("[ADMIN_USERS_CREATE_SCOPE_DENIED] profile affiliation outside admin scope");
    return redirectWithError(request, "validation", "permission_denied");
  }

  const roleScopeInScope = await validateRoleScopeWithinAdminScope({
    adminClient: typedAdminClient,
    adminScope,
    scopeType: scopeType as ScopeType,
    scopeId,
  });

  if (!roleScopeInScope) {
    console.error("[ADMIN_USERS_CREATE_SCOPE_DENIED] role scope outside admin scope");
    return redirectWithError(request, "validation", "permission_denied");
  }

  const { data: existingProfile, error: existingProfileError } =
    await adminClient
      .from("profiles")
      .select("id")
      .eq("email", email)
      .is("deleted_at", null)
      .maybeSingle();

  if (existingProfileError) {
    console.error(
      "[ADMIN_DIRECT_USER_CREATE_PROFILE_LOOKUP_FAILED]",
      existingProfileError.message,
    );
    return redirectWithError(request, "profile", "profile_lookup_failed");
  }

  if ((existingProfile as ExistingProfileLookup | null) !== null) {
    console.error("[ADMIN_USERS_CREATE_DUPLICATE_EMAIL] profile email already exists");
    return redirectWithError(request, "profile", "registered_profile");
  }

  const { data: authData, error: authError } =
    await adminClient.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role,
      },
    });

  if (authError || !authData.user) {
    console.error("[ADMIN_DIRECT_USER_CREATE_AUTH_FAILED]", authError?.message);
    if (isDuplicateAuthUserError(authError)) {
      return redirectWithError(request, "auth", "auth_without_profile");
    }

    return redirectWithError(request, "auth", "auth_create_failed");
  }

  const authUserId = authData.user.id;
  const profileInsert: ProfileInsert = {
    auth_user_id: authUserId,
    full_name: fullName,
    display_name: fullName,
    email,
    country_id: countryId.value,
    region_id: regionId.value,
    organization_id: organizationId.value,
    church_id: churchId.value,
    group_id: groupId.value,
    ministry_position: ministryPosition.value,
    generation_number: generationNumber.value,
    primary_role: role as UserRole,
    status: "active",
    preferred_language: "ko",
  };
  const profilesTable = typedAdminClient.from("profiles") as unknown as ProfilesInsertTable;
  const { data: profile, error: profileError } = await profilesTable
    .insert(profileInsert)
    .select("id")
    .single();

  if (profileError || !profile) {
    console.error("[ADMIN_DIRECT_USER_CREATE_PROFILE_FAILED]", profileError?.message);
    await adminClient.auth.admin.deleteUser(authUserId);
    return redirectWithError(request, "profile", "profile_create_failed");
  }

  const profileId = (profile as { id: string }).id;
  const roleInsert: UserRoleInsert = {
    profile_id: profileId,
    role: role as UserRole,
    scope_type: scopeType as ScopeType,
    scope_id: scopeId,
    granted_by: admin.profile.id,
    status: "active",
    is_active: true,
  };
  const userRolesTable = typedAdminClient.from("user_roles") as unknown as UserRolesInsertTable;
  const { error: roleError } = await userRolesTable.insert(roleInsert);

  if (roleError) {
    console.error("[ADMIN_DIRECT_USER_CREATE_ROLE_FAILED]", roleError.message);
    await profilesTable.delete().eq("id", profileId);
    await adminClient.auth.admin.deleteUser(authUserId);
    return redirectWithError(request, "role", "role_create_failed");
  }

  perf.mark("complete", 1);

  revalidateTag("admin-user-role-summary", "max");
  return getAdminUsersRedirect(request, {
    created: "1",
    created_email: email,
  });
}

export async function PATCH(request: Request) {
  const perf = createApiPerformanceLogger(PATCH_PERFORMANCE_ROUTE);
  const admin = await requireAdminProfile();

  if (!admin.ok) {
    perf.mark("auth.permissions_query");
    return NextResponse.json(
      { ok: false, error: "관리자 권한이 필요합니다." },
      {
        status: admin.status,
        headers: noStoreHeaders,
      },
    );
  }
  perf.mark("auth.permissions_query", admin.roles.length);

  const { client: adminClient, error: adminClientError } =
    createSupabaseAdminClient();

  if (!adminClient) {
    console.error("[ADMIN_USER_PROFILE_PATCH_SERVICE_UNAVAILABLE]", adminClientError);
    perf.mark("service_client_unavailable");
    return NextResponse.json(
      { ok: false, error: "관리자 서비스 준비에 실패했습니다." },
      {
        status: 500,
        headers: noStoreHeaders,
      },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
    perf.mark("payload.parse", 1);
  } catch {
    perf.mark("payload.parse", 0);
    return NextResponse.json(
      { ok: false, error: "요청 본문을 확인해 주세요." },
      {
        status: 400,
        headers: noStoreHeaders,
      },
    );
  }

  const redirectResponse = await handleProfileUpdate({
    request,
    adminClient: adminClient as AdminClient,
    adminRoles: admin.roles,
    formData: formDataFromProfilePatch(body),
    perf,
  });

  perf.mark("complete", 1);

  return profilePatchJsonResponseFromRedirect(redirectResponse);
}
