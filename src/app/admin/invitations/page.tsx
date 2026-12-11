import Link from "next/link";
import { redirect } from "next/navigation";
import { DeleteInvitationButton } from "@/components/admin/DeleteInvitationButton";
import { ResendInvitationButton } from "@/components/admin/ResendInvitationButton";
import { RevokeInvitationButton } from "@/components/admin/RevokeInvitationButton";
import { PageHeader } from "@/components/layout";
import { requireAdminProfile } from "@/lib/auth/require-admin-profile";
import {
  getAdminInvitations,
  normalizeAdminInvitationsPage,
  normalizeAdminInvitationRole,
  normalizeAdminInvitationSearch,
  normalizeAdminInvitationStatus,
  type AdminInvitationSummary,
} from "@/lib/api/admin/invitations";
import { INVITATION_STATUSES, USER_ROLES } from "@/types/database";
import {
  formatScope,
  getRoleLabel,
  getStatusLabel,
} from "@/lib/ui/labels";


type SearchParams = Record<string, string | string[] | undefined>;

function formatDateTime(value: string | null) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  }).formatToParts(date);

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get(
    "minute",
  )}`;
}

function shortenUuid(value: string | null) {
  if (!value) {
    return "—";
  }

  if (value.length <= 12) {
    return value;
  }

  return `${value.slice(0, 8)}...${value.slice(-4)}`;
}

function getPageHref({
  q,
  role,
  status,
  page,
}: {
  q: string;
  role: string;
  status: string;
  page: number;
}) {
  const params = new URLSearchParams();

  if (q.length > 0) {
    params.set("q", q);
  }

  if (role !== "all") {
    params.set("role", role);
  }

  if (status !== "all") {
    params.set("status", status);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();
  return query.length > 0
    ? `/admin/invitations?${query}`
    : "/admin/invitations";
}

function getDetailHref(invitationId: string, from: string) {
  const params = new URLSearchParams();

  if (from.length > 0) {
    params.set("from", from);
  }

  const query = params.toString();
  return query.length > 0
    ? `/admin/invitations/${invitationId}?${query}`
    : `/admin/invitations/${invitationId}`;
}

function isRevokableInvitation(invitation: AdminInvitationSummary) {
  return (
    invitation.status === "pending" &&
    invitation.accepted_at === null &&
    new Date(invitation.expires_at).getTime() > Date.now()
  );
}

function isRegeneratableInvitation(invitation: AdminInvitationSummary) {
  return (
    invitation.accepted_at === null &&
    (invitation.status === "pending" || invitation.status === "expired")
  );
}

function isDeletableInvitation(invitation: AdminInvitationSummary) {
  return invitation.accepted_at === null && invitation.status !== "accepted";
}

// DB 상태는 pending 이지만 만료일이 지난 초대 (화면 표시 전용)
function isOverduePendingInvitation(invitation: AdminInvitationSummary) {
  return (
    invitation.status === "pending" &&
    invitation.accepted_at === null &&
    new Date(invitation.expires_at).getTime() <= Date.now()
  );
}

function invitationStatusBadgeClass(status: AdminInvitationSummary["status"]) {
  switch (status) {
    case "pending":
      return "border-amber-200 bg-amber-50 text-amber-700";
    case "accepted":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "expired":
      return "border-line-base bg-surface-sunken text-ink-base";
    case "revoked":
      return "border-rose-200 bg-rose-50 text-rose-700";
    default:
      return "border-line-base bg-surface-sunken text-ink-base";
  }
}

export default async function AdminInvitationsPage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams> | SearchParams;
}) {
  const resolvedSearchParams = searchParams
    ? await Promise.resolve(searchParams)
    : {};
  const q = normalizeAdminInvitationSearch(resolvedSearchParams.q);
  const role = normalizeAdminInvitationRole(resolvedSearchParams.role);
  const status = normalizeAdminInvitationStatus(resolvedSearchParams.status);
  const page = normalizeAdminInvitationsPage(resolvedSearchParams.page);
  const admin = await requireAdminProfile();

  if (!admin.ok) {
    redirect("/unauthorized");
  }

  const { invitations, error, hasNext } = await getAdminInvitations({
    authorizedAdmin: admin,
    q,
    role,
    status,
    page,
    limit: 50,
  });
  const currentListHref = getPageHref({ q, role, status, page });
  const hasActiveFilter = q.length > 0 || role !== "all" || status !== "all";

  return (
    <>
      <PageHeader
        title="초대 관리"
        description="초대와 현재 상태를 확인하고, 재발송·철회할 수 있습니다."
        actions={
          <Link
            className="rounded-control bg-navy-900 px-4 py-2 font-medium text-white"
            href="/admin/invitations/new"
          >
            초대 생성
          </Link>
        }
      />

      <form
        className="rounded-card border border-line-base bg-surface-card p-4"
        method="get"
      >
          <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
            <label className="grid gap-2">
              <span className="text-sm font-medium text-ink-base">검색</span>
              <input
                className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                defaultValue={q}
                name="q"
                placeholder="이메일"
                type="text"
              />
            </label>

            <label className="grid gap-2">
              <span className="text-sm font-medium text-ink-base">역할</span>
              <select
                className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                defaultValue={role}
                name="role"
              >
                <option value="all">전체</option>
                {USER_ROLES.map((userRole) => (
                  <option key={userRole} value={userRole}>
                    {getRoleLabel(userRole)}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-2">
              <span className="text-sm font-medium text-ink-base">상태</span>
              <select
                className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                defaultValue={status}
                name="status"
              >
                <option value="all">전체</option>
                {INVITATION_STATUSES.map((invitationStatus) => (
                  <option key={invitationStatus} value={invitationStatus}>
                    {getStatusLabel(invitationStatus)}
                  </option>
                ))}
              </select>
            </label>

            <button
              className="rounded-control bg-navy-900 px-4 py-2 font-medium text-white"
              type="submit"
            >
              필터
            </button>
          </div>
        </form>

        {error && (
          <div className="mt-6 rounded-control border border-red-200 bg-red-50 p-4 text-red-800">
            지금 초대를 불러올 수 없습니다.
          </div>
        )}

        {!error && invitations.length === 0 && (
          <div className="mt-6 rounded-card border border-line-base bg-surface-card p-6 text-ink-muted">
            <p className="font-medium text-ink-base">
              {hasActiveFilter
                ? "검색 조건에 맞는 초대가 없습니다."
                : "아직 생성된 초대가 없습니다."}
            </p>
            <p className="mt-2 text-sm">
              {hasActiveFilter
                ? "필터를 초기화하거나 새 초대를 생성해 주세요."
                : "새 사용자를 초대하려면 초대 생성을 시작해 주세요."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {hasActiveFilter ? (
                <Link
                  className="rounded-control border border-line-base px-4 py-2 text-sm font-medium text-ink-base hover:bg-surface-sunken"
                  href="/admin/invitations"
                >
                  필터 초기화
                </Link>
              ) : null}
              <Link
                className="rounded-control bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800"
                href="/admin/invitations/new"
              >
                초대 생성
              </Link>
            </div>
          </div>
        )}

        {!error && invitations.length > 0 && (
          <>
            <p className="mt-6 text-sm text-ink-faint md:hidden">
              표는 가로로 스크롤해 전체 내용을 확인하세요.
            </p>
            <div className="mt-6 overflow-x-auto rounded-md border border-line-base bg-surface-card">
              <table className="w-full min-w-[1280px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line-soft text-ink-faint">
                    <th className="px-4 py-3 font-medium">이메일</th>
                    <th className="px-4 py-3 font-medium">역할</th>
                    <th className="px-4 py-3 font-medium">범위</th>
                    <th className="px-4 py-3 font-medium">상태</th>
                    <th className="px-4 py-3 font-medium">만료일</th>
                    <th className="px-4 py-3 font-medium">수락일</th>
                    <th className="px-4 py-3 font-medium">생성일</th>
                    <th className="px-4 py-3 font-medium">초대한 사람</th>
                    <th className="px-4 py-3 font-medium">작업</th>
                  </tr>
                </thead>
                <tbody>
                  {invitations.map((invitation) => (
                    <tr
                      className="border-b border-line-soft text-ink-base"
                      key={invitation.id}
                    >
                      <td className="px-4 py-3">
                        <Link
                          className="font-medium text-ink-strong underline"
                          href={getDetailHref(invitation.id, currentListHref)}
                        >
                          {invitation.email}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full border border-line-base bg-surface-sunken px-2.5 py-1 text-xs font-medium text-ink-base">
                          {getRoleLabel(invitation.invited_role)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {formatScope(invitation.scope_type, invitation.scope_id)}
                      </td>
                      <td className="px-4 py-3">
                        {isOverduePendingInvitation(invitation) ? (
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${invitationStatusBadgeClass(
                              "expired",
                            )}`}
                            title="상태는 대기 중이지만 만료일이 지났습니다."
                          >
                            {getStatusLabel(invitation.status)}(기한 지남)
                          </span>
                        ) : (
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${invitationStatusBadgeClass(
                              invitation.status,
                            )}`}
                          >
                            {getStatusLabel(invitation.status)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {formatDateTime(invitation.expires_at)}
                      </td>
                      <td className="px-4 py-3">
                        {formatDateTime(invitation.accepted_at)}
                      </td>
                      <td className="px-4 py-3">
                        {formatDateTime(invitation.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        {shortenUuid(invitation.invited_by)}
                      </td>
                      <td className="px-4 py-3">
                        {isDeletableInvitation(invitation) ? (
                          <div className="flex flex-wrap gap-2">
                            {isRegeneratableInvitation(invitation) && (
                              <ResendInvitationButton invitationId={invitation.id} />
                            )}
                            {isRevokableInvitation(invitation) && (
                              <RevokeInvitationButton invitationId={invitation.id} />
                            )}
                            <DeleteInvitationButton
                              email={invitation.email}
                              invitationId={invitation.id}
                            />
                          </div>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between gap-4 rounded-md border border-line-base bg-surface-card px-4 py-3">
              <p className="text-sm text-ink-muted">{page}페이지</p>
              <div className="flex items-center gap-2">
                {page > 1 ? (
                  <Link
                    className="rounded-control border border-line-base px-3 py-2 text-sm font-medium text-ink-base"
                    href={getPageHref({ q, role, status, page: page - 1 })}
                  >
                    이전
                  </Link>
                ) : (
                  <span className="rounded-control border border-line-base px-3 py-2 text-sm text-ink-faint">
                    이전
                  </span>
                )}

                {hasNext ? (
                  <Link
                    className="rounded-control border border-line-base px-3 py-2 text-sm font-medium text-ink-base"
                    href={getPageHref({ q, role, status, page: page + 1 })}
                  >
                    다음
                  </Link>
                ) : (
                  <span className="rounded-control border border-line-base px-3 py-2 text-sm text-ink-faint">
                    다음
                  </span>
                )}
              </div>
            </div>
          </>
        )}
    </>
  );
}
