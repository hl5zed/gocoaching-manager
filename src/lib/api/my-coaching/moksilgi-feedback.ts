import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { toSafeDbErrorLog } from "@/lib/logging/safe-db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MoksilgiReviewStatus } from "@/types/database";

export type CoacheeReviewItem = {
  id: string;
  review_status: MoksilgiReviewStatus;
  feedback_content: string | null;
  created_at: string;
};

export type GetMyMoksilgiReviewsResult =
  | { ok: true; data: CoacheeReviewItem[] }
  | { ok: false; error: string };

export async function getMyMoksilgiCoachReviews(
  planId: string,
): Promise<GetMyMoksilgiReviewsResult> {
  if (!planId) {
    return { ok: false, error: "목실기 ID가 없습니다." };
  }

  const session = await getSession();
  if (!session.user) {
    return { ok: false, error: "로그인이 필요합니다." };
  }

  const supabase = await createSupabaseServerClient();
  const verifiedProfileId = await getVerifiedProfileId();

  // proxy가 같은 요청에서 deleted_at/anonymized 조건으로 검증한 profile id는 재조회하지 않는다.
  let profileId = verifiedProfileId;
  if (!profileId) {
    const { data: profileRaw, error: profileError } = await supabase
      .from("profiles")
      .select("id")
      .is("deleted_at", null)
      .neq("status", "anonymized")
      .eq("auth_user_id", session.user.id)
      .maybeSingle();

    if (profileError || !profileRaw) {
      return { ok: false, error: "프로필을 찾을 수 없습니다." };
    }

    profileId = profileRaw.id;
  }

  // 내 목실기인지 확인과 리뷰 조회를 동시에 실행하고, 소유 확인에 실패하면 리뷰 결과는 버린다.
  const [planCheck, reviewsResult] = await Promise.all([
    supabase
      .from("moksilgi_plans")
      .select("id")
      .eq("id", planId)
      .eq("profile_id", profileId)
      .eq("status", "active")
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("moksilgi_plan_reviews")
      .select("id, review_status, feedback_content, created_at")
      .eq("plan_id", planId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  if (planCheck.error || !planCheck.data) {
    return { ok: false, error: "목실기를 찾을 수 없습니다." };
  }

  const { data: reviewsRaw, error: reviewsError } = reviewsResult;

  if (reviewsError) {
    console.error("[COACHEE_REVIEWS_FETCH_FAILED]", toSafeDbErrorLog(reviewsError));
    return { ok: false, error: "코치 피드백을 불러올 수 없습니다." };
  }

  return {
    ok: true,
    data: (reviewsRaw ?? []).map((r) => {
      return {
        id: r.id,
        review_status: r.review_status as MoksilgiReviewStatus,
        feedback_content: r.feedback_content,
        created_at: r.created_at,
      };
    }),
  };
}
