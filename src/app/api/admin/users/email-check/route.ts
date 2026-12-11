import { NextResponse } from "next/server";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// 직접 회원 등록 화면에서 이메일 중복을 미리 알려 주기 위한 확인용 API.
// 등록 API(/api/admin/users, intent=create_profile)의 중복 판정과 같은 기준
// (profiles 에서 삭제되지 않은 같은 이메일)만 확인하고, 다른 정보는 돌려주지 않는다.
// 최종 판정은 여전히 등록 API 가 한다.

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type EmailCheckBody = {
  email?: unknown;
};

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers: NO_STORE_HEADERS },
  );
}

export async function POST(request: Request) {
  const admin = await requireAdminProfile();

  if (!admin.ok) {
    return jsonError(admin.status, admin.code, admin.message);
  }

  let body: EmailCheckBody;

  try {
    body = (await request.json()) as EmailCheckBody;
  } catch {
    return jsonError(400, "INVALID_BODY", "요청 형식이 올바르지 않습니다.");
  }

  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (email.length === 0 || email.length > 320 || !EMAIL_PATTERN.test(email)) {
    return jsonError(400, "INVALID_EMAIL", "올바른 이메일 형식이 아닙니다.");
  }

  const { client: adminClient, error: adminClientError } =
    createSupabaseAdminClient();

  if (!adminClient) {
    console.error("[ADMIN_EMAIL_CHECK_SERVICE_UNAVAILABLE]", adminClientError);
    return jsonError(503, "SERVICE_UNAVAILABLE", "지금은 확인할 수 없습니다.");
  }

  const { data, error } = await adminClient
    .from("profiles")
    .select("id")
    .eq("email", email)
    .is("deleted_at", null)
    .limit(1);

  if (error) {
    console.error("[ADMIN_EMAIL_CHECK_LOOKUP_FAILED]", error.message);
    return jsonError(500, "LOOKUP_FAILED", "지금은 확인할 수 없습니다.");
  }

  return NextResponse.json(
    { ok: true, data: { available: (data ?? []).length === 0 } },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
