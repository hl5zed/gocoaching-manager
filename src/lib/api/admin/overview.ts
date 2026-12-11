import { getAdminInvitations } from "@/lib/api/admin/invitations";
import { getPendingSignupRequests } from "@/lib/api/admin/signup-requests";
import type { RequireAdminProfileResult } from "@/lib/auth/require-admin-profile";

type AuthorizedAdminProfile = Extract<RequireAdminProfileResult, { ok: true }>;

const INVITATION_COUNT_LIMIT = 100;
const EXPIRING_SOON_MS = 3 * 24 * 60 * 60 * 1000;

export type AdminPendingCount = {
  count: number;
  // 조회 상한에 도달해 실제 건수가 더 많을 수 있을 때 true
  hasMore: boolean;
};

export type AdminPendingTaskCounts = {
  // super_admin이 아니면 null (가입 승인은 최고 관리자 전용)
  signupRequests: AdminPendingCount | null;
  pendingInvitations: AdminPendingCount;
  expiringSoonInvitations: AdminPendingCount;
  overdueInvitations: AdminPendingCount;
  errors: string[];
};

/**
 * 관리자 개요의 '처리 대기 작업' 건수를 모은다.
 * 새 쿼리를 만들지 않고 권한 범위가 이미 적용된 기존 조회 함수만 재사용한다.
 */
export async function getAdminPendingTaskCounts(
  admin: AuthorizedAdminProfile,
): Promise<AdminPendingTaskCounts> {
  const isSuperAdmin = admin.roles.includes("super_admin");
  const errors: string[] = [];

  const [signupResult, invitationsResult] = await Promise.all([
    isSuperAdmin ? getPendingSignupRequests() : Promise.resolve(null),
    getAdminInvitations({
      authorizedAdmin: admin,
      q: "",
      role: "all",
      status: "pending",
      page: 1,
      limit: INVITATION_COUNT_LIMIT,
    }),
  ]);

  let signupRequests: AdminPendingCount | null = null;

  if (signupResult) {
    if (signupResult.ok) {
      signupRequests = { count: signupResult.data.length, hasMore: false };
    } else {
      errors.push("가입 신청");
    }
  }

  if (invitationsResult.error) {
    errors.push("초대");
  }

  const now = Date.now();
  const pendingInvitations = invitationsResult.invitations.filter(
    (invitation) => invitation.accepted_at === null,
  );
  let expiringSoon = 0;
  let overdue = 0;

  for (const invitation of pendingInvitations) {
    const expiresAt = new Date(invitation.expires_at).getTime();

    if (Number.isNaN(expiresAt)) {
      continue;
    }

    if (expiresAt <= now) {
      overdue += 1;
    } else if (expiresAt - now <= EXPIRING_SOON_MS) {
      expiringSoon += 1;
    }
  }

  const hasMore = invitationsResult.hasNext;

  return {
    signupRequests,
    pendingInvitations: {
      count: pendingInvitations.length - overdue,
      hasMore,
    },
    expiringSoonInvitations: { count: expiringSoon, hasMore },
    overdueInvitations: { count: overdue, hasMore },
    errors,
  };
}
