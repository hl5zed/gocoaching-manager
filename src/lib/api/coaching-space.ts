import "server-only";

import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type {
  CoachingRelationshipStatus,
  GoalStatus,
  MoksilgiReviewStatus,
  RelationshipType,
  Tables,
} from "@/types/database";

/**
 * 1:1 코칭 공간(코치·코치이 공동 작업실) 읽기 전용 데이터.
 *
 * 기존 테이블만 재사용한다(DB 변경 없음). 공개 범위는 기존 코치 화면과 같다:
 * - 개인 기록(일일 기록, 월간 성찰)은 코치와 공유(shared_with_coach + visibility=coach)된 것만
 * - 주간 기록은 제출(submitted)된 것만
 * - 코치 피드백은 게시(published)된 것만
 * - 관계가 active일 때만 기록을 불러온다(0043 코치 권한 정책과 동일)
 */

type ServiceClient = NonNullable<
  ReturnType<typeof createSupabaseServiceClient>["client"]
>;

export type CoachingSpaceViewer = "coach" | "coachee";

export type CoachingSpacePerson = {
  name: string;
  email: string | null;
};

export type CoachingSpaceRelationship = {
  id: string;
  relationshipType: RelationshipType;
  status: CoachingRelationshipStatus;
  startedAt: string;
  endedAt: string | null;
  coach: CoachingSpacePerson;
  coachee: CoachingSpacePerson;
};

export type CoachingSpaceGoal = Pick<
  Tables<"goals">,
  | "id"
  | "title"
  | "category"
  | "target_value"
  | "current_value"
  | "unit"
  | "due_date"
  | "updated_at"
> & { status: GoalStatus };

export type CoachingSpacePlan = Pick<
  Tables<"moksilgi_plans">,
  | "id"
  | "title"
  | "period_start"
  | "period_end"
  | "main_goal"
  | "mission_statement"
  | "vision_year"
  | "vision_statement"
  | "updated_at"
> & {
  latestReviewStatus: MoksilgiReviewStatus | null;
  latestReviewAt: string | null;
};

export type CoachingSpaceWeeklyLog = Pick<
  Tables<"weekly_logs">,
  "id" | "week_start" | "week_end" | "submitted_at"
> & {
  hasFeedback: boolean;
};

export type CoachingSpaceFeedback = Pick<
  Tables<"coach_feedback">,
  | "id"
  | "weekly_log_id"
  | "feedback_text"
  | "encouragement"
  | "next_step"
  | "created_at"
>;

export type CoachingSpaceDailyRecord = Pick<
  Tables<"daily_records">,
  "id" | "record_date" | "status"
>;

export type CoachingSpaceMonthlyReflection = Pick<
  Tables<"monthly_reflections">,
  "id" | "year" | "month" | "status"
>;

export type CoachingSpaceData = {
  viewer: CoachingSpaceViewer;
  relationship: CoachingSpaceRelationship;
  /** 관계가 active가 아니면 false이며 기록 목록은 모두 비어 있다. */
  recordsAvailable: boolean;
  goals: CoachingSpaceGoal[];
  plans: CoachingSpacePlan[];
  weeklyLogs: CoachingSpaceWeeklyLog[];
  feedback: CoachingSpaceFeedback[];
  dailyRecords: CoachingSpaceDailyRecord[];
  monthlyReflections: CoachingSpaceMonthlyReflection[];
};

export type CoachingSpaceResult =
  | { ok: true; data: CoachingSpaceData }
  | { ok: false; reason: "not_found" | "fetch_failed" };

const LIST_LIMIT = 5;

type PersonRow = Pick<
  Tables<"profiles">,
  "id" | "display_name" | "full_name" | "email"
>;

type RelationshipRow = Pick<
  Tables<"coaching_relationships">,
  | "id"
  | "coach_profile_id"
  | "coachee_profile_id"
  | "relationship_type"
  | "status"
  | "started_at"
  | "ended_at"
>;

function logServerError(code: string, message: string | undefined) {
  console.error(`[${code}] ${message ?? "unknown error"}`);
}

function toPerson(person: PersonRow | undefined): CoachingSpacePerson {
  if (!person) {
    return { name: "알 수 없음", email: null };
  }

  return {
    name: person.display_name || person.full_name || person.email || "알 수 없음",
    email: person.email,
  };
}

const RELATIONSHIP_COLUMNS =
  "id, coach_profile_id, coachee_profile_id, relationship_type, status, started_at, ended_at";

async function loadCoachingSpace(
  client: ServiceClient,
  relationship: RelationshipRow,
  viewer: CoachingSpaceViewer,
): Promise<CoachingSpaceResult> {
  const coacheeId = relationship.coachee_profile_id;
  const recordsAvailable = relationship.status === "active";

  const peopleResult = await client
    .from("profiles")
    .select("id, display_name, full_name, email")
    .in("id", [relationship.coach_profile_id, coacheeId]);

  if (peopleResult.error) {
    logServerError("COACHING_SPACE_PEOPLE_FAILED", peopleResult.error.message);
    return { ok: false, reason: "fetch_failed" };
  }

  const peopleMap = new Map(
    ((peopleResult.data ?? []) as PersonRow[]).map((person) => [person.id, person]),
  );

  const base: CoachingSpaceData = {
    viewer,
    relationship: {
      id: relationship.id,
      relationshipType: relationship.relationship_type,
      status: relationship.status,
      startedAt: relationship.started_at,
      endedAt: relationship.ended_at,
      coach: toPerson(peopleMap.get(relationship.coach_profile_id)),
      coachee: toPerson(peopleMap.get(coacheeId)),
    },
    recordsAvailable,
    goals: [],
    plans: [],
    weeklyLogs: [],
    feedback: [],
    dailyRecords: [],
    monthlyReflections: [],
  };

  if (!recordsAvailable) {
    return { ok: true, data: base };
  }

  const [
    goalsResult,
    plansResult,
    weeklyLogsResult,
    feedbackResult,
    dailyResult,
    monthlyResult,
  ] = await Promise.all([
    client
      .from("goals")
      .select(
        "id, title, category, target_value, current_value, unit, status, due_date, updated_at",
      )
      .eq("profile_id", coacheeId)
      .in("status", ["active", "paused"])
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(6),
    client
      .from("moksilgi_plans")
      .select(
        "id, title, period_start, period_end, main_goal, mission_statement, vision_year, vision_statement, updated_at",
      )
      .eq("profile_id", coacheeId)
      .eq("status", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(3),
    client
      .from("weekly_logs")
      .select("id, week_start, week_end, submitted_at")
      .eq("relationship_id", relationship.id)
      .eq("status", "submitted")
      .is("deleted_at", null)
      .order("week_start", { ascending: false })
      .limit(LIST_LIMIT),
    client
      .from("coach_feedback")
      .select("id, weekly_log_id, feedback_text, encouragement, next_step, created_at")
      .eq("relationship_id", relationship.id)
      .eq("status", "published")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(LIST_LIMIT),
    client
      .from("daily_records")
      .select("id, record_date, status")
      .eq("profile_id", coacheeId)
      .eq("shared_with_coach", true)
      .eq("visibility", "coach")
      .is("deleted_at", null)
      .order("record_date", { ascending: false })
      .limit(LIST_LIMIT),
    client
      .from("monthly_reflections")
      .select("id, year, month, status")
      .eq("profile_id", coacheeId)
      .eq("shared_with_coach", true)
      .eq("visibility", "coach")
      .is("deleted_at", null)
      .order("year", { ascending: false })
      .order("month", { ascending: false })
      .limit(3),
  ]);

  const failed = [
    ["goals", goalsResult.error],
    ["plans", plansResult.error],
    ["weekly_logs", weeklyLogsResult.error],
    ["feedback", feedbackResult.error],
    ["daily_records", dailyResult.error],
    ["monthly_reflections", monthlyResult.error],
  ] as const;

  for (const [name, error] of failed) {
    if (error) {
      logServerError(`COACHING_SPACE_${name.toUpperCase()}_FAILED`, error.message);
      return { ok: false, reason: "fetch_failed" };
    }
  }

  const plans = (plansResult.data ?? []) as Array<Omit<CoachingSpacePlan, "latestReviewStatus" | "latestReviewAt">>;
  const reviewMap = new Map<string, { status: MoksilgiReviewStatus; at: string }>();

  if (plans.length > 0) {
    const reviewsResult = await client
      .from("moksilgi_plan_reviews")
      .select("plan_id, review_status, created_at")
      .in(
        "plan_id",
        plans.map((plan) => plan.id),
      )
      .order("created_at", { ascending: false });

    if (reviewsResult.error) {
      logServerError("COACHING_SPACE_REVIEWS_FAILED", reviewsResult.error.message);
      return { ok: false, reason: "fetch_failed" };
    }

    const reviewRows = (reviewsResult.data ?? []) as Array<
      Pick<Tables<"moksilgi_plan_reviews">, "plan_id" | "review_status" | "created_at">
    >;

    for (const review of reviewRows) {
      if (!reviewMap.has(review.plan_id)) {
        reviewMap.set(review.plan_id, {
          status: review.review_status,
          at: review.created_at,
        });
      }
    }
  }

  const feedback = (feedbackResult.data ?? []) as CoachingSpaceFeedback[];
  const feedbackLogIds = new Set(feedback.map((item) => item.weekly_log_id));

  // 최근 피드백 5건 밖에 있는 주간 기록도 피드백 여부를 정확히 표시하기 위해 별도 확인
  const weeklyLogRows = (weeklyLogsResult.data ?? []) as Array<
    Omit<CoachingSpaceWeeklyLog, "hasFeedback">
  >;
  const uncheckedLogIds = weeklyLogRows
    .map((log) => log.id)
    .filter((id) => !feedbackLogIds.has(id));

  if (uncheckedLogIds.length > 0) {
    const extraFeedbackResult = await client
      .from("coach_feedback")
      .select("weekly_log_id")
      .in("weekly_log_id", uncheckedLogIds)
      .eq("status", "published")
      .is("deleted_at", null);

    if (extraFeedbackResult.error) {
      logServerError(
        "COACHING_SPACE_FEEDBACK_CHECK_FAILED",
        extraFeedbackResult.error.message,
      );
      return { ok: false, reason: "fetch_failed" };
    }

    const extraRows = (extraFeedbackResult.data ?? []) as Array<
      Pick<Tables<"coach_feedback">, "weekly_log_id">
    >;

    for (const row of extraRows) {
      feedbackLogIds.add(row.weekly_log_id);
    }
  }

  return {
    ok: true,
    data: {
      ...base,
      goals: (goalsResult.data ?? []) as CoachingSpaceGoal[],
      plans: plans.map((plan) => ({
        ...plan,
        latestReviewStatus: reviewMap.get(plan.id)?.status ?? null,
        latestReviewAt: reviewMap.get(plan.id)?.at ?? null,
      })),
      weeklyLogs: weeklyLogRows.map((log) => ({
        ...log,
        hasFeedback: feedbackLogIds.has(log.id),
      })),
      feedback,
      dailyRecords: (dailyResult.data ?? []) as CoachingSpaceDailyRecord[],
      monthlyReflections: (monthlyResult.data ?? []) as CoachingSpaceMonthlyReflection[],
    },
  };
}

function getServiceClient() {
  const { client, error } = createSupabaseServiceClient();

  if (!client) {
    logServerError("COACHING_SPACE_SERVICE_CLIENT_UNAVAILABLE", error ?? undefined);
  }

  return client;
}

/**
 * 코치용: 호출 전에 getCoachRelationshipDetail로 코치 권한과 관계 소유를 확인해야 한다.
 * 여기서도 coach_profile_id 일치를 다시 확인한다.
 */
export async function getCoachingSpaceForCoach(input: {
  relationshipId: string;
  coachProfileId: string;
}): Promise<CoachingSpaceResult> {
  const client = getServiceClient();

  if (!client) {
    return { ok: false, reason: "fetch_failed" };
  }

  const { data, error } = await client
    .from("coaching_relationships")
    .select(RELATIONSHIP_COLUMNS)
    .eq("id", input.relationshipId)
    .eq("coach_profile_id", input.coachProfileId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    logServerError("COACHING_SPACE_RELATIONSHIP_FAILED", error.message);
    return { ok: false, reason: "fetch_failed" };
  }

  if (!data) {
    return { ok: false, reason: "not_found" };
  }

  return loadCoachingSpace(client, data as RelationshipRow, "coach");
}

export type CoacheeSpaceRelationshipOption = {
  id: string;
  coachName: string;
  status: CoachingRelationshipStatus;
};

export type CoacheeCoachingSpaceResult =
  | {
      ok: true;
      options: CoacheeSpaceRelationshipOption[];
      space: CoachingSpaceData | null;
      /**
       * 본인이 코치이인 관계가 없을 때만 계산한다. 코치로 맡고 있는 활성 관계 수로,
       * 빈 화면에서 코치용 코칭 공간으로 안내하는 데 쓴다.
       */
      activeCoachRelationshipCount: number;
    }
  | { ok: false; reason: "fetch_failed" };

/**
 * 코치이용: 본인이 코치이인 관계만 조회한다. relationshipId가 없거나 본인 관계가 아니면
 * 활성 관계 중 가장 최근 것을 기본으로 보여준다.
 */
export async function getCoachingSpaceForCoachee(input: {
  coacheeProfileId: string;
  relationshipId: string | null;
}): Promise<CoacheeCoachingSpaceResult> {
  const client = getServiceClient();

  if (!client) {
    return { ok: false, reason: "fetch_failed" };
  }

  const { data, error } = await client
    .from("coaching_relationships")
    .select(RELATIONSHIP_COLUMNS)
    .eq("coachee_profile_id", input.coacheeProfileId)
    .in("status", ["active", "paused", "ended"])
    .is("deleted_at", null)
    .order("started_at", { ascending: false });

  if (error) {
    logServerError("COACHEE_SPACE_RELATIONSHIPS_FAILED", error.message);
    return { ok: false, reason: "fetch_failed" };
  }

  const relationships = (data ?? []) as RelationshipRow[];

  if (relationships.length === 0) {
    const { count, error: coachCountError } = await client
      .from("coaching_relationships")
      .select("id", { count: "exact", head: true })
      .eq("coach_profile_id", input.coacheeProfileId)
      .eq("status", "active")
      .is("deleted_at", null);

    if (coachCountError) {
      // 안내 문구용 보조 정보이므로 실패해도 빈 화면은 그대로 보여준다.
      logServerError("COACHEE_SPACE_COACH_COUNT_FAILED", coachCountError.message);
    }

    return {
      ok: true,
      options: [],
      space: null,
      activeCoachRelationshipCount: count ?? 0,
    };
  }

  const coachIds = Array.from(
    new Set(relationships.map((relationship) => relationship.coach_profile_id)),
  );
  const coachesResult = await client
    .from("profiles")
    .select("id, display_name, full_name, email")
    .in("id", coachIds);

  if (coachesResult.error) {
    logServerError("COACHEE_SPACE_COACHES_FAILED", coachesResult.error.message);
    return { ok: false, reason: "fetch_failed" };
  }

  const coachMap = new Map(
    ((coachesResult.data ?? []) as PersonRow[]).map((person) => [person.id, person]),
  );
  const options = relationships.map((relationship) => ({
    id: relationship.id,
    coachName: toPerson(coachMap.get(relationship.coach_profile_id)).name,
    status: relationship.status,
  }));

  const selected =
    relationships.find((relationship) => relationship.id === input.relationshipId) ??
    relationships.find((relationship) => relationship.status === "active") ??
    relationships[0];

  const spaceResult = await loadCoachingSpace(client, selected, "coachee");

  if (!spaceResult.ok) {
    return { ok: false, reason: "fetch_failed" };
  }

  return {
    ok: true,
    options,
    space: spaceResult.data,
    activeCoachRelationshipCount: 0,
  };
}
