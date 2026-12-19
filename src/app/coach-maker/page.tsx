import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import {
  getCoachMakerCoachStats,
  getCoachMakerMoksilgiDashboardSummary,
  type CoachMakerCoachStatsData,
  type CoachMakerMoksilgiDashboardAttentionRow,
  type CoachMakerMoksilgiDashboardSummaryData,
  type GetCoachMakerMoksilgiDashboardSummaryResult,
} from "@/lib/api/coach-maker/coach-stats";
import {
  getCoachMakerMoksilgiProgress,
  type CoachMakerMoksilgiProgressRow,
} from "@/lib/api/coach-maker/moksilgi-progress";
import { PageHeader } from "@/components/layout";
import { I18nText } from "@/lib/i18n/I18nProvider";
import { ActionMemoDrafts, ActionMemoTaskSummary } from "./ActionMemoDrafts";
import { DashboardTabs, type CoachMakerDashboardTabId } from "./DashboardTabs";

// DashboardTabs는 화면(client) 파일이라 서버에서 그 함수를 부를 수 없어 주소 해석을 여기 둔다.
const DASHBOARD_TAB_IDS: readonly CoachMakerDashboardTabId[] = ["coachees", "coaches", "moksilgi", "memos"];

function parseCoachMakerDashboardTab(value: string | undefined): CoachMakerDashboardTabId {
  return DASHBOARD_TAB_IDS.find((tab) => tab === value) ?? "coachees";
}


function formatPercent(value: number | null | undefined) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${numeric.toFixed(1)}%`;
}

function safeNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function displayValue(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "미입력";
}

function displayOptional(value: string | null | undefined, fallback = "미등록") {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function personName(row: CoachMakerMoksilgiDashboardAttentionRow) {
  return row.display_name ?? row.full_name ?? row.email ?? row.author_name ?? "알 수 없음";
}

function SummaryCard({
  accent = "default",
  description,
  title,
  value,
}: {
  accent?: "default" | "strong";
  description: ReactNode;
  title: ReactNode;
  value: number | string;
}) {
  return (
    <div
      className={`min-w-0 rounded-md border p-5 ${
        accent === "strong"
          ? "border-line-base bg-navy-900 text-white"
          : "border-line-base bg-surface-card"
      }`}
    >
      <p
        className={`text-sm font-medium ${
          accent === "strong" ? "text-ink-faint" : "text-ink-faint"
        }`}
      >
        {title}
      </p>
      <p
        className={`mt-2 break-words text-3xl font-semibold ${
          accent === "strong" ? "text-white" : "text-ink-strong"
        }`}
      >
        {value}
      </p>
      <p
        className={`mt-2 text-sm leading-6 ${
          accent === "strong" ? "text-ink-muted" : "text-ink-muted"
        }`}
      >
        {description}
      </p>
    </div>
  );
}

function ProfileMissing() {
  return (
    <section className="mt-8 rounded-card border border-line-base bg-surface-card p-4 sm:p-6">
      <p className="text-ink-base">
        <I18nText k="dashboard.noProfile" fallback="아직 프로필이 생성되지 않았습니다." />
      </p>
      <Link
        className="mt-4 inline-block text-sm font-medium text-brand-600 underline"
        href="/profile"
      >
        <I18nText k="dashboard.viewProfile" fallback="프로필 보기" />
      </Link>
    </section>
  );
}

type AttentionSummaryData = {
  attentionCount: number;
  attentionRows: Array<{
    rate: number;
    row: CoachMakerMoksilgiDashboardAttentionRow;
  }>;
  missingCount: number;
};

function progressMonthRates(row: CoachMakerMoksilgiProgressRow) {
  return [
    row.month_1_rate,
    row.month_2_rate,
    row.month_3_rate,
    row.month_4_rate,
    row.month_5_rate,
    row.month_6_rate,
    row.month_7_rate,
    row.month_8_rate,
    row.month_9_rate,
    row.month_10_rate,
    row.month_11_rate,
    row.month_12_rate,
  ];
}

/** 전체 목실기 현황 개요(buildProgressOverview)와 같은 기준: 기록 없음 = 미입력, 현재 월까지 50% 미만 = 관심 필요 */
function hasProgressInput(row: CoachMakerMoksilgiProgressRow) {
  return (
    progressMonthRates(row).some((rate) => safeNumber(rate) > 0) ||
    safeNumber(row.cumulative_rate) > 0
  );
}

function buildSummaryFromProgress(
  rows: CoachMakerMoksilgiProgressRow[],
  progress: { overview: { careCounts: { attention: number; missing: number }; totalRows: number }; upToCurrentRate: number; year: number },
): { attention: AttentionSummaryData; data: CoachMakerMoksilgiDashboardSummaryData } {
  const attentionItems = rows
    .filter((row) => hasProgressInput(row) && safeNumber(row.up_to_current_rate) < 50)
    .map((row) => ({
      rate: safeNumber(row.up_to_current_rate),
      row: {
        author_name: row.author_name,
        display_name: row.display_name,
        email: row.email,
        full_name: row.full_name,
        plan_id: row.plan_id,
        profile_id: row.profile_id,
        region_name: row.region_name,
        team_name: row.team_name,
      } satisfies CoachMakerMoksilgiDashboardAttentionRow,
    }))
    .sort((left, right) => left.rate - right.rate)
    .slice(0, 5);
  const attention: AttentionSummaryData = {
    attentionCount: progress.overview.careCounts.attention,
    attentionRows: attentionItems,
    missingCount: progress.overview.careCounts.missing,
  };

  return {
    attention,
    data: {
      ...attention,
      totalCount: progress.overview.totalRows,
      upToCurrentRate: progress.upToCurrentRate,
      year: progress.year,
    },
  };
}

/** 전체 규모(코치·코치이·이번 주 제출)를 한 줄로 보여 준다. 처리할 일은 TodaySection에서 따로 보여 준다. */
function OverviewStrip({
  coachStats,
  year,
}: {
  coachStats: CoachMakerCoachStatsData;
  year: number;
}) {
  const items: Array<{ label: ReactNode; value: string }> = [
    {
      label: <I18nText k="coachMaker.totalCoaches" fallback="전체 코치 수" />,
      value: `${coachStats.summary.coachCount}명`,
    },
    {
      label: <I18nText k="coachMaker.totalCoachees" fallback="전체 담당 코치이 수" />,
      value: `${coachStats.summary.assignedCoacheeCount}명`,
    },
    {
      label: <I18nText k="coachMaker.weeklySubmitted" fallback="이번 주 제출" />,
      value: `${coachStats.summary.weeklySubmittedThisWeekCount}명`,
    },
  ];

  return (
    <section
      aria-label="전체 현황"
      className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-card border border-line-base bg-surface-card px-4 py-3 sm:px-6"
    >
      {items.map((item, index) => (
        <div className="flex items-baseline gap-2" key={index}>
          <span className="text-sm text-ink-muted">{item.label}</span>
          <span className="text-lg font-semibold text-ink-strong">{item.value}</span>
        </div>
      ))}
      <p className="text-xs text-ink-faint sm:ml-auto">
        이번 주 {coachStats.weekRange.start} ~ {coachStats.weekRange.end} · 목실기 {year}년 기준
      </p>
    </section>
  );
}

/** 처리할 일: 숫자와 버튼을 한 칸에 둔다. 0이면 회색, 1 이상이면 주황색으로 강조한다. */
function TodaySection({
  attention,
  coachStats,
}: {
  attention: AttentionSummaryData;
  coachStats: CoachMakerCoachStatsData;
}) {
  const cards = [
    {
      action: "미제출 확인",
      count: coachStats.summary.weeklyMissingThisWeekCount,
      description: "이번 주 주간 기록을 아직 내지 않은 인원입니다.",
      href: "/coach/weekly-logs",
      title: "이번 주 미제출",
      unit: "명",
    },
    {
      action: "피드백 확인",
      count: coachStats.summary.feedbackPendingCount,
      description: "코치의 피드백을 기다리는 기록입니다.",
      href: "/coach/weekly-logs",
      title: "피드백 대기",
      unit: "개",
    },
    {
      action: "대상자 보기",
      count: attention.attentionCount,
      description: "현재 월까지 목실기 성취율이 50% 미만입니다.",
      href: "#quick-check",
      title: "관심 필요 대상자",
      unit: "명",
    },
  ];

  return (
    <section className="mt-6 rounded-card border border-line-base bg-surface-card p-4 sm:p-6">
      <div>
        <p className="text-sm font-medium text-ink-faint">오늘/이번 주 처리 필요</p>
        <h2 className="mt-1 text-xl font-semibold text-ink-strong">오늘 할 일</h2>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const needsAction = card.count > 0;
          return (
            <article
              className={`flex min-w-0 flex-col rounded-card border p-4 ${
                needsAction
                  ? "border-amber-200 bg-amber-50"
                  : "border-line-base bg-surface-app"
              }`}
              key={card.title}
            >
              <p
                className={`text-sm font-medium ${
                  needsAction ? "text-amber-800" : "text-ink-faint"
                }`}
              >
                {card.title}
              </p>
              <p
                className={`mt-2 text-3xl font-semibold ${
                  needsAction ? "text-amber-900" : "text-ink-faint"
                }`}
              >
                {card.count}
                {card.unit}
              </p>
              <p className="mt-2 flex-1 text-sm leading-6 text-ink-muted">
                {needsAction ? card.description : "지금 처리할 항목이 없습니다."}
              </p>
              <Link
                className={`mt-4 inline-flex min-h-10 w-full justify-center rounded-md border px-3 py-2 text-sm font-semibold sm:w-auto ${
                  needsAction
                    ? "border-amber-300 bg-surface-card text-amber-900 hover:bg-amber-100"
                    : "border-line-base bg-surface-card text-ink-muted hover:bg-surface-sunken"
                }`}
                href={card.href}
              >
                {card.action}
              </Link>
            </article>
          );
        })}
        <ActionMemoTaskSummary />
      </div>
    </section>
  );
}

function QuickCheckSection({
  attention,
  year,
}: {
  attention: AttentionSummaryData;
  year: number;
}) {
  return (
    <section
      className="mt-8 rounded-card border border-line-base bg-surface-card p-4 sm:p-6"
      id="quick-check"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-ink-faint">
            <I18nText k="moksilgi.quickCheck" fallback="빠른 점검" />
          </p>
          <h2 className="mt-1 text-xl font-semibold text-ink-strong">
            <I18nText k="moksilgi.attentionUsers" fallback="관심 필요 대상자" />
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            성취율이 낮은 대상자 중 낮은 순서로 최대 5명만 표시합니다.
          </p>
        </div>
        <Link
          className="inline-flex w-full justify-center rounded-md border border-line-base bg-surface-card px-4 py-2 text-sm font-semibold text-ink-base hover:bg-surface-sunken sm:w-auto"
          href={`/coach-maker/moksilgi-progress?year=${year}`}
        >
          <I18nText k="moksilgi.viewOverallProgress" fallback="전체 목실기 현황 보기" />
        </Link>
      </div>

      {attention.attentionRows.length === 0 ? (
        <p className="mt-5 rounded-md border border-line-base bg-surface-app px-4 py-5 text-center text-sm text-ink-faint">
          <I18nText k="moksilgi.noAttentionUsers" fallback="관심 필요 대상자가 없습니다." />
        </p>
      ) : (
        <>
          <p className="mt-5 text-sm text-ink-faint md:hidden">
            표는 가로로 스크롤해 전체 내용을 확인하세요.
          </p>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line-soft text-ink-muted">
                <th className="px-3 py-2 font-semibold">
                  <I18nText k="members.name" fallback="이름" />
                </th>
                <th className="px-3 py-2 font-semibold">소속</th>
                <th className="px-3 py-2 font-semibold">
                  <I18nText k="moksilgi.currentAverage" fallback="현재 월까지 성취율" />
                </th>
                <th className="px-3 py-2 font-semibold">조치</th>
              </tr>
            </thead>
            <tbody>
              {attention.attentionRows.map((item) => (
                <tr className="border-b border-line-soft" key={item.row.plan_id}>
                  <td className="px-3 py-3 font-medium text-ink-strong">
                    {personName(item.row)}
                  </td>
                  <td className="px-3 py-3 text-ink-base">
                    <p>국가/소속: {displayValue(item.row.region_name)}</p>
                    <p className="mt-1 text-xs text-ink-faint">
                      공동체/팀: {displayValue(item.row.team_name)}
                    </p>
                  </td>
                  <td className="px-3 py-3 font-semibold text-amber-700">
                    {formatPercent(item.rate)}
                  </td>
                  <td className="px-3 py-3">
                    <Link
                      className="inline-flex rounded-control border border-line-base px-3 py-1.5 text-sm font-medium text-ink-base hover:bg-surface-sunken"
                      href={`/coach-maker/moksilgi-progress?year=${year}&memberId=${encodeURIComponent(item.row.profile_id)}`}
                    >
                      <I18nText k="moksilgi.viewProgress" fallback="현황 보기" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function MemberRecordsSection({
  errorMessage,
  rows,
  year,
}: {
  errorMessage: string | null;
  rows: CoachMakerMoksilgiProgressRow[];
  year: number;
}) {
  return (
    <section
      className="mt-8 rounded-card border border-line-base bg-surface-card p-4 sm:p-6"
      id="member-records"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-ink-faint">{year}년 목실기</p>
          <h2 className="mt-1 text-xl font-semibold text-ink-strong">
            코치이 목실기 바로 보기
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            확인할 수 있는 코치이 {rows.length}명입니다. 기록 보기를 누르면 해당 코치이의 목실기 기록으로 바로 이동합니다.
          </p>
        </div>
        <Link
          className="inline-flex w-full justify-center rounded-md border border-line-base bg-surface-card px-4 py-2 text-sm font-semibold text-ink-base hover:bg-surface-sunken sm:w-auto"
          href={`/coach-maker/moksilgi-progress?year=${year}`}
        >
          <I18nText k="moksilgi.viewOverallProgress" fallback="전체 목실기 현황 보기" />
        </Link>
      </div>

      {errorMessage ? (
        <p className="mt-5 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {errorMessage}
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-5 rounded-md border border-line-base bg-surface-app px-4 py-5 text-center text-sm text-ink-faint">
          확인할 수 있는 코치이 목실기가 없습니다.
        </p>
      ) : (
        <ul className="mt-5 grid max-h-[28rem] gap-3 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
          {[...rows]
            .sort((left, right) => personName(left).localeCompare(personName(right), "ko"))
            .map((row) => (
            <li
              className="flex items-center justify-between gap-3 rounded-control border border-line-soft bg-surface-app px-3 py-3"
              key={row.plan_id}
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink-strong">{personName(row)}</p>
                {row.email ? (
                  <p className="truncate text-xs text-ink-faint">{row.email}</p>
                ) : null}
                <p className="mt-1 truncate text-xs text-ink-muted">
                  {[row.organization_name, row.church_name]
                    .map((value) => value?.trim())
                    .filter(Boolean)
                    .join(" / ") || "-"}{" "}
                  · {displayOptional(row.region_name, "-")}
                </p>
              </div>
              <Link
                aria-label={`${personName(row)} 목실기 기록 보기`}
                className="inline-flex shrink-0 rounded-control border border-line-base bg-surface-card px-3 py-1.5 text-sm font-medium text-ink-base hover:bg-surface-sunken"
                href={`/coach-maker/moksilgi-progress/${encodeURIComponent(row.plan_id)}?year=${year}`}
              >
                기록 보기
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CoachStatsSection({
  data,
}: {
  data: CoachMakerCoachStatsData;
}) {
  return (
    <section className="mt-8 rounded-card border border-line-base bg-surface-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-5">
        <div>
          <p className="text-sm font-medium text-ink-faint">
            <I18nText k="coachMaker.coachStatusHeading" fallback="코치별 현황" /> ·{" "}
            {data.weekRange.start} ~ {data.weekRange.end}
          </p>
          <h2 className="mt-1 text-xl font-semibold text-ink-strong">
            코칭 진행 요약
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            {data.scopeLabel}{" "}
            <I18nText
              k="coachMaker.coachStatusHelp"
              fallback="기준으로 active 코칭 관계와 제출/공유 현황을 집계합니다. 개인 기록 본문은 표시하지 않습니다."
            />
          </p>
        </div>
        <Link
          className="inline-flex w-full justify-center rounded-md border border-line-base bg-surface-card px-4 py-2 text-sm font-semibold text-ink-base hover:bg-surface-sunken sm:w-auto"
          href="/coach/relationships"
        >
          <I18nText k="coachMaker.viewRelationships" fallback="코칭 관계 보기" />
        </Link>
      </div>

      {data.coaches.length === 0 ? (
        <p className="mt-6 rounded-md border border-line-base bg-surface-app px-4 py-6 text-center text-sm text-ink-faint">
          <I18nText
            k="coachMaker.noCoachStats"
            fallback="관리 범위 안에 등록된 코치가 없거나 아직 배정된 코치-코치이 관계가 없습니다."
          />
        </p>
      ) : (
        <>
          <p className="mt-6 text-sm text-ink-faint md:hidden">
            표는 가로로 스크롤해 전체 내용을 확인하세요.
          </p>
          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line-soft text-ink-muted">
                <th className="px-3 py-2 font-semibold"><I18nText k="roles.coach" fallback="코치" /></th>
                <th className="px-3 py-2 font-semibold"><I18nText k="coachMaker.assignedCoachees" fallback="담당 코치이" /></th>
                <th className="px-3 py-2 font-semibold">이번 주 진행</th>
                <th className="px-3 py-2 font-semibold">확인 필요</th>
                <th className="px-3 py-2 font-semibold">조치</th>
              </tr>
            </thead>
            <tbody>
              {data.coaches.map((coach) => (
                <tr className="border-b border-line-soft" key={coach.coachId}>
                  <td className="px-3 py-3">
                    <p className="font-medium text-ink-strong">{coach.coachName}</p>
                    <p className="mt-1 text-xs text-ink-faint">
                      {displayOptional(coach.coachEmail, "이메일 미등록")}
                    </p>
                  </td>
                  <td className="px-3 py-3 font-semibold text-ink-strong">
                    {coach.assignedCoacheeCount}명
                  </td>
                  <td className="px-3 py-3 text-ink-base">
                    제출 {coach.weeklySubmittedThisWeekCount}명 / 담당{" "}
                    {coach.assignedCoacheeCount}명
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-2">
                      <span
                        className={
                          coach.weeklyMissingThisWeekCount > 0
                            ? "inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700"
                            : "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700"
                        }
                      >
                        미제출 {coach.weeklyMissingThisWeekCount}명
                      </span>
                      <span
                        className={
                          coach.feedbackPendingCount > 0
                            ? "inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700"
                            : "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700"
                        }
                      >
                        피드백 대기 {coach.feedbackPendingCount}개
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <details className="min-w-36">
                      <summary className="cursor-pointer text-sm font-medium text-brand-600 underline">
                        상세 통계
                      </summary>
                      <dl className="mt-2 grid gap-1 text-xs text-ink-muted">
                        <div>공유 하루 기록 {coach.sharedDailyRecordCount}개</div>
                        <div>공유 월간 회고 {coach.sharedMonthlyReflectionCount}개</div>
                        <div>피드백 작성 {coach.feedbackCount}개</div>
                      </dl>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function MoksilgiSummarySection({
  attention,
  data,
}: {
  attention: AttentionSummaryData;
  data: CoachMakerMoksilgiDashboardSummaryData;
}) {
  return (
    <section className="mt-8 rounded-card border border-line-base bg-surface-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line-soft pb-5">
        <div>
          <p className="text-sm font-medium text-ink-faint">
            {data.year} <I18nText k="moksilgi.yearSummary" fallback="년 목실기 요약" />
          </p>
          <h2 className="mt-1 text-xl font-semibold text-ink-strong">
            목실기 성취 요약
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            전체 {data.totalCount}명 중 현재 월까지 평균 성취율은{" "}
            <span className="font-semibold text-ink-strong">
              {formatPercent(data.upToCurrentRate)}
            </span>
            입니다.
          </p>
        </div>
        <Link
          className="inline-flex w-full justify-center rounded-control bg-navy-900 px-5 py-3 text-sm font-semibold text-white hover:bg-navy-800 sm:w-auto"
          href={`/coach-maker/moksilgi-progress?year=${data.year}`}
        >
          <I18nText k="moksilgi.viewOverallProgress" fallback="전체 목실기 현황 보기" />
        </Link>
      </div>

      {data.totalCount === 0 ? (
        <p className="mt-6 rounded-md border border-line-base bg-surface-app px-4 py-6 text-center text-ink-faint">
          <I18nText
            k="moksilgi.noProgressSummary"
            fallback="아직 목실기 현황 데이터가 없습니다. 코치이가 목실기와 월별 기록을 저장하면 이곳에 요약이 표시됩니다."
          />
        </p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <SummaryCard
            description={<I18nText k="moksilgi.totalTargetsDescription" fallback="현재 확인 가능한 대상자입니다." />}
            title={<I18nText k="moksilgi.totalTargets" fallback="전체 대상자 수" />}
            value={data.totalCount}
          />
          <SummaryCard
            description={<I18nText k="moksilgi.currentAverageDescription" fallback="현재 월까지 평균입니다." />}
            title={<I18nText k="moksilgi.currentAverage" fallback="현재 월까지 평균 성취율" />}
            value={formatPercent(data.upToCurrentRate)}
            accent="strong"
          />
          {/* 관심 필요 대상자 수는 '오늘 할 일'에서 보여 주므로 여기서는 빼고 미입력만 둔다. */}
          <SummaryCard
            description={<I18nText k="moksilgi.missingTargetsDescription" fallback="기록 확인이 필요합니다." />}
            title={<I18nText k="moksilgi.missingTargets" fallback="미입력 대상자 수" />}
            value={attention.missingCount}
          />
        </div>
      )}
    </section>
  );
}

/** 머리글 아래 바로가기 버튼 줄. 계보도는 최고관리자에게만 보여 준다. */
function QuickLinksBar({
  canAccessAdminGenealogy,
  year,
}: {
  canAccessAdminGenealogy: boolean;
  year: number;
}) {
  const links: Array<{ href: string; title: string }> = [
    { href: "/coach", title: "나의 코칭 관리" },
    { href: `/coach-maker/moksilgi-progress?year=${year}`, title: "전체 목실기 성취 현황" },
    ...(canAccessAdminGenealogy
      ? [{ href: "/admin/coaching-genealogy", title: "세대별 계층 계보도" }]
      : []),
    { href: "#action-memos", title: "관리 액션 메모" },
  ];

  return (
    <nav aria-label="바로가기" className="mt-6 flex flex-wrap gap-2">
      {links.map((link) => (
        <Link
          className="inline-flex min-h-10 items-center rounded-full border border-line-base bg-surface-card px-4 py-2 text-sm font-medium text-ink-base hover:bg-surface-sunken"
          href={link.href}
          key={link.title}
        >
          {link.title}
        </Link>
      ))}
    </nav>
  );
}

export default async function CoachMakerPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialTab = parseCoachMakerDashboardTab(
    Array.isArray(params.tab) ? params.tab[0] : params.tab,
  );
  const currentYear = new Date().getFullYear();
  const [coachStatsResult, progressResult] = await Promise.all([
    getCoachMakerCoachStats(),
    // 코치이 목실기 바로 보기: 전체 목실기 현황 목록과 같은 조회·범위를 쓴다.
    getCoachMakerMoksilgiProgress({ year: currentYear }),
  ]);

  // 예전 목실기 요약 조회는 범위가 넓으면 기획안 전체를 읽으므로 꼭 필요할 때만 부른다.
  // - 진행현황 조회가 실패했을 때(요약 숫자 대체 값)
  // - 코치 통계가 로그인·프로필·역할 확인 단계에서 막혔을 때(요약 조회와 같은 확인이라 같은 안내를 보여 준다)
  const coachStatsGateFailed =
    coachStatsResult.error !== null && coachStatsResult.error.code !== "COACH_STATS_FETCH_FAILED";
  const moksilgiSummaryResult: GetCoachMakerMoksilgiDashboardSummaryResult | null =
    !progressResult.data || coachStatsGateFailed
      ? await getCoachMakerMoksilgiDashboardSummary(currentYear)
      : null;
  const summaryError = moksilgiSummaryResult?.error ?? null;

  if (summaryError?.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=/coach-maker");
  }

  if (coachStatsResult.error?.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=/coach-maker");
  }

  // 요약 숫자는 전체 목실기 현황과 같은 조회·범위·계산(엑셀 방식, 기획안 기간 환산, 보관 기획안 제외)을 쓴다.
  // 진행현황 조회가 실패했을 때만 예전 요약 값을 보여 준다.
  const progressSummary = progressResult.data
    ? buildSummaryFromProgress(progressResult.data.printRows, progressResult.data)
    : null;
  const attention = progressSummary
    ? progressSummary.attention
    : moksilgiSummaryResult?.data
      ? {
          attentionCount: moksilgiSummaryResult.data.attentionCount,
          attentionRows: moksilgiSummaryResult.data.attentionRows,
          missingCount: moksilgiSummaryResult.data.missingCount,
        }
      : { attentionCount: 0, attentionRows: [], missingCount: 0 };
  const summaryData = progressSummary?.data ?? moksilgiSummaryResult?.data ?? null;
  const dashboardYear = summaryData?.year ?? currentYear;
  const canAccessAdminGenealogy =
    coachStatsResult.data?.roles.some((role) => role.role === "super_admin") ?? false;

  return (
    <>
      <PageHeader
        title={<I18nText k="coachMaker.title" fallback="코치메이커 대시보드" />}
        description={
          <I18nText
            k="coachMaker.subtitle"
            fallback="담당 범위의 목실기 성취 현황과 코칭 진행 상태를 확인합니다."
          />
        }
        actions={
          <div className="w-full sm:w-auto">
            <Link
              className="inline-flex min-h-10 w-full justify-center rounded-md border border-line-base bg-surface-card px-4 py-2 text-sm font-semibold text-ink-base hover:bg-surface-sunken sm:w-auto"
              href={`/coach-maker/report?year=${currentYear}`}
            >
              <I18nText k="common.print" fallback="인쇄용 보고서 보기" />
            </Link>
            <p className="mt-1 text-xs text-ink-faint">
              현재 연도 기준 인쇄용 보고서로 이동합니다.
            </p>
          </div>
        }
      />

        {summaryError?.code === "PROFILE_NOT_FOUND" ? (
          <ProfileMissing />
        ) : summaryError?.code === "ACCESS_DENIED" ? (
          <section className="mt-8 rounded-control border border-red-200 bg-red-50 p-4 text-red-800">
            <I18nText k="moksilgi.accessDenied" fallback="코치메이커 권한이 없습니다." />
          </section>
        ) : summaryError || !summaryData ? (
          <section className="mt-8 rounded-control border border-red-200 bg-red-50 p-4 text-red-800">
            <I18nText
              k="moksilgi.loadFailed"
              fallback="목실기 요약 정보를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요."
            />
          </section>
        ) : (
          <>
            <QuickLinksBar
              canAccessAdminGenealogy={canAccessAdminGenealogy}
              year={dashboardYear}
            />

            {coachStatsResult.data ? (
              <>
                <OverviewStrip coachStats={coachStatsResult.data} year={dashboardYear} />
                <TodaySection
                  attention={attention}
                  coachStats={coachStatsResult.data}
                />
              </>
            ) : coachStatsResult.error ? (
              <section className="mt-8 rounded-control border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                {coachStatsResult.error.message}
              </section>
            ) : null}

            <DashboardTabs
              initialTab={initialTab}
              tabs={[
                {
                  anchorIds: ["quick-check", "member-records"],
                  content: (
                    <>
                      <QuickCheckSection
                        attention={attention}
                        year={dashboardYear}
                      />
                      <MemberRecordsSection
                        errorMessage={
                          progressResult.error
                            ? "코치이 목록을 불러오지 못했습니다. 전체 목실기 현황 보기에서 확인해 주세요."
                            : null
                        }
                        rows={progressResult.data?.printRows ?? []}
                        year={dashboardYear}
                      />
                    </>
                  ),
                  count: progressResult.data?.printRows.length,
                  id: "coachees",
                  label: "코치이",
                },
                {
                  content: coachStatsResult.data ? (
                    <CoachStatsSection data={coachStatsResult.data} />
                  ) : (
                    <p className="mt-8 rounded-md border border-line-base bg-surface-card px-4 py-6 text-center text-sm text-ink-faint">
                      코치별 현황을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.
                    </p>
                  ),
                  count: coachStatsResult.data?.coaches.length,
                  id: "coaches",
                  label: "코치",
                },
                {
                  content: (
                    <MoksilgiSummarySection
                      attention={attention}
                      data={summaryData}
                    />
                  ),
                  id: "moksilgi",
                  label: "목실기 성취",
                },
                {
                  anchorIds: ["action-memos"],
                  content: (
                    <ActionMemoDrafts
                      attentionTargets={attention.attentionRows.map((item) => ({
                        region: item.row.region_name,
                        targetName: personName(item.row),
                        targetUserId: item.row.profile_id,
                        teamName: item.row.team_name,
                      }))}
                    />
                  ),
                  id: "memos",
                  label: "관리 메모",
                },
              ]}
            />
          </>
        )}
    </>
  );
}
