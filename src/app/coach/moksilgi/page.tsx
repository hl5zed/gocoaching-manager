import Link from "next/link";
import { redirect } from "next/navigation";
import { PrintPageButton } from "@/components/print/PrintPageButton";
import { I18nText } from "@/lib/i18n/I18nProvider";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FieldLabel,
  ProgressBar,
  TextInput,
} from "@/components/ui";
import {
  getCoachMoksilgi,
  type CoachMoksilgiItem,
} from "@/lib/api/coach/moksilgi";
import { isCustomMoksilgiArea } from "@/lib/api/my-coaching/moksilgi";
import {
  DEFAULT_TIMEZONE,
  formatDateInTimezone,
  getCurrentYearInTimezone,
} from "@/lib/timezone";


const STATUS_LABEL: Record<string, string> = {
  draft: "임시 저장",
  active: "활성",
  archived: "보관",
};

const VERSION_TYPE_ALERT: Record<string, { label: string; tone: "warning" | "danger" } | undefined> = {
  submitted: { label: "검토 대기", tone: "warning" },
  review_requested: { label: "재검토 요청", tone: "danger" },
};

function statusTone(status: string): "success" | "warning" | "neutral" | "info" {
  if (status === "active") return "success";
  if (status === "draft") return "warning";
  if (status === "archived") return "neutral";
  return "info";
}

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseYear(params: Record<string, string | string[] | undefined>) {
  const currentYear = getCurrentYearInTimezone(DEFAULT_TIMEZONE);
  const year = Number(firstParam(params.year) ?? currentYear);

  return Number.isInteger(year) && year >= 2000 && year <= 2100
    ? year
    : currentYear;
}

function formatPercent(value: number | null | undefined) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${numeric.toFixed(1)}%`;
}

function formatDate(value: string | null) {
  return value ? formatDateInTimezone(value, DEFAULT_TIMEZONE) : "-";
}

function summaryText(value: string | null) {
  if (!value || value.trim().length === 0) return "-";

  const trimmed = value.trim();
  return trimmed.length > 160 ? `${trimmed.slice(0, 160)}...` : trimmed;
}

function coacheeName(item: CoachMoksilgiItem) {
  return (
    item.coachee_display_name ??
    item.coachee_full_name ??
    item.coachee_email ??
    "알 수 없음"
  );
}

function YearSelector({ year }: { year: number }) {
  return (
    <form className="print-hidden mt-5 flex flex-wrap items-end gap-3" method="get">
      <label className="block min-w-0">
        <FieldLabel>
          <I18nText k="coach.moksilgi.year" fallback="연도" />
        </FieldLabel>
        <TextInput
          className="mt-2 w-36"
          defaultValue={year}
          max={2100}
          min={2000}
          name="year"
          type="number"
        />
      </label>
      <Button icon="search" type="submit">
        <I18nText k="coach.moksilgi.search" fallback="조회" />
      </Button>
    </form>
  );
}

function ProfileMissing() {
  return (
    <main className="min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
      <div className="mx-auto max-w-5xl">
        <p className="rounded-md border border-yellow-200 bg-yellow-50 px-4 py-3 text-yellow-800">
          <I18nText k="dashboard.noProfile" fallback="아직 프로필이 생성되지 않았습니다." />
        </p>
        <Link
          href="/profile"
          className="mt-4 inline-block text-sm font-medium text-blue-600 hover:underline"
        >
          <I18nText k="myCoaching.viewProfile" fallback="프로필 보기" />
        </Link>
      </div>
    </main>
  );
}

// 코치이가 영역 이름을 직접 정했으면 그 이름을, 아니면 기존 짧은 이름을 보인다(표시 전용).
function cardAreaLabel(
  item: CoachMoksilgiItem,
  key: CoachMoksilgiItem["area_labels"][number]["area_key"],
  fallback: string,
) {
  const area = item.area_labels.find((label) => label.area_key === key);
  return area && isCustomMoksilgiArea(area) ? area.area_title : fallback;
}

// 코치이가 "사용 안 함"으로 숨긴 영역은 카드에서 뺀다(숨긴 영역은 area_labels에 들어오지 않는다).
// 영역 정보가 없으면 4영역 모두 보인다. 계산 값은 바뀌지 않는다.
function showCardArea(
  item: CoachMoksilgiItem,
  key: CoachMoksilgiItem["area_labels"][number]["area_key"],
) {
  return item.area_labels.length === 0 || item.area_labels.some((label) => label.area_key === key);
}

const CARD_AREA_GRID_CLASS = ["grid-cols-1", "grid-cols-1", "grid-cols-2", "grid-cols-3", "grid-cols-4"] as const;

function MoksilgiCard({ item }: { item: CoachMoksilgiItem }) {
  const reviewAlert = VERSION_TYPE_ALERT[item.version_type ?? ""];
  const visibleAreaCount = (["spiritual", "intellectual", "physical", "social"] as const).filter((key) =>
    showCardArea(item, key),
  ).length;

  return (
    <Card className={`print-card${reviewAlert?.tone === "danger" ? " ring-2 ring-red-400" : reviewAlert?.tone === "warning" ? " ring-2 ring-yellow-400" : ""}`}>
      <CardContent className="p-5">
        {reviewAlert && (
          <div className={`mb-4 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${reviewAlert.tone === "danger" ? "bg-red-50 text-red-700" : "bg-yellow-50 text-yellow-700"}`}>
            <span>{reviewAlert.tone === "danger" ? "🔴" : "🟡"}</span>
            <span>코치이 검토 요청: <strong>{reviewAlert.label}</strong> — 상세 보기에서 피드백을 작성해 주세요.</span>
          </div>
        )}

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="break-words text-lg font-semibold text-ink-strong">
              {coacheeName(item)}
            </p>
            <p className="mt-0.5 break-all text-sm text-ink-muted">
              {item.coachee_email ?? "-"}
            </p>
            <p className="mt-1 text-sm text-ink-faint">
              {formatDate(item.period_start)} ~ {formatDate(item.period_end)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <div className="flex items-center gap-2">
              <Badge tone={statusTone(item.status)}>
                {STATUS_LABEL[item.status] ?? item.status}
              </Badge>
            </div>
            <p className="text-2xl font-semibold text-ink-strong">
              {formatPercent(item.total_achievement_rate)}
            </p>
            <ProgressBar
              className="w-32"
              showValue={false}
              value={item.total_achievement_rate}
            />
            <p className="text-xs text-ink-faint">{item.summary_year}년 총 달성률</p>
          </div>
        </div>

        {item.main_goal && (
          <p className="mt-3 line-clamp-2 text-sm text-ink-muted">
            {summaryText(item.main_goal)}
          </p>
        )}

        <dl className={`mt-4 grid ${CARD_AREA_GRID_CLASS[visibleAreaCount]} gap-3`}>
          {showCardArea(item, "spiritual") ? (
            <div>
              <dt className="break-keep text-xs font-medium text-ink-faint">
                {cardAreaLabel(item, "spiritual", "영적")}
              </dt>
              <dd className="mt-0.5 text-sm font-medium text-ink-strong">{formatPercent(item.spiritual_rate)}</dd>
            </div>
          ) : null}
          {showCardArea(item, "intellectual") ? (
            <div>
              <dt className="break-keep text-xs font-medium text-ink-faint">
                {cardAreaLabel(item, "intellectual", "지적")}
              </dt>
              <dd className="mt-0.5 text-sm font-medium text-ink-strong">{formatPercent(item.intellectual_rate)}</dd>
            </div>
          ) : null}
          {showCardArea(item, "physical") ? (
            <div>
              <dt className="break-keep text-xs font-medium text-ink-faint">
                {cardAreaLabel(item, "physical", "육체적")}
              </dt>
              <dd className="mt-0.5 text-sm font-medium text-ink-strong">{formatPercent(item.physical_rate)}</dd>
            </div>
          ) : null}
          {showCardArea(item, "social") ? (
            <div>
              <dt className="break-keep text-xs font-medium text-ink-faint">
                {cardAreaLabel(item, "social", "사회적")}
              </dt>
              <dd className="mt-0.5 text-sm font-medium text-ink-strong">{formatPercent(item.social_rate)}</dd>
            </div>
          ) : null}
        </dl>

        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-ink-faint">최근 수정: {formatDate(item.updated_at)}</p>
          <ButtonLink
            icon="report"
            size="sm"
            href={`/coach/moksilgi/${item.id}?year=${item.summary_year}`}
          >
            <I18nText k="coach.moksilgi.details" fallback="상세 보기" />
          </ButtonLink>
        </div>
      </CardContent>
    </Card>
  );
}

export default async function CoachMoksilgiPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParams ? await searchParams : {};
  const year = parseYear(params);
  const result = await getCoachMoksilgi(year);

  if (result.error?.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=/coach/moksilgi");
  }

  if (result.error?.code === "PROFILE_NOT_FOUND") {
    return <ProfileMissing />;
  }

  if (result.error?.code === "ACCESS_DENIED") {
    return (
      <main className="min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
        <div className="mx-auto max-w-5xl">
          <p className="mt-8 rounded-control border border-red-200 bg-red-50 px-4 py-3 text-red-700">
            <I18nText k="coach.moksilgi.accessDenied" fallback="코치 권한이 없습니다." />
          </p>
        </div>
      </main>
    );
  }

  if (result.error) {
    return (
      <main className="min-h-screen bg-surface-app px-6 py-10 text-ink-strong">
        <div className="mx-auto max-w-5xl">
          <p className="mt-8 rounded-control border border-red-200 bg-red-50 px-4 py-3 text-red-700">
            <I18nText k="coach.moksilgi.loadFailed" fallback="지금 코치이 목실기를 불러올 수 없습니다." />
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="print-root min-h-screen bg-[var(--trust-bg)] px-4 py-8 text-ink-strong sm:px-6 lg:py-10">
      <div className="mx-auto max-w-5xl">
        <div className="print-report-title print-only">
          <h1>
            <I18nText k="coach.moksilgi.reportTitle" fallback="코치이 목실기 목록 보고서" />
          </h1>
          <p>
            <I18nText k="coach.moksilgi.printYear" fallback="출력 연도" />: {year}
          </p>
          <p>
            <I18nText k="coach.moksilgi.generatedAt" fallback="생성일" />: {formatDateInTimezone(new Date(), DEFAULT_TIMEZONE)}
          </p>
          <p>
            <I18nText k="coach.moksilgi.timezone" fallback="기준 시간대" />: {DEFAULT_TIMEZONE}
          </p>
        </div>
        <Card className="print-section mt-6">
          <CardHeader className="flex flex-col gap-4 border-b-0 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <Badge icon="report" tone="info">
                <I18nText k="coach.moksilgi.badge" fallback="코치용 목실기" />
              </Badge>
              <CardTitle className="mt-3 text-2xl">
                <I18nText k="coach.moksilgi.title" fallback="담당 코치이 목실기" />
              </CardTitle>
              <CardDescription className="text-base">
                <I18nText k="coach.moksilgi.subtitle" fallback="코치용 목실기 읽기 화면" />
              </CardDescription>
              <p className="mt-2 max-w-3xl break-words text-sm leading-6 text-ink-muted">
                <I18nText
                  k="coach.moksilgi.description"
                  fallback="담당 코치이들이 작성한 목표와 실행전략 기획안과 성취 요약을 확인합니다."
                />
              </p>
              <YearSelector year={year} />
            </div>
            <div className="print-hidden flex flex-col items-stretch gap-2 sm:items-end">
              <ButtonLink href="/my-coaching/moksilgi" icon="report">
                <I18nText k="coach.moksilgi.writeMine" fallback="나의 목실기 작성" />
              </ButtonLink>
              <PrintPageButton
                fileName={`moksilgi-coach-list-${year}`}
                label="코치이 목실기 목록 인쇄/PDF 저장"
              />
            </div>
          </CardHeader>
        </Card>

        {result.data.length === 0 ? (
          <Card className="print-section mt-6">
            <CardContent>
              <p className="text-center text-ink-faint">
                <I18nText k="coach.moksilgi.empty" fallback="아직 확인할 코치이 목실기가 없습니다." />
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="mt-6 grid gap-5">
            {result.data.map((item) => (
              <MoksilgiCard item={item} key={item.id} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
