import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { toSafeDbErrorLog } from "@/lib/logging/safe-db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type {
  MoksilgiReviewStatus,
  MoksilgiVersionType,
} from "@/types/database";

// ------------------------------------------------------------------
// 타입
// ------------------------------------------------------------------

export type CoachPlanReview = {
  id: string;
  version_id: string | null;
  review_status: MoksilgiReviewStatus;
  feedback_content: string | null;
  created_at: string;
  updated_at: string;
};

export type CoachMoksilgiPlanStatusResult =
  | {
      ok: true;
      data: {
        plan_id: string;
        plan_version_type: MoksilgiVersionType;
        plan_version_number: number;
        reviews: CoachPlanReview[];
      };
    }
  | { ok: false; error: string };

export type CreateCoachReviewInput = {
  plan_id: string;
  review_status: MoksilgiReviewStatus;
  feedback_content: string;
  /** 코치가 화면을 연 시점의 기획안 버전 번호. 다르면 저장하지 않는다. */
  expected_version_number: number;
};

export type CreateCoachReviewErrorCode = "VERSION_CHANGED" | "FAILED";

export type CreateCoachReviewResult =
  | { ok: true }
  | { ok: false; error: string; code: CreateCoachReviewErrorCode };

export const REVIEW_STATUS_LABELS: Record<MoksilgiReviewStatus, string> = {
  reviewing: "검토 중",
  changes_requested: "보완 요청",
  confirmed: "확인 완료",
  approved: "승인",
};

export const PLAN_VERSION_TYPE_LABELS: Record<MoksilgiVersionType, string> = {
  draft: "작성 중",
  submitted: "코치 검토 대기",
  approved: "코치 승인 완료",
  self_updated: "자기 업데이트",
  review_requested: "코치 재검토 요청",
};

// ------------------------------------------------------------------
// 내부 타입 (Supabase 체이닝 우회)
// ------------------------------------------------------------------

type PlanStatusRow = {
  id: string;
  profile_id: string;
  version_type: string;
  version_number: number;
};

type ServiceClient = NonNullable<
  ReturnType<typeof createSupabaseServiceClient>["client"]
>;

// ------------------------------------------------------------------
// 프로필 ID 확인 (공통)
// ------------------------------------------------------------------

async function resolveCoachProfileId(): Promise<
  { ok: true; coachProfileId: string } | { ok: false; error: string }
> {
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

  const { data: profileRaw, error } = verifiedProfileId
    ? await profileQuery.eq("id", verifiedProfileId).maybeSingle()
    : await profileQuery.eq("auth_user_id", session.user.id).maybeSingle();

  if (error || !profileRaw) {
    return { ok: false, error: "프로필을 찾을 수 없습니다." };
  }

  return {
    ok: true,
    coachProfileId: profileRaw.id,
  };
}

// ------------------------------------------------------------------
// 코칭 관계 검증 + plan 조회
// ------------------------------------------------------------------

async function verifyCoachAccessToPlan(
  serviceClient: ServiceClient,
  coachProfileId: string,
  planId: string,
): Promise<
  | { ok: true; plan: PlanStatusRow }
  | { ok: false; error: string }
> {
  const { data: planRaw, error: planError } = await serviceClient
    .from("moksilgi_plans")
    .select("id, profile_id, version_type, version_number")
    .eq("id", planId)
    .eq("status", "active")
    .is("deleted_at", null)
    .maybeSingle();

  if (planError || !planRaw) {
    return { ok: false, error: "목실기를 찾을 수 없습니다." };
  }

  const plan = planRaw;

  const { data: relationships, error: relError } = await serviceClient
    .from("coaching_relationships")
    .select("id")
    .eq("coach_profile_id", coachProfileId)
    .eq("coachee_profile_id", plan.profile_id)
    .eq("status", "active")
    .is("deleted_at", null)
    .limit(1);

  if (relError || !relationships || relationships.length === 0) {
    return {
      ok: false,
      error: "이 코치이의 목실기를 검토할 권한이 없습니다.",
    };
  }

  return { ok: true, plan };
}

// ------------------------------------------------------------------
// 코치: 목실기 상태 + 피드백 이력 조회
// ------------------------------------------------------------------

export async function getCoachMoksilgiPlanStatus(
  planId: string,
): Promise<CoachMoksilgiPlanStatusResult> {
  if (!planId) {
    return { ok: false, error: "목실기 ID가 없습니다." };
  }

  const profileResult = await resolveCoachProfileId();
  if (!profileResult.ok) {
    return { ok: false, error: profileResult.error };
  }

  const { client: serviceClient } = createSupabaseServiceClient();
  if (!serviceClient) {
    return { ok: false, error: "서비스 클라이언트를 초기화할 수 없습니다." };
  }

  const accessResult = await verifyCoachAccessToPlan(
    serviceClient,
    profileResult.coachProfileId,
    planId,
  );
  if (!accessResult.ok) {
    return { ok: false, error: accessResult.error };
  }

  const { data: reviewsRaw, error: reviewsError } = await serviceClient
    .from("moksilgi_plan_reviews")
    .select("id, version_id, review_status, feedback_content, created_at, updated_at")
    .eq("plan_id", planId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (reviewsError) {
    console.error("[COACH_REVIEW_FETCH_FAILED]", toSafeDbErrorLog(reviewsError));
    return { ok: false, error: "피드백 이력을 불러올 수 없습니다." };
  }

  return {
    ok: true,
    data: {
      plan_id: accessResult.plan.id,
      plan_version_type: accessResult.plan.version_type as MoksilgiVersionType,
      plan_version_number: accessResult.plan.version_number,
      reviews: (reviewsRaw ?? []) as CoachPlanReview[],
    },
  };
}

// ------------------------------------------------------------------
// 코치: 피드백 작성 + plan 상태 업데이트
// ------------------------------------------------------------------
// 피드백 저장과 기획안 상태 변경은 DB 함수 save_coach_moksilgi_review(0065)가
// 한 트랜잭션으로 처리한다. 하나라도 실패하면 둘 다 저장되지 않는다.
// 상태 결정 규칙(검토 상태 → 기획안 상태)도 그 함수에 있다:
//   changes_requested → review_requested
//   confirmed / approved → approved
//   reviewing → 이미 approved면 유지, 아니면 submitted
// 코치가 화면을 연 뒤 코치이가 기획안을 수정했으면(version_number 다름) 저장하지 않는다.

const VERSION_CHANGED_MESSAGE =
  "코치이가 목실기를 수정했습니다. 최신 내용을 확인한 뒤 다시 검토해 주세요.";

export async function createCoachReview(
  input: CreateCoachReviewInput,
): Promise<CreateCoachReviewResult> {
  if (
    !input.plan_id ||
    !input.review_status ||
    !Number.isInteger(input.expected_version_number) ||
    input.expected_version_number < 1
  ) {
    return { ok: false, error: "필수 정보가 없습니다.", code: "FAILED" };
  }

  const profileResult = await resolveCoachProfileId();
  if (!profileResult.ok) {
    return { ok: false, error: profileResult.error, code: "FAILED" };
  }

  const { client: serviceClient } = createSupabaseServiceClient();
  if (!serviceClient) {
    return {
      ok: false,
      error: "서비스 클라이언트를 초기화할 수 없습니다.",
      code: "FAILED",
    };
  }

  const accessResult = await verifyCoachAccessToPlan(
    serviceClient,
    profileResult.coachProfileId,
    input.plan_id,
  );
  if (!accessResult.ok) {
    return { ok: false, error: accessResult.error, code: "FAILED" };
  }

  if (accessResult.plan.version_number !== input.expected_version_number) {
    return { ok: false, error: VERSION_CHANGED_MESSAGE, code: "VERSION_CHANGED" };
  }

  const { data, error } = await serviceClient.rpc("save_coach_moksilgi_review", {
    p_plan_id: input.plan_id,
    p_coach_profile_id: profileResult.coachProfileId,
    p_expected_version_number: input.expected_version_number,
    p_review_status: input.review_status,
    p_feedback_content: input.feedback_content,
  });

  if (error) {
    if (error.message?.includes("MOKSILGI_REVIEW_VERSION_CHANGED")) {
      return { ok: false, error: VERSION_CHANGED_MESSAGE, code: "VERSION_CHANGED" };
    }
    console.error("[COACH_REVIEW_SAVE_FAILED]", toSafeDbErrorLog(error));
    return { ok: false, error: "피드백을 저장할 수 없습니다.", code: "FAILED" };
  }

  if (!data || data.length !== 1) {
    console.error("[COACH_REVIEW_SAVE_EMPTY_RESULT]");
    return { ok: false, error: "피드백을 저장할 수 없습니다.", code: "FAILED" };
  }

  return { ok: true };
}
