import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { REVIEW_STATUS_LABELS } from "@/lib/api/coach/moksilgi-review";
import type {
  CoachingSpaceData,
  CoachingSpaceGoal,
  CoachingSpaceViewer,
} from "@/lib/api/coaching-space";
import { getRelationshipTypeLabel, getStatusLabel } from "@/lib/ui/labels";

type SpaceLinks = {
  goals: string;
  plan: (planId: string) => string;
  weeklyLog: (weeklyLogId: string) => string;
  weeklyLogs: string;
  feedback: string;
  records: string;
};

const LINKS: Record<CoachingSpaceViewer, SpaceLinks> = {
  coach: {
    goals: "/coach/goals",
    plan: (planId) => `/coach/moksilgi/${planId}`,
    weeklyLog: (weeklyLogId) => `/coach/weekly-logs/${weeklyLogId}`,
    weeklyLogs: "/coach/weekly-logs",
    feedback: "/coach/weekly-logs",
    records: "/coach/weekly-logs",
  },
  coachee: {
    goals: "/my-coaching/goals",
    plan: () => "/my-coaching/moksilgi",
    weeklyLog: () => "/my-coaching/weekly-log",
    weeklyLogs: "/my-coaching/weekly-log",
    feedback: "/my-coaching/feedback",
    records: "/my-coaching/records",
  },
};

const GOAL_STATUS_LABELS: Record<CoachingSpaceGoal["status"], string> = {
  active: "진행 중",
  paused: "일시 중지",
  completed: "완료",
  archived: "보관됨",
};

const RECORD_STATUS_LABELS: Record<string, string> = {
  draft: "임시 저장",
  submitted: "제출됨",
  reviewed: "확인됨",
};

function formatDate(value: string | null | undefined) {
  if (!value) {
    return "-";
  }

  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);

  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatShortDate(value: string | null | undefined) {
  if (!value) {
    return "-";
  }

  const date = new Date(`${value.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric" }).format(
    date,
  );
}

function excerpt(value: string | null | undefined, maxLength = 120) {
  const text = value?.trim() ?? "";

  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength - 1)}…`;
}

function hasText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function goalProgress(goal: CoachingSpaceGoal) {
  if (
    typeof goal.target_value !== "number" ||
    goal.target_value <= 0 ||
    typeof goal.current_value !== "number"
  ) {
    return null;
  }

  return Math.min(100, Math.round((goal.current_value / goal.target_value) * 100));
}

function SectionCard({
  title,
  description,
  href,
  hrefLabel,
  children,
}: {
  title: string;
  description?: string;
  href?: string;
  hrefLabel?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle>{title}</CardTitle>
          {description ? (
            <p className="mt-1 text-sm text-ink-muted">{description}</p>
          ) : null}
        </div>
        {href ? (
          <Link
            className="shrink-0 text-sm font-medium text-brand-600 underline"
            href={href}
          >
            {hrefLabel ?? "전체 보기"}
          </Link>
        ) : null}
      </CardHeader>
      <CardContent className="p-5">{children}</CardContent>
    </Card>
  );
}

function EmptyText({ children }: { children: ReactNode }) {
  return <p className="text-sm text-ink-muted">{children}</p>;
}

export function CoachingSpaceView({ space }: { space: CoachingSpaceData }) {
  const { relationship, viewer } = space;
  const links = LINKS[viewer];
  const latestNextStep = space.feedback.find((item) => item.next_step?.trim());
  const counterpart = viewer === "coach" ? relationship.coachee : relationship.coach;
  // 가장 최근에 수정된 활성 목실기 중 사명·비전·주요 목표가 하나라도 있는 계획
  const missionPlan =
    space.plans.find(
      (plan) =>
        hasText(plan.mission_statement) ||
        hasText(plan.vision_statement) ||
        hasText(plan.main_goal),
    ) ?? null;

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info">{getRelationshipTypeLabel(relationship.relationshipType)}</Badge>
            <Badge tone={relationship.status === "active" ? "success" : "neutral"}>
              {getStatusLabel(relationship.status)}
            </Badge>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-sm font-medium text-ink-faint">코치</p>
              <p className="mt-1 font-semibold text-ink-strong">{relationship.coach.name}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-ink-faint">코치이</p>
              <p className="mt-1 font-semibold text-ink-strong">{relationship.coachee.name}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-ink-faint">코칭 기간</p>
              <p className="mt-1 text-ink-strong">
                {formatDate(relationship.startedAt)} ~{" "}
                {relationship.endedAt ? formatDate(relationship.endedAt) : "진행 중"}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {!space.recordsAvailable ? (
        <div className="rounded-control border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          활성 상태인 코칭 관계에서만 공동 기록이 표시됩니다. 현재 관계 상태는 「
          {getStatusLabel(relationship.status)}」입니다.
        </div>
      ) : (
        <>
          <section className="rounded-card border border-brand-200 bg-brand-50 p-5">
            <p className="text-sm font-semibold text-brand-700">현재 함께 정한 다음 실천</p>
            {latestNextStep?.next_step ? (
              <>
                <p className="mt-2 whitespace-pre-line text-base font-medium text-ink-strong">
                  {latestNextStep.next_step}
                </p>
                <p className="mt-2 text-xs text-ink-muted">
                  {formatDate(latestNextStep.created_at)} 코치 피드백에서
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">
                아직 피드백에서 정한 다음 실천이 없습니다.
              </p>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              description="코치이의 목실기 사명·비전과 진행 중인 목표입니다."
              href={links.goals}
              title="공동 목표"
            >
              {missionPlan ? (
                <div className="mb-4 rounded-control border border-brand-200 bg-brand-50 p-3">
                  <p className="text-xs font-semibold text-brand-700">
                    목실기에서 가져온 사명과 비전
                  </p>
                  <dl className="mt-2 space-y-2 text-sm">
                    {hasText(missionPlan.mission_statement) ? (
                      <div>
                        <dt className="text-xs font-medium text-ink-faint">사명</dt>
                        <dd className="whitespace-pre-line text-ink-strong">
                          {missionPlan.mission_statement}
                        </dd>
                      </div>
                    ) : null}
                    {hasText(missionPlan.vision_statement) ? (
                      <div>
                        <dt className="text-xs font-medium text-ink-faint">
                          비전{missionPlan.vision_year ? ` (${missionPlan.vision_year}년)` : ""}
                        </dt>
                        <dd className="whitespace-pre-line text-ink-strong">
                          {missionPlan.vision_statement}
                        </dd>
                      </div>
                    ) : null}
                    {hasText(missionPlan.main_goal) ? (
                      <div>
                        <dt className="text-xs font-medium text-ink-faint">주요 목표</dt>
                        <dd className="whitespace-pre-line text-ink-strong">
                          {missionPlan.main_goal}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </div>
              ) : null}
              {space.goals.length === 0 ? (
                missionPlan ? null : (
                  <EmptyText>
                    아직 목실기 사명이나 진행 중인 목표가 없습니다.
                  </EmptyText>
                )
              ) : (
                <ul className="space-y-3">
                  {space.goals.map((goal) => {
                    const progress = goalProgress(goal);

                    return (
                      <li className="rounded-control border border-line-soft p-3" key={goal.id}>
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 font-medium text-ink-strong">{goal.title}</p>
                          <Badge tone={goal.status === "active" ? "success" : "warning"}>
                            {GOAL_STATUS_LABELS[goal.status]}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">
                          {progress !== null
                            ? `진행 ${goal.current_value ?? 0} / ${goal.target_value}${goal.unit ? ` ${goal.unit}` : ""} (${progress}%)`
                            : "측정값 없음"}
                          {goal.due_date ? ` · 마감 ${formatDate(goal.due_date)}` : ""}
                        </p>
                        {progress !== null ? (
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                            <div
                              className="h-full rounded-full bg-brand-600"
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              description="활성 목실기 계획과 최근 코치 검토 상태입니다."
              title="목실기"
            >
              {space.plans.length === 0 ? (
                <EmptyText>활성 목실기 계획이 없습니다.</EmptyText>
              ) : (
                <ul className="space-y-3">
                  {space.plans.map((plan) => (
                    <li className="rounded-control border border-line-soft p-3" key={plan.id}>
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          className="min-w-0 font-medium text-brand-600 underline"
                          href={links.plan(plan.id)}
                        >
                          {plan.title || "제목 없는 목실기"}
                        </Link>
                        <Badge tone={plan.latestReviewStatus ? "info" : "neutral"}>
                          {plan.latestReviewStatus
                            ? REVIEW_STATUS_LABELS[plan.latestReviewStatus]
                            : "검토 전"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-ink-muted">
                        {formatDate(plan.period_start)} ~ {formatDate(plan.period_end)}
                      </p>
                      {plan.main_goal ? (
                        <p className="mt-2 text-sm text-ink-base">{excerpt(plan.main_goal, 90)}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              description="제출된 주간 기록과 피드백 여부입니다."
              href={links.weeklyLogs}
              title="주간 기록"
            >
              {space.weeklyLogs.length === 0 ? (
                <EmptyText>제출된 주간 기록이 없습니다.</EmptyText>
              ) : (
                <ul className="divide-y divide-line-soft">
                  {space.weeklyLogs.map((log) => (
                    <li className="flex items-center justify-between gap-2 py-2" key={log.id}>
                      <Link
                        className="text-sm font-medium text-brand-600 underline"
                        href={links.weeklyLog(log.id)}
                      >
                        {formatShortDate(log.week_start)} ~ {formatShortDate(log.week_end)}
                      </Link>
                      <Badge tone={log.hasFeedback ? "success" : "warning"}>
                        {log.hasFeedback ? "피드백 완료" : "피드백 대기"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              description="코치가 남긴 최근 피드백과 격려입니다."
              href={links.feedback}
              title="피드백과 격려"
            >
              {space.feedback.length === 0 ? (
                <EmptyText>아직 남긴 피드백이 없습니다.</EmptyText>
              ) : (
                <ul className="space-y-3">
                  {space.feedback.map((item) => (
                    <li className="rounded-control border border-line-soft p-3" key={item.id}>
                      <p className="text-xs text-ink-faint">{formatDate(item.created_at)}</p>
                      <p className="mt-1 text-sm text-ink-base">{excerpt(item.feedback_text)}</p>
                      {item.encouragement ? (
                        <p className="mt-2 text-sm text-emerald-700">
                          격려: {excerpt(item.encouragement, 80)}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>

          <SectionCard
            description={`${relationship.coachee.name}님이 코치와 공유하기로 선택한 기록만 표시됩니다. 개인 기록은 보이지 않습니다.`}
            href={viewer === "coachee" ? links.records : undefined}
            title="공유된 성찰 기록"
          >
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <p className="text-sm font-semibold text-ink-base">일일 기록</p>
                {space.dailyRecords.length === 0 ? (
                  <EmptyText>공유된 일일 기록이 없습니다.</EmptyText>
                ) : (
                  <ul className="mt-2 divide-y divide-line-soft">
                    {space.dailyRecords.map((record) => (
                      <li className="flex justify-between gap-2 py-2 text-sm" key={record.id}>
                        <span>{formatDate(record.record_date)}</span>
                        <span className="text-ink-muted">
                          {RECORD_STATUS_LABELS[record.status] ?? record.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-ink-base">월간 성찰</p>
                {space.monthlyReflections.length === 0 ? (
                  <EmptyText>공유된 월간 성찰이 없습니다.</EmptyText>
                ) : (
                  <ul className="mt-2 divide-y divide-line-soft">
                    {space.monthlyReflections.map((reflection) => (
                      <li className="flex justify-between gap-2 py-2 text-sm" key={reflection.id}>
                        <span>
                          {reflection.year}년 {reflection.month}월
                        </span>
                        <span className="text-ink-muted">
                          {RECORD_STATUS_LABELS[reflection.status] ?? reflection.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </SectionCard>
        </>
      )}

      <p className="text-xs text-ink-faint">
        이 공간은 {counterpart.name}님과 함께 보는 읽기 전용 화면입니다. 기록 수정은 각 메뉴에서 할 수 있습니다.
      </p>
    </div>
  );
}
