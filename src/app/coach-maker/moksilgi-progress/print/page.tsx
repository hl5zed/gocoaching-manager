import { redirect } from "next/navigation";
import {
  getCoachMakerMoksilgiProgress,
  type CoachMakerMoksilgiProgressFilters,
} from "@/lib/api/coach-maker/moksilgi-progress";
import { PageNavigationButtons } from "@/components/navigation/PageNavigationButtons";
import { PrintPageButton } from "@/components/print/PrintPageButton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { I18nText } from "@/lib/i18n/I18nProvider";
import {
  DEFAULT_TIMEZONE,
  formatDateInTimezone,
  getCurrentYearInTimezone,
} from "@/lib/timezone";
import { MoksilgiProgressPrintTable } from "../MoksilgiProgressClientTable";

/**
 * 전체 목실기 성취 현황 인쇄 페이지.
 * 일반 목록 화면은 현재 페이지 행만 보내고, 조건 전체 인쇄는 이 페이지에서만 조회한다.
 */

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function textParam(value: string | string[] | undefined) {
  const text = firstParam(value)?.trim();
  return text && text.length > 0 ? text : null;
}

function parseYear(params: Record<string, string | string[] | undefined>) {
  const currentYear = getCurrentYearInTimezone(DEFAULT_TIMEZONE);
  const year = Number(firstParam(params.year) ?? currentYear);

  return Number.isInteger(year) && year >= 2000 && year <= 2100
    ? year
    : currentYear;
}

// 페이지 번호를 넘기지 않으면 조회 함수가 조건 전체를 한 번만 계산한다.
function parseFilters(
  params: Record<string, string | string[] | undefined>,
): CoachMakerMoksilgiProgressFilters {
  return {
    year: parseYear(params),
    teamName: textParam(params.team),
    regionName: textParam(params.region),
    roleLabel: textParam(params.role),
    generationLabel: textParam(params.generation),
    search: textParam(params.search),
  };
}

function buildListHref(filters: CoachMakerMoksilgiProgressFilters) {
  const query = new URLSearchParams({ year: String(filters.year) });
  const textFilters: Array<[string, string | null | undefined]> = [
    ["team", filters.teamName],
    ["region", filters.regionName],
    ["role", filters.roleLabel],
    ["generation", filters.generationLabel],
    ["search", filters.search],
  ];

  for (const [key, value] of textFilters) {
    if (value) {
      query.set(key, value);
    }
  }

  return `/coach-maker/moksilgi-progress?${query.toString()}`;
}

function formatPercent(value: number | null | undefined) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${numeric.toFixed(1)}%`;
}

function SummaryItem({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-md border border-line-base bg-surface-card px-4 py-3">
      <p className="text-xs font-medium text-ink-faint">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export default async function CoachMakerMoksilgiProgressPrintPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParams ? await searchParams : {};
  const filters = parseFilters(params);
  const result = await getCoachMakerMoksilgiProgress(filters);
  const timezone = result.data?.timezone ?? DEFAULT_TIMEZONE;
  const listHref = buildListHref(filters);

  if (result.error?.code === "UNAUTHORIZED") {
    redirect(`/login?redirectTo=${encodeURIComponent(listHref)}`);
  }

  return (
    <main className="print-root min-h-screen bg-[var(--trust-bg)] px-4 py-6 text-ink-strong sm:px-6 sm:py-10">
      <section className="mx-auto w-full max-w-7xl">
        <div className="print-report-title print-only">
          <h1>
            <I18nText k="moksilgi.reportTitle" fallback="목실기 전체 진행 현황 보고서" />
          </h1>
          <p>
            <I18nText k="moksilgi.reportYear" fallback="출력 연도" />: {filters.year}
          </p>
          <p>
            <I18nText k="moksilgi.generatedAt" fallback="생성일" />: {formatDateInTimezone(new Date(), timezone)}
          </p>
          <p>기준 시간대: {timezone}</p>
        </div>

        <Card className="print-hidden">
          <CardHeader className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <CardTitle className="text-2xl sm:text-3xl">전체 목실기 성취 현황 출력</CardTitle>
              <CardDescription className="mt-3 max-w-3xl text-base">
                {filters.year}년, 목록 화면의 조회 조건 전체를 한 번에 출력합니다. 대상자가 많으면
                불러오는 데 시간이 걸릴 수 있습니다.
              </CardDescription>
            </div>
            <div className="flex w-full min-w-0 flex-wrap justify-start gap-2 lg:w-auto lg:justify-end">
              <PageNavigationButtons
                backHref={listHref}
                backLabel="목록으로"
                className="justify-start sm:justify-end"
              />
              <PrintPageButton
                fileName={`moksilgi-team-progress-${filters.year}`}
                label="출력"
              />
            </div>
          </CardHeader>
        </Card>

        {result.error?.code === "ACCESS_DENIED" ? (
          <section className="mt-8 rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <I18nText k="moksilgi.accessDenied" fallback="코치메이커 권한이 없습니다." />
          </section>
        ) : result.error?.code === "PROFILE_NOT_FOUND" ? (
          <section className="mt-8 rounded-control border border-line-base bg-surface-card p-4 text-sm text-ink-base">
            아직 프로필이 생성되지 않았습니다.
          </section>
        ) : result.error || !result.data ? (
          <section className="mt-8 rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <I18nText k="moksilgi.loadFailed" fallback="지금 전체 목실기 성취 현황을 불러올 수 없습니다." />
          </section>
        ) : (
          <>
            <section className="mt-6 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <SummaryItem label="전체 대상자 수" value={result.data.overview.totalRows} />
              <SummaryItem label="진행 중 인원" value={result.data.overview.statusCounts.inProgress} />
              <SummaryItem label="완료 인원" value={result.data.overview.statusCounts.completed} />
              <SummaryItem label="관심 필요 대상자" value={result.data.overview.careCounts.attention} />
              <SummaryItem label="미입력 대상자" value={result.data.overview.careCounts.missing} />
              <SummaryItem
                label="현재 월까지 평균 성취율"
                value={formatPercent(result.data.upToCurrentRate)}
              />
            </section>

            {result.data.printRows.length === 0 ? (
              <Card className="mt-8">
                <CardContent className="px-4 py-6 text-center text-ink-faint">
                  선택한 조건에 해당하는 목실기 기록이 없습니다.
                </CardContent>
              </Card>
            ) : (
              <section className="print-section mt-8">
                <MoksilgiProgressPrintTable
                  printRelationshipRows={result.data.printRelationshipRows}
                  printRows={result.data.printRows}
                  year={result.data.year}
                />
              </section>
            )}
          </>
        )}
      </section>
    </main>
  );
}
