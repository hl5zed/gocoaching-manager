import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import type { ProfileRow, ScopeType, UserRole } from "@/types/database";

export type MyProfileRole = {
  role: UserRole;
  scope_type: ScopeType;
  scope_id: string | null;
  // 표시 전용 범위 이름 (조회 실패 시 null). 권한 판정에는 사용하지 않는다.
  scope_name: string | null;
  status: "active";
  assigned_at: string;
};

export type MyProfileData = {
  authEmail: string | null;
  profile:
    | Pick<
        ProfileRow,
        | "id"
        | "email"
        | "full_name"
        | "display_name"
        | "phone"
        | "primary_role"
        | "country_id"
        | "organization_id"
        | "church_id"
        | "ministry_position"
        | "timezone"
        | "generation_number"
        | "status"
        | "created_at"
        | "updated_at"
      > & {
        church_name: string | null;
        country_code: string | null;
        country_name: string | null;
        organization_name: string | null;
      }
    | null;
  roles: MyProfileRole[];
};

export type MyProfileResult =
  | {
      ok: true;
      data: MyProfileData;
    }
  | {
      ok: false;
      error: {
        code: "UNAUTHORIZED" | "PROFILE_FETCH_FAILED";
        message: string;
      };
    };

type ProfileRecord = Pick<
  ProfileRow,
  | "id"
  | "email"
  | "full_name"
  | "display_name"
  | "phone"
  | "primary_role"
  | "country_id"
  | "organization_id"
  | "church_id"
  | "ministry_position"
  | "timezone"
  | "generation_number"
  | "status"
  | "created_at"
  | "updated_at"
>;

type CountryLookup = {
  code: string | null;
  name: string | null;
};

type NameLookup = {
  name: string | null;
};

type RoleRecord = {
  role: UserRole;
  scope_type: ScopeType;
  scope_id: string | null;
  status: "active";
  granted_at: string;
  is_active: boolean;
  expires_at: string | null;
};

type ServiceSupabaseClient = NonNullable<
  ReturnType<typeof createSupabaseServiceClient>["client"]
>;

type NameTable = "regions" | "organizations" | "churches" | "groups";

const SCOPE_NAME_TABLES: Partial<Record<ScopeType, NameTable>> = {
  region: "regions",
  organization: "organizations",
  church: "churches",
  group: "groups",
};

function scopeIdsOf(roles: RoleRecord[], scopeType: ScopeType): string[] {
  const ids = new Set<string>();
  for (const r of roles) {
    if (r.scope_type === scopeType && r.scope_id) ids.add(r.scope_id);
  }
  return Array.from(ids);
}

// 역할 범위 ID -> 표시 이름. 표시 전용이며 실패해도 ID 표시로 대체된다.
// 기관·국가 테이블 RLS가 본인 소속만 허용하므로 서버 전용 클라이언트로 읽는다.
// 조회 대상은 본인의 활성 역할 scope_id 뿐이며, 이름 외 컬럼은 읽지 않는다.
async function loadRoleScopeNames(
  client: ServiceSupabaseClient,
  roles: RoleRecord[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const tableEntries = Object.entries(SCOPE_NAME_TABLES) as Array<
    [ScopeType, NameTable]
  >;
  const countryIds = scopeIdsOf(roles, "country");
  const coachIds = scopeIdsOf(roles, "coach");

  const [countryResult, coachResult, tableResults] = await Promise.all([
    countryIds.length > 0
      ? client.from("countries").select("id, name, code").in("id", countryIds)
      : Promise.resolve({ data: null, error: null }),
    coachIds.length > 0
      ? client
          .from("profiles")
          .select("id, full_name, display_name")
          .in("id", coachIds)
      : Promise.resolve({ data: null, error: null }),
    Promise.all(
      tableEntries.map(([scopeType, table]) => {
        const ids = scopeIdsOf(roles, scopeType);
        return ids.length > 0
          ? client.from(table).select("id, name").in("id", ids)
          : Promise.resolve({ data: null, error: null });
      }),
    ),
  ]);

  for (const row of (countryResult.data ?? []) as Array<{
    id: string;
    name: string | null;
    code: string | null;
  }>) {
    const name = row.name?.trim();
    if (name) {
      names.set(`country:${row.id}`, row.code ? `${name} (${row.code})` : name);
    }
  }

  for (const row of (coachResult.data ?? []) as Array<{
    id: string;
    full_name: string | null;
    display_name: string | null;
  }>) {
    const name = row.full_name?.trim() || row.display_name?.trim();
    if (name) names.set(`coach:${row.id}`, name);
  }

  tableEntries.forEach(([scopeType], index) => {
    for (const row of (tableResults[index]?.data ?? []) as Array<{
      id: string;
      name: string | null;
    }>) {
      const name = row.name?.trim();
      if (name) names.set(`${scopeType}:${row.id}`, name);
    }
  });

  return names;
}

type ProfilePerformanceLogger = {
  mark: (stage: string, resultCount?: number) => void;
};

export async function getMyProfile(
  perf?: ProfilePerformanceLogger,
): Promise<MyProfileResult> {
  const session = await getSession();

  if (!session.user) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Authentication is required.",
      },
    };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const verifiedProfileId = await getVerifiedProfileId();

    const profileQuery = supabase
      .from("profiles")
      .select(
        "id, email, full_name, display_name, phone, primary_role, country_id, organization_id, church_id, ministry_position, timezone, generation_number, status, created_at, updated_at",
      )
      .is("deleted_at", null)
      .neq("status", "anonymized");

    const { data: profile, error: profileError } = verifiedProfileId
      ? await profileQuery.eq("id", verifiedProfileId).maybeSingle()
      : await profileQuery.eq("auth_user_id", session.user.id).maybeSingle();
    perf?.mark("auth.profile_lookup", profile ? 1 : 0);

    if (profileError) {
      return {
        ok: false,
        error: {
          code: "PROFILE_FETCH_FAILED",
          message: "Unable to load your profile right now.",
        },
      };
    }

    if (!profile) {
      return {
        ok: true,
        data: {
          authEmail: session.user.email,
          profile: null,
          roles: [],
        },
      };
    }

    const profileRecord = profile as ProfileRecord;
    const now = new Date().toISOString();

    // All 4 lookups in parallel: country, organization, church, user_roles
    const [countryResult, organizationResult, churchResult, rolesResult] =
      await Promise.all([
        profileRecord.country_id
          ? supabase
              .from("countries")
              .select("name, code")
              .eq("id", profileRecord.country_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        profileRecord.organization_id
          ? supabase
              .from("organizations")
              .select("name")
              .eq("id", profileRecord.organization_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        profileRecord.church_id
          ? supabase
              .from("churches")
              .select("name")
              .eq("id", profileRecord.church_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from("user_roles")
          .select("role, scope_type, scope_id, status, granted_at, is_active, expires_at")
          .eq("profile_id", profileRecord.id)
          .eq("status", "active")
          .is("deleted_at", null),
      ]);

    perf?.mark(
      "profile.affiliations_query",
      [countryResult.data, organizationResult.data, churchResult.data].filter(Boolean).length,
    );

    const country = countryResult.data as CountryLookup | null;
    const organization = organizationResult.data as NameLookup | null;
    const church = churchResult.data as NameLookup | null;

    const { data: rolesRaw, error: rolesError } = rolesResult;

    if (rolesError) {
      return {
        ok: false,
        error: {
          code: "PROFILE_FETCH_FAILED",
          message: "Unable to load your profile right now.",
        },
      };
    }

    // Filter active/non-expired roles client-side
    const roles = ((rolesRaw ?? []) as RoleRecord[]).filter(
      (r) =>
        r.is_active === true &&
        (r.expires_at === null || r.expires_at > now),
    );

    perf?.mark("profile.roles_query", roles.length);

    let scopeNames = new Map<string, string>();
    try {
      const { client: serviceClient } = createSupabaseServiceClient();
      if (serviceClient) {
        scopeNames = await loadRoleScopeNames(serviceClient, roles);
      }
    } catch {
      // 이름 조회 실패 시 기존처럼 ID로 표시한다.
    }

    return {
      ok: true,
      data: {
        authEmail: session.user.email,
        profile: {
          ...profileRecord,
          church_name: church?.name ?? null,
          country_code: country?.code ?? null,
          country_name: country?.name ?? null,
          organization_name: organization?.name ?? null,
        },
        roles: roles.map((role) => ({
          role: role.role,
          scope_type: role.scope_type,
          scope_id: role.scope_id,
          scope_name: role.scope_id
            ? scopeNames.get(`${role.scope_type}:${role.scope_id}`) ?? null
            : null,
          status: "active" as const,
          assigned_at: role.granted_at,
        })),
      },
    };
  } catch {
    return {
      ok: false,
      error: {
        code: "PROFILE_FETCH_FAILED",
        message: "Unable to load your profile right now.",
      },
    };
  }
}
