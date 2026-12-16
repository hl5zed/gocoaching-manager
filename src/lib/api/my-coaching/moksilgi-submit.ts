import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { toSafeDbErrorLog } from "@/lib/logging/safe-db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export type SubmitMoksilgiResult =
  | { ok: true }
  | { ok: false; error: string };

export async function submitMoksilgiToCoach(
  planId: string,
): Promise<SubmitMoksilgiResult> {
  if (!planId) {
    return { ok: false, error: "목실기 정보가 없습니다." };
  }

  const session = await getSession();
  if (!session.user) {
    return { ok: false, error: "로그인이 필요합니다." };
  }

  const supabase = await createSupabaseServerClient();
  const verifiedProfileId = await getVerifiedProfileId();

  const profileQuery = supabase
    .from("profiles")
    .select("id")
    .is("deleted_at", null)
    .neq("status", "anonymized");

  const { data: profileRaw, error: profileError } = verifiedProfileId
    ? await profileQuery.eq("id", verifiedProfileId).maybeSingle()
    : await profileQuery.eq("auth_user_id", session.user.id).maybeSingle();

  if (profileError || !profileRaw) {
    return { ok: false, error: "프로필을 찾을 수 없습니다." };
  }

  const profileId = profileRaw.id;

  // 기획안 잠금·상태 확인·버전 올리기·제출 스냅샷 저장을 DB 함수(0071) 한 트랜잭션으로 처리한다.
  // 스냅샷 저장이 실패하면 제출 전체가 되돌려진다.
  const { client: serviceClient } = createSupabaseServiceClient();
  if (!serviceClient) {
    return { ok: false, error: "제출에 실패했습니다." };
  }

  const { data, error } = await serviceClient.rpc("submit_my_moksilgi", {
    p_plan_id: planId,
    p_profile_id: profileId,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("MOKSILGI_SUBMIT_NOT_FOUND")) {
      return { ok: false, error: "목실기 정보를 찾을 수 없습니다." };
    }
    if (message.includes("MOKSILGI_SUBMIT_ALREADY_SUBMITTED")) {
      return { ok: false, error: "이미 코치에게 제출된 상태입니다." };
    }
    if (message.includes("MOKSILGI_SUBMIT_ALREADY_APPROVED")) {
      return { ok: false, error: "이미 코치가 승인한 목실기입니다." };
    }
    console.error("[MOKSILGI_SUBMIT_FAILED]", toSafeDbErrorLog(error));
    return { ok: false, error: "제출에 실패했습니다." };
  }

  if (!data || data.length !== 1) {
    console.error("[MOKSILGI_SUBMIT_EMPTY_RESULT]");
    return { ok: false, error: "제출에 실패했습니다." };
  }

  return { ok: true };
}
