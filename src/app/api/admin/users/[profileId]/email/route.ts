import { NextResponse } from "next/server";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// 관리자 회원 상세에서 회원의 이메일(로그인 아이디)을 바꾸는 API.
// 로그인 계정(auth.users.email)과 회원 프로필(profiles.email)을 함께 바꾼다.
// - 최고관리자(super_admin)만 사용할 수 있다. (회원 정보 수정 API와 같은 기준)
// - 새 이메일로 확인 메일을 보내지 않고 바로 확인된 상태로 바꾼다.
//   (관리자가 대신 등록하면서 임의로 만든 이메일은 받을 수 없어서 확인 절차를 거칠 수 없다.)
// - 비밀번호, 역할, 소속 등 다른 정보는 바꾸지 않는다.

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type EmailChangeBody = {
  email?: unknown;
};

type TargetProfileRow = {
  id: string;
  auth_user_id: string | null;
  email: string | null;
};

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers: NO_STORE_HEADERS },
  );
}

function isDuplicateAuthEmailError(error: { message?: string } | null) {
  const message = error?.message?.toLowerCase() ?? "";

  return (
    message.includes("already") ||
    message.includes("exist") ||
    message.includes("registered")
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ profileId: string }> | { profileId: string } },
) {
  const admin = await requireAdminProfile();

  if (!admin.ok) {
    return jsonError(admin.status, admin.code, admin.message);
  }

  if (!admin.roles.includes("super_admin")) {
    return jsonError(
      403,
      "PERMISSION_DENIED",
      "이메일 변경은 최고관리자만 할 수 있습니다.",
    );
  }

  const { profileId } = await Promise.resolve(context.params);

  if (!isUuid(profileId)) {
    return jsonError(400, "INVALID_PROFILE", "회원을 찾을 수 없습니다.");
  }

  let body: EmailChangeBody;

  try {
    body = (await request.json()) as EmailChangeBody;
  } catch {
    return jsonError(400, "INVALID_BODY", "요청 형식이 올바르지 않습니다.");
  }

  const newEmail =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (
    newEmail.length === 0 ||
    newEmail.length > 320 ||
    !EMAIL_PATTERN.test(newEmail)
  ) {
    return jsonError(400, "INVALID_EMAIL", "올바른 이메일 형식이 아닙니다.");
  }

  const { client: adminClient, error: adminClientError } =
    createSupabaseAdminClient();

  if (!adminClient) {
    console.error("[ADMIN_EMAIL_CHANGE_SERVICE_UNAVAILABLE]", adminClientError);
    return jsonError(503, "SERVICE_UNAVAILABLE", "지금은 변경할 수 없습니다.");
  }

  const { data: targetData, error: targetError } = await adminClient
    .from("profiles")
    .select("id, auth_user_id, email")
    .eq("id", profileId)
    .is("deleted_at", null)
    .neq("status", "anonymized")
    .maybeSingle();

  if (targetError) {
    console.error("[ADMIN_EMAIL_CHANGE_TARGET_LOOKUP_FAILED]", targetError.message);
    return jsonError(500, "LOOKUP_FAILED", "회원 정보를 확인하지 못했습니다.");
  }

  const target = targetData as TargetProfileRow | null;

  if (!target) {
    return jsonError(404, "MEMBER_NOT_FOUND", "회원을 찾을 수 없습니다.");
  }

  if (!target.auth_user_id) {
    return jsonError(
      400,
      "NO_LOGIN_ACCOUNT",
      "로그인 계정이 연결되지 않은 회원이라 이메일을 바꿀 수 없습니다.",
    );
  }

  const previousEmail = (target.email ?? "").trim().toLowerCase();

  if (previousEmail === newEmail) {
    return jsonError(400, "SAME_EMAIL", "지금 이메일과 같습니다.");
  }

  const { data: duplicateRows, error: duplicateError } = await adminClient
    .from("profiles")
    .select("id")
    .eq("email", newEmail)
    .is("deleted_at", null)
    .neq("id", target.id)
    .limit(1);

  if (duplicateError) {
    console.error("[ADMIN_EMAIL_CHANGE_DUPLICATE_LOOKUP_FAILED]", duplicateError.message);
    return jsonError(500, "LOOKUP_FAILED", "이메일 중복을 확인하지 못했습니다.");
  }

  if ((duplicateRows ?? []).length > 0) {
    return jsonError(409, "EMAIL_IN_USE", "이미 다른 회원이 쓰는 이메일입니다.");
  }

  // 1) 로그인 계정 이메일을 먼저 바꾼다. 확인 메일 없이 바로 확인된 상태로 둔다.
  const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(
    target.auth_user_id,
    { email: newEmail, email_confirm: true },
  );

  if (authUpdateError) {
    console.error("[ADMIN_EMAIL_CHANGE_AUTH_UPDATE_FAILED]", authUpdateError.message);

    if (isDuplicateAuthEmailError(authUpdateError)) {
      return jsonError(
        409,
        "EMAIL_IN_USE",
        "이미 로그인 계정으로 쓰이는 이메일입니다.",
      );
    }

    return jsonError(500, "AUTH_UPDATE_FAILED", "로그인 이메일을 바꾸지 못했습니다.");
  }

  // 2) 회원 프로필 이메일을 같은 값으로 맞춘다.
  const { error: profileUpdateError } = await adminClient
    .from("profiles")
    .update({ email: newEmail, updated_at: new Date().toISOString() })
    .eq("id", target.id);

  if (profileUpdateError) {
    console.error(
      "[ADMIN_EMAIL_CHANGE_PROFILE_UPDATE_FAILED]",
      profileUpdateError.message,
    );

    // 프로필 저장이 실패하면 로그인 이메일을 원래대로 되돌려 두 값이 어긋나지 않게 한다.
    if (previousEmail.length > 0) {
      const { error: rollbackError } = await adminClient.auth.admin.updateUserById(
        target.auth_user_id,
        { email: previousEmail, email_confirm: true },
      );

      if (rollbackError) {
        console.error(
          "[ADMIN_EMAIL_CHANGE_AUTH_ROLLBACK_FAILED]",
          rollbackError.message,
        );
        return jsonError(
          500,
          "PARTIAL_UPDATE",
          "로그인 이메일은 바뀌었지만 회원 정보 저장에 실패했습니다. 다시 시도해 주세요.",
        );
      }
    }

    return jsonError(500, "PROFILE_UPDATE_FAILED", "이메일을 저장하지 못했습니다.");
  }

  return NextResponse.json(
    {
      ok: true,
      data: { email: newEmail },
      message: "이메일이 변경되었습니다. 새 이메일로 로그인하도록 알려 주세요.",
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
