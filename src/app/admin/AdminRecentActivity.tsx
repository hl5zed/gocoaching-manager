import type {
  AdminRecentActivityItem,
  AdminRecentActivityKind,
  AdminRecentActivityResult,
} from "@/lib/api/admin/overview";
import { Badge } from "@/components/ui";
import { getRoleLabel } from "@/lib/ui/labels";

const KIND_LABELS: Record<
  AdminRecentActivityKind,
  { label: string; tone: "success" | "info" | "neutral" | "warning" }
> = {
  invitation_accepted: { label: "초대 수락", tone: "success" },
  invitation_sent: { label: "초대 발송", tone: "info" },
  member_joined: { label: "신규 회원", tone: "neutral" },
  relationship_started: { label: "코칭 관계", tone: "warning" },
};

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "numeric",
  timeZone: "Asia/Seoul",
});

function formatOccurredAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : dateFormatter.format(date);
}

function describeItem(item: AdminRecentActivityItem) {
  switch (item.kind) {
    case "member_joined":
      return `${item.subject}님이 회원으로 등록되었습니다.`;
    case "invitation_sent":
      return `${item.subject}에게 ${item.invitedRole ? getRoleLabel(item.invitedRole) : ""} 초대를 보냈습니다.`;
    case "invitation_accepted":
      return `${item.subject}이(가) ${item.invitedRole ? getRoleLabel(item.invitedRole) : ""} 초대를 수락했습니다.`;
    case "relationship_started":
      return `${item.detail ?? "코치"} 코치와 ${item.subject}님의 코칭 관계가 등록되었습니다.`;
  }
}

export function AdminRecentActivity({
  result,
}: {
  result: AdminRecentActivityResult;
}) {
  return (
    <section
      aria-labelledby="admin-recent-activity-title"
      className="rounded-card border border-line-base bg-surface-card p-5"
    >
      <h2
        className="text-lg font-semibold text-ink-strong"
        id="admin-recent-activity-title"
      >
        최근 활동
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">
        현재 관리자 권한 범위의 최근 회원 등록, 초대, 코칭 관계 소식입니다.
      </p>

      {result.error ? (
        <p className="mt-4 rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {result.error}
        </p>
      ) : result.items.length === 0 ? (
        <p className="mt-4 rounded-md bg-surface-app p-4 text-sm text-ink-muted">
          최근 활동이 없습니다.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-line-soft">
          {result.items.map((item) => {
            const kind = KIND_LABELS[item.kind];

            return (
              <li
                className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:gap-3"
                key={item.id}
              >
                <div className="flex shrink-0 items-center gap-2">
                  <Badge tone={kind.tone}>{kind.label}</Badge>
                  <time
                    className="text-xs text-ink-faint sm:w-24"
                    dateTime={item.occurredAt}
                  >
                    {formatOccurredAt(item.occurredAt)}
                  </time>
                </div>
                <p className="min-w-0 break-words text-sm text-ink-base">
                  {describeItem(item)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
