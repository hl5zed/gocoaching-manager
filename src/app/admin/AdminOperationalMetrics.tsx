import Link from "next/link";
import type { AdminOperationalMetricsResult } from "@/lib/api/admin/overview";
import { ProgressBar } from "@/components/ui";

type MetricCard = {
  key: string;
  title: string;
  value: string;
  description: string;
  href: string;
  progress?: number;
};

type RecordRate = {
  key: string;
  label: string;
  period: string;
  submitted: number;
  rate: number | null;
};

function formatAverage(relationships: number, coaches: number) {
  if (coaches === 0) {
    return "-";
  }

  return `${(relationships / coaches).toFixed(1)}명`;
}

function formatWeekLabel(weekStart: string, weekEnd: string) {
  const toLabel = (value: string) => {
    const [, month, day] = value.split("-");
    return `${Number(month)}/${Number(day)}`;
  };

  return `${toLabel(weekStart)}~${toLabel(weekEnd)}`;
}

export function AdminOperationalMetrics({
  result,
}: {
  result: AdminOperationalMetricsResult;
}) {
  const { metrics, error } = result;

  if (error || !metrics) {
    return (
      <section className="rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error ?? "지금 운영 지표를 불러올 수 없습니다."}
      </section>
    );
  }

  const toRate = (submitted: number) =>
    metrics.activeCoachees === 0
      ? null
      : Math.round((submitted / metrics.activeCoachees) * 100);
  const weekLabel = formatWeekLabel(metrics.weekStart, metrics.weekEnd);
  const recordRates: RecordRate[] = [
    {
      key: "daily",
      label: "일일 기록",
      period: `${weekLabel} 중 1회 이상`,
      submitted: metrics.submittedDailyThisWeek,
      rate: toRate(metrics.submittedDailyThisWeek),
    },
    {
      key: "weekly",
      label: "주간 기록",
      period: `${weekLabel} 주간`,
      submitted: metrics.submittedThisWeek,
      rate: toRate(metrics.submittedThisWeek),
    },
    {
      key: "monthly",
      label: "월간 회고",
      period: `${metrics.year}년 ${metrics.month}월`,
      submitted: metrics.submittedMonthlyThisMonth,
      rate: toRate(metrics.submittedMonthlyThisMonth),
    },
  ];

  const cards: MetricCard[] = [
    {
      key: "new-members",
      title: "최근 7일 신규 회원",
      value: `${metrics.newMembersLast7Days}명`,
      description: "지난 7일 동안 새로 등록된 회원 수입니다.",
      href: "/admin/users",
    },
    {
      key: "active-relationships",
      title: "진행 중 코칭 관계",
      value: `${metrics.activeRelationships}건`,
      description: `코치 ${metrics.activeCoaches}명 · 코칭 대상자 ${metrics.activeCoachees}명이 참여 중입니다.`,
      href: "/admin/coaching-genealogy",
    },
    {
      key: "coach-load",
      title: "코치 1명당 평균 코칭 대상자",
      value: formatAverage(metrics.activeRelationships, metrics.activeCoaches),
      description: "진행 중 코칭 관계 수를 담당 코치 수로 나눈 값입니다.",
      href: "/admin/coaching-genealogy",
    },
  ];

  return (
    <section
      aria-labelledby="admin-operational-metrics-title"
      className="rounded-card border border-line-base bg-surface-card p-5"
    >
      <h2
        className="text-lg font-semibold text-ink-strong"
        id="admin-operational-metrics-title"
      >
        운영 지표
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        현재 관리자 권한 범위의 회원·코칭 활동 현황입니다. 항목을 누르면 관련 화면으로 이동합니다.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <Link
            aria-label={`${card.title} ${card.value}`}
            className="block rounded-card border border-line-base bg-surface-app p-4 transition-colors hover:border-ink-faint"
            href={card.href}
            key={card.key}
          >
            <p className="text-sm font-medium text-ink-muted">{card.title}</p>
            <p className="mt-2 text-2xl font-semibold text-ink-strong">
              {card.value}
            </p>
            {card.progress !== undefined ? (
              <ProgressBar
                className="mt-3"
                showValue={false}
                value={card.progress}
              />
            ) : null}
            <p className="mt-2 text-xs leading-5 text-ink-muted">
              {card.description}
            </p>
          </Link>
        ))}

        <Link
          aria-label="기록 제출률"
          className="block rounded-card border border-line-base bg-surface-app p-4 transition-colors hover:border-ink-faint"
          href="/admin/coaching-genealogy"
        >
          <p className="text-sm font-medium text-ink-muted">기록 제출률</p>
          <ul className="mt-2 grid gap-2.5">
            {recordRates.map((record) => (
              <li key={record.key}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-ink-strong">
                    {record.label}
                  </span>
                  <span className="text-lg font-semibold text-ink-strong">
                    {record.rate === null ? "-" : `${record.rate}%`}
                  </span>
                </div>
                <ProgressBar
                  className="mt-1"
                  showValue={false}
                  value={record.rate ?? 0}
                />
                <p className="mt-1 text-xs leading-5 text-ink-muted">
                  {record.period} · {metrics.activeCoachees}명 중{" "}
                  {record.submitted}명
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-5 text-ink-faint">
            코치에게 공유·제출된 기록 기준입니다.
          </p>
        </Link>
      </div>
    </section>
  );
}
