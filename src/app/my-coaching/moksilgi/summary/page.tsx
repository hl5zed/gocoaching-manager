import Link from "next/link";
import { redirect } from "next/navigation";
import { requireCoacheePageProfile } from "@/lib/api/my-coaching/coachee-page-auth";
import { CoacheePrintStyles } from "@/components/print/CoacheePrintStyles";
import { MoksilgiSummaryPrintStyles } from "@/components/print/MoksilgiSummaryPrintStyles";
import { PrintPageButton } from "@/components/print/PrintPageButton";
import {
  getMyMoksilgiPeriodSummary,
  getMyMoksilgiSummary,
  type MoksilgiExcelPeriodSummaryRow,
  type MoksilgiPeriodAreaRates,
  type MoksilgiPeriodSummaryRow,
  type MoksilgiPersonalSummaryRow,
  type MoksilgiSummaryAreaLabel,
} from "@/lib/api/my-coaching/moksilgi-summary";
import { isCustomMoksilgiArea } from "@/lib/api/my-coaching/moksilgi";
import {
  buildMoksilgiPeriodMonths,
  calculateMoksilgiElapsedMonths,
  calculateMoksilgiElapsedRate,
  calculateMoksilgiProgressPaceRate,
  getMoksilgiPeriodStatus,
  type MoksilgiPeriodStatus,
} from "@/lib/coaching/moksilgi-period";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  getCurrentMonthInTimezone,
  getCurrentYearInTimezone,
  resolveTimezoneFallback,
} from "@/lib/timezone";
import type { Tables } from "@/types/database";


type OrganizationTimezoneRow = Pick<Tables<"organizations">, "default_timezone">;

type PrintHeaderPlan = {
  author_name: string | null;
  period_start: string | null;
  period_end: string | null;
};

function hasPrintText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// 출력 머리글: 목실기 작성 화면 출력물과 같은 형식(제목·작성자·기간·출력 연도·생성일)
function SummaryPrintHeader({
  plan,
  printYear,
  reportLabel,
}: {
  plan: PrintHeaderPlan | null;
  printYear: number;
  reportLabel: string;
}) {
  return (
    <div className="print-report-title print-only">
      <h1>목표와 실행전략 기획안</h1>
      <p className="col-span-full text-center">{reportLabel}</p>
      {plan && hasPrintText(plan.author_name) ? <p>작성자: {plan.author_name}</p> : null}
      {plan && hasPrintText(plan.period_start) && hasPrintText(plan.period_end) ? (
        <p>
          기간: {plan.period_start} ~ {plan.period_end}
        </p>
      ) : null}
      <p>출력 연도: {printYear}</p>
      <p>생성일: {new Date().toLocaleDateString("ko-KR")}</p>
    </div>
  );
}

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseYear(
  params: Record<string, string | string[] | undefined>,
  timezone: string,
) {
  const defaultYear = getCurrentYearInTimezone(timezone);
  const year = Number(firstParam(params.year) ?? defaultYear);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : defaultYear;
}

function formatPercent(value: number | null | undefined) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${numeric.toFixed(1)}%`;
}

function YearSelector({ year }: { year: number }) {
  return (
    <form className="print-hidden flex items-center gap-2" method="get">
      <div className="flex items-center gap-2 rounded-full border border-line-base bg-surface-card px-3 py-1.5">
        <span className="text-xs text-ink-faint">연도</span>
        <input
          className="w-16 bg-transparent text-sm font-medium text-ink-strong focus:outline-none"
          defaultValue={year}
          max={2100}
          min={2000}
          name="year"
          type="number"
        />
      </div>
      <button
        className="rounded-full border border-line-base bg-surface-card px-3 py-1.5 text-sm font-medium text-ink-base hover:bg-surface-sunken"
        type="submit"
      >
        조회
      </button>
    </form>
  );
}

const GOAL_COLORS = [
  "bg-blue-500",
  "bg-emerald-500",
  "bg-orange-500",
  "bg-pink-500",
  "bg-slate-400",
] as const;

const GOAL_LABELS = [
  "목표1: 영적",
  "목표2: 지적",
  "목표3: 육체",
  "목표4: 사회",
] as const;

type GoalRates = Pick<
  MoksilgiPersonalSummaryRow,
  "spiritual_rate" | "intellectual_rate" | "physical_rate" | "social_rate"
>;

const DEFAULT_SHORT_AREA_LABELS = ["영적", "지적", "육체", "사회"] as const;
const SHORT_LABEL_AREA_KEYS = ["spiritual", "intellectual", "physical", "social"] as const;

type ShortAreaKey = (typeof SHORT_LABEL_AREA_KEYS)[number];
const SHORT_AREA_RATE_FIELD = {
  spiritual: "spiritual_rate",
  intellectual: "intellectual_rate",
  physical: "physical_rate",
  social: "social_rate",
} as const satisfies Record<ShortAreaKey, string>;

// "사용 안 함"으로 숨긴 영역은 막대·표에서 뺀다. 보이는 영역 정보가 없으면 4영역 모두 보인다.
function visibleShortAreaKeys(visibleAreaKeys: readonly string[]): ShortAreaKey[] {
  if (visibleAreaKeys.length === 0) {
    return [...SHORT_LABEL_AREA_KEYS];
  }
  return SHORT_LABEL_AREA_KEYS.filter((key) => visibleAreaKeys.includes(key));
}

// 사용자가 영역 이름을 직접 정했으면 그 이름을, 아니면 기존 짧은 이름을 쓴다(표시 전용).
function shortAreaLabels(
  areaLabels: MoksilgiSummaryAreaLabel[],
  areaKeys: readonly ShortAreaKey[] = SHORT_LABEL_AREA_KEYS,
): string[] {
  return areaKeys.map((key) => {
    const area = areaLabels.find((item) => item.area_key === key);
    return area && isCustomMoksilgiArea(area)
      ? area.area_title
      : DEFAULT_SHORT_AREA_LABELS[SHORT_LABEL_AREA_KEYS.indexOf(key)];
  });
}

function getGoalValues(row: GoalRates): [number, number, number, number] {
  return [
    typeof row.spiritual_rate === "number" ? row.spiritual_rate : 0,
    typeof row.intellectual_rate === "number" ? row.intellectual_rate : 0,
    typeof row.physical_rate === "number" ? row.physical_rate : 0,
    typeof row.social_rate === "number" ? row.social_rate : 0,
  ];
}

function GoalBars({
  areaKeys = SHORT_LABEL_AREA_KEYS,
  labels = DEFAULT_SHORT_AREA_LABELS,
  row,
}: {
  areaKeys?: readonly ShortAreaKey[];
  labels?: readonly string[];
  row: GoalRates;
}) {
  const values = getGoalValues(row);
  return (
    <div className="print-goal-bars flex flex-col gap-2">
      {areaKeys.map((key, j) => {
        const i = SHORT_LABEL_AREA_KEYS.indexOf(key);
        const label = GOAL_LABELS[i];
        return (
        <div className="flex items-center gap-2" key={label}>
          <span className="w-14 shrink-0 break-keep text-xs text-ink-muted" title={labels[j]}>
            {labels[j] ?? label.replace(/^목표\d: /, "")}
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
            <div
              className={`h-full rounded-full ${GOAL_COLORS[i]}`}
              style={{ width: `${Math.min(values[i], 100)}%` }}
            />
          </div>
          <span className="w-11 text-right text-xs font-medium tabular-nums text-ink-strong">
            {formatPercent(values[i])}
          </span>
        </div>
        );
      })}
    </div>
  );
}

function StatCard({
  emphasis,
  label,
  sub,
  value,
}: {
  emphasis?: "up" | "down";
  label: string;
  sub?: string;
  value: string;
}) {
  const valueColor =
    emphasis === "up"
      ? "text-emerald-600"
      : emphasis === "down"
        ? "text-red-600"
        : "text-ink-strong";

  return (
    <div className="min-w-0 rounded-control bg-surface-sunken px-4 py-3">
      <p className="text-xs text-ink-muted">{label}</p>
      <p
        className={`print-stat-value mt-1 break-words text-2xl font-semibold tabular-nums ${valueColor}`}
      >
        {value}
      </p>
      {sub ? <p className="mt-0.5 break-words text-xs text-ink-faint">{sub}</p> : null}
    </div>
  );
}

function HeroCard({
  areaKeys = SHORT_LABEL_AREA_KEYS,
  areaLabels,
  currentMonth,
  rows,
  totalRate,
  year,
}: {
  areaKeys?: readonly ShortAreaKey[];
  areaLabels?: readonly string[];
  currentMonth: number | null;
  rows: MoksilgiPersonalSummaryRow[];
  totalRate: number | null | undefined;
  year: number;
}) {
  const current = currentMonth !== null ? rows.find((r) => r.month === currentMonth) : null;
  const previous =
    currentMonth !== null && currentMonth > 1
      ? rows.find((r) => r.month === currentMonth - 1)
      : null;

  const delta =
    current && previous
      ? Math.round((current.currentRate - previous.currentRate) * 10) / 10
      : null;

  const deltaSign = delta !== null && delta > 0 ? "+" : "";
  const deltaArrow =
    delta !== null ? (delta > 0 ? "▲" : delta < 0 ? "▼" : "–") : null;

  return (
    <section className="rounded-card border border-line-base bg-surface-card p-5">
      <div className={`grid grid-cols-1 gap-3 ${current ? "sm:grid-cols-3" : ""}`}>
        <StatCard label={`${year}년 총 달성률`} value={formatPercent(totalRate)} />
        {current ? (
          <>
            <StatCard label={`${currentMonth}월 현재 달성률`} value={formatPercent(current.currentRate)} />
            {delta !== null ? (
              <StatCard
                emphasis={delta > 0 ? "up" : delta < 0 ? "down" : undefined}
                label="전월 대비"
                sub={
                  previous
                    ? `${formatPercent(previous.currentRate)} → ${formatPercent(current.currentRate)}`
                    : undefined
                }
                value={`${deltaArrow} ${deltaSign}${delta.toFixed(1)}%p`}
              />
            ) : null}
          </>
        ) : null}
      </div>

      {current ? (
        <div className="mt-4 border-t border-line-soft pt-4">
          <p className="mb-2 text-xs font-medium text-ink-muted">목표별 현재 달성률</p>
          <GoalBars areaKeys={areaKeys} labels={areaLabels} row={current} />
        </div>
      ) : null}
    </section>
  );
}

function SummaryRow({
  areaKeys = SHORT_LABEL_AREA_KEYS,
  isCurrentMonth,
  row,
}: {
  areaKeys?: readonly ShortAreaKey[];
  isCurrentMonth: boolean;
  row: MoksilgiPersonalSummaryRow;
}) {
  const isCumulative = row.month === "cumulative";

  if (isCumulative) {
    return (
      <tr className="border-t border-line-base font-medium">
        <th className="whitespace-nowrap px-3 py-2 text-left font-medium text-ink-strong">
          {row.monthLabel}
        </th>
        {areaKeys.map((key) => (
          <td className="px-3 py-2 text-right tabular-nums text-ink-strong" key={key}>
            {formatPercent(row[SHORT_AREA_RATE_FIELD[key]])}
          </td>
        ))}
        <td className="px-3 py-2 text-right font-semibold tabular-nums text-brand-600">{formatPercent(row.overallRate)}</td>
        <td className="px-3 py-2 text-right tabular-nums text-ink-strong">{formatPercent(row.currentRate)}</td>
      </tr>
    );
  }

  return (
    <tr
      className={
        isCurrentMonth
          ? "border-b border-line-soft border-l-2 border-l-brand-600 bg-brand-50/40"
          : "border-b border-line-soft"
      }
    >
      <th className="whitespace-nowrap px-3 py-2 text-left font-medium text-ink-strong">
        {row.monthLabel}
        {isCurrentMonth ? (
          <span className="ml-1.5 rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-medium text-brand-700">
            현재
          </span>
        ) : null}
      </th>
      {areaKeys.map((key) => (
        <td className="px-3 py-2 text-right tabular-nums text-ink-base" key={key}>
          {formatPercent(row[SHORT_AREA_RATE_FIELD[key]])}
        </td>
      ))}
      <td className="px-3 py-2 text-right font-medium tabular-nums text-ink-strong">{formatPercent(row.overallRate)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-ink-base">{formatPercent(row.currentRate)}</td>
    </tr>
  );
}

function AchievementTable({
  areaKeys = SHORT_LABEL_AREA_KEYS,
  areaLabels,
  cumulativeRow,
  currentMonth,
  durationMonths,
  rows,
}: {
  areaKeys?: readonly ShortAreaKey[];
  areaLabels?: readonly string[];
  cumulativeRow: MoksilgiPersonalSummaryRow;
  currentMonth: number | null;
  durationMonths: number;
  rows: MoksilgiPersonalSummaryRow[];
}) {
  return (
    <section className="mt-5 rounded-card border border-line-base bg-surface-card">
      <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
        <p className="text-sm font-medium text-ink-strong">
          월별 성취표{" "}
          <span className="font-normal text-ink-faint">(연간 대비 · 누적)</span>
        </p>
        <span className="text-xs text-ink-faint">단위: %</span>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-[720px] w-full border-collapse text-sm">
          <thead>
            <tr className="bg-surface-sunken text-xs text-ink-muted">
              <th className="px-3 py-2 text-left font-medium">월</th>
              {(areaLabels ?? DEFAULT_SHORT_AREA_LABELS).map((label, index) => (
                <th className="px-3 py-2 text-right font-medium" key={`${index}-${label}`}>
                  {label}
                </th>
              ))}
              <th className="px-3 py-2 text-right font-medium">종합</th>
              <th className="px-3 py-2 text-right font-medium">현재 달성률</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <SummaryRow
                areaKeys={areaKeys}
                isCurrentMonth={row.month === currentMonth}
                key={row.month}
                row={row}
              />
            ))}
            <SummaryRow areaKeys={areaKeys} isCurrentMonth={false} row={cumulativeRow} />
          </tbody>
        </table>
      </div>
      {/* "종합"과 "현재 달성률"이 서로 다른 값인 이유를 각주로 명시한다(계산은 변경하지 않음) */}
      <p className="border-t border-line-soft px-4 py-2.5 text-xs leading-5 text-ink-faint">
        * 종합: 측정 목표별 (실적 ÷ 연간 목표) 합 ÷ 측정 목표 수 · 현재 달성률: 종합 ÷
        코칭기간 개월수(총 {durationMonths}개월) — 코칭 전체 기간 대비 지금까지의 진행
        페이스입니다.
      </p>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────
// 기간 기준 보기 (기획안 기본정보의 기간 시작일~종료일)
// ─────────────────────────────────────────────────────────────

const PERIOD_STATUS_LABEL: Record<MoksilgiPeriodStatus, string> = {
  before: "기간 시작 전",
  in_progress: "진행 중",
  ended: "기간 종료",
};

function formatOptionalPercent(value: number | null) {
  return value === null ? "–" : formatPercent(value);
}

function paceEmphasis(value: number | null): "up" | "down" | undefined {
  if (value === null) return undefined;
  return value >= 100 ? "up" : "down";
}

/** 기간 안 n번째 달까지의 진도 대비 달성률 (그 달까지 누적 ÷ 그 달까지 경과율) */
function rowPaceRate(row: MoksilgiPeriodSummaryRow, totalMonths: number) {
  return calculateMoksilgiProgressPaceRate(
    row.cumulativeRate,
    calculateMoksilgiElapsedRate(row.index, totalMonths),
  );
}

function PeriodHeroCard({
  areaKeys = SHORT_LABEL_AREA_KEYS,
  areaLabels,
  currentRow,
  elapsedMonths,
  elapsedRate,
  paceRate,
  status,
  totalMonths,
  totalRate,
}: {
  areaKeys?: readonly ShortAreaKey[];
  areaLabels?: readonly string[];
  currentRow: MoksilgiPeriodSummaryRow | null;
  elapsedMonths: number;
  elapsedRate: number;
  paceRate: number | null;
  status: MoksilgiPeriodStatus;
  totalMonths: number;
  totalRate: number;
}) {
  return (
    <section className="rounded-card border border-line-base bg-surface-card p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="기간 누적 달성률" value={formatPercent(totalRate)} />
        <StatCard
          label="경과율"
          sub={`${PERIOD_STATUS_LABEL[status]} · ${elapsedMonths}/${totalMonths}개월`}
          value={formatPercent(elapsedRate)}
        />
        <StatCard
          emphasis={paceEmphasis(paceRate)}
          label="진도 대비 달성률"
          sub={paceRate === null ? "기간 시작 후 계산됩니다" : "100% = 계획한 속도"}
          value={formatOptionalPercent(paceRate)}
        />
        {currentRow ? (
          <StatCard
            label={`${currentRow.month}월 성취률`}
            sub={currentRow.label}
            value={formatPercent(currentRow.overallRate)}
          />
        ) : null}
      </div>

      {currentRow ? (
        <div className="mt-4 border-t border-line-soft pt-4">
          <p className="mb-2 text-xs font-medium text-ink-muted">이번 달 목표별 성취률</p>
          <GoalBars areaKeys={areaKeys} labels={areaLabels} row={currentRow} />
        </div>
      ) : null}
    </section>
  );
}

function PeriodAchievementTable({
  areaKeys = SHORT_LABEL_AREA_KEYS,
  areaLabels,
  cumulativeAreaRates,
  cumulativeOverall,
  cumulativeTotalRate,
  currentKey,
  elapsedMonths,
  paceRate,
  rows,
}: {
  areaKeys?: readonly ShortAreaKey[];
  areaLabels?: readonly string[];
  cumulativeAreaRates: MoksilgiPeriodAreaRates;
  cumulativeOverall: number;
  cumulativeTotalRate: number;
  currentKey: string | null;
  elapsedMonths: number;
  paceRate: number | null;
  rows: MoksilgiExcelPeriodSummaryRow[];
}) {
  const totalMonths = rows.length;

  return (
    <section className="mt-5 rounded-card border border-line-base bg-surface-card">
      <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
        <p className="text-sm font-medium text-ink-strong">
          월별 성취표{" "}
          <span className="font-normal text-ink-faint">(기간 목표 대비 · 누적)</span>
        </p>
        <span className="text-xs text-ink-faint">단위: %</span>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-[880px] w-full border-collapse text-sm">
          <thead>
            <tr className="bg-surface-sunken text-xs text-ink-muted">
              <th className="px-3 py-2 text-left font-medium">월</th>
              {(areaLabels ?? DEFAULT_SHORT_AREA_LABELS).map((label, index) => (
                <th className="px-3 py-2 text-right font-medium" key={`${index}-${label}`}>
                  {label}
                </th>
              ))}
              <th className="px-3 py-2 text-right font-medium">종합</th>
              <th className="px-3 py-2 text-right font-medium">평균</th>
              <th className="px-3 py-2 text-right font-medium">누적</th>
              <th className="px-3 py-2 text-right font-medium">진도 대비</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isCurrent = row.key === currentKey;
              const isFuture = row.index > elapsedMonths;
              const rowPace = isFuture ? null : rowPaceRate(row, totalMonths);
              return (
                <tr
                  className={
                    isCurrent
                      ? "border-b border-line-soft border-l-2 border-l-brand-600 bg-brand-50/40"
                      : isFuture
                        ? "border-b border-line-soft text-ink-faint"
                        : "border-b border-line-soft"
                  }
                  key={row.key}
                >
                  <th className="whitespace-nowrap px-3 py-2 text-left font-medium text-ink-strong">
                    {row.label}
                    {isCurrent ? (
                      <span className="ml-1.5 rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-medium text-brand-700">
                        현재
                      </span>
                    ) : null}
                  </th>
                  {areaKeys.map((key) => (
                    <td className="px-3 py-2 text-right tabular-nums" key={key}>
                      {formatPercent(row[SHORT_AREA_RATE_FIELD[key]])}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right tabular-nums">{formatPercent(row.totalRate)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-ink-strong">{formatPercent(row.overallRate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatPercent(row.cumulativeRate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatOptionalPercent(rowPace)}</td>
                </tr>
              );
            })}
            <tr className="border-t border-line-base font-medium">
              <th className="whitespace-nowrap px-3 py-2 text-left font-medium text-ink-strong">누적</th>
              {areaKeys.map((key) => (
                <td className="px-3 py-2 text-right tabular-nums text-ink-strong" key={key}>
                  {formatPercent(cumulativeAreaRates[SHORT_AREA_RATE_FIELD[key]])}
                </td>
              ))}
              <td className="px-3 py-2 text-right tabular-nums text-ink-strong">{formatPercent(cumulativeTotalRate)}</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums text-brand-600">{formatPercent(cumulativeOverall)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-ink-strong">{formatPercent(cumulativeOverall)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-ink-strong">{formatOptionalPercent(paceRate)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="border-t border-line-soft px-4 py-2.5 text-xs leading-5 text-ink-faint">
        * 영역별: 세부 목표별 (실적 ÷ 기간 목표)의 평균 · 종합: 영역 달성률의 합 · 평균:
        종합 ÷ 목표가 있는 영역 수 · 누적: 기간 시작월부터 그 달까지 평균의 합 · 진도 대비:
        누적 ÷ 경과율(총 {totalMonths}개월 중 지난 개월 비율) — 100%면 계획한 속도입니다.
      </p>
    </section>
  );
}

function ProfileMissing() {
  return (
    <section className="mt-8 rounded-card border border-line-base bg-surface-card p-6">
      <p className="text-ink-base">아직 프로필이 생성되지 않았습니다.</p>
      <Link
        className="mt-4 inline-block text-sm font-medium text-brand-600 underline"
        href="/profile"
      >
        프로필 보기
      </Link>
    </section>
  );
}

export default async function MoksilgiSummaryPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParams ? await searchParams : {};
  const auth = await requireCoacheePageProfile("/my-coaching/moksilgi/summary");

  if (!auth.ok) {
    return (
      <main className="min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
        <p className="text-sm text-ink-muted">
          개인 성취표를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.
        </p>
      </main>
    );
  }

  const profile = auth.profile;
  const { client: serviceClient, error: serviceClientError } = createSupabaseServiceClient();

  if (!serviceClient) {
    console.error("[MOKSILGI_SUMMARY_SERVICE_CLIENT_UNAVAILABLE]", serviceClientError);
    return (
      <main className="min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
        <p className="text-sm text-red-700">개인 성취표를 준비할 수 없습니다.</p>
      </main>
    );
  }

  // org timezone 조회는 메인 데이터 fetch와 독립적이므로 병렬로 실행한다.
  // (직렬 await 시 timezone 왕복 후에야 데이터 fetch가 시작되어 워터폴 지연 발생)
  const organizationTimezonePromise =
    profile.organization_id && !profile.timezone
      ? serviceClient
          .from("organizations")
          .select("default_timezone")
          .eq("id", profile.organization_id)
          .is("deleted_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null as OrganizationTimezoneRow | null, error: null });

  // URL 파라미터가 있으면 timezone과 무관하게 year가 확정된다.
  // 우선 prelim timezone(개인 timezone 또는 기본값)으로 파싱해 데이터 fetch를 바로 시작한다.
  const prelimTimezone = resolveTimezoneFallback(profile.timezone, null, null);
  const prelimYear = parseYear(params, prelimTimezone);

  // year 파라미터가 없으면 기획안 기간 기준 보기를 먼저 시도한다.
  // 기간이 없거나 잘못된 경우에만 기존 연도 기준 보기로 대체한다.
  const usePeriodView = firstParam(params.year) === undefined;

  const [organizationResult, periodResult, earlyYearResult] = await Promise.all([
    organizationTimezonePromise,
    usePeriodView
      ? getMyMoksilgiPeriodSummary({ profileId: profile.id })
      : Promise.resolve(null),
    usePeriodView
      ? Promise.resolve(null)
      : getMyMoksilgiSummary(prelimYear, { profileId: profile.id }),
  ]);

  if (periodResult && !periodResult.ok && periodResult.error.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=%2Fmy-coaching%2Fmoksilgi%2Fsummary");
  }

  if (periodResult?.ok && periodResult.data.plan && periodResult.data.periodMonths.length > 0) {
    const periodTimezone = resolveTimezoneFallback(
      profile.timezone,
      (organizationResult.data as OrganizationTimezoneRow | null)?.default_timezone ?? null,
      null,
    );
    const today = {
      year: getCurrentYearInTimezone(periodTimezone),
      month: getCurrentMonthInTimezone(periodTimezone),
    };
    const {
      cumulativeAreaRates,
      cumulativeOverall,
      cumulativeTotalRate,
      outOfPeriodRecordCount,
      periodMonths,
      plan,
      rows,
    } = periodResult.data;
    const periodAreaKeys = visibleShortAreaKeys(periodResult.data.visibleAreaKeys);
    const periodAreaLabels = shortAreaLabels(periodResult.data.areaLabels, periodAreaKeys);
    const totalMonths = periodMonths.length;
    const elapsedMonths = calculateMoksilgiElapsedMonths(periodMonths, today);
    const elapsedRate = calculateMoksilgiElapsedRate(elapsedMonths, totalMonths);
    const status = getMoksilgiPeriodStatus(periodMonths, today);
    const currentRow =
      status === "in_progress" ? rows.find((row) => row.index === elapsedMonths) ?? null : null;
    // 진도 대비 = 지금까지 누적 ÷ 지금까지 경과율 (기간 종료 후에는 전체 누적 ÷ 100%)
    const cumulativeToDate =
      elapsedMonths > 0 ? rows[Math.min(elapsedMonths, totalMonths) - 1].cumulativeRate : 0;
    const paceRate = calculateMoksilgiProgressPaceRate(cumulativeToDate, elapsedRate);
    const periodText = `${plan.period_start} ~ ${plan.period_end}`;

    return (
      <main className="print-root print-coachee print-summary min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
        <CoacheePrintStyles />
        <MoksilgiSummaryPrintStyles />
        <div className="mx-auto w-full max-w-4xl">
          <SummaryPrintHeader plan={plan} printYear={today.year} reportLabel="기간 성취 보고서" />

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="print-hidden">
              <p className="text-xs font-medium uppercase tracking-widest text-ink-faint">
                목실기 개인 성취표
              </p>
              <h1 className="mt-2 text-2xl font-semibold text-ink-strong">
                개인 목표와 실행전략 성취표
              </h1>
              <p className="mt-1 text-sm text-ink-muted">
                목표 기간 {periodText} · 총 {totalMonths}개월
              </p>
            </div>
            <div className="print-hidden flex items-center gap-3">
              <Link
                className="text-sm font-medium text-brand-600 underline"
                href="/my-coaching/moksilgi"
              >
                ← 목실기 작성으로 돌아가기
              </Link>
              <PrintPageButton
                fileName={`moksilgi-my-summary-period-${periodMonths[0].key}`}
                label="출력"
                pageMargin="12mm 14mm"
              />
            </div>
          </div>

          <div className="print-hidden mt-4 flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-brand-100 px-3 py-1.5 text-xs font-medium text-brand-700">
              기간 기준 보기
            </span>
            <span className="text-xs text-ink-faint">달력 연도로 보려면</span>
            <YearSelector year={today.year} />
          </div>

          <div className="print-hidden mt-4 rounded-control border border-line-base bg-surface-sunken px-3 py-2.5 text-sm text-ink-muted">
            이 화면은 결과를 보는{" "}
            <span className="font-medium text-ink-base">리포트</span>예요. 매일 실행 체크는{" "}
            <span className="font-medium text-ink-base">체크(월별 체크리스트)</span>에서 하세요.
          </div>

          <div className="mt-6">
            {!periodResult.data.hasSummaryData ? (
              <div className="mb-4 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                아직 기간 안의 월별 체크리스트 기록이 없습니다.
              </div>
            ) : null}
            {outOfPeriodRecordCount > 0 ? (
              <div className="print-hidden mb-4 rounded-control border border-line-base bg-surface-sunken px-4 py-3 text-sm text-ink-muted">
                목표 기간 밖의 기록 {outOfPeriodRecordCount}건은 계산에서 제외했습니다.
              </div>
            ) : null}

            <PeriodHeroCard
              areaKeys={periodAreaKeys}
              areaLabels={periodAreaLabels}
              currentRow={currentRow}
              elapsedMonths={elapsedMonths}
              elapsedRate={elapsedRate}
              paceRate={paceRate}
              status={status}
              totalMonths={totalMonths}
              totalRate={cumulativeOverall}
            />

            <PeriodAchievementTable
              areaKeys={periodAreaKeys}
              areaLabels={periodAreaLabels}
              cumulativeAreaRates={cumulativeAreaRates}
              cumulativeOverall={cumulativeOverall}
              cumulativeTotalRate={cumulativeTotalRate}
              currentKey={currentRow?.key ?? null}
              elapsedMonths={elapsedMonths}
              paceRate={paceRate}
              rows={rows}
            />
          </div>
        </div>
      </main>
    );
  }

  const result =
    earlyYearResult ?? (await getMyMoksilgiSummary(prelimYear, { profileId: profile.id }));
  const hasValidPeriod =
    result.ok && result.data.plan
      ? buildMoksilgiPeriodMonths(result.data.plan.period_start, result.data.plan.period_end)
          .length > 0
      : false;

  const organizationTimezone =
    (organizationResult.data as OrganizationTimezoneRow | null)?.default_timezone ?? null;
  const effectiveTimezone = resolveTimezoneFallback(
    profile.timezone,
    organizationTimezone,
    null,
  );
  const year = parseYear(params, effectiveTimezone);
  const currentYear = getCurrentYearInTimezone(effectiveTimezone);
  const currentMonthInTimezone = getCurrentMonthInTimezone(effectiveTimezone);
  const currentMonthForYear = year === currentYear ? currentMonthInTimezone : null;

  // edge case 보정: 개인 timezone 미설정 + year 파라미터 미지정 상태에서
  // 연 경계 등으로 prelim 기본 year와 org timezone 기준 year가 달라지면,
  // 정확한 year로 명시 redirect한다(이후 요청은 파라미터가 있어 재진입 루프 없음).
  if (year !== prelimYear) {
    redirect(`/my-coaching/moksilgi/summary?year=${year}`);
  }

  if (!result.ok && result.error.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=%2Fmy-coaching%2Fmoksilgi%2Fsummary");
  }

  return (
    <main className="print-root print-coachee print-summary min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
      <CoacheePrintStyles />
      <MoksilgiSummaryPrintStyles />
      <div className="mx-auto w-full max-w-4xl">
        <SummaryPrintHeader
          plan={result.ok ? result.data.plan : null}
          printYear={year}
          reportLabel="연간 성취 보고서"
        />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="print-hidden">
            <p className="text-xs font-medium uppercase tracking-widest text-ink-faint">
              목실기 개인 성취표
            </p>
            <h1 className="mt-2 text-2xl font-semibold text-ink-strong">
              개인 목표와 실행전략 성취표
            </h1>
            <p className="mt-1 text-sm text-ink-muted">목실기 연간 성취 요약</p>
          </div>
          <div className="print-hidden flex items-center gap-3">
            <Link
              className="text-sm font-medium text-brand-600 underline"
              href="/my-coaching/moksilgi"
            >
              ← 목실기 작성으로 돌아가기
            </Link>
            <PrintPageButton
              fileName={`moksilgi-my-summary-${year}`}
              label="출력"
              pageMargin="12mm 14mm"
            />
          </div>
        </div>

        <div className="print-hidden mt-4 flex flex-wrap items-center gap-3">
          <YearSelector year={year} />
          {hasValidPeriod ? (
            <Link
              className="text-sm font-medium text-brand-600 underline"
              href="/my-coaching/moksilgi/summary"
            >
              기간 기준 보기
            </Link>
          ) : null}
        </div>
        {result.ok && result.data.plan && !hasValidPeriod ? (
          <div className="print-hidden mt-3 rounded-control border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            기획안 기본정보에 기간 시작일·종료일을 입력하면 기간 기준으로 계산됩니다.
          </div>
        ) : null}

        <div className="print-hidden mt-4 rounded-control border border-line-base bg-surface-sunken px-3 py-2.5 text-sm text-ink-muted">
          이 화면은 결과를 보는{" "}
          <span className="font-medium text-ink-base">리포트</span>예요. 매일 실행 체크는{" "}
          <span className="font-medium text-ink-base">체크(월별 체크리스트)</span>에서 하세요.
        </div>

        {!result.ok && result.error.code === "PROFILE_NOT_FOUND" ? (
          <ProfileMissing />
        ) : !result.ok ? (
          <section className="mt-8 rounded-control border border-red-200 bg-red-50 p-4 text-red-800">
            지금 개인 성취표를 불러올 수 없습니다.
          </section>
        ) : !result.data.plan ? (
          <section className="mt-8 rounded-card border border-line-base bg-surface-card p-6">
            <p className="text-ink-base">먼저 목실기 기본 작성 폼을 저장해 주세요.</p>
            <Link
              className="mt-4 inline-block text-sm font-medium text-brand-600 underline"
              href="/my-coaching/moksilgi"
            >
              목실기 작성
            </Link>
          </section>
        ) : (
          <div className="mt-6">
            {!result.data.hasSummaryData ? (
              <div className="mb-4 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                아직 월별 체크리스트 기록이 없습니다.
              </div>
            ) : null}

            <HeroCard
              areaKeys={visibleShortAreaKeys(result.data.visibleAreaKeys)}
              areaLabels={shortAreaLabels(
                result.data.areaLabels,
                visibleShortAreaKeys(result.data.visibleAreaKeys),
              )}
              currentMonth={currentMonthForYear}
              rows={result.data.rows}
              totalRate={result.data.cumulativeRow.overallRate}
              year={year}
            />

            <AchievementTable
              areaKeys={visibleShortAreaKeys(result.data.visibleAreaKeys)}
              areaLabels={shortAreaLabels(
                result.data.areaLabels,
                visibleShortAreaKeys(result.data.visibleAreaKeys),
              )}
              cumulativeRow={result.data.cumulativeRow}
              currentMonth={currentMonthForYear}
              durationMonths={result.data.durationMonths}
              rows={result.data.rows}
            />
          </div>
        )}
      </div>
    </main>
  );
}
