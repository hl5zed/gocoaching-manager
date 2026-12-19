import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { requireCoacheePageProfile } from "@/lib/api/my-coaching/coachee-page-auth";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import {
  MoksilgiMonthlyAreaSaveButton,
  MoksilgiMonthlyRecordForm,
} from "@/components/coachee/MoksilgiMonthlyRecordForm";
import { MoksilgiMonthlyPrintRecords } from "@/components/coachee/MoksilgiMonthlyPrintRecords";
import { MoksilgiAreaCard } from "@/components/coachee/MoksilgiAreaCard";
import { MoksilgiAppBar } from "@/components/coachee/MoksilgiSection";
import { CoacheePrintStyles } from "@/components/print/CoacheePrintStyles";
import { MoksilgiMonthlyPrintStyles } from "@/components/print/MoksilgiMonthlyPrintStyles";
import { PrintPageButton } from "@/components/print/PrintPageButton";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { I18nText } from "@/lib/i18n/I18nProvider";
import {
  getMyMoksilgiMonthly,
  isMoksilgiAnnualTargetLocked,
  saveMyMoksilgiMonthlyAreaRecords,
  type MoksilgiMonthlyArea,
  type MoksilgiMonthlySummary,
} from "@/lib/api/my-coaching/moksilgi-monthly";
import { isCustomMoksilgiArea } from "@/lib/api/my-coaching/moksilgi";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getCurrentMonthInTimezone,
  getCurrentYearInTimezone,
  resolveTimezoneFallback,
} from "@/lib/timezone";
import type { MoksilgiAreaKey } from "@/types/database";


const INPUT_CLASS =
  "mt-1.5 w-full rounded-control border border-line-base bg-surface-card px-3 py-2 text-ink-base outline-none focus:border-brand-600";
const LABEL_CLASS = "text-sm font-medium text-ink-muted";

const AREA_TRANSLATION_KEY_BY_AREA_KEY: Record<
  MoksilgiAreaKey,
  { subtitle: string; title: string }
> = {
  intellectual: {
    subtitle: "myCoaching.moksilgi.goal.intellectual.subtitle",
    title: "myCoaching.moksilgi.goal.intellectual.title",
  },
  other: {
    subtitle: "myCoaching.moksilgi.goal.other.subtitle",
    title: "myCoaching.moksilgi.goal.other.title",
  },
  physical: {
    subtitle: "myCoaching.moksilgi.goal.physical.subtitle",
    title: "myCoaching.moksilgi.goal.physical.title",
  },
  social: {
    subtitle: "myCoaching.moksilgi.goal.social.subtitle",
    title: "myCoaching.moksilgi.goal.social.title",
  },
  spiritual: {
    subtitle: "myCoaching.moksilgi.goal.spiritual.subtitle",
    title: "myCoaching.moksilgi.goal.spiritual.title",
  },
};

const AREA_DOT_CLASS: Record<MoksilgiAreaKey, string> = {
  intellectual: "bg-sky-500",
  other: "bg-ink-faint",
  physical: "bg-brand-600",
  social: "bg-amber-500",
  spiritual: "bg-violet-500",
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function hasExplicitYearMonth(params: Record<string, string | string[] | undefined>) {
  return firstParam(params.year) !== undefined && firstParam(params.month) !== undefined;
}

function parseExplicitYearMonth(params: Record<string, string | string[] | undefined>) {
  const year = Number(firstParam(params.year));
  const month = Number(firstParam(params.month));
  const defaultYear = new Date().getFullYear();
  const defaultMonth = new Date().getMonth() + 1;

  return {
    year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : defaultYear,
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : defaultMonth,
  };
}

function parseYearMonth(
  params: Record<string, string | string[] | undefined>,
  timezone: string,
) {
  const defaultYear = getCurrentYearInTimezone(timezone);
  const defaultMonth = getCurrentMonthInTimezone(timezone);
  const year = Number(firstParam(params.year) ?? defaultYear);
  const month = Number(firstParam(params.month) ?? defaultMonth);
  return {
    year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : defaultYear,
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : defaultMonth,
  };
}

function formatPercent(value: number | null | undefined) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${numeric.toFixed(1)}%`;
}

function rateTone(value: number | null | undefined): "success" | "info" | "warning" {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  if (numeric >= 80) return "success";
  if (numeric >= 50) return "info";
  return "warning";
}

function MonthLabel({ month }: { month: number }) {
  return (
    <>
      <I18nText k="myCoaching.moksilgi.monthly.monthOptionPrefix" fallback="" />
      {month}
      <I18nText k="myCoaching.moksilgi.monthly.monthOptionSuffix" fallback="월" />
    </>
  );
}

// MoksilgiMonthlyRecordForm(embedded)의 입력 이름 규칙과 같아야 한다.
function monthlyGoalFieldPrefix(detailGoalId: string) {
  return `g_${detailGoalId}__`;
}

function monthlyAreaAnchorId(areaId: string) {
  return `moksilgi-monthly-area-${areaId}`;
}

// 한 영역의 세부 목표 기록을 한 번에 저장한다.
// 소유권 확인·기록 저장·년 목표량·월별 요약을 한 트랜잭션으로 처리하므로
// 일부만 저장되는 일이 없다(saveMyMoksilgiMonthlyAreaRecords).
async function saveMonthlyAreaRecordsAction(formData: FormData) {
  "use server";

  const year = String(formData.get("year") ?? "");
  const month = String(formData.get("month") ?? "");
  const areaIdValue = formData.get("area_id");
  const areaId = typeof areaIdValue === "string" ? areaIdValue.trim() : "";
  const goalIds = [
    ...new Set(
      formData
        .getAll("goal_ids")
        .filter((value): value is string => typeof value === "string" && value.length > 0),
    ),
  ];

  const goals = goalIds.map((goalId) => {
    const prefix = monthlyGoalFieldPrefix(goalId);
    const goalFormData = new FormData();
    for (const [key, value] of formData.entries()) {
      if (key.startsWith(prefix)) {
        goalFormData.append(key.slice(prefix.length), value);
      }
    }
    return { detailGoalId: goalId, formData: goalFormData };
  });

  const result =
    goalIds.length > 0
      ? await saveMyMoksilgiMonthlyAreaRecords({
          year: Number(year),
          month: Number(month),
          areaId,
          goals,
        })
      : null;
  const failed = !result || !result.ok;

  const base = `/my-coaching/moksilgi/monthly?year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`;
  const areaQuery = areaId
    ? `&area=${encodeURIComponent(areaId)}#${encodeURIComponent(monthlyAreaAnchorId(areaId))}`
    : "";

  if (failed) {
    const errorKey = result?.ok === false && result.error.code === "ANNUAL_TARGET_LOCKED"
      ? "annual_locked"
      : "save";
    redirect(`${base}&error=${errorKey}${areaQuery}`);
  }

  redirect(`${base}&saved=1${areaQuery}`);
}

function MonthSelector({ year, month }: { year: number; month: number }) {
  return (
    <form className="print-hidden mt-4 flex flex-wrap items-end gap-2" method="get">
      <label className="block">
        <span className={LABEL_CLASS}>
          <I18nText k="myCoaching.moksilgi.monthly.year" fallback="연도" />
        </span>
        <input
          className={`${INPUT_CLASS} w-28`}
          defaultValue={year}
          max={2100}
          min={2000}
          name="year"
          type="number"
        />
      </label>
      <label className="block">
        <span className={LABEL_CLASS}>
          <I18nText k="myCoaching.moksilgi.monthly.month" fallback="월" />
        </span>
        <select className={`${INPUT_CLASS} w-28`} defaultValue={month} name="month">
          {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => (
            <option key={value} value={value}>
              <MonthLabel month={value} />
            </option>
          ))}
        </select>
      </label>
      <Button icon="search" type="submit" variant="primary">
        <I18nText k="myCoaching.moksilgi.monthly.search" fallback="조회" />
      </Button>
    </form>
  );
}

const AREA_RATE_KEY: Record<
  MoksilgiAreaKey,
  | "spiritual_rate"
  | "intellectual_rate"
  | "physical_rate"
  | "social_rate"
  | "other_rate"
> = {
  spiritual: "spiritual_rate",
  intellectual: "intellectual_rate",
  physical: "physical_rate",
  social: "social_rate",
  other: "other_rate",
};

function summaryValue(
  summary: MoksilgiMonthlySummary | undefined | null,
  key:
    | "spiritual_rate"
    | "intellectual_rate"
    | "physical_rate"
    | "social_rate"
    | "other_rate"
    | "total_rate"
    | "average_rate",
) {
  const value = summary?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function areaRateFromSummary(
  areaKey: MoksilgiAreaKey,
  summary: MoksilgiMonthlySummary | null,
) {
  if (!summary) {
    return 0;
  }

  return summaryValue(summary, AREA_RATE_KEY[areaKey]);
}

function average(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function Summary({
  areas = [],
  summaries,
  selectedMonth,
}: {
  areas?: MoksilgiMonthlyArea[];
  summaries: MoksilgiMonthlySummary[];
  selectedMonth: number;
}) {
  const summaryByMonth = new Map(summaries.map((summary) => [summary.month, summary]));
  const months = Array.from({ length: 12 }, (_, index) => index + 1);
  // 연간 기준(B안): 누적 = 월별 값의 합(각 월이 연간 목표 대비 기여도이므로).
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const cumulative = {
    spiritual_rate: sum(months.map((month) => summaryValue(summaryByMonth.get(month), "spiritual_rate"))),
    intellectual_rate: sum(months.map((month) => summaryValue(summaryByMonth.get(month), "intellectual_rate"))),
    physical_rate: sum(months.map((month) => summaryValue(summaryByMonth.get(month), "physical_rate"))),
    social_rate: sum(months.map((month) => summaryValue(summaryByMonth.get(month), "social_rate"))),
    other_rate: sum(months.map((month) => summaryValue(summaryByMonth.get(month), "other_rate"))),
    total_rate: sum(months.map((month) => summaryValue(summaryByMonth.get(month), "total_rate"))),
  };
  // 엑셀 방식: 누적 평균 = 월별 평균의 합(= 연간 총 달성률)
  const cumulativeAverageRate = sum(
    months.map((month) => summaryValue(summaryByMonth.get(month), "average_rate")),
  );

  const headerCols: Array<{ key: MoksilgiAreaKey; labelKey: string; fallback: string }> = [
    { key: "spiritual", labelKey: "myCoaching.moksilgi.goal.spiritual.title", fallback: "목표 1: 영적 성장" },
    { key: "intellectual", labelKey: "myCoaching.moksilgi.goal.intellectual.title", fallback: "목표 2: 지적 성장" },
    { key: "physical", labelKey: "myCoaching.moksilgi.goal.physical.title", fallback: "목표 3: 육체적 성장" },
    { key: "social", labelKey: "myCoaching.moksilgi.goal.social.title", fallback: "목표 4: 사회적 성장" },
  ];
  // "사용 안 함"으로 숨긴 영역은 표에서 뺀다(숨긴 영역은 areas에 들어오지 않는다).
  const visibleCols =
    areas.length > 0
      ? headerCols.filter((col) => areas.some((area) => area.area_key === col.key))
      : headerCols;
  // 사용자가 영역 이름을 직접 정했으면 표 머리글에도 그 이름을 보인다.
  const customAreaTitle = (key: MoksilgiAreaKey) => {
    const area = areas.find((item) => item.area_key === key);
    return area && isCustomMoksilgiArea(area) ? `목표 ${area.sort_order}: ${area.area_title}` : null;
  };

  return (
    <Card className="border-line-base bg-surface-card">
      <CardContent className="p-4">
        <h2 className="text-base font-semibold text-ink-strong">
          <I18nText k="myCoaching.moksilgi.monthly.summaryTitle" fallback="월별 요약" />
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-[680px] w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line-base text-center text-ink-muted">
                <th className="px-3 py-2 font-medium">
                  <I18nText k="myCoaching.moksilgi.monthly.month" fallback="월" />
                </th>
                {visibleCols.map((col) => (
                  <th className="px-3 py-2 font-medium" key={col.key}>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden
                        className={`h-2 w-2 shrink-0 rounded-full ${AREA_DOT_CLASS[col.key]}`}
                      />
                      {customAreaTitle(col.key) ?? (
                        <I18nText k={col.labelKey} fallback={col.fallback} />
                      )}
                    </span>
                  </th>
                ))}
                <th className="px-3 py-2 font-medium">
                  <I18nText k="myCoaching.moksilgi.monthly.total" fallback="종합" />
                </th>
                <th className="px-3 py-2 font-medium">
                  <I18nText k="coach.moksilgi.average" fallback="평균" />
                </th>
              </tr>
            </thead>
            <tbody>
              {months.map((month) => {
                const summary = summaryByMonth.get(month);
                const isSelected = month === selectedMonth;

                return (
                  <tr
                    className={
                      isSelected
                        ? "border-b border-line-soft bg-brand-50 font-medium text-ink-strong"
                        : "border-b border-line-soft text-ink-base"
                    }
                    key={month}
                  >
                    <th className="whitespace-nowrap px-3 py-2 text-center font-medium">
                      <MonthLabel month={month} />
                      {isSelected ? (
                        <Badge className="ml-2" tone="success">
                          <I18nText k="myCoaching.moksilgi.monthly.currentSelection" fallback="현재 선택" />
                        </Badge>
                      ) : null}
                    </th>
                    {visibleCols.map((col) => (
                      <td className="px-3 py-2 text-center" key={col.key}>
                        {formatPercent(summaryValue(summary, AREA_RATE_KEY[col.key]))}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-center">{formatPercent(summaryValue(summary, "total_rate"))}</td>
                    <td className="px-3 py-2 text-center">{formatPercent(summaryValue(summary, "average_rate"))}</td>
                  </tr>
                );
              })}
              <tr className="bg-navy-900 text-white">
                <th className="whitespace-nowrap px-3 py-2 text-center font-semibold">
                  <I18nText k="myCoaching.moksilgi.monthly.cumulative" fallback="누적" />
                </th>
                {visibleCols.map((col) => (
                  <td className="px-3 py-2 text-center" key={col.key}>
                    {formatPercent(cumulative[AREA_RATE_KEY[col.key]])}
                  </td>
                ))}
                <td className="px-3 py-2 text-center">{formatPercent(cumulative.total_rate)}</td>
                <td className="px-3 py-2 text-center">{formatPercent(cumulativeAverageRate)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export default async function MoksilgiMonthlyPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParams ? await searchParams : {};

  // Supabase 클라이언트를 먼저 생성하고, 미들웨어가 설정한 profile ID 헤더를 읽어
  // auth(profile 전체) 조회와 moksilgi plan 조회를 병렬로 시작합니다.
  // /my-coaching 경로는 미들웨어 "profile" 요건 대상이므로 PROFILE_ID_HEADER가 보장됩니다.
  const [supabase, verifiedProfileId] = await Promise.all([
    createSupabaseServerClient(),
    getVerifiedProfileId(),
  ]);

  const [auth, preloadedPlanResult] = await Promise.all([
    requireCoacheePageProfile("/my-coaching/moksilgi/monthly"),
    verifiedProfileId
      ? supabase
          .from("moksilgi_plans")
          .select("id, profile_id, title, period_start, period_end, author_name, version_type")
          .eq("profile_id", verifiedProfileId)
          .eq("status", "active")
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (!auth.ok) {
    return (
      <main className="min-h-screen bg-surface-app px-4 py-5 text-ink-base">
        <Card>
          <CardContent className="p-4 text-sm text-ink-muted">
            월별 목실기를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.
          </CardContent>
        </Card>
      </main>
    );
  }

  const profile = auth.profile;

  let year: number;
  let month: number;

  if (hasExplicitYearMonth(params)) {
    ({ year, month } = parseExplicitYearMonth(params));
  } else {
    // 소속 조직 기본 타임존은 requireCoacheePageProfile의 profile 조회 시
    // FK 조인으로 함께 가져오므로 별도 organizations 왕복이 필요 없습니다.
    const effectiveTimezone = resolveTimezoneFallback(
      profile.timezone,
      profile.organization_default_timezone,
      null,
    );
    ({ year, month } = parseYearMonth(params, effectiveTimezone));
  }

  // preloadedPlan은 verifiedProfileId로 조회한 결과가 "성공적으로 확정"된 경우에만 신뢰한다.
  // - verifiedProfileId가 null(미들웨어 profile 헤더 부재)이면 preload 쿼리를 건너뛰어 data가 null이고,
  //   error도 일시적으로 발생할 수 있다. 이때 null을 확정값으로 넘기면 plan이 실제로 있어도
  //   "목실기 없음"으로 잘못 판정되어 데이터가 사라진다.
  // - 따라서 신뢰 불가한 경우 undefined를 넘겨 getMyMoksilgiMonthly의 자체 조회(에러 처리 포함)로 fallback한다.
  const trustedPreloadedPlan =
    verifiedProfileId && !preloadedPlanResult.error
      ? preloadedPlanResult.data
      : undefined;

  const result = await getMyMoksilgiMonthly(year, month, {
    profileId: profile.id,
    serviceClient: supabase,
    preloadedPlan: trustedPreloadedPlan,
  });
  const saved = firstParam(params.saved) === "1";
  const errorParam = firstParam(params.error);
  const annualLockedError = errorParam === "annual_locked";
  const error = errorParam === "save" || annualLockedError;
  const openAreaId = firstParam(params.area) ?? "";

  if (!result.ok && result.error.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=%2Fmy-coaching%2Fmoksilgi%2Fmonthly");
  }

  const hasData = result.ok && Boolean(result.data.plan) && result.data.detailGoals.length > 0;
  const monthSummary = result.ok ? result.data.summary : null;

  const areaStats = hasData
    ? result.data.areas.map((area) => {
        const areaGoals = result.data.detailGoals.filter((goal) => goal.area_id === area.id);
        const areaRecords = result.data.records.filter((record) => record.area_id === area.id);
        const recordByGoalId = new Map(
          areaRecords.map((record) => [record.detail_goal_id, record]),
        );
        const goalRates = areaGoals.map((goal) => {
          // 연간 기준(B안): 이번 달 실적 ÷ 연간 목표.
          const actual = recordByGoalId.get(goal.id)?.actual_value;
          return typeof goal.annual_target === "number" &&
            goal.annual_target > 0 &&
            typeof actual === "number" &&
            Number.isFinite(actual)
            ? (actual / goal.annual_target) * 100
            : 0;
        });
        return {
          area,
          areaGoals,
          areaAverage:
            goalRates.length > 0 ? average(goalRates) : areaRateFromSummary(area.area_key, monthSummary),
          hasRecords: areaRecords.length > 0,
        };
      })
    : [];

  const recordedAreas = areaStats.filter((stat) => stat.hasRecords).length;
  // 아래 "월별 요약" 표의 "평균" 열과 동일한 값(엑셀 방식)을 사용해
  // 같은 화면 안에서 상단 카드와 표의 수치가 어긋나지 않게 한다.
  const monthAverage = summaryValue(monthSummary, "average_rate");

  const plan = result.ok ? result.data.plan : null;
  const authorName = plan?.author_name ?? "";
  const periodLabel =
    plan?.period_start && plan?.period_end ? `${plan.period_start}~${plan.period_end}` : "";

  return (
    <main className="print-root print-coachee print-monthly min-h-screen bg-surface-app px-4 py-5 pb-32 text-ink-base">
      <CoacheePrintStyles />
      <MoksilgiMonthlyPrintStyles />
      <div className="print-report-title print-only">
        <h1 className="text-center">
          <I18nText k="myCoaching.moksilgi.monthly.reportTitle" fallback="월별 목실기 기록 보고서" />
        </h1>
        <p>
          <I18nText k="myCoaching.moksilgi.monthly.author" fallback="작성자" />: {authorName}
        </p>
        <p>
          <I18nText k="myCoaching.moksilgi.monthly.period" fallback="기간" />: {periodLabel}
        </p>
        <p>
          <I18nText k="myCoaching.moksilgi.monthly.printYear" fallback="출력연도" />: {year}
        </p>
        <p>
          <I18nText k="myCoaching.moksilgi.generatedAt" fallback="생성일" />:{" "}
          {new Date().toLocaleDateString("ko-KR")}
        </p>
      </div>

      <MoksilgiAppBar
        actions={
          <>
            <PrintPageButton
              fileName={`moksilgi-monthly-record-${year}-${String(month).padStart(2, "0")}`}
              pageMargin="12mm 14mm"
              label={
                <I18nText k="myCoaching.moksilgi.monthly.print" fallback="월별 목실기 출력" />
              }
            />
          </>
        }
      />

      <section className="mx-auto w-full max-w-md space-y-4 print:max-w-none">
        <div className="print-hidden pt-2">
          <p className="text-xs font-medium uppercase tracking-wide text-brand-600">
            <I18nText k="myCoaching.moksilgi.monthly.title" fallback="목실기 월별 체크리스트" />
          </p>
          <h2 className="mt-1 text-xl font-semibold text-ink-strong">
            <I18nText
              k="myCoaching.moksilgi.monthly.subtitle"
              fallback="월별 실행 기록과 달성률 자동 계산"
            />
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            <I18nText
              k="myCoaching.moksilgi.monthly.description"
              fallback="세부 목표별 실행 상황을 기록하면 달성률이 자동 계산됩니다."
            />
          </p>
          <p className="mt-3 rounded-control border border-line-soft bg-surface-sunken px-3 py-2 text-xs leading-5 text-ink-muted">
            여기는 <span className="font-semibold text-ink-base">매일·매주 실행을 체크하는 곳</span>이에요. 한 달 전체 결과와 성취표는 <span className="font-semibold text-ink-base">리포트</span>에서 볼 수 있어요.
          </p>
          <MonthSelector month={month} year={year} />
          <div className="print:hidden mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
            <Link className="font-medium text-ink-muted hover:text-brand-600" href="/my-coaching/moksilgi">
              <I18nText k="myCoaching.moksilgi.monthly.backToMoksilgi" fallback="목실기 작성으로 돌아가기" />
            </Link>
          </div>
        </div>

        {saved ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <I18nText k="myCoaching.moksilgi.saved" fallback="저장되었습니다." />
          </div>
        ) : null}
        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <I18nText
              k="myCoaching.moksilgi.saveFailed"
              fallback="저장할 수 없습니다. 입력값을 확인해 주세요."
            />
          </div>
        ) : null}

        {!result.ok && result.error.code === "PROFILE_NOT_FOUND" ? (
          <Card className="border-line-base bg-surface-card">
            <CardContent className="space-y-3 p-4">
              <p className="text-sm text-ink-base">
                <I18nText k="dashboard.noProfile" fallback="아직 프로필이 생성되지 않았습니다." />
              </p>
              <Link className="text-sm font-medium text-brand-600 hover:underline" href="/profile">
                <I18nText k="myCoaching.viewProfile" fallback="프로필 보기" />
              </Link>
            </CardContent>
          </Card>
        ) : !result.ok ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <I18nText
              k="myCoaching.moksilgi.monthly.loadFailed"
              fallback="지금 월별 체크리스트를 불러올 수 없습니다."
            />
          </div>
        ) : !result.data.plan ? (
          <Card className="border-line-base bg-surface-card">
            <CardContent className="space-y-3 p-4">
              <p className="text-sm text-ink-base">
                <I18nText
                  k="myCoaching.moksilgi.monthly.needBasicForm"
                  fallback="먼저 목실기 기본 작성 폼을 저장해 주세요."
                />
              </p>
              <Link className="text-sm font-medium text-brand-600 hover:underline" href="/my-coaching/moksilgi">
                <I18nText k="myCoaching.moksilgi.monthly.writeMoksilgi" fallback="목실기 작성" />
              </Link>
            </CardContent>
          </Card>
        ) : result.data.detailGoals.length === 0 ? (
          <Card className="border-line-base bg-surface-card">
            <CardContent className="space-y-3 p-4">
              <p className="text-sm text-ink-base">
                <I18nText
                  k="myCoaching.moksilgi.monthly.needDetailGoals"
                  fallback="먼저 세부 목표와 실행전략을 등록해 주세요."
                />
              </p>
              <Link className="text-sm font-medium text-brand-600 hover:underline" href="/my-coaching/moksilgi">
                <I18nText k="myCoaching.moksilgi.monthly.writeMoksilgi" fallback="목실기 작성" />
              </Link>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="print-goal-grid space-y-3">
            <Card className="border-line-base bg-surface-card">
              <CardContent className="flex items-center gap-4 p-4">
                <div className="relative h-20 w-20 shrink-0">
                  <svg className="h-20 w-20 -rotate-90" viewBox="0 0 36 36">
                    <circle
                      className="stroke-surface-sunken"
                      cx="18"
                      cy="18"
                      fill="none"
                      r="15.9155"
                      strokeWidth="3.4"
                    />
                    <circle
                      className="stroke-brand-600"
                      cx="18"
                      cy="18"
                      fill="none"
                      r="15.9155"
                      strokeLinecap="round"
                      strokeWidth="3.4"
                      style={{ strokeDasharray: `${Math.min(100, Math.max(0, monthAverage))} 100` }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-lg font-semibold text-ink-strong">
                      {Math.round(monthAverage)}%
                    </span>
                    <span className="text-[10px] text-ink-muted">
                      <I18nText k="myCoaching.moksilgi.monthly.average" fallback="현재 달성률" />
                    </span>
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink-muted">
                    {year}
                    <I18nText k="myCoaching.moksilgi.monthly.yearSuffix" fallback="년" />{" "}
                    <MonthLabel month={month} />
                  </p>
                  <p className="mt-1 text-sm font-medium text-ink-base">
                    <I18nText k="myCoaching.moksilgi.monthly.areaAverage" fallback="현재 달성률" />{" "}
                    {formatPercent(monthAverage)}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    기록 영역 {recordedAreas} / {areaStats.length}
                  </p>
                  <div className="mt-2">
                    <ProgressBar showValue={false} value={monthAverage} />
                  </div>
                </div>
              </CardContent>
            </Card>

              {areaStats.map(({ area, areaGoals, areaAverage }) => (
                <div className="scroll-mt-20" id={monthlyAreaAnchorId(area.id)} key={area.id}>
                <MoksilgiAreaCard
                  defaultOpen={openAreaId === area.id}
                  areaKey={area.area_key}
                  areaSubtitle={
                    isCustomMoksilgiArea(area) ? (
                      area.area_subtitle ?? ""
                    ) : (
                      <I18nText
                        k={AREA_TRANSLATION_KEY_BY_AREA_KEY[area.area_key].subtitle}
                        fallback={area.area_subtitle ?? ""}
                      />
                    )
                  }
                  areaTitle={
                    isCustomMoksilgiArea(area) ? (
                      `목표 ${area.sort_order}: ${area.area_title}`
                    ) : (
                      <I18nText
                        k={AREA_TRANSLATION_KEY_BY_AREA_KEY[area.area_key].title}
                        fallback={`목표 ${area.sort_order}: ${area.area_title}`}
                      />
                    )
                  }
                  customLabel={isCustomMoksilgiArea(area)}
                  detailGoalCount={areaGoals.length}
                  trailing={
                    <Badge tone={rateTone(areaAverage)}>
                      <I18nText k="myCoaching.moksilgi.monthly.areaAverage" fallback="현재 달성률" />{" "}
                      {formatPercent(areaAverage)}
                    </Badge>
                  }
                >
                  {areaGoals.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      <I18nText
                        k="myCoaching.moksilgi.monthly.noAreaDetailGoals"
                        fallback="이 영역에는 세부 목표가 없습니다."
                      />
                    </p>
                  ) : (
                    <form action={saveMonthlyAreaRecordsAction} className="space-y-4">
                      <input name="year" type="hidden" value={year} />
                      <input name="month" type="hidden" value={month} />
                      <input name="area_id" type="hidden" value={area.id} />
                      {openAreaId === area.id && saved ? (
                        <p className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                          이 영역의 기록이 모두 저장되었습니다.
                        </p>
                      ) : null}
                      {openAreaId === area.id && error ? (
                        <p className="rounded-control border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                          {annualLockedError
                            ? "제출·승인된 목실기라 년 목표량을 바꿀 수 없어 저장하지 않았습니다. 년 목표량은 기획안 화면에서 수정하세요."
                            : "일부 또는 전체 기록을 저장하지 못했습니다. 입력 내용을 확인한 뒤 다시 저장하세요."}
                        </p>
                      ) : null}
                      {areaGoals.map((goal) => (
                        <MoksilgiMonthlyRecordForm
                          annualTargetLocked={isMoksilgiAnnualTargetLocked(plan?.version_type)}
                          detailGoal={goal}
                          embedded
                          key={goal.id}
                          month={month}
                          record={result.data.records.find(
                            (record) => record.detail_goal_id === goal.id,
                          )}
                          year={year}
                        />
                      ))}
                      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line-soft pt-3">
                        <p className="text-xs text-ink-muted">
                          이 영역의 세부 목표 {areaGoals.length}개 기록을 한 번에 저장합니다.
                        </p>
                        <MoksilgiMonthlyAreaSaveButton />
                      </div>
                    </form>
                  )}
                </MoksilgiAreaCard>
                </div>
              ))}
            </div>

            {/* 인쇄 전용: 접힌 아코디언·입력 요소 때문에 종이에 나오지 않던 실행 기록 본문 */}
            <MoksilgiMonthlyPrintRecords
              areas={result.data.areas}
              detailGoals={result.data.detailGoals}
              month={month}
              records={result.data.records}
              year={year}
            />

            <Summary
              areas={result.data.areas}
              selectedMonth={month}
              summaries={result.data.yearlySummaries}
            />
          </>
        )}
      </section>
    </main>
  );
}
