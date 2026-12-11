import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  type AuditLogInsert,
  type Database,
  type InvitationRow,
  type ScopeType,
  type UserRole,
} from "@/types/database";

// 초대 삭제는 deleted_at 만 기록하는 소프트 삭제다.
// 목록 조회와 초대 수락 RPC 는 모두 deleted_at IS NULL 인 초대만 다루므로,
// 삭제된 초대는 목록에서 사라지고 링크로도 수락할 수 없다.
// 수락 완료된 초대는 회원 이력이므로 삭제하지 않는다.

const adminScopeRoles = new Set<UserRole>([
  "church_admin",
  "organization_admin",
  "country_admin",
]);

type AdminRoleScopeRow = {
  role: UserRole;
  scope_type: ScopeType;
  scope_id: string | null;
};

type DeletionCheckRow = Pick<
  InvitationRow,
  | "id"
  | "invited_email"
  | "invited_role"
  | "scope_type"
  | "scope_id"
  | "status"
  | "accepted_at"
  | "expires_at"
  | "deleted_at"
>;

type DeletedInvitationRow = Pick<InvitationRow, "id" | "deleted_at">;

type PostgrestErrorLike = {
  message?: string;
};

export type DeleteInvitationSuccess = {
  invitation_id: string;
  deleted_at: string;
};

export type DeleteInvitationError = {
  status: number;
  code: string;
  message: string;
};

export type DeleteInvitationResult =
  | {
      ok: true;
      data: DeleteInvitationSuccess;
    }
  | {
      ok: false;
      error: DeleteInvitationError;
    };

function logServerError(code: string, message: string) {
  console.error(`[${code}] ${message}`);
}

async function loadAdminRoleScopes(
  supabase: SupabaseClient<Database>,
  profileId: string,
): Promise<AdminRoleScopeRow[]> {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role, scope_type, scope_id")
    .eq("profile_id", profileId)
    .eq("status", "active")
    .eq("is_active", true)
    .is("deleted_at", null)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);

  if (error) {
    return [];
  }

  return ((data ?? []) as AdminRoleScopeRow[]).filter((row) =>
    adminScopeRoles.has(row.role),
  );
}

async function canManageInvitationScope(
  supabase: SupabaseClient<Database>,
  profileId: string,
  adminRoles: UserRole[],
  target: { scope_type: ScopeType; scope_id: string | null },
): Promise<boolean> {
  if (adminRoles.includes("super_admin")) {
    return true;
  }

  if (target.scope_type === "global" || !target.scope_id) {
    return false;
  }

  const adminScopes = await loadAdminRoleScopes(supabase, profileId);

  return adminScopes.some(
    (scope) =>
      scope.scope_id !== null &&
      scope.scope_type === target.scope_type &&
      scope.scope_id === target.scope_id,
  );
}

function createInvitationTable(serviceClient: SupabaseClient<Database>) {
  type InvitationDeleteChain = {
    eq: (column: "id", value: string) => InvitationDeleteChain;
    is: (
      column: "accepted_at" | "deleted_at",
      value: null,
    ) => InvitationDeleteChain;
    neq: (
      column: "status",
      value: string,
    ) => {
      select: (
        columns: string,
      ) => {
        maybeSingle: () => Promise<{
          data: DeletedInvitationRow | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
  };

  return serviceClient.from("invitations") as unknown as {
    select: (
      columns: string,
    ) => {
      eq: (
        column: "id",
        value: string,
      ) => {
        maybeSingle: () => Promise<{
          data: DeletionCheckRow | null;
          error: PostgrestErrorLike | null;
        }>;
      };
    };
    update: (values: {
      deleted_at: string;
      updated_at: string;
    }) => InvitationDeleteChain;
  };
}

function createAuditTable(serviceClient: SupabaseClient<Database>) {
  return serviceClient.from("audit_logs") as unknown as {
    insert: (values: AuditLogInsert) => Promise<{
      error: PostgrestErrorLike | null;
    }>;
  };
}

export async function deleteAdminInvitation({
  invitationId,
}: {
  invitationId: string;
}): Promise<DeleteInvitationResult> {
  const admin = await requireAdminProfile();

  if (!admin.ok) {
    return {
      ok: false,
      error: {
        status: admin.status,
        code: admin.code,
        message: admin.message,
      },
    };
  }

  const { client: serviceClient, error: serviceClientError } =
    createSupabaseServiceClient();

  if (!serviceClient) {
    logServerError(
      "SERVICE_CLIENT_UNAVAILABLE",
      serviceClientError ?? "Invitation delete service client is unavailable.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "SERVICE_CLIENT_UNAVAILABLE",
        message: "지금은 초대를 삭제할 수 없습니다. 잠시 후 다시 시도해 주세요.",
      },
    };
  }

  const invitationsTable = createInvitationTable(serviceClient);
  const { data: invitation, error: invitationError } = await invitationsTable
    .select(
      "id, invited_email, invited_role, scope_type, scope_id, status, accepted_at, expires_at, deleted_at",
    )
    .eq("id", invitationId)
    .maybeSingle();

  if (invitationError) {
    logServerError(
      "INVITATION_LOOKUP_FAILED",
      invitationError.message ?? "Invitation lookup failed.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "INVITATION_LOOKUP_FAILED",
        message: "초대를 불러오지 못했습니다.",
      },
    };
  }

  if (!invitation || invitation.deleted_at !== null) {
    return {
      ok: false,
      error: {
        status: 404,
        code: "INVITATION_NOT_FOUND",
        message: "초대를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.",
      },
    };
  }

  const canManage = await canManageInvitationScope(
    admin.supabase,
    admin.profile.id,
    admin.roles,
    {
      scope_type: invitation.scope_type,
      scope_id: invitation.scope_id,
    },
  );

  if (!canManage) {
    return {
      ok: false,
      error: {
        status: 403,
        code: "INVITATION_SCOPE_FORBIDDEN",
        message: "해당 범위의 초대를 관리할 권한이 없습니다.",
      },
    };
  }

  if (invitation.status === "accepted" || invitation.accepted_at !== null) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "INVITE_ALREADY_ACCEPTED",
        message: "수락 완료된 초대는 삭제할 수 없습니다.",
      },
    };
  }

  const now = new Date().toISOString();
  const { data: deletedInvitation, error: deleteError } = await invitationsTable
    .update({
      deleted_at: now,
      updated_at: now,
    })
    .eq("id", invitation.id)
    .is("accepted_at", null)
    .is("deleted_at", null)
    .neq("status", "accepted")
    .select("id, deleted_at")
    .maybeSingle();

  if (deleteError) {
    logServerError(
      "INVITATION_DELETE_FAILED",
      deleteError.message ?? "Invitation delete failed.",
    );
    return {
      ok: false,
      error: {
        status: 500,
        code: "INVITATION_DELETE_FAILED",
        message: "초대를 삭제하지 못했습니다.",
      },
    };
  }

  if (!deletedInvitation || !deletedInvitation.deleted_at) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "INVITE_STATE_CHANGED",
        message: "초대 상태가 바뀌었습니다. 새로고침 후 다시 시도해 주세요.",
      },
    };
  }

  // audit_action_enum 에 삭제 전용 값이 없어 migration 없이 기존
  // invitation_revoked 값을 쓰고, new_values.deleted 와 reason 으로 구분한다.
  const auditInsert: AuditLogInsert = {
    actor_id: admin.profile.id,
    action: "invitation_revoked",
    table_name: "invitations",
    record_id: invitation.id,
    old_values: {
      status: invitation.status,
      accepted_at: invitation.accepted_at,
      expires_at: invitation.expires_at,
      deleted_at: invitation.deleted_at,
    },
    new_values: {
      invitation_id: invitation.id,
      status: invitation.status,
      deleted: true,
      deleted_at: deletedInvitation.deleted_at,
    },
    reason: "admin_invitation_deleted",
  };

  const { error: auditError } =
    await createAuditTable(serviceClient).insert(auditInsert);

  if (auditError) {
    // 삭제 자체는 이미 반영되었으므로 실패로 돌려주지 않고 서버 로그만 남긴다.
    logServerError(
      "AUDIT_LOG_FAILED",
      auditError.message ?? "Delete audit log failed.",
    );
  }

  return {
    ok: true,
    data: {
      invitation_id: deletedInvitation.id,
      deleted_at: deletedInvitation.deleted_at,
    },
  };
}
