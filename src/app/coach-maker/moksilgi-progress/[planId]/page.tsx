import Link from "next/link";
import { redirect } from "next/navigation";
import { PrintPageButton } from "@/components/print/PrintPageButton";
import {
  getCoachMakerMoksilgiProgressDetail,
  type CoachMakerMoksilgiProgressDetail,
  type CoachMakerMoksilgiProgressDetailGoal,
  type CoachMakerMoksilgiProgressGoalArea,
  type CoachMakerMoksilgiPeriodSummary,
  type CoachMakerMoksilgiProgressSummaryRow,
} from "@/lib/api/coach-maker/moksilgi-progress-detail";
import { isCustomMoksilgiArea } from "@/lib/api/my-coaching/moksilgi";
import {
  calculateMoksilgiPeriodProgress,
  formatMoksilgiPeriodKey,
  type MoksilgiPeriodProgress,
  type MoksilgiPeriodStatus,
} from "@/lib/coaching/moksilgi-period";
import {
  DEFAULT_TIMEZONE,
  getCurrentMonthInTimezone,
  getCurrentYearInTimezone,
} from "@/lib/timezone";
import type { Json } from "@/types/database";


const STATUS_LABEL: Record<string, string> = {
  draft: "임시 저장",
  active: "활성",
  archived: "보관",
};

const MEASUREMENT_LABEL: Record<string, string> = {
  daily_check: "매일 실행 확인",
  weekly_count: "매주 실행 확인",
  monthly_number: "월간 수치 입력",
  monthly_comment: "COMMENT",
};

type CoreValueItem = {
  value_name: string;
  meaning: string;
  practice_example: string;
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseYear(params: Record<string, string | string[] | undefined>) {
  const today = new Date();
  const year = Number(firstParam(params.year) ?? today.getFullYear());

  return Number.isInteger(year) && year >= 2000 && year <= 2100
    ? year
    : today.getFullYear();
}

function formatPercent(value: number | null | undefined) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${numeric.toFixed(1)}%`;
}

function formatDate(value: string | null) {
  return value ? value.slice(0, 10) : "-";
}

function displayValue(value: string | number | null) {
  if (value === null) return "-";
  if (typeof value === "number") return String(value);
  return value.trim().length > 0 ? value : "-";
}

function personName(data: CoachMakerMoksilgiProgressDetail) {
  return (
    data.person?.display_name ??
    data.person?.full_name ??
    data.person?.email ??
    data.plan.author_name ??
    "알 수 없음"
  );
}

function stringFromJson(value: Json | undefined) {
  return typeof value === "string" ? value : "";
}

function coreValuesFromJson(value: Json) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const record = item as Record<string, Json>;

      return {
        value_name: stringFromJson(record.value_name),
        meaning: stringFromJson(record.meaning),
        practice_example: stringFromJson(record.practice_example),
      } satisfies CoreValueItem;
    })
    .filter((item): item is CoreValueItem => item !== null)
    .filter(
      (item) =>
        item.value_name.trim().length > 0 ||
        item.meaning.trim().length > 0 ||
        item.practice_example.trim().length > 0,
    );
}

function strategiesFromJson(value: Json) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
}

function InfoGrid({
  items,
}: {
  items: { label: string; value: string | number | null }[];
}) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-sm font-medium text-ink-faint">{item.label}</dt>
          <dd className="mt-1 whitespace-pre-wrap text-ink-strong">
            {displayValue(item.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function PageNav({ planId, year }: { planId: string; year: number }) {
  return (
    <nav className="flex flex-wrap gap-3 text-sm">
      <Link
        href={`/coach-maker/moksilgi-progress?year=${year}`}
        className="font-medium text-blue-600 hover:underline"
      >
        전체 목실기 성취 현황으로 돌아가기
      </Link>
      <span className="text-ink-faint">/</span>
      <Link href="/dashboard" className="font-medium text-blue-600 hover:underline">
        대시보드
      </Link>
      <span className="sr-only">{planId}</span>
    </nav>
  );
}

function YearSelector({ planId, year }: { planId: string; year: number }) {
  return (
    <form className="print-hidden mt-5 flex flex-wrap items-end gap-3" method="get">
      <label className="block">
        <span className="text-sm font-medium text-ink-base">연도</span>
        <input
          className="mt-2 w-36 rounded-md border border-line-base bg-surface-card px-3 py-2"
          defaultValue={year}
          max={2100}
          min={2000}
          name="year"
          type="number"
        />
      </label>
      <button
        className="rounded-control bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800"
        type="submit"
      >
        조회
      </button>
      <Link
        className="pb-2 text-sm font-medium text-brand-600 underline"
        href={`/coach-maker/moksilgi-progress/${planId}`}
      >
        올해로 보기
      </Link>
    </form>
  );
}

function ErrorShell({
  children,
  planId,
  year,
}: {
  children: React.ReactNode;
  planId: string;
  year: number;
}) {
  return (
    <main className="min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
      <div className="mx-auto max-w-6xl">
        <PageNav planId={planId} year={year} />
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}

function Section({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <section className="rounded-card border border-line-base bg-surface-card p-6">
      <h2 className="text-lg font-semibold text-ink-strong">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function CoreValuesSection({ values }: { values: CoreValueItem[] }) {
  if (values.length === 0) {
    return <p className="text-ink-faint">등록된 핵심가치가 없습니다.</p>;
  }

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {values.map((value, index) => (
        <article
          className="rounded-card border border-line-base bg-surface-app p-4"
          key={`${value.value_name}-${index}`}
        >
          <h3 className="font-semibold text-ink-strong">
            {displayValue(value.value_name)}
          </h3>
          <p className="mt-2 whitespace-pre-wrap text-sm text-ink-base">
            {displayValue(value.meaning)}
          </p>
          <p className="mt-3 text-sm font-medium text-ink-faint">실천 모습</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-ink-base">
            {displayValue(value.practice_example)}
          </p>
        </article>
      ))}
    </div>
  );
}

function DetailGoalCard({ goal }: { goal: CoachMakerMoksilgiProgressDetailGoal }) {
  const strategies = strategiesFromJson(goal.strategies_json);

  return (
    <article className="rounded-card border border-line-base bg-surface-card p-4">
      <h4 className="font-semibold text-ink-strong">{goal.title}</h4>
      <p className="mt-2 whitespace-pre-wrap text-sm text-ink-base">
        {displayValue(goal.description)}
      </p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs font-medium text-ink-faint">기간 목표량</dt>
          <dd className="mt-1 text-sm text-ink-strong">
            {displayValue(goal.annual_target)}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-ink-faint">월 목표량</dt>
          <dd className="mt-1 text-sm text-ink-strong">
            {displayValue(goal.monthly_target)}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-ink-faint">단위</dt>
          <dd className="mt-1 text-sm text-ink-strong">{displayValue(goal.unit)}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-ink-faint">측정 방식</dt>
          <dd className="mt-1 text-sm text-ink-strong">
            {MEASUREMENT_LABEL[goal.measurement_type] ?? goal.measurement_type}
          </dd>
        </div>
      </dl>
      <div className="mt-4">
        <p className="text-sm font-medium text-ink-faint">실행전략</p>
        {strategies.length === 0 ? (
          <p className="mt-1 text-sm text-ink-faint">등록된 실행전략이 없습니다.</p>
        ) : (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-base">
            {strategies.map((strategy, index) => (
              <li key={`${strategy}-${index}`}>{strategy}</li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function GoalAreasSection({
  areas,
  detailGoals,
}: {
  areas: CoachMakerMoksilgiProgressGoalArea[];
  detailGoals: CoachMakerMoksilgiProgressDetailGoal[];
}) {
  if (areas.length === 0) {
    return <p className="text-ink-faint">등록된 목표 영역이 없습니다.</p>;
  }

  return (
    <div className="grid gap-5">
      {/* "기타"(other) 영역은 표시하지 않는다. DB 값은 그대로 유지한다. */}
      {areas.filter((area) => area.area_key !== "other").map((area, index) => {
        const goals = detailGoals.filter((goal) => goal.area_id === area.id);

        return (
          <article className="rounded-card border border-line-base bg-surface-app p-5" key={area.id}>
            <div>
              <h3 className="font-semibold text-ink-strong">
                목표 {index + 1}: {area.area_title}
              </h3>
              <p className="mt-1 text-sm text-ink-muted">
                {displayValue(area.area_subtitle)}
              </p>
            </div>
            {goals.length === 0 ? (
              <p className="mt-4 text-sm text-ink-faint">등록된 세부 목표가 없습니다.</p>
            ) : (
              <div className="mt-4 grid gap-3">
                {goals.map((goal) => (
                  <DetailGoalCard goal={goal} key={goal.id} />
                ))}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

const PERIOD_STATUS_LABEL: Record<MoksilgiPeriodStatus, string> = {
  before: "기간 시작 전",
  in_progress: "진행 중",
  ended: "기간 종료",
};

function formatOptionalPercent(value: number | null | undefined) {
  return typeof value === "number" ? formatPercent(value) : "–";
}

/** 기획안 기간 기준 진도 — 코치이 개인 성취표·코치 상세 화면과 같은 계산 */
function PeriodProgressCard({
  periodSummary,
  progress,
}: {
  periodSummary: CoachMakerMoksilgiPeriodSummary;
  progress: MoksilgiPeriodProgress;
}) {
  const { periodMonths } = periodSummary;
  const totalMonths = periodMonths.length;
  const paceTone =
    progress.paceRate === null
      ? "text-ink-strong"
      : progress.paceRate >= 100
        ? "text-emerald-600"
        : "text-red-600";
  const items = [
    {
      label: "목표 기간",
      value: `${periodMonths[0].label} ~ ${periodMonths[totalMonths - 1].label}`,
      sub: `총 ${totalMonths}개월`,
      tone: "text-ink-strong",
    },
    {
      label: "경과율",
      value: formatPercent(progress.elapsedRate),
      sub: `${PERIOD_STATUS_LABEL[progress.status]} · ${progress.elapsedMonths}/${totalMonths}개월`,
      tone: "text-ink-strong",
    },
    {
      label: "기간 누적 달성률",
      value: formatPercent(periodSummary.cumulativeOverall),
      sub: "기간 목표 대비",
      tone: "text-ink-strong",
    },
    {
      label: "진도 대비 달성률",
      value: formatOptionalPercent(progress.paceRate),
      sub: progress.paceRate === null ? "기간 시작 후 계산됩니다" : "100% = 계획한 속도",
      tone: paceTone,
    },
  ];

  return (
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <div className="min-w-0 rounded-control bg-surface-sunken px-4 py-3" key={item.label}>
          <p className="text-xs text-ink-muted">{item.label}</p>
          <p className={`mt-1 break-words text-xl font-semibold tabular-nums ${item.tone}`}>
            {item.value}
          </p>
          <p className="mt-0.5 break-words text-xs text-ink-faint">{item.sub}</p>
        </div>
      ))}
    </div>
  );
}

const DEFAULT_SUMMARY_AREA_HEADERS = [
  { key: "spiritual", label: "목표1: 영적 성장" },
  { key: "intellectual", label: "목표2: 지적 성장" },
  { key: "physical", label: "목표3: 육체적 성장" },
  { key: "social", label: "목표4: 사회적 성장" },
] as const;

function SummaryTable({
  areas = [],
  cumulativeRow,
  periodProgress,
  rows,
  year,
}: {
  areas?: CoachMakerMoksilgiProgressGoalArea[];
  cumulativeRow: CoachMakerMoksilgiProgressSummaryRow;
  /** 기간이 있으면 마지막 열을 "진도 대비"로 표시한다 */
  periodProgress?: MoksilgiPeriodProgress | null;
  rows: CoachMakerMoksilgiProgressSummaryRow[];
  year: number;
}) {
  const today = new Date();
  const currentMonth =
    today.getFullYear() === year ? today.getMonth() + 1 : null;
  const allRows = [...rows, cumulativeRow];
  // 코치이가 "사용 안 함"으로 숨긴 영역은 열에서 뺀다(숨긴 영역은 areas에 들어오지 않는다).
  // 영역 정보가 없으면 4영역 모두 보인다. 계산 값은 바뀌지 않는다.
  const visibleHeaders = DEFAULT_SUMMARY_AREA_HEADERS.filter(
    (header) => areas.length === 0 || areas.some((area) => area.area_key === header.key),
  );

  return (
    <div className="overflow-x-auto">
      <table className="min-w-[940px] w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line-soft bg-surface-sunken text-left text-ink-muted">
            <th className="px-3 py-2 font-semibold">목표 / 성취</th>
            {/* 코치이가 영역 이름을 직접 정했으면 그 이름을 보인다(표시 전용, 계산 변경 없음). */}
            {visibleHeaders.map((header) => {
              const area = areas.find((item) => item.area_key === header.key);
              const goalNumber = DEFAULT_SUMMARY_AREA_HEADERS.indexOf(header) + 1;
              return (
                <th className="px-3 py-2 font-semibold" key={header.key}>
                  {area && isCustomMoksilgiArea(area)
                    ? `목표${goalNumber}: ${area.area_title}`
                    : header.label}
                </th>
              );
            })}
            <th className="px-3 py-2 font-semibold">종합</th>
            <th className="px-3 py-2 font-semibold">평균</th>
            <th className="px-3 py-2 font-semibold">{periodProgress ? "진도 대비" : "현재 달성률"}</th>
          </tr>
        </thead>
        <tbody>
          {allRows.map((row) => {
            const isCumulative = row.month === "cumulative";
            const isCurrentMonth = row.month === currentMonth;
            const rowClass = isCumulative
              ? "bg-navy-900 font-semibold text-white"
              : isCurrentMonth
                ? "border-b border-line-soft bg-surface-sunken font-medium"
                : "border-b border-line-soft";

            return (
              <tr className={rowClass} key={row.month}>
                <th className="whitespace-nowrap px-3 py-2 text-left font-medium">
                  {row.monthLabel}
                  {isCurrentMonth ? (
                    <span className="ml-2 rounded-full bg-navy-900 px-2 py-0.5 text-xs font-medium text-white">
                      현재 월
                    </span>
                  ) : null}
                </th>
                {visibleHeaders.map((header) => (
                  <td className="px-3 py-2" key={header.key}>
                    {formatPercent(row[`${header.key}_rate`])}
                  </td>
                ))}
                <td className="px-3 py-2">{formatPercent(row.total_rate)}</td>
                <td className="px-3 py-2">{formatPercent(row.overallRate)}</td>
                <td className="px-3 py-2">
                  {!periodProgress
                    ? formatPercent(row.currentRate)
                    : isCumulative
                      ? formatOptionalPercent(periodProgress.paceRate)
                      : formatOptionalPercent(
                          periodProgress.paceByKey.get(
                            formatMoksilgiPeriodKey({ year, month: Number(row.month) }),
                          ),
                        )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function CoachMakerMoksilgiProgressDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ planId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { planId } = await params;
  const query = searchParams ? await searchParams : {};
  const year = parseYear(query);
  const result = await getCoachMakerMoksilgiProgressDetail(planId, year);

  if (result.error?.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=/coach-maker/moksilgi-progress");
  }

  if (result.error?.code === "PROFILE_NOT_FOUND") {
    return (
      <ErrorShell planId={planId} year={year}>
        <div className="rounded-md border border-yellow-200 bg-yellow-50 p-4 text-yellow-800">
          아직 프로필이 생성되지 않았습니다.
        </div>
        <Link
          href="/profile"
          className="mt-4 inline-block text-sm font-medium text-blue-600 hover:underline"
        >
          프로필 보기
        </Link>
      </ErrorShell>
    );
  }

  if (result.error?.code === "ACCESS_DENIED") {
    return (
      <ErrorShell planId={planId} year={year}>
        <p className="rounded-control border border-red-200 bg-red-50 p-4 text-red-700">
          코치메이커 권한이 없습니다.
        </p>
      </ErrorShell>
    );
  }

  if (result.error?.code === "NOT_FOUND") {
    return (
      <ErrorShell planId={planId} year={year}>
        <p className="rounded-card border border-line-base bg-surface-card p-6 text-ink-base">
          해당 목실기를 찾을 수 없습니다.
        </p>
      </ErrorShell>
    );
  }

  if (result.error) {
    return (
      <ErrorShell planId={planId} year={year}>
        <p className="rounded-control border border-red-200 bg-red-50 p-4 text-red-700">
          지금 목실기 상세 현황을 불러올 수 없습니다.
        </p>
      </ErrorShell>
    );
  }

  const { data } = result;
  const plan = data.plan;
  const coreValues = coreValuesFromJson(plan.core_values_json);
  const periodProgress = data.periodSummary
    ? calculateMoksilgiPeriodProgress(data.periodSummary.rows, {
        year: getCurrentYearInTimezone(DEFAULT_TIMEZONE),
        month: getCurrentMonthInTimezone(DEFAULT_TIMEZONE),
      })
    : null;

  return (
    <main className="print-root min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
      <div className="mx-auto max-w-6xl">
        <PageNav planId={planId} year={year} />

        <div className="print-report-title print-only">
          <h1>목실기 전체 진행 상세 보고서</h1>
          <p>작성자: {personName(data)}</p>
          <p>출력 연도: {year}년</p>
          <p>생성일: {new Date().toLocaleDateString("ko-KR")}</p>
        </div>
        <header className="mt-6">
          <p className="text-sm font-medium uppercase tracking-wide text-ink-faint">
            코치메이커 목실기 상세 보기
          </p>
          <h1 className="mt-3 text-3xl font-semibold">목실기 상세 현황</h1>
          <p className="mt-2 text-lg text-ink-base">전체 목실기 성취 현황 상세</p>
          <p className="mt-3 max-w-3xl text-ink-muted">
            선택한 사람의 목실기와 연간 성취 요약을 확인합니다.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <YearSelector planId={planId} year={year} />
            <PrintPageButton
              fileName={`moksilgi-team-progress-detail-${year}-${planId.slice(0, 8)}`}
              label="목실기 상세 현황 출력"
            />
          </div>
        </header>

        <section className="mt-8 rounded-card border border-line-base bg-surface-card p-6">
          <p className="text-sm font-medium text-ink-faint">{year}년 총 달성률</p>
          <p className="mt-2 text-4xl font-semibold">
            {formatPercent(data.totalAchievementRate)}
          </p>
          <p className="mt-3 text-sm text-ink-faint">
            조회 범위:{" "}
            {data.scopeMode === "all" ? "전체 비삭제 목실기" : "직접 코칭 관계 기준"}
          </p>
          {!data.hasSummaryData ? (
            <p className="mt-3 text-sm text-amber-700">
              아직 선택한 연도의 월별 체크리스트 기록이 없습니다.
            </p>
          ) : null}
        </section>

        <div className="mt-6 grid gap-6">
          <Section title="작성자 정보">
            <InfoGrid
              items={[
                { label: "이름", value: personName(data) },
                { label: "이메일", value: data.person?.email ?? null },
                { label: "직책", value: plan.role_label },
                { label: "세대", value: plan.generation_label },
                { label: "지역/목장", value: plan.region_name },
                { label: "팀", value: plan.team_name },
                { label: "코치", value: plan.coach_name },
                { label: "지역팀장", value: plan.regional_leader_name },
              ]}
            />
          </Section>

          <Section title="기본 정보">
            <InfoGrid
              items={[
                { label: "제목", value: plan.title },
                { label: "부제", value: plan.subtitle },
                {
                  label: "기간",
                  value: `${formatDate(plan.period_start)} ~ ${formatDate(plan.period_end)}`,
                },
                { label: "작성일", value: formatDate(plan.written_at) },
                { label: "상태", value: STATUS_LABEL[plan.status] ?? plan.status },
                { label: "최근 수정일", value: formatDate(plan.updated_at) },
                { label: "작성자", value: plan.author_name },
              ]}
            />
          </Section>

          <Section title="Ⅰ. 사명선언서">
            <InfoGrid
              items={[
                { label: "사명선언 문장", value: plan.mission_statement },
                { label: "관련 성경구절", value: plan.mission_bible_verse },
                { label: "사명 설명", value: plan.mission_description },
              ]}
            />
          </Section>

          <Section title="Ⅱ. 비전">
            <InfoGrid
              items={[
                { label: "비전 목표 연도", value: plan.vision_year },
                { label: "비전 문장", value: plan.vision_statement },
                { label: "핵심 수치", value: plan.vision_metrics },
                { label: "대상", value: plan.vision_target },
                { label: "비전 설명", value: plan.vision_description },
              ]}
            />
          </Section>

          <Section title="Ⅲ. 핵심가치">
            <CoreValuesSection values={coreValues} />
          </Section>

          <Section title="Ⅳ. 목표">
            <InfoGrid
              items={[
                { label: "전체 목표 문장", value: plan.main_goal },
                { label: "목표 설명", value: plan.main_goal_description },
              ]}
            />
          </Section>

          <Section title="Ⅴ. 목표에 따른 실행전략 기획안">
            <GoalAreasSection areas={data.areas} detailGoals={data.detailGoals} />
          </Section>

          <Section title="개인 목표와 실행전략 성취표">
            <p className="mb-4 text-sm text-ink-muted">
              {year}년 연간 대비, 월별누적 성취율입니다. (단위%)
            </p>
            {data.periodSummary && periodProgress ? (
              <PeriodProgressCard periodSummary={data.periodSummary} progress={periodProgress} />
            ) : null}
            <SummaryTable
              areas={data.areas}
              cumulativeRow={data.cumulativeRow}
              periodProgress={periodProgress}
              rows={data.summaryRows}
              year={year}
            />
            {periodProgress ? (
              <p className="mt-2 text-xs leading-5 text-ink-faint">
                * 진도 대비: 기간 시작월부터 그 달까지 누적 달성률 ÷ 경과율 — 100%면 계획한
                속도입니다. 기간 밖의 달은 &quot;–&quot;로 표시합니다.
              </p>
            ) : null}
          </Section>
        </div>
      </div>
    </main>
  );
}
