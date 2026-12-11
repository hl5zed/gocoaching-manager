import Link from "next/link";
import type {
  AdminPendingCount,
  AdminPendingTaskCounts,
} from "@/lib/api/admin/overview";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/ui/cn";

type PendingTaskItem = {
  key: string;
  title: string;
  description: string;
  href: string;
  value: AdminPendingCount;
  tone: "warning" | "danger" | "info";
};

function formatCount({ count, hasMore }: AdminPendingCount) {
  return hasMore ? `${count}+건` : `${count}건`;
}

const activeToneClass: Record<PendingTaskItem["tone"], string> = {
  danger: "border-red-200 bg-red-50 hover:border-red-300",
  info: "border-sky-200 bg-sky-50 hover:border-sky-300",
  warning: "border-amber-200 bg-amber-50 hover:border-amber-300",
};

const activeValueClass: Record<PendingTaskItem["tone"], string> = {
  danger: "text-red-700",
  info: "text-sky-700",
  warning: "text-amber-700",
};

export function AdminPendingTasks({ counts }: { counts: AdminPendingTaskCounts }) {
  const items: PendingTaskItem[] = [];

  if (counts.signupRequests) {
    items.push({
      key: "signup-requests",
      title: "가입 승인 대기",
      description: "승인 또는 반려를 기다리는 가입 신청입니다.",
      href: "/admin/signup-requests",
      value: counts.signupRequests,
      tone: "warning",
    });
  }

  items.push(
    {
      key: "pending-invitations",
      title: "수락 대기 초대",
      description: "발송되었지만 아직 수락되지 않은 초대입니다.",
      href: "/admin/invitations?status=pending",
      value: counts.pendingInvitations,
      tone: "info",
    },
    {
      key: "expiring-invitations",
      title: "3일 내 만료 예정 초대",
      description: "곧 만료되는 초대입니다. 필요하면 다시 안내해 주세요.",
      href: "/admin/invitations?status=pending",
      value: counts.expiringSoonInvitations,
      tone: "warning",
    },
    {
      key: "overdue-invitations",
      title: "기한 지난 초대",
      description: "만료일이 지났지만 수락되지 않은 초대입니다. 재발급을 검토해 주세요.",
      href: "/admin/invitations?status=pending",
      value: counts.overdueInvitations,
      tone: "danger",
    },
  );

  const totalActive = items.reduce((sum, item) => sum + item.value.count, 0);

  return (
    <section
      aria-labelledby="admin-pending-tasks-title"
      className="rounded-card border border-line-base bg-surface-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            className="text-lg font-semibold text-ink-strong"
            id="admin-pending-tasks-title"
          >
            처리 대기 작업
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            현재 관리자 권한 범위에서 확인이 필요한 항목입니다. 항목을 누르면 해당 화면으로 이동합니다.
          </p>
        </div>
        {totalActive === 0 ? (
          <Badge tone="success">모두 처리됨</Badge>
        ) : (
          <Badge tone="warning">확인 필요</Badge>
        )}
      </div>

      {counts.errors.length > 0 ? (
        <p className="mt-4 rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          일부 항목({counts.errors.join(", ")})을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.
        </p>
      ) : null}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((item) => {
          const isActive = item.value.count > 0;

          return (
            <Link
              aria-label={`${item.title} ${formatCount(item.value)}`}
              className={cn(
                "block rounded-card border p-4 transition-colors",
                isActive
                  ? activeToneClass[item.tone]
                  : "border-line-base bg-surface-app hover:border-ink-faint",
              )}
              href={item.href}
              key={item.key}
            >
              <p className="text-sm font-medium text-ink-muted">{item.title}</p>
              <p
                className={cn(
                  "mt-2 text-2xl font-semibold",
                  isActive ? activeValueClass[item.tone] : "text-ink-faint",
                )}
              >
                {formatCount(item.value)}
              </p>
              <p className="mt-2 text-xs leading-5 text-ink-muted">
                {item.description}
              </p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
