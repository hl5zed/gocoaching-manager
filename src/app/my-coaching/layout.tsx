import type { ReactNode } from "react";
import { ADMIN_NAV_ROLES } from "@/components/layout/adminNav";
import { CoacheeBottomTabs } from "@/components/navigation/CoacheeBottomTabs";
import { CoacheeTopBar } from "@/components/navigation/CoacheeTopBar";
import { getRolesWithHeaderFallback } from "@/lib/auth/get-user-roles";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * 관리자 역할을 겸한 사용자에게 상단 바의 「관리자 화면」 버튼을 보여줄지 판단한다.
 * 메뉴 표시용일 뿐이며, /admin 접근 판정은 미들웨어와 각 페이지가 그대로 담당한다.
 * profile id가 없거나 조회에 실패하면 버튼을 숨기는 쪽(기존 화면)으로 처리한다.
 */
async function hasAdminNavRole(): Promise<boolean> {
  const profileId = await getVerifiedProfileId();
  if (!profileId) {
    return false;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const roles = await getRolesWithHeaderFallback(supabase, profileId);
    return roles.some((role) => ADMIN_NAV_ROLES.includes(role));
  } catch {
    return false;
  }
}

/**
 * 피코치 모바일 셸 레이아웃.
 * 기존 my-coaching 하위 페이지를 그대로 감싸고, 하단에 5탭 내비게이션을 고정한다.
 * 콘텐츠와 인증/데이터 로직은 변경하지 않으며, 하단 탭이 콘텐츠를 가리지 않도록 여백만 추가한다.
 */
export default async function MyCoachingLayout({
  children,
}: {
  children: ReactNode;
}) {
  const showAdminLink = await hasAdminNavRole();

  return (
    <div className="min-h-screen bg-surface-app print:bg-white">
      <div className="mx-auto w-full max-w-md pb-24 print:max-w-none print:pb-0">
        <CoacheeTopBar showAdminLink={showAdminLink} />
        {children}
      </div>
      <CoacheeBottomTabs />
    </div>
  );
}
